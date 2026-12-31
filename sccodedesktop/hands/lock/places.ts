/**
 * Where the hands may write, where nothing may, and what may not even be read.
 *
 *
 * - writable: the project, and what git writes for it where that lies elsewhere (`repository.ts`); the agent's own wall
 * (`skills/` in the home); the caches tools keep; what the person adds.
 * Caches are here, not in scratch, because what lands in them runs later in other projects: read-only closes them.
 * - scratch: temporary folders, nobody's work; read-only still lets a command write here.
 * - kept: in what may be written, what may not: it is asked about like any other place outside.
 * - forbidden: where a rule of the person's forbids writing. Nothing in it may be written, whatever is said here of what
 * it holds, by what runs without the lock either.
 * - opened: folders outside the project the person opened to what commands run (`opened.ts`). Nothing brings back what
 * is deleted there.
 * - walls: the whole sccode home — the record, the notes and seed (they change only through their own hands), the
 * way to the model services (`models.json`, `keys.json`), and anything added there later. No key opens them.
 * - fixed: the folders above the home, which must not be renamed (that would carry the home away from its walls).
 * - unreadable: the keys, and what signs the person in (the browser's folder), so nothing the agent runs can hand them on
 * (`home/store/closed.ts`, where the window's files take them from as well).
 * - shut: of those, what a task done again is not to find, by its path or by a pattern (`session/redo.ts`). A command that
 * names it is refused too, by its words (`shutNamed`): so it is told before anything runs, and where nothing shuts commands in.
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

import { repositoryOver } from './repository.ts';

export { inside };

export interface Places {
  readonly writable: readonly string[];
  readonly scratch: readonly string[];
  readonly kept?: readonly string[];
  readonly forbidden?: readonly string[];
  readonly opened?: readonly string[];
  /** Of those opened: may be written in, and not taken away. With a link in the place of one, what that leads to would be opened next time. */
  readonly stays?: readonly string[];
  readonly walls: readonly string[];
  readonly fixed: readonly string[];
  readonly unreadable: readonly string[];
  readonly shut?: readonly string[];
  /** Sockets nothing shut in may connect to. */
  readonly closed: readonly string[];
  /** Of those written: what stays open while read-only. A session that learns only reads the project, and writes the agent's own skills. */
  readonly grows?: readonly string[];
  /** The network is out of reach altogether; `here`: but for what is reached by a path on this computer (the library, `library.ts`). */
  readonly offline?: true | 'here';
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
  /** The home this one lies in, where a task is done again with a home of its own (`session/redo.ts`): shut as this one is. */
  readonly outer?: string;
  /** It learns (`session/learning.ts`): the agent's own skills are written while read-only, too. */
  readonly learns?: true;
  /** What is not to be found besides, by its path. */
  readonly shut?: readonly string[];
  /** The project lies on a server: what stands here for that one's root (`home/store/far.ts`), the project in it. */
  readonly far?: string;
}

/**
 * What common tools keep for themselves under the person's home folder, and get or make again when it is gone: packages
 * brought from a registry, an index of them, what a build left for the next. Without one of these an install or a build
 * is refused. Never a folder on PATH (pnpm's global folder holds programs the person's own terminal runs), nor one with
 * a tool's settings or sign-in: only the store inside it.
 */
export const CACHES: readonly string[] = [
  '.cache',
  '.npm',
  '.pnpm-store',
  '.local/share/pnpm/store',
  '.yarn/berry/cache',
  '.yarn/berry/index',
  '.yarn/berry/metadata',
  '.bun/install/cache',
  '.electron-gyp',
  '.local/share/virtualenv',
  '.local/share/virtualenvs',
  '.cargo/registry',
  '.cargo/git',
  'go/pkg/mod',
  'go/pkg/sumdb',
  '.m2/repository',
  '.m2/wrapper',
  '.gradle/caches',
  '.gradle/daemon',
  '.gradle/jdks',
  '.gradle/native',
  '.gradle/notifications',
  '.gradle/workers',
  '.gradle/wrapper/dists',
  '.gradle/.tmp',
  '.ivy2/cache',
  '.sbt/boot',
  '.konan/cache',
  '.konan/dependencies',
  '.android/build-cache',
  '.android/cache',
  '.nuget/packages',
  '.local/share/NuGet',
  '.pub-cache/hosted',
  '.pub-cache/hosted-hashes',
  '.pub-cache/git',
  '.pub-cache/_temp',
  '.bundle/cache',
  '.composer/cache',
  '.cocoapods/repos',
  '.ccache',
  '.docker/buildx',
  '.kube/cache',
  '.terraform.d/plugin-cache',
  'Library/Caches',
  'Library/pnpm/store',
  'Library/Developer/Xcode/DerivedData',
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
  const homes = [home, ...(where.outer === undefined ? [] : [real(where.outer)])];
  const project = real(where.project);
  const shut = [...new Set((where.shut ?? []).map(real))];
  // What is above the folder that stands for one on a server is sccode's own.
  const repository = where.far === undefined ? repositoryOver(project, user, real) : undefined;
  const far = where.far === undefined ? undefined : real(where.far);
  return {
    writable: [project, join(home, OWN), ...CACHES.flatMap((cache) => ownFolder(join(user, cache))), ...systemCaches().flatMap(ownFolder), ...(repository?.writable ?? []), ...(where.alsoWritable ?? []).map(real)],
    ...(where.learns === undefined ? {} : { grows: [join(home, OWN)] }),
    ...(repository === undefined ? {} : { kept: repository.kept }),
    // The rest of the server is no wall for lying in the home here: it is asked about, like all outside a project.
    ...(far === undefined ? {} : { kept: [far] }),
    scratch: [...temporary().flatMap(ownFolder), ...(far === undefined ? [] : [['tmp'], ['var', 'tmp'], ['private', 'tmp'], ['private', 'var', 'tmp']].map((name) => join(far, ...name)))],
    walls: homes,
    fixed: above(home),
    unreadable: [...homes.flatMap((one) => UNREADABLE.map((name) => join(one, name))), ...shut],
    ...(shut.length === 0 ? {} : { shut }),
    closed: [where.home, ...(where.outer === undefined ? [] : [where.outer])].flatMap(serviceSockets),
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
/** A path as people write it: `~` at its start is the person's own folder. One of that name in the project is `./~`. */
export const fromHome = (path: string, user = homedir()): string => (/^~(?:[\\/]|$)/.test(path) ? join(user, path.slice(1)) : path);

export type Kind = 'wall' | 'writable' | 'scratch';

/** Every entry of the table with its kind, least specific first; at the same path a wall comes last, so it wins. */
export function entries(places: Places): { readonly path: string; readonly kind: Kind | 'kept' }[] {
  const forbidden = places.forbidden ?? [];
  const open = (path: string): boolean => !forbidden.some((folder) => inside(path, folder));
  const all = [
    ...places.scratch.filter(open).map((path) => ({ path, kind: 'scratch' as const })),
    ...[...places.writable, ...(places.opened ?? [])].filter(open).map((path) => ({ path, kind: 'writable' as const })),
    ...[...(places.kept ?? []), ...forbidden].map((path) => ({ path, kind: 'kept' as const })),
    ...places.walls.map((path) => ({ path, kind: 'wall' as const })),
  ];
  const rank = { scratch: 0, writable: 1, kept: 2, wall: 3 };
  return all.sort((a, b) => a.path.length - b.path.length || rank[a.kind] - rank[b.kind]);
}

/** What the lock says about writing `path`: the most specific entry that holds it decides; none means outside (ask). */
export function writeVerdict(path: string, places: Places): Kind | 'outside' {
  const target = real(path);
  if (places.fixed.some((folder) => fold(folder) === fold(target))) return 'wall';
  let verdict: Kind | 'outside' = 'outside';
  for (const entry of entries(places)) if (inside(target, entry.path)) verdict = entry.kind === 'kept' ? 'outside' : entry.kind;
  return verdict;
}

/** Whether a path goes through a link that something shut in may have made: one where it may write. The person's own, elsewhere, are followed. */
function ledOff(path: string, places: Places): boolean {
  const whole = resolve(path);
  return [whole, ...above(whole)].some((at) => {
    const found = lstatSync(at, { throwIfNoEntry: false });
    return found?.isSymbolicLink() === true && found.uid !== 0 && writeVerdict(dirname(at), places) === 'writable';
  });
}

/** The table with `folders` opened to what it is for besides; not one that is a wall, or in one. */
export function openedTo(places: Places, folders: readonly string[]): Places {
  const all: Places = { ...places, opened: [...(places.opened ?? []), ...folders] };
  const opened = [...new Set(folders.filter((folder) => !ledOff(folder, all)).map(real))].filter((path) => writeVerdict(path, places) === 'outside');
  return opened.length === 0 ? places : { ...places, opened: [...(places.opened ?? []), ...opened], stays: [...(places.stays ?? []), ...opened] };
}

/** The table while read-only: scratch, and what grows; the work joins the walls. */
export function readOnly(places: Places): Places {
  const { opened = [], ...rest } = places;
  const { grows = [] } = places;
  return { ...rest, writable: grows, walls: [...places.walls, ...places.writable.filter((path) => !grows.includes(path)), ...opened] };
}

/** The table for a command that only looks: read-only, without the network, and `hidden` (files holding keys it did not name) out of its sight. */
export function looking(places: Places, hidden: readonly string[] = []): Places {
  const { grows: _grows, ...rest } = places;
  return { ...readOnly(rest), unreadable: [...places.unreadable, ...hidden], offline: true };
}

/**
 * What everything is under: one root, and on Windows one for each drive, and for each network folder the table has something in.
 * On Linux the memory programs share is named besides: what is shut in there has a `/dev` of its own.
 */
function roots(places: Places, platform: NodeJS.Platform): string[] {
  if (platform !== 'win32') return platform === 'linux' ? ['/', '/dev/shm'] : ['/'];
  const drives = Array.from({ length: 26 }, (_, letter) => `${String.fromCharCode(65 + letter)}:\\`);
  const network = [...places.writable, ...places.walls].map((path) => win32.parse(path).root).filter((root) => root.startsWith('\\\\'));
  return [...drives, ...new Set(network)];
}

/** The table for what the person let through without the lock: everything, but the walls and the keys still hold. */
export function unlocked(places: Places, platform: NodeJS.Platform = process.platform): Places {
  const { kept: _kept, ...rest } = places;
  return { ...rest, writable: [...roots(places, platform), ...places.writable] };
}

export function readable(path: string, places: Places): boolean {
  const target = real(path);
  return !places.unreadable.some((file) => inside(target, file));
}
