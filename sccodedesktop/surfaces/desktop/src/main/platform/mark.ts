/**
 * The wordmark's mark drawn by code: the tray's icon, the number over the taskbar's
 * button and the app's icon (`scripts/icons.mjs`) are painted from it at whatever size is asked for, so each is sharp at
 * every scale. A shape is the signed distance to its edge, in the mark's own 20-unit grid; a pixel is covered as far as
 * its middle is inside. No system's drawing is used, so the pictures are the same everywhere and can be tested.
 */

import { crc32, deflateSync } from 'node:zlib';

/** How far a point is from a shape's edge, in grid units: negative inside. */
export type Shape = (x: number, y: number) => number;
/** Red, green, blue 0–255, and opacity 0–1. */
export type Ink = readonly [number, number, number, number];
export interface Layer {
  readonly shape: Shape;
  readonly ink: Ink | ((x: number, y: number) => Ink);
  /** Takes away what is under it instead of painting. */
  readonly cut?: boolean;
}
export interface Picture {
  readonly width: number;
  readonly height: number;
  /** Straight (not premultiplied) RGBA, eight bits each. */
  readonly rgba: Buffer;
}

export const GRID = 20;

export const disc = (cx: number, cy: number, radius: number): Shape => (x, y) => Math.hypot(x - cx, y - cy) - radius;
export const segment = (ax: number, ay: number, bx: number, by: number, stroke: number): Shape => (x, y) => {
  const along = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2)));
  return Math.hypot(x - ax - along * (bx - ax), y - ay - along * (by - ay)) - stroke / 2;
};
/** Part of a circle, from one angle on by `sweep` (degrees, clockwise from the right as the screen shows them), its ends round. */
export const arc = (cx: number, cy: number, radius: number, from: number, sweep: number, stroke: number): Shape => (x, y) => {
  const turn = (((Math.atan2(y - cy, x - cx) * 180) / Math.PI - from) % 360 + 360) % 360;
  if (turn <= sweep) return Math.abs(Math.hypot(x - cx, y - cy) - radius) - stroke / 2;
  const end = (angle: number): number => Math.hypot(x - cx - radius * Math.cos((angle * Math.PI) / 180), y - cy - radius * Math.sin((angle * Math.PI) / 180));
  return Math.min(end(from), end(from + sweep)) - stroke / 2;
};
export const either = (...shapes: readonly Shape[]): Shape => (x, y) => Math.min(...shapes.map((shape) => shape(x, y)));
export const moved = (shape: Shape, dx: number, dy: number, scale = 1): Shape => (x, y) => shape((x - dx) / scale, (y - dy) / scale) * scale;

/** The mark as the title bar draws it (`renderer/app.tsx`): the arc open to the right by 84°, the dot in the opening. */
export const mark = (stroke = 1.8, dot = 1.3): Shape => either(arc(10, 10, 6.2, 42, 276, stroke), disc(16.3, 10, dot));

/** Paints the layers in order, `size` pixels high (and wide, unless given) for the whole grid. */
export function paint(size: number, layers: readonly Layer[], unit = size / GRID): Picture {
  const rgba = Buffer.alloc(size * size * 4);
  for (let row = 0; row < size; row += 1) {
    for (let column = 0; column < size; column += 1) {
      const x = (column + 0.5) / unit;
      const y = (row + 0.5) / unit;
      let [red, green, blue, held] = [0, 0, 0, 0];
      for (const layer of layers) {
        const covered = Math.max(0, Math.min(1, 0.5 - layer.shape(x, y) * unit));
        if (covered === 0) continue;
        if (layer.cut === true) {
          held *= 1 - covered;
          continue;
        }
        const [r, g, b, opacity] = typeof layer.ink === 'function' ? layer.ink(x, y) : layer.ink;
        const over = covered * opacity;
        const next = over + held * (1 - over);
        if (next === 0) continue;
        red = (r * over + red * held * (1 - over)) / next;
        green = (g * over + green * held * (1 - over)) / next;
        blue = (b * over + blue * held * (1 - over)) / next;
        held = next;
      }
      const at = (row * size + column) * 4;
      rgba[at] = Math.round(red);
      rgba[at + 1] = Math.round(green);
      rgba[at + 2] = Math.round(blue);
      rgba[at + 3] = Math.round(held * 255);
    }
  }
  return { width: size, height: size, rgba };
}

const chunk = (type: string, body: Buffer): Buffer => {
  const whole = Buffer.alloc(body.length + 12);
  whole.writeUInt32BE(body.length, 0);
  whole.write(type, 4, 'latin1');
  body.copy(whole, 8);
  whole.writeUInt32BE(crc32(whole.subarray(4, body.length + 8)), body.length + 8);
  return whole;
};

export function png({ width, height, rgba }: Picture): Buffer {
  const rows = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y += 1) rgba.copy(rows, y * (width * 4 + 1) + 1, y * width * 4, (y + 1) * width * 4);
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0);
  head.writeUInt32BE(height, 4);
  head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))]);
}

const BLACK: Ink = [0, 0, 0, 1];
/** The window's own ink and waiting colours (`styles/app.css`: --fg, --wait), by the bar the icon stands on. */
const INK = { dark: [241, 243, 248, 1], light: [18, 21, 28, 1] } as const satisfies Record<string, Ink>;
export const WAIT = { dark: [245, 165, 36, 1], light: [194, 88, 10, 1] } as const satisfies Record<string, Ink>;

/** Digits as strokes in a box 10 wide and 14 high, their middle at 5, 7. */
const S = 2;
const DIGITS: Readonly<Record<string, Shape>> = {
  '0': either(arc(5, 5.2, 3.1, 180, 180, S), arc(5, 8.8, 3.1, 0, 180, S), segment(1.9, 5.2, 1.9, 8.8, S), segment(8.1, 5.2, 8.1, 8.8, S)),
  '1': either(segment(2.9, 4, 5.6, 2.1, S), segment(5.6, 2.1, 5.6, 11.9, S)),
  '2': either(arc(5, 5.1, 3, 185, 215, S), segment(7.3, 7, 2, 11.9, S), segment(2, 11.9, 8.2, 11.9, S)),
  '3': either(arc(4.9, 4.6, 2.5, 205, 245, S), arc(4.9, 9.3, 2.7, 270, 245, S)),
  '4': either(segment(6.4, 2.1, 1.6, 8.9, S), segment(1.6, 8.9, 8.6, 8.9, S), segment(6.4, 2.1, 6.4, 11.9, S)),
  '5': either(segment(7.6, 2.1, 3, 2.1, S), segment(3, 2.1, 2.5, 6.9, S), arc(4.9, 8.8, 3.1, 218, 290, S)),
  '6': either(arc(5, 8.8, 3.1, 0, 360, S), segment(2.3, 7.4, 6, 2.1, S)),
  '7': either(segment(1.9, 2.1, 8.1, 2.1, S), segment(8.1, 2.1, 4, 11.9, S)),
  '8': either(arc(5, 4.5, 2.4, 0, 360, S), arc(5, 9.1, 2.8, 0, 360, S)),
  '9': either(arc(5, 5.2, 3.1, 0, 360, S), segment(7.7, 6.6, 4, 11.9, S)),
  '+': either(segment(2, 7.5, 8, 7.5, S), segment(5, 4.5, 5, 10.5, S)),
};

/** A count as strokes in the grid, about its middle; more than nine is 9+. */
function numeral(count: number): Shape {
  const text = count > 9 ? '9+' : String(Math.max(0, Math.floor(count)));
  const scale = text.length > 1 ? 0.88 : 1.08;
  const step = 9.4 * scale;
  return either(...[...text].map((digit, at) => moved(DIGITS[digit]!, 10 - 5 * scale + (at - (text.length - 1) / 2) * step, 10 - 7 * scale, scale)));
}

/** The number over a taskbar button that has none of its own (Windows): what waits, as white digits on the waiting colour. */
export const countIcon = (size: number, count: number): Picture =>
  paint(size, [
    { shape: disc(10, 10, 9.9), ink: WAIT.light },
    { shape: numeral(count), ink: [255, 255, 255, 1] },
  ]);

/**
 * The tray's icon. Something waiting is a dot at the corner, cut out of the mark so it reads as a shape, not only as a
 * colour; `counted`: a larger one with how many in it. `template`: macOS shades a menu bar's icon itself and takes only
 * its shape, so the dot is in the bar's ink there, and the number stands beside the icon instead (`tray.ts`).
 */
export function trayIcon(size: number, bar: 'dark' | 'light' | 'template', waiting: number, counted = false): Picture {
  const ink = bar === 'template' ? BLACK : INK[bar];
  const corner = counted ? { x: 13.4, y: 13.4, radius: 6.6, clear: 7.8 } : { x: 16.6, y: 3.4, radius: 3.3, clear: 5 };
  const over = bar === 'template' ? BLACK : WAIT[bar];
  return paint(size, [
    { shape: mark(size <= 20 ? 2 : 1.8, 1.4), ink },
    ...(waiting === 0 ? [] : [{ shape: disc(corner.x, corner.y, corner.clear), ink, cut: true }, { shape: disc(corner.x, corner.y, corner.radius), ink: over }]),
    ...(waiting === 0 || !counted ? [] : [{ shape: moved(numeral(waiting), corner.x - 6.2, corner.y - 6.2, 0.62), ink: bar === 'dark' ? [26, 18, 5, 1] as const : [255, 255, 255, 1] as const }]),
  ]);
}

/** The small state in front of a line of the tray's menu, as the window draws it: a dot that waits, an open ring that runs. */
export const menuDot = (size: number, state: 'waiting' | 'running', dark: boolean): Picture =>
  paint(size, [state === 'waiting' ? { shape: disc(10, 10, 4.4), ink: WAIT[dark ? 'dark' : 'light'] } : { shape: arc(10, 10, 5.4, -60, 270, 2.6), ink: dark ? [107, 155, 255, 1] : [37, 99, 235, 1] }]);
