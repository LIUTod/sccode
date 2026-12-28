/**
 * Words over a picture (设置 → 外观 → 背景): how much of the theme's own paper has to lie over a background for the words
 * on it to be read. The picture is measured once, coarsely: the darkest and the lightest point of each cell of a grid.
 * The frame and the page have a paper each, of one strength, so that the picture is seen through all of the window
 * alike; on a new session's page, where it is bare, what is written in or pressed has a plate. From the measure, for
 * the window's size and the picture's place in it, the window and the plate each get the least cover that keeps what is
 * behind them on the safe side; the inks are then set against the worst of it. Plain arithmetic on numbers handed in, so it is tested without a window;
 * `wall.ts` draws with it.
 */

export type Rgb = readonly [number, number, number];

/** The contrast words must have (WCAG AA for text). */
export const READABLE = 4.5;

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

/** How light what lies behind words must at least be in the light theme, and at most in the dark one: there the inks keep near their own colours. */
const LIGHT_AT_LEAST = 0.55;
const DARK_AT_MOST = 0.058;

/** The least share of paper over these points that brings every one of them to the safe side; whole hundredths. */
export function coverFor(points: readonly Rgb[], paper: Rgb, dark: boolean): number {
  const safe = (point: Rgb, share: number): boolean => (dark ? luminance(mix(paper, point, share)) <= DARK_AT_MOST : luminance(mix(paper, point, share)) >= LIGHT_AT_LEAST);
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

/** The window's papers and inks in each theme (`app.css`): what covers a picture, and what is written on it. */
export interface Theme {
  /** The frame's paper (title bar, sessions, tools, rail), and that of a plate (`--mat-sheet`). */
  readonly frame: Rgb;
  readonly plate: Rgb;
  /** The page's (`--mat-page`). */
  readonly page: Rgb;
  /** Laid over the frame's by the tab in front and the tools under it, so that they are one, and over the page's by a box and an input (`--lift`). */
  readonly lift: { readonly colour: Rgb; readonly share: number };
  /** The tone of the thin sheet over the picture. */
  readonly veil: Rgb;
  /** Laid over the page or a plate by what is quiet there (a bubble), and by a well in a box (`--sunk`). */
  readonly shade: { readonly colour: Rgb; readonly share: number };
  readonly well: { readonly colour: Rgb; readonly share: number };
  readonly strongest: Rgb;
  readonly inks: Readonly<Record<string, Rgb>>;
}

/** The parts of the window words stand on, in its own points. */
export interface Parts {
  readonly view: Size;
  readonly frame: readonly Region[];
  readonly plates: Region;
}

/**
 * Where words stand in a window of this size: the title bar, the sessions' row, the tools and the rail; and everywhere
 * under the sessions' row, for what stands there moves with the window's size, with what is docked beside it and with
 * what is open, and the paper stays as it is meanwhile.
 */
export function partsOf(view: Size): Parts {
  const rail = view.width >= 640 ? 64 : 0;
  const page = view.width - rail;
  return {
    view,
    frame: [{ x: 0, y: 0, width: view.width, height: 78 + 52 }, ...(rail === 0 ? [] : [{ x: 0, y: 78, width: rail, height: Math.max(1, view.height - 78) }])],
    plates: { x: rail, y: 78, width: page, height: Math.max(1, view.height - 78) },
  };
}

/** How much paper lies over a background in each part, and the inks that go with it. */
export interface Covers {
  /** Over all of the window: the frame, and everything on a page. */
  readonly window: number;
  readonly plate: number;
  readonly inks: Readonly<Record<string, Rgb>>;
  /** What the running text has at the worst place of the page or a plate, against what it must have. */
  readonly contrast: number;
  /** The least cover words need, and whether that is more than the person asked for. */
  readonly needed: number;
  /** As much of what is asked for (`Asked.through`) as shows: past it the words need their paper, and nothing changes any more. */
  readonly most: number;
}

/** With less paper than this a surface no longer reads as one, whatever lies behind it. */
export const LEAST = 0.42;
const BLACK: Rgb = [0, 0, 0];

/** What the person set: how much shows through the window's papers, and what lies over the whole picture (`prefs.ts`, `Backing`). */
export interface Asked {
  readonly through: number;
  readonly veil: number;
  readonly dim: number;
}

/** The paper as it is asked for, whatever the picture is. */
export const asPaper = ({ through }: Pick<Asked, 'through'>): number => Math.max(LEAST, 1 - through * (1 - LEAST));

export function coversFor(measured: Extremes, picture: Size, placed: Placed, parts: Parts, theme: Theme, dark: boolean, asked: Asked): Covers {
  const points = (region: Region): Rgb[] => behind(measured, picture, parts.view, placed, region, dark).map((point) => mix(theme.veil, mix(BLACK, point, asked.dim), asked.veil));
  const [frameBehind, pageBehind] = [parts.frame.flatMap(points), points(parts.plates)];
  // Worked out on the page's paper, where there is text to read; the frame takes the same.
  const need = { window: coverFor([...frameBehind, ...pageBehind], theme.page, dark), plate: coverFor(pageBehind, theme.plate, dark) };
  const paper = asPaper(asked);
  const [window, plate] = [Math.max(paper, need.window), Math.max(paper, need.plate)];
  const onFrame = frameBehind.map((point) => mix(theme.frame, point, window));
  const onPage = pageBehind.map((point) => mix(theme.page, point, window));
  const onPlate = pageBehind.map((point) => mix(theme.plate, point, plate));
  const over = ({ colour, share }: Theme['shade'], backs: readonly Rgb[]): Rgb[] => backs.map((back) => mix(colour, back, share));
  const onBox = over(theme.lift, onPage);
  const backs = [...onFrame, ...over(theme.lift, onFrame), ...onPage, ...over(theme.shade, onPage), ...onBox, ...over(theme.well, onBox), ...onPlate, ...over(theme.shade, onPlate)];
  let [darkest, lightest] = [1, 0];
  for (const back of backs) {
    const light = luminance(back);
    darkest = Math.min(darkest, light);
    lightest = Math.max(lightest, light);
  }
  const inks = Object.fromEntries(Object.entries(theme.inks).map(([name, ink]) => [name, inkOn(ink, theme.strongest, [darkest, lightest])]));
  return {
    window,
    plate,
    inks,
    contrast: contrast(theme.strongest, worstOf([...onPage, ...onPlate], theme.strongest)),
    needed: Math.max(need.window, need.plate),
    most: Math.min(1, (1 - Math.min(need.window, need.plate)) / (1 - LEAST)),
  };
}
