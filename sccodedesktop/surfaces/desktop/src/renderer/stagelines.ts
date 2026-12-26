/**
 * The lines of the workbench's stage and the light on them, drawn on one canvas under the cards (`stage.tsx`): from the
 * agent to each card, the one the head speaks of in the accent. A light runs along a line when a step really begins there, and back when a member has done; the
 * card it comes to is lit for a moment. A frame is drawn only while something moves: a page at rest costs nothing, and
 * one that is not seen, or where less movement is asked for, has its lines and no light.
 */

import { drawnAgain } from './drawnagain.ts';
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
const BEND = 10;
/** Down from the agent before the line parts, and in from the left where the cards stand under each other. */
const DROP = 22;
const INSET = 26;

/** The points of the line from the agent to a card. */
export function lineTo(way: Way, lead: Box, card: Box): Point[] {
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
    const from = { x: lead.x + INSET, y: lead.y + lead.h };
    const to = { x: card.x, y: card.y + card.h / 2 };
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

export interface Lines {
  /** Something about the cards changed: the lines are drawn as they stand now. */
  readonly draw: () => void;
  /** A light runs to a card; `back`: from it to the agent. */
  readonly light: (node: string, back?: boolean) => void;
  readonly close: () => void;
}

interface Light {
  readonly node: string;
  readonly back: boolean;
  readonly from: number;
  told: boolean;
}

/** `stage` holds the canvas, the agent (`.st-lead`) and the cards (`[data-node]`); `data-way` says how they stand. */
export function stageLines(stage: HTMLElement): Lines {
  const canvas = stage.querySelector('canvas')!;
  const pen = canvas.getContext('2d')!;
  /** How much of each line is there: one that is new grows out of the agent. */
  const grown = new Map<string, number>();
  let lights: Light[] = [];
  let frame = 0;
  let first = true;

  const boxOf = (element: Element, own: DOMRect): Box => {
    const { left, top, width, height } = element.getBoundingClientRect();
    return { x: left - own.left, y: top - own.top, w: width, h: height };
  };
  const shine = (element: HTMLElement | null, way: Way, under: boolean): void => {
    const glow = element?.querySelector<HTMLElement>('.st-glow');
    if (glow == null) return;
    glow.style.setProperty('--gx', way === 'down' ? (under ? `${String(INSET)}px` : '0') : '50%');
    glow.style.setProperty('--gy', under ? '100%' : way === 'down' ? '50%' : '0');
    glow.animate([{ opacity: 0 }, { opacity: 1, offset: 0.18 }, { opacity: 0 }], { duration: 1100, easing: 'ease-out' });
  };

  const paint = (now: number): void => {
    frame = 0;
    const lead = stage.querySelector<HTMLElement>('.st-lead');
    if (!stage.isConnected || lead === null) return;
    const still = reducedMotion();
    const own = stage.getBoundingClientRect();
    const scale = Math.min(3, stage.ownerDocument.defaultView?.devicePixelRatio ?? 1);
    const [w, h] = [Math.round(own.width * scale), Math.round(own.height * scale)];
    if (canvas.width !== w || canvas.height !== h) [canvas.width, canvas.height] = [w, h];
    pen.setTransform(scale, 0, 0, scale, 0, 0);
    pen.clearRect(0, 0, own.width, own.height);
    pen.lineCap = 'round';
    pen.lineJoin = 'round';
    const way: Way = stage.dataset['way'] === 'down' ? 'down' : 'across';
    const inks = getComputedStyle(canvas);
    const from = boxOf(lead, own);
    const ways = new Map<string, readonly Point[]>();
    /** By how they are drawn: one that is over, at work, said at the head, pointed at, waiting. Each in one stroke: where lines share a way it is no darker. */
    const strokes: (Path2D | undefined)[] = [];
    let moves = false;
    for (const card of stage.querySelectorAll<HTMLElement>('[data-node]')) {
      const node = card.dataset['node']!;
      const its = boxOf(card, own);
      let part = grown.get(node) ?? (first || still ? 1 : 0);
      if (part < 1) {
        part = still || part > 0.99 ? 1 : part + (1 - part) * 0.16;
        moves ||= part < 1;
      }
      grown.set(node, part);
      if (its.w < 24 || its.h < 12) continue;
      const points = lineTo(way, from, its);
      ways.set(node, points);
      const upTo = Math.floor((points.length - 1) * part);
      if (upTo < 1) continue;
      const { state, at, named, slim } = card.dataset;
      const kind = state === 'waiting' ? 4 : at !== undefined ? 3 : named !== undefined ? 2 : slim === undefined ? 1 : 0;
      const path = (strokes[kind] ??= new Path2D());
      path.moveTo(...points[0]!);
      for (let i = 1; i <= upTo; i += 1) path.lineTo(...points[i]!);
    }
    first = false;
    for (const node of grown.keys()) if (!ways.has(node) && stage.querySelector(`[data-node="${CSS.escape(node)}"]`) === null) grown.delete(node);
    strokes.forEach((path, kind) => {
      if (path === undefined) return;
      pen.strokeStyle = [inks.color, inks.color, inks.textDecorationColor, inks.color, inks.outlineColor][kind]!;
      pen.globalAlpha = [0.16, 0.26, 0.55, 0.6, 1][kind]!;
      pen.lineWidth = kind > 1 ? 1.5 : 1;
      pen.stroke(path);
    });
    const accent = inks.textDecorationColor;
    lights = lights.filter((light) => {
      const its = ways.get(light.node);
      const t = (now - light.from) / ON_WAY_MS;
      if (its === undefined || t >= 1.35) return false;
      if (t < 0) return true;
      const points = light.back ? its.toReversed() : its;
      const went = t >= 1 ? 1 : t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const head = went * (points.length - 1);
      const fades = t < 1 ? 1 : 1 - (t - 1) / 0.35;
      pen.strokeStyle = accent;
      for (let i = Math.max(1, Math.floor(head - TAIL)); i <= head; i += 1) {
        const near = Math.max(0, (i - (head - TAIL)) / TAIL);
        pen.globalAlpha = fades * near ** 2;
        pen.lineWidth = 1 + 1.2 * near;
        pen.beginPath();
        pen.moveTo(...points[i - 1]!);
        pen.lineTo(...points[i]!);
        pen.stroke();
      }
      const [x, y] = points[Math.round(head)]!;
      const halo = pen.createRadialGradient(x, y, 0, x, y, 12);
      halo.addColorStop(0, accent);
      halo.addColorStop(1, 'transparent');
      pen.globalAlpha = fades * 0.32;
      pen.fillStyle = halo;
      pen.beginPath();
      pen.arc(x, y, 12, 0, 7);
      pen.fill();
      if (t >= 0.92 && !light.told) {
        light.told = true;
        shine(light.back ? lead : stage.querySelector<HTMLElement>(`[data-node="${CSS.escape(light.node)}"]`), way, light.back);
      }
      return true;
    });
    pen.globalAlpha = 1;
    if (moves || lights.length > 0) draw();
  };
  const draw = (): void => {
    if (frame === 0) frame = requestAnimationFrame(paint);
  };

  // A card that changes its size does so over a few frames, each of them seen here; so is a window that is made wider.
  const sizes = new ResizeObserver(draw);
  const watch = (): void => {
    sizes.disconnect();
    sizes.observe(stage);
    for (const card of stage.querySelectorAll('[data-node], .st-lead')) sizes.observe(card);
  };
  watch();
  const cards = new MutationObserver(watch);
  cards.observe(stage, { childList: true, subtree: true });
  // Another theme, accent or wallpaper: the inks are others.
  const looks = new MutationObserver(draw);
  looks.observe(document.documentElement, { attributes: true });
  const dark = matchMedia('(prefers-color-scheme: dark)');
  dark.addEventListener('change', draw);
  const lasts = drawnAgain(canvas, draw);
  draw();
  return {
    draw,
    light(node, back = false) {
      if (document.visibilityState !== 'visible' || reducedMotion()) return;
      // One already on its way there says it as well.
      if (lights.some((one) => one.node === node && one.back === back && performance.now() - one.from < ON_WAY_MS / 2)) return;
      lights.push({ node, back, from: performance.now(), told: false });
      draw();
    },
    close() {
      cancelAnimationFrame(frame);
      sizes.disconnect();
      cards.disconnect();
      looks.disconnect();
      dark.removeEventListener('change', draw);
      lasts();
    },
  };
}
