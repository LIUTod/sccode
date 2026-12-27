/** The numbers the background's cover is worked out from are the style sheet's own. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { rgbOf } from './legible.ts';
import { ACCENT_INKS, THEMES } from './themes.ts';

const css = readFileSync(fileURLToPath(new URL('../styles/app.css', import.meta.url)), 'utf8');
const settings = readFileSync(fileURLToPath(new URL('../styles/settings.css', import.meta.url)), 'utf8');
const dark = css.indexOf('@media (prefers-color-scheme: dark)');
const value = (name: string, from: number): string => new RegExp(`${name}:\\s*([^;]+);`).exec(css.slice(from))![1]!;

describe('the themes as numbers', () => {
  for (const [theme, from] of [['light', 0], ['dark', dark]] as const) {
    it(`${theme}: inks and papers as app.css has them`, () => {
      expect(rgbOf(value('--fg', from))).toEqual(THEMES[theme].strongest);
      for (const [name, ink] of Object.entries(THEMES[theme].inks)) expect(rgbOf(value(`--${name}`, from)), name).toEqual(ink);
      expect(rgbOf(value('--mat-window', from))).toEqual(THEMES[theme].frame);
      expect(rgbOf(value('--mat-sheet', from))).toEqual(THEMES[theme].plate);
      // The same again as the parts of a colour, for what lets a picture through (`settings.css`).
      const parts = (name: string): number[] => [...settings.matchAll(new RegExp(`${name}: ([^;]+);`, 'g'))][theme === 'light' ? 0 : 1]![1]!.match(/[\d.]+/g)!.map(Number);
      expect(parts('--frame-paper')).toEqual(THEMES[theme].frame);
      expect(parts('--plate-paper')).toEqual(THEMES[theme].plate);
      expect(parts('--lift')).toEqual([...THEMES[theme].lift.colour, THEMES[theme].lift.share]);
    });
  }
  it('each accent, in both', () => {
    for (const [name, inks] of Object.entries(ACCENT_INKS).filter(([name]) => name !== 'blue')) {
      const found = [...css.matchAll(new RegExp(`data-accent="${name}"\\] \\{ --accent: (#[0-9a-f]{6})`, 'g'))].map((match) => rgbOf(match[1]!));
      expect(found, name).toEqual([inks.light, inks.dark]);
    }
  });
});
