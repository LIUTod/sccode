import { describe, expect, it } from 'vitest';

import { sourceOf } from './theme.ts';

describe('the theme in front', () => {
  const own = { theme: 'wall', backLight: { kind: 'own', id: 'p-1' } };
  it('is the one chosen, or the system\'s', () => {
    expect(['light', 'dark', 'system', 'x', undefined].map((theme) => sourceOf({ theme }))).toEqual(['light', 'dark', 'system', 'system', 'system']);
  });
  it('goes on as the system is over a wallpaper, but for a light picture that decides', () => {
    expect(sourceOf({ ...own, brightPicture: true })).toBe('light');
    expect([own, { ...own, brightPicture: false }, { ...own, brightPicture: true, backApart: true }, { theme: 'wall', brightPicture: true, backLight: { kind: 'drawn', id: 'dusk' } }, { theme: 'wall', brightPicture: true, backLight: null }, { ...own, theme: 'system', brightPicture: true }].map(sourceOf)).toEqual(Array(6).fill('system'));
  });
});
