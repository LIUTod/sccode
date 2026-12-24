/**
 * The memory's ruler: how often the person has to say a correction again, and which turns
 * a correction was said in. Read from the notes by rule, never by a model: the ruler is
 * outside what it measures. Two corrections are the same when the later one says so, or word for word: one that takes
 * another back has nearly all of its words ("list the files first", "no need to list the files first").
 */

import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import { readNote, type Note } from '@sccode/home/format';

export type { Note } from '@sccode/home/format';

/** The notes in a file's text: lines in the notes' own shape; the person's own lines are left alone. */
export const readNotes = (text: string): Note[] => text.split('\n').flatMap((line) => readNote(line) ?? []);

/** Every note in a notes folder and the folders in it, in no particular order, but those the person deleted; none when there is no folder. */
export function notesIn(folder: string): Note[] {
  if (!existsSync(folder)) return [];
  const found: Note[] = [];
  for (const name of readdirSync(folder)) {
    const path = join(folder, name);
    if (statSync(path).isDirectory()) found.push(...notesIn(path));
    else if (name.endsWith('.md')) found.push(...readNotes(readFileSync(path, 'utf8')).filter((note) => note.deleted === undefined));
  }
  return found;
}

/** Words to compare by: latin words and numbers, and each CJK character on its own. */
export const wordsIn = (text: string): ReadonlySet<string> => new Set(text.toLowerCase().match(/[a-z0-9]+|[㐀-鿿豈-﫿]/g) ?? []);

/** How far two texts say the same, by their words: those they share, of all of them. */
export function shared(one: ReadonlySet<string>, two: ReadonlySet<string>): number {
  let both = 0;
  for (const word of one) if (two.has(word)) both += 1;
  const all = one.size + two.size - both;
  return all === 0 ? 0 : both / all;
}
export const overlap = (a: string, b: string): number => shared(wordsIn(a), wordsIn(b));

const plain = (text: string): string => text.toLowerCase().replace(/\s+/g, ' ').trim().replace(/[.。!！;；]+$/u, '');
/** Word for word the same, but for case, spaces and the mark at the end. Whether other words mean the same is a model's to say. */
export const sameSentence = (a: string, b: string): boolean => plain(a) === plain(b);

/**
 * The corrections, and those that say again what an earlier one said: each later one paired with the first it
 * repeats. `share`: of all corrections, how many were said again (the aim is none).
 */
export function repeatedCorrections(notes: readonly Note[]): { readonly total: number; readonly repeated: readonly { readonly earlier: Note; readonly later: Note }[]; readonly share: number } {
  const corrections = notes.filter((note) => note.kind === 'correction').sort((a, b) => a.date.localeCompare(b.date));
  const repeated: { earlier: Note; later: Note }[] = [];
  corrections.forEach((later, index) => {
    const before = corrections.slice(0, index);
    const { again } = later;
    const named = again === undefined ? [] : before.filter((one) => one.session === again.session && one.turn === again.turn);
    // More than one may have been said in that turn: the one most alike.
    const earlier = named.sort((a, b) => overlap(b.text, later.text) - overlap(a.text, later.text))[0] ?? before.find((one) => sameSentence(one.text, later.text));
    if (earlier !== undefined) repeated.push({ earlier, later });
  });
  return { total: corrections.length, repeated, share: corrections.length === 0 ? 0 : repeated.length / corrections.length };
}

/** The turns of a session a correction was said in. */
export function correctedTurns(notes: readonly Note[], session: string): Set<number> {
  return new Set(notes.filter((note) => note.kind === 'correction' && note.session === session && note.turn !== undefined).map((note) => note.turn!).sort((a, b) => a - b));
}
