/** Choosing several of a list: one, a range from the last one, all, and what is left when some are gone; removing them in an order that works. */

import { describe, expect, it } from 'vitest';

import { allOf, leftWords, NONE_PICKED, pickOne, pickTo, removeEach, stillThere, type Removal } from './picking.ts';

const order = ['a', 'b', 'c', 'd', 'e'];
const of = (picked: { readonly ids: ReadonlySet<string> }): string => [...picked.ids].sort().join('');

describe('choosing several', () => {
  it('one at a time, and off again', () => {
    const one = pickOne(NONE_PICKED, 'b');
    expect(of(one)).toBe('b');
    expect(of(pickOne(pickOne(one, 'd'), 'b'))).toBe('d');
  });

  it('a range from the one pressed last, either way; drawn back, it lets go of what it took', () => {
    const from = pickOne(pickOne(NONE_PICKED, 'e'), 'b');
    const far = pickTo(from, order, 'd');
    expect(of(far)).toBe('bcde');
    expect(of(pickTo(far, order, 'c'))).toBe('bce');
    expect(of(pickTo(far, order, 'a'))).toBe('abe');
  });

  it('a range from one just let go lets go of the range', () => {
    const all = allOf(order);
    expect(of(pickTo(pickOne(all, 'b'), order, 'd'))).toBe('ae');
  });

  it('a range with nothing to begin from, or from one no longer listed, is that one', () => {
    expect(of(pickTo(NONE_PICKED, order, 'c'))).toBe('c');
    expect(of(pickTo(pickOne(NONE_PICKED, 'gone'), order, 'c'))).toBe('cgone');
  });

  it('ones no longer listed are let go; the same when none is', () => {
    const picked = pickTo(pickOne(NONE_PICKED, 'a'), order, 'c');
    expect(of(stillThere(picked, new Set(['a', 'c', 'd'])))).toBe('ac');
    expect(stillThere(picked, new Set(order))).toBe(picked);
  });
});

describe('removing several', () => {
  /** `carried`: a session another one carries on is refused while the other is there. */
  const host = (carriedBy: Readonly<Record<string, string>>, refused: Readonly<Record<string, 'running' | 'elsewhere'>> = {}) => {
    const gone: string[] = [];
    const ask = async (id: string): Promise<Removal> => {
      if (refused[id] !== undefined) return { removed: false, why: refused[id] };
      const by = carriedBy[id];
      if (by !== undefined && !gone.includes(by)) return { removed: false, why: 'carried' };
      gone.push(id);
      return { removed: true };
    };
    return { gone, ask };
  };

  it('one that another chosen one carries on goes after it', async () => {
    const { gone, ask } = host({ a: 'b', b: 'c' });
    expect(await removeEach(['a', 'b', 'c'], ask)).toEqual({ removed: ['c', 'b', 'a'], left: [] });
    expect(gone).toEqual(['c', 'b', 'a']);
  });

  it('those refused are told apart from those removed', async () => {
    const { ask } = host({ a: 'other' }, { b: 'running' });
    expect(await removeEach(['a', 'b', 'c'], ask)).toEqual({ removed: ['c'], left: [{ id: 'b', why: 'running' }, { id: 'a', why: 'carried' }] });
  });

  it('an answer that is an error leaves the rest to be done', async () => {
    const done = await removeEach(['a', 'b'], (id) => Promise.resolve(id === 'a' ? undefined : { removed: true }));
    expect(done).toEqual({ removed: ['b'], left: [{ id: 'a', why: 'failed' }] });
  });

  it('says how many and why, the same reason once', () => {
    expect(leftWords([{ id: 'a', why: 'running' }, { id: 'b', why: 'running' }, { id: 'c', why: 'carried' }])).toBe('2 个正在运行、1 个有另开的会话');
  });
});
