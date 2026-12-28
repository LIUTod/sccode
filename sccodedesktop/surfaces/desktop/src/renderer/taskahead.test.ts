/** The day ahead of the scheduled tasks: every run in it, and what stands for them on the axis. */

import { expect, it } from 'vitest';

import { ahead, DAY, HOUR, marksOf } from './taskahead.ts';

const now = new Date('2026-12-28T09:10:00.000Z');
const iso = (ms: number): string => new Date(now.getTime() + ms).toISOString();
const every = (step: number, count: number, first = step): string[] => Array.from({ length: count }, (_, n) => iso(first + n * step));

it('one that runs every hour is there with each of its runs of the day, not with the next alone', () => {
  const hourly = { id: 'hourly', next: iso(50 * 60_000), soon: every(HOUR, 48, 50 * 60_000) };
  const nightly = { id: 'nightly', next: iso(HOUR / 2), soon: [iso(HOUR / 2), iso(HOUR / 2 + DAY)] };
  const shown = ahead([hourly, nightly, { id: 'weekly', next: iso(3 * DAY) }, { id: 'off' }], now);
  expect(shown.map((one) => [one.id, one.runs.length])).toEqual([['nightly', 1], ['hourly', 24]]);
  expect(shown[1]!.runs.at(-1)).toBeLessThanOrEqual(now.getTime() + DAY);
});

it('as the time goes on, those gone by leave the axis and the ones after them come onto it', () => {
  const hourly = { next: iso(HOUR), soon: every(HOUR, 48) };
  const later = new Date(now.getTime() + 5.5 * HOUR);
  const [one] = ahead([hourly], later);
  // The next that was told stays until the host says otherwise.
  expect(one!.runs[0]).toBe(Date.parse(hourly.next));
  expect(one!.runs.slice(1).map((at) => (at - later.getTime()) / HOUR)).toEqual(Array.from({ length: 24 }, (_, n) => n + 0.5));
});

it('dots while they stand apart, a line for each where they are near, one stretch where they cannot be told apart', () => {
  const at = (...hours: readonly number[]): number[] => hours.map((hour) => now.getTime() + hour * HOUR);
  expect(marksOf(at(3))).toEqual({ as: 'dots', at: [{ from: at(3)[0] }] });
  expect(marksOf(at(1, 5, 9))).toMatchObject({ as: 'dots', at: [{}, {}, {}] });
  const hourly = marksOf(at(...Array.from({ length: 24 }, (_, n) => n + 1)));
  expect([hourly.as, hourly.at.length, hourly.at.some((one) => one.to !== undefined)]).toEqual(['lines', 24, false]);
  // Every five minutes from nine to ten and once more in the evening.
  const some = at(...Array.from({ length: 13 }, (_, n) => 1 + n / 12), 12);
  expect(marksOf(some)).toEqual({ as: 'lines', at: [{ from: some[0], to: some[12] }, { from: some[13] }] });
  // Two within a quarter of an hour are two.
  expect(marksOf(at(1, 1.25)).at).toHaveLength(2);
});
