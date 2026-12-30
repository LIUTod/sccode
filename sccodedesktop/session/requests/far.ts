/**
 * Projects that lie on a server of the person's (`home/store/far.ts`): its folders to choose one from, and the files of
 * such a project for the window, read there by the rules that hold for one here (`farfiles.ts`).
 */

import { writeFile } from 'node:fs/promises';
import { posix } from 'node:path';

import { FarError, farWhy, real, type FarMachine, type Sftp } from '@sccode/hands';
import { farAt, keepProject, placeFar, thereOf, type FarServer } from '@sccode/home/store';

import { farProjectFiles, type FarProjectFiles } from '../farfiles.ts';
import type { GitState } from '../gitstate.ts';
import type { FileView, Head, Index, ProjectFiles } from '../projectfiles.ts';
import type { HostArea, HostParts } from './kit.ts';

/** A folder there, as one is chosen. */
export interface FarFolder {
  /** Its real path. */
  readonly path: string;
  /** What it is in; none for the root. */
  readonly up?: string;
  /** The folders in it, by name. `repository`: one begins there. `closed`: this account may not look into it. */
  readonly folders: readonly { readonly name: string; readonly repository?: true }[];
  /** How many files are in it; and there are more folders than are listed. */
  readonly files: number;
  readonly cut?: true;
  /** The repository it is in: that begins here, or in a folder above. */
  readonly repository?: string;
  /** Where to begin from there: the account's own folder, and where sites and programs are kept, when there is something. */
  readonly starts: readonly string[];
}
/** `gone`: the server is not reached; `file`: there is a file; `unsupported`: no project can be on it. */
export type FarFolderWhy = 'missing' | 'rights' | 'gone' | 'file' | 'there' | 'name' | 'unsupported' | 'other';
export interface FarNot {
  readonly why: FarFolderWhy;
  readonly said: string;
}

/** What is asked of a project's files, and what comes back (`Read`). */
export type FarAsked =
  | { readonly what: 'list'; readonly folder: string }
  | { readonly what: 'read'; readonly path: string }
  | { readonly what: 'exist'; readonly paths: readonly string[] }
  | { readonly what: 'sizes'; readonly paths: readonly string[] }
  | { readonly what: 'index' }
  | { readonly what: 'head' }
  | { readonly what: 'sides'; readonly path: string; readonly from?: string }
  /** `passing`: one of several looked over, no server is signed in to for that. */
  | { readonly what: 'state'; readonly passing?: true };
export type FarRead = Awaited<ReturnType<ProjectFiles['list']>> | FileView | readonly boolean[] | readonly (number | null)[] | Index | Head | Awaited<ReturnType<ProjectFiles['headSides']>> | GitState;

export type Requests =
  /** A folder of a server's, by its path there (`~/…` too); without one, the account's own. `make`: a new one in it, which is then the one told. */
  | { readonly kind: 'far-folder'; readonly server: string; readonly path?: string; readonly make?: string }
  /** That folder is a project of the person's from now on. */
  | { readonly kind: 'far-project'; readonly server: string; readonly folder: string }
  | { readonly kind: 'far-files'; readonly project: string; readonly ask: FarAsked }
  /** A file of it is put on this computer, where the person chose (`to`). */
  | { readonly kind: 'far-copy'; readonly project: string; readonly path: string; readonly to: string };
export type Answers =
  | { readonly folder: FarFolder }
  | { readonly not: FarNot }
  | { readonly project: string }
  /** Undefined where there is nothing of the kind: a folder in no repository. */
  | { readonly read: FarRead | undefined }
  | { readonly copied: string };

/** Of folders in one, so many are told, and so many looked into for a repository. */
const [MOST_FOLDERS, LOOKED_INTO] = [2_000, 300];
/** Where sites, services and programs are kept on servers, the first where a hosting panel puts them. */
const STARTS = ['/www/wwwroot', '/var/www', '/srv', '/opt', '/home'];
/** A file is brought here whole: as large as this. */
const MOST_COPIED = 512 * 1024 * 1024;

const whyOf = (error: unknown): FarNot => {
  const why = error instanceof FarError ? error.why : 'other';
  return { why, said: farWhy(error) };
};
const BY_NAME = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
const kindAt = (sftp: Sftp, path: string) => sftp.look(path).then((found) => found?.kind, () => undefined);

async function folderAt(sftp: Sftp, home: string, typed: string): Promise<FarFolder | FarNot> {
  const asked = typed === '' || typed === '~' ? home : typed.startsWith('~/') ? posix.join(home, typed.slice(2)) : posix.resolve(home, typed);
  const found = await sftp.look(asked);
  if (found === undefined) return { why: 'missing', said: asked };
  if (found.kind !== 'folder') return { why: 'file', said: asked };
  const path = await sftp.real(asked);
  const entries = await sftp.entries(path);
  // A link is what it leads to.
  const kinds = await Promise.all(entries.map(({ name, stat }) => (stat.kind === 'link' ? kindAt(sftp, posix.join(path, name)) : stat.kind)));
  const all = entries.flatMap(({ name }, at) => (kinds[at] === 'folder' && name !== '.git' ? [name] : [])).sort((a, b) => BY_NAME.compare(a, b));
  const shown = all.slice(0, MOST_FOLDERS);
  const above: string[] = [];
  for (let at = path; ; at = posix.dirname(at)) {
    above.push(at);
    if (posix.dirname(at) === at) break;
  }
  const [within, tops, starts] = await Promise.all([
    Promise.all(shown.slice(0, LOOKED_INTO).map((name) => kindAt(sftp, posix.join(path, name, '.git')))),
    Promise.all(above.map((at) => kindAt(sftp, posix.join(at, '.git')))),
    Promise.all(STARTS.map((at) => sftp.entries(at).then((its) => its.some(({ stat }) => stat.kind !== 'file'), () => false))),
  ]);
  const repository = above[tops.findIndex((kind) => kind !== undefined)];
  return {
    path,
    ...(path === '/' ? {} : { up: posix.dirname(path) }),
    folders: shown.map((name, at) => ({ name, ...(within[at] === undefined ? {} : { repository: true as const }) })),
    files: kinds.filter((kind) => kind !== 'folder').length,
    ...(all.length > shown.length ? { cut: true as const } : {}),
    ...(repository === undefined ? {} : { repository }),
    starts: [home, ...STARTS.filter((at, n) => starts[n] === true && !(at === '/home' && posix.dirname(home) === '/home'))],
  };
}

export const far = (parts: HostParts): HostArea<Requests, Answers> => {
  const { servers } = parts;
  const machineFor = (which: FarServer): FarMachine => servers.forSessions.machine(which);
  const byName = (name: string): FarServer => {
    const its = servers.far(name);
    if (its === undefined) throw new Error(`there is no server ${name}`);
    return its;
  };
  const known = new WeakMap<FarMachine, FarProjectFiles>();
  const filesOf = (project: string): { readonly files: FarProjectFiles; readonly folder: string; readonly which: FarServer } => {
    const place = farAt(parts.home, project);
    const folder = place === undefined ? undefined : thereOf(place, project);
    if (place === undefined || folder === undefined) throw new Error(`${project} is not a project on a server`);
    const machine = machineFor(place);
    const files = known.get(machine) ?? farProjectFiles(machine);
    known.set(machine, files);
    return { files, folder, which: place };
  };
  const read = (project: string, ask: FarAsked): Promise<FarRead | undefined> => {
    const { files, folder, which } = filesOf(project);
    switch (ask.what) {
      case 'list':
        return files.list(folder, ask.folder, false);
      case 'read':
        return files.read(folder, ask.path);
      case 'exist':
        return files.exist(folder, ask.paths.slice(0, 500));
      case 'sizes':
        return files.sizes(folder, ask.paths.slice(0, 200));
      case 'index':
        return files.index(folder);
      case 'head':
        return files.head(folder);
      case 'sides':
        return files.headSides(folder, ask.path, ask.from);
      case 'state':
        return ask.passing === true && !servers.isUp(which) ? Promise.resolve(undefined) : files.state(folder);
    }
  };
  return {
    kinds: ['far-folder', 'far-project', 'far-files', 'far-copy'],
    async handle(request) {
      switch (request.kind) {
        case 'far-folder': {
          const { server, path = '', make } = request;
          const machine = machineFor(byName(server));
          try {
            const { home } = await machine.account();
            const its = await machine.files(async (sftp): Promise<FarFolder | FarNot> => {
              if (make === undefined) return folderAt(sftp, home, path);
              const name = make.trim();
              if (name === '' || name === '.' || name === '..' || /[/\0]/.test(name)) return { why: 'name', said: make };
              const at = posix.join(await sftp.real(path === '' ? home : path), name);
              if ((await sftp.look(at, true)) !== undefined) return { why: 'there', said: at };
              await sftp.makeFolder(at);
              return folderAt(sftp, home, at);
            }, make === undefined ? true : undefined);
            return 'why' in its ? { not: its } : { folder: its };
          } catch (error) {
            return { not: whyOf(error) };
          }
        }
        case 'far-project': {
          const which = byName(request.server);
          try {
            const machine = machineFor(which);
            const folder = await machine.files(async (sftp) => ((await kindAt(sftp, request.folder)) === 'folder' ? sftp.real(request.folder) : undefined), true);
            if (folder === undefined) return { not: { why: 'missing', said: request.folder } };
            const project = real(placeFar(parts.home, which, folder).project);
            keepProject(parts.home, project, { added: parts.now().toISOString(), removed: null });
            servers.works(request.server, project, true);
            return { project };
          } catch (error) {
            return { not: whyOf(error) };
          }
        }
        case 'far-files':
          return { read: await read(request.project, request.ask) };
        case 'far-copy': {
          const { files, folder } = filesOf(request.project);
          const file = await files.whole(folder, request.path, MOST_COPIED);
          if ('size' in file) throw new Error(`it is too large to be copied from the window: ${String(file.size)} bytes`);
          await writeFile(request.to, file.bytes);
          return { copied: request.to };
        }
      }
    },
  };
};
