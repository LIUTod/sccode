/**
 * The picture of a program that is not connected yet: a solid of a few faces, seen from where the person turned it.
 * It is worked out here, and drawn in the window's own colours (`windows/presetpicture.tsx`).
 */

export type Point = readonly [x: number, y: number, z: number];
export interface Face {
  readonly at: readonly Point[];
  /** In the window's one colour instead of its grey. */
  readonly lit: boolean;
}
export interface Solid {
  readonly faces: readonly Face[];
  /** How far it is lifted, and how large it is, of the picture's height. */
  readonly up: number;
  readonly size: number;
  /** Where the ground is. */
  readonly floor: number;
  /** What is lit lies on the rest: it is drawn as though it were so much nearer. */
  readonly over: number;
  /** How it is first seen: turned and tilted. */
  readonly from: readonly [yaw: number, pitch: number];
}

const TURN = 2 * Math.PI;

/** A ring with icing that runs down by another length all the way round. */
function ring(): Solid {
  const faces: Face[] = [];
  const [parts, around, wide, thick] = [36, 16, 1.18, 0.54];
  const point = (u: number, v: number, k: number): Point => [(wide + thick * k * Math.cos(v)) * Math.cos(u), thick * k * Math.sin(v), (wide + thick * k * Math.cos(v)) * Math.sin(u)];
  const quad = (u: number, w: number, [a, b]: readonly [number, number], [c, d]: readonly [number, number], k: number, lit: boolean): void => void faces.push({ at: [point(u, a, k), point(w, c, k), point(w, d, k), point(u, b, k)], lit });
  const from = (u: number): number => -0.12 - 0.2 * Math.sin(u * 5 + 0.6) - 0.13 * Math.sin(u * 3 + 1);
  const to = (u: number): number => Math.PI + 0.1 + 0.1 * Math.sin(u * 4 + 2);
  // What lies wholly under the icing is left out: two sheets so near each other cannot be put in order.
  const under = (u: number, v: number): boolean => [v, v - TURN].some((at) => at > from(u) + 0.04 && at < to(u) - 0.04);
  for (let i = 0; i < parts; i += 1) {
    for (let j = 0; j < around; j += 1) {
      const [u, w, v, z] = [(i / parts) * TURN, ((i + 1) / parts) * TURN, (j / around) * TURN, ((j + 1) / around) * TURN] as const;
      if (![u, w, (u + w) / 2].every((at) => under(at, v) && under(at, z))) quad(u, w, [v, z], [v, z], 1, false);
    }
  }
  const [rows, fine] = [9, 72];
  for (let i = 0; i < fine; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const [u, w] = [(i / fine) * TURN, ((i + 1) / fine) * TURN];
      const at = (x: number, n: number): number => from(x) + ((to(x) - from(x)) * n) / rows;
      quad(u, w, [at(u, j), at(u, j + 1)], [at(w, j), at(w, j + 1)], 1.08, true);
    }
  }
  return { faces, up: 0.05, size: 0.27, floor: -0.56, over: 0.16, from: [0.62, -0.5] };
}

const SIDES: readonly (readonly Point[])[] = [
  [[0, 0, 0], [0, 1, 0], [1, 1, 0], [1, 0, 0]],
  [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]],
  [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]],
  [[1, 0, 0], [1, 1, 0], [1, 1, 1], [1, 0, 1]],
  [[0, 1, 0], [0, 1, 1], [1, 1, 1], [1, 1, 0]],
  [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]],
];
const block = ([x, y, z]: Point, [a, h, b]: Point, lit = false): readonly Face[] => SIDES.map((side) => ({ at: side.map(([i, j, k]): Point => [x + i * a, y + j * h, z + k * b]), lit }));

/** A few steps of a level, someone on them and something to reach. */
function level(): Solid {
  const steps: readonly (readonly [x: number, h: number])[] = [[-2.25, 0.35], [-1.5, 0.35], [-0.75, 0.8], [0, 0.8], [1.5, 1.35]];
  return {
    faces: [
      ...steps.flatMap(([x, h]) => [-0.75, 0].flatMap((z) => block([x, -0.9, z], [0.75, h, 0.75]))),
      ...block([0.94, 0.05, -0.36], [0.5, 0.14, 0.72]),
      ...block([-1.42, -0.55, -0.24], [0.46, 0.62, 0.46], true),
      ...block([1.7, 0.72, -0.12], [0.26, 0.26, 0.26], true),
    ],
    up: 0.2,
    size: 0.215,
    floor: -0.9,
    over: 0,
    from: [0.44, -0.62],
  };
}

const SOLIDS: Readonly<Record<string, () => Solid>> = { blender: ring, godot: level };
/** The picture of one known beforehand; none for one that has no picture. */
export const solidOf = (id: string): Solid | undefined => SOLIDS[id]?.();

/** A place as it is seen in a picture of this size, and how far away it is. */
export function seenFrom([yaw, pitch]: readonly [number, number], { up, size }: Pick<Solid, 'up' | 'size'>, wide: number, high: number): (point: Point) => Point {
  const [cy, sy, cp, sp] = [Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch)];
  const unit = high * size * 1.25;
  return ([x, y, z]) => {
    const [across, away] = [x * cy - z * sy, x * sy + z * cy];
    const [rise, deep] = [y * cp - away * sp, y * sp + away * cp];
    const near = 7 / (7 + deep);
    return [wide / 2 + across * unit * near, high / 2 - (rise + up) * unit * near, deep];
  };
}

const SUN: Point = [-0.42, 0.8, -0.43];
/** The faces from the back to the front, each with how much light falls on it. */
export function drawnFaces({ faces, over }: Solid, see: (point: Point) => Point): readonly { readonly at: readonly Point[]; readonly light: number; readonly lit: boolean }[] {
  return faces
    .map(({ at, lit }) => {
      const [a, b, c] = at as readonly [Point, Point, Point];
      const u: Point = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const v: Point = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
      const out: Point = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const light = Math.abs((out[0] * SUN[0] + out[1] * SUN[1] + out[2] * SUN[2]) / (Math.hypot(...out) || 1));
      const placed = at.map(see);
      return { at: placed, light, lit, deep: placed.reduce((sum, point) => sum + point[2], 0) / placed.length - (lit ? over : 0) };
    })
    .sort((a, b) => b.deep - a.deep);
}

/** Tilted no further than a picture stands on its ground. */
export const tilted = (pitch: number): number => Math.max(-1.35, Math.min(-0.08, pitch));
