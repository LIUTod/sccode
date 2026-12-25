/**
 * A lock in the home: a file naming the process that holds it (`holder.ts`), there whole or not at all. A lock whose
 * process is gone is taken over.
 *
 * Taking over is reading an old lock and putting one's own in its place. Two programs doing that at once must not both
 * come out holding it: the second would put away not the old lock but the one the first has just made, and both would
 * write. So it is done one program at a time, under a lock of the system's own on a file kept for that (`guard`; it is
 * SQLite's, which is there on every system), let go by the system itself when its program dies. A lock nobody holds is
 * taken without it.
 */

import { linkSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { holderGone, type Holder } from './holder.ts';
import type { Home } from './home.ts';
import { removeHeld } from './over.ts';
import { sqlite } from './search-read.ts';

/** The file taking over a lock in this home is done under. Nothing is in it, and it may go like the rest of `derived/`. */
export const guardIn = (home: Pick<Home, 'derived'>): string => join(home.derived, 'taking-over');

/** What a lock says of its holder; one that cannot be read names nobody. */
type Said = Partial<Holder> & { readonly [more: string]: unknown };

/** Windows does not put a file in the place of one that another program has open, if only to read it: in a moment it does. */
const OPEN_ELSEWHERE: ReadonlySet<string | undefined> = new Set(['EPERM', 'EACCES', 'EBUSY']);
/** How often it is tried again when the lock changed hands in between. */
const TRIES = 50;
/** How long another may take to put its lock in place: it is a moment's work. */
const GUARD_MS = 5000;

const textOf = (path: string): string | undefined => {
  try {
    return readFileSync(path, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
};
const saidIn = (text: string): Said => {
  try {
    const read = JSON.parse(text) as unknown;
    return typeof read === 'object' && read !== null ? (read as Said) : {};
  } catch {
    // Cut short by a program that died while it wrote.
    return {};
  }
};

/** Not to be taken away (Windows, while another program has it open), it stays: no reason not to hold the lock, or not to go on once it is let go of. */
const away = (path: string): void => {
  try {
    removeHeld(path);
  } catch {
    // Said above.
  }
};

/** Does this while no other program does anything under the same guard. */
function alone<T>(guard: string, act: () => T): T {
  const carried = sqlite();
  if (carried === undefined) return act();
  mkdirSync(dirname(guard), { recursive: true });
  const db = new carried.DatabaseSync(guard);
  try {
    db.exec(`pragma busy_timeout = ${String(GUARD_MS)}`);
    db.exec('begin exclusive');
    return act();
  } finally {
    // Ends what was begun; nothing was written.
    db.close();
  }
}

/**
 * Takes the lock at `path` as `me` (its token is its own), or says who holds it. `gone`: whose it was before, when that
 * one ended without letting go. `isGone`: how that is told.
 */
export function takeLock(path: string, me: { readonly token: string; readonly [more: string]: unknown }, guard: string, isGone: (holder: Said) => boolean = (holder) => holderGone(holder)): { readonly gone?: Said } | { readonly heldBy: Said & { readonly pid: number } } {
  const mine = JSON.stringify(me);
  const aside = `${path}.${me.token}`;
  let last: unknown;
  try {
    writeFileSync(aside, mine);
    for (let tried = 0; tried < TRIES; tried += 1) {
      let links = true;
      try {
        linkSync(aside, path);
        return {};
      } catch (error) {
        // Not there already, then: a file system with no links.
        links = (error as NodeJS.ErrnoException).code === 'EEXIST';
      }
      const there = textOf(path);
      if (there === undefined && links) continue;
      const holder = there === undefined ? {} : saidIn(there);
      if (!isGone(holder)) return { heldBy: holder as Said & { readonly pid: number } };
      const taken = alone(guard, () => {
        // Another was here first: whoever has it now is asked about anew.
        if (textOf(path) !== there) return false;
        try {
          if (there === undefined) writeFileSync(path, mine, { flag: 'wx' });
          else renameSync(aside, path);
          return true;
        } catch (error) {
          last = error;
          const { code } = error as NodeJS.ErrnoException;
          if (code === 'EEXIST' || OPEN_ELSEWHERE.has(code)) return false;
          throw error;
        }
      });
      if (taken) return there === undefined ? {} : { gone: holder };
    }
  } catch (error) {
    last = error;
  } finally {
    away(aside);
  }
  throw new Error(`${path} could not be taken (${last instanceof Error ? last.message : 'others take it and let go of it all the time'})`);
}

/** Why the lock at `path` is no longer the one with this token; undefined while it is. `taken`: it is another holder's now; else it is not there, or cannot be read, and why. */
export function lost(path: string, token: string): 'taken' | { readonly why: string } | undefined {
  try {
    const there = textOf(path);
    if (there === undefined) return { why: `ENOENT: ${path} is not there` };
    return saidIn(there).token === token ? undefined : 'taken';
  } catch (error) {
    return { why: error instanceof Error ? error.message : String(error) };
  }
}

/** Lets go of it while it is still this one's. One that stays names a process that is gone, once this one has ended: it is taken over. */
export function letGo(path: string, token: string): void {
  if (lost(path, token) === undefined) away(path);
}
