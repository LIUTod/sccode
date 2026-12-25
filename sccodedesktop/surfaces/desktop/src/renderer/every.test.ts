/** When a scheduled task runs: said in the window's words, and the form that writes it. */

import { afterEach, describe, expect, it } from 'vitest';

import { everyOf, everyWords, formOf, timeOf, type EveryForm, ruleFor } from './every.ts';
import { setPrefs } from './prefs.ts';

afterEach(() => setPrefs({ language: 'zh' }));
const rule = (text: string) => ({ kind: 'rule', rule: text }) as const;

describe('when, in words', () => {
  it('each kind', () => {
    expect(everyWords({ kind: 'hour', minute: 0 })).toBe('每小时整点');
    expect(everyWords({ kind: 'hour', minute: 15 })).toBe('每小时第 15 分');
    expect(everyWords({ kind: 'day', at: '3:00' })).toBe('每天 03:00');
    expect(everyWords({ kind: 'week', day: 1, at: '09:00' })).toBe('每周一 09:00');
    expect(everyWords({ kind: 'once', at: '2026-12-28T09:00' })).toBe('仅一次，2026-12-28 09:00');
  });
  it('the calendar rules the window writes, and others it can read; one it cannot, as it is written', () => {
    expect(everyWords(rule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0'))).toBe('工作日 09:00');
    expect(everyWords(rule('FREQ=HOURLY;INTERVAL=2;BYMINUTE=30'))).toBe('每 2 小时，第 30 分');
    expect(everyWords(rule('FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=9,18;BYMINUTE=0'))).toBe('每周一、周三 09:00、18:00');
    expect(everyWords(rule('FREQ=WEEKLY;INTERVAL=2;BYDAY=MO;BYHOUR=9;BYMINUTE=0'))).toBe('每 2 周的周一 09:00');
    expect(everyWords(rule('FREQ=DAILY;INTERVAL=3;BYHOUR=8;BYMINUTE=30;COUNT=10'))).toBe('每 3 天 08:30，共 10 次');
    expect(everyWords(rule('FREQ=MONTHLY;BYMONTHDAY=1,15;BYHOUR=8;BYMINUTE=0;UNTIL=20270131'))).toBe('每月 1、15 日 08:00，至 2027-01-31');
    expect(everyWords(rule('FREQ=MONTHLY;BYDAY=MO;BYMONTHDAY=1;BYHOUR=8;BYMINUTE=0'))).toBe('FREQ=MONTHLY;BYDAY=MO;BYMONTHDAY=1;BYHOUR=8;BYMINUTE=0');
    setPrefs({ language: 'en' });
    expect(everyWords(rule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0'))).toBe('Weekdays at 09:00');
    expect(everyWords(rule('FREQ=WEEKLY;BYDAY=MO,WE;BYHOUR=9;BYMINUTE=0'))).toBe('Every Mon, Wed at 09:00');
  });
});

describe('a time of day as it is typed', () => {
  it('9:30, 09:30, 0930, 9 and the full-width colon are the same kind of thing; others are not a time', () => {
    expect(['9:30', '09:30', '0930', '9', '18：05', ' 7:00 '].map(timeOf)).toEqual(['09:30', '09:30', '09:30', '09:00', '18:05', '07:00']);
    expect(['', '24:00', '9:60', 'nine', '12345'].map(timeOf)).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('the form', () => {
  const base: EveryForm = { kind: 'day', hours: 1, minute: 0, time: '09:00', days: [1], date: '2026-12-28', rule: '' };
  it('writes the plainest kind that says it, and reads it back to the same choice', () => {
    const cases: [Partial<EveryForm>, unknown][] = [
      [{ kind: 'hours', hours: 1, minute: 15 }, { kind: 'hour', minute: 15 }],
      [{ kind: 'hours', hours: 4, minute: 0 }, rule('FREQ=HOURLY;INTERVAL=4;BYMINUTE=0')],
      [{ kind: 'day' }, { kind: 'day', at: '09:00' }],
      [{ kind: 'workdays', time: '18:30' }, rule('FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=18;BYMINUTE=30')],
      [{ kind: 'week', days: [5] }, { kind: 'week', day: 5, at: '09:00' }],
      [{ kind: 'week', days: [4, 2] }, rule('FREQ=WEEKLY;BYDAY=TU,TH;BYHOUR=9;BYMINUTE=0')],
      [{ kind: 'once' }, { kind: 'once', at: '2026-12-28T09:00' }],
      [{ kind: 'rule', rule: 'FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=8;BYMINUTE=0' }, rule('FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=8;BYMINUTE=0')],
    ];
    for (const [change, every] of cases) {
      const form = { ...base, ...change };
      expect(everyOf(form)).toEqual(every);
      expect(everyOf(formOf(everyOf(form)!, new Date(2026, 11, 27)))).toEqual(every);
      expect(formOf(everyOf(form)!, new Date(2026, 11, 27)).kind).toBe(form.kind);
    }
  });
  it('hours further apart than it has a choice for are a rule, whatever is changed beside them', () => {
    const now = new Date(2026, 11, 27);
    expect(formOf(rule('FREQ=HOURLY;INTERVAL=24;BYMINUTE=0'), now)).toMatchObject({ kind: 'hours', hours: 24 });
    for (const hours of [25, 36, 48]) {
      const every = rule(`FREQ=HOURLY;INTERVAL=${String(hours)};BYMINUTE=0`);
      expect(formOf(every, now)).toMatchObject({ kind: 'rule', rule: every.rule });
      expect(everyOf(formOf(every, now))).toEqual(every);
    }
  });
  it('is not written while something in it is no time', () => {
    expect(everyOf({ ...base, time: '25' })).toBeUndefined();
    expect(everyOf({ ...base, kind: 'once', date: '' })).toBeUndefined();
    expect(everyOf({ ...base, kind: 'hours', hours: 0 })).toBeUndefined();
    expect(everyOf({ ...base, kind: 'week', days: [] })).toBeUndefined();
    expect(everyOf({ ...base, kind: 'rule', rule: '  ' })).toBeUndefined();
  });

  it('as a calendar rule, to go on writing from', () => {
    expect(ruleFor({ kind: 'day', at: '09:05' })).toBe('FREQ=DAILY;BYHOUR=9;BYMINUTE=5');
    expect(ruleFor({ kind: 'week', day: 5, at: '18:00' })).toBe('FREQ=WEEKLY;BYDAY=FR;BYHOUR=18;BYMINUTE=0');
    expect(ruleFor({ kind: 'hour', minute: 30 })).toBe('FREQ=HOURLY;BYMINUTE=30');
    expect(everyWords({ kind: 'rule', rule: ruleFor({ kind: 'hour', minute: 30 }) })).toBe(everyWords({ kind: 'hour', minute: 30 }));
    expect(ruleFor({ kind: 'once', at: '2026-12-28T09:00' })).toBe('');
  });
});
