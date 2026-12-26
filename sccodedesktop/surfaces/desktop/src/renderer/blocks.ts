/**
 * The model's words in blocks, so Markdown is worked out once per block: a block ends at a blank line outside a code
 * fence and a formula, and in a list only where what follows is not in its last item. While words stream in, every
 * block but the last is finished and stays as drawn; only the last is read again as it grows. An unclosed fence runs to
 * the end, as Markdown says, so code shows as code while it is written.
 */

import { fenceInfo } from './fileplace.ts';

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

/** The mark of a list's item, and what stands between it and the words. */
const ITEM = /^( {0,3}(?:[-*+]|\d{1,9}[.)]))([ \t]+|$)/;
/** What stands before the words of a line in a list: its own place, and the marks of items that begin on it. */
const BEFORE = /^\s*(?:(?:[-*+]|\d{1,9}[.)])\s+)*/;

/** With more words than this, its code left out, a list ends at a blank line all the same: what is read again with every few words has an end. */
const LONGEST = 6000;

/** How far in the words of a line begin. */
function indentOf(line: string): number {
  let at = 0;
  for (const one of line) {
    if (one === ' ') at += 1;
    else if (one === '\t') at += 4 - (at % 4);
    else break;
  }
  return at;
}

/** What a block is in the middle of, from the lines of it read so far. */
class Within {
  /** The fence that is open: its character and length; a closing fence is at least as long. `listed`: it stands in an item, as far in as that. */
  #fence: { readonly char: string; readonly length: number; readonly listed: boolean } | undefined;
  /** The formula that is open, or two dollar signs without their second; `over`: they stood alone on their line, and it goes on over blank ones. */
  #formula: { readonly over: boolean } | undefined;
  /** How far in the words of the last item of its list begin: what follows a blank line no less far in is in it. */
  #item = 0;
  /** How many words it has outside code. */
  #words = 0;

  get code(): boolean {
    return this.#fence !== undefined;
  }
  /** Whether a blank line is one like any other here. */
  get open(): boolean {
    return this.#fence !== undefined || this.#formula?.over === true;
  }
  /** Whether a line after a blank one goes on with the list. What folds is put together over blocks of its own (`wordparts.ts`). */
  takes(line: string): boolean {
    return this.#item > 0 && this.#words < LONGEST && indentOf(line) >= this.#item && !/^\s*<details/i.test(line);
  }
  read(line: string): void {
    if (this.#fence !== undefined) {
      const { char, length, listed } = this.#fence;
      const fence = FENCE.exec(listed ? line.trimStart() : line)?.[1];
      if (fence !== undefined && fence[0] === char && fence.length >= length && line.trim() === fence) this.#fence = undefined;
      return;
    }
    this.#words += line.length;
    const item = this.#formula?.over === true || (this.#item > 0 && indentOf(line) >= this.#item) ? null : ITEM.exec(line);
    if (item !== null) {
      const [mark, after] = [item[1]!.length, indentOf(' '.repeat(item[1]!.length) + item[2]!) - item[1]!.length];
      this.#item = mark + (after >= 1 && after <= 4 ? after : 1);
    }
    if (!/`{3}|~{3}|\$\$/.test(line)) return;
    const listed = this.#item > 0;
    const words = listed ? line.replace(BEFORE, '') : line;
    const fence = this.#formula?.over === true ? undefined : FENCE.exec(words)?.[1];
    if (fence !== undefined) this.#fence = { char: fence[0]!, length: fence.length, listed };
    else if (line.split('$$').length % 2 === 0) this.#formula = this.#formula === undefined ? { over: /^ {0,3}\$\$\s*$/.test(words) } : undefined;
  }
}

/** Whether a block ends inside a code fence that has not closed. */
export function endsInCode(block: string): boolean {
  const within = new Within();
  for (const line of block.split('\n')) within.read(line);
  return within.code;
}

interface Split {
  readonly blocks: string[];
  /** Where each block begins. */
  readonly starts: number[];
  /** Where the last block begins. */
  readonly last: number;
}

function split(text: string): Split {
  const blocks: string[] = [];
  const starts: number[] = [];
  let current: string[] = [];
  /** Blank lines after it: its own only where it goes on after them. */
  let blank: string[] = [];
  let within = new Within();
  let [at, begins] = [0, 0];
  const end = (): void => {
    if (current.length === 0) return;
    blocks.push(current.join('\n'));
    starts.push(begins);
    [current, within] = [[], new Within()];
  };
  for (const line of text.split('\n')) {
    const from = at;
    at += line.length + 1;
    if (line.trim() === '' && !within.open) {
      if (current.length > 0) blank.push(line);
      continue;
    }
    if (blank.length > 0) {
      if (within.takes(line)) current.push(...blank);
      else end();
      blank = [];
    }
    if (current.length === 0) begins = from;
    current.push(line);
    within.read(line);
  }
  end();
  return { blocks, starts, last: starts.at(-1) ?? 0 };
}

export const blocksOf = (text: string): string[] => split(text).blocks;

/** The blocks with where each begins, and whether it begins with code. */
export function blocksAt(text: string): { readonly text: string; readonly at: number; readonly code: boolean }[] {
  const { blocks, starts } = split(text);
  return blocks.map((block, n) => ({ text: block, at: starts[n]!, code: FENCE.test(block) }));
}

/**
 * The blocks of words that grow: given the words so far each time, it reads again only from where the last block
 * begins, and the finished ones stay the very same strings. Words that are not the last ones grown are read whole.
 */
export function growingBlocks(): (text: string) => string[] {
  let was = '';
  let had: Pick<Split, 'blocks' | 'last'> = { blocks: [], last: 0 };
  return (text) => {
    if (text === was) return had.blocks;
    if (was === '' || !text.startsWith(was)) had = split(text);
    else {
      const tail = split(text.slice(had.last));
      // Nothing ended or began: the finished blocks and the one that grew.
      had = { blocks: [...had.blocks.slice(0, -1), ...tail.blocks], last: had.last + tail.last };
    }
    was = text;
    return had.blocks;
  };
}

export interface Fence {
  readonly language?: string;
  /** The file it is from, when its first line names one. */
  readonly file?: string;
  readonly text: string;
  readonly closed: boolean;
}

/**
 * A block that is one code fence and nothing else, read without the Markdown parser: long code would otherwise be
 * parsed whole again with every few characters. Whatever needs the parser (an indented fence, a formula, words before
 * or after it) is left to it.
 */
export function soleFence(block: string): Fence | undefined {
  const opening = /^(`{3,}|~{3,})[ \t]*([^\n]*)(?:\n|$)/.exec(block);
  if (opening === null) return undefined;
  const [whole, fence, info] = [opening[0], opening[1]!, opening[2]!.trim()];
  if (fence[0] === '`' && info.includes('`')) return undefined;
  const { language = '', file } = fenceInfo(info);
  if (language === 'math') return undefined;
  const closing = new RegExp(`(^|\\n) {0,3}\\${fence[0]!}{${String(fence.length)},}[ \\t]*(?=\\n|$)`).exec(block.slice(whole.length));
  const rest = block.slice(whole.length);
  if (closing !== null && closing.index + closing[0].length < rest.length) return undefined;
  return { ...(language === '' ? {} : { language }), ...(file === undefined ? {} : { file }), text: closing === null ? rest : rest.slice(0, closing.index), closed: closing !== null };
}
