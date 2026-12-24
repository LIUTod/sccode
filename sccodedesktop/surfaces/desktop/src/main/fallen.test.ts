import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { loadAgain, WELL_MS } from './fallen.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function page(leaving = (): boolean => false): { readonly loads: () => number; fall(reason?: string): void } {
  let loads = 0;
  let listener: ((event: unknown, details: { readonly reason: string }) => void) | undefined;
  loadAgain({ on: (_event, its) => void (listener = its), isDestroyed: () => false, reload: () => void (loads += 1) }, leaving);
  return { loads: () => loads, fall: (reason = 'crashed') => listener?.({}, { reason }) };
}

it('a page that fell is loaded again at once; one that goes on falling waits longer each time', () => {
  const { loads, fall } = page();
  fall('oom');
  vi.advanceTimersByTime(1);
  expect(loads()).toBe(1);
  for (const [again, wait] of [1000, 2000, 4000].entries()) {
    fall();
    vi.advanceTimersByTime(wait - 1);
    expect(loads()).toBe(again + 1);
    vi.advanceTimersByTime(1);
    expect(loads()).toBe(again + 2);
  }
  vi.advanceTimersByTime(WELL_MS + 1);
  fall();
  vi.advanceTimersByTime(1);
  expect(loads()).toBe(5);
});

it('one that ended by itself, or while the app leaves, is let go', () => {
  const ended = page();
  ended.fall('clean-exit');
  const left = page(() => true);
  left.fall('killed');
  vi.runAllTimers();
  expect([ended.loads(), left.loads()]).toEqual([0, 0]);
});
