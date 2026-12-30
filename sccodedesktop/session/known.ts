/**
 * What the model is told of the notes, worked out as they are read; their files stay as
 * they are. A note that rests on files says when one of them no longer holds what it did. Of more notes than fit, the
 * ones chosen, and how many more there are in which file, for the model to read when it needs them.
 */

import { statSync } from 'node:fs';
import { resolve } from 'node:path';

import { readNote } from '@sccode/home/format';
import { readRegular } from '@sccode/hands';

import { hashOfBytes } from './notes.ts';

/**
 * All notes together are given up to this many characters: about 4,000 tokens of English, 12,000 of Chinese. They go
 * with every request of every session, so beyond that they cost more room than most of them are worth in any one task.
 */
export const NOTES_CHARACTERS = 12_000;
/** The largest file looked into again, as when the note was kept. */
const LARGEST = 64 * 1024 * 1024;

export interface NotesFile {
  readonly path: string;
  readonly text: string;
  /** The project the notes are about: what their files are named from. Without it, only whole paths are looked at. */
  readonly base?: string | null;
}

/** What files held when last looked into, by path: read again only when their size or time changed. */
const held = new Map<string, { readonly mark: string; readonly hash: string | undefined }>();

/** How a file stands against the hash a note has of it; undefined when it holds the same, or cannot be told. */
function since(path: string, hash: string): 'changed' | 'gone' | undefined {
  let mark: string;
  try {
    const { size, mtimeMs, ctimeMs } = statSync(path);
    mark = `${String(size)} ${String(mtimeMs)} ${String(ctimeMs)}`;
  } catch (error) {
    const { code } = error as NodeJS.ErrnoException;
    return code === 'ENOENT' || code === 'ENOTDIR' ? 'gone' : undefined;
  }
  let known = held.get(path);
  if (known?.mark !== mark) {
    const opened = readRegular(path, [], LARGEST);
    known = { mark, hash: opened.kind === 'file' ? hashOfBytes(opened.bytes) : undefined };
    held.set(path, known);
  }
  return known.hash === undefined || known.hash === hash ? undefined : 'changed';
}

/** What became of a file a note rests on; undefined when it holds what it did, or cannot be told. */
export function fileState(file: { readonly path: string; readonly hash: string }, base: string | null | undefined): 'changed' | 'gone' | undefined {
  if (base === null) return undefined;
  const whole = resolve(base ?? '/', file.path);
  return base === undefined && whole !== file.path ? undefined : since(whole, file.hash);
}

/** A line of notes as the model is given it: with what became of its files, when that is something. */
function marked(line: string, base: string | null | undefined): string {
  const files = readNote(line)?.files;
  if (files === undefined) return line;
  const states = files.map((file) => fileState(file, base));
  return states.includes('changed') ? `${line} · its file has changed since` : states.includes('gone') ? `${line} · its file is gone` : line;
}

/** Which goes first when not all fit: the person's own words, then corrections and decisions, then the rest; the newest before older. */
function rank(line: string): readonly [number, string] {
  const note = readNote(line);
  if (note === undefined || note.by === 'person') return [0, note?.date ?? '9'];
  return [note.kind === 'correction' || note.kind === 'decision' ? 1 : 2, note.date];
}

/** The text of each file as the model is given it. */
export function notesShown(files: readonly NotesFile[]): string[] {
  const lines = files.flatMap((file, at) => file.text.split('\n').map((line, place) => ({ at, place, line, shown: marked(line, file.base) })));
  const total = lines.reduce((sum, one) => sum + one.shown.length + 1, 0);
  let chosen = lines;
  if (total > NOTES_CHARACTERS) {
    let left = NOTES_CHARACTERS;
    const ranked = lines.filter((one) => one.line.trim() !== '').map((one) => ({ one, rank: rank(one.line) }));
    ranked.sort((a, b) => a.rank[0] - b.rank[0] || b.rank[1].localeCompare(a.rank[1]) || b.one.at - a.one.at || b.one.place - a.one.place);
    const kept = new Set<(typeof lines)[number]>();
    for (const { one } of ranked) {
      if (one.shown.length + 1 > left) continue;
      left -= one.shown.length + 1;
      kept.add(one);
    }
    chosen = lines.filter((one) => kept.has(one));
  }
  return files.map((file, at) => {
    const its = chosen.filter((one) => one.at === at).map((one) => one.shown);
    if (chosen === lines) return its.join('\n');
    const more = file.text.split('\n').filter((line) => line.trim() !== '').length - its.length;
    return [...its, ...(more === 0 ? [] : [`(${String(more)} more in ${file.path})`])].join('\n');
  });
}
