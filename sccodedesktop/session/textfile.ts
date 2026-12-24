/**
 * A text file a person edits: the text as it is typed in, and two changes of one text
 * brought together. Pure, and a face uses it too; the file's own bytes are `textbytes.ts`.
 */

import { compare, type Block } from './linediff.ts';

/** The text as it is edited: every line ends in a line feed, and the end the file closes with is left off (it stays as it was). */
export const toEdit = (text: string): string => text.replace(/\r\n?/g, '\n').replace(/\n$/, '');

/** The new lines with the ends the old ones had: a line that stayed keeps its own, one that came has the end of the one before it. */
export function withEnds(was: string, now: string): string {
  const [lines, ends]: [string[], string[]] = [[], []];
  for (const [, line, end] of was.matchAll(/([^\r\n]*)(\r\n|\n|\r|$)/g)) {
    // The match after the last end is no line.
    if (line === '' && end === '' && lines.length > 0) break;
    lines.push(line!);
    ends.push(end!);
  }
  const old = toEdit(was);
  if (old === now) return was;
  if (now === '') return '';
  const usual = ends.find((end) => end !== '') ?? '\n';
  const next = now.split('\n');
  const from = kept(old.split('\n'), next);
  let out = '';
  let before = usual;
  next.forEach((line, at) => {
    const own = from[at] === undefined ? undefined : ends[from[at]!];
    const end = own === undefined || own === '' ? before : own;
    // The last line ends as the file did.
    out += line + (at < next.length - 1 ? end : (ends.at(-1) ?? '') === '' ? '' : end);
    before = end;
  });
  return out;
}

const blocksOf = (old: readonly string[], now: readonly string[]): Block[] => compare({ lines: old, noEnd: false }, { lines: now, noEnd: false });
/** For each new line, which old one it is; undefined for one that came. One that took another's place counts as that one. */
function kept(old: readonly string[], now: readonly string[]): (number | undefined)[] {
  const from: (number | undefined)[] = [];
  let a = 0;
  for (const block of [...blocksOf(old, now), { a: old.length, b: now.length, del: 0, add: 0 }]) {
    while (from.length < block.b) from.push(a++);
    for (let i = 0; i < block.add; i += 1) from.push(i < block.del ? block.a + i : undefined);
    a = block.a + block.del;
  }
  return from;
}

/**
 * Two changes of one text brought together, line by line; undefined where they are at the same place, or touch: which
 * of them holds there is not for a program to say.
 */
export function merged(base: string, mine: string, theirs: string): string | undefined {
  const [from, one, other] = [base.split('\n'), mine.split('\n'), theirs.split('\n')];
  const [ours, others] = [blocksOf(from, one), blocksOf(from, other)];
  const out: string[] = [];
  let at = 0;
  let [i, j] = [0, 0];
  const take = (block: Block, lines: readonly string[]): void => {
    out.push(...from.slice(at, block.a), ...lines.slice(block.b, block.b + block.add));
    at = block.a + block.del;
  };
  while (i < ours.length || j < others.length) {
    const [a, b] = [ours[i], others[j]];
    if (a !== undefined && b !== undefined && a.a <= b.a + b.del && b.a <= a.a + a.del) {
      const same = a.a === b.a && a.del === b.del && a.add === b.add && one.slice(a.b, a.b + a.add).every((line, n) => line === other[b.b + n]);
      if (!same) return undefined;
      take(a, one);
      i += 1;
      j += 1;
    } else if (b === undefined || (a !== undefined && a.a < b.a)) {
      take(a!, one);
      i += 1;
    } else {
      take(b, other);
      j += 1;
    }
  }
  return [...out, ...from.slice(at)].join('\n');
}
