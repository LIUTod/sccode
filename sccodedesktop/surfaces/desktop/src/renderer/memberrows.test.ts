import { describe, expect, it } from 'vitest';

import { placesOf } from './memberrows.ts';

const none = (): boolean => false;

describe('whose the columns are', () => {
  it('gives those at work one each, in their order', () => {
    expect(placesOf([], ['a', 'b'], none)).toEqual(['a', 'b']);
  });

  it('leaves them alone while none begins', () => {
    const places = ['a', 'b', 'c'];
    expect(placesOf(places, ['b'], none)).toBe(places);
    expect(placesOf(places, [], none)).toBe(places);
  });

  it('puts one that begins in the place of one that ended; the others do not move', () => {
    expect(placesOf(['a', 'b', 'c'], ['a', 'c', 'd'], none)).toEqual(['a', 'd', 'c']);
    expect(placesOf(['a', 'b', 'c'], ['a', 'd', 'e', 'f'], none)).toEqual(['a', 'd', 'e', 'f']);
    expect(placesOf(['a', 'b', 'c'], ['a', 'd'], none)).toEqual(['a', 'd', 'c']);
  });

  it('keeps one that was chosen or is being read', () => {
    expect(placesOf(['a', 'b'], ['b', 'c'], (one) => one === 'a')).toEqual(['a', 'b', 'c']);
  });

  it('gives all the columns to the next lot', () => {
    expect(placesOf(['a', 'b', 'c'], ['d'], none)).toEqual(['d']);
    expect(placesOf(['a', 'b', 'c'], ['d'], (one) => one === 'c')).toEqual(['d', 'c']);
  });
});
