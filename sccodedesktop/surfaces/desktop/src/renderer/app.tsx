/**
 * The window (设计规范): the title bar, the sessions with the workbench first, the active tab's tools, the page with
 * its small window, and the input. Row 2 belongs to the tab in front; the lens under that tab says so.
 */

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { useBalance } from './balance.ts';
import { useWaitingCount } from './bench.ts';
import { BrandMark } from './brand.tsx';
import { holdBar } from './barheld.ts';
import { bridge } from './bridge.ts';
import { passOver } from './answercard.tsx';
import { Caught } from './caught.tsx';
import { cardShown, Composer, refuseShown } from './composer.tsx';
import { Conversation } from './conversation.tsx';
import { Desk } from './desk.tsx';
import { frame } from './frame.ts';
import { phrase, t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { focusInput } from './inputs.ts';
import { secondPress } from './keys.ts';
import { Leaving, useLeaving } from './leaving.ts';
import { LevelDot } from './level.tsx';
import { balanceIn } from './money.ts';
import { least, useLeft } from './settings/plan.tsx';
import { handoffAt, metersOf, nearly, percent, seconds, tokens } from './meters.ts';
import { useReadingsRoom } from './readingsroom.ts';
import { useBrowser, type BrowserView } from './pages.ts';
import { stopsFirst } from './ownrun.ts';
import { Glancing } from './glancing.tsx';
import { escapeSmallWindow, SmallWindow, toggleSmallWindow } from './panels.tsx';
import { useNews } from './requests.ts';
import { Removing } from './removing.tsx';
import { Renaming, tabRenamed } from './renaming.tsx';
import { fillsPage, wide } from './dock.ts';
import { over } from './enlarged.tsx';
import { Named } from './named.tsx';
import { useSettles, useSwaps } from './settling.ts';
import { SideDock } from './sidedock.tsx';
import { sessionsKey } from './sessionsview.ts';
import { reducedMotion } from './motion.ts';
import { RAIL_UPDATE, RailUpdate, UpdateCard, useNewVersion } from './newversion.tsx';
import { Notices } from './notices.tsx';
import { FarChooser } from './farchooser.tsx';
import type { At } from './floating.tsx';
import { asides } from './asides.ts';
import { isFind } from './commands.ts';
import { closeFind, openFind } from './findbar.tsx';
import { setInputHeight } from './inputheight.ts';
import { usePref } from './prefs.ts';
import { Programs } from './programs.tsx';
import { usePurse } from './purse.ts';
import { useChangedCount } from './review.ts';
import { ofTurn, transcriptOf } from './steady.ts';
import { useModelTitle } from './modeltitle.ts';
import { actions, BENCH, getState, modelIn, questionsIn, useStore, type Line, type Tool } from './store.ts';
import { middleCloses } from './tabbed.tsx';
import { TabCard, useStands } from './tabcard.tsx';
import { isReopen, railKeys, type RailKey } from './tabkeys.ts';
import { KEYS as TAB_KEYS, TabMenu } from './tabmenu.tsx';
import { useGivesWay } from './giving.ts';
import { RAIL_USAGE, RailUsage, useUsed } from './railusage.tsx';
import { calling, servers } from './servers.ts';
import { nav, openSettings, type Nav } from './settings/nav.ts';
import { useTabName, useTabs } from './tabnames.ts';
import { TabSwitch } from './tabswitch.tsx';
import { useTerminals } from './terminals.ts';
import { leadOf, refreshJobs, stopOwn, work } from './work.ts';
import { Where } from './where.tsx';
import { projectName } from './foldername.ts';
import { Workbench } from './workbench.tsx';

/** One empty record, the same each time, for a session not yet read. */
const NONE: readonly Line[] = [];

/** When Escape was last pressed with nothing to close (`keys.ts`). */
let lastEscape: number | undefined;

function TitleBar() {
  const own = frame.use((now) => now.bar === 'app');
  return (
    <div className="titlebar">
      <div className="brand">
        <BrandMark className="mark" />
        <span>sccode</span>
      </div>
      {own ? <Where /> : null}
    </div>
  );
}

/**
 * One session's tab. It reads only what it shows (its first words, whether it works or was left unread), so words
 * streaming into a session draw nothing here.
 */
function SessionTab({ id, project, on, stop }: { readonly id: string; readonly project: string; readonly on: boolean; /** The row's one Tab stop. */ readonly stop: boolean }) {
  /** `apart`: what tells it from others of its name. */
  const { title, beside: apart, place } = useTabName(id);
  const stands = useStands(id);
  // How its last turn ended is said by the dot only until the person has looked; the card goes on saying it.
  const unread = useStore((state) => state.sessions[id]?.unread === true);
  /** Its name is being changed. */
  const renamed = tabRenamed.use((now) => now.id === id);
  const summary = useStore((state) => (renamed ? state.summaries.find((one) => one.id === id) : undefined));
  const tab = useRef<HTMLDivElement>(null);
  const dot = stands !== undefined && (unread || !['bad', 'hold'].includes(stands.dot)) ? stands.dot : undefined;
  const closes = middleCloses(() => actions.close(id));
  useGivesWay(tab, ':scope > :is(.dot, .name, .twin-words)', id);
  useLeaving(tab);
  useSettles(tab, dot, id);
  const named = useRef<HTMLSpanElement>(null);
  useSwaps(named, title, id);
  return (
    <div
      ref={tab}
      role="tab"
      tabIndex={stop ? 0 : -1}
      aria-selected={on}
      // What the card under it shows to the eye (`tabcard.tsx`).
      aria-description={[project === '' ? undefined : projectName(project), stands?.label].filter((part) => part !== undefined).join(' · ')}
      data-session={id}
      className={`tab${on ? ' on' : ''}${apart === undefined || summary !== undefined ? '' : ' twin'}`}
      // As the button goes down, wherever it is let go; a finger may be about to turn the row, and is waited for.
      onPointerDown={(event) => {
        if (event.pointerType === 'mouse' && event.button === 0 && !(event.ctrlKey && bridge.platform === 'darwin') && !(event.target as Element).closest('.x, input')) actions.activate(id);
      }}
      onClick={() => actions.activate(id)}
      onPointerEnter={() => actions.ready(id)}
      onAuxClick={closes.onAuxClick}
      onMouseDown={(event) => {
        closes.onMouseDown(event);
        // The focus stays with the input, not on the tab.
        if (!(event.target as Element).closest('input')) event.preventDefault();
      }}
    >
      {dot === undefined ? null : <i className={`dot ${dot}`} />}
      {summary !== undefined ? (
        <Renaming summary={summary} onDone={(back) => (tabRenamed.set({ id: undefined }), back && tab.current?.focus())} />
      ) : apart === undefined ? (
        <span className="name" ref={named}>{title}</span>
      ) : (
        <span className="twin-words">
          <span className="name">{title}</span>
          <span className="beside">{place === undefined ? apart : <Named {...place} />}</span>
        </span>
      )}
      <button
        type="button"
        className="x"
        tabIndex={stop ? 0 : -1}
        aria-label={t('关闭 {title}', { title })}
        title={`${t('关闭标签（会话保留，运行中的任务继续执行）')}${on ? ` (${TAB_KEYS.close})` : ''}`}
        onClick={(event) => {
          event.stopPropagation();
          // By the mouse, not by a key.
          if (event.detail > 0) holdBar(event.currentTarget.closest<HTMLElement>('.tabs'), event);
          actions.close(id);
        }}
      >
        <Icon name="x" />
      </button>
    </div>
  );
}

/** A tab that waits for the person and is out of sight in the row, `side` of what is in sight: a press goes to it. */
function Waits({ id, side }: { readonly id: string; readonly side: 'before' | 'after' }) {
  const { title } = useTabName(id);
  const stands = useStands(id);
  const said = [title, stands?.label].filter((part) => part !== undefined).join(' · ');
  return (
    <button type="button" className={`tab-waits ${side}`} data-waits={id} aria-label={said} title={said} onClick={() => actions.activate(id)}>
      <i className={`dot ${stands?.dot ?? 'waiting'}`} />
      <Icon name="right" />
    </button>
  );
}

/** The tabs of the row; the picture of one just closed is none (`leaving.ts`). */
const TABS = '.tab:not([data-parting])';
const FRONT_TAB = `${TABS}.on`;

/** As far as the row of tabs slides, in pixels: about as long as the lens takes. */
const SLIDES = 400;
/** What fades at an end of the row, in pixels: a dot in there is out of sight. */
const FADES = 24;
/** What is left free beside the tab in front, in pixels: clear of what fades (`scroll-padding-inline` of the row). */
const AROUND = 28;

/**
 * The sessions' row, and nothing else in it: those of one project stand together (`tabgroups.ts`); which project that
 * is, the title bar says of the one in front, and the card under a tab of any. More of them than fit go on out of sight
 * at either end, faded there; a wheel turns the row sideways, and the tab in front is always brought into sight. One Tab
 * stop: the arrow keys, Home and End go from tab to tab, each coming to the front as it is reached, and Enter goes on
 * into its input.
 */
function Tabs() {
  const own = frame.use((now) => now.bar === 'app');
  const tabs = useStore((state) => state.tabs);
  const active = useStore((state) => state.active);
  const known = useTabs();
  const projects = useMemo(() => new Map(known.map((one) => [one.id, one.project])), [known]);
  /** Those that wait for the person, but the one in front. */
  const waiting = useStore((state) => state.tabs.filter((id) => id !== state.active && questionsIn(state, id).length > 0).join('\n'));
  const waits = useRef(waiting);
  waits.current = waiting;
  const [hidden, setHidden] = useState<{ readonly id: string; readonly side: 'before' | 'after' } | undefined>();
  const list = useRef<HTMLDivElement>(null);
  const lens = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLElement>(null);
  useGivesWay(bar, '.tab, .tab-add, .tab-waits', '');
  const placed = useRef(false);
  /** Whether the row was turned by hand since the tab in front came there; whether that tab was in sight, and how wide the row was then. */
  const [turned, sight] = [useRef(false), useRef({ on: true, width: 0 })];
  /** The row is on its way to the tab in front. */
  const slides = useRef(false);
  /** Watches how wide each tab is. */
  const each = useRef<ResizeObserver>(undefined);
  /** The menu of one tab, or (no tab) of the button for a new session. */
  const [menu, setMenu] = useState<{ readonly id: string | undefined; readonly at: At } | undefined>();

  /** Which ends have more beyond them, for the fades; and the nearest tab there that waits, those after first. */
  const ends = (): void => {
    const box = list.current;
    if (box === null) return;
    const [from, to] = [box.scrollLeft, box.scrollLeft + box.clientWidth];
    const [before, after] = [from > 1, to < box.scrollWidth - 1];
    box.toggleAttribute('data-before', before);
    box.toggleAttribute('data-after', after);
    const front = box.querySelector<HTMLElement>(FRONT_TAB);
    if (sight.current.width === box.clientWidth) sight.current.on = front !== null && front.offsetLeft >= from - 1 && front.offsetLeft + front.offsetWidth <= to + 1;
    const dots = (waits.current === '' ? [] : waits.current.split('\n')).flatMap((id) => {
      const tab = box.querySelector<HTMLElement>(`[data-session="${CSS.escape(id)}"]`);
      const dot = tab?.querySelector<HTMLElement>(':scope > .dot');
      return tab === null || dot == null ? [] : [{ id, at: tab.offsetLeft + dot.offsetLeft + dot.offsetWidth / 2 }];
    });
    const [right, left] = [dots.find(({ at }) => after && at > to - FADES), dots.findLast(({ at }) => before && at < from + FADES)];
    const next = right !== undefined ? ({ id: right.id, side: 'after' } as const) : left !== undefined ? ({ id: left.id, side: 'before' } as const) : undefined;
    setHidden((was) => (was?.id === next?.id && was?.side === next?.side ? was : next));
  };
  const show = (slide: boolean): void => {
    const box = list.current;
    const from = box?.scrollLeft ?? 0;
    const on = box?.querySelector<HTMLElement>(FRONT_TAB) ?? null;
    // By where it is laid out: on its way there (`useGivesWay`) it is seen elsewhere.
    if (box !== null && on !== null) box.scrollLeft = Math.min(on.offsetLeft - AROUND, Math.max(from, on.offsetLeft + on.offsetWidth + AROUND - box.clientWidth));
    slides.current = false;
    if (box === null || !slide || reducedMotion() || box.scrollLeft === from) return;
    // The farther it slides the longer it takes, the tab in front out of sight meanwhile: a far one is gone to at once, but for the last stretch.
    const to = box.scrollLeft;
    box.scrollLeft = to + Math.max(-SLIDES, Math.min(SLIDES, from - to));
    slides.current = true;
    void box.scrollTo({ left: to, behavior: 'smooth' });
  };
  // The lens slides under the tab in front; the first time, and when the window changes size, it is simply there.
  const place = (slide: boolean): void => {
    const shape = lens.current;
    const on = list.current?.querySelector<HTMLElement>(FRONT_TAB) ?? null;
    // The workbench in front: no tab is, and the lens is away. Left where it stood it would hold the row open as far as there.
    if (shape !== null && on === null) {
      shape.classList.add('still');
      Object.assign(shape.style, { opacity: '0', width: '0', transform: 'none' });
    }
    ends();
    if (shape === null || on === null) return;
    shape.classList.toggle('still', !slide || shape.style.opacity !== '1' || reducedMotion());
    shape.style.opacity = '1';
    shape.style.width = `${String(on.offsetWidth)}px`;
    shape.style.transform = `translateX(${String(on.offsetLeft)}px)`;
  };
  // Only another tab in front moves the row: a row turned by hand stays where it was left while others change.
  useLayoutEffect(() => {
    turned.current = false;
    show(placed.current);
  }, [active]);
  useLayoutEffect(() => {
    place(placed.current);
    placed.current = true;
  });
  useEffect(() => {
    const box = list.current;
    if (box === null) return;
    // As wide as the window and what stands at its end leave it: the tab in front stays in sight, but a row turned away from it by hand stays where it is.
    const observer = new ResizeObserver(() => {
      if (!turned.current || sight.current.on) show(false);
      sight.current.width = box.clientWidth;
      place(false);
    });
    observer.observe(box);
    // A tab gets wider or narrower by itself (its name, what tells it from another): the one in front stays in sight, and the lens goes with it at once.
    const sizes = new ResizeObserver(() => {
      if (!turned.current && !slides.current) show(false);
      const on = box.querySelector<HTMLElement>(FRONT_TAB);
      const shape = lens.current;
      if (on === null || shape === null || (shape.style.width === `${String(on.offsetWidth)}px` && shape.style.transform === `translateX(${String(on.offsetLeft)}px)`)) return ends();
      place(false);
    });
    each.current = sizes;
    box.addEventListener('scroll', ends, { passive: true });
    // What got wider on the way there is seen to now.
    const arrives = (): void => {
      if (!slides.current) return;
      slides.current = false;
      if (!turned.current) show(false);
    };
    box.addEventListener('scrollend', arrives);
    const byHand = (): void => void (turned.current = true);
    box.addEventListener('touchmove', byHand, { passive: true });
    // Listened to here: the page's own wheel listeners cannot stop what a wheel does by itself.
    const turn = (event: WheelEvent): void => {
      if (event.ctrlKey) return;
      byHand();
      if (Math.abs(event.deltaY) <= Math.abs(event.deltaX) || box.scrollWidth <= box.clientWidth) return;
      event.preventDefault();
      box.scrollLeft += event.deltaMode === WheelEvent.DOM_DELTA_LINE ? event.deltaY * 32 : event.deltaY;
    };
    box.addEventListener('wheel', turn, { passive: false });
    return () => {
      observer.disconnect();
      sizes.disconnect();
      box.removeEventListener('scroll', ends);
      box.removeEventListener('scrollend', arrives);
      box.removeEventListener('touchmove', byHand);
      box.removeEventListener('wheel', turn);
    };
  }, []);

  useEffect(() => {
    const now = [...(list.current?.querySelectorAll(TABS) ?? [])];
    for (const tab of now) each.current?.observe(tab);
    return () => now.forEach((tab) => each.current?.unobserve(tab));
  }, [tabs]);

  const keys = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    const from = event.target as HTMLElement;
    if (!from.matches('.tab')) return;
    const at = tabs.indexOf(from.dataset['session'] ?? '');
    if (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) {
      event.preventDefault();
      return setMenu({ id: tabs[at], at: from });
    }
    const enters = event.key === 'Enter' || event.key === ' ';
    const id = tabs[enters ? at : ({ ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key] ?? -1)];
    if (id === undefined) return;
    event.preventDefault();
    // A tab that comes to the front gives the focus to its input: with the arrows it stays here, to go on.
    flushSync(() => actions.activate(id));
    if (enters) focusInput();
    else event.currentTarget.querySelector<HTMLElement>(`[data-session="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
  };

  return (
    <nav className="tabs" ref={bar} aria-label={t('会话|tabs')}>
      <RailMenu />
      <div
        className="tab-list"
        ref={list}
        role="tablist"
        onKeyDown={keys}
        onContextMenu={(event) => {
          const id = (event.target as Element).closest<HTMLElement>('.tab')?.dataset['session'];
          if (id === undefined) return;
          event.preventDefault();
          setMenu({ id, at: { x: event.clientX, y: event.clientY } });
        }}
      >
        <div className="lens" ref={lens} />
        {tabs.map((id, at) => (
          <SessionTab key={id} id={id} project={projects.get(id) ?? ''} on={active === id} stop={active === BENCH ? at === 0 : active === id} />
        ))}
      </div>
      <TabCard list={list} />
      {hidden === undefined ? null : <Waits {...hidden} />}
      <button type="button" className="tab-add" aria-label={t('新建会话')} title={t('新建会话')} onClick={() => void actions.newSession()} onContextMenu={(event) => (event.preventDefault(), setMenu({ id: undefined, at: event.currentTarget }))}>
        <Icon name="plus" />
      </button>
      <button type="button" className="tab-add more" data-act="new-ways" aria-haspopup="menu" aria-expanded={menu !== undefined && menu.id === undefined} aria-label={t('新建会话的方式')} title={t('选择项目，或从其他应用导入')} onClick={(event) => setMenu(menu !== undefined && menu.id === undefined ? undefined : { id: undefined, at: event.currentTarget })}>
        <Icon name="down" />
      </button>
      {/* One opened from another that is open takes its place: the other's closing, heard of later, is not its own. */}
      {menu === undefined ? null : <TabMenu key={menu.id ?? ''} id={menu.id} at={menu.at} onClose={() => setMenu((now) => (now === menu ? undefined : now))} />}
      <span className="rest" />
      {own ? null : <Where />}
    </nav>
  );
}

/** The rail's buttons, top to bottom: global things, none of them about the session in front. */
const RAIL: readonly { readonly id: typeof BENCH | Tool; readonly icon: IconName; readonly label: string }[] = [
  { id: BENCH, icon: 'grid', label: phrase('工作台') },
  { id: 'sessions', icon: 'clock', label: phrase('会话|tabs') },
  { id: 'tasks', icon: 'calendar', label: phrase('任务|window') },
  { id: 'memory', icon: 'book', label: phrase('记忆') },
  { id: 'skills', icon: 'bolt', label: phrase('技能') },
  // The same in both languages.
  { id: 'servers', icon: 'server', label: 'SSH' },
];
const SETTINGS = { id: 'settings', icon: 'sliders', label: phrase('设置') } as const;
/** A way of its own to one section of the settings, over their button. */
const MODELS = { id: 'models', icon: 'chip', label: phrase('模型|tool') } as const;
type RailItem = (typeof RAIL)[number] | typeof SETTINGS | typeof MODELS;
/** The settings are at the models, or at adding one. */
const atModels = ({ section, finding }: Nav): boolean => !finding && (section === 'models' || section === 'connect');
const pressRail = (id: RailItem['id']): void => {
  if (id === BENCH) return actions.activate(BENCH);
  if (id !== 'models' && id !== 'settings') return toggleSmallWindow(id);
  const { panels, active } = getState();
  const open = panels[active]?.tool === 'settings';
  const there = atModels(nav.get());
  // The lit one closes the window; the other one of the two goes to its own part of it.
  if (open && there === (id === 'models')) return toggleSmallWindow('settings');
  if (id === 'models') return openSettings('models');
  return there ? openSettings('general') : openSettings();
};
const { bench: BENCH_KEY, sessions: SESSIONS_KEY, settings: SETTINGS_KEY } = railKeys(bridge.platform);
const RAIL_KEYS: Readonly<Record<string, RailKey>> = { [BENCH]: BENCH_KEY, sessions: SESSIONS_KEY, settings: SETTINGS_KEY };

/**
 * The rail: a narrow column of round buttons under the title bar. The workbench is a page; the
 * others open small windows. Over the settings, the models, a part of them (`MODELS`); the tokens used of late (`railusage.tsx`), and a new version while there
 * is something to do about one (`newversion.tsx`). Waiting work counts on the workbench. One Tab stop for the whole rail; arrow keys, Home and
 * End move along it. Each has its name under it, and says its key beside it after a moment, or at once under the keyboard.
 */
function Rail() {
  const active = useStore((state) => state.active);
  const open = useStore((state) => state.panels[state.active]?.tool);
  const docked = useStore((state) => state.docks[state.active]?.open);
  const attention = useWaitingCount();
  const fresh = useNewVersion();
  const used = useUsed();
  const [last, setFocus] = useState<string>(BENCH);
  // Its button gone, the rail keeps its Tab stop.
  const focus = last === RAIL_UPDATE && !fresh ? SETTINGS.id : last;
  const models = nav.use(atModels);
  const needs = servers.use((now) => calling(now.list));
  const all = [...RAIL, SETTINGS];
  const button = (item: RailItem) => {
    // One is lit: a window of the whole app over the workbench is where the person is, not the workbench under it.
    const on = item.id === BENCH ? active === BENCH && !all.some((one) => one.id === open) : item === MODELS || item === SETTINGS ? open === 'settings' && models === (item === MODELS) : open === item.id || docked === item.id;
    const said = item.id === BENCH && attention > 0 ? t('{name}，{n} 项待处理', { name: t(item.label), n: attention }) : t(item.label);
    return (
      <button
        key={item.id}
        type="button"
        className={`rail-btn${on ? ' on' : ''}${item.id === BENCH ? ' home' : ''}`}
        data-tool={item.id === BENCH || item.id === 'models' ? undefined : item.id}
        data-rail={item.id}
        tabIndex={item.id === focus ? 0 : -1}
        aria-label={said}
        aria-keyshortcuts={RAIL_KEYS[item.id]?.said}
        {...(item.id === BENCH ? { 'aria-current': on ? ('page' as const) : undefined } : { 'aria-pressed': on })}
        onFocus={() => setFocus(item.id)}
        onClick={() => pressRail(item.id)}
      >
        <span className="face">
          <Icon name={item.icon} />
          {item.id === BENCH && attention > 0 ? <b className="count wait">{attention > 99 ? '99+' : attention}</b> : null}
          {item.id === 'servers' && needs > 0 ? <b className="count wait">{needs}</b> : null}
        </span>
        <span className="name" aria-hidden="true">
          {t(item.label)}
        </span>
        {RAIL_KEYS[item.id] === undefined ? null : (
          <span className="tip" aria-hidden="true">
            {RAIL_KEYS[item.id]!.shown}
          </span>
        )}
      </button>
    );
  };
  return (
    <nav
      className="rail"
      aria-label={t('主菜单')}
      onKeyDown={(event) => {
        const stops = [...event.currentTarget.querySelectorAll('button')].filter((one) => one.checkVisibility({ visibilityProperty: true }));
        const at = stops.indexOf(document.activeElement as HTMLButtonElement);
        const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? stops.length - 1 : undefined;
        if (to === undefined) return;
        event.preventDefault();
        stops[(to + stops.length) % stops.length]?.focus();
      }}
    >
      {RAIL.map(button)}
      <span className="grow" />
      {used ? <RailUsage on={open === RAIL_USAGE || docked === RAIL_USAGE} focus={focus} onFocus={setFocus} /> : null}
      <RailUpdate shown={fresh} stop={focus === RAIL_UPDATE} onFocus={() => setFocus(RAIL_UPDATE)} />
      {button(MODELS)}
      {button(SETTINGS)}
    </nav>
  );
}

/** Narrower than 640: the rail folds into one button at the start of the sessions' row, its menu holding the same. */
function RailMenu() {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const attention = useWaitingCount();
  const fresh = useNewVersion();
  const [update, setUpdate] = useState(false);
  useEffect(() => {
    if (!open) return;
    box.current?.querySelector<HTMLButtonElement>('.rail-pop:not([data-parting]) button')?.focus();
    const away = (event: MouseEvent): void => void (box.current?.contains(event.target as Node) === true || setOpen(false));
    window.addEventListener('mousedown', away);
    return () => window.removeEventListener('mousedown', away);
  }, [open]);
  const count = attention > 0 ? <b className="count wait">{attention > 99 ? '99+' : attention}</b> : null;
  return (
    <div
      className="rail-menu"
      ref={box}
      onKeyDown={(event) => {
        if (!open) return;
        const rows = [...(box.current?.querySelectorAll<HTMLButtonElement>('.rail-pop:not([data-parting]) button') ?? [])];
        const at = rows.indexOf(document.activeElement as HTMLButtonElement);
        const to = event.key === 'ArrowDown' ? at + 1 : event.key === 'ArrowUp' ? at - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : undefined;
        if (event.key === 'Escape') {
          setOpen(false);
          box.current?.querySelector<HTMLButtonElement>('.rail-btn')?.focus();
        } else if (to !== undefined) rows[(to + rows.length) % rows.length]?.focus();
        else return;
        event.preventDefault();
        event.stopPropagation();
      }}
    >
      <button type="button" className={open ? 'rail-btn on' : 'rail-btn'} title={open ? undefined : t('菜单')} aria-label={attention > 0 ? t('菜单，{n} 项待处理', { n: attention }) : fresh ? t('菜单，有新版本') : t('菜单')} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((was) => !was)}>
        <Icon name="list" />
        {count ?? (fresh ? <i className="dot unread" /> : null)}
      </button>
      {open ? (
        <Leaving className="rail-pop" role="menu" aria-label={t('主菜单')}>
          {[...RAIL, MODELS, SETTINGS].map((item) => (
            <Fragment key={item.id}>
              {item === MODELS ? <span className="rail-sep" aria-hidden="true" /> : null}
              {item === MODELS && fresh ? (
                <button
                  type="button"
                  role="menuitem"
                  className="new"
                  data-rail={RAIL_UPDATE}
                  onClick={() => {
                    setOpen(false);
                    // Where the keys go back to once its card is closed.
                    box.current?.querySelector<HTMLButtonElement>('.rail-btn')?.focus();
                    setUpdate(true);
                  }}
                >
                  <Icon name="renew" />
                  <span>{t('更新|rail')}</span>
                </button>
              ) : null}
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false);
                  pressRail(item.id);
                }}
              >
                <Icon name={item.icon} />
                <span>{t(item.label)}</span>
                {item.id === BENCH ? count : null}
              </button>
            </Fragment>
          ))}
        </Leaving>
      ) : null}
      {update ? <UpdateCard at={box.current!.querySelector('.rail-btn')!} onClose={() => setUpdate(false)} /> : null}
    </div>
  );
}

interface ToolButton {
  readonly id: Tool;
  readonly icon: IconName;
  readonly title: string;
  readonly label: string;
  readonly badge?: number;
  readonly idle?: boolean;
  readonly live?: boolean;
}

const membersOf = ofTurn((turn) => turn.items.flatMap((item) => (item.kind === 'work' ? item.calls.filter((call) => call.tool === 'member') : [])));

/**
 * The session's tools, in the drawing's order, never moved. What the session itself fills — changes, turns, members — is
 * quiet while there is nothing in it, and says so when opened; a browser, a terminal and the project's files are there
 * to be opened from the first moment.
 * `working`: members at work now, once the host has told of them; until then, the calls still waiting for one.
 * `terminals`: how many are open, and whether the agent uses one.
 * `browser`: its pages, and whether the agent is at work on one.
 */
function sessionTools(lines: readonly Line[], working: number | undefined, changed: number, terminals: { readonly open: number; readonly using: boolean }, browser: BrowserView | undefined): (ToolButton | 'gap')[] {
  const view = transcriptOf(lines);
  const members = view.turns.flatMap(membersOf);
  return [
    { id: 'changes', icon: 'diff', title: phrase('本会话的改动'), label: phrase('改动'), badge: changed, idle: changed === 0 },
    { id: 'turns', icon: 'undo', title: phrase('回到某一轮之前'), label: phrase('回退'), idle: view.turns.length === 0 },
    { id: 'members', icon: 'members', title: phrase('成员'), label: phrase('成员'), badge: working ?? members.filter((call) => call.result === undefined).length, idle: members.length === 0 },
    { id: 'browser', icon: 'browser', title: phrase('浏览器'), label: phrase('浏览器'), badge: browser?.pages.length ?? 0, live: browser?.working?.now === true },
    { id: 'terminal', icon: 'terminal', title: phrase('终端'), label: phrase('终端'), badge: terminals.open, live: terminals.using },
    { id: 'files', icon: 'files', title: phrase('项目文件和生成的文件'), label: phrase('文件') },
    'gap',
  ];
}

/**
 * The session's readings at the end of its tools: how full the context is, always, as a level and its per cent; how soon
 * the last answer began, how fast it writes, how much came from the cache and what is left with the model service, when
 * the person chose to see them (`readings`); the budget, when one is set. Bars move in front while it works.
 */
function Meters({ id, open, tools }: { readonly id: string; readonly open: boolean; /** Which tools stand beside them. */ readonly tools: string }) {
  const lines = useStore((state) => state.sessions[id]?.lines ?? NONE);
  const size = useStore((state) => state.sessions[id]?.window ?? 128_000);
  // Working, not waiting for the person: a turn blocked on a question is not at work.
  const working = useStore((state) => state.sessions[id]?.running === true && !state.questions.some((question) => question.session === id));
  const meters = useMemo(() => metersOf(lines, size), [lines, size]);
  const purse = usePurse(id, lines);
  const all = usePref('readings') === 'all';
  const model = useStore((state) => modelIn(state, id).name);
  const titled = useModelTitle();
  const balance = balanceIn(useBalance(id, model, all, working));
  const planned = least(useLeft(useStore((state) => state.settings?.models[model]?.plan !== undefined)));
  const { used, window: whole, setAside, estimated } = meters.context;
  // Set aside: what is in it now is known with the next request.
  const share = setAside === true ? 0 : used / whole;
  const context = setAside === true ? t('上下文：已压缩，下一步后更新') : t('上下文：{used} / {window} token（{percent}%）。达到 {handoff}% 时自动压缩。', { used: nearly(used, estimated), window: tokens(whole), percent: percent(share), handoff: percent(handoffAt(whole)) });
  const said = [
    context,
    meters.firstMs === undefined ? undefined : t('开始回复用时：{seconds}（最近一次）', { seconds: seconds(meters.firstMs) }),
    meters.speed === undefined ? undefined : t('输出速度：{n} token/s（最近几次）', { n: Math.round(meters.speed) }),
    meters.hit === undefined ? undefined : t('缓存命中：{percent}%', { percent: percent(meters.hit) }),
    balance === '' ? undefined : t('余额：{value}（{model}）', { value: balance, model: titled(model) }),
    t('用量上限：{value}', { value: purse.limit === undefined ? t('不限') : t('已用 {percent}%', { percent: percent(purse.spent / purse.limit) }) }),
  ].filter((line) => line !== undefined);
  const self = useRef<HTMLButtonElement>(null);
  useReadingsRoom(self, [all, ...said].join('\n'), tools);
  return (
    <button ref={self} type="button" data-tool="budget" className={`tool meters${open ? ' on' : ''}`} aria-pressed={open} aria-label={context} title={said.join('\n')} onClick={() => toggleSmallWindow('budget')}>
      {!all || meters.firstMs === undefined ? null : (
        <span className="m" data-m="first">
          <small>{t('开始回复用时')}</small>
          <b>{seconds(meters.firstMs)}</b>
        </span>
      )}
      {!all || meters.speed === undefined ? null : (
        <span className="m" data-m="speed">
          <b>{Math.round(meters.speed)}</b>
          <small className="unit">token/s</small>
        </span>
      )}
      {!all || meters.hit === undefined ? null : (
        <span className="m">
          <small>{t('缓存')}</small>
          <b>{percent(meters.hit)}%</b>
        </span>
      )}
      {balance === '' ? null : (
        <span className="m" data-m="balance">
          <small>{t('余额')}</small>
          <b>{balance}</b>
        </span>
      )}
      {planned === undefined ? null : (
        <span className="m" data-m="quota" title={`${planned.name} · ${t('剩余 {n}%', { n: planned.left })}`}>
          <small>{t('额度')}</small>
          <b>{planned.left}%</b>
        </span>
      )}
      {purse.limit === undefined ? null : (
        <span className="m" title={t('{used} / {limit} token', { used: tokens(purse.spent), limit: tokens(purse.limit) })}>
          <small>{t('用量')}</small>
          <b>{percent(purse.spent / purse.limit)}%</b>
        </span>
      )}
      <span className={share >= handoffAt(whole) ? 'context warn' : 'context'}>
        <LevelDot share={share} warn={share >= handoffAt(whole)} />
        <b>{setAside === true ? '—' : `${String(percent(share))}%`}</b>
      </span>
    </button>
  );
}

function Tools() {
  const active = useStore((state) => state.active);
  // The record only: words streaming in leave it as it is, so the row is not worked out again for each.
  const lines = useStore((state) => (state.active === BENCH ? undefined : (state.sessions[state.active]?.lines ?? NONE)));
  const open = useStore((state) => state.panels[state.active]?.tool);
  const docked = useStore((state) => state.docks[state.active]?.open);
  const working = useStore((state) => state.members[state.active]?.members.filter((one) => one.working).length);
  // As numbers, so a command printing in the background does not draw the row again.
  const jobs = work.use((now) => now.jobs[active]?.length ?? 0);
  const running = work.use((now) => now.jobs[active]?.filter((job) => job.ended === undefined).length ?? 0);
  const known = lines !== undefined;
  useEffect(() => void (known && refreshJobs(leadOf(active))), [active, known]);
  // A member's session: its turns are undone with its lead's, and it has no members of its own.
  const member = useStore((state) => state.sessions[state.active]?.member !== undefined);
  const { view: browser } = useBrowser(active);
  const terms = useTerminals(active, useStore((state) => state.sessions[state.active]?.project));
  const inTurn = useStore((state) => state.sessions[state.active]?.running === true);
  const news = useNews(useStore((state) => state.sessions[state.active]?.project));
  const changed = useChangedCount(active, lines, inTurn);
  const buttons = useMemo(() => (lines === undefined ? [] : sessionTools(lines, working, changed, terms, browser).filter((tool) => !member || tool === 'gap' || (tool.id !== 'turns' && tool.id !== 'members'))), [lines, working, member, changed, terms.open, terms.using, browser?.pages.length, browser?.working?.now]);
  const row = useRef<HTMLDivElement>(null);
  useGivesWay(row, '.tool', active, '.gap ~ .tool');
  return (
    // The workbench has no row of its own; the element stays, so what leaves room for it goes on measuring.
    <div ref={row} className="tools" role="toolbar" aria-label={t('工具')} hidden={active === BENCH}>
      {buttons.map((tool, at) =>
        tool === 'gap' ? (
          <span key={`gap${String(at)}`} className="gap" aria-hidden="true" />
        ) : (
          <button
            key={tool.id}
            type="button"
            data-tool={tool.id}
            className={`tool${open === tool.id || docked === tool.id ? ' on' : ''}${tool.idle === true ? ' idle' : ''}`}
            title={tool.id === 'changes' && news !== undefined ? `${t(tool.title)}\n${news.words}` : t(tool.title)}
            aria-pressed={open === tool.id || docked === tool.id}
            onClick={() => toggleSmallWindow(tool.id)}
          >
            <Icon name={tool.icon} />
            <span>{t(tool.label)}</span>
            {tool.badge !== undefined && tool.badge > 0 ? <b className="badge">{tool.badge}</b> : null}
            {tool.live === true ? <i className="live" /> : null}
            {tool.id === 'changes' && news !== undefined ? <i className={`dot news ${news.bad ? 'bad' : 'news-new'}`} role="img" aria-label={news.words} /> : null}
          </button>
        ),
      )}
      {active === BENCH ? null : <Meters id={active} open={open === 'budget'} tools={[...buttons.map((tool) => (tool === 'gap' ? tool : tool.id)), jobs > 0 && !member].join()} />}
      {jobs === 0 || member ? null : (
        <button type="button" data-tool="jobs" className={`tool jobs${open === 'jobs' || docked === 'jobs' ? ' on' : ''}${running === 0 ? ' idle' : ''}`} aria-pressed={open === 'jobs' || docked === 'jobs'} title={t('后台命令：{n} 条运行中', { n: running })} aria-label={t('后台命令：{n} 条运行中', { n: running })} onClick={() => toggleSmallWindow('jobs')}>
          <Icon name="background" />
          {running === 0 ? null : <b>{running}</b>}
        </button>
      )}
    </div>
  );
}

function Stage() {
  const active = useStore((state) => state.active);
  const full = useStore((state) => state.panels[state.active]?.full ?? false);
  const fills = useStore((state) => fillsPage(state.panels[state.active]));
  const say = over.use((now) => now.shown === 'input') && fills;
  /** On which side the session's small window is: the conversation stands beside it where there is room (`styles/beside.css`). */
  const beside = useStore(({ active, panels, corner }) => (active === BENCH || panels[active] === undefined || panels[active].full || wide(panels[active].tool) ? undefined : corner.endsWith('l') ? 'left' : 'right'));
  return (
    <main className={`stage${full ? ' full' : ''}`} data-beside={beside} data-fills={fills ? '' : undefined} data-say={say ? '' : undefined}>
      <SmallWindow />
      <Glancing />
      <Caught key={active} page>{active === BENCH ? <Workbench /> : <Conversation id={active} />}</Caught>
    </main>
  );
}

export function App() {
  /** A window stands open beside the conversation. */
  const docked = useStore((state) => state.docks[state.active]?.open !== undefined);
  const home = useStore((state) => state.active === BENCH);
  const app = useRef<HTMLDivElement>(null);

  // The floating tools and input leave room for themselves, however tall they are.
  useEffect(() => {
    const root = app.current;
    if (root === null) return;
    let roof: number | undefined;
    const observer = new ResizeObserver(() => {
      const tools = root.querySelector<HTMLElement>('.tools');
      const composer = root.querySelector<HTMLElement>('.composer');
      const height = tools?.offsetHeight;
      if (height !== undefined && height !== roof) root.style.setProperty('--tools-h', `${String((roof = height))}px`);
      if (composer !== null) setInputHeight(composer.offsetHeight);
    });
    for (const element of root.querySelectorAll('.tools, .composer, .page')) observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Keys: Esc closes a menu or the small window; ⌘/Ctrl+T a new session, ⌘/Ctrl+W closes the tab, with Shift and T the
  // last one closed again, ⌘/Ctrl+1…9 a tab. ⌃Tab is `tabswitch.tsx`'s.
  useEffect(() => {
    const keys = (event: KeyboardEvent): void => {
      const state = getState();
      const command = bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey;
      if (event.key === 'Escape') {
        // Held down, it is one press: what it closed does not make way for a refusal, or for the turn's end.
        if (event.repeat) return event.preventDefault();
        // What was opened to look something up closes before anything is answered or stopped. It is the first of two
        // presses: the one right after it stops the turn.
        const closed = lastEscape;
        lastEscape = performance.now();
        if (state.pop !== undefined) actions.setPop(undefined);
        else if (closeFind(state.active) || asides.closeCard(state.active)) event.preventDefault();
        else if (state.panels[state.active] !== undefined) escapeSmallWindow();
        else if (cardShown() !== undefined) {
          // Something waits in the input: Escape says no to a key, skips a question.
          const card = cardShown()!;
          lastEscape = undefined;
          if (card.kind === 'key') refuseShown();
          else passOver(card);
        } else {
          // Nothing to close: twice in a row stops the turn at work, or a command of the person's own
          // begun after it.
          const session = state.sessions[state.active];
          const first = session === undefined ? undefined : stopsFirst(session.lines, session.running);
          if (first === undefined) return;
          if (secondPress(closed, lastEscape)) {
            lastEscape = undefined;
            if (first === 'turn') void actions.stop();
            else void stopOwn(state.active, first.command);
          }
        }
        event.preventDefault();
      } else if (command && event.key === ',' && bridge.platform !== 'darwin') {
        // On macOS the menu's 设置… takes ⌘, (and sends sccode:open).
        event.preventDefault();
        toggleSmallWindow('settings');
      } else if (command && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        sessionsKey();
      } else if (isFind(event) && state.active !== BENCH) {
        event.preventDefault();
        openFind(state.active);
      } else if (isReopen(event, bridge.platform)) {
        event.preventDefault();
        void actions.reopen();
      } else if (command && event.key.toLowerCase() === 't') {
        event.preventDefault();
        void actions.newSession();
      } else if (command && event.key.toLowerCase() === 'w' && state.active !== BENCH) {
        event.preventDefault();
        actions.close(state.active);
      } else if (command && /^[1-9]$/.test(event.key)) {
        const order = [BENCH, ...state.tabs];
        const target = order[Number(event.key) - 1];
        if (target !== undefined) {
          event.preventDefault();
          actions.activate(target);
        }
      }
    };
    const clickAway = (event: MouseEvent): void => {
      if (getState().pop !== undefined && (event.target as HTMLElement).closest('.pop, .pick') === null) actions.setPop(undefined);
    };
    window.addEventListener('keydown', keys);
    window.addEventListener('mousedown', clickAway);
    return () => {
      window.removeEventListener('keydown', keys);
      window.removeEventListener('mousedown', clickAway);
    };
  }, []);

  return (
    <div className="app" ref={app}>
      <TitleBar />
      <div className="body">
        <Rail />
        <div className="main">
          <Tabs />
          <div className="page">
            <div className={`page-main${docked ? ' docked' : ''}${home ? ' home' : ''}`}>
              <Tools />
              <Stage />
              <Composer />
              <Notices />
            </div>
            <SideDock />
          </div>
        </div>
      </div>
      <Desk />
      <Programs />
      <TabSwitch />
      <Removing />
      <FarChooser />
    </div>
  );
}
