/** The person's calendar and clock: which day a moment falls on where they are, the day of the week, the minute of the day. */

const formats = new Map<string, Intl.DateTimeFormat>();

export interface Wall {
  /** `2026-12-23` */
  readonly day: string;
  /** Whole days of the calendar, to count between. */
  readonly number: number;
  /** 1 is Monday, 7 is Sunday. */
  readonly weekday: number;
  /** Minutes since midnight. */
  readonly minute: number;
}

export function wallOf(at: Date | string, zone: string): Wall {
  let format = formats.get(zone);
  if (format === undefined) {
    format = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric' });
    formats.set(zone, format);
  }
  const parts = Object.fromEntries(format.formatToParts(typeof at === 'string' ? new Date(at) : at).map((part) => [part.type, Number(part.value)])) as Record<'year' | 'month' | 'day' | 'hour' | 'minute', number>;
  const date = Date.UTC(parts.year, parts.month - 1, parts.day);
  const number = Math.round(date / 86_400_000);
  return { day: new Date(date).toISOString().slice(0, 10), number, weekday: ((((number + 3) % 7) + 7) % 7) + 1, minute: parts.hour * 60 + parts.minute };
}

export const dayIn = (at: Date | string, zone: string): string => wallOf(at, zone).day;

/** The moment the day of `at` began there. */
export function dayStart(at: Date, zone: string): Date {
  const { day, minute } = wallOf(at, zone);
  let start = Math.floor(at.getTime() / 60_000) * 60_000 - minute * 60_000;
  // The clocks went forward or back since midnight: an hour (somewhere, half of one) beside it.
  while (dayIn(new Date(start), zone) !== day) start += 1_800_000;
  while (dayIn(new Date(start - 1), zone) === day) start -= 1_800_000;
  return new Date(start);
}
