/**
 * The model's words from the stream to the record, as one row that never changes element:
 * the key a turn's answer keeps from its first streamed character to its line in the record, the clock that
 * reveals what has arrived, and the blocks Markdown is worked out in.
 */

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

/** The longest frame the clock counts, two at 60 Hz: one counted longer, the first after a quiet while, would show a piece at once. */
const LONGEST_FRAME_MS = 34;
/** The least that is kept back, as the time it takes to come out, and the most; once all of it has arrived, no more than this. */
const LEAST_KEPT_MS = 250;
const MOST_KEPT_MS = 800;
const ENDS_MS = 160;
/** Nothing for longer than this is a pause, not the time between two gusts. */
const PAUSE_MS = 1200;
/** However little there is, it comes out no slower than this, in code units per ms. */
const SLOWEST = 0.03;

/** How an answer is let out: services send words in gusts, and a person reads them at one pace. */
export interface Pace {
  /** How much of it is out; between two characters as well. */
  readonly out: number;
  /** In code units per ms. */
  readonly speed: number;
  readonly arrived: number;
  /** How long ago the last of it arrived, and how far apart the gusts are. */
  readonly since: number;
  readonly apart: number;
}
export const paceFrom = (shown: number): Pace => ({ out: shown, speed: SLOWEST, arrived: shown, since: 0, apart: 0 });

/**
 * The pace after a frame of `elapsedMs`. Of what has arrived, so much is kept back as bridges the gaps between the
 * gusts, and the speed is led to what empties that in the same time: it changes slowly, and never stops between two
 * gusts. With less motion asked for, all of it is out.
 */
export function paced({ out, speed, arrived, since, apart }: Pace, now: { readonly arrived: number; readonly ended: boolean }, elapsedMs: number, lessMotion: boolean): Pace {
  const came = now.arrived > arrived;
  const waited = since + elapsedMs;
  const gap = came && arrived > 0 && waited < PAUSE_MS ? Math.max(waited, apart * 0.97) : apart;
  const next = { arrived: now.arrived, since: came ? 0 : waited, apart: gap };
  if (lessMotion) return { ...next, out: now.arrived, speed };
  const ms = Math.min(elapsedMs, LONGEST_FRAME_MS);
  const kept = now.ended ? ENDS_MS : Math.min(MOST_KEPT_MS, Math.max(LEAST_KEPT_MS, gap * 1.5));
  const led = speed + ((now.arrived - out) / kept - speed) * (1 - Math.exp((-2 * ms) / kept));
  const then = Math.max(SLOWEST, led);
  return { ...next, out: Math.min(now.arrived, out + then * ms), speed: then };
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

/** A last line that says only what the next words will be, if anything: an item, a heading, a quote, a rule, the line under a heading, a fence with its language. */
const BEGUN = /^(?:>\s*)*(?:(?:(?:[-*+]|\d{1,9}[.)]?)\s*)?(?:#{1,6}|[-=*_]*)|(?:`{3,}|~{3,})[^`]*)$/;
/** The room around it is taken off first: looked for with the rest, each space would be tried in every place. */
const onlyBegun = (line: string): boolean => BEGUN.test(line.trim());
/** A link whose address has not all arrived. */
const HALF_A_LINK = /!?\[([^\]]*)\]\([^)]*$/;

/**
 * Half-written marks as they will be: what is in bold or code is so from its first letter, with no stars or ticks seen
 * that go again, and a line that has only begun is not drawn yet, or the one over it would turn into a heading, or an
 * item into a list within itself, for the moment until its words come.
 */
export function settled(block: string): string | undefined {
  const at = block.lastIndexOf('\n') + 1;
  const [before, line] = [block.slice(0, at), block.slice(at)];
  const without = before.trim() === '' ? undefined : before.replace(/\n$/, '');
  if (endsInCode(before)) return endsInCode(block) && /^\s*(?:`+|~+)\s*$/.test(line) ? without : block;
  if (line === '') return block;
  if (onlyBegun(line)) return without;
  let its = line.replace(HALF_A_LINK, '$1').replace(/[*_~`\\]+$/, '');
  if (onlyBegun(its)) return without;
  // Code first: stars in it are its own.
  const code = its.split('`');
  const open = code.length % 2 === 0;
  const said = code.filter((_, n) => n % 2 === 0 && !(open && n === code.length - 1)).join('');
  const odd = (mark: string): boolean => said.split(mark).length % 2 === 0;
  if (open) its += '`';
  for (const mark of ['**', '~~']) if (odd(mark)) its = `${its.trimEnd()}${mark}`;
  return before + its;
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
    const whole = arrived(block);
    const shown = whole === undefined ? undefined : settled(whole);
    return shown === undefined ? [] : [{ text: shown, plain: endsInCode(shown) }];
  });
}
