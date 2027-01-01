/**
 * Work that runs on a schedule: in a project, a task, how often, and a
 * purse for each run. The person's local time. Kept in the home, where no hand writes: schedules are set through the
 * library with the person's yes, or by the person.
 *
 * If sccode was not running when one was due, it runs once at the next start: the latest occurrence missed, never a
 * pile of them.
 */

import { randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { TurnLeft, TurnReason } from '../format/facts.ts';
import type { Home } from './home.ts';
import { readJson } from './json.ts';
import { renameOver } from './over.ts';

export type Every =
  | { readonly kind: 'hour'; readonly minute: number }
  | { readonly kind: 'day'; readonly at: string }
  /** `day`: 1 is Monday, 7 is Sunday. */
  | { readonly kind: 'week'; readonly day: number; readonly at: string }
  /** Once, at a local date and time: `2026-12-18T09:00`. */
  | { readonly kind: 'once'; readonly at: string }
  /** A calendar rule, a small part of RFC 5545: `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0`. */
  | { readonly kind: 'rule'; readonly rule: string };

export interface Schedule {
  readonly id: string;
  readonly project: string;
  readonly task: string;
  /** What it is called, by whoever set it up or as the person renamed it; without one, a face shows the task's first sentence. */
  readonly name?: string;
  readonly every: Every;
  /** Tokens each run may spend. */
  readonly budget: number;
  readonly created: string;
  /** The time zone its clock is read in (IANA), the person's when it was set; without one, this computer's. */
  readonly timeZone?: string;
  /** When it last ran (the occurrence it ran for). */
  readonly last?: string;
  /** The last occurrence it could not run for, and why (its project gone, say); cleared when it next runs. */
  readonly missed?: { readonly at: string; readonly why: string };
  /** Set aside by the person since then: not run until they set it going again. */
  readonly paused?: string;
  /** Set going again then: times before it are passed over, not made up for. */
  readonly resumed?: string;
  /** Its time was last changed then: the new one counts from it. */
  readonly changed?: string;
  /** How many hours late a run is still made; twelve without it (`LATE_MS`). */
  readonly lateHours?: number;
  /** Its runs only read; without it they work in the project, as every unwatched session does. */
  readonly mode?: 'read-only';
}

/** One time a schedule came due, or was run by hand (`schedule-runs.jsonl`): the session it ran in, or why it did not. */
export interface ScheduleRun {
  readonly schedule: string;
  /** What the schedule was called then: it may be gone since. */
  readonly name?: string;
  /** The time it was due for; none when it was run by hand. */
  readonly due?: string;
  readonly at: string;
  readonly session?: string;
  readonly why?: string;
  /** How it came out, once it has ended: in a line of its own there. */
  readonly end?: RunEnd;
}

/**
 * How a run came out, written when it ended, so that nobody reads its session again to know. A line without a schedule:
 * whoever reads the list and knows nothing of these passes it over. A run that goes on after all has a later one.
 */
export interface RunEnd {
  readonly session: string;
  readonly ended: string;
  readonly state: TurnReason;
  /** Done, and its last answer was no end: what it left undone. */
  readonly left?: TurnLeft;
  readonly error?: string;
  /** How long its own work took, and the tokens it spent. */
  readonly ms: number;
  readonly tokens: number;
  /** What needed a yes and was refused, no one being there. */
  readonly refused?: number;
  /** The day's limit for all schedules ended it, not its own budget. */
  readonly capped?: true;
  /** The last the agent said in it, as one plain line. */
  readonly said?: string;
}

export const DEFAULT_RUN_BUDGET = 200_000;

const clock = (at: string): { hours: number; minutes: number } | undefined => {
  const match = /^(\d{1,2}):(\d{2})$/.exec(at);
  if (match === null) return undefined;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours < 24 && minutes < 60 ? { hours, minutes } : undefined;
};

/** This computer's time zone. */
export const localZone = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** A day on a wall calendar, and a moment on its clock. */
interface Wall {
  readonly y: number;
  /** 1 to 12. */
  readonly m: number;
  readonly d: number;
  readonly h: number;
  readonly mi: number;
}

const walls = new Map<string, Intl.DateTimeFormat>();
/** The wall clock in `zone` at an instant. */
function wallAt(at: number, zone: string): Wall {
  let format = walls.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    walls.set(zone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(new Date(at)).map((part) => [part.type, part.value]));
  return { y: Number(parts['year']), m: Number(parts['month']), d: Number(parts['day']), h: Number(parts['hour']), mi: Number(parts['minute']) };
}

/** The instant a wall-clock time in `zone` falls on: when the clock goes back, the first; when it skips the time, just after. */
function instantOf(wall: Wall, zone: string): number {
  const target = Date.UTC(wall.y, wall.m - 1, wall.d, wall.h, wall.mi);
  const offset = (at: number): number => {
    const seen = wallAt(at, zone);
    return Date.UTC(seen.y, seen.m - 1, seen.d, seen.h, seen.mi) - Math.floor(at / 60_000) * 60_000;
  };
  // What the clock was off by a day before and a day after: a change between them makes two instants, or none, of the time.
  const [before, after] = [offset(target - 86_400_000), offset(target + 86_400_000)];
  const first = target - before;
  if (before === after || offset(first) === before) return first;
  const second = target - after;
  return offset(second) === after ? second : first;
}

/** Days are counted as whole days of the calendar (`Date.UTC` of the day), whatever the zone. */
const dayNumber = (y: number, m: number, d: number): number => Math.round(Date.UTC(y, m - 1, d) / 86_400_000);
/** 1 is Monday, 7 is Sunday. */
const weekday = (day: number): number => ((((day + 3) % 7) + 7) % 7) + 1;
const fromDay = (day: number): { y: number; m: number; d: number } => {
  const date = new Date(day * 86_400_000);
  return { y: date.getUTCFullYear(), m: date.getUTCMonth() + 1, d: date.getUTCDate() };
};

const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const FREQS = ['HOURLY', 'DAILY', 'WEEKLY', 'MONTHLY'] as const;

interface Rule {
  readonly freq: (typeof FREQS)[number];
  readonly interval: number;
  readonly byDay?: readonly number[];
  readonly byMonthDay?: readonly number[];
  readonly byHour?: readonly number[];
  readonly byMinute: readonly number[];
  readonly count?: number;
  /** A moment (ms), or a wall time to be read in the schedule's zone. */
  readonly until?: number | Wall;
}

/** A calendar rule read, or why it cannot be used. */
function parseRule(text: string): Rule | string {
  const fields = new Map<string, string>();
  for (const piece of text.trim().replace(/^RRULE:/i, '').split(';')) {
    if (piece === '') continue;
    const [name, value] = piece.split('=');
    if (name === undefined || value === undefined || value === '') return `"${piece}" is not NAME=VALUE`;
    fields.set(name.toUpperCase(), value.toUpperCase());
  }
  const known = ['FREQ', 'INTERVAL', 'BYDAY', 'BYMONTHDAY', 'BYHOUR', 'BYMINUTE', 'COUNT', 'UNTIL'];
  const other = [...fields.keys()].find((name) => !known.includes(name));
  if (other !== undefined) return `${other} is not understood here; FREQ, INTERVAL, BYDAY, BYMONTHDAY, BYHOUR, BYMINUTE, COUNT and UNTIL are`;
  const freq = fields.get('FREQ') as Rule['freq'] | undefined;
  if (freq === undefined || !FREQS.includes(freq)) return 'FREQ is HOURLY, DAILY, WEEKLY or MONTHLY';
  const numbers = (name: string, low: number, high: number): number[] | string | undefined => {
    const value = fields.get(name);
    if (value === undefined) return undefined;
    const list = value.split(',').map(Number);
    return list.every((one) => Number.isInteger(one) && one >= low && one <= high) ? list : `${name} is a list of ${String(low)} to ${String(high)}`;
  };
  const interval = fields.has('INTERVAL') ? Number(fields.get('INTERVAL')) : 1;
  if (!Number.isInteger(interval) || interval < 1) return 'INTERVAL is a whole number from 1';
  const byMinute = numbers('BYMINUTE', 0, 59);
  if (byMinute === undefined) return 'say the minute: BYMINUTE';
  if (typeof byMinute === 'string') return byMinute;
  const byHour = numbers('BYHOUR', 0, 23);
  if (typeof byHour === 'string') return byHour;
  if (byHour === undefined && freq !== 'HOURLY') return 'say the hour: BYHOUR';
  const byMonthDay = numbers('BYMONTHDAY', 1, 31);
  if (typeof byMonthDay === 'string') return byMonthDay;
  let byDay: number[] | undefined;
  if (fields.has('BYDAY')) {
    byDay = fields.get('BYDAY')!.split(',').map((day) => DAYS.indexOf(day) + 1);
    if (byDay.includes(0)) return 'BYDAY is a list of MO, TU, WE, TH, FR, SA, SU';
  }
  if (freq === 'WEEKLY' && byDay === undefined) return 'say the days of the week: BYDAY';
  if (freq === 'MONTHLY' && byMonthDay === undefined) return 'say the days of the month: BYMONTHDAY';
  let count: number | undefined;
  if (fields.has('COUNT')) {
    count = Number(fields.get('COUNT'));
    if (!Number.isInteger(count) || count < 1) return 'COUNT is a whole number from 1';
  }
  let until: Rule['until'];
  if (fields.has('UNTIL')) {
    const match = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})(Z)?)?$/.exec(fields.get('UNTIL')!);
    if (match === null) return 'UNTIL is a date like 20261231 or 20261231T235959Z';
    const [, y, m, d, h = '23', mi = '59', , z] = match;
    until = z === 'Z' ? Date.UTC(Number(y), Number(m) - 1, Number(d), Number(h), Number(mi), 59) : { y: Number(y), m: Number(m), d: Number(d), h: Number(h), mi: Number(mi) };
  }
  return { freq, interval, ...(byDay === undefined ? {} : { byDay }), ...(byMonthDay === undefined ? {} : { byMonthDay }), ...(byHour === undefined ? {} : { byHour }), byMinute, ...(count === undefined ? {} : { count }), ...(until === undefined ? {} : { until }) };
}

/** The kinds other than a rule, as one: what each says, in the same terms. */
function asRule(every: Exclude<Every, { kind: 'rule' | 'once' }>): Rule {
  switch (every.kind) {
    case 'hour':
      return { freq: 'HOURLY', interval: 1, byMinute: [every.minute] };
    case 'day': {
      const time = clock(every.at)!;
      return { freq: 'DAILY', interval: 1, byHour: [time.hours], byMinute: [time.minutes] };
    }
    case 'week': {
      const time = clock(every.at)!;
      return { freq: 'WEEKLY', interval: 1, byDay: [every.day], byHour: [time.hours], byMinute: [time.minutes] };
    }
  }
}

/** The last moment a rule may be due; none of its own is no end. */
const untilOf = (rule: Rule, zone: string): number => (rule.until === undefined ? Infinity : typeof rule.until === 'number' ? rule.until : instantOf(rule.until, zone));

/** How far a rule is followed, in days: far enough for every two-yearly rule, and no further. */
const HORIZON_DAYS = 800;

/**
 * The occurrences of a rule in `zone`, from `start` on, in order, until `stop` says enough (it is told each one and
 * returns true to stop). Days whose number of the rule's period is off the interval are passed over.
 */
function follow(rule: Rule, zone: string, start: number, from: number, to: number, stop: (at: number) => boolean): void {
  const first = wallAt(start, zone);
  const startDay = dayNumber(first.y, first.m, first.d);
  const startWeek = Math.floor((startDay - (weekday(startDay) - 1)) / 7);
  const until = untilOf(rule, zone);
  const lastDay = Math.min(dayNumber(wallAt(to, zone).y, wallAt(to, zone).m, wallAt(to, zone).d) + 1, startDay + 36_600);
  // With a count, every occurrence from the start counts; without one, only those near `from` matter.
  const fromWall = wallAt(from, zone);
  let day = rule.count === undefined ? Math.max(startDay, dayNumber(fromWall.y, fromWall.m, fromWall.d) - 1) : startDay;
  let seen = 0;
  for (; day <= lastDay; day += 1) {
    const { y, m, d } = fromDay(day);
    if (rule.freq === 'DAILY' && (day - startDay) % rule.interval !== 0) continue;
    if (rule.freq === 'WEEKLY' && (Math.floor((day - (weekday(day) - 1)) / 7) - startWeek) % rule.interval !== 0) continue;
    if (rule.freq === 'MONTHLY' && ((y - first.y) * 12 + (m - first.m)) % rule.interval !== 0) continue;
    if (rule.byDay !== undefined && !rule.byDay.includes(weekday(day))) continue;
    if (rule.byMonthDay !== undefined && !rule.byMonthDay.includes(d)) continue;
    const hours = rule.byHour ?? Array.from({ length: 24 }, (_, hour) => hour);
    // Where the clocks go forward, the hour that is left out falls on the one after it: a moment comes once, and counts once.
    const had = new Set<number>();
    for (const h of [...hours].sort((a, b) => a - b)) {
      for (const mi of [...rule.byMinute].sort((a, b) => a - b)) {
        const at = instantOf({ y, m, d, h, mi }, zone);
        if (at < start || had.has(at)) continue;
        had.add(at);
        if (rule.freq === 'HOURLY' && Math.floor((at - Math.floor(start / 3_600_000) * 3_600_000) / 3_600_000) % rule.interval !== 0) continue;
        if (at > until) return;
        seen += 1;
        if (rule.count !== undefined && seen > rule.count) return;
        if (stop(at)) return;
      }
    }
  }
}

/** Why `every` cannot be used, or undefined when it can. */
export function badEvery(every: Every): string | undefined {
  switch (every.kind) {
    case 'hour':
      return Number.isInteger(every.minute) && every.minute >= 0 && every.minute < 60 ? undefined : 'minute is 0 to 59';
    case 'day':
      return clock(every.at) === undefined ? 'at is a time of day, like 09:00' : undefined;
    case 'week':
      return !Number.isInteger(every.day) || every.day < 1 || every.day > 7 ? 'day is 1 (Monday) to 7 (Sunday)' : clock(every.at) === undefined ? 'at is a time of day, like 09:00' : undefined;
    case 'once':
      return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(every.at) && !Number.isNaN(new Date(every.at).getTime()) ? undefined : 'at is a local date and time, like 2026-12-18T09:00';
    case 'rule': {
      if (typeof every.rule !== 'string') return 'rule is a calendar rule, like FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0';
      const rule = parseRule(every.rule);
      return typeof rule === 'string' ? rule : undefined;
    }
    default:
      return 'every is hour, day, week, once or rule';
  }
}

/** The rule an `every` follows, or undefined for once (and for one that cannot be used). */
function ruleOf(every: Every): Rule | undefined {
  if (badEvery(every) !== undefined || every.kind === 'once') return undefined;
  if (every.kind === 'rule') {
    const rule = parseRule(every.rule);
    return typeof rule === 'string' ? undefined : rule;
  }
  return asRule(every);
}

/** When a one-time schedule is, in `zone`. */
const onceAt = (at: string, zone: string): number => {
  const [date, time] = at.split('T') as [string, string];
  const [y, m, d] = date.split('-').map(Number) as [number, number, number];
  const [h, mi] = time.split(':').map(Number) as [number, number];
  return instantOf({ y, m, d, h, mi }, zone);
};

/**
 * The latest time it was due at or before `now`, on the clock of `zone` (this computer's by default), not before
 * `start` (when it was made); undefined when it never was. A schedule written by hand may hold a time that is none:
 * it is never due, and the others still run.
 */
export function latest(every: Every, now: Date, zone: string = localZone(), start: Date = new Date(0)): Date | undefined {
  if (every.kind === 'once') {
    if (badEvery(every) !== undefined) return undefined;
    const at = onceAt(every.at, zone);
    return at <= now.getTime() ? new Date(at) : undefined;
  }
  const rule = ruleOf(every);
  if (rule === undefined) return undefined;
  let found: number | undefined;
  // Rules without a start (old callers) count from just before the window looked at.
  const from = start.getTime() === 0 ? now.getTime() - HORIZON_DAYS * 86_400_000 : start.getTime();
  const counted = rule.freq === 'HOURLY' && start.getTime() === 0 ? Math.floor(from / 3_600_000) * 3_600_000 : from;
  // Asked at every beat of the service: the last days first, and all of it only for one that is rarely due.
  const end = Math.min(now.getTime(), untilOf(rule, zone));
  for (const days of [2, 40, HORIZON_DAYS]) {
    follow(rule, zone, counted, end - days * 86_400_000, now.getTime(), (at) => {
      if (at > now.getTime()) return true;
      found = at;
      return false;
    });
    if (found !== undefined) return new Date(found);
  }
  return undefined;
}

/** The first time it is due after `after`; undefined when it never is again (once, or a rule run out). */
export function next(every: Every, after: Date, zone: string = localZone(), start: Date = new Date(0)): Date | undefined {
  if (every.kind === 'once') {
    if (badEvery(every) !== undefined) return undefined;
    const at = onceAt(every.at, zone);
    return at > after.getTime() ? new Date(at) : undefined;
  }
  const rule = ruleOf(every);
  if (rule === undefined) return undefined;
  let found: number | undefined;
  const from = start.getTime() === 0 ? after.getTime() - 86_400_000 : start.getTime();
  follow(rule, zone, from, after.getTime(), after.getTime() + HORIZON_DAYS * 86_400_000, (at) => {
    if (at <= after.getTime()) return false;
    found = at;
    return true;
  });
  return found === undefined ? undefined : new Date(found);
}

/** Every time it is due after `after`, up to and with `until`, in order. */
export function between(every: Every, after: Date, until: Date, zone: string = localZone(), start: Date = new Date(0)): Date[] {
  const rule = ruleOf(every);
  if (rule === undefined) return [next(every, after, zone)].filter((at) => at !== undefined && at <= until) as Date[];
  const times: Date[] = [];
  const from = start.getTime() === 0 ? after.getTime() - 86_400_000 : start.getTime();
  follow(rule, zone, from, after.getTime(), until.getTime(), (at) => {
    if (at > until.getTime()) return true;
    if (at > after.getTime()) times.push(new Date(at));
    return false;
  });
  return times;
}

/** The moment its times count from: when they were last changed, or when it was made. */
export const startOf = (schedule: Schedule): Date => new Date(schedule.changed ?? schedule.created);

/** How long after it was due a run is still made: older, it is noted as missed instead. A schedule may have its own. */
export const LATE_MS = 12 * 3600 * 1000;

/**
 * The schedules due now, each with the occurrence it is due for (later than when it last ran, or was made) and
 * whether that was too long ago to run now (`late`: more than twelve hours, or than it says itself). One set aside is
 * never due; set going again, or its time changed, only what comes after that is. `resumed`: when all of them, paused at
 * once, went on.
 */
export function due(schedules: readonly Schedule[], now: Date, zone: string = localZone(), resumed: string = ''): { readonly schedule: Schedule; readonly at: Date; readonly late: boolean }[] {
  const found: { schedule: Schedule; at: Date; late: boolean }[] = [];
  for (const schedule of schedules) {
    if (schedule.paused !== undefined) continue;
    const made = startOf(schedule);
    const at = latest(schedule.every, now, schedule.timeZone ?? zone, schedule.every.kind === 'rule' ? made : new Date(0));
    if (at === undefined) continue;
    const since = new Date([schedule.last ?? schedule.created, schedule.resumed ?? '', schedule.changed ?? '', resumed].sort().at(-1)!);
    // Once, for the minute it was made in ("at 10:00", made at 10:00:30): due, not already passed over.
    const minute = new Date(made);
    minute.setSeconds(0, 0);
    const fresh = schedule.every.kind === 'once' && schedule.last === undefined && schedule.resumed === undefined ? at >= minute : at > since;
    if (fresh) found.push({ schedule, at, late: now.getTime() - at.getTime() > (schedule.lateHours === undefined ? LATE_MS : schedule.lateHours * 3_600_000) });
  }
  return found;
}

/**
 * After the computer slept, the time schedules wait until: two minutes on, for the network and the rest to come back.
 * Beats come every `every` ms while it is awake; ones far apart mean it slept. Undefined when they came on time.
 */
export function settleAfterSleep(lastBeat: number | undefined, now: number, every: number): number | undefined {
  if (lastBeat === undefined) return undefined;
  return now - lastBeat > Math.max(3 * every, 90_000) ? now + 120_000 : undefined;
}

const file = (home: Home): string => join(home.root, 'schedules.json');

export function readSchedules(home: Home): Schedule[] {
  return existsSync(file(home)) ? (readJson(file(home)) as Schedule[]) : [];
}

function writeSchedules(home: Home, schedules: readonly Schedule[]): void {
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify(schedules, null, 2)}\n`, { flush: true });
  renameOver(partial, file(home));
}

export function addSchedule(home: Home, entry: Omit<Schedule, 'id' | 'created' | 'last'>, now: Date): Schedule {
  const schedule: Schedule = { id: `s-${randomBytes(3).toString('hex')}`, created: now.toISOString(), ...entry };
  writeSchedules(home, [...readSchedules(home), schedule]);
  return schedule;
}

/** What the person may change of a schedule: null takes a field away; `paused` sets it aside or going again. */
export interface ScheduleChange {
  readonly name?: string | null;
  readonly project?: string;
  readonly task?: string;
  readonly every?: Every;
  readonly timeZone?: string;
  readonly budget?: number;
  readonly lateHours?: number | null;
  readonly mode?: 'read-only' | null;
  readonly paused?: boolean;
}

/** Changes one; gives it as it is now, or undefined when there is none. */
export function changeSchedule(home: Home, id: string, change: ScheduleChange, now: Date): Schedule | undefined {
  const all = readSchedules(home);
  const had = all.find((one) => one.id === id);
  if (had === undefined) return undefined;
  const { paused, ...rest } = change;
  const given = Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined));
  const moved = (change.every !== undefined && JSON.stringify(change.every) !== JSON.stringify(had.every)) || (change.timeZone !== undefined && change.timeZone !== had.timeZone);
  const next = {
    ...had,
    ...given,
    ...(moved ? { changed: now.toISOString() } : {}),
    ...(paused === true ? { paused: had.paused ?? now.toISOString() } : paused === false && had.paused !== undefined ? { paused: null, resumed: now.toISOString() } : {}),
  };
  const schedule = Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null)) as unknown as Schedule;
  writeSchedules(home, all.map((one) => (one.id === id ? schedule : one)));
  return schedule;
}

const runsFile = (home: Home): string => join(home.root, 'schedule-runs.jsonl');

function addLines(home: Home, lines: readonly object[]): void {
  const path = runsFile(home);
  // A last line cut short by a power loss is ended first, so it does not swallow this one.
  const before = existsSync(path) ? readFileSync(path, 'utf8') : '';
  appendFileSync(path, `${before === '' || before.endsWith('\n') ? '' : '\n'}${lines.map((line) => `${JSON.stringify(line)}\n`).join('')}`);
}
/** Notes a run, or a time it was not made, at the end of the list. */
export const noteRun = (home: Home, run: ScheduleRun): void => addLines(home, [run]);
/** Notes how runs came out. */
export function noteRunEnds(home: Home, ends: readonly RunEnd[]): void {
  if (ends.length > 0) addLines(home, ends);
}

/** What is written of the runs, the latest first, each with how it came out; a line that cannot be read is passed over. */
function* runsBack(home: Home): Generator<ScheduleRun> {
  const path = runsFile(home);
  if (!existsSync(path)) return;
  /** By session: the last one said, which stands after its run in the list. */
  const ends = new Map<string, RunEnd>();
  for (const line of readFileSync(path, 'utf8').split('\n').reverse()) {
    try {
      const its = JSON.parse(line) as Partial<ScheduleRun & RunEnd> | null;
      if (typeof its?.schedule === 'string' && typeof its.at === 'string') {
        const end = its.session === undefined ? undefined : ends.get(its.session);
        yield { ...its, ...(end === undefined ? {} : { end }) } as ScheduleRun;
      } else if (typeof its?.session === 'string' && typeof its.ended === 'string' && !ends.has(its.session)) ends.set(its.session, its as RunEnd);
    } catch {
      continue;
    }
  }
}

/** The runs so far, the latest first: of one schedule, or of all; of the times since a moment. */
export function readRuns(home: Home, which: { readonly schedule?: string; readonly since?: string; readonly limit?: number } = {}): ScheduleRun[] {
  const runs: ScheduleRun[] = [];
  for (const run of runsBack(home)) {
    if (runs.length === (which.limit ?? Infinity)) break;
    if ((which.schedule === undefined || run.schedule === which.schedule) && (which.since === undefined || run.at >= which.since)) runs.push(run);
  }
  return runs;
}

/** The last run of each of these schedules, the latest first; none of one that has not run yet. `made`: times it was not run passed over. */
export function lastRuns(home: Home, schedules: readonly string[], made = false): ScheduleRun[] {
  const wanted = new Set(schedules);
  const runs: ScheduleRun[] = [];
  for (const run of runsBack(home)) {
    if (wanted.size === 0) break;
    if ((!made || run.session !== undefined) && wanted.delete(run.schedule)) runs.push(run);
  }
  return runs;
}

export function removeSchedule(home: Home, id: string): boolean {
  const before = readSchedules(home);
  const after = before.filter((schedule) => schedule.id !== id);
  if (after.length === before.length) return false;
  writeSchedules(home, after);
  return true;
}

/** Notes that a schedule ran for occurrence `at`; a one-time schedule is done and goes. */
export function markRan(home: Home, id: string, at: Date): void {
  writeSchedules(
    home,
    readSchedules(home).flatMap((schedule) => {
      if (schedule.id !== id) return [schedule];
      // Once, or a rule run out (its count, its end): done, and goes.
      if (schedule.every.kind === 'once') return [];
      if (schedule.every.kind === 'rule' && next(schedule.every, at, schedule.timeZone ?? localZone(), startOf(schedule)) === undefined) return [];
      const { missed: _missed, ...rest } = schedule;
      return [{ ...rest, last: at.toISOString() }];
    }),
  );
}

/** Notes that a schedule could not run for occurrence `at`, and why: kept (a one-time one too), not due again for it. */
export function markMissed(home: Home, id: string, at: Date, why: string): void {
  writeSchedules(
    home,
    readSchedules(home).map((schedule) => (schedule.id !== id ? schedule : { ...schedule, last: at.toISOString(), missed: { at: at.toISOString(), why } })),
  );
}
