/** A frame's time told apart: the computer busy with something else, or the page slower than it was. */

import { describe, expect, it } from 'vitest';

import { fairly } from './yardstick.ts';

const frames = (ms: number, more: Readonly<Record<number, number>> = {}): number[] => Array.from({ length: 70 }, (_, n) => more[n] ?? ms + (n % 5) * 0.2);

describe('frames beside a fixed piece of work', () => {
  it('a quiet computer: the time as it is', () => {
    expect(fairly(frames(5), frames(1).map(() => 1), 1)).toEqual({ slower: 1, p95: 5.8 });
  });
  it('three times slower for a while, both of them: the frames are not to blame', () => {
    const work = frames(5).map((ms, n) => (n < 40 ? ms * 3.4 : ms));
    const beside = work.map((_, n) => (n < 40 ? 3.4 * 1.4 : 1.3));
    expect([...work].sort((a, b) => a - b)[66]).toBeGreaterThan(16);
    expect(fairly(work, beside, 1)).toEqual({ slower: 3.4, p95: 5.8 });
  });
  it('a page that has become slower still fails, on a quiet computer and on a busy one', () => {
    expect(fairly(frames(20), frames(1).map(() => 1), 1).p95).toBeGreaterThan(16);
    expect(fairly(frames(20).map((ms) => ms * 3), frames(1).map(() => 3), 1).p95).toBeGreaterThan(16);
  });
  it('what the fixed work takes after a frame on a quiet computer excuses nothing', () => {
    expect(fairly(frames(19), frames(1).map(() => 1.35), 1)).toEqual({ slower: 1, p95: 19.8 });
  });
  it('the fixed work cut off once excuses no frame', () => {
    const beside = frames(1).map((_, n) => (n % 10 === 0 ? 30 : 1));
    expect(fairly(frames(20), beside, 1).p95).toBeGreaterThan(16);
  });
});
