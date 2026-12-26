/**
 * A file, written whole beside the place it is for, put there by its name.
 *
 * Windows refuses that while any other program has one of the two open, if only to read it: what looks for viruses in a
 * file just written, the system's own index, a server that reads again what changed. Mostly they let go of it in a
 * moment, so there it is tried again for a little. On the other systems it is done, or refused for good, at once.
 * Taking a file away is refused in the same way.
 *
 * The name may be on the disk before the words are: where the power went then, the file is there and empty. What a person
 * set, or said and is still waiting, is written with `flush: true` first; what can be made again is not, as it takes some
 * milliseconds each time.
 */

import { renameSync, rmSync } from 'node:fs';

const HELD: ReadonlySet<string | undefined> = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** How long is waited before each other try (ms). */
const WAITS: readonly number[] = [10, 20, 50, 100, 200, 400];

/** What it stands on: this system's, but for a check. */
export interface Renaming {
  readonly platform?: NodeJS.Platform;
  readonly rename?: (from: string, to: string) => void;
}
export interface Removing {
  readonly platform?: NodeJS.Platform;
  readonly remove?: (path: string) => void;
}

/** Tries, and before each other try says how long to wait; throws what no waiting helps. */
function* tries(act: () => void, platform: NodeJS.Platform = process.platform): Generator<number, void> {
  for (const wait of platform === 'win32' ? WAITS : []) {
    try {
      return act();
    } catch (error) {
      if (!HELD.has((error as NodeJS.ErrnoException).code)) throw error;
    }
    yield wait;
  }
  act();
}
const atOnce = (all: Iterable<number>): void => {
  for (const wait of all) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, wait);
};

/** For the small files sccode keeps: done, or failed, when this returns. */
export function renameOver(from: string, to: string, { platform, rename = renameSync }: Renaming = {}): void {
  atOnce(tries(() => rename(from, to), platform));
}

/** A small file sccode kept, taken away: gone, or refused, when this returns. */
export function removeHeld(path: string, { platform, remove = (one) => rmSync(one, { force: true }) }: Removing = {}): void {
  atOnce(tries(() => remove(path), platform));
}

/** For a file of the person's, or a large one: all else goes on meanwhile. */
export async function renameOverSoon(from: string, to: string, { platform, rename = renameSync }: Renaming = {}): Promise<void> {
  for (const wait of tries(() => rename(from, to), platform)) await new Promise((again) => setTimeout(again, wait));
}
