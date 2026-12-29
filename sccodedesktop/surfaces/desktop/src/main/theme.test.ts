import { describe, expect, it } from 'vitest';

import { sourceOf } from './theme.ts';

describe('the theme in front', () => {
  it('is the one chosen, or the system\'s', () => {
    expect(['light', 'dark', 'system', 'x', undefined].map((theme) => sourceOf({ theme }))).toEqual(['light', 'dark', 'system', 'system', 'system']);
  });
  it('goes on as the system is over a wallpaper, but for a light one', () => {
    expect(sourceOf({ theme: 'wall', brightPicture: true })).toBe('light');
    expect([{ theme: 'wall' }, { theme: 'wall', brightPicture: false }, { theme: 'wall', lightWords: true }, { theme: 'system', brightPicture: true }].map(sourceOf)).toEqual(Array(4).fill('system'));
  });
});
