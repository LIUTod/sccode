/** The tasks that run within a day from now, each with every time it will as the host tells them, and how those are drawn on one axis (`windows/timetable.tsx`). */

import type { ScheduleView } from '@sccode/session/protocol';

export const HOUR = 3_600_000;
export const DAY = 24 * HOUR;

/** `runs`: moments (ms), in order. The first may be just gone by: the host has not told of it yet. */
export type Ahead<T> = T & { readonly next: string; readonly runs: readonly number[] };

/** Those that run within a day from now, the next one first. */
export const ahead = <T extends Pick<ScheduleView, 'next' | 'soon'>>(schedules: readonly T[], now: Date): readonly Ahead<T>[] =>
  schedules
    .flatMap((one) => {
      if (one.next === undefined || Date.parse(one.next) - now.getTime() > DAY) return [];
      const runs = (one.soon ?? [one.next]).map((at) => Date.parse(at)).filter((at, n) => (n === 0 || at > now.getTime()) && at - now.getTime() <= DAY);
      return [{ ...one, next: one.next, runs }];
    })
    .sort((a, b) => (a.next < b.next ? -1 : a.next > b.next ? 1 : 0));

/** Nearer to one another than this, dots of their full size would touch on a narrow axis. */
const APART = 2 * HOUR;
/** And nearer than this, lines would: they are drawn as one stretch. */
const DENSE = 30 * 60_000;

export interface Marks {
  /** Dots, or a line for each. */
  readonly as: 'dots' | 'lines';
  /** Moments, or from one to another where they are too many to be told apart. */
  readonly at: readonly { readonly from: number; readonly to?: number }[];
}
/** What stands for the runs of one task on the axis. */
export function marksOf(runs: readonly number[]): Marks {
  const at: { from: number; to?: number }[] = [];
  for (let n = 0; n < runs.length; ) {
    let end = n;
    while (end + 1 < runs.length && runs[end + 1]! - runs[end]! < DENSE) end += 1;
    // Two near one another are still two.
    if (end - n < 2) end = n;
    at.push(end === n ? { from: runs[n]! } : { from: runs[n]!, to: runs[end]! });
    n = end + 1;
  }
  return { as: runs.some((one, n) => n > 0 && one - runs[n - 1]! < APART) ? 'lines' : 'dots', at };
}
