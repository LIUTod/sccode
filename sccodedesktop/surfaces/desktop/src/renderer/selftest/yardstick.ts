/**
 * Frames measured fairly on a computer that is doing other things. After each frame a fixed piece of work is timed; how
 * much longer it takes than at its fastest is how much slower the computer runs at that moment, and the frame's time is
 * divided by it. A computer under load slows both, and the frame passes; a page that has become slower slows only the
 * frame, and it fails as before. The line itself is not moved.
 */

const CELLS = new Float64Array(32_768);
let fastest = Infinity;
/** Right after a frame the fixed work takes up to this many times its fastest on a quiet computer too (measured: 1.1 to 1.4): no excuse for a frame. */
const QUIET = 1.4;

/** Arithmetic over 256 KB, the same every time: about 1 ms at its fastest, on a clock that counts tenths. */
export function yardstick(): number {
  const began = performance.now();
  for (let pass = 0; pass < 60; pass += 1) for (let n = 0; n < CELLS.length; n += 1) CELLS[n] = CELLS[n]! * 0.5 + n;
  const took = performance.now() - began;
  fastest = Math.min(fastest, took);
  return took;
}
/** Timed for a while with pauses between, so its fastest is known before it is used. */
export async function knowFastest(): Promise<void> {
  for (let n = 0; n < 40; n += 1) {
    yardstick();
    await new Promise((done) => setTimeout(done, 25));
  }
}

const middle = (values: readonly number[]): number => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;
const round = (value: number): number => Math.round(value * 10) / 10;

export interface Fair {
  /** How many times slower than at its fastest the computer ran meanwhile. */
  readonly slower: number;
  /** The slowest 5% of the frames, in ms, had it run at its fastest. */
  readonly p95: number;
}
/** `work[n]` is a frame's time, `beside[n]` the fixed work's right after it, `best` the fixed work's fastest. */
export function fairly(work: readonly number[], beside: readonly number[], best: number): Fair {
  // By the few around it: one that was cut off in the middle says nothing of its neighbours.
  const over = (took: number): number => Math.max(1, took / best / QUIET);
  const slower = (n: number): number => over(middle(beside.slice(Math.max(0, n - 2), n + 3)));
  const each = work.map((ms, n) => ms / slower(n)).sort((a, b) => a - b);
  return { slower: round(over(middle(beside))), p95: round(each[Math.min(each.length - 1, Math.floor(each.length * 0.95))] ?? 0) };
}

/** Kept beside the frames of `watchFrames(beside.after)`. */
export function besideFrames(): { readonly after: (work: number) => void; readonly fair: () => Fair } {
  const work: number[] = [];
  const beside: number[] = [];
  return {
    after: (ms) => {
      work.push(ms);
      beside.push(yardstick());
    },
    fair: () => fairly(work, beside, fastest),
  };
}
