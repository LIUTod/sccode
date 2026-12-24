/**
 * The sessions, and what is looked for among them, in one window: from the rail's second button or ⌘K / Ctrl+K. The
 * field on top has the keys when it opens. Nothing typed: what waits for the person, then every session, by time or by
 * project, those archived and deleted folded at the end. Typed: the same place holds what the words find
 * (`foundrows.ts`). Under the field, in one row that never changes places: which of them, how they are grouped,
 * choosing several.
 *
 * Thousands of them open at once: the list is what the host already told, and only the rows in view are drawn. While
 * the pointer is over it the order holds. The arrow keys move along the rows from the field, and in the list itself
 * once it has the focus, where a row's other keys work too.
 *
 * Several are chosen by the box at a row's head, a range with Shift, all with Cmd-A; then a press on a row chooses it,
 * so that a stray one does not lose the choice (Enter still opens). What is chosen is always among what is listed:
 * narrowed by words or folded away, the rest is let go, and nothing out of sight is archived or deleted.
 */

import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';

import type { MemoryView, SessionSummary } from '@sccode/session/protocol';

import { projectOf } from '../belongs.ts';
import { useWaiting } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { Choose } from '../choose.tsx';
import { Segmented } from '../controls.tsx';
import { useSaid } from '../finding.ts';
import { Menu, type At, type MenuItem } from '../floating.tsx';
import { nameOf, wordsOf } from '../found.ts';
import { ASKED, countsFound, foundRows, type Group } from '../foundrows.ts';
import { askingOf, countsOf, FILTERS, fits, folderNames, historyOf, within, type By, type DeletedView, type Filter, type Folds, type Listed } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { live } from '../live.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { allOf, NONE_PICKED, pickOne, pickTo, stillThere, type Picked, type Progress } from '../picking.ts';
import { remove, useAskedOf } from '../removing.tsx';
import { carryOn, restore } from '../sessionacts.ts';
import { awayItems, ownItems } from '../sessionitems.ts';
import { archiveSessions, exportSessions } from '../several.ts';
import { commandsOf } from '../slash.ts';
import { actions, BENCH, getState, useStore } from '../store.ts';
import { useTabs } from '../tabnames.ts';
import { called } from '../tabwords.ts';
import { Windowed, type WindowedHandle } from '../windowed.tsx';
import { heightOf, Row, type Acts, type Item, type Shown } from './sessionrows.tsx';

const KEPT = 'sccode.history';
interface View {
  readonly by: By;
  readonly open: Folds;
  readonly query: string;
  readonly filter: Filter;
  /** Only those of one project. */
  readonly project?: string | undefined;
}
const CLEAR = { query: '', filter: 'all', project: undefined } as const;
/** How they are grouped and folded is kept between launches; what was looked for is not. */
const view = live<View>({
  by: 'time',
  open: {},
  ...CLEAR,
  ...((): object => {
    try {
      return JSON.parse(localStorage.getItem(KEPT) ?? '{}') as object;
    } catch {
      return {};
    }
  })(),
});
const change = (what: Partial<View>): void => {
  view.set(what);
  const { by, open } = view.get();
  if ('by' in what || 'open' in what) localStorage.setItem(KEPT, JSON.stringify({ by, open }));
};
/** After something was opened from it, what was looked for stands this long: the next one found is one press away. Closed otherwise, it begins anew. */
const STANDS_MS = 5 * 60_000;
let stands = 0;
const begin = (): void => {
  if (Date.now() > stands) view.set(CLEAR);
  stands = 0;
};

const FIELD = '.is-sessions .ses-find input';
const field = (): HTMLInputElement | null => document.querySelector<HTMLInputElement>(FIELD);
const isOpen = (): boolean => getState().panels[getState().active]?.tool === 'sessions';
function toField(): void {
  field()?.focus();
  field()?.select();
}
/** Opens the window, with words to look for or at the sessions of one project. */
export function openSessions(at: { readonly query?: string; readonly project?: string } = {}): void {
  change({ ...CLEAR, ...at });
  stands = Date.now() + STANDS_MS;
  if (isOpen()) toField();
  else toggleSmallWindow('sessions');
}
/** ⌘K / Ctrl+K: the window with its field ready; pressed there, it closes. */
export function sessionsKey(): void {
  if (!isOpen()) toggleSmallWindow('sessions');
  else if (document.activeElement === field()) closeSmallWindow();
  else toField();
}

/** The order as it was when the pointer came in: a session that grows meanwhile stays where it is. */
function useHeld(summaries: readonly SessionSummary[]): { readonly shown: readonly SessionSummary[]; readonly on: { readonly onPointerEnter: () => void; readonly onPointerLeave: () => void } } {
  const [from, setFrom] = useState<readonly SessionSummary[] | undefined>();
  const shown = useMemo(() => {
    if (from === undefined || from === summaries) return summaries;
    const was = new Map(from.map((one) => [one.id, one.updated]));
    return summaries.map((one) => ((updated) => (updated === undefined || updated === one.updated ? one : { ...one, updated }))(was.get(one.id)));
  }, [summaries, from]);
  return { shown, on: { onPointerEnter: () => setFrom(getState().summaries), onPointerLeave: () => setFrom(undefined) } };
}

/** What is held to add to a choice: the system's own key for it. */
const adding = (event: { readonly metaKey: boolean; readonly ctrlKey: boolean }): boolean => (bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey);

interface Doing {
  readonly what: 'export' | 'archive' | 'delete';
  readonly done: number;
  readonly all: number;
}
/** What can be done to those chosen; while it is done, how far it is. Always at the foot of the window. */
function Chosen({ which, all, doing, onAll, onNone, onStop, act }: { readonly which: readonly SessionSummary[]; readonly all: boolean; readonly doing: Doing | undefined; readonly onAll: () => void; readonly onNone: () => void; readonly onStop: () => void; readonly act: (what: Doing['what'], at: Element) => void }) {
  const none = which.length === 0;
  const name = (what: Doing['what']): string => (what === 'export' ? t('导出…') : what === 'delete' ? t('删除…') : none || which.some((one) => one.archived === undefined) ? t('归档') : t('取消归档'));
  const how = doing === undefined ? undefined : { done: doing.done, all: doing.all };
  return (
    <div className="chosen-bar" role="toolbar" aria-label={t('对所选会话的操作')}>
      <button type="button" role="checkbox" className="pick-box" aria-checked={all ? true : none ? false : 'mixed'} aria-label={t('全选')} title={t('全选')} disabled={doing !== undefined} onClick={() => (all ? onNone() : onAll())}>
        {all ? <Icon name="check" /> : none ? null : <Icon name="minus" />}
      </button>
      <span className="said" role="status">
        {doing === undefined ? t('已选 {n} 个', { n: which.length }) : doing.what === 'export' ? t('正在导出 {done}/{all}', how) : doing.what === 'archive' ? t('正在更改 {done}/{all}', how) : t('正在删除 {done}/{all}', how)}
      </span>
      {(['export', 'archive', 'delete'] as const).map((what) => (
        <button key={what} type="button" className={`btn quiet small${what === 'delete' ? ' bad' : ''}`} data-act={`several-${what}`} disabled={doing !== undefined || none} onClick={(event) => act(what, event.currentTarget)}>
          {name(what)}
        </button>
      ))}
      {doing?.what === 'export' ? (
        <button type="button" className="btn quiet small" data-act="several-stop" onClick={onStop}>
          {t('停止')}
        </button>
      ) : (
        <button type="button" className="icon" aria-label={t('取消选择')} title={t('取消选择（Esc）')} disabled={doing !== undefined} onClick={onNone}>
          <Icon name="x" />
        </button>
      )}
    </div>
  );
}

/** What the skills and notes are: asked for when the window opens. */
function useMemory(here: string | undefined): MemoryView | undefined {
  const [memory, setMemory] = useState<MemoryView | undefined>();
  useEffect(() => void actions.ask({ kind: 'memory', ...(here === undefined ? {} : { project: here }) }).then((found) => 'memory' in found && setMemory(found.memory)), [here]);
  return memory;
}

export function Sessions() {
  // Before anything follows the view: nothing is drawn twice.
  useState(begin);
  const { by, open, query, filter, project } = view.use((now) => now);
  const summaries = useStore((state) => state.summaries);
  const listed = useStore((state) => state.listedOnce);
  const projects = useStore((state) => state.projectViews);
  const active = useStore((state) => state.active);
  const here = useStore((state) => (state.active === BENCH ? state.projects[0] : state.sessions[state.active] === undefined ? undefined : projectOf(state.sessions[state.active]!)));
  const member = useStore((state) => state.sessions[state.active]?.member !== undefined);
  const turns = useStore((state) => state.sessions[state.active]?.lines.some((line) => line.kind === 'turn-start') ?? false);
  const running = useStore((state) => state.sessions[state.active]?.running === true);
  const unread = useStore((state) =>
    Object.values(state.sessions)
      .filter((session) => session.unread && !session.running)
      .map((session) => session.id)
      .join(' '),
  );
  const waiting = useWaiting();
  const tabs = useTabs();
  const memory = useMemory(here);
  const askedOf = useAskedOf();
  const [deleted, setDeleted] = useState<readonly DeletedView[]>([]);
  const [renaming, setRenaming] = useState<string | undefined>();
  const [menu, setMenu] = useState<{ readonly summary: SessionSummary; readonly at: At } | undefined>();
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<Picked>(NONE_PICKED);
  const [doing, setDoing] = useState<Doing | undefined>();
  const [more, setMore] = useState<Readonly<Partial<Record<Group, boolean>>>>({});
  const [current, setCurrent] = useState<string | undefined>();
  const halted = useRef(false);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<WindowedHandle>(null);
  const box = useRef<HTMLDivElement>(null);
  const { shown, on } = useHeld(summaries);

  const refreshDeleted = (): void => void actions.ask({ kind: 'deleted-sessions' }).then((answer) => 'deleted' in answer && setDeleted(answer.deleted));
  useEffect(refreshDeleted, []);
  // The field has the focus while the window is open; closed, it is where it was before.
  useLayoutEffect(() => {
    const before = document.activeElement;
    toField();
    return () => {
      const now = document.activeElement;
      if (before instanceof HTMLElement && before.isConnected && (now === null || now === document.body || box.current?.contains(now) === true)) before.focus({ preventScroll: true });
      if (Date.now() > stands) view.set(CLEAR);
    };
  }, []);

  // ---------- what is listed

  const wanted = useDeferredValue(query);
  const words = useMemo(() => wordsOf(wanted), [wanted]);
  const typed = words.length > 0;
  const answer = useSaid(query, project, ASKED);
  const all = useMemo((): Listed => within({ summaries: shown, deleted, waiting, tabs }, project), [shown, deleted, waiting, tabs, project]);
  const counts = useMemo(() => (typed ? countsFound(all, words, answer?.said) : countsOf(all)), [all, typed, words, answer]);
  const asking = useMemo(() => askingOf(waiting), [waiting]);
  const picking = choosing || chosen.ids.size > 0;
  const items = useMemo((): readonly Item[] => {
    if (!typed) return historyOf({ ...all, by, filter, open, now: new Date() });
    const opened = new Set(all.tabs.map((tab) => tab.id));
    return foundRows({
      query: wanted,
      words,
      summaries: filter === 'all' ? all.summaries : all.summaries.filter((one) => (filter === 'open' ? opened.has(one.id) : fits(one, filter, asking))),
      narrowed: filter !== 'all',
      choosing: picking,
      said: answer?.said,
      more,
      open,
      projects,
      memory,
      here,
      functions: commandsOf(memory?.skills ?? [], { session: active !== BENCH && !member, turns: turns && !member, open: active !== BENCH, running }).filter((item) => item.group !== 'look'),
    });
  }, [typed, all, by, filter, open, wanted, words, picking, answer, more, projects, memory, here, active, member, turns, running, asking]);

  /** Those that can be gone to: not the names over them. */
  const stops = useMemo(() => items.flatMap((item, index) => (item.kind === 'head' && item.fold === undefined ? [] : [index])), [items]);
  const at = useMemo(() => {
    const kept = current === undefined ? -1 : items.findIndex((item) => item.key === current);
    // Nothing gone to yet: the first there is, but not the one in front, where the person is already.
    return kept >= 0 ? kept : (stops.find((index) => items[index]!.key !== active) ?? stops[0] ?? -1);
  }, [items, stops, current, active]);
  const id = 'sessions-list';
  // Set here, not where the field is drawn: that is before the row is known.
  useLayoutEffect(() => {
    if (at < 0) input.current?.removeAttribute('aria-activedescendant');
    else input.current?.setAttribute('aria-activedescendant', `${id}-${String(at)}`);
  });
  const anew = useRef(false);
  useLayoutEffect(() => {
    // Not the first time: it is at its top then.
    if (anew.current) box.current?.querySelector('.ses-list')?.scrollTo({ top: 0 });
    anew.current = true;
    setCurrent(undefined);
    setMore({});
  }, [wanted, filter, by, project]);

  // ---------- choosing several

  const order = useMemo(() => items.flatMap((item) => (item.kind === 'session' ? [item.key] : [])), [items]);
  const picked = useMemo(() => stillThere(chosen, new Set(order)), [chosen, order]);
  useEffect(() => setChosen(picked), [picked]);
  const which = useMemo(() => items.flatMap((item) => (item.kind === 'session' && picked.ids.has(item.key) ? [item.summary] : [])), [items, picked]);
  /** One row, or with Shift from the last one to it. */
  const choose = (key: string, event: { readonly shiftKey: boolean }): void => {
    if (doing === undefined) setChosen((now) => (event.shiftKey ? pickTo(now, order, key) : pickOne(now, key)));
  };
  const letGo = (): void => {
    setChoosing(false);
    setChosen(NONE_PICKED);
  };
  // Escape lets go of the choice, then of the words, before it closes the window; Cmd-A is the list's, wherever in the window the focus is.
  const front = useRef({ order, picking });
  front.current = { order, picking };
  useEffect(() => {
    const keys = (event: globalThis.KeyboardEvent): void => {
      const from = event.target instanceof HTMLElement ? event.target : undefined;
      if (event.isComposing || event.repeat || document.querySelector('.floating, .choices:popover-open') !== null || from?.classList.contains('rename') === true) return;
      if (event.key === 'Escape' && front.current.picking) letGo();
      else if (event.key === 'Escape' && view.get().query !== '') {
        change({ query: '' });
        field()?.focus();
      } else if (event.key.toLowerCase() === 'a' && adding(event) && !event.shiftKey && !event.altKey && (from === undefined || from === document.body || (from.closest('.panel') !== null && from.tagName !== 'INPUT')) && front.current.order.length > 0) setChosen(allOf(front.current.order));
      else return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    window.addEventListener('keydown', keys, true);
    return () => window.removeEventListener('keydown', keys, true);
  }, []);
  /** Done to these, with how far it is where there are more than a few. */
  const doTo = async (what: Doing['what'], those: readonly SessionSummary[], how: (told: Progress) => Promise<unknown>): Promise<void> => {
    halted.current = false;
    const all = those.length;
    const told = (done: number): boolean => {
      setDoing({ what, done, all });
      return halted.current;
    };
    if (all > 1) setDoing({ what, done: 0, all });
    await how(all > 1 ? told : () => {});
    setDoing(undefined);
    if (what !== 'export' && all > 1) letGo();
  };
  const putAway = (those: readonly SessionSummary[]): Promise<void> => doTo('archive', those, (told) => archiveSessions(those, those.some((one) => one.archived === undefined), told));
  const act = (what: Doing['what'], those: readonly SessionSummary[], from: At): void => {
    if (what === 'delete') remove(those, from, refreshDeleted, (how) => doTo('delete', those, how));
    else if (what === 'archive') void putAway(those);
    else void doTo('export', those, (told) => exportSessions(those, told));
  };

  // ---------- going to a row, and what a press on it does

  const go = (index: number, focus: boolean): void => {
    const item = items[index];
    if (item === undefined) return;
    setCurrent(item.key);
    list.current?.show(index);
    // Drawn at the next turn when it was out of view: found by its place then.
    if (focus) requestAnimationFrame(() => requestAnimationFrame(() => list.current?.show(index)?.querySelector<HTMLElement>('[data-row]')?.focus({ preventScroll: true })));
  };
  /** So many rows on, or back; round at the ends where there are few, as with what words find. */
  const step = (by: number, focus: boolean): number => {
    const from = stops.indexOf(at);
    const to = typed && Math.abs(by) === 1 ? (from + by + stops.length) % stops.length : Math.max(0, Math.min(stops.length - 1, from + by));
    if (stops[to] !== undefined) go(stops[to], focus);
    return stops[to] ?? -1;
  };
  /** The window gives way to what is opened; what was looked for stands for a while. */
  const leave = (): void => {
    stands = Date.now() + STANDS_MS;
    actions.closePanel();
  };
  const toggle = (fold: string, now: boolean): void => change({ open: { ...open, [fold]: !now } });
  const enter = (item: Item | undefined): void => {
    switch (item?.kind) {
      case undefined:
        return;
      case 'session':
      case 'tab': {
        const session = item.kind === 'tab' ? item.tab.id : item.summary.id;
        leave();
        return void (item.waits?.turn === undefined ? actions.open(session) : actions.openAt(session, item.waits.turn));
      }
      case 'head':
        return item.fold === undefined ? undefined : toggle(item.fold, item.open === true);
      case 'runs':
      case 'hits':
        return toggle(item.fold, item.open);
      case 'deleted':
        return void restore(item.view.id).then(refreshDeleted);
      case 'hit':
        leave();
        return void actions.openAt(item.hit.session, item.hit.turn, words);
      case 'found':
        leave();
        return item.run();
      case 'rest':
        return setMore({ ...more, [item.of]: true });
    }
  };
  const place = (session: string): Element => document.querySelector(`[data-row="${session}"] ~ .end .more`) ?? document.body;

  /** What the rows do, by what is true when they are pressed: the rows themselves are drawn again only when they change. */
  const latest = useRef({ enter, choose, picking, act, go, at, setCurrent });
  latest.current = { enter, choose, picking, act, go, at, setCurrent };
  const acts = useMemo(
    (): Acts => ({
      // Opens it, or chooses it while some are chosen or with the key held for that; Enter always opens.
      press: (item, event) => (item.kind === 'session' && event.detail > 0 && (latest.current.picking || event.shiftKey || adding(event)) ? latest.current.choose(item.key, event) : latest.current.enter(item)),
      focused: (item) => setCurrent(item.key),
      pick: (item, event) => (setCurrent(item.key), latest.current.choose(item.key, event)),
      menu: (summary, from) => setMenu({ summary, at: from }),
      archive: (summary) => latest.current.act('archive', [summary], document.body),
      renamed: (back) => {
        setRenaming(undefined);
        if (back) latest.current.go(latest.current.at, true);
      },
      begin: (path) => void actions.newSession(path),
      also: (run) => (leave(), run()),
    }),
    [],
  );
  const names = useMemo(() => folderNames([...new Set([...(here === undefined ? [] : [here]), ...shown.map(projectOf), ...tabs.map((tab) => tab.project)])].filter((path) => path !== '')), [here, shown, tabs]);
  const drawn = useMemo((): Shown => ({ names, asking, unread: new Set(unread.split(' ')), active, here, words, choosing: picking, picked: picked.ids, busy: doing !== undefined, hot: menu?.summary.id ?? askedOf, renaming }), [asking, unread, active, here, words, picking, picked, doing !== undefined, menu, askedOf, renaming, names]);

  const itemsFor = (summary: SessionSummary): (MenuItem | null)[] => {
    // On one of several chosen, it is about all of them.
    if (picked.ids.size > 1 && picked.ids.has(summary.id))
      return [
        { id: 'export', icon: 'export', name: t('导出 {n} 个…', { n: which.length }), run: () => act('export', which, place(summary.id)) },
        null,
        { id: 'archive', icon: 'archive', name: which.some((one) => one.archived === undefined) ? t('归档 {n} 个', { n: which.length }) : t('取消归档 {n} 个', { n: which.length }), run: () => act('archive', which, place(summary.id)) },
        { id: 'delete', icon: 'trash', name: t('删除 {n} 个…', { n: which.length }), danger: true, run: () => act('delete', which, place(summary.id)) },
      ];
    return [
      { id: 'open', icon: 'clock', name: t('打开'), run: () => (leave(), void actions.open(summary.id)) },
      ...(summary.turn > 0 ? [{ id: 'fork', icon: 'branch', name: t('从末尾另开'), note: t('原会话不变'), run: () => (leave(), void carryOn(summary.id, summary.turn)) } satisfies MenuItem] : []),
      null,
      ...ownItems(summary, () => setRenaming(summary.id)),
      null,
      ...awayItems(
        summary,
        () => act('archive', [summary], document.body),
        () => act('delete', [summary], place(summary.id)),
      ),
    ];
  };

  // ---------- the keys

  const inField = (event: KeyboardEvent): void => {
    if (event.nativeEvent.isComposing || stops.length === 0) return;
    const by = { ArrowDown: 1, ArrowUp: -1, PageDown: 10, PageUp: -10 }[event.key];
    if (by !== undefined && !event.shiftKey) step(by, false);
    else if (event.key === 'Enter') enter(items[at]);
    else return;
    event.preventDefault();
  };
  const inList = (event: KeyboardEvent): void => {
    if ((event.target as HTMLElement).tagName === 'INPUT') return;
    const item = items[at];
    const session = item?.kind === 'session' ? item : undefined;
    const by = { ArrowDown: 1, ArrowUp: -1, Home: -items.length, End: items.length, PageDown: 10, PageUp: -10 }[event.key];
    if (by !== undefined) {
      event.preventDefault();
      // Up from the first row: back to the words looked for.
      if (event.key === 'ArrowUp' && at === stops[0]) return toField();
      const there = items[step(by, true)];
      // With Shift, the rows gone over are chosen; from the one it was on, when none was yet.
      if (event.shiftKey && there?.kind === 'session') setChosen((now) => pickTo(now.ids.size === 0 && session !== undefined ? pickOne(now, session.key) : now, order, there.key));
    } else if (session !== undefined && event.key === ' ') {
      event.preventDefault();
      choose(session.key, event);
    } else if (session !== undefined && event.key === 'F2') setRenaming(session.summary.id);
    else if (session !== undefined && (event.key === 'Delete' || (event.key === 'Backspace' && event.metaKey))) act('delete', which.length > 0 ? which : [session.summary], place(session.summary.id));
    else if (session !== undefined && (event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey))) {
      event.preventDefault();
      setMenu({ summary: session.summary, at: place(session.summary.id) });
    } else if (item !== undefined && 'fold' in item && item.fold !== undefined && ((event.key === 'ArrowRight' && item.open === false) || (event.key === 'ArrowLeft' && item.open === true))) toggle(item.fold, item.open);
    // A letter typed on a row is one of the words: it goes on in the field.
    else if (event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey && !event.altKey) field()?.focus();
  };

  // ---------- drawn

  const filters = (Object.keys(FILTERS) as Filter[]).map((value) => ({ value, name: t(FILTERS[value]), ...(value === 'all' ? {} : { count: counts[value] }) }));
  const only = project ?? here;
  const none = items.length === 0;
  const pending = typed && (answer === undefined || answer.query !== query);
  const rows = useMemo(
    () => (
      <Windowed<Item> items={items} height={heightOf} keep={at} handle={list} grid={id} label={t('会话|tabs')}>
        {(item, index) => <Row item={item} tab={index === at ? 0 : -1} shown={drawn} acts={acts} />}
      </Windowed>
    ),
    [items, at, drawn, acts],
  );
  return (
    <div className="ses" ref={box}>
      <div className="ses-head">
        <div className="ses-find">
          <Icon name="search" />
          <input
            ref={input}
            className="search"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-haspopup="grid"
            aria-controls={id}
            aria-label={t('搜索会话、笔记、项目、功能和设置')}
            placeholder={t('搜索会话、笔记、项目、功能和设置')}
            spellCheck={false}
            value={query}
            onChange={(event) => change({ query: event.target.value })}
            onKeyDown={inField}
          />
          {query === '' ? null : (
            <button type="button" className="icon" data-act="clear" aria-label={t('清除')} title={t('清除')} onClick={() => (change({ query: '' }), field()?.focus())}>
              <Icon name="x" />
            </button>
          )}
          {only === undefined ? null : (
            <button type="button" className="ses-within" title={only} aria-pressed={project !== undefined} onClick={() => (change({ project: project === undefined ? only : undefined }), field()?.focus())}>
              {project === undefined ? t('全部项目') : t('仅 {name}', { name: nameOf(project) })}
            </button>
          )}
        </div>
        <div className="ses-bar">
          <span className="ses-show">
            <Segmented<Filter> label={t('显示')} options={filters} value={filter} onChange={(value) => change({ filter: value })} />
          </span>
          <span className="ses-show few">
            <Choose small label={t('显示')} value={filter} options={filters.map(({ value, name, count }) => ({ value, name: count === undefined ? name : `${name} ${String(count)}` }))} onChange={(value) => change({ filter: value as Filter })} />
          </span>
          <span className="ses-by" inert={typed || filter === 'open'}>
            <Segmented<By>
              label={t('分组')}
              options={[
                { value: 'time', name: t('按时间') },
                { value: 'project', name: t('按项目') },
              ]}
              value={by}
              onChange={(value) => change({ by: value })}
            />
          </span>
          <button type="button" className="ses-choose" data-act="choose" aria-pressed={picking} onClick={() => (picking ? letGo() : setChoosing(true))}>
            {t('选择')}
          </button>
        </div>
      </div>
      <div
        className={picking ? 'ses-list soft-end picking' : 'ses-list soft-end'}
        aria-busy={pending}
        {...on}
        onKeyDown={inList}
        // The pointer moves the choice while the field has the keys, so that Enter opens what it is on.
        onPointerMove={(event) => {
          if (document.activeElement !== input.current) return;
          const key = (event.target as Element).closest('.windowed > div')?.querySelector<HTMLElement>('[data-row]')?.dataset['row'];
          if (key !== undefined && key !== items[at]?.key) setCurrent(key);
        }}
      >
        {!none ? (
          rows
        ) : !listed ? (
          <div className="page-none late">
            <p>{t('加载中…')}</p>
          </div>
        ) : typed || filter !== 'all' || project !== undefined ? (
          <div className="page-none">
            <p>{typed ? t('没有匹配的结果') : filter === 'all' ? t('此项目暂无会话') : t('暂无「{name}」的会话', { name: t(FILTERS[filter]) })}</p>
            <button type="button" className="btn quiet small" data-act="all" onClick={() => (change(CLEAR), field()?.focus())}>
              {t('显示全部会话')}
            </button>
          </div>
        ) : (
          <div className="page-none">
            <p>{t('暂无会话')}</p>
            <button type="button" className="btn primary small" onClick={() => (leave(), void actions.newSession())}>
              {t('新会话')}
            </button>
          </div>
        )}
      </div>
      {!picking ? null : <Chosen which={which} all={which.length > 0 && which.length === order.length} doing={doing} onAll={() => setChosen(allOf(order))} onNone={letGo} onStop={() => (halted.current = true)} act={(what, from) => act(what, which, from)} />}
      {menu === undefined ? null : <Menu label={called(menu.summary)} at={menu.at} items={itemsFor(menu.summary)} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
