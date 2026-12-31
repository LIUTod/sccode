/**
 * The rows of the workbench, worked out from what the host says: what waits for the person, what is at
 * work, what happened while they were away. Pure, so what is shown can be checked without a window.
 */

import type { Response, SessionSummary } from '@sccode/session/protocol';
import { step } from '@sccode/session/words';

import { askedWords, cardsOf, type Card } from './answering.ts';
import { projectOf } from './belongs.ts';
import { endedWell, endWord } from './endwords.ts';
import { projectName } from './foldername.ts';
import { GOAL_STATES, goalPill, goalWhy } from './goalview.ts';
import { phrase, t } from './i18n.ts';
import { askedLine, keyOf } from './keyed.ts';
import { tokens } from './meters.ts';
import { getPrefs } from './prefs.ts';
import { causeOf } from './problems.ts';
import { stepLine } from './onserver.ts';
import type { Question } from './store.ts';
import { called } from './tabwords.ts';
import { clock } from './when.ts';

type ReportAnswer = Extract<Response, { report: unknown }>;
export type Report = ReportAnswer['report'];
export type Missed = NonNullable<ReportAnswer['missed']>;
export type Doings = Extract<Response, { doing: unknown }>['doing'];

const firstLine = (text: string): string => text.trim().split('\n')[0] ?? '';

/** Something that waits for the person: where it is, and what it is about. */
export interface WaitingRow {
  readonly key: string;
  readonly kind: Question['kind'] | 'refused' | 'goal';
  readonly session: string;
  /** The turn it came up in, for one that is over; now, for the rest. */
  readonly turn?: number;
  readonly title: string;
  readonly why: string;
  /** What is asked, for one that is answered in place. */
  readonly card?: Card;
}

/** What a key asks for, in a few words. */
function keyWords(text: string): string {
  const { what, subject } = keyOf(text);
  switch (what) {
    case 'run':
    case 'unread':
    case 'outward':
    case 'outward-there':
    case 'server':
    case 'unconfined':
    case 'print-keys':
    case 'home':
      return t('请求运行 {what}', { what: askedLine({ what, subject }) });
    case 'write':
    case 'write-outside':
    case 'write-keys':
      return t('请求写入 {what}', { what: firstLine(subject) });
    case 'read':
    case 'read-keys':
      return t('请求读取 {what}', { what: firstLine(subject) });
    case 'page':
      return t('请求操作网页：{what}', { what: firstLine(subject) });
    case 'network':
      return t('请求访问 {what}', { what: firstLine(subject) });
    default:
      return firstLine(subject);
  }
}

/** A refused step's object: the command, the file, or what the lock said of it. */
const refusedWhat = (refusal: Report[number]['refused'][number]): string => {
  const { object } = step({ id: refusal.call, tool: refusal.tool, args: refusal.args, nested: [] }, '', getPrefs().language);
  return object !== '' ? object : firstLine(keyOf(refusal.why).subject);
};

/** A goal stopped where only the person can take it on: it needs an answer, or it gave up on the model service. */
export const goalWaits = (goal: SessionSummary['goal']): boolean => goal !== undefined && (goal.state === 'blocked' || (goal.state === 'paused' && /now waiting for the person$|^the last turn failed: /.test(goal.why ?? '')));

/** Steps of one session that were refused because no one could be asked: the person's to decide until they have been there. */
export interface Owed {
  readonly session: string;
  readonly steps: readonly { readonly turn: number; readonly call: string; readonly what: string }[];
}

/**
 * What is owed after a look back: what it found, with what was owed before it and is not in it. Reading the report, or
 * another report for another time away, settles nothing. `been`: the turn up to which the person has seen a session.
 */
export function owedAfter(owed: readonly Owed[], report: Report, been: Been): Owed[] {
  const all = new Map(owed.map((one) => [one.session, one.steps]));
  for (const entry of report) {
    const had = all.get(entry.id) ?? [];
    const found = entry.refused.filter((one) => one.turn > (been[entry.id] ?? 0) && !had.some((step) => step.call === one.call && step.turn === one.turn)).map((one) => ({ turn: one.turn, call: one.call, what: refusedWhat(one) }));
    if (had.length + found.length > 0) all.set(entry.id, [...had, ...found]);
  }
  return [...all].map(([session, steps]) => ({ session, steps }));
}

export function waitingRows(from: { readonly questions: readonly Question[]; readonly summaries: readonly SessionSummary[]; readonly owed: readonly Owed[] }): WaitingRow[] {
  const summaries = new Map(from.summaries.map((one) => [one.id, one]));
  const asked = cardsOf(from.questions).map((card): WaitingRow => {
    const { session, kind, text, member } = card.questions[0];
    const why = kind === 'key' ? keyWords(text) : askedWords(card);
    return { key: `q${String(card.id)}`, kind, session, title: called(summaries.get(session)), why: member === undefined ? why : t('成员 {name} · {what}', { name: member, what: why }), card };
  });
  // One deleted or archived since is no longer waited for.
  const refused = from.owed.flatMap(({ session, steps }): WaitingRow[] => {
    const summary = summaries.get(session);
    const first = steps[0];
    if (summary === undefined || summary.archived !== undefined || first === undefined) return [];
    return [{ key: `r:${session}`, kind: 'refused', session, turn: first.turn, title: called(summary), why: t('{n} 项操作未获批准：{what}', { n: steps.length, what: first.what }) }];
  });
  const goals = from.summaries
    .filter((one) => one.archived === undefined && goalWaits(one.goal))
    .map((one): WaitingRow => ({ key: `g:${one.id}`, kind: 'goal', session: one.id, turn: one.turn, title: called(one), why: goalWhy({ ...one.goal!, state: one.goal!.state as 'blocked', budget: {}, from: 0 }) ?? one.goal!.text }));
  return [...asked, ...refused, ...goals];
}

export const WAITING_TAGS: Readonly<Record<WaitingRow['kind'], string>> = { key: phrase('待批准'), page: phrase('待人工验证'), server: phrase('待登录'), answer: phrase('待回答'), refused: phrase('未执行'), goal: phrase('目标需要处理') };
export const WAITING_DOTS: Readonly<Record<WaitingRow['kind'], string>> = { key: 'waiting', page: 'waiting', server: 'waiting', answer: 'waiting answer', refused: 'hold', goal: 'hold' };
/** What is held on the person comes first: a step on its key, a page on its check, a server on its password, then the model's questions. */
const FIRST: Readonly<Record<Question['kind'], number>> = { key: 0, page: 1, server: 2, answer: 3 };
export const byPressing = (a: Pick<Question, 'kind'>, b: Pick<Question, 'kind'>): number => FIRST[a.kind] - FIRST[b.kind];

/** A session with something under way. */
export interface WorkRow {
  readonly key: string;
  readonly session: string;
  readonly title: string;
  /** When its turn began; none while only background commands or a wait go on. */
  readonly since?: string;
  readonly facts: readonly string[];
  /** Its project's folder, by name. */
  readonly where?: string;
  /** Nothing runs just now: it waits for a time. */
  readonly waits?: true;
  /** How far its list is, or its goal: a share, for the ring. */
  readonly share?: number;
}

/** What a session does just now, in a few words each: its step, what it waits for, its members, its background commands. */
export function nowOf(its: Doings[string], project: string): string[] {
  const said = its.step === undefined ? undefined : step({ id: '', tool: its.step.tool, args: its.step.args, nested: [] }, project, getPrefs().language);
  const waits = its.turn === undefined;
  return [
    waits ? undefined : said === undefined ? t('正在生成回复') : stepLine(said),
    waits && its.goal?.resumeAt !== undefined ? t('等待模型服务，{time} 重试', { time: clock(its.goal.resumeAt) }) : waits && its.resumeAt !== undefined ? t('将于 {time} 自动继续', { time: clock(its.resumeAt) }) : undefined,
    (its.members?.working ?? 0) === 0 ? undefined : t('{n} 个成员运行中', { n: its.members!.working }),
    its.jobs === undefined ? undefined : t('{n} 条后台命令', { n: its.jobs }),
  ].filter((one) => one !== undefined);
}

/** `questions`: a session held on one of its own is among what waits, not here. */
export function atWork(doing: Doings, summaries: readonly SessionSummary[], questions: readonly Question[] = []): WorkRow[] {
  const held = new Set(questions.flatMap((one) => (one.member === undefined ? [one.session] : [])));
  const known = new Map(summaries.map((one) => [one.id, one]));
  return Object.entries(doing)
    .filter(([session]) => !held.has(session))
    .map(([session, its]): WorkRow => {
      const summary = known.get(session);
      const waits = its.turn === undefined && (its.goal?.resumeAt !== undefined || its.resumeAt !== undefined);
      const facts = [
        its.goal === undefined ? undefined : goalPill({ text: its.goal.text, budget: its.goal.budget, state: its.goal.state, from: 0 }, its.goal.used),
        its.todo === undefined ? undefined : t('待办 {done}/{all}', { done: its.todo.done, all: its.todo.all }),
        ...nowOf(its, summary?.project ?? ''),
      ].filter((fact) => fact !== undefined);
      const where = summary === undefined || summary.project === '' ? {} : { where: projectName(summary.project) };
      const turns = its.goal?.budget.turns;
      const share = its.todo !== undefined ? its.todo.done / its.todo.all : turns !== undefined ? its.goal!.used.turns / turns : undefined;
      return { key: session, session, title: called(summary), ...(its.turn === undefined ? {} : { since: its.turn.since }), facts, ...where, ...(waits ? { waits: true as const } : {}), ...(share === undefined ? {} : { share }) };
    })
    // Those that began first stay first: a row does not move because another began.
    .sort((a, b) => ((a.since ?? '~') < (b.since ?? '~') ? -1 : (a.since ?? '~') > (b.since ?? '~') ? 1 : a.key < b.key ? -1 : 1));
}

/** Tokens a turn under way has used, its members' in it. */
export const usedIn = (its: Doings[string]): number => (its.used === undefined ? 0 : its.used.read + its.used.cached + its.used.written) + Object.values(its.members?.used ?? {}).reduce((sum, one) => sum + one, 0);
/** What today came to so far, as told and with what was used since. */
export const usedToday = ({ day, grown, usage }: { readonly day?: { readonly total: { readonly tokens: number } } | undefined; readonly grown: Grown; readonly usage?: { readonly days: readonly { readonly tokens: number }[] } | undefined }): number => (day === undefined ? (usage?.days.at(-1)?.tokens ?? 0) : day.total.tokens + grownBy(grown));

/** By session and turn: what it had used when the day's use was told, and what it has used by now. */
export type Grown = Readonly<Record<string, { readonly from: number; readonly to: number }>>;
/** `counted`: all of it is in the day's use as it was just told. One that is over stays, until that is told again. */
export function grownWith(had: Grown, doing: Doings, counted = false): Grown {
  const now: Record<string, { from: number; to: number }> = { ...had };
  for (const [session, its] of Object.entries(doing)) {
    if (its.turn === undefined) continue;
    const key = `${session} ${String(its.turn.n)}`;
    const used = usedIn(its);
    now[key] = { from: counted ? used : (had[key]?.from ?? 0), to: Math.max(used, had[key]?.to ?? 0) };
  }
  return now;
}
export const grownBy = (grown: Grown): number => Object.values(grown).reduce((sum, { from, to }) => sum + to - from, 0);

/** A session that moved while the person was away, or a scheduled time that passed without a run. */
export interface AwayRow {
  readonly key: string;
  readonly dot: 'ok' | 'bad' | 'missed' | 'unread';
  readonly session?: string;
  readonly turn?: number;
  readonly schedule?: string;
  readonly title: string;
  readonly why: string;
  readonly at: string;
  /** How many files it changed, where that is known. */
  readonly changed?: number;
  /** No one has looked at it since. */
  readonly fresh?: true;
}

/** How many whole hours after it was due a time was noted as not run; the task may allow more or fewer by now. Undefined where it is not known, or was less than one. */
export const hoursLate = (due: string | undefined, noted: string | undefined): number | undefined => (due === undefined || noted === undefined ? undefined : Math.floor((Date.parse(noted) - Date.parse(due)) / 3_600_000) || undefined);

/** Why a scheduled time was not run, in the window's words; the program's own when it is another reason. `late`: how many hours late it was. */
export function missedWhy(why: string, late?: number): string {
  if (why === 'sccode was not running then') return late === undefined ? t('sccode 未运行') : t('sccode 未运行，已超过 {n} 小时', { n: late });
  const folder = /^the project (.*) is not there$/.exec(why)?.[1];
  if (folder !== undefined) return t('项目文件夹 {name} 不存在', { name: projectName(folder) });
  const cap = /^the daily limit for scheduled tasks \((\d+) tokens\) is spent$/.exec(why)?.[1];
  if (cap !== undefined) return t('已达到每日上限 {n} token', { n: tokens(Number(cap)) });
  if (why === 'no model is chosen') return t('未选择默认模型');
  if (why === 'all schedules were paused then') return t('当时全部定时任务已暂停');
  if (/[\\/]settings\.json\b/.test(why)) return t('设置文件 settings.json 无法使用');
  return causeOf(why);
}

/** What ended while the person was away; one running (again) now is among what is at work instead. */
export function awayRows(report: Report, missed: Missed, summaries: readonly SessionSummary[] = []): AwayRow[] {
  const running = new Set(summaries.flatMap((one) => (one.running ? [one.id] : [])));
  const moved = report.flatMap((entry): AwayRow[] => {
    const last = entry.turns.at(-1);
    if (last === undefined || last.state === 'running' || running.has(entry.id)) return [];
    const failed = last.state === 'failed' || last.state === 'lost';
    const goal = entry.goal !== undefined && last.by === 'app' ? entry.goal : undefined;
    const goalState = goal === undefined || last.state !== 'done' ? undefined : t(GOAL_STATES[goal.state as 'out'] ?? '');
    const changed = entry.turns.reduce((sum, turn) => sum + turn.changed, 0);
    const who = goal !== undefined ? t('目标') : entry.learning === true ? (entry.titleBy === 'learning' ? undefined : t('自行学习')) : entry.turns.some((turn) => turn.by === 'schedule') ? t('定时') : undefined;
    const end = goalState ?? (failed && last.error !== undefined ? t('失败：{error}', { error: causeOf(firstLine(last.error)) }) : last.capped === true ? t('已达到每日上限') : endWord(last));
    const more = [changed === 0 ? undefined : t('修改 {n} 个文件', { n: changed }), entry.refused.length === 0 ? undefined : t('{n} 项操作未获批准', { n: entry.refused.length })].filter((one) => one !== undefined);
    const well = goal === undefined ? endedWell(last) : last.state === 'done' && (goal.state === 'done' || goal.state === 'active');
    const dot = failed ? 'bad' : well ? 'ok' : 'unread';
    return [{ key: entry.id, dot, session: entry.id, turn: last.n, title: called(entry), why: `${who === undefined ? '' : `${who} · `}${[end, ...more].join(t('，'))}`, at: last.ended ?? last.started, fresh: true, ...(changed === 0 ? {} : { changed }) }];
  });
  const passed = missed.map((one): AwayRow => {
    const why = missedWhy(one.why, hoursLate(one.at, one.noted));
    return { key: one.schedule, dot: 'missed', schedule: one.schedule, title: one.task, why: `${t('定时')} · ${one.times > 1 ? t('错过 {n} 次：{why}', { n: one.times, why }) : t('错过：{why}', { why })}`, at: one.at, fresh: true };
  });
  return [...moved, ...passed].sort((a, b) => (a.at < b.at ? 1 : -1));
}

const sameDay = (iso: string, now: Date): boolean => new Date(iso).toDateString() === now.toDateString();

/**
 * What has ended, the latest first: what happened while the person was away, then the other sessions that ended today or
 * that they have not looked at since. `been`: up to which turn they have seen each.
 */
export function endedRows(away: readonly AwayRow[], summaries: readonly SessionSummary[], unread: ReadonlySet<string>, been: Been, now = new Date()): AwayRow[] {
  const told = new Set(away.map((row) => row.session));
  const seen = away.map((row): AwayRow => {
    const { fresh: _fresh, ...rest } = row;
    return row.session !== undefined && row.turn! <= (been[row.session] ?? 0) ? rest : row;
  });
  const others = summaries.flatMap((one): AwayRow[] => {
    const { last } = one;
    if (last === undefined || last.state === 'running' || one.running || one.archived !== undefined || told.has(one.id) || !(unread.has(one.id) || sameDay(last.at, now))) return [];
    const failed = last.state === 'failed' || last.state === 'lost';
    const why = failed && last.error !== undefined ? t('失败：{error}', { error: causeOf(firstLine(last.error)) }) : endWord(last);
    return [{ key: one.id, dot: failed ? 'bad' : endedWell(last) ? 'ok' : 'unread', session: one.id, turn: last.n, title: called(one), why, at: last.at, ...(unread.has(one.id) ? { fresh: true as const } : {}) }];
  });
  return [...seen, ...others].sort((a, b) => (a.at < b.at ? 1 : -1));
}

/** A project on the workbench: its sessions that have no place above, the latest first, and how many it has in all. */
export interface ProjectRow {
  readonly key: string;
  readonly sessions: readonly SessionSummary[];
  readonly all: number;
}
/** `paths`: in their order; `placed`: the sessions that stand elsewhere on the page. */
export function projectRows(paths: readonly string[], summaries: readonly SessionSummary[], placed: ReadonlySet<string>, most: number): ProjectRow[] {
  const its = new Map(paths.map((path) => [path, [] as SessionSummary[]]));
  for (const one of summaries) if (one.archived === undefined) its.get(projectOf(one))?.push(one);
  return [...its].map(([key, all]) => ({ key, all: all.length, sessions: all.filter((one) => !placed.has(one.id)).slice(0, most) }));
}

/** Up to which turn the person has seen each session. */
export type Been = Readonly<Record<string, number>>;
/** The last turn there is to see in one: a turn still running has not ended in front of anyone. */
export const seenTo = ({ last }: SessionSummary): number => (last === undefined ? 0 : last.state === 'running' ? last.n - 1 : last.n);

/** What there is to read of a time away. */
export interface Look {
  readonly since: string;
  readonly report: Report;
  readonly missed: Missed;
}
/**
 * What there is to read after a time away. `before`: what there was when it began, of which what the person has not
 * been to stays, so a few minutes away do not take the place of a night. What they have seen to its end is in neither.
 */
export function lookedBack(before: Look | undefined, found: Look, been: Been): Look {
  const unread = (entry: Report[number]): Report[number][] => {
    const turns = entry.turns.filter((turn) => turn.n > (been[entry.id] ?? 0));
    return turns.length === 0 ? [] : [turns.length === entry.turns.length ? entry : { ...entry, turns }];
  };
  const again = new Set(found.report.map((entry) => entry.id));
  const kept = (before?.report ?? []).filter((entry) => !again.has(entry.id)).flatMap(unread);
  const passed = new Map((before?.missed ?? []).map((one) => [one.schedule, one]));
  const missed = found.missed.map((one) => ({ ...one, times: one.times + (passed.get(one.schedule)?.times ?? 0) }));
  const since = before !== undefined && (kept.length > 0 || passed.size > 0) ? before.since : found.since;
  for (const one of missed) passed.delete(one.schedule);
  return { since, report: [...found.report.flatMap(unread), ...kept], missed: [...missed, ...passed.values()] };
}

/** The rows a glance takes in, in their order: one that failed or did not run has its place before those that went well. */
export function glance(rows: readonly AwayRow[], most: number): readonly AwayRow[] {
  const wrong = rows.filter((row) => row.dot === 'bad' || row.dot === 'missed');
  const kept = new Set([...wrong, ...rows.filter((row) => !wrong.includes(row))].slice(0, most));
  return rows.filter((row) => kept.has(row));
}

/** The rows of sessions that have no place in the groups before theirs: one session stands once on the page. */
export function apart<R extends { readonly session?: string }>(rows: readonly R[], ...before: readonly (readonly { readonly session?: string }[])[]): readonly R[] {
  const placed = new Set(before.flatMap((group) => group.flatMap((row) => row.session ?? [])));
  return rows.some((row) => row.session !== undefined && placed.has(row.session)) ? rows.filter((row) => row.session === undefined || !placed.has(row.session)) : rows;
}

/**
 * Rows held still while the pointer is over them: each keeps its place with what it says now, one that is gone stays as
 * it was, new ones come after. Let go, they are simply the rows there are.
 */
export function hold<R extends { readonly key: string }>(shown: readonly R[], now: readonly R[], held: boolean): readonly R[] {
  if (!held) return now;
  const next = new Map(now.map((row) => [row.key, row]));
  const there = new Set(shown.map((row) => row.key));
  return [...shown.map((row) => next.get(row.key) ?? row), ...now.filter((row) => !there.has(row.key))];
}

/** What stops when these sessions are deleted, as they are now: turns, goals, members, background commands. */
export function stopsWords(which: readonly { readonly id: string }[], doing: Doings): string | undefined {
  const its = which.flatMap(({ id }) => doing[id] ?? []);
  if (its.length === 0) return undefined;
  const sum = (of: (one: Doings[string]) => number | undefined): number => its.reduce((all, one) => all + (of(one) ?? 0), 0);
  const [turns, goals, members, jobs, later] = [sum((one) => (one.turn === undefined ? 0 : 1)), sum((one) => (one.goal === undefined ? 0 : 1)), sum((one) => one.members?.working), sum((one) => one.jobs), sum((one) => (one.resumeAt === undefined ? 0 : 1))];
  return [
    turns === 0 ? undefined : which.length === 1 ? t('当前一轮') : t('{n} 轮正在运行', { n: turns }),
    goals === 0 ? undefined : which.length === 1 ? t('目标') : t('{n} 个目标', { n: goals }),
    members === 0 ? undefined : t('{n} 个成员', { n: members }),
    jobs === 0 ? undefined : t('{n} 条后台命令', { n: jobs }),
    later === 0 ? undefined : t('等待自动继续的一轮'),
  ].filter((part) => part !== undefined).join(t('、'));
}
