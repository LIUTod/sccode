/**
 * The lines of the workbench's stage and the light on them, drawn on one canvas under the cards (`stage.tsx`): from the
 * agent to each card, the one the head speaks of in the accent. A light runs along a line when a step really begins there, and back
 * when what goes on there has ended or waits for the person, in the colour of that (`Back`); the card it comes to is lit for a moment. The members of a session are drawn in the same way, under its line there
 * (`stageopen.tsx`) and in its conversation (`crewtree.tsx`): `Shape` says what stands where. A frame is drawn only while
 * something moves: a page at rest costs nothing, one that is not seen has nothing drawn, and where less movement is asked
 * for there are the lines and no light.
 */

import { drawnAgain } from './drawnagain.ts';
import { onDark } from './dress.ts';
import { reducedMotion } from './motion.ts';

type Point = readonly [x: number, y: number];
interface Box {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}
export type Way = 'across' | 'down';

/** So long a light is on its way, and so far behind it its tail ends, in points of the line. */
const ON_WAY_MS = 620;
const TAIL = 46;
/** Points of a line are so far apart. */
const APART = 2;
/** Down from the agent before the line parts. */
const DROP = 22;

/** What the lines go from and to, and how. */
export interface Shape {
  /** What they come from; what they go to, by its name in `dataset`; and, where that opens, the row they come to. */
  readonly lead: string;
  readonly node: 'node' | 'mate' | 'branch';
  readonly row: string;
  /** What they are drawn on, the first of that name there: no larger than what moves on it, as all of it is drawn anew in each frame. */
  readonly ink: string;
  /** What is lit for a moment where a light comes to. */
  readonly glow: string;
  /** In from the left where the cards stand under each other, and how round the bend is. */
  readonly inset: number;
  readonly bend: number;
  /** Where the lines begin, under the foot of what they come from, and how far into what they go to. */
  readonly out?: number;
  readonly into?: number;
  /** How the cards stand, where the page does not say. */
  readonly way?: Way;
  /** The page draws the lines itself: only the light is drawn here. */
  readonly bare?: true;
}
/** The workbench's stage. */
const STAGE: Shape = { lead: '.st-lead', node: 'node', row: '.st-row', ink: 'canvas', glow: '.st-glow', inset: 26, bend: 10 };

/** The points of the line from the agent to a card. */
export function lineTo(way: Way, lead: Box, card: Box, { inset: INSET, bend: BEND, out: OUT = 0, into: INTO = 0 }: Pick<Shape, 'inset' | 'bend' | 'out' | 'into'> = STAGE): Point[] {
  const out: Point[] = [];
  const straight = (x1: number, y1: number, x2: number, y2: number): void => {
    const n = Math.max(1, Math.round(Math.hypot(x2 - x1, y2 - y1) / APART));
    for (let i = 0; i < n; i += 1) out.push([x1 + ((x2 - x1) * i) / n, y1 + ((y2 - y1) * i) / n]);
  };
  const bend = (cx: number, cy: number, r: number, from: number, to: number): void => {
    const n = Math.max(2, Math.round((r * Math.abs(to - from)) / APART));
    for (let i = 0; i < n; i += 1) out.push([cx + r * Math.cos(from + ((to - from) * i) / n), cy + r * Math.sin(from + ((to - from) * i) / n)]);
  };
  const quarter = Math.PI / 2;
  if (way === 'down') {
    const from = { x: lead.x + INSET, y: lead.y + lead.h + OUT };
    const to = { x: card.x + INTO, y: card.y + card.h / 2 };
    straight(from.x, from.y, from.x, to.y - BEND);
    bend(from.x + BEND, to.y - BEND, BEND, 2 * quarter, quarter);
    straight(from.x + BEND, to.y, to.x, to.y);
    out.push([to.x, to.y]);
    return out;
  }
  const from = { x: lead.x + lead.w / 2, y: lead.y + lead.h };
  const to = { x: card.x + card.w / 2, y: card.y };
  const side = Math.sign(to.x - from.x);
  const r = Math.min(BEND, Math.abs(to.x - from.x) / 2);
  const middle = from.y + DROP;
  if (r < 1) straight(from.x, from.y, to.x, to.y);
  else {
    straight(from.x, from.y, from.x, middle - r);
    bend(from.x + side * r, middle - r, r, side > 0 ? 2 * quarter : 0, quarter);
    straight(from.x + side * r, middle, to.x - side * r, middle);
    bend(to.x - side * r, middle + r, r, -quarter, side > 0 ? 0 : -2 * quarter);
    straight(to.x, middle + r, to.x, to.y);
  }
  out.push([to.x, to.y]);
  return out;
}

/** Why a light comes back, which is its colour: done, failed, waiting for the person; or stopped, in the colour of the lines and without a glow. */
export type Back = 'done' | 'failed' | 'waiting' | 'stopped';
/** The same from the dot of what it comes from (`crewview.ts`, `benchrows.ts`). */
export const backOf = (dot: string | undefined): Back => (dot === 'ok' ? 'done' : dot === 'bad' ? 'failed' : dot?.startsWith('waiting') === true ? 'waiting' : 'stopped');

export interface Lines {
  /** Something about the cards changed: the lines are drawn as they stand now. */
  readonly draw: () => void;
  /** A light runs to a card; `back`: from it to the agent, and why; `after`: so many milliseconds from now. */
  readonly light: (node: string, back?: Back, after?: number) => void;
  readonly close: () => void;
}

interface Light {
  readonly node: string;
  readonly back: Back | undefined;
  readonly from: number;
  told: boolean;
}

/** One line: the card at its end, and its points; none to a card with no room to stand in. */
interface Line {
  readonly node: string;
  readonly card: HTMLElement;
  readonly points: readonly Point[] | undefined;
}
/** Where all of it stands. */
interface Places {
  readonly lead: HTMLElement;
  readonly way: Way;
  readonly width: number;
  readonly height: number;
  readonly lines: readonly Line[];
}
interface Inks {
  readonly line: string;
  readonly accent: string;
  readonly wait: string;
  readonly bad: string;
}
/** By how they are drawn: one that is over, at work, said at the head, pointed at, waiting. */
const kindOf = ({ dataset: { state, at, named, slim } }: HTMLElement): number => (state === 'waiting' ? 4 : at !== undefined ? 3 : named !== undefined ? 2 : slim === undefined ? 1 : 0);

/** A computed colour with nothing of it left. To `transparent` a canvas goes by way of black: on a light ground that is a grey ring. */
export const clear = (color: string): string =>
  color.startsWith('rgb(') ? color.replace(/^rgb\((.+)\)$/, 'rgba($1, 0)') : color.startsWith('rgba(') ? color.replace(/,[^,]+\)$/, ', 0)') : color.replace(/(?:\s*\/[^)]*)?\)$/, ' / 0)');

/** `stage` holds the canvas, the agent and the cards, as `shape` names them; `data-way` says how they stand. */
export function stageLines(stage: HTMLElement, shape: Shape = STAGE): Lines {
  const nodes = `[data-${shape.node}]`;
  const canvas = stage.querySelector<HTMLCanvasElement>(shape.ink)!;
  const pen = canvas.getContext('2d')!;
  /** How much of each line is there: one that is new grows out of the agent. */
  const grown = new Map<string, number>();
  let lights: Light[] = [];
  let frame = 0;
  let first = true;
  /** Whether any of it is on screen. Lines are drawn from the first; a light alone waits until that is known. */
  let seen: boolean | undefined = shape.bare === true ? undefined : true;
  /** A light is still on the canvas. */
  let lit = false;
  /** Asked of the page as the drawing begins, and again only when something there has moved or another look was chosen: to ask lays the page out in the middle of a frame. */
  let places: Places | undefined;
  let inks: Inks | undefined;
  /** The lines as last drawn, and of which kinds they were: the same strokes until a card's kind is another, or a line grows. */
  let strokes: { readonly of: Places; readonly kinds: string; readonly paths: readonly (Path2D | undefined)[] } | undefined;
  /** The moment the last frame was drawn for. */
  let last = 0;

  const boxOf = (element: Element, own: DOMRect): Box => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left - own.left, y: top - own.top, w: width, h: height };
  };
  const shine = (element: HTMLElement | null, way: Way, under: boolean, ink: string): void => {
    const glow = element?.querySelector<HTMLElement>(shape.glow);
    if (glow == null) return;
    glow.style.setProperty('--gx', way === 'down' ? (under ? `${String(shape.inset)}px` : '0') : '50%');
    glow.style.setProperty('--gy', under ? '100%' : way === 'down' ? '50%' : '0');
    glow.style.setProperty('--glow', ink);
    glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }], { duration: 1100, easing: 'ease-out' });
  };

  const placesNow = (): Places | undefined => {
    const lead = stage.querySelector<HTMLElement>(shape.lead);
    if (!stage.isConnected || lead === null) return undefined;
    const way: Way = shape.way ?? (stage.dataset['way'] === 'down' ? 'down' : 'across');
    const own = canvas.getBoundingClientRect();
    const from = boxOf(lead, own);
    const lines = [...stage.querySelectorAll<HTMLElement>(nodes)].map((card): Line => {
      // Of one that opens, to its first row.
      const its = boxOf(card.querySelector(shape.row) ?? card, own);
      return { node: card.dataset[shape.node]!, card, points: its.w < 24 || its.h < 12 ? undefined : lineTo(way, from, its, shape) };
    });
    for (const node of grown.keys()) if (!lines.some((one) => one.node === node)) grown.delete(node);
    return { lead, way, width: own.width, height: own.height, lines };
  };
  const inksNow = (): Inks => {
    const { color, textDecorationColor, outlineColor, columnRuleColor } = getComputedStyle(canvas);
    return { line: color, accent: textDecorationColor, wait: outlineColor, bad: columnRuleColor };
  };
  /** Each kind in one stroke: where lines share a way it is no darker. */
  const strokesNow = (of: Places): NonNullable<typeof strokes> => {
    const kinds = of.lines.map(({ card }) => kindOf(card));
    const same = kinds.join('');
    if (strokes?.of === of && strokes.kinds === same) return strokes;
    const paths: (Path2D | undefined)[] = [];
    for (const [n, { node, points }] of of.lines.entries()) {
      const upTo = points === undefined ? 0 : Math.floor((points.length - 1) * (grown.get(node) ?? 1));
      if (points === undefined || upTo < 1) continue;
      const path = (paths[kinds[n]!] ??= new Path2D());
      path.moveTo(...points[0]!);
      for (let i = 1; i <= upTo; i += 1) path.lineTo(...points[i]!);
    }
    return { of, kinds: same, paths };
  };

  /** Draws all of it as it is at a moment; says whether anything still moves. `grows`: a frame has passed. */
  const drawAt = (now: number, grows: boolean): boolean => {
    places ??= placesNow();
    if (places === undefined) return false;
    inks ??= inksNow();
    const { lead, way, width, height } = places;
    const { line, accent, wait, bad } = inks;
    const still = reducedMotion();
    const scale = Math.min(3, stage.ownerDocument.defaultView?.devicePixelRatio ?? 1);
    const [w, h] = [Math.round(width * scale), Math.round(height * scale)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, width, height);
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    let moves = false;
    if (shape.bare !== true) {
      for (const { node } of places.lines) {
        const had = grown.get(node);
        let part = had ?? (first || still ? 1 : 0);
        if (part < 1 && grows) part = still || part > 0.99 ? 1 : part + (1 - part) * 0.16;
        moves ||= part < 1;
        if (part !== had) strokes = undefined;
        grown.set(node, part);
      }
      first = false;
      strokes = strokesNow(places);
      strokes.paths.forEach((path, kind) => {
        if (path === undefined) return;
        pen.strokeStyle = [line, line, accent, line, wait][kind]!;
        pen.globalAlpha = [0.16, 0.26, 0.55, 0.6, 1][kind]!;
        pen.lineWidth = kind > 1 ? 1.5 : 1;
        pen.stroke(path);
      });
    }
    const ways = new Map(places.lines.map((one) => [one.node, one]));
    lights = lights.filter((light) => {
      const its = ways.get(light.node);
      const t = (now - light.from) / ON_WAY_MS;
      const dull = light.back === 'stopped';
      const ink = light.back === undefined ? accent : { done: accent, failed: bad, waiting: wait, stopped: line }[light.back];
      if (its?.points === undefined) return false;
      if (t >= 0.92 && !light.told) {
        light.told = true;
        if (!dull) shine(light.back === undefined ? its.card : lead, way, light.back !== undefined, ink);
      }
      if (t < 0 || t >= 1.35) return t < 0;
      const points = light.back === undefined ? its.points : its.points.toReversed();
      const went = t >= 1 ? 1 : t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const head = went * (points.length - 1);
      const fades = (t < 1 ? 1 : 1 - (t - 1) / 0.35) * (dull ? 0.6 : 1);
      pen.strokeStyle = ink;
      for (let i = Math.max(1, Math.floor(head - TAIL)); i <= head; i += 1) {
        const near = Math.max(0, (i - (head - TAIL)) / TAIL);
        pen.globalAlpha = fades * near ** 2;
        pen.lineWidth = 1 + 1.2 * near;
        pen.beginPath();
        pen.moveTo(...points[i - 1]!);
        pen.lineTo(...points[i]!);
        pen.stroke();
      }
      if (dull) return true;
      const [x, y] = points[Math.round(head)]!;
      const halo = pen.createRadialGradient(x, y, 0, x, y, 12);
      halo.addColorStop(0, ink);
      halo.addColorStop(1, clear(ink));
      pen.globalAlpha = fades * 0.32;
      pen.fillStyle = halo;
      pen.beginPath();
      pen.arc(x, y, 12, 0, 7);
      pen.fill();
      return true;
    });
    pen.globalAlpha = 1;
    lit = lights.length > 0;
    return moves || lit;
  };
  const paint = (now: number): void => {
    frame = 0;
    last = now;
    if (drawAt(now, true)) return void (frame = requestAnimationFrame(paint));
    // At rest: asked anew when it begins again.
    places = inks = undefined;
  };
  const draw = (): void => {
    // Where the page draws the lines there is only a light to draw, or to take away.
    if (frame !== 0 || seen !== true || (shape.bare === true && lights.length === 0 && !lit)) return;
    frame = requestAnimationFrame(paint);
  };

  // A card that changes its size does so over a few frames, each of them seen here; so is a window that is made wider. It
  // is told once the page is laid out and before it is shown: the lines of that same frame are drawn anew.
  const moved = (): void => {
    places = undefined;
    if (frame === 0) return draw();
    drawAt(last, false);
  };
  const sizes = new ResizeObserver(moved);
  let watched: readonly Element[] = [];
  const watch = (): void => {
    const all = [...stage.querySelectorAll(`${nodes}, ${shape.lead}`)];
    if (all.length === watched.length && all.every((one, at) => one === watched[at])) return;
    watched = all;
    places = undefined;
    sizes.disconnect();
    for (const one of [stage, ...all]) sizes.observe(one);
  };
  watch();
  // What comes and goes in a card is no card: only those are looked at again.
  const cards = new MutationObserver(watch);
  cards.observe(stage, { childList: true, subtree: true });
  const turned = new MutationObserver(() => {
    places = undefined;
    draw();
  });
  turned.observe(stage, { attributes: true, attributeFilter: ['data-way'] });
  // Another theme, accent or wallpaper: the inks are others.
  const look = (): void => {
    inks = undefined;
    draw();
  };
  const looks = new MutationObserver(look);
  looks.observe(document.documentElement, { attributes: true });
  const dressed = onDark(look);
  const lasts = drawnAgain(canvas, draw);
  // Out of view nothing is drawn, and a light that was on its way is over; the lines are drawn as they are seen again.
  const sight = new IntersectionObserver((told) => {
    const was = seen;
    seen = told.at(-1)!.isIntersecting;
    if (seen) return was === true ? undefined : draw();
    cancelAnimationFrame(frame);
    [frame, lights, places] = [0, [], undefined];
  });
  sight.observe(stage);
  draw();
  return {
    draw,
    light(node, back, after = 0) {
      if (seen === false || document.visibilityState !== 'visible' || reducedMotion()) return;
      // One already on its way there says it as well.
      if (lights.some((one) => one.node === node && one.back === back && performance.now() - one.from < ON_WAY_MS / 2)) return;
      lights.push({ node, back, from: performance.now() + after, told: false });
      draw();
    },
    close() {
      cancelAnimationFrame(frame);
      sight.disconnect();
      sizes.disconnect();
      cards.disconnect();
      turned.disconnect();
      looks.disconnect();
      dressed();
      lasts();
    },
  };
}
