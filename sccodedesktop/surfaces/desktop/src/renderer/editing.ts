/**
 * The rules of changing a file in its window (`filepaper.tsx` draws it, `filedrafts.ts` keeps what is not saved): the
 * words are typed into a plain field, and the coloured sheet over it follows them. Which files; the sheet, of which
 * only the part that was changed is made again; indentation; a draft against the file on the disk.
 */

import { merged, toEdit } from '@sccode/session/textfile';

import { closedLines, plainHtml, spliced } from './colour.ts';
import type { FileView } from './projectfiles.ts';

/** Longer than this, a letter typed takes the field more than a frame (measured: 12 ms at 20,000 lines, 1.5 ms at 5,000). */
const LINES_MOST = 20_000;
const LINE_MOST = 10_000;

/** Why a file is only to be read here; undefined: it can be changed. */
export type Fixed = { readonly why: 'no-text' | 'encoding' } | { readonly why: 'lines' | 'line'; readonly n: number };
export function fixedBy(view: FileView): Fixed | undefined {
  if (view.text === undefined) return { why: 'no-text' };
  if (view.hash === undefined) return { why: 'encoding' };
  const lines = toEdit(view.text).split('\n');
  if (lines.length > LINES_MOST) return { why: 'lines', n: lines.length };
  const longest = lines.reduce((most, line) => Math.max(most, line.length), 0);
  return longest > LINE_MOST ? { why: 'line', n: longest } : undefined;
}

// ---------- the sheet

/** Lines of one block: those far from the view are not laid out until they come near. */
const BLOCK = 200;
/** A block that grew past this parts. */
const BLOCK_MOST = 400;
/** A change of more lines than this is drawn plain until its colours are there. */
const SPLICED_MOST = 2000;

export interface Block {
  /** The same as long as the block is: its element stays. */
  readonly id: number;
  /** As coloured HTML, each closed in itself. */
  readonly lines: readonly string[];
  /** How wide its widest line stands, in letters. */
  readonly widest: number;
}
export interface Sheet {
  readonly text: string;
  readonly words: readonly string[];
  readonly blocks: readonly Block[];
}

/** How wide a line stands, in letters: a Chinese one is two. */
export const widthOf = (line: string): number => line.length + (line.match(/[\u1100-\u115f\u2e80-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff00-\uff60]/g)?.length ?? 0) + (line.match(/\t/g)?.length ?? 0) * 3;
const widest = (words: readonly string[]): number => words.reduce((most, line) => Math.max(most, widthOf(line)), 0);

let ids = 0;
/** Blocks for these lines; the first may be the one they were in. */
function blocksOf(lines: readonly string[], words: readonly string[], id = (ids += 1)): Block[] {
  if (lines.length <= BLOCK_MOST) return [{ id, lines, widest: widest(words) }];
  const blocks: Block[] = [];
  for (let at = 0; at < lines.length; at += BLOCK) blocks.push({ id: at === 0 ? id : (ids += 1), lines: lines.slice(at, at + BLOCK), widest: widest(words.slice(at, at + BLOCK)) });
  return blocks;
}

/** `html`: its lines, coloured; without them it is plain. */
export function sheetOf(text: string, html: readonly string[] | undefined): Sheet {
  const words = text.split('\n');
  const lines = html?.length === words.length ? html : words.map(plainHtml);
  const blocks: Block[] = [];
  for (let at = 0; at < lines.length; at += BLOCK) blocks.push({ id: (ids += 1), lines: lines.slice(at, at + BLOCK), widest: widest(words.slice(at, at + BLOCK)) });
  return { text, words, blocks };
}

/** How many of these are the same from the beginning. */
function same(a: string, b: string, most: number, back = false): number {
  let n = 0;
  while (n < most && (back ? a.charCodeAt(a.length - 1 - n) === b.charCodeAt(b.length - 1 - n) : a.charCodeAt(n) === b.charCodeAt(n))) n += 1;
  return n;
}

/** The sheet with the text as it is now: what stayed keeps its blocks, and its colours. */
export function edited(sheet: Sheet, text: string): Sheet {
  if (text === sheet.text) return sheet;
  const [old, words] = [sheet.words, text.split('\n')];
  const least = Math.min(old.length, words.length);
  let from = 0;
  while (from < least && old[from] === words[from]) from += 1;
  let end = 0;
  while (end < least - from && old[old.length - 1 - end] === words[words.length - 1 - end]) end += 1;
  // Lines only taken or only added: the one beside them goes with them, so there is one to be in.
  if (from === old.length - end || from === words.length - end) {
    if (from > 0) from -= 1;
    else end -= 1;
  }
  const [oldEnd, newEnd] = [old.length - end, words.length - end];

  // The blocks the changed lines are in.
  let first = 0;
  let start = 0;
  while (start + sheet.blocks[first]!.lines.length <= from) start += sheet.blocks[first++]!.lines.length;
  let last = first;
  let stop = start + sheet.blocks[first]!.lines.length;
  while (stop < oldEnd) stop += sheet.blocks[++last]!.lines.length;
  const held = sheet.blocks.slice(first, last + 1).flatMap((block) => block.lines);

  let lines: readonly string[];
  if (Math.max(oldEnd, newEnd) - from > SPLICED_MOST) lines = words.slice(from, newEnd).map(plainHtml);
  else {
    const [was, now] = [old.slice(from, oldEnd).join('\n'), words.slice(from, newEnd).join('\n')];
    const most = Math.min(was.length, now.length);
    const before = same(was, now, most);
    const after = same(was, now, most - before, true);
    lines = closedLines(spliced(held.slice(from - start, oldEnd - start).join('\n'), before, was.length - after, now.slice(before, now.length - after)));
  }
  const all = [...held.slice(0, from - start), ...lines, ...held.slice(oldEnd - start)];
  const made = blocksOf(all, words.slice(start, start + all.length), sheet.blocks[first]!.id);
  return { text, words, blocks: [...sheet.blocks.slice(0, first), ...made, ...sheet.blocks.slice(last + 1)] };
}

/** With the colours worked out for its text; a block whose colours are as they were stays the same. */
export function recoloured(sheet: Sheet, html: readonly string[]): Sheet {
  if (html.length !== sheet.words.length) return sheet;
  let at = 0;
  const blocks = sheet.blocks.map((block) => {
    const lines = html.slice(at, (at += block.lines.length));
    return lines.every((line, n) => line === block.lines[n]) ? block : { ...block, lines };
  });
  return { ...sheet, blocks };
}

export function lineAt(text: string, at: number): { readonly line: number; readonly column: number } {
  let line = 0;
  let begins = 0;
  for (let next = text.indexOf('\n'); next >= 0 && next < at; next = text.indexOf('\n', next + 1)) {
    line += 1;
    begins = next + 1;
  }
  return { line, column: at - begins };
}

// ---------- indentation

/** What one step of indentation is in this file: how much deeper its lines go most often; where none do, what files of its kind have. */
export function indentOf(text: string, path: string): string {
  const steps = new Map<string, number>();
  let before = '';
  for (const [, space, rest] of text.slice(0, 200_000).matchAll(/^([ \t]*)(\S.?)/gm)) {
    // A line of a comment that stands under its star.
    if (space!.length % 2 === 1 && rest!.startsWith('*')) continue;
    if (space!.length > before.length && space!.startsWith(before)) {
      const step = space!.slice(before.length);
      const unit = step.startsWith('\t') ? '\t' : step;
      if (unit === '\t' || (unit.length <= 8 && unit.length >= 2 && !unit.includes('\t'))) steps.set(unit, (steps.get(unit) ?? 0) + 1);
    }
    before = space!;
  }
  const [most] = [...steps].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length);
  if (most !== undefined) return most[0];
  if (/(?:^|[/\\])(?:gnu)?makefile$|\.(?:go|mk)$/i.test(path)) return '\t';
  return /\.pyi?$/i.test(path) ? '    ' : '  ';
}

/** What a key does to the text: characters `from` to `to` give way to `put`, and then this is chosen. */
export interface Typed {
  readonly from: number;
  readonly to: number;
  readonly put: string;
  readonly select: readonly [number, number];
}

/** Tab, and Shift+Tab (`back`), with characters `from` to `to` chosen; undefined: nothing to take away. */
export function shifted(text: string, from: number, to: number, unit: string, back: boolean): Typed | undefined {
  if (!back && !text.slice(from, to).includes('\n')) {
    const put = unit === '\t' ? unit : ' '.repeat(unit.length - (lineAt(text, from).column % unit.length));
    return { from, to, put, select: [from + put.length, from + put.length] };
  }
  const start = text.lastIndexOf('\n', from - 1) + 1;
  // A choice that ends at a line's beginning does not hold that line.
  const last = to > from && text[to - 1] === '\n' ? to - 1 : to;
  const end = text.indexOf('\n', last) < 0 ? text.length : text.indexOf('\n', last);
  const step = unit === '\t' ? 4 : unit.length;
  let [first, moved] = [0, 0];
  const lines = text.slice(start, end).split('\n').map((line, at) => {
    const taken = back ? (/^\t/.exec(line)?.[0] ?? /^ */.exec(line)![0].slice(0, step)).length : 0;
    const added = back || line === '' ? '' : unit;
    if (at === 0) first = added.length - taken;
    moved += added.length - taken;
    return added + line.slice(taken);
  });
  if (moved === 0) return undefined;
  const put = lines.join('\n');
  const begins = Math.max(start, from + first);
  return { from: start, to: end, put, select: [begins, from === to ? begins : Math.max(begins, to + moved)] };
}

/** Enter: a new line, indented as the one the caret is in. */
export function newLine(text: string, at: number): string {
  const line = text.slice(text.lastIndexOf('\n', at - 1) + 1, at);
  return `\n${/^[ \t]*/.exec(line)![0]}`;
}

// ---------- a draft

/** What the person changed and did not save. */
export interface FileDraft {
  /** Which contents it was begun from, and their words. */
  readonly was: string;
  readonly base: string;
  readonly text: string;
  /** How its lines end, and whether the last one does: for making the file again when it is gone. */
  readonly ends: '\n' | '\r\n';
  readonly closed: boolean;
}

/** The draft once the words are these; undefined when they are the file's own. */
export function drafted(draft: FileDraft | undefined, view: FileView, text: string): FileDraft | undefined {
  const own = view.text ?? '';
  const from = draft ?? { was: view.hash ?? '', base: toEdit(own), text, ends: own.includes('\r\n') ? '\r\n' : '\n', closed: own.endsWith('\n') };
  return text === from.base ? undefined : { ...from, text };
}
/** Words as they are edited, their last line ended again: laid beside others, only the lines that say something else are others. */
export const ended = (text: string): string => (text === '' ? '' : `${text}\n`);
/** The whole file of a draft, to be made where there is none. */
export const wholeOf = ({ text, ends, closed }: FileDraft): string => text.replaceAll('\n', ends) + (closed ? ends : '');

/**
 * How the draft stands to the file as it is now. `kept`: it was begun from this file. `same`: the file says what the
 * draft does. `moved`: someone changed the file meanwhile, and the person is to choose: `theirs` is what it says now,
 * `both` the two changes together, where they do not meet; neither when it is not text any more.
 */
export type Stands = { readonly is: 'kept'; readonly draft: FileDraft } | { readonly is: 'same' } | { readonly is: 'moved'; readonly theirs?: string; readonly both?: string | undefined };
export function stands(draft: FileDraft, view: FileView): Stands {
  if (view.hash === draft.was) return { is: 'kept', draft };
  if (view.text === undefined || view.hash === undefined) return { is: 'moved' };
  const theirs = toEdit(view.text);
  if (theirs === draft.text) return { is: 'same' };
  if (theirs === draft.base) return { is: 'kept', draft: { ...draft, was: view.hash } };
  return { is: 'moved', theirs, both: merged(draft.base, draft.text, theirs) };
}
