/**
 * The model's words from the stream to the record, as one row that never changes element:
 * the key a turn's answer keeps from its first streamed character to its line in the record, the clock that
 * reveals what has arrived, and the blocks Markdown is worked out in.
 */

import { reveal } from '@sccode/session/words';

import { blocksOf, endsInCode } from './blocks.ts';

/** A turn's n-th answer: the same while it streams and once it is in the record. */
export const wordsKey = (turn: number, index: number): string => `${String(turn)}:w${String(index)}`;

/** What the keys need of a turn's items: which of them are the model's words. */
export interface ItemLike {
  readonly kind: string;
  readonly who?: string;
}

const isAnswer = (item: ItemLike): boolean => item.kind === 'words' && item.who === 'agent';

/** The key of each of a turn's items that is the model's words (undefined for the others). */
export function answerKeys(turn: number, items: readonly ItemLike[]): (string | undefined)[] {
  let index = 0;
  return items.map((item) => (isAnswer(item) ? wordsKey(turn, index++) : undefined));
}

/** The key of each of a turn's items; `prefix`: of a turn carried from another session. */
export function keysOf({ n, items }: { readonly n: number; readonly items: readonly (ItemLike & { readonly line: number })[] }, prefix = ''): string[] {
  const answers = answerKeys(n, items);
  return items.map((item, at) => `${prefix}${answers[at] ?? `${String(n)}:${String(item.line)}`}`);
}

/** The key of the words streaming now: the turn's next answer, the one they become in the record. */
export const liveKey = (turn: number, items: readonly ItemLike[]): string => wordsKey(turn, items.filter(isAnswer).length);

/**
 * The longest frame the clock counts: two frames at 60 Hz. `reveal` catches up with what is behind in about 100 ms, so
 * a frame counted longer than that (the first after a quiet while) would show everything at once.
 */
const LONGEST_FRAME_MS = 34;

/** How much of what arrived is shown after a frame of `elapsedMs`; with less motion asked for, all of it. */
export function nextShown(shown: number, arrived: number, elapsedMs: number, lessMotion: boolean): number {
  if (lessMotion) return arrived;
  return reveal(shown, arrived, Math.min(elapsedMs, LONGEST_FRAME_MS));
}

/** The most an answer has said when its row is first drawn, if it is drawn from its beginning. */
const BEGINNING = 240;

/**
 * How much of an answer is shown when its row is first drawn. One that has only begun is let out from its beginning;
 * one further on, or whose row did not come while its conversation was in view (`came`), is gone back to (its tab, or
 * its place in the conversation) and has been there: all of it stands at once, or it would be written out again before
 * the person's eyes, and the view would jump with it.
 */
export const firstShown = (arrived: number, streaming: boolean, came = true): number => (streaming && came && arrived <= BEGINNING ? 0 : arrived);

/** The first `shown` code units, never ending inside a character made of two. */
export function visibleText(text: string, shown: number): string {
  if (shown >= text.length) return text;
  const last = text.charCodeAt(shown - 1);
  const end = last >= 0xd800 && last <= 0xdbff ? shown + 1 : shown;
  return text.slice(0, end);
}

export interface BlockState {
  readonly text: string;
  /** Code in it is left uncoloured: a fence still open while the words stream. */
  readonly plain: boolean;
}

const RULE = /^\|?[ \t]*:?-+:?[ \t]*(\|[ \t]*:?-+:?[ \t]*)*\|?[ \t]*$/;

/**
 * The last block of words still arriving, as far as it is shown. A table grows by whole rows: a row is not read as
 * half of one, and the table is worked out again once per row instead of with every few characters. What begins as a
 * table's head is held back until the line under it says whether it is one. In an item of a list it stands after a
 * blank line of its block.
 */
function arrived(block: string): string | undefined {
  if (!block.includes('|')) return block;
  const all = block.split('\n');
  const from = all.findLastIndex((line) => line.trim() === '') + 1;
  if (!(from === 0 ? /^ {0,3}\|/ : /^\s*\|/).test(all[from]!) || (from > 0 && endsInCode(block))) return block;
  const lines = all.slice(from).map((line) => line.trimStart());
  const before = all.slice(0, from).join('\n').trimEnd();
  if (lines.length === 1 || (lines.length === 2 && /^[\s|:-]*$/.test(lines[1]!))) return before === '' ? undefined : before;
  return RULE.test(lines[1]!) ? all.slice(0, -1).join('\n') : block;
}

/**
 * The words as blocks; while they stream, the last block's open fence stays plain so colouring does not run on it.
 * `split`: how the words are split, when their earlier state is known (`growingBlocks`).
 */
export function blockStates(text: string, streaming: boolean, split: (text: string) => readonly string[] = blocksOf): BlockState[] {
  const blocks = split(text);
  if (!streaming) return blocks.map((block) => ({ text: block, plain: false }));
  return blocks.flatMap((block, at) => {
    if (at < blocks.length - 1) return [{ text: block, plain: false }];
    const shown = arrived(block);
    return shown === undefined ? [] : [{ text: shown, plain: endsInCode(shown) }];
  });
}
