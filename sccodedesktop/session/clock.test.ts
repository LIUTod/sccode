/** The day where the person is: when it began, also on the days the clocks change. */

import { describe, expect, it } from 'vitest';

import { dayStart } from './clock.ts';

describe('when a day began', () => {
  it.each([
    ['2026-12-23T12:34:56.789Z', 'UTC', '2026-12-23T00:00:00.000Z'],
    ['2026-12-23T00:00:00.000Z', 'UTC', '2026-12-23T00:00:00.000Z'],
    ['2026-12-23T15:59:00Z', 'Asia/Shanghai', '2026-12-22T16:00:00.000Z'],
    ['2026-12-23T16:00:00Z', 'Asia/Shanghai', '2026-12-23T16:00:00.000Z'],
    // Forward an hour at two, back an hour at two.
    ['2026-03-08T20:00:00Z', 'America/New_York', '2026-03-08T05:00:00.000Z'],
    ['2026-11-01T20:00:00Z', 'America/New_York', '2026-11-01T04:00:00.000Z'],
    ['2026-11-01T05:30:00Z', 'America/New_York', '2026-11-01T04:00:00.000Z'],
    ['2026-11-01T06:30:00Z', 'America/New_York', '2026-11-01T04:00:00.000Z'],
    // Half an hour forward at two.
    ['2026-10-04T05:00:00Z', 'Australia/Lord_Howe', '2026-10-03T13:30:00.000Z'],
    // No midnight that day: the clocks went forward at it.
    ['2026-04-24T12:00:00Z', 'Africa/Cairo', '2026-04-23T22:00:00.000Z'],
  ])('%s in %s: %s', (at, zone, start) => {
    expect(dayStart(new Date(at), zone).toISOString()).toBe(start);
  });
});
