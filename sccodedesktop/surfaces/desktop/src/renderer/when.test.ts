/** Moments as a person says them: the time today, yesterday by its name, a day by its date; how long; how soon. */

import { afterEach, describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { ago, between, clock, dayName, soon, stamp } from './when.ts';

const at = (month: number, day: number, hours = 0, minutes = 0, year = 2026): Date => new Date(year, month - 1, day, hours, minutes);
const iso = (date: Date): string => date.toISOString();
/** A Wednesday. */
const now = at(12, 23, 14, 20);
afterEach(() => setPrefs({ language: 'zh' }));

describe('a moment gone by', () => {
  it('today its time; yesterday by name; then the date; another year with its year', () => {
    expect(stamp(iso(at(12, 23, 9, 5)), now)).toBe('09:05');
    expect(stamp(iso(at(12, 22, 18, 20)), now)).toBe('昨天 18:20');
    expect(stamp(iso(at(12, 20, 18, 20)), now)).toBe('12-20');
    expect(stamp(iso(at(12, 20, 18, 20, 2025)), now)).toBe('2025-12-20');
    expect(stamp('nonsense', now)).toBe('');
    setPrefs({ language: 'en' });
    expect(stamp(iso(at(12, 22, 18, 20)), now)).toBe('Yesterday 18:20');
  });
  it('just after midnight, a moment before it is yesterday', () => {
    expect(stamp(iso(at(12, 22, 23, 59)), at(12, 23, 0, 1))).toBe('昨天 23:59');
    expect(clock(iso(at(12, 22, 3, 4)))).toBe('03:04');
  });
  it('the days of a list, each by its name', () => {
    expect(dayName(iso(at(12, 23)), now)).toEqual({ name: '今天', date: '12-23' });
    expect(dayName(iso(at(12, 22)), now)).toEqual({ name: '昨天', date: '12-22' });
    expect(dayName(iso(at(12, 19)), now)).toEqual({ name: '12-19' });
    expect(dayName(iso(at(12, 19, 0, 0, 2025)), now)).toEqual({ name: '2025-12-19' });
  });
});

describe('how long', () => {
  it('in the largest units that say it', () => {
    expect(between(20_000)).toBe('不到 1 分钟');
    expect(between(12 * 60_000)).toBe('12 分钟');
    expect(between(65 * 60_000)).toBe('1 小时 5 分钟');
    expect(between(3 * 3_600_000)).toBe('3 小时');
    expect(between(50 * 3_600_000)).toBe('2 天');
    expect(ago(iso(at(12, 23, 14, 8)), now)).toBe('12 分钟');
    setPrefs({ language: 'en' });
    expect(between(65 * 60_000)).toBe('1 h 5 min');
    expect(between(26 * 3_600_000)).toBe('1 day');
  });
});

describe('a moment to come', () => {
  it('its day by name, its time, and how soon', () => {
    expect(soon(iso(at(12, 23, 18)), now)).toEqual({ at: '今天 18:00', left: '3 小时后' });
    expect(soon(iso(at(12, 24, 3)), now)).toEqual({ at: '明天 03:00', left: '12 小时后' });
    expect(soon(iso(at(12, 28, 9)), now)).toEqual({ at: '12-28 09:00', left: '4 天后' });
    expect(soon(iso(at(12, 23, 14, 50)), now)).toEqual({ at: '今天 14:50', left: '30 分钟后' });
    expect(soon(iso(at(1, 4, 9, 0, 2027)), now)).toEqual({ at: '2027-01-04 09:00', left: '11 天后' });
    expect(soon(iso(at(12, 23, 14, 20)), now)).toEqual({ at: '今天 14:20', left: '即将' });
  });
});
