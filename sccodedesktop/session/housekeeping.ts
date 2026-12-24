/**
 * The home as something the person keeps: how much room each kind of thing in it takes,
 * clearing what can be fetched or worked out again, and a copy of it all in one folder of their choosing.
 */

import { existsSync } from 'node:fs';
import { cp, mkdir, opendir, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';

import { UNREADABLE } from '@sccode/home/closed';
import type { Home } from '@sccode/home/store';

/** The kinds a home's room is told by: what was said and done, undo's copies, the copies of projects sessions work in, what it knows, the browser's own, what can be made again, and the rest. */
export type RoomKind = 'sessions' | 'undo' | 'copies' | 'knowledge' | 'browser' | 'caches' | 'other';
export interface Room {
  readonly kind: RoomKind;
  readonly bytes: number;
}

const kindOf = (parts: readonly string[]): RoomKind => {
  switch (parts[0]) {
    // Deleted ones wait in `trash/` for thirty days (`home/store/shelf.ts`), and take room until then.
    case 'sessions':
    case 'trash':
      return parts[2] === 'snapshots' ? 'undo' : 'sessions';
    case 'notes':
    case 'skills':
    case 'skill-settings':
    case 'history':
    case 'seed.md':
      return 'knowledge';
    case 'copies':
      return 'copies';
    case 'browser':
      return 'browser';
    case 'derived':
      return 'caches';
    default:
      return 'other';
  }
};

/** How much room the home takes, by kind; what cannot be read is not counted, links are not followed. */
export async function roomOf(home: Home): Promise<Room[]> {
  const sums: Record<RoomKind, number> = { sessions: 0, undo: 0, copies: 0, knowledge: 0, browser: 0, caches: 0, other: 0 };
  const walk = async (folder: string, parts: readonly string[]): Promise<void> => {
    try {
      for await (const entry of await opendir(folder)) {
        const path = join(folder, entry.name);
        const here = [...parts, entry.name];
        if (entry.isDirectory()) await walk(path, here);
        else if (entry.isFile()) sums[kindOf(here)] += await stat(path).then((found) => found.size, () => 0);
      }
    } catch {
      // Gone meanwhile, or not readable.
    }
  };
  await walk(home.root, []);
  return (Object.keys(sums) as RoomKind[]).map((kind) => ({ kind, bytes: sums[kind] }));
}

/**
 * What in `derived/` is cleared on asking: only names known to be made again by themselves while the service runs. The
 * catalogue is fetched when next needed; logs of earlier days are only for looking back. What another part keeps open
 * there (an index) is its own to rebuild.
 */
const CLEARED: readonly RegExp[] = [/^model-catalog\.json$/, /^service-\d{4}-\d{2}-\d{2}\.log$/];

/** Clears what can be made again; gives how many bytes that freed. Today's log is being written, and stays. */
export async function clearCaches(home: Home, now: Date): Promise<number> {
  const today = `service-${now.toISOString().slice(0, 10)}.log`;
  let freed = 0;
  if (!existsSync(home.derived)) return 0;
  for await (const entry of await opendir(home.derived)) {
    if (entry.name === today || !CLEARED.some((known) => known.test(entry.name))) continue;
    const path = join(home.derived, entry.name);
    const size = await stat(path).then((found) => found.size, () => 0);
    try {
      await rm(path, { recursive: true });
      freed += size;
    } catch {
      // In use (Windows): it stays.
    }
  }
  return freed;
}

/** Left out of a copy: keys and sign-ins, checkouts of projects, sessions the person deleted, and what belongs to the running program or is made again. */
const LEFT_OUT = new Set([...UNREADABLE, 'browser', 'copies', 'trash', 'derived', 'run', 'service.lock', 'service.sock']);

/** Copies the home into a new folder in `to`; gives that folder. Keys, services' settings that hold them, the browser's sign-ins and deleted sessions are not in it. */
export async function copyHome(home: Home, to: string, now: Date): Promise<string> {
  if (!isAbsolute(to) || !(await stat(to).then((found) => found.isDirectory(), () => false))) throw new Error(`${to} is not a folder on this computer`);
  const inside = relative(home.root, to);
  if (inside === '' || (!inside.startsWith('..') && !isAbsolute(inside))) throw new Error('the copy cannot go into the home itself');
  const name = `sccode-${now.toISOString().slice(0, 10)}`;
  let target = join(to, name);
  for (let n = 2; existsSync(target); n += 1) target = join(to, `${name}-${String(n)}`);
  await mkdir(target);
  await cp(home.root, target, {
    recursive: true,
    verbatimSymlinks: true,
    filter: async (from) => {
      const parts = relative(home.root, from).split(sep);
      if (parts[0] !== undefined && LEFT_OUT.has(parts[0])) return false;
      if (parts.at(-1) === 'writer.lock' || parts.at(-1)?.endsWith('.partial') === true) return false;
      // Sockets and the like cannot be copied.
      return stat(from).then((found) => found.isFile() || found.isDirectory(), () => false);
    },
  });
  return target;
}
