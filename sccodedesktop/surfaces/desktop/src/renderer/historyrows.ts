/**
 * The sessions as rows (`windows/sessions.tsx`): the pinned ones, then by time, a scheduled task that ran several times
 * one row. Which of them stand there is one choice: all, those that stand in one way, or those of one project. Pure:
 * what is drawn can be checked without a window, and a list of thousands is worked out in one pass. What words find is
 * in `found.ts`.
 */

import type { Response, SessionSummary } from '@sccode/session/protocol';

import { projectOf } from './belongs.ts';
import { goalWaits, nowOf, WAITING_DOTS, WAITING_TAGS, type Doings, type WaitingRow } from './benchrows.ts';
import { endedWell, endWord } from './endwords.ts';
import { folderName, pathThere, shownPath } from './foldername.ts';
import type { Marked } from './found.ts';
import { phrase, t } from './i18n.ts';
import { causeOf } from './problems.ts';
import { dayName } from './when.ts';
import { standIn } from '@sccode/session/standinpath';

export type DeletedView = Extract<Response, { deleted: unknown }>['deleted'][number];
export type Filter = 'all' | 'waiting' | 'running' | 'unread' | 'schedule' | 'failed' | 'archived' | 'deleted';
/** By session: what it waits on the person for. */
export type Asking = ReadonlyMap<string, WaitingRow['kind']>;

/** What there is to list. */
export interface Listed {
  readonly summaries: readonly SessionSummary[];
  readonly deleted: readonly DeletedView[];
  readonly waiting: readonly WaitingRow[];
  /** Something ended in them that the person has not looked at. */
  readonly unread: ReadonlySet<string>;
}
export interface HistoryAsked extends Listed {
  readonly filter: Filter;
  /** The tasks opened to their runs, by their `fold`. */
  readonly open: Folds;
  readonly now: Date;
}
export type Folds = Readonly<Record<string, boolean | undefined>>;

/** What a session waits on the person for: the first of it, and how much more there is. */
export interface Waits {
  readonly dot: string;
  readonly kind: WaitingRow['kind'];
  readonly why: string;
  /** The turn it came up in, for one that is over. */
  readonly turn?: number;
  readonly more: number;
}

export type HistoryItem =
  | { readonly kind: 'head'; readonly key: string; readonly name: string; readonly date?: string; readonly note?: string; readonly hint?: string; readonly busy?: true }
  | SessionItem
  /** A scheduled task by its runs, the latest first: they are under it once it is open. */
  | { readonly kind: 'runs'; readonly key: string; readonly fold: string; readonly open: boolean; readonly name: string; readonly its: readonly SessionSummary[]; readonly today: boolean }
  | { readonly kind: 'deleted'; readonly key: string; readonly view: DeletedView };
export interface SessionItem {
  readonly kind: 'session';
  readonly key: string;
  readonly summary: SessionSummary;
  /** Its group says the day: the time alone is enough. */
  readonly today: boolean;
  /** One of the runs of the task over it. */
  readonly run?: true;
  /** Found by words: where in its name they are. */
  readonly found?: Marked;
}

const above = (path: string): string => path.replace(/[\\/]+$/, '').replace(/[\\/][^\\/]*$/, '') || path;

/** How a session stands, when that is something to see at a glance. `word`: the same, for a place that holds one word. */
export function stateOf(summary: SessionSummary, waiting: Asking, unread: ReadonlySet<string>): { readonly dot: string; readonly label: string; readonly word?: string } | undefined {
  const asks = waiting.get(summary.id);
  if (asks === 'key' || asks === 'page' || asks === 'answer') return { dot: WAITING_DOTS[asks], label: t(WAITING_TAGS[asks]) };
  if (summary.running) return { dot: 'running', label: t('运行中') };
  if (summary.last?.state === 'failed') return { dot: 'bad', ...(summary.last.error === undefined ? { label: t('失败') } : { label: t('失败：{error}', { error: causeOf(summary.last.error) }), word: t('失败') }) };
  if (summary.last?.state === 'lost') return { dot: 'bad', label: t('已中断|session') };
  if (goalWaits(summary.goal)) return { dot: 'hold', label: t('目标需要处理') };
  if (asks !== undefined) return { dot: 'hold', label: t(WAITING_TAGS[asks]) };
  if (!unread.has(summary.id)) return undefined;
  return { dot: 'unread', label: summary.last === undefined || endedWell(summary.last) ? t('已完成，未读') : [endWord(summary.last), t('未读')].join(t('，')), word: t('未读') };
}

/** The dot of a session to choose: how it stands, or how it ended (`endedWell`). */
export const dotOf = (summary: SessionSummary, waiting: Asking): string => stateOf(summary, waiting, new Set())?.dot ?? (endedWell(summary.last ?? {}) ? 'ok' : 'unread');

/** How a run ended, in a word, or what it waits for. */
export function outcomeOf(summary: SessionSummary, waiting: Asking): string {
  const stands = stateOf(summary, waiting, new Set());
  return stands?.word ?? stands?.label ?? (summary.last === undefined ? t('已完成') : endWord(summary.last));
}

/** How a task stands by its runs, the latest first: one that waits or runs now, else how the latest ended. */
export function runsStand(its: readonly SessionSummary[], waiting: Asking, unread: ReadonlySet<string>): ReturnType<typeof stateOf> {
  const now = its.find((one) => waiting.has(one.id)) ?? its.find((one) => one.running) ?? its[0];
  return now === undefined ? undefined : stateOf(now, waiting, unread);
}

/** What is said of a project first: what waits for the person, then what is at work, then what ended and was not looked at. */
const PRESSING = ['waiting', 'waiting answer', 'hold', 'running', 'bad', 'unread'];
/** How each project stands by its sessions, where that is something to see at a glance. */
export function projectsStand(summaries: readonly SessionSummary[], waiting: Asking, unread: ReadonlySet<string>): ReadonlyMap<string, NonNullable<ReturnType<typeof stateOf>>> {
  const its = new Map<string, NonNullable<ReturnType<typeof stateOf>>>();
  for (const one of summaries) {
    // One that failed and was looked at is not news of the project any more.
    if (one.archived !== undefined || !(one.running || waiting.has(one.id) || unread.has(one.id))) continue;
    const [now, had] = [stateOf(one, waiting, unread), its.get(projectOf(one))];
    if (now !== undefined && (had === undefined || PRESSING.indexOf(now.dot) < PRESSING.indexOf(had.dot))) its.set(projectOf(one), now);
  }
  return its;
}

export const hasFailed = (summary: SessionSummary): boolean => !summary.running && (summary.last?.state === 'failed' || summary.last?.state === 'lost');

export const askingOf = (waiting: readonly WaitingRow[]): Asking => new Map([...waiting].reverse().map((row) => [row.session, row.kind]));

/** What each session waits for, by session. */
export function waitsOf(waiting: readonly WaitingRow[]): ReadonlyMap<string, Waits> {
  const waits = new Map<string, Waits>();
  for (const { session, kind, why, turn } of waiting) {
    const was = waits.get(session);
    waits.set(session, was === undefined ? { dot: WAITING_DOTS[kind], kind, why, more: 0, ...(turn === undefined ? {} : { turn }) } : { ...was, more: was.more + 1 });
  }
  return waits;
}

/** The line under a session's name: what it waits for, what it does now, how it ended, or what the agent said last. */
export function lineOf(summary: SessionSummary, waits: Waits | undefined, its: Doings[string] | undefined): string {
  if (waits !== undefined) {
    const why = waits.why.trim().split('\n')[0]!;
    const said = waits.kind === 'answer' || waits.kind === 'goal' ? [t(WAITING_TAGS[waits.kind]), why].filter((part) => part !== '').join(t('：')) : why;
    return waits.more === 0 ? said : `${said} · ${t('其余 {n} 项', { n: waits.more })}`;
  }
  const now = its === undefined ? [] : nowOf(its, summary.project);
  if (now.length > 0) return now.join(' · ');
  if (summary.running) return t('运行中');
  const { last, said = '' } = summary;
  if (last?.state === 'failed' && last.error !== undefined) return t('失败：{error}', { error: causeOf(last.error.trim().split('\n')[0]!) });
  if (last !== undefined && !endedWell(last)) return [endWord(last), said].filter((part) => part !== '').join(' · ');
  if (said !== '') return said;
  return summary.from !== undefined && 'imported' in summary.from ? t('来自 {where}', { where: summary.from.imported }) : '';
}

/** Whether a session is one of those looked at. The deleted ones are not among the sessions. */
export const fits = (summary: SessionSummary, filter: Filter, asking: Asking, unread: ReadonlySet<string>): boolean => {
  if (filter === 'archived') return summary.archived !== undefined;
  if (summary.archived !== undefined) return false;
  switch (filter) {
    case 'all':
      return true;
    case 'running':
      return summary.running && !['key', 'answer'].includes(asking.get(summary.id) ?? '');
    case 'waiting':
      return asking.has(summary.id);
    case 'unread':
      return unread.has(summary.id);
    case 'failed':
      return hasFailed(summary);
    case 'schedule':
      // One sccode learns in is begun as a scheduled one is, and is none.
      return summary.titleBy === 'schedule' || (summary.titleBy !== 'learning' && summary.last?.by === 'schedule');
    case 'deleted':
      return false;
  }
};

export const FILTERS: Readonly<Record<Filter, string>> = { all: phrase('全部'), waiting: phrase('待处理'), running: phrase('运行中'), unread: phrase('未读'), schedule: phrase('定时'), failed: phrase('失败'), archived: phrase('已归档'), deleted: phrase('已删除') };
/** Those always there, and those there only while there is any of it. */
export const ALWAYS: readonly Filter[] = ['all', 'waiting', 'running', 'unread'];
export const SOMETIMES: readonly Filter[] = ['schedule', 'failed', 'archived', 'deleted'];

/** How many each filter would leave. */
export function countsOf({ summaries, waiting, unread, deleted }: Listed): Record<Filter, number> {
  const asking = askingOf(waiting);
  const counts = { all: 0, waiting: 0, running: 0, unread: 0, schedule: 0, failed: 0, archived: 0, deleted: deleted.length };
  const filters = Object.keys(counts) as Filter[];
  for (const summary of summaries) for (const filter of filters) if (fits(summary, filter, asking, unread)) counts[filter] += 1;
  return counts;
}

/** The projects with sessions in them, the one worked in last first, and how many each has. */
export function projectsOf(summaries: readonly SessionSummary[]): ReadonlyMap<string, number> {
  const its = new Map<string, number>();
  for (const summary of summaries) if (summary.archived === undefined) its.set(projectOf(summary), (its.get(projectOf(summary)) ?? 0) + 1);
  return its;
}

/** What is of one project. */
export function within<T extends Listed>(all: T, project: string | undefined): T {
  if (project === undefined) return all;
  const summaries = all.summaries.filter((one) => projectOf(one) === project);
  const mine = new Set(summaries.map((one) => one.id));
  return { ...all, summaries, waiting: all.waiting.filter((row) => mine.has(row.session)), deleted: all.deleted.filter((one) => one.project === project) };
}

const foldersOf = (path: string): readonly string[] => pathThere(path).split(/[\\/]/).filter((part) => part !== '');
/** The folder it is in, as others of its name need it: with those over that one where it is called the same too. One folder written in two ways, by a link in its path, is not told apart. */
function placeOf(path: string, others: readonly string[]): string {
  const server = standIn(path)?.server;
  // On a server: which is what tells it apart, and only of two there where each is.
  if (server !== undefined) return others.some((one) => standIn(one)?.server === server) ? shownPath(path).replace(/(?<=\/)[^/]*$/, '').replace(/(?<=[^:])\/$/, '') : server;
  const its = foldersOf(path).slice(0, -1);
  const ends = (all: readonly string[], end: readonly string[]): boolean => end.length <= all.length && end.every((part, at) => part === all[all.length - end.length + at]);
  const theirs = others.map((one) => foldersOf(one).slice(0, -1)).filter((one) => !ends(one, its) && !ends(its, one));
  let deep = 1;
  while (deep < its.length && theirs.some((one) => ends(one, its.slice(-deep)))) deep += 1;
  return its.slice(-deep).join(path.includes('\\') ? '\\' : '/') || '/';
}
/** How much room signs take: one of Han as much as two letters. */
const roomOf = (signs: readonly string[]): number => signs.reduce((sum, sign) => sum + (sign.codePointAt(0)! >= 0x1100 ? 2 : 1), 0);
/** Where a place parts from the others: at the word or number they differ in (`2026` and `2027`), and before that as far as no other ends with the same. */
function partsAt(place: string, others: readonly string[]): number {
  const signs = [...place];
  const alike = others.map((other) => {
    const its = [...other];
    const at = signs.findIndex((sign, n) => sign !== its[n]);
    return at < 0 ? signs.length : at;
  });
  const same = Math.max(0, ...alike);
  let from = same - [.../(?:\d+|\p{Lu}?[^-_.\s\\/\d\p{Lu}]*)$/u.exec(signs.slice(0, same).join(''))![0]].length;
  while (roomOf(signs.slice(from, same)) > 8) from += 1;
  while (from > 0 && others.some((other) => other.endsWith(signs.slice(from).join('')))) from -= 1;
  return signs.slice(0, from).join('').length;
}
/** Each folder by its name, and where two have the same, the one it is in: how that begins as another's does, and its own from where they part. One on a server always with that. Drawn by `named.tsx`. */
export type Pieces = readonly [name: string, alike?: string, own?: string];
export function folderPieces(paths: readonly string[]): ReadonlyMap<string, Pieces> {
  const namesakes = new Map<string, string[]>();
  for (const path of new Set(paths)) namesakes.set(folderName(path), [...(namesakes.get(folderName(path)) ?? []), path]);
  const pieces = new Map<string, Pieces>();
  for (const [name, its] of namesakes) {
    const places = its.map((path) => placeOf(path, its.filter((one) => one !== path)));
    for (const [n, path] of its.entries()) {
      const place = places[n]!;
      const at = partsAt(place, places.filter((one) => one !== place));
      pieces.set(path, path === '' ? [t('无项目')] : its.length === 1 && standIn(path) === undefined ? [name] : [name, place.slice(0, at), place.slice(at)]);
    }
  }
  return new Map(paths.map((path) => [path, pieces.get(path)!]));
}
/** The same as words. */
export const folderNames = (paths: readonly string[]): ReadonlyMap<string, string> => new Map([...folderPieces(paths)].map(([path, [name, alike = '', own]]) => [path, own === undefined ? name : `${name} — ${alike}${own}`]));

// ---------- the runs of a task

/** Scheduled tasks that ran more than once, and learning, by their fold. */
export type Runs = ReadonlyMap<string, readonly SessionSummary[]>;
export const taskOf = (summary: SessionSummary): string | undefined => (summary.titleBy === 'schedule' || summary.titleBy === 'learning' ? `runs:${summary.project}\n${summary.title}` : undefined);
export function runsIn(its: readonly SessionSummary[]): Runs {
  const runs = new Map<string, SessionSummary[]>();
  for (const summary of its) {
    const task = taskOf(summary);
    if (task !== undefined) (runs.get(task) ?? runs.set(task, []).get(task)!).push(summary);
  }
  for (const [task, ran] of runs) if (ran.length < 2) runs.delete(task);
  return runs;
}

/** What a session is that the person did not begin. */
export const beganBy = (summary: SessionSummary | undefined): string | undefined => (summary?.titleBy === 'learning' ? t('自行学习') : summary?.titleBy === 'schedule' ? t('定时|usage') : undefined);

/** These sessions as rows, in their order; the runs of one task are one row, where its latest stands. */
export function rowsOf(its: readonly SessionSummary[], runs: Runs, open: Folds, today: boolean, found?: (summary: SessionSummary) => Marked): HistoryItem[] {
  const items: HistoryItem[] = [];
  for (const summary of its) {
    const fold = taskOf(summary);
    const ran = fold === undefined ? undefined : runs.get(fold);
    if (fold === undefined || ran === undefined) {
      items.push({ kind: 'session', key: summary.id, summary, today, ...(found === undefined ? {} : { found: found(summary) }) });
      continue;
    }
    if (ran[0] !== summary) continue;
    const shown = open[fold] ?? false;
    items.push({ kind: 'runs', key: fold, fold, open: shown, name: summary.title, its: ran, today });
    if (shown) for (const one of ran) items.push({ kind: 'session', key: one.id, summary: one, today: false, run: true });
  }
  return items;
}

// ---------- the list, while nothing is looked for

const NONE: Runs = new Map();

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
    const its = rowsOf(rest.slice(at, end), runs, open, today);
    if (its.length > 0) items.push({ kind: 'head', key: `day:${from}`, ...name }, ...its);
    at = end;
  }
  return items;
}

export function historyOf(asked: HistoryAsked): HistoryItem[] {
  const { summaries, waiting, unread, filter, open, now } = asked;
  if (filter === 'deleted') return asked.deleted.map((view) => ({ kind: 'deleted', key: `deleted:${view.id}`, view }));
  const asking = askingOf(waiting);
  const pinned: SessionSummary[] = [];
  const others: SessionSummary[] = [];
  for (const summary of summaries) if (fits(summary, filter, asking, unread)) (filter === 'all' && summary.pinned !== undefined ? pinned : others).push(summary);
  const rest = latestFirst(others);
  // Looked for by how they stand, each run is an answer by itself.
  const runs = filter === 'all' || filter === 'schedule' ? runsIn(rest) : NONE;
  return [
    ...(pinned.length === 0 ? [] : [{ kind: 'head' as const, key: 'pinned', name: t('置顶') }, ...pinned.sort((a, b) => (a.pinned! < b.pinned! ? 1 : -1)).map((summary) => ({ kind: 'session' as const, key: summary.id, summary, today: false }))]),
    ...byTime(rest, runs, open, now),
  ];
}
