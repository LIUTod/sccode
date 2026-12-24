/**
 * Moments as a list says them, in the person's time and language: the time for today, yesterday by its name, then the
 * date; how long something took or has been going on; how soon something comes. Always short; seconds only for how long a thing took.
 */

import { phrase, t } from './i18n.ts';

const two = (n: number): string => String(n).padStart(2, '0');
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

/** Whole days between two moments, by the calendar: midnight counts, not twenty-four hours. */
const daysApart = (from: Date, to: Date): number => Math.round((Date.UTC(to.getFullYear(), to.getMonth(), to.getDate()) - Date.UTC(from.getFullYear(), from.getMonth(), from.getDate())) / 86_400_000);
const dateOf = (date: Date, now: Date): string => `${date.getFullYear() === now.getFullYear() ? '' : `${String(date.getFullYear())}-`}${two(date.getMonth() + 1)}-${two(date.getDate())}`;
const clockOf = (date: Date): string => `${two(date.getHours())}:${two(date.getMinutes())}`;

/** `09:05` */
export const clock = (iso: string): string => clockOf(new Date(iso));

/** `09:05:31` */
export function clockFull(iso: string): string {
  const date = new Date(iso);
  return `${clockOf(date)}:${two(date.getSeconds())}`;
}

const WEEKDAYS = [phrase('周日'), phrase('周一'), phrase('周二'), phrase('周三'), phrase('周四'), phrase('周五'), phrase('周六')];
export const weekdayOf = (date: Date): string => t(WEEKDAYS[date.getDay()]!);

/** `09:05` today, `昨天 18:20` (`昨天` where it is to be short), `12-20`, `2025-12-20`. */
export function stamp(iso: string, now = new Date(), short = false): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const days = daysApart(date, now);
  return days <= 0 ? clockOf(date) : days === 1 ? (short ? t('昨天') : t('昨天 {time}', { time: clockOf(date) })) : dateOf(date, now);
}

/** A moment gone by, its day and its time whatever day it was: `今天 03:00`, `昨天 03:00`, `12-20 03:00`. */
export function dayAndTime(iso: string, now = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const days = daysApart(date, now);
  const time = clockOf(date);
  return days === 0 ? t('今天 {time}', { time }) : days === 1 ? t('昨天 {time}', { time }) : days === -1 ? t('明天 {time}', { time }) : `${dateOf(date, now)} ${time}`;
}

/** Such a time after other words: a day's name in English is not at the start any more. */
export const amid = (time: string): string => time.replace(/^(?:Today|Yesterday|Tomorrow)\b/, (day) => day.toLowerCase());

/** The day a list groups by: its name, with the date beside today's and yesterday's. */
export function dayName(iso: string, now = new Date()): { readonly name: string; readonly date?: string } {
  const date = new Date(iso);
  const days = daysApart(date, now);
  return days <= 0 ? { name: t('今天'), date: dateOf(date, now) } : days === 1 ? { name: t('昨天'), date: dateOf(date, now) } : { name: dateOf(date, now) };
}

/** How long: `不到 1 分钟`, `12 分钟`, `1 小时 5 分钟`, `2 天`. */
export function between(ms: number): string {
  if (ms < MINUTE) return t('不到 1 分钟');
  if (ms < HOUR) return t('{n} 分钟|for', { n: Math.floor(ms / MINUTE) });
  if (ms >= 24 * HOUR) return t('{n} 天|for', { n: Math.floor(ms / (24 * HOUR)) });
  const minutes = Math.floor((ms % HOUR) / MINUTE);
  const hours = Math.floor(ms / HOUR);
  return minutes === 0 ? t('{n} 小时|for', { n: hours }) : t('{hours} 小时 {minutes} 分钟', { hours, minutes });
}

export const ago = (iso: string, now = new Date()): string => between(now.getTime() - Date.parse(iso));

/** A moment to come: when, and how soon. */
export function soon(iso: string, now = new Date()): { readonly at: string; readonly left: string } {
  const date = new Date(iso);
  const ms = date.getTime() - now.getTime();
  const left = ms < MINUTE ? t('即将') : ms < HOUR ? t('{n} 分钟后', { n: Math.round(ms / MINUTE) }) : ms < 24 * HOUR ? t('{n} 小时后', { n: Math.floor(ms / HOUR) }) : t('{n} 天后', { n: Math.floor(ms / (24 * HOUR)) });
  return { at: dayAndTime(iso, now), left };
}
