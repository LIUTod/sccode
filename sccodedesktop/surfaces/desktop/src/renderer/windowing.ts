/**
 * Which rows of a long conversation are drawn: those in view and a screen and a
 * half around it. The rest stand as empty room of their height — the height they had when drawn, a guess before — so
 * the scrollbar, the browser's keeping of what is being read and a jump to any turn work as if all were there. Pure:
 * the view gives what it measured.
 */

/** Rows `from` to before `to`. */
export interface Span {
  readonly from: number;
  readonly to: number;
}

/**
 * The rows' heights, measured or guessed, and the room between two of them. Added up in a tree of partial sums, so that
 * where a row stands, and which one stands at a place, takes a few steps however many there are: both are asked for with
 * every turn of the wheel, in a session of tens of thousands of rows too.
 */
export class Rows {
  readonly count: number;
  readonly gap: number;
  readonly #heights: Float64Array;
  /** From 1: at `n`, the sum of the last `n & -n` rows up to the n-th, each with the gap after it. */
  readonly #sums: Float64Array;

  constructor(count: number, gap: number, heightOf: (at: number) => number) {
    this.count = count;
    this.gap = gap;
    this.#heights = Float64Array.from({ length: count }, (_, at) => heightOf(at));
    this.#sums = new Float64Array(count + 1);
    for (let n = 1; n <= count; n += 1) {
      this.#sums[n]! += this.#heights[n - 1]! + gap;
      const over = n + (n & -n);
      if (over <= count) this.#sums[over]! += this.#sums[n]!;
    }
  }

  heightOf(at: number): number {
    return this.#heights[at]!;
  }

  /** A row as tall as it was drawn: what stands below it moves with it. */
  measured(at: number, height: number): void {
    const more = height - this.#heights[at]!;
    if (more === 0) return;
    this.#heights[at] = height;
    for (let n = at + 1; n <= this.count; n += n & -n) this.#sums[n]! += more;
  }

  /** Where a row begins, from the top of the first; of `count`: where one more would. */
  topOf(at: number): number {
    let sum = 0;
    for (let n = at; n > 0; n -= n & -n) sum += this.#sums[n]!;
    return sum;
  }

  /** The last row, `count` with them, that begins at `y` or above it; the first when none does. */
  begunBy(y: number): number {
    let at = 0;
    let left = y;
    for (let step = 1 << (31 - Math.clz32(Math.max(1, this.count))); step > 0; step >>= 1) {
      if (at + step > this.count || this.#sums[at + step]! > left) continue;
      at += step;
      left -= this.#sums[at]!;
    }
    return at;
  }
}

/** The room between two rows, by how close the person has them (`.col`, app.css and settings.css). */
export const GAPS = { compact: 8, normal: 16, relaxed: 24 } as const;

/** How much is drawn beyond the view, in views; and how near its edge the view may come before more is drawn. */
const AROUND = 1.5;
const NEAR = 0.5;
/** Dragged past, this much: the next frame is of other rows altogether. */
const PASSING = 0.15;
/** A small view still draws this much around it. */
const LEAST = 700;

const around = (view: number, share: number): number => Math.max(LEAST * (share / AROUND), view * share);

/** The rows between `top` and `bottom`, in the column's own pixels; at least one when there is any. */
function between(rows: Rows, top: number, bottom: number): Span {
  if (rows.count === 0) return { from: 0, to: 0 };
  // One that ends above `top` is passed over, and the gap after it.
  const from = Math.min(rows.begunBy(top + rows.gap), rows.count - 1);
  return { from, to: Math.min(Math.max(rows.begunBy(bottom), from) + 1, rows.count) };
}

/**
 * The rows to draw for a view at `top`: as they are while they reach far enough around it, else chosen again. None of
 * them in the new ones, the view was put somewhere else at once: only the nearest; the next move from there draws the
 * rest. `passing`: it is being dragged on (`passing.ts`), and fewer still are drawn, until it rests.
 */
export function spanAt(rows: Rows, top: number, view: number, now: Span | undefined, passing = false): Span {
  const near = around(view, passing ? PASSING : NEAR);
  const needed = between(rows, top - near, top + view + near);
  if (now !== undefined && now.to <= rows.count && now.from <= needed.from && now.to >= needed.to) return now;
  if (passing) return needed;
  if (now !== undefined && now.to <= rows.count && (now.to <= needed.from || now.from >= needed.to)) return needed;
  return between(rows, top - around(view, AROUND), top + view + around(view, AROUND));
}

/** The rows to draw for a view kept at the end. */
export function spanAtEnd(rows: Rows, view: number): Span {
  let from = rows.count;
  let room = view + around(view, AROUND);
  while (from > 0 && room > 0) {
    from -= 1;
    room -= rows.heightOf(from) + rows.gap;
  }
  return { from, to: rows.count };
}

/** Both: for a selection that must not lose the rows it began in. */
export const together = (a: Span, b: Span): Span => ({ from: Math.min(a.from, b.from), to: Math.max(a.to, b.to) });

/** The room that stands for the rows not drawn, above and below (the gaps between it and the rows are the column's). */
export const roomsOf = (rows: Rows, span: Span): { readonly above: number; readonly below: number } => ({
  above: Math.max(0, rows.topOf(span.from) - rows.gap),
  below: Math.max(0, rows.topOf(rows.count) - rows.topOf(span.to) - rows.gap),
});
