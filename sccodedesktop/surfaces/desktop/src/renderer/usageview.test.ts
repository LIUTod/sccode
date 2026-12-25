import type { UsageDay } from '@sccode/session/protocol';
import { describe, expect, it } from 'vitest';

import { cacheShare, cutOf, folded, inksOf, madeOf, paceOf, scaleOf } from './usageview.ts';

const sum = (over: Partial<UsageDay>): Omit<UsageDay, 'day'> => ({ tokens: 0, read: 0, written: 0, cached: 0, kept: 0, turns: 0, ...over });

describe('usage as the window draws it', () => {
  it('a scale that ends on a round figure above the most, never far above it', () => {
    expect([1, 950, 1001, 23_400, 172_000, 200_000, 512_000, 7_900_000].map(scaleOf)).toEqual([1, 1000, 1500, 25_000, 200_000, 200_000, 600_000, 8_000_000]);
    expect(scaleOf(0)).toBe(1);
  });

  it('one day far above the others is cut, the scale ends with those; two of them as well; a day merely the most is not', () => {
    const cut = (...all: number[]): unknown => {
      const made = cutOf(all.map((tokens) => ({ tokens })));
      return { top: made.top, cut: [...made.cut].map(([at, { high }]) => `${String(at)}${high ? ' high' : ''}`) };
    };
    expect(cut(380_000, 0, 230_000, 2_138_000)).toEqual({ top: 400_000, cut: ['3'] });
    expect(cut(380_000, 0, 230_000, 700_000)).toEqual({ top: 800_000, cut: [] });
    expect(cut(20, 200, 190, 15, 0, 18, 16, 0, 0, 0, 0)).toEqual({ top: 20, cut: ['1 high', '2'] });
    expect(cut(200, 20, 15, 18, 16, 190)).toEqual({ top: 20, cut: ['0', '5'] });
    // One far above, another far above the rest: both, or the second would hide them all the same.
    expect(cut(2000, 20, 15, 18, 800, 16)).toEqual({ top: 20, cut: ['0', '4'] });
    // Three such days are how it usually is; and one of two is not far above the others.
    expect(cut(200, 190, 180, 15, 20, 18, 16)).toEqual({ top: 200, cut: [] });
    expect(cut(100, 900)).toEqual({ top: 1000, cut: [] });
    expect(cut(0, 0)).toEqual({ top: 1, cut: [] });
  });

  it('how much of what was read came from the cache; none said by any service: not known', () => {
    expect(cacheShare(sum({ read: 100, cached: 850, kept: 50, written: 500 }))).toBe(0.85);
    expect(cacheShare(sum({ read: 100, written: 5 }))).toBeUndefined();
    expect(cacheShare(sum({}))).toBeUndefined();
  });

  it('what the tokens were, in one order, without the parts there were none of', () => {
    expect(madeOf(sum({ tokens: 1000, read: 100, cached: 850, written: 50 }))).toEqual([
      { part: 'cached', tokens: 850, share: 0.85 },
      { part: 'read', tokens: 100, share: 0.1 },
      { part: 'written', tokens: 50, share: 0.05 },
    ]);
  });

  it('today against the days before it with any use; with too few of them, or less than usual, nothing is said', () => {
    const days = (...all: number[]): UsageDay[] => all.map((tokens, at) => ({ day: `2026-03-0${String(at + 1)}`, ...sum({ tokens }) }));
    expect(paceOf(days(100, 0, 300, 200, 500))).toEqual({ mean: 200, days: 3, times: 2.5 });
    expect(paceOf(days(100, 0, 300, 200, 100))).toEqual({ mean: 200, days: 3 });
    expect(paceOf(days(0, 100, 900))).toEqual({ mean: 100, days: 1 });
    expect(paceOf(days(0, 0, 900))).toEqual({ days: 0 });
  });

  it('how strong each day is drawn: by its place among the days used, the most the strongest, none at all where there was none', () => {
    const inks = (...all: number[]): number[] => inksOf(all.map((tokens) => ({ tokens })));
    expect(inks(0, 10, 20, 30, 40, 50, 60, 70, 9_000_000)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(inks(5)).toEqual([4]);
    expect(inks(5, 0, 80)).toEqual([2, 0, 4]);
    expect(inks(7, 7, 7)).toEqual([4, 4, 4]);
    expect(inks()).toEqual([]);
  });

  it('the most first and the rest as one, unless that would be a single one or all are wanted', () => {
    const rows = [50, 20, 10, 8, 6, 4, 2].map((tokens, at) => ({ name: `m${String(at)}`, tokens }));
    expect(folded(rows, 5, false)).toEqual({ shown: rows.slice(0, 5), rest: { count: 2, tokens: 6 } });
    expect(folded(rows, 6, false)).toEqual({ shown: rows });
    expect(folded(rows, 5, true)).toEqual({ shown: rows });
  });
});
