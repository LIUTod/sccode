import { describe, expect, it } from 'vitest';

import { isMethods, secondPress } from './keys.ts';

describe('keys in the input', () => {
  it('Escape twice within 0.6 s stops the turn; once, or twice slowly, does not', () => {
    expect(secondPress(undefined, 1000)).toBe(false);
    expect(secondPress(1000, 1400)).toBe(true);
    expect(secondPress(1000, 1700)).toBe(false);
  });
  it('Escape and Enter are the input method\'s while it puts letters together, and no other key nor time', () => {
    expect(isMethods({ key: 'Escape', isComposing: true })).toBe(true);
    expect(isMethods({ key: 'Enter', isComposing: true })).toBe(true);
    expect(isMethods({ key: 'a', isComposing: true })).toBe(false);
    expect(isMethods({ key: 'Escape', isComposing: false })).toBe(false);
  });
});
