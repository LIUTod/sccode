/**
 * What git ignores in one checkout and another of the same project has not, or has otherwise: a settings file with keys
 * in it, notes, what a build wrote. No commit holds these, so nothing else would tell of them when the checkout goes.
 */

import { lstat, open, readdir, readlink, unlink } from 'node:fs/promises';
import { basename, join } from 'node:path';

/** The first of them by name, folders with a slash at the end; `more`: how many besides. */
export interface OnlyHere {
  readonly paths: readonly string[];
  readonly more?: number;
  /** The time was up before all were looked at: there may be others. */
  readonly unsure?: true;
}
/** Ignored things that say nothing of work done: made again by a command, or by the system. */
export const REMADE: ReadonlySet<string> = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache', '.DS_Store', 'Thumbs.db']);

const CHUNK = 1 << 20;
class Late extends Error {}

/** `there` has all that `here` has, the same; links are compared, not followed. */
async function alike(here: string, there: string, inTime: () => void): Promise<boolean> {
  inTime();
  const own = await lstat(here);
  if (own.isDirectory()) {
    for (const name of await readdir(here)) if (!REMADE.has(name) && !(await alike(join(here, name), join(there, name), inTime))) return false;
    return true;
  }
  const other = await lstat(there);
  if (own.isSymbolicLink()) return other.isSymbolicLink() && (await readlink(here)) === (await readlink(there));
  if (!own.isFile() || !other.isFile() || own.size !== other.size) return false;
  const [one, two] = [await open(here), await open(there).catch(() => undefined)];
  try {
    const [left, right] = [Buffer.alloc(CHUNK), Buffer.alloc(CHUNK)];
    for (let at = 0; at < own.size; at += CHUNK) {
      inTime();
      const [a, b] = await Promise.all([one.read(left, 0, CHUNK, at), two?.read(right, 0, CHUNK, at)]);
      if (b === undefined || a.bytesRead !== b.bytesRead || left.compare(right, 0, b.bytesRead, 0, a.bytesRead) !== 0) return false;
    }
    return two !== undefined;
  } finally {
    await one.close();
    await two?.close();
  }
}

/** Of `ignored`, as git lists them in `here`, those that `there` has not just so; files with keys first. Undefined: none. */
export async function onlyHere(here: string, there: string, ignored: readonly string[], until: number, most: number): Promise<OnlyHere | undefined> {
  const inTime = (): void => {
    if (Date.now() >= until) throw new Late();
  };
  const found: string[] = [];
  let unsure = false;
  for (const [at, path] of ignored.entries()) {
    // A folder with nothing but ignored things in it is listed before them.
    if (REMADE.has(basename(path)) || ignored[at + 1]?.startsWith(path) === true) continue;
    try {
      if (!(await alike(join(here, path), join(there, path), inTime))) found.push(path);
    } catch (error) {
      if (error instanceof Late) {
        unsure = true;
        break;
      }
      // Not there, or not to be read: it cannot be told to be the same.
      found.push(path);
    }
  }
  if (found.length === 0) return unsure ? { paths: [], unsure } : undefined;
  const keys = (path: string): boolean => basename(path).startsWith('.env');
  const paths = [...found.filter(keys), ...found.filter((path) => !keys(path))];
  return { paths: paths.slice(0, most), ...(paths.length > most ? { more: paths.length - most } : {}), ...(unsure ? { unsure } : {}) };
}

/** Lets go of every link in a folder, not of what it leads to: on Windows what deletes a folder may go through one (`node_modules` as a junction). */
export async function unlinked(folder: string): Promise<void> {
  for (const one of await readdir(folder, { withFileTypes: true })) {
    if (one.isSymbolicLink()) await unlink(join(folder, one.name));
    else if (one.isDirectory()) await unlinked(join(folder, one.name));
  }
}
