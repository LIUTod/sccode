/**
 * Words the person set to go after the turn at work: kept in order until it ends, seen and taken back meanwhile. They are in a file of the session's folder while they wait, so that a computer switched off does
 * not lose them; opened again, the session has them waiting, and they go when the person says so or after its next turn.
 * The words that go into the turn (`Session.send`) are in that file too, and nowhere else, until the record has them: a
 * step may run for an hour before they reach it.
 */

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

import type { Part } from '@sccode/home/format';
import { renameOver } from '@sccode/home/store';

export interface LaterWords {
  /** Its number, never used again in this session's life. */
  readonly n: number;
  readonly text: string;
  readonly parts?: readonly Part[];
}

export interface Later {
  list(): readonly LaterWords[];
  add(text: string, parts?: readonly Part[]): void;
  /** Takes one out, the first when no number is given; undefined when it is not there (it has gone already). `toSay`: it is said now, and stays in the file until the record has it. */
  take(n?: number, toSay?: boolean): LaterWords | undefined;
  /** Said now, into the turn at work or as the beginning of one: in the file until the record has them. */
  saying(text: string, at: string, parts?: readonly Part[]): void;
  /** Those said at that moment (`saying`) were taken back before the record had them. */
  unsaid(at: string): void;
  /** These words are in the record, with these pictures and files. */
  said(text: string, parts?: readonly Part[]): void;
  /** The record could not take the words being said: they wait again, before the others. */
  back(): void;
}

/** What waited when the session was last open; nothing when the file cannot be read as that. */
function kept(file: string): readonly LaterWords[] {
  try {
    const read = existsSync(file) ? (JSON.parse(readFileSync(file, 'utf8')) as unknown) : [];
    return Array.isArray(read) ? read.filter((one: Partial<LaterWords> | null): one is LaterWords => typeof one?.n === 'number' && typeof one.text === 'string' && (one.parts === undefined || Array.isArray(one.parts))) : [];
  } catch {
    return [];
  }
}

export function openLater(file: string, changed: () => void): Later {
  const read = kept(file);
  let given = Math.max(0, ...read.map((one) => one.n));
  // Those that were on their way wait like the others now, each with a number of its own.
  let waiting: readonly LaterWords[] = read.map((one) => (one.n > 0 ? one : { ...one, n: (given += 1) }));
  /** Being said, and not in the record yet: only in the file. `at`: when, once they are said. */
  let going: readonly { readonly words: LaterWords; readonly at?: string }[] = [];
  /** The one taken out last to be said, until it is. */
  let taken: LaterWords | undefined;
  const keep = (): void => {
    const all = [...going.map((one) => one.words), ...waiting];
    try {
      if (all.length === 0) rmSync(file, { force: true });
      else {
        writeFileSync(`${file}.partial`, `${JSON.stringify(all, null, 2)}\n`, { flush: true });
        renameOver(`${file}.partial`, file);
      }
    } catch {
      // A full disk, or one that cannot be written: they wait here, as long as the program runs.
    }
  };
  const put = (next: readonly LaterWords[]): void => {
    waiting = next;
    keep();
    changed();
  };
  return {
    list: () => waiting,
    add: (text, parts) => put([...waiting, { n: (given += 1), text, ...(parts === undefined || parts.length === 0 ? {} : { parts }) }]),
    take(n, toSay = false) {
      const found = n === undefined ? waiting[0] : waiting.find((one) => one.n === n);
      if (found === undefined) return undefined;
      if (toSay) going = [...going, { words: (taken = found) }];
      put(waiting.filter((one) => one !== found));
      return found;
    },
    saying(text, at, parts) {
      const already = taken?.text === text ? taken : undefined;
      taken = undefined;
      if (already !== undefined) going = going.map((one) => (one.words === already ? { ...one, at } : one));
      else {
        // No number: none of those that wait.
        going = [...going, { words: { n: 0, text, ...(parts === undefined || parts.length === 0 ? {} : { parts }) }, at }];
        keep();
      }
    },
    unsaid(at) {
      const left = going.filter((one) => one.at !== at);
      if (left.length === going.length) return;
      going = left;
      keep();
    },
    said(text, parts = []) {
      // In their order, and each once: said twice, the same words are two. With what went with them, or a picture without words would be found in any.
      let from = 0;
      const there = parts.map((part) => JSON.stringify(part));
      const left = going.filter(({ words }) => {
        const at = text.indexOf(words.text, from);
        const its = (words.parts ?? []).map((part) => there.indexOf(JSON.stringify(part)));
        if (at < 0 || its.includes(-1)) return true;
        from = at + words.text.length;
        for (const one of its) there[one] = '';
        return false;
      });
      if (left.length === going.length) return;
      going = left;
      keep();
    },
    back() {
      if (going.length === 0) return;
      const again = going.map(({ words }) => (words.n > 0 ? words : { ...words, n: (given += 1) }));
      going = [];
      taken = undefined;
      put([...again, ...waiting]);
    },
  };
}
