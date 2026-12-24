/** Where the keys go when what had them is gone. */

import { describe, expect, it } from 'vitest';

import { lost } from './focusback.ts';

const page = {} as Element;
const one = (there: boolean, hidden = false): Element => ({ isConnected: there, closest: () => (hidden ? page : null) }) as unknown as Element;

describe('the keys', () => {
  it('are lost with what had them: taken away, or in a window that is going', () => {
    expect(lost({ now: page, last: one(false) }, page)).toBe(true);
    expect(lost({ now: null, last: one(true, true) }, page)).toBe(true);
  });

  it('are not lost while something has them, before anything had, or by a press on an empty spot', () => {
    expect(lost({ now: one(true), last: one(false) }, page)).toBe(false);
    expect(lost({ now: page, last: undefined }, page)).toBe(false);
    expect(lost({ now: page, last: one(true) }, page)).toBe(false);
  });
});
