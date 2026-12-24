import { describe, expect, it } from 'vitest';

import { endedIn, newsOf, quietFor } from './termnews.ts';

describe('a terminal out of sight (prototype 4.12, rules 1 and 12)', () => {
  const began = Date.parse('2026-12-23T09:00:00.000Z');
  const at = (minute: number): string => new Date(began + minute * 60_000).toISOString();

  it("the agent's own, opened since and never looked at, is new; the person's own is not", () => {
    expect(newsOf({ by: 'agent', opened: at(1), printed: at(2) }, undefined, began)).toBe('itself');
    expect(newsOf({ by: 'person', opened: at(1) }, undefined, began)).toBeUndefined();
  });

  it('what it printed since it was looked at is new, and what was seen is not', () => {
    const one = { by: 'agent' as const, opened: at(1), printed: at(5) };
    expect(newsOf(one, began + 4 * 60_000, began)).toBe('output');
    expect(newsOf(one, began + 6 * 60_000, began)).toBeUndefined();
    expect(newsOf({ by: 'person', opened: at(1) }, began + 2 * 60_000, began)).toBeUndefined();
  });

  it("a shell's own greeting is not", () => {
    expect(newsOf({ by: 'person', opened: at(1), printed: at(1.02) }, began + 60_100, began)).toBeUndefined();
    expect(newsOf({ by: 'person', opened: at(1), printed: at(1.2) }, began + 60_100, began)).toBe('output');
  });

  it('one there before this window began is new only by what it printed since', () => {
    expect(newsOf({ by: 'agent', opened: at(-30), printed: at(-10) }, undefined, began)).toBeUndefined();
    expect(newsOf({ by: 'agent', opened: at(-30), printed: at(3) }, undefined, began)).toBe('output');
  });
});

describe('how long nothing was printed', () => {
  it('is not said under three seconds, then by the second, the minute, the hour', () => {
    expect(quietFor(1200)).toEqual({ next: 1800 });
    expect(quietFor(3400)).toEqual({ n: 3, unit: 'seconds', next: 600 });
    expect(quietFor(59_900)).toEqual({ n: 59, unit: 'seconds', next: 100 });
    expect(quietFor(150_000)).toEqual({ n: 2, unit: 'minutes', next: 30_000 });
    expect(quietFor(2 * 3_600_000)).toEqual({ n: 2, unit: 'hours', next: 3_600_000 });
  });
});

describe('terminals that ended with the service', () => {
  const one = (id: string, opened: string, more: Record<string, unknown> = {}) => ({ id, opened, ...more });

  it('those there before and not after, by when they were opened: the next service gives the same names again', () => {
    const before = [one('t1', '09:00'), one('t2', '09:01'), one('t3', '09:02', { exited: { code: 0 } })];
    expect(endedIn(before, [one('t1', '10:00')]).map((each) => each.opened)).toEqual(['09:00', '09:01']);
    // Only the way to the service was lost: they are all still there.
    expect(endedIn(before, before)).toEqual([]);
  });
});
