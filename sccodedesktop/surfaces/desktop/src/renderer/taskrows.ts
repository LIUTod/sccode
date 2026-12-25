/** Scheduled tasks and goals as the tasks' window lists them: how a run ended, how a goal stands, what the form reads. */

import type { Response, ScheduleView, SessionSummary } from '@sccode/session/protocol';
import type { Goal } from '@sccode/session/goal';

import { goalWaits, missedWhy, type Doings } from './benchrows.ts';
import { endedWell, endWord } from './endwords.ts';
import { GOAL_STATES, goalWhy } from './goalview.ts';
import { t } from './i18n.ts';
import { tokens } from './meters.ts';
import { weekdayOf } from './when.ts';

export type Run = Extract<Response, { runs: unknown }>['runs'][number];

/** How many whole hours late a run was when it was noted as missed. The task may allow more or fewer by now. */
const hoursLate = (run: Run): number | undefined => (run.due === undefined ? undefined : Math.floor((Date.parse(run.at) - Date.parse(run.due)) / 3_600_000) || undefined);

/** How a run ended, or why there was none. */
export function runWords(run: Run): { readonly dot: string; readonly label: string; readonly why?: string; readonly bad?: true } {
  if (run.state === undefined && run.session !== undefined) return { dot: 'unread', label: t('已运行') };
  if (run.state === undefined) return { dot: 'missed', label: t('错过'), ...(run.why === undefined ? {} : { why: missedWhy(run.why, hoursLate(run)) }) };
  if (run.state === 'running') return { dot: 'running', label: t('运行中') };
  const label = run.capped === true ? t('已达到每日上限') : endWord(run);
  if (run.state === 'failed' || run.state === 'lost') return { dot: 'bad', label, ...(run.error === undefined ? {} : { why: run.error.split('\n')[0]! }), bad: true };
  return { dot: run.state === 'budget' ? 'hold' : endedWell(run) ? 'ok' : 'unread', label, ...(run.refused === undefined ? {} : { why: t('{n} 项操作未获批准', { n: run.refused }) }) };
}

/** Where a schedule stands in the window: its last run needs the person, it runs by itself, or it does not. */
export type Stand = 'needs' | 'on' | 'off';
/** What of a schedule says where it stands. */
type Standing = Pick<ScheduleView, 'every' | 'last' | 'next' | 'paused'>;
/** Its only time has gone by, or its rule has no more: it does not run again. `held`: all are paused, and none has a next time. */
export const isOver = (schedule: Standing, held: boolean): boolean => schedule.next === undefined && schedule.paused === undefined && (!held || (schedule.every.kind === 'once' && schedule.last !== undefined));
/** It failed, was cut short or was missed; of one whose session is gone nothing is known, and nothing is to be done. */
const wants = (run: Run): boolean => (run.state === undefined ? run.session === undefined : !(endedWell(run) || run.state === 'stopped' || run.state === 'running'));
/** `again`: what failed is being run again from here: it stays where it is until that ends. */
export function standOf(schedule: Standing, last: Run | undefined, held: boolean, again = false): Stand {
  if (schedule.paused !== undefined) return 'off';
  if (last !== undefined && (wants(last) || (again && last.state === 'running'))) return 'needs';
  return isOver(schedule, held) ? 'off' : 'on';
}
const by = <T,>(key: (one: T) => string, turned = false) => (a: T, b: T): number => ((x, y) => (x === y ? 0 : x < y === turned ? 1 : -1))(key(a), key(b));
/** Every schedule in the one part it belongs to: those that need the person, the latest first; the next to run first; the last one set aside first. */
export function parted<T extends Standing & { readonly id: string }>(schedules: readonly T[], lasts: Readonly<Record<string, Run>>, held: boolean, again: ReadonlySet<string> = new Set()): Readonly<Record<Stand, readonly T[]>> {
  const parts: Record<Stand, T[]> = { needs: [], on: [], off: [] };
  for (const one of schedules) parts[standOf(one, lasts[one.id], held, again.has(one.id))].push(one);
  parts.needs.sort(by((one) => lasts[one.id]?.at ?? '', true));
  parts.on.sort(by((one) => one.next ?? '~'));
  parts.off.sort(by((one) => one.paused ?? '', true));
  return parts;
}

/** Thousands, millions, and the Chinese ten thousand in both its forms. */
const UNITS: readonly (readonly [RegExp, number])[] = [
  [/k/i, 1000],
  [/m/i, 1_000_000],
  [/[\u4e07\u842c]/, 10_000],
];
/** A number of tokens as a person types one: `200,000`, `20 万`, `200k`; undefined when it is none. */
export function amountOf(typed: string): number | undefined {
  const found = /^(\d+(?:\.\d+)?)\s*([km\u4e07\u842c]?)$/i.exec(typed.trim().replace(/[,\uff0c]/g, ''));
  if (found === null) return undefined;
  const amount = Math.round(Number(found[1]) * (UNITS.find(([unit]) => unit.test(found[2]!))?.[1] ?? 1) * 1000) / 1000;
  return Number.isInteger(amount) && amount > 0 ? amount : undefined;
}

const DAYS_AHEAD = 90;
const two = (n: number): string => String(n).padStart(2, '0');
/** The days a single run can be set for; `set`: one that stands already, further off or gone by. */
export function daysAhead(now: Date, set?: string): { readonly value: string; readonly name: string; readonly note?: string }[] {
  const option = (date: Date, note?: string) => {
    const value = `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
    return { value, name: `${date.getFullYear() === now.getFullYear() ? value.slice(5) : value} ${weekdayOf(date)}`, ...(note === undefined ? {} : { note }) };
  };
  const days = Array.from({ length: DAYS_AHEAD }, (_, at) => option(new Date(now.getFullYear(), now.getMonth(), now.getDate() + at), at === 0 ? t('今天') : at === 1 ? t('明天') : undefined));
  if (set === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(set) || days.some((day) => day.value === set)) return days;
  const own = option(new Date(`${set}T12:00`));
  return set < days[0]!.value ? [own, ...days] : [...days, own];
}

export interface GoalRow {
  readonly session: string;
  readonly dot: string;
  readonly text: string;
  readonly facts: readonly string[];
  readonly act: 'pause' | 'resume';
}
const folderName = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? path;
/** Goals not yet done, of sessions not put away: those at work first, each then by when it last moved. */
export function goalRows(summaries: readonly SessionSummary[], doing: Doings): GoalRow[] {
  return summaries
    .flatMap((summary): (GoalRow & { readonly at: string })[] => {
      const { goal } = summary;
      if (goal === undefined || summary.archived !== undefined || goal.state === 'done') return [];
      const its = doing[summary.id]?.goal;
      const state = goal.state as Goal['state'];
      const why = goalWhy({ ...goal, state, budget: its?.budget ?? {}, from: 0 });
      const waits = state === 'paused' && goal.resumeAt !== undefined;
      const facts = [
        t(GOAL_STATES[state] ?? ''),
        its === undefined ? undefined : its.budget.turns === undefined ? t('第 {n} 轮', { n: its.used.turns }) : t('第 {n}/{all} 轮', { n: its.used.turns, all: its.budget.turns }),
        its === undefined ? undefined : t('{n} token', { n: tokens(its.used.tokens) }),
        state === 'active' ? undefined : why,
        summary.project === '' ? undefined : folderName(summary.project),
      ].filter((fact) => fact !== undefined && fact !== '') as string[];
      return [{ session: summary.id, dot: state === 'active' ? 'running' : waits || goalWaits(goal) ? 'hold' : 'unread', text: goal.text, facts, act: state === 'active' || waits ? 'pause' : 'resume', at: summary.updated }];
    })
    .sort((a, b) => Number(b.dot === 'running') - Number(a.dot === 'running') || (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
    .map(({ at: _, ...row }) => row);
}
