/** The time something may take, by a clock that stands still while it is held. */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { Allowed } from './allowed.ts';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => void vi.useRealTimers());

it('what it is held for is not counted: the rest of it passes after that', () => {
  const over = vi.fn();
  const clock = new Allowed(120_000, over);
  vi.advanceTimersByTime(30_000);
  const goOn = clock.hold();
  vi.advanceTimersByTime(180_000);
  expect([clock.held, clock.over, clock.left(), over.mock.calls.length]).toEqual([true, false, 90_000, 0]);
  goOn();
  // Let go of twice, it is still one.
  goOn();
  vi.advanceTimersByTime(89_999);
  expect([clock.held, clock.over, clock.left(), over.mock.calls.length]).toEqual([false, false, 1, 0]);
  vi.advanceTimersByTime(1);
  expect([clock.over, clock.left(), over.mock.calls.length]).toEqual([true, 0, 1]);
});

it('held by several, it stands still until the last of them', () => {
  const over = vi.fn();
  const clock = new Allowed(1000, over);
  const [first, second] = [clock.hold(), clock.hold()];
  first();
  vi.advanceTimersByTime(5000);
  expect([clock.held, over.mock.calls.length]).toEqual([true, 0]);
  second();
  vi.advanceTimersByTime(1000);
  expect(over).toHaveBeenCalledOnce();
});

it('held once all of it has passed, it is not over meanwhile, and is told of again after that', () => {
  const over = vi.fn();
  const clock = new Allowed(1000, over);
  vi.advanceTimersByTime(1000);
  const goOn = clock.hold();
  vi.advanceTimersByTime(5000);
  expect([clock.over, over.mock.calls.length]).toEqual([false, 1]);
  goOn();
  expect(clock.over).toBe(true);
  vi.advanceTimersByTime(1);
  expect(over).toHaveBeenCalledTimes(2);
});

it('with what it timed over, nothing is told, held or not', () => {
  const over = vi.fn();
  const [clock, held] = [new Allowed(1000, over), new Allowed(1000, over)];
  clock.end();
  const goOn = held.hold();
  held.end();
  goOn();
  vi.advanceTimersByTime(5000);
  expect(over).not.toHaveBeenCalled();
});
