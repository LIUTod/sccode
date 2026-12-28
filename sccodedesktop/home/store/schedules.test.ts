/** Schedules: when each is due, in local time; the latest missed run once, never a pile; one-time ones go. */

import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { openHome } from './home.ts';
import { addSchedule, badEvery, between, changeSchedule, due, lastRuns, latest, markRan, next, noteRun, noteRunEnds, readRuns, readSchedules, removeSchedule, settleAfterSleep, startOf, type Schedule } from './schedules.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

/** A local time: 2026-12-17 is a Thursday. */
const local = (day: number, hours: number, minutes = 0): Date => new Date(2026, 11, day, hours, minutes, 30);
const iso = (date: Date): string => date.toISOString();

describe('when it was last due', () => {
  it('each kind, in local time', () => {
    expect(latest({ kind: 'hour', minute: 15 }, local(17, 10, 20))).toEqual(new Date(2026, 11, 17, 10, 15));
    expect(latest({ kind: 'hour', minute: 15 }, local(17, 10, 5))).toEqual(new Date(2026, 11, 17, 9, 15));
    expect(latest({ kind: 'day', at: '09:00' }, local(17, 10))).toEqual(new Date(2026, 11, 17, 9, 0));
    expect(latest({ kind: 'day', at: '09:00' }, local(17, 8))).toEqual(new Date(2026, 11, 16, 9, 0));
    // Thursday the 17th: last Monday 9:00 was the 14th; last Thursday 9:00 after 10:00 today is today.
    expect(latest({ kind: 'week', day: 1, at: '09:00' }, local(17, 10))).toEqual(new Date(2026, 11, 14, 9, 0));
    expect(latest({ kind: 'week', day: 4, at: '09:00' }, local(17, 10))).toEqual(new Date(2026, 11, 17, 9, 0));
    expect(latest({ kind: 'week', day: 4, at: '11:00' }, local(17, 10))).toEqual(new Date(2026, 11, 10, 11, 0));
    expect(latest({ kind: 'once', at: '2026-12-18T09:00' }, local(17, 10))).toBeUndefined();
    expect(latest({ kind: 'once', at: '2026-12-17T09:00' }, local(17, 10))).toEqual(new Date(2026, 11, 17, 9, 0));
  });
});

describe('a calendar rule, in the zone it was set in', () => {
  const utc = (text: string): Date => new Date(text);
  const rule = (text: string) => ({ kind: 'rule', rule: text }) as const;
  // 2026-12-19 is a Saturday.
  it('weekdays at nine; every two hours at half past, counted from when it was made; the first of each month', () => {
    const made = utc('2026-12-17T02:10:00Z'); // 10:10 in Shanghai
    expect(latest(rule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0'), utc('2026-12-19T03:00:00Z'), 'Asia/Shanghai', made)).toEqual(utc('2026-12-18T01:00:00Z'));
    expect(latest(rule('FREQ=HOURLY;INTERVAL=2;BYMINUTE=30'), utc('2026-12-17T05:40:00Z'), 'Asia/Shanghai', made)).toEqual(utc('2026-12-17T04:30:00Z'));
    expect(latest(rule('FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=8;BYMINUTE=0'), utc('2026-12-19T03:00:00Z'), 'Asia/Shanghai', made)).toBeUndefined();
    expect(latest(rule('FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=8;BYMINUTE=0'), utc('2027-01-02T03:00:00Z'), 'Asia/Shanghai', made)).toEqual(utc('2027-01-01T00:00:00Z'));
  });

  it('ends after COUNT runs or past UNTIL: nothing comes next', () => {
    const made = utc('2026-12-15T04:00:00Z'); // noon in Shanghai
    const twice = rule('FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=2');
    expect(latest(twice, utc('2026-12-20T03:00:00Z'), 'Asia/Shanghai', made)).toEqual(utc('2026-12-17T01:00:00Z'));
    expect(next(twice, utc('2026-12-16T01:00:00Z'), 'Asia/Shanghai', made)).toEqual(utc('2026-12-17T01:00:00Z'));
    expect(next(twice, utc('2026-12-17T01:00:00Z'), 'Asia/Shanghai', made)).toBeUndefined();
    const until = rule('FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20261216T235959Z');
    expect(latest(until, utc('2026-12-20T03:00:00Z'), 'Asia/Shanghai', made)).toEqual(utc('2026-12-16T01:00:00Z'));
    expect(next(until, utc('2026-12-16T01:00:00Z'), 'Asia/Shanghai', made)).toBeUndefined();
  });

  it('the clock of the zone, across a change to summer time', () => {
    // New York moved its clocks on 2026-03-08: nine o'clock is 14:00 UTC before, 13:00 after.
    const made = utc('2026-03-01T12:00:00Z');
    expect(latest(rule('FREQ=DAILY;BYHOUR=9;BYMINUTE=0'), utc('2026-03-07T15:00:00Z'), 'America/New_York', made)).toEqual(utc('2026-03-07T14:00:00Z'));
    expect(latest(rule('FREQ=DAILY;BYHOUR=9;BYMINUTE=0'), utc('2026-03-09T15:00:00Z'), 'America/New_York', made)).toEqual(utc('2026-03-09T13:00:00Z'));
  });

  it('all that come between two moments, the later one with them: through a change of the clock, up to COUNT, and once', () => {
    // Berlin turns its clocks back on 2026-10-25: that day has 25 hours.
    const day = [utc('2026-10-24T22:00:00Z'), utc('2026-10-25T23:00:00Z')] as const;
    const hours = between({ kind: 'hour', minute: 0 }, ...day, 'Europe/Berlin');
    expect(hours[0]).toEqual(utc('2026-10-24T23:00:00Z'));
    expect(hours.at(-1)).toEqual(utc('2026-10-25T23:00:00Z'));
    // Each is what `next` says of the one before.
    for (const [n, at] of hours.entries()) expect(next({ kind: 'hour', minute: 0 }, hours[n - 1] ?? day[0], 'Europe/Berlin')).toEqual(at);
    const made = utc('2026-12-15T04:00:00Z');
    expect(between(rule('FREQ=DAILY;BYHOUR=9,21;BYMINUTE=0;COUNT=3'), made, utc('2026-12-20T00:00:00Z'), 'Asia/Shanghai', made)).toEqual([utc('2026-12-15T13:00:00Z'), utc('2026-12-16T01:00:00Z'), utc('2026-12-16T13:00:00Z')]);
    // New York turns them on at two on 2027-03-14: the hour left out falls on the one after it, which comes once.
    const spring = [utc('2027-03-14T05:30:00Z'), utc('2027-03-14T08:30:00Z')] as const;
    expect(between({ kind: 'hour', minute: 0 }, ...spring, 'America/New_York')).toEqual([utc('2027-03-14T06:00:00Z'), utc('2027-03-14T07:00:00Z'), utc('2027-03-14T08:00:00Z')]);
    expect(between(rule('FREQ=HOURLY;BYMINUTE=0,30'), ...spring, 'America/New_York', utc('2027-03-01T00:00:00Z')).map((at) => at.toISOString().slice(11, 16))).toEqual(['06:00', '06:30', '07:00', '07:30', '08:00', '08:30']);
    // Nor does it count as a run of a rule that has only so many, asked for all at once or one after another.
    const four = [rule('FREQ=HOURLY;BYMINUTE=0;COUNT=4'), 'America/New_York', spring[0]] as const;
    const runs = [utc('2027-03-14T06:00:00Z'), utc('2027-03-14T07:00:00Z'), utc('2027-03-14T08:00:00Z'), utc('2027-03-14T09:00:00Z')];
    expect(between(four[0], spring[0], utc('2027-03-15T05:30:00Z'), four[1], four[2])).toEqual(runs);
    for (const [n, at] of [...runs, undefined].entries()) expect(next(four[0], runs[n - 1] ?? spring[0], four[1], four[2])).toEqual(at);
    const once = { kind: 'once', at: '2026-12-16T09:00' } as const;
    expect(between(once, made, utc('2026-12-16T01:00:00Z'), 'Asia/Shanghai')).toEqual([utc('2026-12-16T01:00:00Z')]);
    expect(between(once, made, utc('2026-12-16T00:59:00Z'), 'Asia/Shanghai')).toEqual([]);
    expect(between({ kind: 'day', at: '9' }, made, utc('2026-12-20T00:00:00Z'))).toEqual([]);
  });

  it('the last time of a frequent one is looked for close by first: it is asked for at every beat', () => {
    const asked = vi.spyOn(Intl.DateTimeFormat.prototype, 'formatToParts');
    try {
      const now = utc('2026-12-19T03:00:00Z');
      expect(latest({ kind: 'hour', minute: 5 }, now, 'Asia/Shanghai')).toEqual(utc('2026-12-19T02:05:00Z'));
      expect(latest(rule('FREQ=HOURLY;INTERVAL=2;BYMINUTE=30'), now, 'Asia/Shanghai', utc('2025-01-01T00:10:00Z'))).toEqual(utc('2026-12-19T02:30:00Z'));
      // One that ended long ago is not looked for all over either.
      expect(latest(rule('FREQ=HOURLY;BYMINUTE=30;UNTIL=20250601T000000Z'), now, 'Asia/Shanghai', utc('2025-01-01T00:10:00Z'))).toEqual(utc('2025-05-31T23:30:00Z'));
      expect(asked.mock.calls.length).toBeLessThan(1000);
      // Rare ones are still found, however far back.
      expect(latest(rule('FREQ=MONTHLY;BYMONTHDAY=31;BYHOUR=8;BYMINUTE=0;INTERVAL=12'), now, 'Asia/Shanghai', utc('2025-01-01T00:10:00Z'))).toEqual(utc('2026-01-31T00:00:00Z'));
    } finally {
      asked.mockRestore();
    }
  });

  it('a time the clock skips is just after the change; one it shows twice, the first', () => {
    const at = (time: string, now: string, zone: string): Date | undefined => latest({ kind: 'day', at: time }, utc(now), zone);
    // New York, 2026-03-08: 01:59 is followed by 03:00. Berlin, 2026-10-25: 02:00 to 02:59 come twice.
    expect(at('02:30', '2026-03-08T12:00:00Z', 'America/New_York')).toEqual(utc('2026-03-08T07:30:00Z'));
    expect(at('02:30', '2026-10-25T12:00:00Z', 'Europe/Berlin')).toEqual(utc('2026-10-25T00:30:00Z'));
    // The same south of the equator, where a change comes at another end of the year: Sydney, 2026-10-04 and 2026-04-05.
    expect(at('02:30', '2026-10-04T12:00:00Z', 'Australia/Sydney')).toEqual(utc('2026-10-03T16:30:00Z'));
    expect(at('02:30', '2026-04-05T12:00:00Z', 'Australia/Sydney')).toEqual(utc('2026-04-04T15:30:00Z'));
    // Just before and just after them, as ever.
    expect(at('01:30', '2026-03-08T12:00:00Z', 'America/New_York')).toEqual(utc('2026-03-08T06:30:00Z'));
    expect(at('03:30', '2026-03-08T12:00:00Z', 'America/New_York')).toEqual(utc('2026-03-08T07:30:00Z'));
    expect(at('03:30', '2026-10-25T12:00:00Z', 'Europe/Berlin')).toEqual(utc('2026-10-25T02:30:00Z'));
  });

  it('the other kinds keep the zone too', () => {
    expect(latest({ kind: 'day', at: '09:00' }, utc('2026-12-17T01:00:00Z'), 'Asia/Tokyo')).toEqual(utc('2026-12-17T00:00:00Z'));
    expect(latest({ kind: 'once', at: '2026-12-17T09:00' }, utc('2026-12-17T01:00:00Z'), 'Asia/Tokyo')).toEqual(utc('2026-12-17T00:00:00Z'));
  });

  it('what cannot be used says why', () => {
    expect(badEvery(rule('FREQ=DAILY;BYHOUR=9'))).toMatch(/BYMINUTE/);
    expect(badEvery(rule('FREQ=WEEKLY;BYHOUR=9;BYMINUTE=0'))).toMatch(/BYDAY/);
    expect(badEvery(rule('FREQ=SECONDLY;BYMINUTE=0'))).toMatch(/FREQ/);
    expect(badEvery(rule('FREQ=DAILY;BYHOUR=9;BYMINUTE=0;BYSETPOS=1'))).toMatch(/BYSETPOS/);
    expect(badEvery(rule('FREQ=DAILY;BYHOUR=25;BYMINUTE=0'))).toMatch(/BYHOUR/);
    expect(badEvery(rule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0'))).toBeUndefined();
  });
});

describe('after the computer slept', () => {
  it('beats far apart mean it slept: schedules wait two minutes; beats on time do not', () => {
    expect(settleAfterSleep(undefined, 1_000_000, 30_000)).toBeUndefined();
    expect(settleAfterSleep(1_000_000, 1_030_000, 30_000)).toBeUndefined();
    expect(settleAfterSleep(1_000_000, 1_000_000 + 10 * 60_000, 30_000)).toBe(1_000_000 + 12 * 60_000);
  });
});

describe('due', () => {
  const schedule = (over: Partial<Schedule>): Schedule => ({ id: 's-1', project: '/p', task: 't', every: { kind: 'day', at: '09:00' }, budget: 1000, created: iso(local(15, 12)), ...over });
  it('due once it is later than when it last ran, or was made', () => {
    expect(due([schedule({})], local(16, 9, 0))).toHaveLength(1);
    expect(due([schedule({})], local(15, 13))).toHaveLength(0);
    expect(due([schedule({ last: iso(new Date(2026, 11, 16, 9, 0)) })], local(16, 18))).toHaveLength(0);
  });
  it('once, for the minute it was made in: due, not passed over', () => {
    const made = new Date(2026, 11, 17, 10, 0, 30);
    expect(due([schedule({ every: { kind: 'once', at: '2026-12-17T10:00' }, created: iso(made) })], new Date(2026, 11, 17, 10, 1))).toHaveLength(1);
    expect(due([schedule({ every: { kind: 'once', at: '2026-12-17T09:59' }, created: iso(made) })], new Date(2026, 11, 17, 10, 1))).toHaveLength(0);
  });
  it('missed many times while sccode was closed: due once, for the latest', () => {
    const found = due([schedule({ last: iso(new Date(2026, 11, 10, 9, 0)) })], local(17, 10));
    expect(found.map((entry) => entry.at)).toEqual([new Date(2026, 11, 17, 9, 0)]);
    expect(found[0]!.late).toBe(false);
  });
  it('the latest more than twelve hours ago: late, to be noted as missed rather than run', () => {
    const found = due([schedule({ last: iso(new Date(2026, 11, 10, 9, 0)) })], local(17, 21, 30));
    expect(found.map((entry) => [entry.at, entry.late])).toEqual([[new Date(2026, 11, 17, 9, 0), true]]);
  });
});

describe('paused, changed, and how late is too late', () => {
  const schedule = (over: Partial<Schedule>): Schedule => ({ id: 's-1', project: '/p', task: 't', every: { kind: 'day', at: '09:00' }, budget: 1000, created: iso(local(10, 12)), ...over });
  it('paused: never due; set going again, only from then on', () => {
    expect(due([schedule({ paused: iso(local(12, 12)) })], local(17, 9, 1))).toEqual([]);
    // Set going again at noon on the 17th: nine o'clock that day is passed over, the next day's is not.
    expect(due([schedule({ resumed: iso(local(17, 12)) })], local(17, 12, 30))).toEqual([]);
    expect(due([schedule({ resumed: iso(local(17, 12)) })], local(18, 9, 1))).toHaveLength(1);
  });
  it('its time changed: an earlier time of the same day is passed over, and a rule counts from then', () => {
    expect(due([schedule({ last: iso(new Date(2026, 11, 16, 18, 0)), changed: iso(local(17, 12)) })], local(17, 12, 30))).toEqual([]);
    const twice = schedule({ every: { kind: 'rule', rule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0;COUNT=2' }, timeZone: 'UTC', created: '2026-12-01T00:00:00.000Z', changed: '2026-12-17T00:00:00.000Z' });
    expect(startOf(twice)).toEqual(new Date('2026-12-17T00:00:00.000Z'));
    expect(due([twice], new Date('2026-12-18T09:01:00Z')).map((entry) => iso(entry.at))).toEqual(['2026-12-18T09:00:00.000Z']);
    expect(due([{ ...twice, last: '2026-12-18T09:00:00.000Z' }], new Date('2026-12-19T09:01:00Z'))).toEqual([]);
  });
  it('how many hours late a run is still made is the schedule\'s own; twelve without one', () => {
    const late = (over: Partial<Schedule>): boolean[] => due([schedule({ last: iso(new Date(2026, 11, 16, 9, 0)), ...over })], local(17, 12)).map((entry) => entry.late);
    expect(late({})).toEqual([false]);
    expect(late({ lateHours: 2 })).toEqual([true]);
    expect(late({ lateHours: 24 })).toEqual([false]);
  });
});

describe('its runs', () => {
  it('one line for each time it came due or was run by hand, the latest first; a line cut short is passed over', () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-schedules-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), '');
    expect(readRuns(home)).toEqual([]);
    noteRun(home, { schedule: 's-1', name: '夜间测试', due: '2026-12-16T01:00:00.000Z', at: '2026-12-16T01:00:20.000Z', session: 'a' });
    noteRun(home, { schedule: 's-1', due: '2026-12-17T01:00:00.000Z', at: '2026-12-18T03:00:00.000Z', why: 'sccode was not running then' });
    noteRun(home, { schedule: 's-2', at: '2026-12-18T04:00:00.000Z', session: 'b' });
    appendFileSync(join(home.root, 'schedule-runs.jsonl'), '{"schedule":"s-1","at":"2026');
    expect(readRuns(home).map((run) => run.session ?? run.why)).toEqual(['b', 'sccode was not running then', 'a']);
    noteRun(home, { schedule: 's-1', at: '2026-12-18T05:00:00.000Z', session: 'c' });
    expect(readRuns(home, { schedule: 's-1', limit: 2 }).map((run) => run.session ?? run.why)).toEqual(['c', 'sccode was not running then']);
  });

  it('how one came out, in a line of its own that whoever knows nothing of it passes over; the last one said holds', () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-schedules-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), '');
    noteRun(home, { schedule: 's-1', at: '2026-12-16T01:00:00.000Z', session: 'a' });
    noteRun(home, { schedule: 's-1', at: '2026-12-17T01:00:00.000Z', session: 'b' });
    noteRunEnds(home, [{ session: 'a', ended: '2026-12-16T01:04:00.000Z', state: 'failed', error: 'no network', ms: 240_000, tokens: 12 }]);
    noteRunEnds(home, [{ session: 'a', ended: '2026-12-16T01:09:00.000Z', state: 'done', ms: 500_000, tokens: 40, said: 'All 412 pass.' }]);
    noteRunEnds(home, []);
    expect(readRuns(home)).toEqual([
      { schedule: 's-1', at: '2026-12-17T01:00:00.000Z', session: 'b' },
      { schedule: 's-1', at: '2026-12-16T01:00:00.000Z', session: 'a', end: { session: 'a', ended: '2026-12-16T01:09:00.000Z', state: 'done', ms: 500_000, tokens: 40, said: 'All 412 pass.' } },
    ]);
    expect(lastRuns(home, ['s-1'])).toEqual([{ schedule: 's-1', at: '2026-12-17T01:00:00.000Z', session: 'b' }]);
    // A run is a line with a schedule: these have none.
    const lines = readFileSync(join(home.root, 'schedule-runs.jsonl'), 'utf8').trim().split('\n').map((line) => JSON.parse(line) as object);
    expect(lines.map((line) => 'schedule' in line)).toEqual([true, true, false, false]);
  });
});

describe('kept in the home', () => {
  it('changed: only what is given; its time changed says since when', () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-schedules-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), '');
    const daily = addSchedule(home, { project: '/p', task: 'check deps', every: { kind: 'day', at: '09:00' }, budget: 1000 }, local(15, 12));
    expect(changeSchedule(home, daily.id, { name: '依赖检查', budget: 2000 }, local(16, 12))).toEqual({ ...daily, name: '依赖检查', budget: 2000 });
    expect(changeSchedule(home, daily.id, { every: { kind: 'day', at: '08:00' }, name: null }, local(16, 13))).toEqual({ ...daily, budget: 2000, every: { kind: 'day', at: '08:00' }, changed: iso(local(16, 13)) });
    // The same time given again is no change of it.
    expect(changeSchedule(home, daily.id, { every: { kind: 'day', at: '08:00' } }, local(16, 14))?.changed).toBe(iso(local(16, 13)));
    expect(changeSchedule(home, daily.id, { paused: true }, local(16, 15))?.paused).toBe(iso(local(16, 15)));
    const on = changeSchedule(home, daily.id, { paused: false }, local(16, 16));
    expect(on).not.toHaveProperty('paused');
    expect(on?.resumed).toBe(iso(local(16, 16)));
    expect(changeSchedule(home, 'nope', { budget: 1 }, local(16, 12))).toBeUndefined();
    expect(readSchedules(home)).toEqual([on]);
  });

  it('added, marked as run, removed; a one-time schedule goes once it ran', () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-schedules-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), '');
    const daily = addSchedule(home, { project: '/p', task: 'check deps', every: { kind: 'day', at: '09:00' }, budget: 1000 }, local(15, 12));
    const once = addSchedule(home, { project: '/p', task: 'once', every: { kind: 'once', at: '2026-12-16T08:00' }, budget: 1000 }, local(15, 12));
    expect(readSchedules(home).map((entry) => entry.task)).toEqual(['check deps', 'once']);
    markRan(home, daily.id, new Date(2026, 11, 16, 9, 0));
    markRan(home, once.id, new Date(2026, 11, 16, 8, 0));
    expect(readSchedules(home)).toEqual([{ ...daily, last: iso(new Date(2026, 11, 16, 9, 0)) }]);
    expect(removeSchedule(home, daily.id)).toBe(true);
    expect(removeSchedule(home, 'nope')).toBe(false);
    expect(readSchedules(home)).toEqual([]);
  });

  it('what cannot be used says why', () => {
    expect(badEvery({ kind: 'hour', minute: 60 })).toBe('minute is 0 to 59');
    expect(badEvery({ kind: 'day', at: '25:00' })).toBe('at is a time of day, like 09:00');
    expect(badEvery({ kind: 'week', day: 0, at: '09:00' })).toBe('day is 1 (Monday) to 7 (Sunday)');
    expect(badEvery({ kind: 'once', at: 'tomorrow' })).toBe('at is a local date and time, like 2026-12-18T09:00');
    expect(badEvery({ kind: 'day', at: '9:30' })).toBeUndefined();
  });
});
