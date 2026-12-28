/** Words over any picture can be read: a white one, a black one, noise, in both themes and at every width. */

import { describe, expect, it } from 'vitest';

import { atLeast } from '../../../../../limits.ts';
import { asPaper, behind, contrast, coversFor, coverFor, extremesOf, mix, laidOut, luminance, READABLE, rgbOf, saturated, type Asked, type Covers, type Placed, type Rgb, type Themes, type Tint } from './legible.ts';
import { CLOSE, THEMES } from './themes.ts';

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

const laid = ({ colour, share }: Tint, back: Rgb): Rgb => mix(colour, back, share);
/** The themes with the words' shadow taking so much of the ground. */
const shaded = (share: number): Themes => ({ light: { ...THEMES.light, close: { ...THEMES.light.close, share } }, dark: { ...THEMES.dark, close: { ...THEMES.dark.close, share } } });
const SHARP = shaded(CLOSE.sharp[4]);
const PLACED: Placed = { x: 0.5, y: 0.5, zoom: 1, fit: 'cover' };
const ALL: Asked = { through: 1, veil: 0, dim: 0 };
const VIEW = { width: 1000, height: 860 };
/** Dark land under a grey sky, as an old painting has them. */
const PAINTING = (x: number, y: number): Rgb => (y < 14 ? [150 + (x % 8) * 7, 150 + (x % 8) * 7, 150 + (x % 8) * 6] : [40 + (x % 5) * 12, 34 + (x % 5) * 10, 20 + (x % 5) * 5]);
const over = (paint: (x: number, y: number) => Rgb, dark: boolean, asked: Asked = ALL, themes: Themes = THEMES, view = VIEW) => coversFor(extremesOf(picture(64, 40, paint), 64, 40), { width: 64, height: 40 }, PLACED, view, themes, dark, asked);
/** As it was asked for, or with the paper the words need where that is more. */
const withPaper = (at: (through: number) => Covers, through: number): Covers => {
  const its = at(through);
  return its.window >= its.least ? its : at(1 - its.least);
};

describe('words over a picture', () => {
  it('shows as much of any picture as the slider says: all of it at 100 %, with or without a shadow', () => {
    for (const paint of [PAINTING, ...Object.values(PICTURES)])
      for (const dark of [false, true])
        for (const themes of [THEMES, SHARP]) {
          // Light words over a light picture are the one exception, below.
          if (dark && luminance(extremesOf(picture(64, 40, paint), 64, 40).middle) > 0.4) continue;
          for (const through of [0, 0.3, 0.9, 1]) expect(over(paint, dark, { ...ALL, through }, themes).window).toBeCloseTo(1 - through, 10);
        }
    expect(asPaper({ through: 1 })).toBe(0);
  });

  it('light words over a light picture keep the paper they need, and dimming it takes that away without a jump', () => {
    for (const paint of [(): Rgb => [255, 255, 255], (): Rgb => [226, 230, 240]]) for (const through of [0.9, 1]) expect(over(paint, true, { ...ALL, through }).contrast).toBeGreaterThanOrEqual(READABLE);
    const steps = Array.from({ length: 101 }, (_, step) => over(() => [255, 255, 255], true, { ...ALL, dim: step / 100 }).window);
    expect(steps.at(-1)).toBe(0);
    for (const [step, window] of steps.entries()) if (step > 0) expect(Math.abs(window - steps[step - 1]!), String(step)).toBeLessThan(0.08);
  });

  for (const [name, paint] of Object.entries(PICTURES)) {
    const pixels = picture(SIZE.width, SIZE.height, paint);
    const measured = extremesOf(pixels, SIZE.width, SIZE.height);
    for (const dark of [false, true]) {
      it(`${name}, ${dark ? 'dark' : 'light'}: with the paper they need every ink has 4.5 : 1 on every point behind it`, { timeout: atLeast(30_000) }, () => {
        for (const themes of [THEMES, SHARP]) {
          for (const width of [480, 1600]) {
            for (const fit of ['cover', 'contain', 'tile', 'centre'] as const) {
              for (const asked of [ALL, { through: 0.9, veil: 0.1, dim: 0 }, { through: 0.4, veil: 0.7, dim: 0.6 }, { through: 0.2, veil: 0, dim: 0 }]) {
                const view = { width, height: 860 };
                const placed: Placed = { x: 0.3, y: 0.8, zoom: 1.4, fit };
                const covers = withPaper((through) => coversFor(measured, SIZE, placed, view, themes, dark, { ...asked, through }), asked.through);
                const theme = themes[covers.dark ? 'dark' : 'light'];
                expect(covers.contrast).toBeGreaterThanOrEqual(6);
                // Every point of the picture that shows, not only the ones the measure kept.
                const { left, top, scale } = laidOut(SIZE, view, placed);
                const wrapped = (value: number, whole: number): number => (fit === 'tile' ? ((value % whole) + whole) % whole : value);
                const checked = new Set<number>();
                for (let y = 0; y < view.height; y += 13) {
                  for (let x = 0; x < view.width; x += 13) {
                    const [px, py] = [Math.floor(wrapped((x - left) / scale, SIZE.width)), Math.floor(wrapped((y - top) / scale, SIZE.height))];
                    const from = (py * SIZE.width + px) * 4;
                    const bare: Rgb = px < 0 || py < 0 || px >= SIZE.width || py >= SIZE.height ? measured.middle : [pixels[from]!, pixels[from + 1]!, pixels[from + 2]!];
                    // The same colour again says nothing new.
                    const colourAt = ((bare[0] * 256 + bare[1]) * 256 + bare[2]) | 0;
                    if (checked.has(colourAt)) continue;
                    checked.add(colourAt);
                    const page = mix(theme.page, mix(theme.veil, mix([0, 0, 0], bare, asked.dim), asked.veil), covers.window);
                    const box = laid(theme.lift, page);
                    for (const ground of [page, box, laid(theme.shade, page), laid(theme.shade, box), laid(theme.well, box)]) {
                      const back = laid(theme.close, ground);
                      for (const [ink, colour] of Object.entries({ ...covers.inks, fg: theme.strongest })) if (contrast(colour, back) < READABLE - 0.02) throw new Error(`${ink} at ${String(width)}, ${fit}, asked ${JSON.stringify(asked)}: ${String(contrast(colour, back))}`);
                    }
                  }
                }
              }
            }
          }
        }
      });
    }
  }

  it('in the light theme a dark picture takes light words, the same as in the dark one; a light picture keeps dark words', () => {
    for (const paint of [PAINTING, (): Rgb => [0, 0, 0]]) {
      const [light, dark] = [over(paint, false), over(paint, true)];
      expect(light).toEqual(dark);
      expect(light.dark).toBe(true);
    }
    expect(over(() => [226, 230, 240], false).dark).toBe(false);
    // Little of it asked for: the light paper carries dark words by itself.
    expect(over(PAINTING, false, { ...ALL, through: 0.1 })).toMatchObject({ dark: false });
  });

  it('which words it takes does not change with their shadow', () => {
    // Hazy ones: no black, some light in them, darkish as a whole.
    const hazy = [30, 60, 100].flatMap((low) => [150, 200, 255].map((high) => (x: number, y: number): Rgb => ((x + y) % 6 === 0 ? [high, high, high] : [low + (x % 4) * 14, low + (x % 4) * 14, low + (x % 4) * 14])));
    for (const paint of [PAINTING, ...hazy, ...Object.values(PICTURES).filter((_, at) => at !== 2)]) {
      for (const through of [0.4, 0.7, 0.9, 1]) {
        for (const shares of [CLOSE.plain, CLOSE.sharp]) {
          const its = shares.map((share) => over(paint, false, { ...ALL, through }, shaded(share)));
          expect(new Set(its.map(({ dark }) => dark)).size, `${paint.toString()} ${String(through)}`).toBe(1);
        }
      }
    }
  });

  it('a state keeps its colour: in the words as far as they are read, in what is drawn of it more', () => {
    const colour = (rgb: Rgb): number => Math.max(...rgb) - Math.min(...rgb);
    for (const paint of [PAINTING, ...Object.values(PICTURES)]) {
      for (const dark of [false, true]) {
        const its = over(paint, dark);
        for (const name of ['accent', 'wait', 'ok', 'bad'] as const) {
          expect(colour(its.inks[name]!), `${name}, words`).toBeGreaterThan(25);
          expect(colour(its.marks[name]!), `${name}, drawn`).toBeGreaterThan(75);
        }
      }
    }
  });

  it('a picture that decides alone does so by itself: in either theme, and however much of it shows', () => {
    const alone = (grey: number, dark: boolean, asked: Partial<Asked> = {}) => coversFor(extremesOf(picture(64, 40, () => [grey, grey, grey]), 64, 40), { width: 64, height: 40 }, PLACED, VIEW, THEMES, dark, { ...ALL, ...asked }, true);
    for (const front of [true, false]) {
      for (const through of [0, 0.1, 0.3, 0.6, 1]) {
        expect([alone(40, front, { through }).dark, alone(200, front, { through }).dark], `${String(front)} ${String(through)}`).toEqual([true, false]);
        // At 100 % nothing lies over either of them.
        if (through === 1) expect([alone(40, front).window, alone(200, front).window]).toEqual([0, 0]);
      }
    }
    // A sheet of the theme's own tone goes with it; dimmed far enough a light picture is a dark one.
    expect([alone(40, false, { veil: 0.7 }).dark, alone(200, true, { veil: 0.7 }).dark]).toEqual([true, false]);
    expect(alone(130, false, { dim: 0.6 }).dark).toBe(true);
  });
  it('past that the words are the ones that read better on the picture as a whole', () => {
    for (let grey = 10; grey <= 245; grey += 5) {
      const its = over(() => [grey, grey, grey], false);
      const [light, dark] = [THEMES.dark, THEMES.light].map(({ strongest }) => contrast(strongest, [grey, grey, grey]));
      expect(its.dark, String(grey)).toBe(light! > dark!);
      expect(its.contrast, String(grey)).toBeGreaterThan(3.9);
    }
  });

  it('which words it takes does not change with the size of the window', () => {
    for (const paint of [PAINTING, ...Object.values(PICTURES)]) {
      for (const through of [0.1, 0.25, 0.4, 0.7, 1]) {
        const its = [380, 640, 1000, 1600, 2560].flatMap((width) => [520, 860, 1400].map((height) => over(paint, false, { ...ALL, through }, THEMES, { width, height }).dark));
        expect(new Set(its).size, String(through)).toBe(1);
      }
    }
  });

  it('from one end of the slider to the other the words turn light at most once, and stay so', () => {
    for (const [name, paint] of Object.entries({ ...PICTURES, painting: PAINTING })) {
      const steps = Array.from({ length: 21 }, (_, step) => over(paint, false, { ...ALL, through: step / 20 }).dark);
      expect(steps.filter((dark, step) => step > 0 && dark !== steps[step - 1]).length, name).toBeLessThanOrEqual(1);
    }
  });

  it('only what is behind a part counts: dark at the bottom of the picture does not cover the title bar', () => {
    const measured = extremesOf(picture(100, 100, (_x, y) => (y < 50 ? [250, 250, 250] : [0, 0, 0])), 100, 100);
    const view = { width: 1000, height: 1000 };
    const top = behind(measured, { width: 100, height: 100 }, view, { x: 0, y: 0, zoom: 1, fit: 'cover' }, { x: 0, y: 0, width: 1000, height: 78 }, false);
    expect(coverFor(top, THEMES.light, false)).toBe(0);
    const bottom = behind(measured, { width: 100, height: 100 }, view, { x: 0, y: 0, zoom: 1, fit: 'cover' }, { x: 0, y: 900, width: 1000, height: 78 }, false);
    expect(coverFor(bottom, THEMES.light, false)).toBeGreaterThan(0.6);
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
