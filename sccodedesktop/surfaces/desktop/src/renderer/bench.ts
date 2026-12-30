/**
 * What the workbench follows besides the sessions themselves: what each is doing, the schedules, what happened while
 * the person was away, today's tokens. Asked for once connected, then changed as the host tells; nothing is polled.
 */

import { useMemo } from 'react';

import type { Response, UsageView } from '@sccode/session/protocol';

import { grownWith, hoursLate, lookedBack, missedWhy, owedAfter, seenTo, waitingRows, type Been, type Doings, type Grown, type Look, type Missed, type Owed, type Report, type WaitingRow } from './benchrows.ts';
import { cutOff, failure } from './client.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { getPrefs } from './prefs.ts';
import { actions, getState, onConnected, onNotice, seenBefore, subscribe, useStore } from './store.ts';

export type Schedules = Extract<Response, { schedules: unknown }>['schedules'];
export type Together = Extract<Response, { together: unknown }>['together'];

/** What was refused and not yet looked at outlives the window: it is in no later report. */
const OWED = 'sccode.owed';
const owedBefore = ((): readonly Owed[] => {
  try {
    const kept = JSON.parse(localStorage.getItem(OWED) ?? '[]') as unknown;
    return Array.isArray(kept) ? (kept as readonly Owed[]).filter((one) => typeof one?.session === 'string' && Array.isArray(one.steps)) : [];
  } catch {
    return [];
  }
})();

export const bench = live<{
  readonly doing: Doings;
  /** `doing` has been told once. */
  readonly known: boolean;
  readonly schedules: Schedules;
  /** Why they could not be read: none of them runs then. */
  readonly unread?: string | undefined;
  /** What holds for all of them: paused, the tokens their runs may spend in a day and spent today. */
  readonly together: Together;
  readonly usage?: UsageView | undefined;
  /** Of today alone: what the tokens went to. */
  readonly day?: UsageView | undefined;
  /** What was used since `day` was told, by turn: what each had used by then, and by now (`grownIn`). */
  readonly grown: Grown;
  /** Since when the person was away, and what happened then. */
  readonly since?: string | undefined;
  readonly report: Report;
  readonly missed: Missed;
  /** The runs that did not happen have been said (`notices.tsx`). */
  readonly told: boolean;
  /** Up to which turn they have seen each session, since the window opened. */
  readonly been: Been;
  /** What was refused while they were away, until they have been to it (`benchrows.ts`). */
  readonly owed: readonly Owed[];
}>({ doing: {}, known: false, schedules: [], together: { spent: 0 }, report: [], missed: [], told: false, been: {}, owed: owedBefore, grown: {} });

const owe = (owed: readonly Owed[]): Partial<ReturnType<typeof bench.get>> => {
  try {
    localStorage.setItem(OWED, JSON.stringify(owed));
  } catch {
    // Then it is kept only while the window is open.
  }
  return { owed };
};

/** The runs to come, the soonest first. */
export const coming = (schedules: Schedules): (Schedules[number] & { readonly next: string })[] => schedules.flatMap((one) => (one.next === undefined ? [] : [{ ...one, next: one.next }])).sort((a, b) => (a.next < b.next ? -1 : 1));
/** What a task is called: its name, or how it begins. */
export const taskName = (one: Schedules[number]): string => one.name ?? one.task.trim().split('\n')[0]!;

// ---------- away, and back

/** Gone for less than this, coming back changes nothing on the workbench. */
const AWAY_MS = 5 * 60_000;
/** When the window was last left; undefined while it is looked at. Opened behind others, it is as it was left before. */
let left: string | undefined = document.hasFocus() ? undefined : (seenBefore ?? new Date().toISOString());

/** What there was to read when the last time away began, and since when that was asked for. */
let before: Look | undefined;
let asked: string | undefined;

/** Looks back at what happened since a moment. */
export async function refreshReport(since: string): Promise<void> {
  if (left !== undefined && since < left) left = since;
  const answer = await actions.ask({ kind: 'report', since });
  if (!('report' in answer)) return;
  const { report, missed = [] } = answer;
  // Nothing happened since: what there was to read before stays.
  if (report.every((entry) => entry.turns.length === 0) && missed.length === 0) return;
  bench.set((now) => {
    if (asked !== since) before = now.since === undefined ? undefined : { since: now.since, report: now.report, missed: now.missed };
    asked = since;
    return { ...owe(owedAfter(now.owed, report, now.been)), ...lookedBack(before, { since, report, missed }, now.been), told: now.told && missed.every((one) => now.missed.some((had) => had.schedule === one.schedule && had.at === one.at)) };
  });
}
/** 全部标为已读: what waits for a decision goes on waiting. */
export function markRead(): void {
  before = undefined;
  bench.set((now) => ({ report: [], missed: [], been: { ...now.been, ...Object.fromEntries(now.report.map((entry) => [entry.id, Math.max(now.been[entry.id] ?? 0, entry.turns.at(-1)!.n)])) } }));
}
let reporting: number | undefined;
/** Something ended while no one looked: the report is brought up to date, once for things that end together. A look elsewhere for a moment is no time away. */
const reportSoon = (): void => {
  window.clearTimeout(reporting);
  reporting = window.setTimeout(() => {
    if (left !== undefined && Date.now() - Date.parse(left) >= AWAY_MS) void refreshReport(left);
  }, 1000);
};
window.addEventListener('blur', () => {
  left ??= new Date().toISOString();
  seen(front);
});
/** Looked at again: today's use, where the last known is of a day before. */
export function lookAgain(): void {
  const upTo = bench.get().usage?.days.at(-1)?.day;
  if (upTo !== undefined && Number(upTo.slice(8)) !== new Date().getDate() && getState().connected) void refreshUsage();
}
window.addEventListener('focus', () => {
  seen(front);
  lookAgain();
  const since = left;
  left = undefined;
  if (since !== undefined && Date.now() - Date.parse(since) >= AWAY_MS && getState().connected) void refreshReport(since);
});

/** The person looks, or looked until now, at a session: what ended in it is seen, and what was refused there is theirs to take up. */
function seen(session: string): void {
  const summary = getState().summaries.find((one) => one.id === session);
  const owes = bench.get().owed.find((one) => one.session === session);
  if (summary === undefined && owes === undefined) return;
  bench.set(({ been, owed }) => ({
    been: { ...been, [session]: Math.max(been[session] ?? 0, summary === undefined ? 0 : seenTo(summary), ...(owes?.steps ?? []).map((step) => step.turn)) },
    ...(owes === undefined ? {} : owe(owed.filter((one) => one !== owes))),
  }));
}
let front = getState().active;
subscribe(() => {
  const { active } = getState();
  if (active === front) return;
  // Going from one to another, the person was in front of the first until now.
  const from = front;
  front = active;
  seen(from);
  seen(active);
});

// ---------- the rest

export async function refreshSchedules(): Promise<void> {
  const [answer, all] = await Promise.all([actions.ask({ kind: 'schedules' }), actions.ask({ kind: 'all-schedules' })]);
  bench.set({ ...(cutOff(answer) ? {} : { unread: failure(answer) }), ...('schedules' in answer ? { schedules: answer.schedules } : {}), ...('together' in all ? { together: all.together } : {}) });
}
async function refreshUsage(): Promise<void> {
  const [answer, day] = await Promise.all([actions.ask({ kind: 'usage', span: 30 }), actions.ask({ kind: 'usage', span: 1 })]);
  if ('usage' in answer) bench.set({ usage: answer.usage });
  // All that was used until now is in it: from here on what comes is counted beside it.
  if ('usage' in day) bench.set((now) => ({ day: day.usage, grown: grownWith({}, now.doing, true) }));
  window.clearTimeout(midnight);
  const now = new Date();
  midnight = window.setTimeout(() => void refreshUsage(), new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime() - now.getTime() + 1000);
}
let using: number | undefined;
/** Today is another day then. A computer that slept past it is heard of when a window is looked at (`lookAgain`). */
let midnight: number | undefined;
const usageSoon = (): void => {
  window.clearTimeout(using);
  using = window.setTimeout(() => {
    void refreshUsage();
    // What a run spent of the day's limit.
    if (bench.get().schedules.length > 0) void refreshSchedules();
  }, 1500);
};

/** What each session is at now: told of as it changes, a moment later. */
export async function refreshDoing(): Promise<void> {
  const answer = await actions.ask({ kind: 'doing' });
  bench.set({ known: true, ...('doing' in answer ? { doing: answer.doing } : {}) });
}
onConnected(() => {
  void refreshDoing();
  void refreshSchedules();
  void refreshUsage();
  // The first time the window opens at all there is nothing to look back on.
  if (bench.get().since === undefined && seenBefore !== undefined) void refreshReport(seenBefore);
});
/** A time that was not run, while the person is at the window. */
const sayNotRun = (schedule: string, why: string, due: string | undefined): void => {
  const its = bench.get().schedules.find((one) => one.id === schedule);
  const said = missedWhy(why, hoursLate(due, new Date().toISOString()));
  // The tasks' window is loaded only when it is asked for: it opens other parts of this one.
  actions.say(its === undefined ? t('定时任务未运行：{why}', { why: said }) : t('定时任务「{name}」未运行：{why}', { name: taskName(its), why: said }), {
    label: t('查看任务'),
    run: () => void import('./taskview.ts').then(({ openTasks }) => openTasks({ page: 'one', id: schedule })),
  });
};
onNotice((notice) => {
  if (notice.notice === 'doing') {
    const { [notice.session]: _was, ...rest } = bench.get().doing;
    const doing = notice.doing === null ? rest : { ...rest, [notice.session]: notice.doing };
    bench.set((now) => ({ doing, grown: grownWith(now.grown, doing) }));
  } else if (notice.notice === 'schedules-changed' || notice.notice === 'scheduled') {
    void refreshSchedules();
    if (left !== undefined) reportSoon();
    // The person is here: said at once, as no report will.
    else if (notice.notice === 'scheduled' && notice.error !== undefined) sayNotRun(notice.schedule, notice.error, notice.due);
  } else if (notice.notice === 'turn' && !notice.running) {
    usageSoon();
    if (left !== undefined) reportSoon();
  }
});

// ---------- what waits

let worked: { readonly from: readonly unknown[]; readonly rows: readonly WaitingRow[] } | undefined;
/** Worked out once for each change of what it is made of: the store tells of every word that streams in. */
function waitingNow({ questions, summaries }: ReturnType<typeof getState>, owed: readonly Owed[]): readonly WaitingRow[] {
  const from = [questions, summaries, owed, getPrefs().language];
  if (worked === undefined || from.some((part, at) => part !== worked!.from[at])) worked = { from, rows: waitingRows({ questions, summaries, owed }) };
  return worked.rows;
}

/** What waits for the person, for the workbench. */
export function useWaiting(): readonly WaitingRow[] {
  const owed = bench.use((now) => now.owed);
  return useStore((state) => waitingNow(state, owed));
}

/** How many things wait: for the count on the rail. A number, so it draws the rail only when it changes. */
export function useWaitingCount(): number {
  const owed = bench.use((now) => now.owed);
  return useStore((state) => waitingNow(state, owed).length);
}

/** The sessions something ended in that the person has not looked at: in a tab behind others, or while they were away. */
export function useUnread(): ReadonlySet<string> {
  const report = bench.use((now) => now.report);
  const been = bench.use((now) => now.been);
  const ids = useStore((state) => {
    const open = Object.values(state.sessions).flatMap((session) => (session.unread && !session.running ? [session.id] : []));
    const away = report.flatMap(({ id, turns }) => (turns.length > 0 && turns.at(-1)!.state !== 'running' && turns.at(-1)!.n > (been[id] ?? 0) && state.sessions[id]?.running !== true && state.sessions[id]?.goesOn !== true ? [id] : []));
    return [...new Set([...open, ...away])].join(' ');
  });
  return useMemo(() => new Set(ids === '' ? [] : ids.split(' ')), [ids]);
}
