/**
 * What the opening shows at each moment (`opening.tsx`), drawn from the time alone: a point of light, the model; six rings
 * around it, their openings apart; they turn until the openings are in line, the light goes out through them; the rings
 * become one, the light stands in its opening. That is the mark, and it goes to where the first page has it.
 */

/** The lines, one at a time: from when, until when (seconds). */
export const LINES: readonly (readonly [number, number])[] = [[0.5, 2.35], [2.65, 4.95], [5.2, 7.35], [7.65, 9.6]];
/** The mark, whole by the last line, goes to its place from here on; at the end it is there and nothing else is left. */
export const FLY = 9.6;
export const END = FLY + 0.95;

/** The mark's own measures (`brand.tsx`), on its grid of 20: the arc, half of its opening, the dot. */
const ARC = 6.2;
const OPEN = (42.02 * Math.PI) / 180;
const DOT = { at: 6.296, r: 1.3 };
export const MIDDLE = { x: 10.0037, y: 10 };

const TURN = 5.05;
const INNER = 10 * ARC;
const RINGS = [-100, -215, -62, -164, -252, -128].map((degrees, at) => ({ r: INNER + 30 * at, from: (degrees * Math.PI) / 180, way: at % 2 === 0 ? 1 : -1, comes: 2.3 + 0.13 * at, done: TURN + 1 + 0.13 * at }));
const FIRST = RINGS[0]!.done;
const OUT = RINGS.at(-1)!.done;
const FOLD = OUT + 0.4;

/** How far `t` is from `a` to `b`, 0–1. */
export const part = (t: number, a: number, b: number): number => Math.max(0, Math.min(1, (t - a) / (b - a)));
const soft = (v: number): number => (v < 0.5 ? 4 * v ** 3 : 1 - (2 - 2 * v) ** 3 / 2);
export const slows = (v: number): number => 1 - (1 - v) ** 4;
const mix = (a: number, b: number, v: number): number => a + (b - a) * v;

export interface Inks {
  /** `#rrggbb`: the words' colour and the accent. */
  readonly ink: string;
  readonly light: string;
  readonly glow: number;
}
/** A mark somewhere in the window: its middle, and how large one of its 20 parts is. */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly unit: number;
}

/** How large everything is drawn in a window of this size, and where its middle is. */
export function fits(width: number, height: number): { readonly size: number; readonly x: number; readonly y: number } {
  const size = Math.min(1.4, height / 860, width / 520);
  return { size, x: width / 2, y: height / 2 - 58 * size };
}
/** How much of what covers the page is left. */
export const covers = (t: number): number => 1 - part(t, FLY + 0.42, END);
/** How much of a line is there, and how far it has come up. */
export function line(t: number): { readonly at: number; readonly there: number; readonly up: number } {
  const at = LINES.findIndex(([from, to]) => t >= from && t < to);
  if (at < 0) return { at, there: 0, up: 0 };
  const [from, to] = LINES[at]!;
  const come = slows(part(t, from, from + 0.45));
  return { at, there: come * (1 - part(t, to - 0.28, to)), up: 1 - come };
}

/** One moment. Without a `home` the mark stays where it is, and goes with what covers the page. */
export function draw(paper: CanvasRenderingContext2D, width: number, height: number, t: number, inks: Inks, home: Place | undefined): void {
  const { size: s, x: midX, y: midY } = fits(width, height);
  const [fly, fold] = [home === undefined ? 0 : soft(part(t, FLY, FLY + 0.8)), soft(part(t, FOLD, FOLD + 0.65))];
  const [x, y, unit] = [mix(midX, home?.x ?? midX, fly), mix(midY, home?.y ?? midY, fly), mix(10 * s, home?.unit ?? 10 * s, fly)];
  paper.clearRect(0, 0, width, height);
  const whole = home === undefined ? covers(t) : 1;

  const [thin, clear] = [Math.max(1.5, 2 * s), `${inks.light}00`];
  paper.strokeStyle = inks.ink;
  paper.lineCap = 'round';
  for (const [n, one] of RINGS.entries()) {
    const came = slows(part(t, one.comes, one.comes + 0.9));
    if (came === 0 || (n > 0 && fold === 1)) continue;
    const at = (one.from + one.way * 0.16 * (t - TURN)) * (1 - soft(part(t, TURN + 0.05 * n, one.done)));
    const seen = mix(0.42, 0.85, part(t, one.done - 0.12, one.done));
    // It grows from the side across its opening, both ways.
    const half = (Math.PI - mix(Math.asin(17 / one.r), OPEN, fold)) * came;
    paper.globalAlpha = whole * (n === 0 ? mix(seen, 1, fold) : seen * (1 - part(fold, 0.8, 1)));
    paper.lineWidth = n === 0 ? mix(thin, mix(2, 1.9, fly) * unit, fold) : thin;
    paper.beginPath();
    paper.arc(x, y, (mix(one.r, INNER, fold) / 10) * unit, at + Math.PI - half, at + Math.PI + half);
    paper.stroke();
  }

  const [born, grows] = [slows(part(t, 0.1, 1)), part(t, 0.4, 4.6)];
  const size = mix(born * mix(5, 13, grows) * s, DOT.r * unit, fold);
  const middle = x + mix(0, DOT.at * unit, fold);
  const glows = inks.glow * born * (1 - fold) * (1 + 0.35 * part(t, 3.2, 4.8));
  if (glows > 0) {
    // Held, the light fills the innermost ring and ends at it; let out, it goes past one ring after another.
    const free = soft(part(t, FIRST - 0.1, FIRST + 0.5));
    const wide = size * mix(4.2, 7.4, grows);
    const halo = paper.createRadialGradient(middle, y, size * 0.6, middle, y, wide);
    halo.addColorStop(0, inks.light);
    halo.addColorStop(1, clear);
    paper.fillStyle = halo;
    for (const held of [true, false]) {
      paper.save();
      paper.beginPath();
      paper.arc(x, y, held && t > RINGS[0]!.comes ? (INNER - 1) * s : wide * 2, 0, 7);
      paper.clip();
      paper.globalAlpha = glows * (held ? 1 - free : free);
      paper.beginPath();
      paper.arc(middle, y, wide, 0, 7);
      paper.fill();
      paper.restore();
    }
  }
  if (t > FIRST - 0.1 && fold < 1) {
    let reach = (INNER - 1) * s;
    for (const { done } of RINGS.slice(0, -1)) reach += 30 * s * soft(part(t, done - 0.04, done + 0.09));
    // Past the last of them, as far as the window goes.
    reach += Math.max(480 * s, width / 2) * slows(part(t, OUT - 0.02, OUT + 0.42));
    const tail = mix(size, reach, soft(part(t, OUT + 0.22, OUT + 0.75)));
    if (reach - tail > 1) {
      const ray = paper.createLinearGradient(x + tail, 0, x + reach, 0);
      ray.addColorStop(0, clear);
      ray.addColorStop(Math.min(0.5, 24 / (reach - tail)), inks.light);
      ray.addColorStop(0.82, inks.light);
      ray.addColorStop(1, clear);
      paper.strokeStyle = ray;
      paper.lineCap = 'butt';
      for (const [broad, light] of [[24, 0.07], [17, 0.09], [10, 0.14], [5, 0.3], [2, 0.9]] as const) {
        paper.globalAlpha = light * part(t, FIRST - 0.1, FIRST + 0.08);
        paper.lineWidth = broad * s;
        paper.beginPath();
        paper.moveTo(x + tail, y);
        paper.lineTo(x + reach, y);
        paper.stroke();
      }
    }
  }
  paper.globalAlpha = whole;
  paper.fillStyle = inks.ink;
  paper.beginPath();
  paper.arc(middle, y, size, 0, 7);
  paper.fill();
}
