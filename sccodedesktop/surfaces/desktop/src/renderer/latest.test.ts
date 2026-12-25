import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { latest } from './latest.ts';

describe('something that changes all the time, asked for', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  /** One that takes `ms` to answer with how things stand as it is asked. */
  const slow = (ms: number) => {
    const had: number[] = [];
    let stands = 0;
    let asked = 0;
    const its = latest(
      () => {
        const now = stands;
        asked += 1;
        return new Promise<number>((done) => setTimeout(() => done(now), ms));
      },
      (value) => void had.push(value),
      () => {},
    );
    return { its, had, change: () => (stands += 1), asked: () => asked };
  };

  it('rests eight times as long as it took, and then answers once for all that asked meanwhile', async () => {
    const { its, had, change, asked } = slow(500);
    its.want();
    await vi.advanceTimersByTimeAsync(500);
    change();
    for (let n = 0; n < 5; n += 1) its.want();
    await vi.advanceTimersByTimeAsync(3900);
    expect(asked()).toBe(1);
    await vi.advanceTimersByTimeAsync(700);
    expect([asked(), had]).toEqual([2, [0, 1]]);
  });

  it('is asked at once after something the person did, though it rests', async () => {
    const { its, had, change, asked } = slow(500);
    its.want();
    await vi.advanceTimersByTimeAsync(600);
    change();
    its.want(true);
    await vi.advanceTimersByTimeAsync(500);
    expect([asked(), had]).toEqual([2, [0, 1]]);
    // The rest it broke off does not begin another.
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked()).toBe(2);
  });

  it('wanted in several places after the same act, is not asked twice in a row', async () => {
    const { its, asked } = slow(500);
    its.want(true);
    its.want(true);
    await vi.advanceTimersByTimeAsync(4000);
    expect(asked()).toBe(1);
  });

  it('done while an answer is on its way, which may be of before: asked again right after it, once', async () => {
    const { its, had, change, asked } = slow(500);
    its.want();
    await vi.advanceTimersByTimeAsync(100);
    change();
    its.want(true);
    its.want(true);
    its.want();
    await vi.advanceTimersByTimeAsync(900);
    expect([asked(), had]).toEqual([2, [0, 1]]);
    await vi.advanceTimersByTimeAsync(20_000);
    expect(asked()).toBe(2);
  });
});
