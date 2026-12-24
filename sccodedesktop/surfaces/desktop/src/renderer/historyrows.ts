/**
 * The sessions as rows (`windows/sessions.tsx`): what waits for the person first, the pinned ones, then by time or by
 * project; the archived and the deleted ones folded at the end; a scheduled task that ran several times one row.
 * Narrowed by how they stand. Pure: what is drawn can be checked without a window, and a list of thousands is worked
 * out in one pass. What words find is in `found.ts`.
 */

import type { Response, SessionSummary } from '@sccode/session/protocol';

import { projectOf } from './belongs.ts';
import { goalWaits, WAITING_DOTS, WAITING_TAGS, type WaitingRow } from './benchrows.ts';
import type { Marked } from './found.ts';
import { phrase, t } from './i18n.ts';
import type { TabOf } from './tabwords.ts';
import { dayName } from './when.ts';

export type DeletedView = Extract<Response, { deleted: unknown }>['deleted'][number];
export type Filter = 'all' | 'waiting' | 'running' | 'failed' | 'open' | 'schedule';
export type By = 'time' | 'project';
/** By session: what it waits on the person for. */
export type Asking = ReadonlyMap<string, WaitingRow['kind']>;

/** What there is to list. */
export interface Listed {
  readonly summaries: readonly SessionSummary[];
  readonly deleted: readonly DeletedView[];
  readonly waiting: readonly WaitingRow[];
  /** The open tabs, in their order: a member's and one nothing was said in too, which are not among the sessions. */
  readonly tabs: readonly TabOf[];
}
export interface HistoryAsked extends Listed {
  readonly by: By;
  readonly filter: Filter;
  /** Groups the person opened or folded, by the project's path, `archived`, `deleted` or a task's `fold`. */
  readonly open: Folds;
  readonly now: Date;
}
export type Folds = Readonly<Record<string, boolean | undefined>>;

/** What a session waits on the person for: the first of it, and how much more there is. */
export interface Waits {
  readonly dot: string;
  readonly tag: string;
  readonly why: string;
  /** The turn it came up in, for one that is over. */
  readonly turn?: number;
  readonly more: number;
}

export type HistoryItem =
  | { readonly kind: 'head'; readonly key: string; readonly name: string; readonly date?: string; readonly count?: number; readonly open?: boolean; readonly fold?: string; readonly title?: string; /** The folder the group is of: a session can be begun in it. */ readonly project?: string; /** Said at its end; `busy`: only when it takes a while. */ readonly note?: string; readonly hint?: string; readonly busy?: true }
  | SessionItem
  /** A scheduled task by its runs, the latest first: they are under it once it is open. */
  | { readonly kind: 'runs'; readonly key: string; readonly fold: string; readonly open: boolean; readonly name: string; readonly its: readonly SessionSummary[]; readonly project: boolean; readonly today: boolean }
  /** An open tab that is not among the sessions. */
  | { readonly kind: 'tab'; readonly key: string; readonly tab: Pick<TabOf, 'id' | 'title' | 'project'>; readonly waits?: Waits }
  | { readonly kind: 'deleted'; readonly key: string; readonly view: DeletedView };
export interface SessionItem {
  readonly kind: 'session';
  readonly key: string;
  readonly summary: SessionSummary;
  /** Its group does not say which project. */
  readonly project: boolean;
  /** Its group says the day: the time alone is enough. */
  readonly today: boolean;
  /** One of the runs of the task over it. */
  readonly run?: true;
  readonly waits?: Waits;
  /** Found by words: where in its name they are. */
  readonly found?: Marked;
}

const DAY = 86_400_000;
const nameOf = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? path;
const above = (path: string): string => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '') || path;

/** How a session stands, when that is something to see at a glance. `word`: the same, for a place that holds one word. */
export function stateOf(summary: SessionSummary, waiting: Asking, unread: ReadonlySet<string>): { readonly dot: string; readonly label: string; readonly word?: string } | undefined {
  const asks = waiting.get(summary.id);
  if (asks === 'key' || asks === 'page' || asks === 'answer') return { dot: WAITING_DOTS[asks], label: t(WAITING_TAGS[asks]) };
  if (summary.running) return { dot: 'running', label: t('运行中') };
  if (summary.last?.state === 'failed') return { dot: 'bad', ...(summary.last.error === undefined ? { label: t('失败') } : { label: t('失败：{error}', { error: summary.last.error }), word: t('失败') }) };
  if (summary.last?.state === 'lost') return { dot: 'bad', label: t('已中断|session') };
  if (goalWaits(summary.goal)) return { dot: 'hold', label: t('目标受阻') };
  if (asks !== undefined) return { dot: 'hold', label: t(WAITING_TAGS[asks]) };
  return unread.has(summary.id) ? { dot: 'unread', label: t('已完成，未查看'), word: t('未查看') } : undefined;
}

/** How a run ended, in a word, or what it waits for. */
export function outcomeOf(summary: SessionSummary, waiting: Asking): string {
  const stands = stateOf(summary, waiting, new Set());
  return stands?.word ?? stands?.label ?? (summary.last?.state === 'stopped' ? t('已停止') : t('已完成'));
}

/** How a task stands by its runs, the latest first: one that waits or runs now, else how the latest ended. */
export function runsStand(its: readonly SessionSummary[], waiting: Asking, unread: ReadonlySet<string>): ReturnType<typeof stateOf> {
  const now = its.find((one) => waiting.has(one.id)) ?? its.find((one) => one.running) ?? its[0];
  return now === undefined ? undefined : stateOf(now, waiting, unread);
}

export const hasFailed = (summary: SessionSummary): boolean => !summary.running && (summary.last?.state === 'failed' || summary.last?.state === 'lost');

export const askingOf = (waiting: readonly WaitingRow[]): Asking => new Map([...waiting].reverse().map((row) => [row.session, row.kind]));

/** Whether a session is one of those looked at. The open ones go by their tabs. */
export const fits = (summary: SessionSummary, filter: Filter, waiting: Asking): boolean => {
  switch (filter) {
    case 'all':
    case 'open':
      return true;
    case 'running':
      return summary.running && !['key', 'answer'].includes(waiting.get(summary.id) ?? '');
    case 'waiting':
      return waiting.has(summary.id);
    case 'failed':
      return hasFailed(summary);
    case 'schedule':
      return summary.titleBy === 'schedule' || summary.last?.by === 'schedule';
  }
};

/** In the order they stand in; each in its place whether there is any of it or not. */
export const FILTERS: Readonly<Record<Filter, string>> = { all: phrase('全部'), waiting: phrase('待处理'), running: phrase('运行中'), failed: phrase('失败'), open: phrase('已打开'), schedule: phrase('定时') };

/** How many each filter would leave. */
export function countsOf({ summaries, waiting, tabs }: Omit<Listed, 'deleted'>): Record<Exclude<Filter, 'all'>, number> {
  const asking = askingOf(waiting);
  const counts = { waiting: waiting.length, running: 0, failed: 0, open: tabs.length, schedule: 0 };
  for (const summary of summaries) {
    if (summary.archived !== undefined) continue;
    for (const filter of ['running', 'failed', 'schedule'] as const) if (fits(summary, filter, asking)) counts[filter] += 1;
  }
  return counts;
}

/** What is of one project. */
export function within<T extends Listed>(all: T, project: string | undefined): T {
  if (project === undefined) return all;
  const summaries = all.summaries.filter((one) => projectOf(one) === project);
  const mine = new Set(summaries.map((one) => one.id));
  return { ...all, summaries, waiting: all.waiting.filter((row) => mine.has(row.session)), tabs: all.tabs.filter((tab) => tab.project === project), deleted: all.deleted.filter((one) => one.project === project) };
}

/** Each folder by its name; the one it is in beside it where two have the same. */
export function folderNames(paths: readonly string[]): ReadonlyMap<string, string> {
  const times = new Map<string, number>();
  for (const path of paths) times.set(nameOf(path), (times.get(nameOf(path)) ?? 0) + 1);
  return new Map(paths.map((path) => [path, path === '' ? t('无项目') : times.get(nameOf(path))! > 1 ? `${nameOf(path)} — ${nameOf(above(path))}` : nameOf(path)]));
}

// ---------- the runs of a task

/** Scheduled tasks that ran more than once, by their fold. */
export type Runs = ReadonlyMap<string, readonly SessionSummary[]>;
export const taskOf = (summary: SessionSummary): string | undefined => (summary.titleBy === 'schedule' ? `runs:${summary.project}\n${summary.title}` : undefined);
export function runsIn(its: readonly SessionSummary[]): Runs {
  const runs = new Map<string, SessionSummary[]>();
  for (const summary of its) {
    const task = taskOf(summary);
    if (task !== undefined) (runs.get(task) ?? runs.set(task, []).get(task)!).push(summary);
  }
  for (const [task, ran] of runs) if (ran.length < 2) runs.delete(task);
  return runs;
}

/** These sessions as rows, in their order; the runs of one task are one row, where its latest stands. */
export function rowsOf(its: readonly SessionSummary[], runs: Runs, open: Folds, place: { readonly project: boolean; readonly today: boolean }, found?: (summary: SessionSummary) => Marked): HistoryItem[] {
  const items: HistoryItem[] = [];
  for (const summary of its) {
    const fold = taskOf(summary);
    const ran = fold === undefined ? undefined : runs.get(fold);
    if (fold === undefined || ran === undefined) {
      items.push({ kind: 'session', key: summary.id, summary, ...place, ...(found === undefined ? {} : { found: found(summary) }) });
      continue;
    }
    if (ran[0] !== summary) continue;
    const shown = open[fold] ?? false;
    items.push({ kind: 'runs', key: fold, fold, open: shown, name: summary.title, its: ran, ...place });
    if (shown) for (const one of ran) items.push({ kind: 'session', key: one.id, summary: one, project: false, today: false, run: true });
  }
  return items;
}

// ---------- the list, while nothing is looked for

const NONE: Runs = new Map();
const DOTS: Readonly<Record<WaitingRow['kind'], string>> = { key: 'waiting', page: 'waiting', answer: 'waiting answer', refused: 'hold', goal: 'hold' };

/** The latest first. As the host tells them they are as a rule: then nothing is moved. */
function latestFirst(its: SessionSummary[]): SessionSummary[] {
  for (let at = 1; at < its.length; at += 1) if (its[at - 1]!.updated < its[at]!.updated) return its.sort((a, b) => (a.updated < b.updated ? 1 : a.updated > b.updated ? -1 : 0));
  return its;
}

/**
 * Today's, yesterday's, those of a week and of thirty days back, then by the month: few headings, however long ago. A row
 * says its own date. One date is worked out for each group, not for each session.
 */
function byTime(rest: readonly SessionSummary[], runs: Runs, open: Folds, now: Date): HistoryItem[] {
  const before = (days: number): string => new Date(now.getFullYear(), now.getMonth(), now.getDate() - days).toISOString();
  const recent = [
    { from: before(0), ...dayName(now.toISOString(), now), today: true },
    { from: before(1), ...dayName(before(1), now), today: true },
    { from: before(7), name: t('近 7 天'), today: false },
    { from: before(30), name: t('近 30 天'), today: false },
  ];
  const items: HistoryItem[] = [];
  for (let at = 0; at < rest.length; ) {
    const { updated } = rest[at]!;
    const date = new Date(updated);
    const month = Number.isNaN(date.getTime()) ? updated : new Date(date.getFullYear(), date.getMonth(), 1).toISOString();
    const { from, today, ...name } = recent.find((group) => updated >= group.from) ?? { from: month, name: `${String(date.getFullYear())}-${String(date.getMonth() + 1).padStart(2, '0')}`, today: false };
    let end = at + 1;
    while (end < rest.length && rest[end]!.updated >= from) end += 1;
    const its = rowsOf(rest.slice(at, end), runs, open, { project: true, today });
    if (its.length > 0) items.push({ kind: 'head', key: `day:${from}`, ...name }, ...its);
    at = end;
  }
  return items;
}

function byProject(rest: readonly SessionSummary[], runs: Runs, open: Folds, now: Date, all: boolean): HistoryItem[] {
  const groups = new Map<string, SessionSummary[]>();
  for (const summary of rest) (groups.get(projectOf(summary)) ?? groups.set(projectOf(summary), []).get(projectOf(summary))!).push(summary);
  const names = folderNames([...groups.keys()]);
  return [...groups].flatMap(([path, its], at): HistoryItem[] => {
    // The one worked in last, and those worked in this week: open. A filter leaves little: all open.
    const shown = open[path] ?? (at === 0 || !all || now.getTime() - Date.parse(its[0]!.updated) < 7 * DAY);
    return [{ kind: 'head', key: `project:${path}`, fold: path, open: shown, title: path, name: names.get(path)!, count: its.length, ...(path === '' ? {} : { project: path }) }, ...(shown ? rowsOf(its, runs, open, { project: false, today: false }) : [])];
  });
}

export function historyOf(asked: HistoryAsked): HistoryItem[] {
  const { by, filter, now, open, waiting, tabs } = asked;
  const asking = askingOf(waiting);
  const items: HistoryItem[] = [];
  const row = (summary: SessionSummary): HistoryItem => ({ kind: 'session', key: summary.id, summary, project: true, today: false });
  if (filter === 'open') {
    if (tabs.length === 0) return [];
    const known = new Map(asked.summaries.map((one) => [one.id, one]));
    return [{ kind: 'head', key: 'open', name: t('已打开') }, ...tabs.map((tab): HistoryItem => ((one) => (one === undefined ? { kind: 'tab', key: tab.id, tab } : row(one)))(known.get(tab.id)))];
  }

  const held = new Map<string, Waits>();
  if (filter === 'all' || filter === 'waiting')
    for (const { session, kind, why, turn } of waiting) {
      const was = held.get(session);
      held.set(session, was === undefined ? { dot: DOTS[kind], tag: t(WAITING_TAGS[kind]), why, more: 0, ...(turn === undefined ? {} : { turn }) } : { ...was, more: was.more + 1 });
    }
  const first = new Map<string, SessionSummary>();
  const pinned: SessionSummary[] = [];
  const archived: SessionSummary[] = [];
  const others: SessionSummary[] = [];
  for (const summary of asked.summaries) {
    if (held.has(summary.id)) first.set(summary.id, summary);
    else if (fits(summary, filter, asking)) (summary.archived !== undefined ? archived : summary.pinned !== undefined ? pinned : others).push(summary);
  }
  if (held.size > 0) {
    items.push({ kind: 'head', key: 'waiting', name: t('待处理') });
    for (const [id, waits] of held) {
      const summary = first.get(id);
      items.push(summary === undefined ? { kind: 'tab', key: id, tab: { id, title: waiting.find((one) => one.session === id)!.title, project: '' }, waits } : { kind: 'session', key: id, summary, project: true, today: false, waits });
    }
  }
  if (pinned.length > 0) items.push({ kind: 'head', key: 'pinned', name: t('置顶') }, ...pinned.sort((a, b) => (a.pinned! < b.pinned! ? 1 : -1)).map(row));
  const rest = latestFirst(others);
  // Looked for by how they stand, each run is an answer by itself.
  const runs = filter === 'all' || filter === 'schedule' ? runsIn(rest) : NONE;
  for (const item of by === 'time' ? byTime(rest, runs, open, now) : byProject(rest, runs, open, now, filter === 'all')) items.push(item);

  const deleted = filter === 'all' ? asked.deleted : [];
  if (archived.length > 0 || deleted.length > 0) items.push({ kind: 'head', key: 'away', name: t('已归档和已删除') });
  if (archived.length > 0) {
    const shown = open['archived'] ?? false;
    items.push({ kind: 'head', key: 'archived', fold: 'archived', open: shown, name: t('已归档'), count: archived.length });
    if (shown) for (const summary of latestFirst(archived)) items.push(row(summary));
  }
  if (deleted.length > 0) {
    const shown = open['deleted'] ?? false;
    items.push({ kind: 'head', key: 'deleted', fold: 'deleted', open: shown, name: t('已删除'), count: deleted.length, note: t('保留 30 天') });
    if (shown) for (const view of deleted) items.push({ kind: 'deleted', key: `deleted:${view.id}`, view });
  }
  return items;
}
