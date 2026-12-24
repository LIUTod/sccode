/**
 * What a difference is drawn from (`difference.tsx`): the lines that changed (`session/linediff.ts`) as rows, with the
 * unchanged ones around them, the rest folded; for two sides, which line stands beside which; and in a line that only
 * changed a little, which words did.
 */

import { compare, linesOf, type Block, type Lines } from '@sccode/session/linediff';
import type { Stretch } from '@sccode/session/stretch';

/** A file before and after, cut into lines, and the blocks that changed. */
export interface Compared {
  readonly old: Lines;
  readonly now: Lines;
  readonly blocks: readonly Block[];
}

export type Row =
  /** Unchanged: its place in the old text and in the new one (from 0). */
  | { readonly kind: 'same'; readonly a: number; readonly b: number }
  | { readonly kind: 'del'; readonly a: number; readonly block: number }
  | { readonly kind: 'add'; readonly b: number; readonly block: number }
  /** `n` unchanged lines not shown, from `a` in the old text and `b` in the new; `at`: which fold this is. */
  | { readonly kind: 'fold'; readonly a: number; readonly b: number; readonly n: number; readonly at: number };

export type SideRow = { readonly kind: 'same'; readonly a: number; readonly b: number } | { readonly kind: 'change'; readonly a?: number; readonly b?: number; readonly block: number } | Extract<Row, { kind: 'fold' }>;

/** How far each fold was opened, by where it begins in the old text. */
export type Unfolded = ReadonlyMap<number, { readonly top: number; readonly bottom: number }>;

/** Unchanged lines shown around a change. */
export const CONTEXT = 3;
/** Fewer lines than this are shown rather than folded: the fold would take a row itself. */
const WORTH_FOLDING = 4;
/** Characters of one line that are drawn: a minified file is one line of a megabyte. */
export const LONGEST = 2000;
/** Longer texts together than this are compared off the page's thread (`offpage.ts`). */
const ON_PAGE = 60_000;

export const onPage = (before: string, after: string): boolean => before.length + after.length <= ON_PAGE;

export function compared(before: string, after: string, blocks?: readonly Block[]): Compared {
  const old = linesOf(before);
  const now = linesOf(after);
  return { old, now, blocks: blocks ?? compare(old, now) };
}

/** A line of a merge that stopped: whose words it is, or one of git's marks, and then what follows it (`from`: the name git gives that side). */
export type Conflicted = { readonly part: 'ours' | 'base' | 'theirs' } | { readonly part: 'mark'; readonly begins: 'ours' | 'base' | 'theirs' | 'after'; readonly from: string };

/** The lines between git's conflict marks, by their place in the text. A mark without the rest of them is a line like any other. */
export function conflictsIn(lines: readonly string[]): ReadonlyMap<number, Conflicted> {
  const found = new Map<number, Conflicted>();
  let marks: { ours: number; base?: number; theirs?: number } | undefined;
  const nameAt = (line: number): string => lines[line]!.slice(8).trim();
  for (const [at, line] of lines.entries()) {
    if (line.startsWith('<<<<<<< ')) marks = { ours: at };
    else if (marks === undefined) continue;
    else if (line.startsWith('|||||||') && marks.theirs === undefined) marks.base = at;
    else if (line === '=======' && marks.theirs === undefined) marks.theirs = at;
    else if (line.startsWith('>>>>>>> ') && marks.theirs !== undefined) {
      const { ours, base, theirs } = marks;
      for (let i = ours; i <= at; i += 1) {
        if (i === ours) found.set(i, { part: 'mark', begins: 'ours', from: nameAt(i) });
        else if (i === base) found.set(i, { part: 'mark', begins: 'base', from: nameAt(i) });
        else if (i === theirs) found.set(i, { part: 'mark', begins: 'theirs', from: nameAt(at) });
        else if (i === at) found.set(i, { part: 'mark', begins: 'after', from: '' });
        else found.set(i, { part: i > theirs ? 'theirs' : base !== undefined && i > base ? 'base' : 'ours' });
      }
      marks = undefined;
    }
  }
  return found;
}

/** A merge that stopped at one place, by its first mark: all its lines, the marks too, and what each side has there. */
export interface Conflict {
  /** Where it begins, from 0. */
  readonly at: number;
  readonly lines: readonly string[];
  readonly ours: readonly string[];
  readonly theirs: readonly string[];
}
export function conflictAt(lines: readonly string[], at: number, its = conflictsIn(lines)): Conflict | undefined {
  const first = its.get(at);
  if (first?.part !== 'mark' || first.begins !== 'ours') return undefined;
  let end = at;
  for (let one = first as Conflicted; one.part !== 'mark' || one.begins !== 'after'; one = its.get(end)!) end += 1;
  const of = (part: 'ours' | 'theirs'): string[] => lines.slice(at, end + 1).filter((_, i) => its.get(at + i)!.part === part);
  return { at, lines: lines.slice(at, end + 1), ours: of('ours'), theirs: of('theirs') };
}
export type Way = 'ours' | 'theirs' | 'both';
/** The file with one conflict settled; undefined when it is not there any more, or there more than once. */
export function settled(lines: readonly string[], { at, lines: its, ours, theirs }: Conflict, way: Way): string[] | undefined {
  const isAt = (from: number): boolean => its.every((line, i) => lines[from + i] === line);
  const places = isAt(at) ? [at] : lines.flatMap((_, i) => (isAt(i) ? [i] : []));
  if (places.length !== 1) return undefined;
  const put = way === 'both' ? [...ours, ...theirs] : way === 'ours' ? ours : theirs;
  return [...lines.slice(0, places[0]!), ...put, ...lines.slice(places[0]! + its.length)];
}

/** The rows of one column: every change, the lines near it, the rest folded. Nothing at all when nothing changed. */
export function rowsOf(change: Compared, unfolded: Unfolded, context = CONTEXT): Row[] {
  const rows: Row[] = [];
  if (change.blocks.length === 0) return rows;
  const between = (a: number, b: number, n: number, first: boolean, last: boolean): void => {
    const opened = unfolded.get(a);
    const top = Math.min(n, (first ? 0 : context) + (opened?.top ?? 0));
    const bottom = Math.min(n - top, (last ? 0 : context) + (opened?.bottom ?? 0));
    const hidden = n - top - bottom;
    const show = (from: number, to: number): void => {
      for (let i = from; i < to; i += 1) rows.push({ kind: 'same', a: a + i, b: b + i });
    };
    if (hidden < WORTH_FOLDING) return show(0, n);
    show(0, top);
    rows.push({ kind: 'fold', a: a + top, b: b + top, n: hidden, at: a });
    show(n - bottom, n);
  };
  let a = 0;
  let b = 0;
  change.blocks.forEach((block, i) => {
    between(a, b, block.a - a, i === 0, false);
    for (let k = 0; k < block.del; k += 1) rows.push({ kind: 'del', a: block.a + k, block: i });
    for (let k = 0; k < block.add; k += 1) rows.push({ kind: 'add', b: block.b + k, block: i });
    a = block.a + block.del;
    b = block.b + block.add;
  });
  between(a, b, change.old.lines.length - a, false, true);
  return rows;
}

/** The same rows on two sides: what went on the left, what came on the right, line beside the line it became. */
export function sidesOf(rows: readonly Row[], change: Compared): SideRow[] {
  const out: SideRow[] = [];
  for (let i = 0; i < rows.length; i += 1) {
    const row = rows[i]!;
    if (row.kind === 'same' || row.kind === 'fold') {
      out.push(row);
      continue;
    }
    const block = change.blocks[row.block]!;
    i += block.del + block.add - 1;
    const pairs = pairsIn(change, block);
    let a = 0;
    let b = 0;
    const facing = (toA: number, toB: number): void => {
      // Between two pairs: side by side as far as both go. Under a pair that says nearly the same, nothing is paired by chance.
      const together = pairs.size === 0 ? Math.min(toA - a, toB - b) : 0;
      for (let k = 0; k < together; k += 1) out.push({ kind: 'change', a: block.a + a + k, b: block.b + b + k, block: row.block });
      for (let k = a + together; k < toA; k += 1) out.push({ kind: 'change', a: block.a + k, block: row.block });
      for (let k = b + together; k < toB; k += 1) out.push({ kind: 'change', b: block.b + k, block: row.block });
    };
    for (const [oldAt, newAt] of pairs) {
      facing(oldAt, newAt);
      out.push({ kind: 'change', a: block.a + oldAt, b: block.b + newAt, block: row.block });
      a = oldAt + 1;
      b = newAt + 1;
    }
    facing(block.del, block.add);
  }
  return out;
}

/** A stretch of changes read together: from its first line shown to its last, and the blocks in it. */
export interface Chunk {
  readonly kind: 'chunk';
  /** The unchanged lines folded above it, if any. */
  readonly fold?: Extract<Row, { kind: 'fold' }> | undefined;
  /** Its first and last block. */
  readonly blocks: readonly [number, number];
  /** Its lines in the new text (in the old one when it only takes away the end), from 1. */
  readonly from: number;
  readonly to: number;
}

/**
 * A stretch of changes as the host takes it back (`session/stretch.ts`): its lines as they are and as they were, with a
 * few unchanged ones on both sides, which say where it is once lines came or went above it.
 */
export function stretchOf(change: Compared, blocks: Chunk['blocks']): Stretch {
  const [first, last] = [change.blocks[blocks[0]]!, change.blocks[blocks[1]]!];
  const [above, below] = [change.blocks[blocks[0] - 1], change.blocks[blocks[1] + 1]];
  const top = Math.min(CONTEXT, first.b - (above === undefined ? 0 : above.b + above.add));
  const end = { a: last.a + last.del, b: last.b + last.add };
  const bottom = Math.min(CONTEXT, (below?.b ?? change.now.lines.length) - end.b);
  const text = (of: Lines, from: number, to: number): string => `${of.lines.slice(from, to).join('\n')}${to === from || (to === of.lines.length && of.noEnd) ? '' : '\n'}`;
  return { at: first.b - top + 1, now: text(change.now, first.b - top, end.b + bottom), was: text(change.old, first.a - top, end.a + bottom) };
}

const stretchesKnown = new WeakMap<Compared, readonly Stretch[]>();
/** Every block of a change by itself, in order: the smallest parts it is taken apart in. */
export function blockStretches(change: Compared): readonly Stretch[] {
  const had = stretchesKnown.get(change) ?? change.blocks.map((_, at) => stretchOf(change, [at, at]));
  stretchesKnown.set(change, had);
  return had;
}

/** The rows with each stretch between two folds headed by what it is; the fold above it goes into its head. */
export function chunked(rows: readonly (Row | SideRow)[]): (Row | SideRow | Chunk)[] {
  const out: (Row | SideRow | Chunk)[] = [];
  let i = 0;
  while (i < rows.length) {
    const first = rows[i]!;
    const fold = first.kind === 'fold' ? first : undefined;
    const start = fold === undefined ? i : i + 1;
    let end = start;
    while (end < rows.length && rows[end]!.kind !== 'fold') end += 1;
    const body = rows.slice(start, end);
    if (body.length === 0) {
      out.push(first);
      i = end;
      continue;
    }
    const blocks = body.flatMap((row) => ('block' in row ? [row.block] : []));
    const now = body.flatMap((row) => ('b' in row && row.b !== undefined ? [row.b] : []));
    const lines = now.length > 0 ? now : body.flatMap((row) => ('a' in row && row.a !== undefined ? [row.a] : []));
    out.push({ kind: 'chunk', ...(fold === undefined ? {} : { fold }), blocks: [blocks[0] ?? 0, blocks.at(-1) ?? 0], from: lines[0]! + 1, to: lines.at(-1)! + 1 }, ...body);
    i = end;
  }
  return out;
}

const pairsKnown = new WeakMap<Block, ReadonlyMap<number, number>>();
/** In a block: which of its new lines each old line became, where one says nearly the same (both from the block's start). */
export function pairsIn(change: Compared, block: Block): ReadonlyMap<number, number> {
  let pairs = pairsKnown.get(block);
  if (pairs === undefined) {
    const found = new Map<number, number>();
    if (block.del > 0 && block.add > 0) closest(change.old.lines.slice(block.a, block.a + block.del), change.now.lines.slice(block.b, block.b + block.add)).forEach((to, from) => to >= 0 && found.set(from, to));
    pairsKnown.set(block, (pairs = found));
  }
  return pairs;
}

/** How alike two lines are, 0 to 1, by the words they share: cheap, order left out. */
function likeness(before: string, after: string): number {
  const [a, b] = [before.trim(), after.trim()];
  if (a === b) return 1;
  if (a === '' || b === '' || a.length > LONGEST || b.length > LONGEST) return 0;
  const left = wordsOf(a).filter((word) => word.trim() !== '');
  const right = new Map<string, number>();
  let all = 0;
  for (const word of wordsOf(b)) if (word.trim() !== '') right.set(word, (right.get(word) ?? 0) + 1), (all += word.length);
  let shared = 0;
  for (const word of left) {
    all += word.length;
    const had = right.get(word) ?? 0;
    if (had > 0) right.set(word, had - 1), (shared += word.length);
  }
  return (2 * shared) / all;
}

/** A line this alike is the same line, changed. */
const ALIKE = 0.5;

/** For each of `before`, the one of `after` it became, keeping the order; -1 for none. The most alike altogether. */
export function closest(before: readonly string[], after: readonly string[]): number[] {
  const out = before.map(() => -1);
  // A block of hundreds of lines is another text, not lines changed one by one.
  if (before.length * after.length > 4000) return out;
  const width = after.length + 1;
  const best = new Float64Array((before.length + 1) * width);
  const alike = new Float64Array(before.length * after.length);
  for (let i = before.length - 1; i >= 0; i -= 1)
    for (let j = after.length - 1; j >= 0; j -= 1) {
      const like = likeness(before[i]!, after[j]!);
      alike[i * after.length + j] = like;
      best[i * width + j] = Math.max(best[(i + 1) * width + j]!, best[i * width + j + 1]!, like < ALIKE ? 0 : like + best[(i + 1) * width + j + 1]!);
    }
  let i = 0;
  let j = 0;
  while (i < before.length && j < after.length) {
    const like = alike[i * after.length + j]!;
    if (like >= ALIKE && best[i * width + j] === like + best[(i + 1) * width + j + 1]!) (out[i] = j), (i += 1), (j += 1);
    else if (best[i * width + j] === best[(i + 1) * width + j]) i += 1;
    else j += 1;
  }
  return out;
}

/** Words, Chinese and Japanese by the character, runs of spaces, and every other sign by itself. */
const WORDS = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{L}\p{N}\p{M}_]+|\s+|./gsu;
/** `\p{L}` holds the characters above too: a word is broken before and after them. */
const wordsOf = (text: string): string[] => (text.match(WORDS) ?? []).flatMap((word) => (word.length > 1 && CJK.test(word) ? (word.match(PIECES) ?? []) : [word]));
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u;
const PIECES = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[^\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]+/gu;

/** From where to where in a line (in characters as JavaScript counts them), end left out. */
export type Mark = readonly [number, number];

/** The words that changed between a line and what it became; undefined when too little stayed for that to say anything. */
export function wordMarks(before: string, after: string): { readonly before: readonly Mark[]; readonly after: readonly Mark[] } | undefined {
  if (before.length > LONGEST || after.length > LONGEST) return undefined;
  const a = wordsOf(before);
  const b = wordsOf(after);
  const blocks = compare({ lines: a, noEnd: false }, { lines: b, noEnd: false });
  let changed = 0;
  const spans = (words: readonly string[], at: (block: Block) => readonly [number, number]): Mark[] => {
    const starts = [0];
    for (const word of words) starts.push(starts.at(-1)! + word.length);
    const out: [number, number][] = [];
    for (const block of blocks) {
      const [from, size] = at(block);
      if (size === 0) continue;
      const [start, end] = [starts[from]!, starts[from + size]!];
      const last = out.at(-1);
      // Only a space between two changed words: one mark reads better than two.
      if (last !== undefined && words.slice(0, from).at(-1)?.trim() === '' && starts[from - 1] === last[1]) last[1] = end;
      else out.push([start, end]);
      changed += end - start;
    }
    return out;
  };
  const marks = { before: spans(a, (block) => [block.a, block.del]), after: spans(b, (block) => [block.b, block.add]) };
  return changed > (before.length + after.length) * 0.7 ? undefined : marks;
}

/** A line as far as it is drawn, and how many characters were left out. */
export function shown(line: string): { readonly text: string; readonly left: number } {
  return line.length <= LONGEST ? { text: line, left: 0 } : { text: line.slice(0, LONGEST), left: line.length - LONGEST };
}
