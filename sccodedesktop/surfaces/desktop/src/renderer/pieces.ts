/**
 * A very long answer in pieces, each a row of the conversation of its own (`conversation.tsx`), so that only those
 * near the view are drawn, as with everything else in it (`windowing.ts`). Where one ends is decided by what stands
 * before it alone: an answer cut while it streams is cut at the same places in the record, and what is being read
 * stays where it is. Pure.
 */

import { blocksAt } from './blocks.ts';

/** The first piece is as long as most answers are, so those stay one row; the rest are some two screens each. */
const FIRST = 9000;
const NEXT = 3000;
/** A piece rather ends before a heading, but no longer than this, in its lengths, for one. */
const LONGEST = 1.5;

const HEADING = /^ {0,3}#{1,6}[ \t]/;
/** Its notes, and the addresses of links that go by a name, stand at the end of an answer, and its marks and links lead there: it stays whole. */
const NOTED = /^ {0,3}\[(?:\^[^\]\s]+\]:|[^[\]\n]+\]:[ \t]*<?https?:)/m;

const folds = (block: string): number => (block.match(/<details(?:\s[^>]*)?>/gi) ?? []).length - (block.match(/<\/details>/gi) ?? []).length;

/** Where the pieces after the one that begins at `from` begin. */
function cutsAfter(text: string, from: number): number[] {
  const cuts: number[] = [];
  let began = from;
  /** Inside something folded: it is one thing, opened and closed whole. */
  let depth = 0;
  for (const { text: block, at, code } of blocksAt(from === 0 ? text : text.slice(from))) {
    const size = from + at - began;
    const long = began === 0 ? FIRST : NEXT;
    if (depth <= 0 && (size >= long * LONGEST || (size >= long && HEADING.test(block)))) {
      began = from + at;
      cuts.push(began);
    }
    if (!code) depth += folds(block);
  }
  return cuts;
}

/** Where each piece of an answer but the first begins; none: it is one row. */
export const cutsOf = (text: string): readonly number[] => (text.length < FIRST || NOTED.test(text) ? NONE : cutsAfter(text, 0));
const NONE: readonly number[] = [];

/** The same for words that grow: given the words so far each time; the same list while no piece has ended since. */
export function growingCuts(): (text: string) => readonly number[] {
  let was = '';
  let cuts = NONE;
  return (text) => {
    if (text === was) return cuts;
    if (!text.startsWith(was)) [was, cuts] = ['', NONE];
    const from = cuts.at(-1) ?? 0;
    // A block begins on a new line: without one since the last time, nothing can have ended.
    const looks = text.length - from >= (from === 0 ? FIRST : NEXT) && text.includes('\n', Math.max(0, was.length - 1));
    was = text;
    if (!looks) return cuts;
    const more = cutsAfter(text, from);
    if (more.length > 0) cuts = [...cuts, ...more];
    return cuts;
  };
}

/** The pieces themselves, without the blank lines between them. */
export const piecesAt = (text: string, cuts: readonly number[]): readonly string[] => (cuts.length === 0 ? [text] : [0, ...cuts].map((from, n) => text.slice(from, cuts[n]).trimEnd()));

const ON = '~';
/** The key of a piece: the answer's own for the first (its row goes on being the one it was), and from it for the rest. */
export const pieceKey = (answer: string, n: number): string => (n === 0 ? answer : `${answer}${ON}${String(n)}`);
/** The answer a row's key belongs to. */
export const answerOfKey = (key: string): string => key.replace(/~\d+$/, '');
