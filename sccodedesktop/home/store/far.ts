/**
 * A project that lies on a server. A folder of the home stands for it on this computer: `far/<id>/root/` for the
 * server's own root, and in it the project under the path it has there. So each file there has a path here that is no
 * other file's, and all that goes by paths (the record, the list of projects, the notes about one, the lock) knows it
 * as it knows any other. Nothing of the server's is in it: only the project's own folder is made, and stays empty.
 *
 * { "server": "web-1", "added": "…", "to": "deploy@web-1.example", "port": 2222, "folder": "/srv/shop" }
 */

import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';

import type { Home } from './home.ts';
import { renameOver } from './over.ts';

/** The server as it was added (`servers.ts`): one of the same name that came later is another. */
export interface FarServer {
  readonly server: string;
  readonly added: string;
  readonly to: string;
  readonly port?: number;
}
export interface FarPlace extends FarServer {
  readonly id: string;
  /** The project's folder there. */
  readonly folder: string;
  /** What stands here for the server's root, and for that folder. */
  readonly root: string;
  readonly project: string;
}

const ID = /^\d{4}-[0-9a-f]{4}$/;
const NOTE = 'place.json';

const farIn = (home: Home): string => {
  try {
    return join(realpathSync.native(home.root), 'far');
  } catch {
    return join(home.root, 'far');
  }
};

/** What no disk takes in a name, or takes for another: written as `%3A`, on every system alike. */
const NOT_IN_NAMES = /[%\\:*?"<>|\u0000-\u001f]|[. ]$/g;
/** Names Windows keeps for itself, whatever comes after a dot. */
const KEPT_BY_WINDOWS = /^(?:con|prn|aux|nul|com\d|lpt\d)(?=\.|$)/i;
const coded = (one: string): string => `%${one.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;
const asName = (part: string): string => part.replace(NOT_IN_NAMES, coded).replace(KEPT_BY_WINDOWS, (name) => `${coded(name[0]!)}${name.slice(1)}`);
const partsOf = (path: string): string[] => posix.normalize(path).split('/').filter((part) => part !== '');
const decoded = (name: string): string => name.replace(/%([0-9A-F]{2})/g, (_whole, code: string) => String.fromCharCode(Number.parseInt(code, 16)));

/** The path here that stands for one there. */
export function standsFor(place: Pick<FarPlace, 'root' | 'folder'>, there: string): string {
  const own = partsOf(place.folder);
  let along = true;
  return join(
    place.root,
    ...partsOf(there).map((part, at) => {
      const mine = along ? own[at] : undefined;
      along = part === mine;
      // Another folder than the project's there, and the same to a disk that makes nothing of case: it is told apart here.
      return mine !== undefined && part !== mine && part.toLowerCase() === mine.toLowerCase() ? [...part].map((one, n) => (one === mine[n] ? asName(one) : coded(one))).join('') : asName(part);
    }),
  );
}

/** The path there that one here stands for; undefined when it stands for none. */
export function thereOf(place: Pick<FarPlace, 'root'>, here: string): string | undefined {
  const between = relative(place.root, here);
  if (between === '..' || between.startsWith(`..${sep}`) || posix.isAbsolute(between) || /^[A-Za-z]:/.test(between)) return undefined;
  return `/${between.split(sep).filter((part) => part !== '').map(decoded).join('/')}`;
}

function noted(home: Home, id: string): FarPlace | undefined {
  try {
    const { server, added, to, port, folder } = JSON.parse(readFileSync(join(farIn(home), id, NOTE), 'utf8')) as Partial<FarPlace>;
    if (typeof server !== 'string' || typeof added !== 'string' || typeof to !== 'string' || typeof folder !== 'string' || !folder.startsWith('/')) return undefined;
    const root = join(farIn(home), id, 'root');
    return { id, server, added, to, ...(typeof port === 'number' ? { port } : {}), folder, root, project: standsFor({ root, folder }, folder) };
  } catch {
    return undefined;
  }
}

/** The project on a server that a path here belongs to; undefined for any other path. */
export function farAt(home: Home, path: string): FarPlace | undefined {
  const [id = ''] = relative(farIn(home), path).split(sep);
  return ID.test(id) ? noted(home, id) : undefined;
}

export function farPlaces(home: Home): FarPlace[] {
  const folder = farIn(home);
  if (!existsSync(folder)) return [];
  return readdirSync(folder).filter((name) => ID.test(name)).sort().flatMap((id) => noted(home, id) ?? []);
}

/** Whether two are one server. One taken away and added again at the same address is the same as before. */
export const sameServer = (a: FarServer, b: FarServer): boolean => a.server === b.server && (a.added === b.added || (a.to === b.to && (a.port ?? 22) === (b.port ?? 22)));

/** The place of a project on a server, `folder` being its real path there; the one there is when it was one before. */
export function placeFar(home: Home, server: FarServer, folder: string, now: Date): FarPlace {
  const its = `/${partsOf(folder).join('/')}`;
  const had = farPlaces(home).find((one) => one.folder === its && sameServer(one, server));
  if (had !== undefined) {
    mkdirSync(had.project, { recursive: true });
    return had;
  }
  const day = `${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  let id = '';
  do id = `${day}-${randomBytes(2).toString('hex')}`;
  while (existsSync(join(farIn(home), id)));
  const at = join(farIn(home), id);
  const project = standsFor({ root: join(at, 'root'), folder: its }, its);
  mkdirSync(project, { recursive: true });
  // What runs on this computer for it (Python) finds that it cannot write there, where a file would be lost on everyone.
  if (process.platform !== 'win32') chmodSync(project, 0o500);
  const { server: name, added, to, port } = server;
  writeFileSync(join(at, `${NOTE}.partial`), `${JSON.stringify({ server: name, added, to, ...(port === undefined ? {} : { port }), folder: its }, null, 2)}\n`, { flush: true });
  renameOver(join(at, `${NOTE}.partial`), join(at, NOTE));
  return noted(home, id)!;
}

/** How a project on a server is called where its folder's name alone would be taken for one of this computer: `shop · web-1`. */
export const farName = ({ folder, server }: Pick<FarPlace, 'folder' | 'server'>): string => `${posix.basename(folder) || '/'} · ${server}`;
