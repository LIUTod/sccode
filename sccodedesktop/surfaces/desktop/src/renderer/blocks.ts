/**
 * The model's words in blocks, so Markdown is worked out once per block: a
 * block ends at a blank line outside a code fence. While words stream in, every block but the last is finished and
 * stays as drawn; only the last is read again as it grows. An unclosed fence runs to the end, as Markdown says, so code
 * shows as code while it is written.
 */

import { fenceInfo } from './fileplace.ts';

const FENCE = /^ {0,3}(`{3,}|~{3,})/;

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
  let [at, begins] = [0, 0];
  const end = (): void => {
    if (current.length === 0) return;
    blocks.push(current.join('\n'));
    starts.push(begins);
    current = [];
  };
  /** The fence that is open: its character and length; a closing fence is at least as long. */
  let open: { readonly char: string; readonly length: number } | undefined;
  for (const line of text.split('\n')) {
    const from = at;
    at += line.length + 1;
    const fence = FENCE.exec(line)?.[1];
    if (fence !== undefined) {
      if (open === undefined) open = { char: fence[0]!, length: fence.length };
      else if (fence[0] === open.char && fence.length >= open.length && line.trim() === fence) open = undefined;
    }
    if (open === undefined && fence === undefined && line.trim() === '') {
      end();
      continue;
    }
    if (current.length === 0) begins = from;
    current.push(line);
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
