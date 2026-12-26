/**
 * A session with a long record is opened by a window a part at a time, so that neither the window nor the service, and
 * with it every other session, stands still for it: first the turns at its end, to be seen at once, then the record
 * from its beginning, then the session itself with what was written since. What was read of it is kept until then.
 */

import { statSync } from 'node:fs';

import type { Line } from '@sccode/home/format';
import { RecordInParts, type ReadRecord, type SessionFolder } from '@sccode/home/store';

import { transcript } from './transcript.ts';

/** A record of fewer bytes goes to the window in one. */
export const LONG = 2 << 20;
/** How much of its end is read for the turns shown at first, and up to how much where these are fewer than `LEAST`. */
const END = 1 << 18;
const FURTHER = 1 << 22;
const LEAST = 8;
/** Not asked for more of it for so long: the window went away. */
const KEPT_MS = 30_000;

export interface Part {
  readonly lines: readonly Line[];
  readonly more: boolean;
}

export class Openings {
  readonly #read = new Map<string, { readonly record: RecordInParts; readonly parts: (readonly Line[])[]; drop?: NodeJS.Timeout }>();

  #of(folder: SessionFolder) {
    const its = this.#read.get(folder.id) ?? { record: new RecordInParts(folder), parts: [] };
    this.#read.set(folder.id, its);
    clearTimeout(its.drop);
    its.drop = setTimeout(() => this.#read.delete(folder.id), KEPT_MS).unref();
    return its;
  }

  /** The turns it stands on at its end, by lines that are all there is of them; none while the last is not over. */
  glance(folder: SessionFolder): readonly Line[] {
    // Opened again since, and written to: its end is another.
    if (this.#read.get(folder.id)?.record.whole(sizeOf(folder)) === false) this.#read.delete(folder.id);
    const { record } = this.#of(folder);
    for (let bytes = END; ; bytes *= 4) {
      const lines = record.end(bytes);
      const last = lines.findLast(({ kind }) => kind === 'turn-start' || kind === 'turn-end');
      if (last?.kind === 'turn-start') return [];
      const from = lines.findIndex(({ kind }) => kind === 'turn-start');
      const tail = from < 0 ? [] : lines.slice(from);
      const shown = transcript(tail).turns.length;
      if (shown >= LEAST || bytes >= FURTHER) return shown === 0 ? [] : tail;
    }
  }

  part(folder: SessionFolder, n: number): Part {
    const { record, parts } = this.#of(folder);
    while (parts.length <= n && record.more) parts.push(record.next());
    return { lines: parts[n] ?? [], more: n < parts.length - 1 || record.more };
  }

  /** The record, where all of it was read and nothing was written since; it is not kept any longer. */
  take(folder: SessionFolder): ReadRecord | undefined {
    const its = this.#read.get(folder.id);
    clearTimeout(its?.drop);
    this.#read.delete(folder.id);
    return its === undefined || its.record.more || !its.record.whole(sizeOf(folder)) ? undefined : its.record.read();
  }
}
const sizeOf = (folder: SessionFolder): number => statSync(folder.records, { throwIfNoEntry: false })?.size ?? 0;
