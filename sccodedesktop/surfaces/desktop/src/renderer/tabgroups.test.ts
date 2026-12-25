/** Which place a tab gets among those there. */

import { describe, expect, it } from 'vitest';

import { grouped, heads, placedIn } from './tabgroups.ts';

/** `a1` is of project `a`; `?` of none known. */
const of = (id: string): string | undefined => (id.startsWith('?') ? undefined : id[0]);
const row = (tabs: string): string[] => tabs.split(' ').filter((one) => one !== '');

describe('tabs of one project stand together', () => {
  it('a row kept from before they did: each project where its first tab stood, its tabs in the order they had', () => {
    expect(grouped(row('a1 b1 a2 c1 b2 a3'), of)).toEqual(row('a1 a2 a3 b1 b2 c1'));
    expect(grouped(row('a1 a2 b1'), of)).toEqual(row('a1 a2 b1'));
    expect(grouped([], of)).toEqual([]);
  });

  it('one whose project is not known stays with the tab before it', () => {
    expect(grouped(row('a1 ?1 b1 a2'), of)).toEqual(row('a1 ?1 a2 b1'));
    expect(grouped(row('?1 a1 b1'), of)).toEqual(row('?1 a1 b1'));
  });

  it('a new one comes to the end of its project’s, the others stay in their order', () => {
    expect(placedIn(row('a1 a2 b1'), 'a3', of)).toEqual(row('a1 a2 a3 b1'));
    expect(placedIn(row('a1 b1'), 'c1', of)).toEqual(row('a1 b1 c1'));
    expect(placedIn(row('a1 b1'), '?1', of)).toEqual(row('a1 b1 ?1'));
    expect(placedIn([], 'a1', of)).toEqual(row('a1'));
  });

  it('one in the row already is placed anew: its project came to be known', () => {
    expect(placedIn(row('a1 b1 a2'), 'a2', of)).toEqual(row('a1 a2 b1'));
  });

  it('one with a place of its own stands there while that is among its project’s, else at their end; and splits no others', () => {
    expect(placedIn(row('a1 a2 b1'), 'a3', of, 1)).toEqual(row('a1 a3 a2 b1'));
    expect(placedIn(row('a1 a2 b1'), 'a3', of, 0)).toEqual(row('a3 a1 a2 b1'));
    expect(placedIn(row('b1 a1 a2'), 'a3', of, 0)).toEqual(row('b1 a1 a2 a3'));
    expect(placedIn(row('a1 a2 b1'), 'c1', of, 1)).toEqual(row('a1 a2 c1 b1'));
    expect(placedIn(row('a1 a2 b1'), 'c1', of, 0)).toEqual(row('c1 a1 a2 b1'));
    expect(placedIn(row('a1'), 'c1', of, 9)).toEqual(row('a1 c1'));
  });

  it('each project’s name stands before its first tab, and nowhere while there is one project', () => {
    expect([...heads(row('a1 a2 b1 ?1 c1'), of)]).toEqual([['a1', 'a'], ['b1', 'b'], ['c1', 'c']]);
    expect([...heads(row('a1 a2 ?1'), of)]).toEqual([]);
    expect([...heads(row('?1 a1 b1'), of)]).toEqual([['a1', 'a'], ['b1', 'b']]);
  });
});
