/**
 * What changed between two texts, line by line. One place for it, so the lines a face counts, the lines it draws and
 * the lines a comment is about are the same ones. The smallest set of lines that turns one text into the other, as
 * git finds it; a block of lines that could sit in several places is put where it reads best (a whole function, not
 * from the brace of the one before). Texts that share almost nothing, or are too long to compare to the end, are cut
 * at the lines both have once.
 */

/** Lines `a … a + del` of the old text gave way to lines `b … b + add` of the new one (from 0). Between blocks: unchanged. */
export interface Block {
  readonly a: number;
  readonly b: number;
  readonly del: number;
  readonly add: number;
}

export interface Lines {
  readonly lines: readonly string[];
  /** The last line has no line end. */
  readonly noEnd: boolean;
}

export function linesOf(text: string): Lines {
  if (text === '') return { lines: [], noEnd: false };
  const lines = text.split('\n');
  if (lines.at(-1) !== '') return { lines, noEnd: true };
  lines.pop();
  return { lines, noEnd: false };
}

export const countOf = (blocks: readonly Block[]): { readonly added: number; readonly removed: number } => blocks.reduce((sum, block) => ({ added: sum.added + block.add, removed: sum.removed + block.del }), { added: 0, removed: 0 });

/** How many lines may differ before a stretch is cut at the lines both have once. */
const DIFFERENT = 2000;
/** The work one comparison may take, in steps; past it, what is left counts as replaced. */
const STEPS = 60_000_000;
/** How far a block is looked at in other places. */
const SLIDE = 200;

export function lineDiff(before: string, after: string): Block[] {
  if (before === after) return [];
  return compare(linesOf(before), linesOf(after));
}

/** The same, for texts already cut into lines. */
export function compare(old: Lines, now: Lines): Block[] {
  // Each different line a number; the last line without a line end is another line than the same words with one.
  const numbers = new Map<string, number>();
  const numbered = ({ lines, noEnd }: Lines): Int32Array => {
    const out = new Int32Array(lines.length);
    for (let i = 0; i < lines.length; i += 1) {
      const key = noEnd && i === lines.length - 1 ? `${lines[i]!}\n` : lines[i]!;
      let number = numbers.get(key);
      if (number === undefined) numbers.set(key, (number = numbers.size));
      out[i] = number;
    }
    return out;
  };
  const x = numbered(old);
  const y = numbered(now);
  const gone = new Uint8Array(x.length);
  const come = new Uint8Array(y.length);

  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start += 1;
  let end = 0;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end += 1;

  // A line the other text does not have anywhere is changed, whatever else is: left out of the comparing.
  const inX = new Uint8Array(numbers.size);
  const inY = new Uint8Array(numbers.size);
  for (let i = start; i < x.length - end; i += 1) inX[x[i]!] = 1;
  for (let i = start; i < y.length - end; i += 1) inY[y[i]!] = 1;
  const xs: number[] = [];
  const ys: number[] = [];
  for (let i = start; i < x.length - end; i += 1) if (inY[x[i]!] === 1) xs.push(i);
    else gone[i] = 1;
  for (let i = start; i < y.length - end; i += 1) if (inX[y[i]!] === 1) ys.push(i);
    else come[i] = 1;
  mark(x, y, xs, ys, gone, come);

  const blocks: Block[] = [];
  let a = 0;
  let b = 0;
  while (a < x.length || b < y.length) {
    const from = { a, b };
    while (a < x.length && gone[a] === 1) a += 1;
    while (b < y.length && come[b] === 1) b += 1;
    if (a > from.a || b > from.b) blocks.push({ a: from.a, b: from.b, del: a - from.a, add: b - from.b });
    a += 1;
    b += 1;
  }
  return settle(blocks, old.lines, now.lines, x, y);
}

/** Marks what of `xs` went and what of `ys` came (indexes into `x` and `y`), so that what is left of both is the same. */
function mark(x: Int32Array, y: Int32Array, xs: readonly number[], ys: readonly number[], gone: Uint8Array, come: Uint8Array): void {
  let steps = 0;
  const stretches: [number, number, number, number][] = [[0, xs.length, 0, ys.length]];
  for (let next = stretches.pop(); next !== undefined; next = stretches.pop()) {
    let [x0, x1, y0, y1] = next;
    while (x0 < x1 && y0 < y1 && x[xs[x0]!] === y[ys[y0]!]) (x0 += 1), (y0 += 1);
    while (x0 < x1 && y0 < y1 && x[xs[x1 - 1]!] === y[ys[y1 - 1]!]) (x1 -= 1), (y1 -= 1);
    const replaced = (): void => {
      for (let i = x0; i < x1; i += 1) gone[xs[i]!] = 1;
      for (let i = y0; i < y1; i += 1) come[ys[i]!] = 1;
    };
    if (x0 === x1 || y0 === y1 || steps > STEPS) {
      replaced();
      continue;
    }
    const n = x1 - x0;
    const m = y1 - y0;
    // Myers: the furthest line reached with each number of differences, kept for walking back.
    const most = Math.min(n + m, DIFFERENT);
    const reach = new Int32Array(2 * most + 3);
    const kept: Int32Array[] = [];
    let found = -1;
    for (let d = 0; d <= most && found < 0; d += 1) {
      for (let k = -d; k <= d; k += 2) {
        const down = k === -d || (k !== d && reach[most + k]! < reach[most + k + 2]!);
        let i = down ? reach[most + k + 2]! : reach[most + k]! + 1;
        if (d === 0) i = 0;
        let j = i - k;
        while (i < n && j < m && x[xs[x0 + i]!] === y[ys[y0 + j]!]) (i += 1), (j += 1);
        reach[most + k + 1] = i;
        if (i >= n && j >= m) {
          found = d;
          break;
        }
      }
      steps += d + 1;
      kept.push(reach.slice(most + 1 - d, most + 2 + d));
    }
    if (found >= 0) {
      let i = n;
      let j = m;
      for (let d = found; d > 0; d -= 1) {
        const was = kept[d - 1]!;
        // `was` holds the diagonals -(d-1) … d-1.
        const at = (k: number): number => (Math.abs(k) > d - 1 ? -1 : was[k + d - 1]!);
        const k = i - j;
        const down = k === -d || (k !== d && at(k - 1) < at(k + 1));
        const fromK = down ? k + 1 : k - 1;
        const fromI = at(fromK);
        const fromJ = fromI - fromK;
        if (down) come[ys[y0 + fromJ]!] = 1;
        else gone[xs[x0 + fromI]!] = 1;
        i = fromI;
        j = fromJ;
      }
      continue;
    }
    // Too different: cut at the lines both have exactly once, in the order both have them.
    const once = new Map<number, { x: number; y: number }>();
    for (let i = x0; i < x1; i += 1) {
      const line = x[xs[i]!]!;
      const had = once.get(line);
      once.set(line, had === undefined ? { x: i, y: -1 } : { x: -1, y: -1 });
    }
    for (let j = y0; j < y1; j += 1) {
      const had = once.get(y[ys[j]!]!);
      if (had !== undefined) had.y = had.y === -1 ? j : -2;
    }
    const cuts = inOrder([...once.values()].filter((one) => one.x >= 0 && one.y >= 0).sort((p, q) => p.x - q.x));
    if (cuts.length === 0) {
      replaced();
      continue;
    }
    let from = { x: x0, y: y0 };
    for (const cut of [...cuts, { x: x1, y: y1 }]) {
      stretches.push([from.x, cut.x, from.y, cut.y]);
      from = { x: cut.x + 1, y: cut.y + 1 };
    }
  }
}

/** The longest run of cuts that both texts have in the same order (given in the order of the first). */
function inOrder(cuts: readonly { readonly x: number; readonly y: number }[]): { readonly x: number; readonly y: number }[] {
  const tails: number[] = [];
  const before = new Int32Array(cuts.length).fill(-1);
  cuts.forEach((cut, i) => {
    let low = 0;
    let high = tails.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      if (cuts[tails[middle]!]!.y < cut.y) low = middle + 1;
      else high = middle;
    }
    if (low > 0) before[i] = tails[low - 1]!;
    tails[low] = i;
  });
  const out: { readonly x: number; readonly y: number }[] = [];
  for (let i = tails.at(-1) ?? -1; i >= 0; i = before[i]!) out.push(cuts[i]!);
  return out.reverse();
}

/**
 * A block only added, or only taken away, whose first line is also the one after it (or the last the one before) can
 * move by a line and say the same. It goes where it begins and ends at the least indented lines, after a blank one.
 */
function settle(blocks: readonly Block[], old: readonly string[], now: readonly string[], x: Int32Array, y: Int32Array): Block[] {
  const out: Block[] = [];
  blocks.forEach((block, at) => {
    if (block.del > 0 && block.add > 0) return void out.push(block);
    const [lines, ids, start, size] = block.add > 0 ? [now, y, block.b, block.add] : [old, x, block.a, block.del];
    const before = out.at(-1);
    const after = blocks[at + 1];
    // One unchanged line stays between two blocks.
    const up = Math.min(SLIDE, before === undefined ? block.a : block.a - (before.a + before.del) - 1);
    const down = Math.min(SLIDE, after === undefined ? x.length - (block.a + block.del) : after.a - (block.a + block.del) - 1);
    let low = 0;
    while (low < up && ids[start - low - 1] === ids[start - low - 1 + size]) low += 1;
    let high = 0;
    while (high < down && ids[start + high] === ids[start + high + size]) high += 1;
    let best = 0;
    let least = Infinity;
    for (let by = -low; by <= high; by += 1) {
      const cost = breakAt(lines, start + by) + breakAt(lines, start + by + size);
      if (cost <= least) (least = cost), (best = by);
    }
    out.push({ ...block, a: block.a + best, b: block.b + best });
  });
  return out;
}

/** How badly a text breaks before line `at`: the indent of what follows, less when a blank line comes before. */
function breakAt(lines: readonly string[], at: number): number {
  if (at <= 0 || at >= lines.length) return 0;
  let next = at;
  while (next < lines.length && next < at + 5 && lines[next]!.trim() === '') next += 1;
  const line = lines[next] ?? '';
  const indent = line.trim() === '' ? 0 : line.search(/\S/);
  return indent * 10 + (next > at ? 5 : 0) + (lines[at - 1]!.trim() === '' ? -6 : 0);
}
