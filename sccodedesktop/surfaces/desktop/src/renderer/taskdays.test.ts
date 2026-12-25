import { afterEach, describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { countWords, daysOf, dayTold } from './taskdays.ts';

const now = new Date(2026, 11, 25, 17);
const local = (day: number, hour = 9): string => new Date(2026, 11, day, hour).toISOString();

describe('the days of a task', () => {
  afterEach(() => setPrefs({ language: 'zh' }));

  it('a mark for each, today last: what went worst that day, and what goes on now before all', () => {
    const days = daysOf({ '2026-12-20': { done: 1 }, '2026-12-21': { done: 5, failed: 1 }, '2026-12-22': { missed: 1 }, '2026-12-23': { budget: 1, missed: 1 }, '2026-12-24': { unknown: 1 }, '2026-12-25': { failed: 1, running: 1 } }, local(18), now, 9);
    expect(days.map((one) => one.day.slice(8))).toEqual(['17', '18', '19', '20', '21', '22', '23', '24', '25']);
    expect(days.map((one) => one.mark)).toEqual(['none', 'idle', 'idle', 'ok', 'bad', 'missed', 'hold', 'still', 'running']);
  });

  it('a run that came to its end with something left undone is not among the completed', () => {
    const days = daysOf({ '2026-12-24': { done: 1, left: 1 }, '2026-12-25': { left: 1, cut: 1 } }, local(24), now, 2);
    expect(days.map((one) => one.mark)).toEqual(['still', 'still']);
    expect(countWords(days)).toBe('1 次已完成，3 次未做完');
  });

  it('runs written of a day before the task was there are shown, not left out', () => {
    expect(daysOf({ '2026-12-24': { done: 1 } }, local(25), now, 3).map((one) => one.mark)).toEqual(['none', 'ok', 'idle']);
  });

  it('counted in words, alike in both languages', () => {
    const days = daysOf({ '2026-12-23': { done: 3, failed: 1 }, '2026-12-25': { done: 1 } }, local(20), now, 3);
    expect(countWords(days)).toBe('4 次已完成，1 次失败');
    expect(countWords([])).toBe('');
    expect(days.map((one) => dayTold(one, now))).toEqual(['12-23 周三：3 次已完成，1 次失败', '昨天：没有运行', '今天：1 次已完成']);
    setPrefs({ language: 'en' });
    expect(countWords(days)).toBe('4 completed, 1 failed');
    expect(dayTold(days[1]!, now)).toBe('Yesterday: no runs');
  });
});
