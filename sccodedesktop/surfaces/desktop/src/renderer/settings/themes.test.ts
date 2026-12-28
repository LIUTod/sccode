/** The numbers the background's cover is worked out from are the style sheet's own. */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { contrast, coversFor, extremesOf, mix, READABLE, rgbOf, type Rgb } from './legible.ts';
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
      const parts = (name: string): number[] => [...settings.matchAll(new RegExp(`${name}: ([^;]+);`, 'g'))][theme === 'light' ? 0 : 1]![1]!.match(/rgb\([^)]+\)/g)!.flatMap((one) => one.match(/[\d.]+/g)!.map(Number));
      expect(parts('--lift')).toEqual([...THEMES[theme].lift.colour, THEMES[theme].lift.share]);
      expect([...settings.matchAll(/--close-tone: ([^;]+);/g)][theme === 'light' ? 0 : 1]![1]!.split(' ').map(Number)).toEqual(THEMES[theme].close.colour);
      expect(rgbOf(value('--mat-page', from))).toEqual(THEMES[theme].page);
      expect(value('--sunk', from).match(/[\d.]+/g)!.map(Number)).toEqual([...THEMES[theme].well.colour, THEMES[theme].well.share]);
    });
  }
  /** A colour with a share of it, as `rgba(…)` or `rgb(… / …)` says it. */
  const tint = (text: string): { readonly colour: Rgb; readonly share: number } => {
    const [r, g, b, share] = text.match(/[\d.]+/g)!.map(Number) as [number, number, number, number];
    return { colour: [r, g, b], share };
  };
  /** A light picture with something black in it: dark words, and the worst place for them. */
  const spotted = (at: number): number => (at % 5 === 0 ? 0 : 255);
  for (const [theme, words, name, paint] of [['light', 'light', 'light with black in it', spotted], ['light', 'dark', 'black', () => 0], ['dark', 'dark', 'white', () => 255]] as const) {
    it(`${theme}: over a picture that is ${name}, the words of what waits in an open line of the workbench are read`, () => {
      const all = new Uint8ClampedArray(48 * 30 * 4);
      for (let at = 0; at < 48 * 30; at += 1) all.fill(paint(at), at * 4, at * 4 + 4);
      const covers = coversFor(extremesOf(all, 48, 30), { width: 48, height: 30 }, { x: 0.5, y: 0.5, zoom: 1, fit: 'cover' }, { width: 1200, height: 860 }, THEMES, theme === 'dark', { through: 1, veil: 0, dim: 0 });
      expect(covers.dark).toBe(words === 'dark');
      const its = THEMES[words];
      const cards = [...settings.matchAll(/--mat-card: ([^;]+);/g)].map((match) => match[1]!);
      expect(cards).toEqual(['var(--lift)', 'transparent']);
      const sunk = tint(value('--sunk', words === 'light' ? 0 : dark));
      const red = Number(/data-wall\] \.key-said \.warn \{ background: color-mix\(in srgb, var\(--bad-mark\) (\d+)%/.exec(side)![1]) / 100;
      const inks: Readonly<Record<string, Rgb>> = { ...covers.inks, fg: its.strongest };
      const read = (ink: string, back: Rgb): number => contrast(inks[ink]!, mix(its.close.colour, back, its.close.share));
      for (const picture of new Set(Array.from({ length: 10 }, (_, at) => paint(at)))) {
        const paper = mix(its.lift.colour, mix(its.page, [picture, picture, picture], covers.window), its.lift.share);
        const card = words === 'dark' ? paper : mix(its.lift.colour, paper, its.lift.share);
        for (const ground of [paper, card]) {
          for (const ink of Object.keys(inks)) expect(read(ink, mix(sunk.colour, ground, sunk.share)), `${ink} in a well`).toBeGreaterThanOrEqual(READABLE - 0.02);
          for (const ink of ['fg', 'fg-2'] as const) expect(read(ink, mix(covers.marks['bad']!, ground, red)), `${ink} on a danger`).toBeGreaterThanOrEqual(READABLE - 0.02);
        }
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
