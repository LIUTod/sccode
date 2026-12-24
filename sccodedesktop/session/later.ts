/**
 * Words the person set to go after the turn at work: kept in order until it ends, seen and
 * taken back meanwhile. Not the words that go into the turn (`Session.send`), which reach its next step. They are in a
 * file of the session's folder while they wait, so that a computer switched off does not lose them; opened again, the
 * session has them waiting, and they go when the person says so or after its next turn.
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
  /** These words are in the record. */
  said(text: string): void;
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
  let waiting = kept(file);
  /** Taken out to be said, and not in the record yet: only in the file. */
  let going: readonly LaterWords[] = [];
  let given = Math.max(0, ...waiting.map((one) => one.n));
  const keep = (): void => {
    const all = [...going, ...waiting];
    try {
      if (all.length === 0) rmSync(file, { force: true });
      else {
        writeFileSync(`${file}.partial`, `${JSON.stringify(all, null, 2)}\n`);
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
      if (toSay) going = [...going, found];
      put(waiting.filter((one) => one !== found));
      return found;
    },
    said(text) {
      const left = going.filter((one) => !text.includes(one.text));
      if (left.length === going.length) return;
      going = left;
      keep();
    },
  };
}
