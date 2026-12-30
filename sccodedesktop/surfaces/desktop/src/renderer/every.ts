/**
 * When a scheduled task runs (`home/store/schedules.ts`, `Every`): said in the window's words, and as the choices of
 * the form that writes it. The plain choices cover what is common; the calendar rule says the rest,
 * and is read back in words where the words are certain, else shown as it is written.
 */

import type { ScheduleView } from '@sccode/session/protocol';

import { phrase, t } from './i18n.ts';

export type Every = ScheduleView['every'];

const two = (n: number): string => String(n).padStart(2, '0');
/** Monday first, as the schedules count them (1 to 7). */
export const WEEK = [phrase('周一'), phrase('周二'), phrase('周三'), phrase('周四'), phrase('周五'), phrase('周六'), phrase('周日')];
const DAYS = ['MO', 'TU', 'WE', 'TH', 'FR', 'SA', 'SU'];
const WORKDAYS = 'MO,TU,WE,TH,FR';

/** A time of day as a person types it, as `09:30`; undefined when it is none. */
export function timeOf(typed: string): string | undefined {
  const found = /^(\d{1,2})(?:[:\uff1a](\d{2}))?$/.exec(typed.trim()) ?? /^(\d{2})(\d{2})$/.exec(typed.trim());
  if (found === null) return undefined;
  const hours = Number(found[1]);
  const minutes = Number(found[2] ?? 0);
  return hours < 24 && minutes < 60 ? `${two(hours)}:${two(minutes)}` : undefined;
}

const fieldsOf = (rule: string): Map<string, string> => new Map(rule.trim().replace(/^RRULE:/i, '').toUpperCase().split(';').flatMap((piece) => (piece.includes('=') ? [piece.split('=', 2) as [string, string]] : [])));

function ruleWords(rule: string): string | undefined {
  const fields = fieldsOf(rule);
  const list = (name: string): string[] => fields.get(name)?.split(',') ?? [];
  const freq = fields.get('FREQ');
  const every = Number(fields.get('INTERVAL') ?? 1);
  const minutes = list('BYMINUTE');
  const hours = list('BYHOUR');
  const days = list('BYDAY').map((day) => DAYS.indexOf(day));
  const dates = list('BYMONTHDAY');
  if (minutes.length !== 1 || days.includes(-1)) return undefined;
  const times = hours.map((hour) => `${two(Number(hour))}:${two(Number(minutes[0]))}`).join(t('、'));
  let words: string;
  if (freq === 'HOURLY' && hours.length === 0 && days.length === 0 && dates.length === 0) words = every === 1 ? hourWords(Number(minutes[0])) : Number(minutes[0]) === 0 ? t('每 {n} 小时整点', { n: every }) : t('每 {n} 小时，第 {minute} 分', { n: every, minute: Number(minutes[0]) });
  else if (hours.length === 0) return undefined;
  else if (freq === 'DAILY' && days.length === 0 && dates.length === 0) words = every === 1 ? t('每天 {time}', { time: times }) : t('每 {n} 天 {time}', { n: every, time: times });
  else if (freq === 'WEEKLY' && dates.length === 0) {
    const names = days.map((day) => t(WEEK[day]!)).join(t('、'));
    words = every > 1 ? t('每 {n} 周的{days} {time}', { n: every, days: names, time: times }) : fields.get('BYDAY') === WORKDAYS ? t('工作日 {time}', { time: times }) : t('每{day} {time}', { day: names, time: times });
  } else if (freq === 'MONTHLY' && days.length === 0 && dates.length > 0) words = every === 1 ? t('每月 {days} 日 {time}', { days: dates.join(t('、')), time: times }) : t('每 {n} 个月的 {days} 日 {time}', { n: every, days: dates.join(t('、')), time: times });
  else return undefined;
  if (fields.has('COUNT')) words = t('{when}，共 {n} 次', { when: words, n: fields.get('COUNT')! });
  const until = /^(\d{4})(\d{2})(\d{2})/.exec(fields.get('UNTIL') ?? '');
  if (until !== null) words = t('{when}，至 {date}', { when: words, date: `${until[1]!}-${until[2]!}-${until[3]!}` });
  return words;
}

const hourWords = (minute: number): string => (minute === 0 ? t('每小时整点') : t('每小时第 {minute} 分', { minute }));

/** `每天 03:00`, `工作日 09:00`, `每 2 小时，第 30 分`. */
export function everyWords(every: Every): string {
  switch (every.kind) {
    case 'hour':
      return hourWords(every.minute);
    case 'day':
      return t('每天 {time}', { time: timeOf(every.at) ?? every.at });
    case 'week':
      return t('每{day} {time}', { day: t(WEEK[every.day - 1] ?? ''), time: timeOf(every.at) ?? every.at });
    case 'once':
      return t('仅一次，{when}', { when: every.at.replace('T', ' ') });
    case 'rule':
      return ruleWords(every.rule) ?? every.rule;
  }
}

const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
/** When, read from the session's own sentence (`session/schedule.ts`, `describeEvery`); undefined when it reads otherwise. */
export function everyIn(said: string): Every | undefined {
  const { minute, day, at, once, rule } = /^(?:every hour at :(?<minute>\d\d)|every (?<day>\w+) at (?<at>\S+)|once, at (?<once>\S+ \S+)|by the rule (?<rule>[^\n]+))$/.exec(said)?.groups ?? {};
  if (minute !== undefined) return { kind: 'hour', minute: Number(minute) };
  if (once !== undefined) return { kind: 'once', at: once.replace(' ', 'T') };
  if (rule !== undefined) return { kind: 'rule', rule };
  if (day === undefined || at === undefined) return undefined;
  const its = NAMES.indexOf(day) + 1;
  return day === 'day' ? { kind: 'day', at } : its === 0 ? undefined : { kind: 'week', day: its, at };
}

/** The choices of the form; every one keeps its value while another is in use, so changing back loses nothing. */
export interface EveryForm {
  readonly kind: 'hours' | 'day' | 'workdays' | 'week' | 'once' | 'rule';
  /** Every how many hours, and at which minute. */
  readonly hours: number;
  readonly minute: number;
  /** As typed. */
  readonly time: string;
  /** Days of the week, 1 is Monday. */
  readonly days: readonly number[];
  /** `2026-12-28` */
  readonly date: string;
  readonly rule: string;
}

const at = (time: string): string => `BYHOUR=${String(Number(time.slice(0, 2)))};BYMINUTE=${String(Number(time.slice(3)))}`;
const weekly = (days: string, time: string): string => `FREQ=WEEKLY;BYDAY=${days};${at(time)}`;

/** The same as a calendar rule, to go on writing from; a single date has none. */
export function ruleFor(every: Every): string {
  switch (every.kind) {
    case 'hour':
      return `FREQ=HOURLY;BYMINUTE=${String(every.minute)}`;
    case 'day':
      return `FREQ=DAILY;${at(every.at)}`;
    case 'week':
      return weekly(DAYS[every.day - 1]!, every.at);
    case 'once':
      return '';
    case 'rule':
      return every.rule;
  }
}

/** Further apart than this it is written as a rule. */
const MOST_HOURS = 24;
/** What the form says; undefined while something in it is not a time or a date. */
export function everyOf(form: EveryForm): Every | undefined {
  const time = timeOf(form.time);
  switch (form.kind) {
    case 'hours':
      if (!Number.isInteger(form.hours) || form.hours < 1 || form.hours > MOST_HOURS || !Number.isInteger(form.minute) || form.minute < 0 || form.minute > 59) return undefined;
      return form.hours === 1 ? { kind: 'hour', minute: form.minute } : { kind: 'rule', rule: `FREQ=HOURLY;INTERVAL=${String(form.hours)};BYMINUTE=${String(form.minute)}` };
    case 'day':
      return time === undefined ? undefined : { kind: 'day', at: time };
    case 'workdays':
      return time === undefined ? undefined : { kind: 'rule', rule: weekly(WORKDAYS, time) };
    case 'week': {
      if (time === undefined || form.days.length === 0) return undefined;
      if (form.days.length === 1) return { kind: 'week', day: form.days[0]!, at: time };
      return { kind: 'rule', rule: weekly([...form.days].sort((a, b) => a - b).map((day) => DAYS[day - 1]!).join(','), time) };
    }
    case 'once':
      return time === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(form.date) ? undefined : { kind: 'once', at: `${form.date}T${time}` };
    case 'rule':
      return form.rule.trim() === '' ? undefined : { kind: 'rule', rule: form.rule.trim() };
  }
}

/** The form for what is there already, or for a new one: tomorrow for the date, nine for the time. */
export function formOf(every: Every | undefined, now = new Date()): EveryForm {
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const blank: EveryForm = { kind: 'day', hours: 1, minute: 0, time: '09:00', days: [now.getDay() === 0 ? 7 : now.getDay()], date: `${String(tomorrow.getFullYear())}-${two(tomorrow.getMonth() + 1)}-${two(tomorrow.getDate())}`, rule: '' };
  if (every === undefined) return blank;
  switch (every.kind) {
    case 'hour':
      return { ...blank, kind: 'hours', minute: every.minute };
    case 'day':
      return { ...blank, time: timeOf(every.at) ?? every.at };
    case 'week':
      return { ...blank, kind: 'week', days: [every.day], time: timeOf(every.at) ?? every.at };
    case 'once':
      return { ...blank, kind: 'once', date: every.at.slice(0, 10), time: every.at.slice(11) };
    case 'rule': {
      const fields = fieldsOf(every.rule);
      const only = (...names: string[]): boolean => fields.size === names.length && names.every((name) => fields.has(name) && !fields.get(name)!.includes(','));
      if (fields.get('FREQ') === 'HOURLY' && only('FREQ', 'INTERVAL', 'BYMINUTE') && Number(fields.get('INTERVAL')) <= MOST_HOURS) return { ...blank, kind: 'hours', hours: Number(fields.get('INTERVAL')), minute: Number(fields.get('BYMINUTE')) };
      const { BYDAY, ...rest } = Object.fromEntries(fields);
      if (rest['FREQ'] === 'WEEKLY' && fields.size === 4 && /^\d+$/.test(rest['BYHOUR'] ?? '') && /^\d+$/.test(rest['BYMINUTE'] ?? '')) {
        const time = `${two(Number(rest['BYHOUR']))}:${two(Number(rest['BYMINUTE']))}`;
        const days = (BYDAY ?? '').split(',').map((day) => DAYS.indexOf(day) + 1);
        if (BYDAY === WORKDAYS) return { ...blank, kind: 'workdays', time };
        if (!days.includes(0)) return { ...blank, kind: 'week', days, time };
      }
      return { ...blank, kind: 'rule', rule: every.rule };
    }
  }
}
