/**
 * Words over a picture (设置 → 外观 → 壁纸): how much of a theme's own paper has to lie over it for the words on it to be
 * read. The picture is measured once, coarsely: the darkest and the lightest point of each cell of a grid. One sheet
 * lies over all of it, of one strength, under every part of the window, so that nothing shows a seam. How strong it is
 * the person says, down to none, but for light words over a light picture; for more contrast there are the shade, the dimming, the blur and the words' own
 * shadow, each of them a setting. The measure says whether the words are dark or light, and sets the inks. Plain
 * arithmetic on numbers handed in, so it is tested without a window; `wall.ts` draws with it.
 */

export type Rgb = readonly [number, number, number];

/** The contrast words must have (WCAG AA for text), and what is drawn: a dot, an edge. */
export const READABLE = 4.5;
const SEEN = 3;

const channel = (value: number): number => {
  const share = value / 255;
  return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
};
export const luminance = ([r, g, b]: Rgb): number => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
export function contrast(a: Rgb, b: Rgb): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y) as [number, number];
  return (high + 0.05) / (low + 0.05);
}
/** `over` lying on `under` with the given share. */
export const mix = (over: Rgb, under: Rgb, share: number): Rgb => [over[0] * share + under[0] * (1 - share), over[1] * share + under[1] * (1 - share), over[2] * share + under[2] * (1 - share)];

/** A colour laid over what is there, by a share of it. */
export interface Tint {
  readonly colour: Rgb;
  readonly share: number;
}
const laid = ({ colour, share }: Tint, back: Rgb): Rgb => mix(colour, back, share);

/** The darkest and the lightest point in each cell, row by row, three bytes a point. */
export interface Extremes {
  readonly cols: number;
  readonly rows: number;
  readonly dark: Uint8Array;
  readonly light: Uint8Array;
  /** The colour of all of it together: what is around a picture that does not fill the window. */
  readonly middle: Rgb;
}

/** Measures a picture's points (RGBA, as a canvas gives them). */
export function extremesOf(pixels: Uint8ClampedArray, width: number, height: number, cols = 48, rows = 30): Extremes {
  const dark = new Uint8Array(cols * rows * 3);
  const light = new Uint8Array(cols * rows * 3);
  // Compared by the usual quick weights; the luminance proper is worked out only for the points kept.
  const lowest = new Float32Array(cols * rows).fill(Infinity);
  const highest = new Float32Array(cols * rows).fill(-Infinity);
  const sum = [0, 0, 0];
  for (let y = 0; y < height; y += 1) {
    const row = Math.min(rows - 1, Math.floor((y * rows) / height));
    for (let x = 0; x < width; x += 1) {
      const from = (y * width + x) * 4;
      const r = pixels[from]!;
      const g = pixels[from + 1]!;
      const b = pixels[from + 2]!;
      const weight = r * r * 0.2126 + g * g * 0.7152 + b * b * 0.0722;
      sum[0]! += r;
      sum[1]! += g;
      sum[2]! += b;
      const cell = row * cols + Math.min(cols - 1, Math.floor((x * cols) / width));
      if (weight < lowest[cell]!) {
        lowest[cell] = weight;
        dark.set([r, g, b], cell * 3);
      }
      if (weight > highest[cell]!) {
        highest[cell] = weight;
        light.set([r, g, b], cell * 3);
      }
    }
  }
  const all = Math.max(1, width * height);
  return { cols, rows, dark, light, middle: [sum[0]! / all, sum[1]! / all, sum[2]! / all] };
}

/**
 * The same with the picture's colours made stronger or paler, as the filter does it. That keeps a colour's lightness,
 * so what was darkest and lightest in a place stays so, and nothing has to be measured again.
 */
export function saturated(from: Extremes, by: number): Extremes {
  const [wr, wg, wb] = [0.213, 0.715, 0.072];
  const of = (r: number, g: number, b: number): Rgb => {
    const grey = (wr * r + wg * g + wb * b) * (1 - by);
    return [r, g, b].map((one) => Math.max(0, Math.min(255, grey + one * by))) as unknown as Rgb;
  };
  const all = (points: Uint8Array): Uint8Array => {
    const made = new Uint8Array(points.length);
    for (let at = 0; at < points.length; at += 3) made.set(of(points[at]!, points[at + 1]!, points[at + 2]!).map(Math.round), at);
    return made;
  };
  return { ...from, dark: all(from.dark), light: all(from.light), middle: of(...from.middle) };
}

export interface Size {
  readonly width: number;
  readonly height: number;
}
export interface Region extends Size {
  readonly x: number;
  readonly y: number;
}
/** Where a picture lies in the window: filling it, `zoom` times larger, the part shown chosen by shares (0–1) of what is left over; or in one of the other ways, in the middle. */
export interface Placed {
  readonly x: number;
  readonly y: number;
  readonly zoom: number;
  readonly fit: 'cover' | 'contain' | 'tile' | 'centre';
}

/** Its left upper corner in the window, and how large one of its points is there. */
export function laidOut(picture: Size, view: Size, { x, y, zoom, fit }: Placed): { readonly left: number; readonly top: number; readonly scale: number } {
  const [wide, high] = [view.width / picture.width, view.height / picture.height];
  const scale = fit === 'cover' ? Math.max(wide, high) * zoom : fit === 'contain' ? Math.min(wide, high) : 1;
  const [atX, atY] = fit === 'cover' ? [x, y] : [0.5, 0.5];
  return { left: (view.width - picture.width * scale) * atX, top: (view.height - picture.height * scale) * atY, scale };
}

/** The cells of the grid from one point of the picture to another, along one side; `past`: some of it is beyond the picture. */
function cellsFrom(from: number, to: number, whole: number, count: number, tiled: boolean): { readonly cells: readonly number[]; readonly past: boolean } {
  const cellAt = (value: number): number => Math.floor((value / whole) * count);
  if (tiled) {
    const first = cellAt(from);
    return { cells: Array.from({ length: Math.min(count, cellAt(to) - first + 1) }, (_, at) => (((first + at) % count) + count) % count), past: false };
  }
  if (to < 0 || from > whole) return { cells: [], past: true };
  const inside = (cell: number): number => Math.max(0, Math.min(count - 1, cell));
  const first = inside(cellAt(from));
  return { cells: Array.from({ length: inside(cellAt(to)) - first + 1 }, (_, at) => first + at), past: from < -0.5 || to > whole + 0.5 };
}

/** The points that matter behind a region of the window: in the light theme the darkest of each cell there, in the dark theme the lightest. */
export function behind(measured: Extremes, picture: Size, view: Size, placed: Placed, region: Region, dark: boolean): Rgb[] {
  const { left, top, scale } = laidOut(picture, view, placed);
  const tiled = placed.fit === 'tile';
  const across = cellsFrom((region.x - left) / scale, (region.x + region.width - left) / scale, picture.width, measured.cols, tiled);
  const down = cellsFrom((region.y - top) / scale, (region.y + region.height - top) / scale, picture.height, measured.rows, tiled);
  const points = dark ? measured.light : measured.dark;
  const found: Rgb[] = across.past || down.past ? [measured.middle] : [];
  for (const row of down.cells) {
    for (const col of across.cells) {
      const at = (row * measured.cols + col) * 3;
      found.push([points[at]!, points[at + 1]!, points[at + 2]!]);
    }
  }
  return found;
}

/** How light what is right beside the strokes must at least be under dark words, and at most under light ones. */
const LIGHT_AT_LEAST = 0.42;
const DARK_AT_MOST = 0.08;
/** From here on light paper carries dark words with ease; a dark picture is not washed out further than that for them. */
const LIGHT_WITH_EASE = 0.6;

/** The least share of the theme's paper over these points that brings every one of them to the safe side; whole hundredths. */
export function coverFor(points: readonly Rgb[], { page, close }: Pick<Theme, 'page' | 'close'>, dark: boolean, least = LIGHT_AT_LEAST): number {
  const light = (point: Rgb, share: number): number => luminance(laid(close, mix(page, point, share)));
  const safe = (point: Rgb, share: number): boolean => (dark ? light(point, share) <= DARK_AT_MOST : light(point, share) >= least);
  let cover = 0;
  for (const point of points) while (cover < 100 && !safe(point, cover / 100)) cover += 1;
  return cover / 100;
}

/**
 * The ink moved towards the strongest one only as far as it takes to be read on all of these, given as the darkest and
 * the lightest luminance among them: what `coverFor` lets through is so narrow a band that nothing between is worse.
 */
export function inkOn(ink: Rgb, strongest: Rgb, [darkest, lightest]: readonly [number, number], ratio = READABLE): Rgb {
  const reads = (light: number, back: number): boolean => (Math.max(light, back) + 0.05) / (Math.min(light, back) + 0.05) >= ratio;
  for (let share = 0; share < 1; share += 0.02) {
    const tried = mix(strongest, ink, share);
    const light = luminance(tried);
    if (reads(light, darkest) && reads(light, lightest)) return tried;
  }
  return strongest;
}

/** Of these, the one words would read worst on. */
export const worstOf = (backs: readonly Rgb[], ink: Rgb): Rgb => backs.reduce((worst, back) => (contrast(ink, back) < contrast(ink, worst) ? back : worst));

/** `#rrggbb`, or `rgb(…)` as a style gives it, as numbers; undefined when it is neither. */
export function rgbOf(text: string): Rgb | undefined {
  const hex = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(text.trim());
  if (hex !== null) return [parseInt(hex[1]!, 16), parseInt(hex[2]!, 16), parseInt(hex[3]!, 16)];
  const numbers = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/.exec(text.trim());
  return numbers === null ? undefined : [Number(numbers[1]), Number(numbers[2]), Number(numbers[3])];
}
export const cssOf = (rgb: Rgb): string => `rgb(${rgb.map((value) => String(Math.round(value))).join(' ')})`;

/** The window's paper and inks in each theme (`app.css`): what covers a picture, and what is written on it. */
export interface Theme {
  /** The page's (`--mat-page`): over a picture it is the one sheet under all of the window. */
  readonly page: Rgb;
  /** Laid over it by the tab in front, the tools under it, a box and an input (`--lift`). */
  readonly lift: Tint;
  /** The tone of the thin sheet over the picture. */
  readonly veil: Rgb;
  /** Laid over it by what is quiet there (a bubble), and by a well in a box (`--sunk`). */
  readonly shade: Tint;
  readonly well: Tint;
  /** The words' shadow (`--close`), when one is chosen: its colour, and what it takes of the ground right beside a stroke; 0: none. */
  readonly close: Tint;
  readonly strongest: Rgb;
  readonly inks: Readonly<Record<string, Rgb>>;
}
export type Themes = Readonly<Record<'light' | 'dark', Theme>>;

/** The sheet over a picture, and the inks that go with it. */
export interface Covers {
  /** How strong the sheet is: one for all of the window, from edge to edge. */
  readonly window: number;
  /** The words are light. */
  readonly dark: boolean;
  readonly inks: Readonly<Record<string, Rgb>>;
  /** The states' colours for what is drawn and not read: a dot, an edge. */
  readonly marks: Readonly<Record<string, Rgb>>;
  /** What the running text has at the worst place. */
  readonly contrast: number;
  /** The paper with which every word is read. The sheet is what the person set, also below this; the inks are made as for no less. */
  readonly least: number;
}

/** From here on light words are lost on a picture that is as light as this as a whole. */
const LIGHT_ABOVE = 0.4;
const BLACK: Rgb = [0, 0, 0];
const WHITE: Rgb = [255, 255, 255];

/** What the person set: how much shows through the sheet, and what lies over the whole picture (`prefs.ts`, `Backing`). */
export interface Asked {
  readonly through: number;
  readonly veil: number;
  readonly dim: number;
}

/** The sheet is what the picture is not to show: at 100 % there is none, whatever the picture is. */
export const asPaper = ({ through }: Pick<Asked, 'through'>): number => 1 - through;

/** The picture's points as they lie under the sheet. */
const under = (point: Rgb, { veil }: Theme, asked: Asked): Rgb => mix(veil, mix(BLACK, point, asked.dim), asked.veil);

/** With words of one kind. */
function coversOf(measured: Extremes, picture: Size, placed: Placed, view: Size, theme: Theme, dark: boolean, asked: Asked): Covers {
  const points = behind(measured, picture, view, placed, { x: 0, y: 0, ...view }, dark).map((point) => under(point, theme, asked));
  const least = coverFor(points, theme, dark);
  // Light words on a light picture are not there at all, nor is the slider that would bring them back: these keep their paper.
  const lost = dark ? Math.min(1, Math.max(0, (luminance(under(measured.middle, theme, asked)) - LIGHT_ABOVE) / 0.2)) : 0;
  const window = Math.max(asPaper(asked), least * lost);
  // Made for a ground with less, all of them would end up as white or black as the words, and no state had its colour left.
  const pages = points.map((point) => mix(theme.page, point, Math.max(window, least)));
  const boxes = pages.map((back) => laid(theme.lift, back));
  const all = [...pages, ...boxes, ...[...pages, ...boxes].map((back) => laid(theme.shade, back)), ...boxes.map((back) => laid(theme.well, back))];
  let [darkest, lightest] = [1, 0];
  for (const back of all) {
    const light = luminance(laid(theme.close, back));
    darkest = Math.min(darkest, light);
    lightest = Math.max(lightest, light);
  }
  // A state's colour goes towards white itself, and has more of its hue left there than on the way to the words' own.
  const states = Object.entries(theme.inks).filter(([name]) => !name.startsWith('fg'));
  const [quiet, far] = [Object.entries(theme.inks).filter(([name]) => name.startsWith('fg')), dark ? WHITE : theme.strongest];
  const set = (inks: readonly (readonly [string, Rgb])[], towards: Rgb, ratio = READABLE) => Object.fromEntries(inks.map(([name, ink]) => [name, inkOn(ink, towards, [darkest, lightest], ratio)]));
  const inks = { ...set(quiet, theme.strongest), ...set(states, far) };
  const read = points.map((point) => laid(theme.close, mix(theme.page, point, window)));
  return { window, dark, inks, marks: set(states, far, SEEN), contrast: contrast(theme.strongest, worstOf(read, theme.strongest)), least };
}

/** The darkest points of all of the picture, as they lie under the sheet. */
function everywhere({ dark: from }: Extremes, theme: Theme, asked: Asked): Rgb[] {
  return Array.from({ length: from.length / 3 }, (_, at) => under([from[at * 3]!, from[at * 3 + 1]!, from[at * 3 + 2]!], theme, asked));
}

/**
 * The sheet and the words over a picture, in one of the themes. The dark one always has light words. In the light one
 * they are dark on light paper as long as that carries them with ease; past that they are the ones that read better on
 * the picture. It is a matter of the picture and of what is asked, not of the window: it stays while the window's size
 * changes, and whatever shadow is chosen for the words. `alone`: the picture decides by itself, whichever theme is in
 * front and however much of it is let through.
 */
export function coversFor(measured: Extremes, picture: Size, placed: Placed, view: Size, themes: Themes, dark: boolean, asked: Asked, alone = false): Covers {
  if (alone) {
    const own = under(measured.middle, themes.light, { ...asked, veil: 0 });
    const light = contrast(themes.dark.strongest, own) > contrast(themes.light.strongest, own);
    return coversOf(measured, picture, placed, view, themes[light ? 'dark' : 'light'], light, asked);
  }
  const its = coversOf(measured, picture, placed, view, themes[dark ? 'dark' : 'light'], dark, asked);
  const middle = under(measured.middle, themes.light, asked);
  if (dark || contrast(themes.light.strongest, middle) >= contrast(themes.dark.strongest, middle)) return its;
  const bare = { page: themes.light.page, close: { ...themes.light.close, share: 0 } };
  const clear = coverFor(everywhere(measured, themes.light, asked), bare, false, LIGHT_WITH_EASE);
  return asPaper(asked) >= clear ? its : coversOf(measured, picture, placed, view, themes.dark, true, asked);
}
