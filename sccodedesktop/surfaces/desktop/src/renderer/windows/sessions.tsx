/**
 * The sessions, and what is looked for among them, in one window: from the rail's second button or ⌘K / Ctrl+K. Down
 * its left the places to look in (`sessionplaces.tsx`); beside them the field, which has the keys when it opens, and
 * the sessions of that place by time. Typed: the same list holds what the words find (`foundrows.ts`).
 *
 * Thousands of them open at once: the list is what the host already told, and only the rows in view are drawn. While
 * the pointer is over it the order holds. The arrow keys move along the rows from the field, and in the list itself
 * once it has the focus, where a row's other keys work too.
 *
 * Several are chosen by the box at a row's head, a range with Shift, all with Cmd-A; then a press on a row chooses it,
 * so that a stray one does not lose the choice (Enter still opens). What is chosen is always among what is listed:
 * narrowed by words or folded away, the rest is let go, and nothing out of sight is archived or deleted.
 *
 * What the one gone to came to last can stand beside the list (`sessionlook.tsx`): asked for by the eye at a row or the
 * right arrow, and always where the window is enlarged. While it is seen, a press on a row shows that one; a second
 * press, or Enter, opens it.
 */

import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';

import type { MemoryView, SessionSummary } from '@sccode/session/protocol';

import { projectOf } from '../belongs.ts';
import { bench, useUnread, useWaiting } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { useSaid } from '../finding.ts';
import { Menu, type At, type MenuItem } from '../floating.tsx';
import { nameOf, wordsOf } from '../found.ts';
import { ASKED, foundIn, foundRows, type Group } from '../foundrows.ts';
import { askingOf, countsOf, FILTERS, fits, folderNames, folderPieces, historyOf, projectsOf, waitsOf, within, type DeletedView, type Listed } from '../historyrows.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { allOf, NONE_PICKED, pickOne, pickTo, stillThere, type Picked, type Progress } from '../picking.ts';
import { remove, useAskedOf } from '../removing.tsx';
import { carryOn, keep, restore } from '../sessionacts.ts';
import { awayItems, ownItems } from '../sessionitems.ts';
import { begin, change, clear, end, field, leave, toField, uncover, view } from '../sessionsview.ts';
import { archiveSessions, exportSessions } from '../several.ts';
import { commandsOf } from '../slash.ts';
import { actions, BENCH, getState, useStore } from '../store.ts';
import { called } from '../tabwords.ts';
import { Windowed, type WindowedHandle } from '../windowed.tsx';
import { PlaceChoice, Places } from './sessionplaces.tsx';
import { BringIn } from './bringin.tsx';
import { SessionLook } from './sessionlook.tsx';
import { heightOf, Row, type Acts, type Item, type Shown } from './sessionrows.tsx';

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
  const { open, query, filter, project, page, look } = view.use((now) => now);
  const full = useStore((state) => state.panels[state.active]?.full === true);
  const summaries = useStore((state) => state.summaries);
  const listed = useStore((state) => state.listedOnce);
  const projects = useStore((state) => state.projectViews);
  const active = useStore((state) => state.active);
  const here = useStore((state) => (state.active === BENCH ? state.projects[0] : state.sessions[state.active] === undefined ? undefined : projectOf(state.sessions[state.active]!)));
  const member = useStore((state) => state.sessions[state.active]?.member !== undefined);
  const turns = useStore((state) => state.sessions[state.active]?.lines.some((line) => line.kind === 'turn-start') ?? false);
  const running = useStore((state) => state.sessions[state.active]?.running === true);
  const unread = useUnread();
  const waiting = useWaiting();
  const doing = bench.use((now) => now.doing);
  const memory = useMemory(here);
  const askedOf = useAskedOf();
  const [deleted, setDeleted] = useState<readonly DeletedView[]>([]);
  const [renaming, setRenaming] = useState<string | undefined>();
  const [menu, setMenu] = useState<{ readonly summary: SessionSummary; readonly at: At } | undefined>();
  const [choosing, setChoosing] = useState(false);
  const [chosen, setChosen] = useState<Picked>(NONE_PICKED);
  const [busy, setBusy] = useState<Doing | undefined>();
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
    return () => {
      const now = document.activeElement;
      if (before instanceof HTMLElement && before.isConnected && (now === null || now === document.body || box.current?.contains(now) === true)) before.focus({ preventScroll: true });
      end();
    };
  }, []);
  useLayoutEffect(() => {
    if (page === undefined) toField();
  }, [page]);

  // ---------- what is listed

  const wanted = useDeferredValue(query);
  const words = useMemo(() => wordsOf(wanted), [wanted]);
  const typed = words.length > 0;
  const answer = useSaid(query, project, ASKED);
  const everything = useMemo((): Listed => ({ summaries: shown, deleted, waiting, unread }), [shown, deleted, waiting, unread]);
  const all = useMemo(() => within(everything, project), [everything, project]);
  // Of those the words find, while something is looked for: how many each place holds.
  const counted = useMemo(() => (typed ? foundIn(everything, words, answer?.said) : everything), [everything, typed, words, answer]);
  const counts = useMemo(() => countsOf(counted), [counted]);
  const asking = useMemo(() => askingOf(waiting), [waiting]);
  const picking = choosing || chosen.ids.size > 0;
  const items = useMemo((): readonly Item[] => {
    if (!typed) return historyOf({ ...all, filter, open, now: new Date() });
    if (filter === 'deleted') return historyOf({ ...foundIn(all, words, undefined), filter, open, now: new Date() });
    return foundRows({
      query: wanted,
      words,
      summaries: filter === 'all' ? all.summaries : all.summaries.filter((one) => fits(one, filter, asking, unread)),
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
  }, [typed, all, filter, open, wanted, words, picking, answer, more, projects, memory, here, active, member, turns, running, asking, unread]);

  const waits = useMemo(() => waitsOf(waiting), [waiting]);

  /** Those that can be gone to: not the names over them. */
  const stops = useMemo(() => items.flatMap((item, index) => (item.kind === 'head' ? [] : [index])), [items]);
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
  /** The session of the row gone to; of a task that ran several times, its latest. */
  const looked = useMemo(() => {
    const item = items[at];
    return item?.kind === 'session' ? item.summary : item?.kind === 'runs' ? item.its[0] : item?.kind === 'hit' || item?.kind === 'hits' ? summaries.find((one) => one.id === item.hit.session) : undefined;
  }, [items, at, summaries]);
  const sees = (): boolean => box.current?.querySelector('.ses-look')?.checkVisibility() === true;
  /** Where there is no room for both it stands in the place of the list. */
  const covers = (): boolean => sees() && box.current?.querySelector('.ses-list')?.checkVisibility({ visibilityProperty: true }) === false;
  const anew = useRef(false);
  useLayoutEffect(() => {
    // Not the first time: it is at its top then.
    if (anew.current) box.current?.querySelector('.ses-list')?.scrollTo({ top: 0 });
    anew.current = true;
    setCurrent(undefined);
    setMore({});
  }, [wanted, filter, project]);

  // ---------- choosing several

  const order = useMemo(() => items.flatMap((item) => (item.kind === 'session' ? [item.key] : [])), [items]);
  const picked = useMemo(() => stillThere(chosen, new Set(order)), [chosen, order]);
  useEffect(() => setChosen(picked), [picked]);
  const which = useMemo(() => items.flatMap((item) => (item.kind === 'session' && picked.ids.has(item.key) ? [item.summary] : [])), [items, picked]);
  /** One row, or with Shift from the last one to it. */
  const choose = (key: string, event: { readonly shiftKey: boolean }): void => {
    if (busy === undefined) setChosen((now) => (event.shiftKey ? pickTo(now, order, key) : pickOne(now, key)));
  };
  const letGo = (): void => {
    setChoosing(false);
    setChosen(NONE_PICKED);
  };
  // Escape lets go of the choice, then of the words, before it closes the window; Cmd-A is the list's, wherever in the window the focus is.
  const lookAway = (): void => {
    const stays = document.activeElement === field() && !covers();
    change({ look: false });
    if (!stays) latest.current.go(latest.current.at, true);
  };
  const front = useRef({ order, picking, away: page !== undefined, look, covers, lookAway });
  front.current = { order, picking, away: page !== undefined, look, covers, lookAway };
  useEffect(() => {
    const keys = (event: globalThis.KeyboardEvent): void => {
      const from = event.target instanceof HTMLElement ? event.target : undefined;
      if (front.current.away || event.isComposing || event.repeat || document.querySelector('.floating, .choices:popover-open') !== null || from?.classList.contains('rename') === true) return;
      const { covers, look, lookAway, picking } = front.current;
      if (event.key === 'Escape' && look && covers()) lookAway();
      else if (event.key === 'ArrowLeft' && look && !event.shiftKey && !event.metaKey && !event.ctrlKey && !event.altKey && from?.closest('.ses-look') != null) lookAway();
      else if (event.key === 'Escape' && picking) letGo();
      else if (event.key === 'Escape' && view.get().query !== '') {
        change({ query: '' });
        field()?.focus();
      } else if (event.key === 'Escape' && look) lookAway();
      else if (event.key.toLowerCase() === 'a' && adding(event) && !event.shiftKey && !event.altKey && (from === undefined || from === document.body || (from.closest('.panel') !== null && from.tagName !== 'INPUT')) && front.current.order.length > 0) setChosen(allOf(front.current.order));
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
      setBusy({ what, done, all });
      return halted.current;
    };
    if (all > 1) setBusy({ what, done: 0, all });
    await how(all > 1 ? told : () => {});
    setBusy(undefined);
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
  const toggle = (fold: string, now: boolean): void => change({ open: { ...open, [fold]: !now } });
  const enter = (item: Item | undefined): void => {
    switch (item?.kind) {
      case undefined:
        return;
      case 'session': {
        const { id } = item.summary;
        const turn = waits.get(id)?.turn;
        leave();
        return void (turn === undefined ? actions.open(id) : actions.openAt(id, turn));
      }
      case 'head':
        return;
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
  /** The one beside the list: where its row does something else, the session itself. */
  const openLooked = (): void => {
    const item = items[at];
    if (item?.kind === 'session' || item?.kind === 'hit') return enter(item);
    leave();
    if (looked !== undefined) void actions.open(looked.id);
  };
  // Where it takes the place of the list, the keys go to it.
  useLayoutEffect(() => {
    if (look && covers()) box.current?.querySelector<HTMLElement>('.ses-look footer .btn')?.focus();
  }, [look]);
  const place = (session: string): Element => document.querySelector(`[data-row="${session}"] ~ .end .more`) ?? document.body;

  /** What the rows do, by what is true when they are pressed: the rows themselves are drawn again only when they change. */
  const key = items[at]?.key;
  const latest = useRef({ enter, choose, picking, act, go, at, key, sees, lookAway });
  latest.current = { enter, choose, picking, act, go, at, key, sees, lookAway };
  /** The row that was shown when the pointer went down: to go to another is one thing, to open the one shown the next. */
  const shownThen = useRef<string | undefined>(undefined);
  const acts = useMemo(
    (): Acts => ({
      // Opens it, or chooses it while some are chosen or with the key held for that; Enter always opens.
      press: (item, event) => {
        if (item.kind === 'session' && event.detail > 0 && (latest.current.picking || event.shiftKey || adding(event))) latest.current.choose(item.key, event);
        else if ((item.kind === 'session' || item.kind === 'hit') && event.detail > 0 && shownThen.current !== item.key && latest.current.sees()) setCurrent(item.key);
        else latest.current.enter(item);
      },
      look: (item) => {
        const { key, lookAway } = latest.current;
        if (view.get().look && key === item.key) return lookAway();
        setCurrent(item.key);
        change({ look: true });
      },
      focused: (item) => setCurrent(item.key),
      pick: (item, event) => (setCurrent(item.key), latest.current.choose(item.key, event)),
      menu: (summary, from) => setMenu({ summary, at: from }),
      pin: (summary) => void keep(summary.id, { pinned: summary.pinned === undefined }),
      archive: (summary) => latest.current.act('archive', [summary], document.body),
      renamed: (back) => {
        setRenaming(undefined);
        if (back) latest.current.go(latest.current.at, true);
      },
      also: (run) => (leave(), run()),
    }),
    [],
  );
  // Those worked in last come first, and the pinned ones before them.
  const paths = useMemo(() => {
    const pinned = new Set(projects.flatMap((one) => (one.pinned === undefined ? [] : [one.path])));
    const latest = [...projectsOf(shown).keys()];
    return [...latest.filter((path) => pinned.has(path)), ...latest.filter((path) => !pinned.has(path)), ...(project === undefined || latest.includes(project) ? [] : [project])];
  }, [shown, projects, project]);
  const names = useMemo(() => folderNames(paths), [paths]);
  const pieces = useMemo(() => folderPieces(paths), [paths]);
  const places = useMemo(() => {
    const its = projectsOf(counted.summaries);
    return { counts, projects: paths.map((path) => ({ path, name: names.get(path)!, pieces: pieces.get(path)!, count: its.get(path) ?? 0 })), filter, project };
  }, [counted, counts, paths, names, pieces, filter, project]);
  const drawn = useMemo(
    (): Shown => ({ pieces, asking, waits, doing, unread, active, project: project === undefined, words, choosing: picking, picked: picked.ids, busy: busy !== undefined, hot: menu?.summary.id ?? askedOf, renaming, look }),
    [pieces, asking, waits, doing, unread, active, project, words, picking, picked, busy, menu, askedOf, renaming, look],
  );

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
    } else if (session !== undefined && event.key === 'ArrowRight') change({ look: true });
    else if (session !== undefined && event.key === 'ArrowLeft' && look) change({ look: false });
    else if (item !== undefined && 'fold' in item && ((event.key === 'ArrowRight' && !item.open) || (event.key === 'ArrowLeft' && item.open))) toggle(item.fold, item.open);
    // A letter typed on a row is one of the words: it goes on in the field.
    else if (event.key.length === 1 && event.key !== ' ' && !event.metaKey && !event.ctrlKey && !event.altKey) field()?.focus();
  };

  // ---------- drawn

  const looks = project !== undefined ? t('在 {name} 中搜索', { name: names.get(project) ?? nameOf(project) }) : filter === 'all' ? t('搜索会话、Agent 笔记、项目、功能和设置') : t('在「{name}」中搜索', { name: t(FILTERS[filter]) });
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
  if (page !== undefined)
    return (
      <div className="ses" ref={box}>
        <Places {...places} away />
        <div className="bring">
          <BringIn />
        </div>
      </div>
    );
  return (
    <div className={`ses${look ? ' look-on' : ''}${full ? ' look-full' : ''}`} ref={box}>
      <Places {...places} onGo={uncover} />
      <div className="ses-head">
        <PlaceChoice {...places} />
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
            aria-label={looks}
            placeholder={looks}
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
        </div>
        <button type="button" className="ses-choose" data-act="choose" aria-pressed={picking} onClick={() => (picking ? letGo() : setChoosing(true))}>
          {t('选择')}
        </button>
      </div>
      <div
        className={picking ? 'ses-list soft-end picking' : 'ses-list soft-end'}
        aria-busy={pending}
        {...on}
        onKeyDown={inList}
        onPointerDownCapture={() => (shownThen.current = key)}
        // The pointer moves the choice while the field has the keys, so that Enter opens what it is on.
        onPointerMove={(event) => {
          if (document.activeElement !== input.current || sees()) return;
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
            <p>{typed ? t('没有匹配的结果') : project !== undefined ? t('此项目暂无会话') : t('暂无「{name}」的会话', { name: t(FILTERS[filter]) })}</p>
            <button type="button" className="btn quiet small" data-act="all" onClick={() => (clear(), field()?.focus())}>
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
      {!picking ? null : <Chosen which={which} all={which.length > 0 && which.length === order.length} doing={busy} onAll={() => setChosen(allOf(order))} onNone={letGo} onStop={() => (halted.current = true)} act={(what, from) => act(what, which, from)} />}
      {!look && !full ? null : (
        <SessionLook summary={looked} waits={waits} asking={asking}>
          {looked === undefined ? null : (
            <button type="button" className="btn primary small" data-act="look-open" onClick={openLooked}>
              {t('打开会话')}
            </button>
          )}
          {!look ? null : (
            <button type="button" className="btn plain small" data-act="look-away" onClick={lookAway}>
              {t('收起')}
            </button>
          )}
        </SessionLook>
      )}
      {menu === undefined ? null : <Menu label={called(menu.summary)} at={menu.at} items={itemsFor(menu.summary)} onClose={() => setMenu(undefined)} />}
    </div>
  );
}
