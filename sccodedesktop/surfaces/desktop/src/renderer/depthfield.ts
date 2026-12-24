/**
 * How hard a model is told to think, as a field of dots (`depth.tsx`): a slope that rises to the right, lit as far as
 * the level goes, from grey to the accent. Changing the level moves the end of the light one way to its new place; a flow
 * goes through what is lit, at the level's pace. Pure: how large, how bright and of what colour a dot is at a moment.
 */

/** From the middle of one dot to the next, and how many there are one over another. */
export const PITCH = 6;
export const ROWS = 5;
/** The light reaches a new level in this. */
export const SWEEP_MS = 320;

/** The columns outside the first level's and the last's: the longest of their names has room. */
export const ASIDE = 3;

/** Where a level stands along the width, 0–1: on a column of dots, over the middle of its name. As many columns from each to the next; what is over goes to the sides. */
export function standsAt(index: number, count: number, columns: number): number {
  const step = count < 2 ? 0 : Math.floor((columns - 1 - 2 * ASIDE) / (count - 1));
  return (Math.floor((columns - 1 - step * Math.max(0, count - 1)) / 2) + index * step + 0.5) / columns;
}
/** The level nearest to a place along the width. */
export function levelAt(place: number, count: number, columns: number): number {
  const far = (index: number): number => Math.abs(standsAt(index, count, columns) - place);
  let nearest = 0;
  for (let index = 1; index < count; index += 1) if (far(index) < far(nearest)) nearest = index;
  return nearest;
}
/**
 * How far the light goes with the handle at a place: up to the handle; over the last level's part on to the field's end,
 * so that the most is all of it; and where the first is no thinking at all (`none`), over its part from nothing.
 */
export function reach(place: number, count: number, columns: number, none: boolean): number {
  if (count < 2) return none ? 0 : place;
  const [first, second, before, last] = [0, 1, count - 2, count - 1].map((index) => standsAt(index, count, columns)) as [number, number, number, number];
  if (none && count === 2) return Math.max(0, (place - first) / (last - first));
  if (place > before) return before + ((place - before) / (last - before)) * (1 - before);
  return none && place < second ? Math.max(0, ((place - first) / (second - first)) * second) : place;
}

/** The same for a dot every time: the slope's edge is loose, not a line. */
const loose = (column: number, row: number): number => {
  const it = Math.sin(column * 12.9898 + row * 78.233) * 43758.5453;
  return it - Math.floor(it) - 0.5;
};
const within = (share: number): number => Math.min(1, Math.max(0, share));

/** Where the light ends, 0–1, and over how much of the width before that its columns are still growing. */
export interface Moment {
  readonly edge: number;
  readonly soft: number;
}
export const atRest = (edge: number): Moment => ({ edge, soft: 0 });
/** From one place to another, one way: up, columns grow in turn to the new place; down, they go in turn. */
export function moment(from: number, to: number, ms: number): Moment {
  if (ms >= SWEEP_MS) return atRest(to);
  const left = (1 - ms / SWEEP_MS) ** 3;
  return { edge: to + (from - to) * left, soft: 0.22 * left };
}

/** How fast the flow through the lit dots turns at a level (the light's edge), in radians a second. */
export const pace = (edge: number): number => 1.6 + 6.4 * edge ** 1.5;

export interface Dot {
  readonly light: number;
  readonly radius: number;
  /** Its colour: 0 the grey of quiet text, 1 the accent at its strongest. */
  readonly heat: number;
}
const UNLIT: Dot = { light: 0.16, radius: 0.9, heat: 0 };

/** One dot. `row` 0 is the lowest; `turned`: how far the flow has turned (`pace` over time), always to the right; `life` 0–1 of it, 0 at rest. */
export function dotAt(column: number, row: number, columns: number, now: Moment, turned = 0, life = 0): Dot {
  const along = (column + 0.5) / columns;
  if (along > now.edge) return UNLIT;
  const grown = now.soft === 0 ? 1 : within((now.edge - along) / now.soft);
  const strength = life * (0.35 + 0.65 * now.edge);
  const flow = strength * (0.6 * Math.sin(column * 0.42 - turned) + 0.4 * Math.sin(column * 0.19 + row * 0.9 + loose(column, row) * 3 - turned * 0.6));
  const slope = (0.14 + 0.86 * along ** 1.4) * grown;
  const under = slope - (row + 0.5) / ROWS + loose(column, row) * 0.16 + flow * 0.11;
  if (under <= 0) return UNLIT;
  const on = within(under / 0.1);
  const light = within(0.5 + under * 1.3 + flow * 0.3);
  return { light: UNLIT.light + (light - UNLIT.light) * on, radius: UNLIT.radius + (1.5 + 0.35 * now.edge + 0.25 * flow - UNLIT.radius) * on, heat: within(now.edge * (0.45 + 0.55 * along) + flow * 0.25 * now.edge) };
}
