/**
 * What a step's result comes to in numbers: lines changed, lines read, results found. The hands word their results for
 * the model; the numbers are read off those words here, once: by a face for a step it has whole (`stepview.ts`), and for
 * the workbench, which is told a step without its words (`doing.ts`, `crew.ts`). What the words do not say is left out.
 * Pure: a page runs it too.
 */

import { verbOf, type Verb } from './words.ts';

export interface Came {
  readonly added?: number;
  readonly removed?: number;
  /** Lines of a file read. */
  readonly lines?: number;
  /** What a folder holds. */
  readonly entries?: number;
  /** Results of a search. */
  readonly found?: number;
}

export const linesIn = (text: string): number => (text === '' ? 0 : text.replace(/\n$/, '').split('\n').length);

/** What was read: a part of a file's lines, all of them, or a folder; undefined: a picture, or nothing that is counted. */
export function readIn(text: string): { readonly from: number; readonly to: number; readonly all: number } | { readonly entries: number } | { readonly lines: number } | undefined {
  const part = /\n\(lines (\d+)–(\d+) of (\d+)(?:; written in \S+)?\)$/.exec(text);
  if (part !== null) return { from: Number(part[1]), to: Number(part[2]), all: Number(part[3]) };
  const entries = / is a folder with (\d+) entries:/.exec(text)?.[1];
  if (entries !== undefined) return { entries: Number(entries) };
  return /^\s*1\t/.test(text) ? { lines: linesIn(text.replace(/\n\(written in \S+\)$/, '')) } : undefined;
}

/** In how many places a text was put for another, where it was in more than one. */
export const placesIn = (text: string): number | undefined => {
  const places = / in (\d+) places; the first:/.exec(text)?.[1];
  return places === undefined ? undefined : Number(places);
};

/** Lines added and taken away, as far as the call itself says; nothing for a file replaced (its change says). */
export function changedIn(verb: Verb, args: unknown, text: string): { readonly added: number; readonly removed: number } | undefined {
  const { old_string: before, new_string: after, content } = (args ?? {}) as Record<string, unknown>;
  if (verb === 'edit' && typeof before === 'string' && typeof after === 'string') {
    const times = placesIn(text) ?? 1;
    const [a, b] = [before.split('\n'), after.split('\n')];
    let start = 0;
    while (start < a.length && start < b.length && a[start] === b[start]) start += 1;
    let end = 0;
    while (end < a.length - start && end < b.length - start && a[a.length - 1 - end] === b[b.length - 1 - end]) end += 1;
    return { added: (b.length - start - end) * times, removed: (a.length - start - end) * times };
  }
  if (verb === 'write' && typeof content === 'string' && text.startsWith('Created ')) return { added: linesIn(content), removed: 0 };
  return undefined;
}

/** A page's words without the frame around them (`hands/fence.ts`), and what came after it. */
export function pageIn(text: string): string {
  const frame = /\[([0-9a-f]{8})\]\n([\s\S]*)\n\[\/\1\]/.exec(text);
  return frame === null ? text : frame[2]!;
}

/** What a search of the web found (`hands/search.ts`), as its list says it. */
export function foundIn(text: string): readonly { readonly title: string; readonly url: string; readonly text: string }[] {
  const lines = pageIn(text).split('\n');
  return lines.flatMap((line, at) => {
    const title = /^\d+\. (.+)$/.exec(line)?.[1];
    const url = /^ {3}(https?:\/\/\S+)$/.exec(lines[at + 1] ?? '')?.[1];
    return title === undefined || url === undefined ? [] : [{ title, url, text: /^ {3}(.+)$/.exec(lines[at + 2] ?? '')?.[1] ?? '' }];
  });
}

/** What a step that was done comes to; undefined: its words name no number. */
export function cameOf(tool: string, args: unknown, text: string): Came | undefined {
  const verb = verbOf(tool);
  if (verb === 'read') {
    const read = readIn(text);
    return read === undefined || !('from' in read) ? read : { lines: read.to - read.from + 1 };
  }
  return verb === 'search' ? { found: foundIn(text).length } : changedIn(verb, args, text);
}

/** A result's words, its pictures left out. */
export const wordsOfResult = (result: { readonly text?: string; readonly parts?: readonly { readonly type: string; readonly text?: string }[] } | undefined): string =>
  result?.text ?? (result?.parts ?? []).flatMap((part) => (part.type === 'text' && part.text !== undefined ? [part.text] : [])).join('\n');
