/**
 * Where the hands may write, where nothing may, and what may not even be read.
 *
 *
 * - writable: the project; the agent's own wall (`skills/` in the home); the caches tools keep; what the person adds.
 * Caches are here, not in scratch, because what lands in them runs later in other projects: read-only closes them.
 * - scratch: temporary folders, nobody's work; read-only still lets a command write here.
 * - walls: the whole sccode home — the record, the notes and seed (they change only through their own hands), the
 * way to the model services (`models.json`, `keys.json`), and anything added there later. No key opens them.
 * - fixed: the folders above the home, which must not be renamed (that would carry the home away from its walls).
 * - unreadable: the keys, and what signs the person in (the browser's folder), so nothing the agent runs can hand them on
 * (`home/store/closed.ts`, where the window's files take them from as well).
 * - closed: the service's socket. Whoever connects to it speaks as the person: it answers approvals, opens terminals
 * that nothing shuts in, changes settings. A wall stops writing a file, not connecting to a socket, so it is said apart.
 *
 * Entries nest: the most specific path decides (the home is a wall, `skills/` inside it is writable; a project in a
 * temporary folder is the work). At the same path, a wall wins.
 */

import { lstatSync, realpathSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { basename, dirname, join, resolve, win32 } from 'node:path';

import { OWN, UNREADABLE } from '@sccode/home/closed';
import { servicePlace } from '@sccode/home/place';
import { asCompared as fold, inside } from '@sccode/home/within';

export { inside };

export interface Places {
  readonly writable: readonly string[];
  readonly scratch: readonly string[];
  readonly walls: readonly string[];
  readonly fixed: readonly string[];
  readonly unreadable: readonly string[];
  /** Sockets nothing shut in may connect to. */
  readonly closed: readonly string[];
  /** The network is out of reach altogether. */
  readonly offline?: true;
}

export interface Where {
  /** The project the session works in. */
  readonly project: string;
  /** The sccode home (`~/.sccode`). */
  readonly home: string;
  /** The person's own home folder; the caches live under it. */
  readonly user?: string;
  /** More places the person said may be written. */
  readonly alsoWritable?: readonly string[];
}

/**
 * Caches of common tools, under the person's home folder. Never a folder on PATH (pnpm's global folder holds
 * programs the person's own terminal runs): only the store inside it.
 */
export const CACHES: readonly string[] = [
  '.cache',
  '.npm',
  '.pnpm-store',
  '.local/share/pnpm/store',
  '.yarn/berry/cache',
  '.bun/install/cache',
  '.cargo/registry',
  '.cargo/git',
  'go/pkg/mod',
  '.m2/repository',
  '.gradle/caches',
  'Library/Caches',
  'Library/pnpm/store',
  'AppData/Local/npm-cache',
  'AppData/Local/pnpm/store',
];

/** Temporary folders of this system. */
export function temporary(): string[] {
  const own = tmpdir();
  if (process.platform === 'win32') return [own];
  return [own, '/tmp', '/var/tmp'];
}

/** On macOS, the per-user cache folder beside the temporary one (`…/T`, `…/C`): compilers keep caches there. */
function systemCaches(): string[] {
  const own = tmpdir();
  return process.platform === 'darwin' && basename(own) === 'T' ? [join(dirname(own), 'C')] : [];
}

/** The folders above `path`, up to the root. */
export function above(path: string): string[] {
  const found: string[] = [];
  for (let at = dirname(path); ; at = dirname(at)) {
    found.push(at);
    if (dirname(at) === at) return found;
  }
}

/**
 * A cache or temporary folder as it really is, or nothing when the folder is a link someone other than the system made.
 * These folders are writable, so a command shut in to them can put a link in their place (`~/.cache` pointing at the
 * home folder, say); followed when the next session draws its table, that link would make everything it points at
 * writable. Links the system made (`/tmp` on macOS, owned by root) are followed. On Windows every link is left out.
 */
function ownFolder(path: string): string[] {
  try {
    const found = lstatSync(path);
    if (found.isSymbolicLink() && (process.platform === 'win32' || found.uid !== 0)) return [];
  } catch {
    // Not there yet: written as it will be.
  }
  return [real(path)];
}

/** Where this home's service listens. None on Windows (a pipe, and nothing shuts commands in there yet), nor for a home too deep to have one. */
function serviceSockets(home: string): string[] {
  if (process.platform === 'win32') return [];
  try {
    return [...new Set([home, real(home)].map((one) => real(servicePlace(one).socket)))];
  } catch {
    return [];
  }
}

export function placesFor(where: Where): Places {
  const user = where.user ?? homedir();
  const home = real(where.home);
  return {
    writable: [real(where.project), join(home, OWN), ...CACHES.flatMap((cache) => ownFolder(join(user, cache))), ...systemCaches().flatMap(ownFolder), ...(where.alsoWritable ?? []).map(real)],
    scratch: temporary().flatMap(ownFolder),
    walls: [home],
    fixed: above(home),
    unreadable: UNREADABLE.map((name) => join(home, name)),
    closed: serviceSockets(where.home),
  };
}

/** A path as the system will see it: links followed for the part that exists, the rest appended. */
export function real(path: string): string {
  const absolute = resolve(path);
  let existing = absolute;
  const rest: string[] = [];
  for (;;) {
    try {
      const found = realpathSync.native(existing);
      return rest.length === 0 ? found : join(found, ...rest.reverse());
    } catch {
      const parent = dirname(existing);
      if (parent === existing) return absolute;
      rest.push(basename(existing));
      existing = parent;
    }
  }
}

export type Kind = 'wall' | 'writable' | 'scratch';

/** Every entry of the table with its kind, least specific first; at the same path a wall comes last, so it wins. */
export function entries(places: Places): { readonly path: string; readonly kind: Kind }[] {
  const all = [
    ...places.scratch.map((path) => ({ path, kind: 'scratch' as const })),
    ...places.writable.map((path) => ({ path, kind: 'writable' as const })),
    ...places.walls.map((path) => ({ path, kind: 'wall' as const })),
  ];
  const rank = { scratch: 0, writable: 1, wall: 2 };
  return all.sort((a, b) => a.path.length - b.path.length || rank[a.kind] - rank[b.kind]);
}

/** What the lock says about writing `path`: the most specific entry that holds it decides; none means outside (ask). */
export function writeVerdict(path: string, places: Places): Kind | 'outside' {
  const target = real(path);
  if (places.fixed.some((folder) => fold(folder) === fold(target))) return 'wall';
  let verdict: Kind | 'outside' = 'outside';
  for (const entry of entries(places)) if (inside(target, entry.path)) verdict = entry.kind;
  return verdict;
}

/** The table while read-only: scratch only; the work joins the walls. */
export function readOnly(places: Places): Places {
  return { ...places, writable: [], walls: [...places.walls, ...places.writable] };
}

/** The table for a command that only looks: read-only, without the network, and `hidden` (files holding keys it did not name) out of its sight. */
export function looking(places: Places, hidden: readonly string[] = []): Places {
  return { ...readOnly(places), unreadable: [...places.unreadable, ...hidden], offline: true };
}

/** What everything is under: one root, and on Windows one for each drive, and for each network folder the table has something in. */
function roots(places: Places, platform: NodeJS.Platform): string[] {
  if (platform !== 'win32') return ['/'];
  const drives = Array.from({ length: 26 }, (_, letter) => `${String.fromCharCode(65 + letter)}:\\`);
  const network = [...places.writable, ...places.walls].map((path) => win32.parse(path).root).filter((root) => root.startsWith('\\\\'));
  return [...drives, ...new Set(network)];
}

/** The table for what the person let through without the lock: everything, but the walls and the keys still hold. */
export function unlocked(places: Places, platform: NodeJS.Platform = process.platform): Places {
  return { ...places, writable: [...roots(places, platform), ...places.writable] };
}

export function readable(path: string, places: Places): boolean {
  const target = real(path);
  return !places.unreadable.some((file) => inside(target, file));
}
