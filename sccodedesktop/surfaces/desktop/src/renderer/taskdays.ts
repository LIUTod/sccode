/** How a task's runs of the last days came out: a mark for each day, and in words (`windows/taskdots.tsx`). */

import type { Response } from '@sccode/session/protocol';

import { t } from './i18n.ts';
import { dayName, weekdayOf } from './when.ts';

export type RunDays = NonNullable<Extract<Response, { runs: unknown }>['days']>;
/** How many runs of a day came out how. */
export type Counts = RunDays[string][string];
/** `idle`: there was nothing to run; `none`: the task was not there yet. */
export type Mark = 'running' | 'bad' | 'hold' | 'missed' | 'still' | 'ok' | 'idle' | 'none';
export interface Day {
  /** `2026-12-23`, the person's own day. */
  readonly day: string;
  readonly mark: Mark;
  readonly counts?: Counts;
}

/** The first of these a day has is its mark: what goes on now, then what went worst. */
const MARKS: readonly (readonly [Mark, readonly (keyof Counts)[]])[] = [
  ['running', ['running']],
  ['bad', ['failed', 'lost']],
  ['hold', ['budget']],
  ['missed', ['missed']],
  ['still', ['left', 'cut', 'stopped', 'unknown']],
  ['ok', ['done']],
];

const two = (n: number): string => String(n).padStart(2, '0');
const keyOf = (date: Date): string => `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;

/** The last `count` days, today last, of a task there since `created`. */
export function daysOf(its: Readonly<Record<string, Counts>> | undefined, created: string, now: Date, count: number): readonly Day[] {
  const since = keyOf(new Date(created));
  return Array.from({ length: count }, (_, at): Day => {
    const day = keyOf(new Date(now.getFullYear(), now.getMonth(), now.getDate() - count + 1 + at));
    const counts = its?.[day];
    if (counts === undefined) return { day, mark: day < since ? 'none' : 'idle' };
    return { day, counts, mark: MARKS.find(([, ends]) => ends.some((end) => (counts[end] ?? 0) > 0))?.[0] ?? 'idle' };
  });
}

/** `3 次已完成，1 次失败`; empty: there were none. */
export function countWords(days: readonly Day[]): string {
  const sum = (...ends: readonly (keyof Counts)[]): number => days.reduce((all, { counts }) => all + ends.reduce((n, end) => n + (counts?.[end] ?? 0), 0), 0);
  const said = (n: number, words: string): string[] => (n === 0 ? [] : [words]);
  const [done, left, failed, lost, budget, missed, stopped, running, unknown] = [sum('done'), sum('left', 'cut'), sum('failed'), sum('lost'), sum('budget'), sum('missed'), sum('stopped'), sum('running'), sum('unknown')];
  return [
    ...said(running, t('{n} 次运行中', { n: running })),
    ...said(done, t('{n} 次已完成', { n: done })),
    ...said(left, t('{n} 次未做完', { n: left })),
    ...said(failed, t('{n} 次失败', { n: failed })),
    ...said(lost, t('{n} 次中断', { n: lost })),
    ...said(budget, t('{n} 次预算用完', { n: budget })),
    ...said(missed, t('{n} 次错过', { n: missed })),
    ...said(stopped, t('{n} 次停止', { n: stopped })),
    ...said(unknown, t('{n} 次已运行', { n: unknown })),
  ].join(t('，'));
}

/** A day as the page names it: `今天`, `昨天`, `12-23 周三`. */
export function dayWords(day: string, now: Date): string {
  const noon = `${day}T12:00:00`;
  const { name, date } = dayName(noon, now);
  return date === undefined ? `${name} ${weekdayOf(new Date(noon))}` : name;
}
/** `12-23 周三：1 次失败`. */
export const dayTold = (day: Day, now: Date): string => `${dayWords(day.day, now)}${t('：')}${countWords([day]) || t('没有运行')}`;
