/** Which line of the workbench is open by itself, while somebody is in the stage and while nobody is. */

import { describe, expect, it } from 'vitest';

import { byItself } from './staged.ts';

describe('the line that is open by itself', () => {
  const inside = { inside: true, asks: false, sessions: ['a', 'b'] };
  it('does not change under the pointer or the keys, none open either', () => {
    expect(byItself({ session: undefined }, 'a', inside)).toEqual({ session: undefined });
    expect(byItself({ session: 'b' }, 'a', inside)).toEqual({ session: 'b' });
    expect(byItself({ session: 'b' }, undefined, inside)).toEqual({ session: 'b' });
  });
  it('changes with nobody there, when it is first known, for one that waits, and when its line is gone', () => {
    expect(byItself({ session: undefined }, 'a', { ...inside, inside: false })).toEqual({ session: 'a' });
    expect(byItself(undefined, 'a', inside)).toEqual({ session: 'a' });
    expect(byItself({ session: undefined }, 'a', { ...inside, asks: true })).toEqual({ session: 'a' });
    expect(byItself({ session: 'c' }, 'a', inside)).toEqual({ session: 'a' });
  });
});
