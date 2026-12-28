/** The numbers the background's cover is worked out from are the style sheet's own. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { contrast, coversFor, extremesOf, mix, partsOf, READABLE, rgbOf, type Rgb } from './legible.ts';
import { ACCENT_INKS, THEMES } from './themes.ts';

const css = readFileSync(fileURLToPath(new URL('../styles/app.css', import.meta.url)), 'utf8');
const settings = readFileSync(fileURLToPath(new URL('../styles/settings.css', import.meta.url)), 'utf8');
const side = readFileSync(fileURLToPath(new URL('../styles/side.css', import.meta.url)), 'utf8');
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
      expect(parts('--page-paper')).toEqual(THEMES[theme].page);
      expect(rgbOf(value('--mat-page', from))).toEqual(THEMES[theme].page);
      expect(value('--sunk', from).match(/[\d.]+/g)!.map(Number)).toEqual([...THEMES[theme].well.colour, THEMES[theme].well.share]);
    });
  }
  /** A colour with a share of it, as `rgba(…)` or `rgb(… / …)` says it. */
  const tint = (text: string): { readonly colour: Rgb; readonly share: number } => {
    const [r, g, b, share] = text.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
    return { colour: [r, g, b], share };
  };
  for (const [theme, picture] of [['light', 0], ['dark', 255]] as const) {
    it(`${theme}: over a picture that is the worst for it, the words of what waits in an open line of the workbench are read`, () => {
      const its = THEMES[theme];
      const all = new Uint8ClampedArray(48 * 30 * 4).fill(picture);
      const { window, inks } = coversFor(extremesOf(all, 48, 30), { width: 48, height: 30 }, { x: 0.5, y: 0.5, zoom: 1, fit: 'cover' }, partsOf({ width: 1200, height: 860 }), its, theme === 'dark', { through: 1, veil: 0, dim: 0 });
      const paper = mix(its.lift.colour, mix(its.page, [picture, picture, picture], window), its.lift.share);
      const cards = [...settings.matchAll(/--mat-card: ([^;]+);/g)].map((match) => match[1]!);
      expect(cards).toEqual(['var(--lift)', 'transparent']);
      const card = cards[theme === 'light' ? 0 : 1] === 'transparent' ? paper : mix(its.lift.colour, paper, its.lift.share);
      const sunk = tint(value('--sunk', theme === 'light' ? 0 : dark));
      const red = Number(/data-wall\] \.key-said \.warn \{ background: color-mix\(in srgb, var\(--bad\) (\d+)%/.exec(side)![1]) / 100;
      const words: Readonly<Record<string, Rgb>> = { ...inks, fg: its.strongest };
      for (const ground of [paper, card]) {
        for (const [name, ink] of Object.entries(words)) expect(contrast(ink, mix(sunk.colour, ground, sunk.share)), `${name} in a well`).toBeGreaterThanOrEqual(READABLE - 0.02);
        for (const name of ['fg', 'fg-2'] as const) expect(contrast(words[name]!, mix(inks['bad']!, ground, red)), `${name} on a danger`).toBeGreaterThanOrEqual(READABLE - 0.02);
      }
    });
  }
  it('each accent, in both', () => {
    for (const [name, inks] of Object.entries(ACCENT_INKS).filter(([name]) => name !== 'blue')) {
      const found = [...css.matchAll(new RegExp(`data-accent="${name}"\\] \\{ --accent: (#[0-9a-f]{6})`, 'g'))].map((match) => rgbOf(match[1]!));
      expect(found, name).toEqual([inks.light, inks.dark]);
    }
  });
});
