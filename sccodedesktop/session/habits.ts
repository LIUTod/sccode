/**
 * Habits: the same kind of task, asked for by the person
 * on three or more different days, at about the same time of day or on the same days of the week, in one project. Found
 * from the records by rule, no model: like first words (`overlap`, as the ruler compares corrections), and days that
 * come regularly enough that the next one can be told. What is found is offered, never set up.
 *
 * Only words that began a session count: they had to say the whole of it. A later turn leans on the conversation before
 * it, and could not be asked again by itself.
 */

import type { Every } from '@sccode/home/store';
import { shared, wordsIn } from '@sccode/ruler/memory';

import { wallOf, type Wall } from './clock.ts';

export interface Ask {
  readonly session: string;
  readonly turn: number;
  readonly at: string;
  readonly project: string;
  readonly words: string;
  readonly tokens: number;
}

export interface Habit {
  readonly project: string;
  /** The person's own words, the last time they asked. */
  readonly task: string;
  readonly every: Every;
  /** The asks it was found in, one a day, oldest first. */
  readonly seen: readonly Ask[];
}

/** Different days it takes. */
const DAYS = 3;
/** How far back is looked, in days. */
const BACK = 42;
/** Times of day within this many minutes of each other, all together, are about the same time. */
const NEAR = 90;
/** Of the days a schedule would have run, how many they asked on. */
const KEPT = 0.6;
/** Of the times they asked, how many fit the schedule. */
const MOSTLY = 0.75;
/** How much of what they said is compared: how a task begins says what it is. */
const FIRST = 40;
/** The least a task says, in characters of Chinese or words of others. */
const LEAST_CJK = 4;
const LEAST_WORDS = 3;
const MINUTES = 24 * 60;
const NAMES = ['', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];

const start = (words: string): string => words.replace(/\s+/g, ' ').trim().slice(0, FIRST);
/** How much of their words two tasks share when they are the same one, given another day. */
const ALIKE = 0.6;
/** Whether two tasks are the same kind, by what they begin with (`taskWords`). */
export const same = (a: ReadonlySet<string>, b: ReadonlySet<string>): boolean => shared(a, b) >= ALIKE;
/** Whether words say a task at all: 「继续」 asks for nothing by itself. */
export const saysSomething = (words: string): boolean => (words.match(/[㐀-鿿豈-﫿぀-ヿ가-힣]/g) ?? []).length >= LEAST_CJK || (words.match(/[A-Za-z0-9]+/g) ?? []).length >= LEAST_WORDS;
export const taskWords = (words: string): ReadonlySet<string> => wordsIn(start(words));
/** Whether two tasks are the same kind: what they begin with is mostly the same words. */
export const sameTask = (a: string, b: string): boolean => same(taskWords(a), taskWords(b));

interface Day {
  readonly ask: Ask;
  readonly wall: Wall;
  /** The words it begins with, taken once: every ask is compared with every other. */
  readonly words: ReadonlySet<string>;
}

/** The most days whose times of day all lie within `NEAR` minutes, the clock being round. */
function sameTime(days: readonly Day[]): Day[] {
  let best: Day[] = [];
  for (const from of days) {
    const near = days.filter((day) => (day.wall.minute - from.wall.minute + MINUTES) % MINUTES <= NEAR);
    if (near.length > best.length) best = near;
  }
  return best;
}

/** The middle of their times of day, to five minutes; counted from the earliest of a round clock. */
function middle(days: readonly Day[]): { hour: number; minute: number } {
  // The longest stretch of the day without one ends where their day begins.
  const minutes = days.map((day) => day.wall.minute).sort((a, b) => a - b);
  let first = 0;
  let gap = -1;
  minutes.forEach((minute, at) => {
    const before = at === 0 ? minute + MINUTES - minutes.at(-1)! : minute - minutes[at - 1]!;
    if (before > gap) {
      gap = before;
      first = minute;
    }
  });
  const from = minutes.map((minute) => (minute - first + MINUTES) % MINUTES).sort((a, b) => a - b);
  const mid = (Math.round((first + from[Math.floor(from.length / 2)]!) / 5) * 5) % MINUTES;
  return { hour: Math.floor(mid / 60), minute: mid % 60 };
}

const clock = ({ hour, minute }: { hour: number; minute: number }): string => `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;

/**
 * Of the days `fits` says between the first and the last of `days`, whether enough were kept, none of the days of the
 * week always passed over, and the last one lately.
 */
function kept(days: readonly Day[], today: number, fits: (weekday: number) => boolean): boolean {
  const numbers = new Set(days.map((day) => day.wall.number));
  const first = Math.min(...numbers);
  const last = Math.max(...numbers);
  const weekday = (number: number): number => ((((number + 3) % 7) + 7) % 7) + 1;
  const between = (from: number, to: number): number[] => Array.from({ length: Math.max(0, to - from + 1) }, (_, k) => from + k).filter((number) => fits(weekday(number)));
  const should = between(first, last);
  const asked = new Set([...numbers].map(weekday));
  const passedOver = should.some((number) => !asked.has(weekday(number)) && should.includes(number + 7));
  // Today is not over: a day still to come is not one they passed over.
  return !passedOver && numbers.size / should.length >= KEPT && between(last + 1, today - 1).length <= 1;
}

/** The schedule these days were kept by, and the days that kept it; undefined when they come at no time one could tell. */
function schedule(days: readonly Day[], today: number): { readonly every: Every; readonly days: readonly Day[] } | undefined {
  const near = sameTime(days);
  const weekdays = new Set(near.map((day) => day.wall.weekday));
  // Asked for at other times too: the time of day is not what it goes by.
  if (near.length >= DAYS && weekdays.size > 1 && near.length / days.length >= MOSTLY) {
    const working = [...weekdays].every((weekday) => weekday <= 5);
    if (kept(near, today, (weekday) => !working || weekday <= 5)) {
      const time = middle(near);
      return { every: working ? { kind: 'rule', rule: `FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=${String(time.hour)};BYMINUTE=${String(time.minute)}` } : { kind: 'day', at: clock(time) }, days: near };
    }
  }
  const regular = [1, 2, 3, 4, 5, 6, 7].filter((weekday) => {
    const its = days.filter((day) => day.wall.weekday === weekday);
    return its.length >= DAYS && kept(its, today, (one) => one === weekday);
  });
  const those = days.filter((day) => regular.includes(day.wall.weekday));
  // Asked for on other days too: the day of the week is not what it goes by. Several days of the week come out of any
  // busy month by themselves: those must be at about the same time as well.
  if (regular.length === 0 || those.length / days.length < MOSTLY) return undefined;
  if (regular.length > 1 && sameTime(those).length / those.length < MOSTLY) return undefined;
  const time = middle(those);
  return { every: regular.length === 1 ? { kind: 'week', day: regular[0]!, at: clock(time) } : { kind: 'rule', rule: `FREQ=WEEKLY;BYDAY=${regular.map((day) => NAMES[day]!).join(',')};BYHOUR=${String(time.hour)};BYMINUTE=${String(time.minute)}` }, days: those };
}

/** The habits in what the person asked for, up to `now`, the most kept first. */
export function habitsIn(asks: readonly Ask[], now: Date, zone: string): Habit[] {
  const today = wallOf(now, zone).number;
  const recent = asks
    .filter((ask) => saysSomething(ask.words))
    .map((ask): Day => ({ ask, wall: wallOf(ask.at, zone), words: wordsIn(start(ask.words)) }))
    .filter((day) => day.wall.number <= today && day.wall.number > today - BACK)
    .sort((a, b) => a.ask.at.localeCompare(b.ask.at));
  const found: (Habit & { readonly words: ReadonlySet<string> })[] = [];
  // From the latest ask back: each task by the words it was last asked in.
  for (const last of [...recent].reverse()) {
    if (found.some((habit) => habit.project === last.ask.project && same(habit.words, last.words))) continue;
    const days = new Map<number, Day>();
    for (const day of recent) if (day.ask.project === last.ask.project && !days.has(day.wall.number) && same(day.words, last.words)) days.set(day.wall.number, day);
    if (days.size < DAYS) continue;
    const kept = schedule([...days.values()], today);
    if (kept !== undefined) found.push({ project: last.ask.project, task: last.ask.words.trim(), every: kept.every, seen: kept.days.map((day) => day.ask), words: last.words });
  }
  return found.sort((a, b) => b.seen.length - a.seen.length).map(({ words: _words, ...habit }) => habit);
}
