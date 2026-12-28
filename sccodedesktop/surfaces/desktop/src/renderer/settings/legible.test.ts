/** Words over any picture can be read: a white one, a black one, noise, in both themes and at every width. */

import { describe, expect, it } from 'vitest';

import { atLeast } from '../../../../../limits.ts';
import { asPaper, behind, contrast, coversFor, coverFor, extremesOf, LEAST, mix, laidOut, partsOf, READABLE, rgbOf, saturated, type Placed, type Region, type Rgb, type Theme } from './legible.ts';
import { THEMES } from './themes.ts';

const picture = (width: number, height: number, paint: (x: number, y: number) => Rgb): Uint8ClampedArray => {
  const pixels = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) pixels.set([...paint(x, y), 255], (y * width + x) * 4);
  return pixels;
};
/** Numbers that look random and are the same each time. */
const random = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
};
const next = random(7);
const SIZE = { width: 320, height: 200 };
const PICTURES: Readonly<Record<string, (x: number, y: number) => Rgb>> = {
  white: () => [255, 255, 255],
  black: () => [0, 0, 0],
  noise: () => [next() * 255, next() * 255, next() * 255],
  'half and half': (x) => (x < 160 ? [255, 255, 255] : [0, 0, 0]),
  'loud colours': (x, y) => [x % 2 === 0 ? 255 : 0, y % 3 === 0 ? 255 : 40, (x * y) % 256],
};

describe('words over a picture', () => {
  for (const [name, paint] of Object.entries(PICTURES)) {
    const pixels = picture(SIZE.width, SIZE.height, paint);
    const measured = extremesOf(pixels, SIZE.width, SIZE.height);
    for (const dark of [false, true]) {
      it(`${name}, ${dark ? 'dark' : 'light'}: every ink has 4.5 : 1 on every point behind it`, { timeout: atLeast(30_000) }, () => {
        const theme: Theme = THEMES[dark ? 'dark' : 'light'];
        for (const width of [480, 1000, 1600]) {
          for (const fit of ['cover', 'contain', 'tile', 'centre'] as const) {
            for (const asked of [{ through: 1, veil: 0, dim: 0 }, { through: 0.9, veil: 0.1, dim: 0 }, { through: 0.4, veil: 0.7, dim: 0.6 }]) {
              const parts = partsOf({ width, height: 860 });
              const placed: Placed = { x: 0.3, y: 0.8, zoom: 1.4, fit };
              const covers = coversFor(measured, SIZE, placed, parts, theme, dark, asked);
              expect(covers.contrast).toBeGreaterThanOrEqual(7);
              // Every point of the picture that shows there, not only the ones the measure kept.
              const { left, top, scale } = laidOut(SIZE, parts.view, placed);
              const wrapped = (value: number, whole: number): number => (fit === 'tile' ? ((value % whole) + whole) % whole : value);
              const pointAt = (x: number, y: number): Rgb => {
                const [px, py] = [Math.floor(wrapped((x - left) / scale, SIZE.width)), Math.floor(wrapped((y - top) / scale, SIZE.height))];
                if (px < 0 || py < 0 || px >= SIZE.width || py >= SIZE.height) return measured.middle;
                const from = (py * SIZE.width + px) * 4;
                return [pixels[from]!, pixels[from + 1]!, pixels[from + 2]!];
              };
              const check = (region: Region, backs: (point: Rgb) => Rgb[]): void => {
                const checked = new Set<number>();
                for (let y = region.y; y < region.y + region.height; y += 13) {
                  for (let x = region.x; x < region.x + region.width; x += 13) {
                    const bare = pointAt(x, y);
                    // The same colour again says nothing new.
                    const colourAt = ((bare[0] * 256 + bare[1]) * 256 + bare[2]) | 0;
                    if (checked.has(colourAt)) continue;
                    checked.add(colourAt);
                    const point = mix(theme.veil, mix([0, 0, 0], bare, asked.dim), asked.veil);
                    for (const back of backs(point)) for (const [ink, colour] of Object.entries(covers.inks)) if (contrast(colour, back) < READABLE - 0.02) throw new Error(`${ink} at ${String(width)}, ${fit}, asked ${JSON.stringify(asked)}: ${String(contrast(colour, back))}`);
                  }
                }
              };
              const lifted = (paper: Rgb): Rgb => mix(theme.lift.colour, paper, theme.lift.share);
              for (const region of parts.frame) {
                check(region, (point) => {
                  const frame = mix(theme.frame, point, covers.window);
                  return [frame, lifted(frame)];
                });
              }
              check(parts.plates, (point) => {
                const [page, plate] = [mix(theme.page, point, covers.window), mix(theme.plate, point, covers.plate)];
                const shaded = (paper: Rgb, by: Theme['shade'] = theme.shade): Rgb => mix(by.colour, paper, by.share);
                return [page, shaded(page), lifted(page), shaded(lifted(page), theme.well), plate, shaded(plate)];
              });
            }
          }
        }
      });
    }
  }

  it('a picture that suits the theme is hardly covered; one that does not is covered as far as it takes', () => {
    const cover = (paint: (x: number, y: number) => Rgb, dark: boolean): number => {
      const covers = coversFor(extremesOf(picture(64, 40, paint), 64, 40), { width: 64, height: 40 }, { x: 0.5, y: 0.5, zoom: 1, fit: 'cover' }, partsOf({ width: 1000, height: 860 }), THEMES[dark ? 'dark' : 'light'], dark, { through: 1, veil: 0, dim: 0 });
      expect(covers.plate).toBeGreaterThanOrEqual(LEAST);
      return covers.window;
    };
    expect(cover(() => [255, 255, 255], false)).toBe(LEAST);
    expect(cover(() => [10, 12, 20], true)).toBe(LEAST);
    expect(cover(() => [0, 0, 0], false)).toBeGreaterThan(0.6);
    expect(cover(() => [255, 255, 255], true)).toBeGreaterThan(0.6);
  });

  it('all the way to the most that shows, more is seen of the picture; past it nothing changes', () => {
    for (const [name, paint] of Object.entries(PICTURES)) {
      const measured = extremesOf(picture(64, 40, paint), 64, 40);
      for (const dark of [false, true]) {
        const at = (through: number) => coversFor(measured, { width: 64, height: 40 }, { x: 0.5, y: 0.5, zoom: 1, fit: 'cover' }, partsOf({ width: 1000, height: 860 }), THEMES[dark ? 'dark' : 'light'], dark, { through, veil: 0, dim: 0 });
        const { most } = at(1);
        const papers = [0, 0.2, 0.4, 0.6, 0.8, 1].map((share) => at(share * most)).map(({ window, plate }) => window + plate);
        for (const [step, paper] of papers.entries()) if (step > 0) expect(paper, `${name}, ${dark ? 'dark' : 'light'}, step ${String(step)}`).toBeLessThan(papers[step - 1]!);
        expect(at(1).window).toBeCloseTo(at(most).window, 10);
        expect(at(1).plate).toBeCloseTo(at(most).plate, 10);
      }
    }
  });

  it('a plate may stand anywhere beside the rail, however wide the window: its paper is the same wherever it is', () => {
    for (const width of [480, 1000, 1600, 2560]) {
      const { plates } = partsOf({ width, height: 860 });
      expect([plates.x, plates.x + plates.width]).toEqual([width >= 640 ? 64 : 0, width]);
    }
  });

  it('only what is behind a part counts: dark at the bottom of the picture does not cover the title bar', () => {
    const measured = extremesOf(picture(100, 100, (_x, y) => (y < 50 ? [250, 250, 250] : [0, 0, 0])), 100, 100);
    const view = { width: 1000, height: 1000 };
    const top = behind(measured, { width: 100, height: 100 }, view, { x: 0, y: 0, zoom: 1, fit: 'cover' }, { x: 0, y: 0, width: 1000, height: 78 }, false);
    expect(coverFor(top, [244, 246, 250], false)).toBe(0);
    const bottom = behind(measured, { width: 100, height: 100 }, view, { x: 0, y: 0, zoom: 1, fit: 'cover' }, { x: 0, y: 900, width: 1000, height: 78 }, false);
    expect(coverFor(bottom, [244, 246, 250], false)).toBeGreaterThan(0.6);
  });

  it('where a picture lies: filling the window, enlarged and moved, whole inside it, at its own size', () => {
    const [picture, view] = [{ width: 200, height: 100 }, { width: 100, height: 100 }];
    expect(laidOut(picture, view, { x: 0, y: 0, zoom: 1, fit: 'cover' })).toEqual({ left: -0, top: 0, scale: 1 });
    expect(laidOut(picture, view, { x: 1, y: 0.5, zoom: 2, fit: 'cover' })).toEqual({ left: -300, top: -50, scale: 2 });
    expect(laidOut(picture, view, { x: 1, y: 1, zoom: 2, fit: 'contain' })).toEqual({ left: 0, top: 25, scale: 0.5 });
    expect(laidOut(picture, view, { x: 1, y: 1, zoom: 2, fit: 'centre' })).toEqual({ left: -50, top: 0, scale: 1 });
  });

  it('around a picture that does not fill the window its own middle colour counts', () => {
    const measured = extremesOf(picture(100, 100, () => [250, 250, 250]), 100, 100);
    const size = { width: 100, height: 100 };
    const seen = (fit: Placed['fit']): number => behind({ ...measured, middle: [1, 2, 3] }, size, { width: 1000, height: 500 }, { x: 0.5, y: 0.5, zoom: 1, fit }, { x: 0, y: 0, width: 1000, height: 78 }, false).filter(([r]) => r === 1).length;
    expect([seen('cover'), seen('contain'), seen('tile'), seen('centre')]).toEqual([0, 1, 0, 1]);
  });

  it('solid when nothing is to show through, and never less than what still reads as a surface', () => {
    expect([0, 0.9, 1].map((through) => Math.round(asPaper({ through }) * 100) / 100)).toEqual([1, 0.48, LEAST]);
  });

  it('with its colours stronger or paler, the same places are the darkest and the lightest: it is not measured again', () => {
    const measured = extremesOf(new Uint8ClampedArray([200, 40, 40, 255, 40, 60, 220, 255]), 2, 1, 1, 1);
    expect(saturated(measured, 1)).toEqual(measured);
    const grey = saturated(measured, 0);
    // The lightness of each stays, as the filter keeps it; the colour goes.
    expect([...grey.dark]).toEqual([67, 67, 67]);
    expect([...grey.light]).toEqual([74, 74, 74]);
    expect([...saturated(measured, 1.5).light]).toEqual([255, 23, 23]);
  });

  it('colours as the styles write them', () => {
    expect(rgbOf('#2563eb')).toEqual([37, 99, 235]);
    expect(rgbOf(' rgb(18, 21, 28) ')).toEqual([18, 21, 28]);
    expect(rgbOf('color-mix(in srgb, red, blue)')).toBeUndefined();
  });
});
