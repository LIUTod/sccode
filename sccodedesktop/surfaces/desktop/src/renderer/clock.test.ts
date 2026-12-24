import { describe, expect, it } from 'vitest';

import { clock } from './clock.ts';

const at = (...parts: [number, number, number, number, number]): string => new Date(...parts).toISOString();

describe('when something was said', () => {
  it('the time today, the day before that, the year before this one', () => {
    const now = new Date(2026, 11, 23, 18, 0);
    expect(clock(at(2026, 11, 23, 9, 5), now)).toBe('09:05');
    expect(clock(at(2026, 11, 1, 23, 40), now)).toBe('12-1 23:40');
    expect(clock(at(2025, 0, 9, 0, 0), now)).toBe('2025-1-9 00:00');
    expect(clock(undefined, now)).toBe('');
  });
});
