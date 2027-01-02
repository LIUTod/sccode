import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { goes } from './giving.ts';

/** An element whose movements are kept, and which is seen where the last one has it. */
function thing() {
  const ways: { readonly from: string; cancelled: boolean; onfinish: (() => void) | null }[] = [];
  return {
    ways,
    seen: 'none',
    animate([first]: readonly { readonly transform: string }[]) {
      const way = { from: first!.transform, cancelled: false, onfinish: null as (() => void) | null, cancel: () => void (way.cancelled = true) };
      ways.push(way);
      return way;
    },
  };
}

describe('what gives way', () => {
  beforeEach(() => {
    vi.stubGlobal('getComputedStyle', (one: { readonly seen: string }) => ({ transform: one.seen }));
    vi.stubGlobal('DOMMatrixReadOnly', class {
      readonly e: number;
      readonly f: number;
      constructor(matrix: string) {
        [this.e, this.f] = matrix.slice(7, -1).split(',').map(Number).slice(4) as [number, number];
      }
    });
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('goes to its place from where it stood', () => {
    const one = thing();
    goes(one as never, [24, 0]);
    expect(one.ways.map(({ from }) => from)).toEqual(['translate(24px, 0px)']);
  });

  it('moved again on its way, goes on from where it is seen', () => {
    const one = thing();
    goes(one as never, [24, 0]);
    one.seen = 'matrix(1, 0, 0, 1, 10, 0)';
    goes(one as never, [-30, 0]);
    expect(one.ways.map(({ from, cancelled }) => [from, cancelled])).toEqual([['translate(24px, 0px)', true], ['translate(-20px, 0px)', false]]);
  });

  it('once there, nothing of the last way is left in the next', () => {
    const one = thing();
    goes(one as never, [24, 0]);
    one.ways[0]!.onfinish?.();
    one.seen = 'matrix(1, 0, 0, 1, 10, 0)';
    goes(one as never, [5, 0]);
    expect(one.ways.at(-1)!.from).toBe('translate(5px, 0px)');
  });

  it('stays still for less than a pixel', () => {
    const one = thing();
    goes(one as never, [0.4, -0.6]);
    expect(one.ways).toEqual([]);
  });
});
