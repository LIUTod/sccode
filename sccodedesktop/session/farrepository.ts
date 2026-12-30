/**
 * The person's acts on the repository of a project on a server, and the look at what these would run: git runs there,
 * with that server's hooks, settings and keys. What asks a host on the web for the person (`gh`, `glab`) runs here,
 * where they are signed in.
 */

import { homedir } from 'node:os';
import { posix } from 'node:path';

import { FarError, farWhy, killGroup, quoted, type FarMachine, type FarStat } from '@sccode/hands';
import { farAt, thereOf, type FarServer, type Home } from '@sccode/home/store';

import { gitAsked } from './fargit.ts';
import { repositories, type Repositories } from './repository.ts';
import { ranOf, type At, type Ran, type RepositoryGround, type Run } from './repositoryground.ts';

/** Of a file that is committed in part, or that is a hook, at most. */
const LARGEST = 64 * 1024 * 1024;
const NONE: Ran = { code: null, out: Buffer.alloc(0), said: '' };

const kindOf = (kind: FarStat['kind']): At['kind'] => (kind === 'file' || kind === 'folder' || kind === 'link' ? kind : 'other');
const inside = (path: string, folder: string): boolean => path === folder || path.startsWith(folder === '/' ? '/' : `${folder}/`);

export function groundThere(machine: FarMachine): RepositoryGround {
  const asked = gitAsked(machine);
  /** The real folder of each project looked at. */
  const names = new Map<string, string>();
  const at = async (path: string, itself = false): Promise<At | undefined> => {
    const found = await machine.files((sftp) => sftp.look(path, itself), true);
    return found === undefined ? undefined : { kind: kindOf(found.kind), size: found.size, changed: found.changed.getTime(), mode: found.mode };
  };
  const real = (path: string): Promise<string> => machine.files((sftp) => sftp.real(path), true);
  const run: Run = async (cwd, program, args, more = {}) => {
    const { act, env, input, timeout } = more;
    const isStopped = (): boolean => act?.stopped === true;
    if (isStopped()) return NONE;
    // No terminal to ask on: what would ask for a password says it cannot instead of waiting for ever.
    const far = await machine.begin([program, ...args].map(quoted).join(' '), cwd, { env: { GIT_TERMINAL_PROMPT: '0', ...env }, ...(input === undefined ? {} : { input }) });
    const going = ranOf(far.child, { ...(act === undefined ? {} : { act }), ...(timeout === undefined ? {} : { timeout }) });
    // Stopped while the server was being reached.
    if (isStopped()) void killGroup(far.child, 'SIGTERM');
    const ran = await going;
    // What came of it is not known: the next look at the repository says it.
    const broke = far.broke();
    if (broke === 'while' && !isStopped()) throw new FarError('gone', 'the connection was lost while it ran');
    if (broke === 'before' && !isStopped()) throw new FarError('gone', farWhy(new Error(ran.said)) || 'the connection ended');
    return ran;
  };
  /** Where a link leads, also to where nothing is yet: git would make the file there. */
  const leadsTo = async (link: string): Promise<string> => {
    let place = link;
    for (let links = 0; links < 40 && (await at(place, true))?.kind === 'link'; links += 1) {
      const { out } = await machine.ask(`readlink -n -- ${quoted(place)}`, '/');
      place = posix.resolve(await real(posix.dirname(place)), out.toString('utf8'));
    }
    return real(place);
  };
  return {
    name: machine.name,
    path: posix,
    inside,
    run,
    ask: async (cwd, args, env) => ({ ...(await asked(cwd, args, env === undefined ? {} : { env })), said: '' }),
    named: (project) => names.get(project) ?? project,
    async real(path) {
      const its = await real(path);
      names.set(path, its);
      return its;
    },
    at,
    // As it is listed (`farfiles.ts`): with a mark while another change could have the same time.
    async same(path, stamp) {
      const found = await at(path, true);
      return stamp.replace(/\?$/, '') === (found === undefined ? 'gone' : `${String(found.changed)}-${String(found.size)}-${found.mode.toString(8)}`);
    },
    runs: ({ mode }) => (mode & 0o111) !== 0,
    async read(path) {
      const its = await machine.files((sftp) => sftp.read(path, LARGEST), true);
      if ('bytes' in its) return its.bytes;
      throw new Error('tooBig' in its ? `${path} is too large to be read: ${String(its.tooBig)} bytes` : `${path} is not a file`);
    },
    async entries(path) {
      try {
        return (await machine.files((sftp) => sftp.entries(path), true)).map(({ name, stat }) => ({ name, kind: kindOf(stat.kind) }));
      } catch (error) {
        if (error instanceof FarError && error.why === 'gone') throw error;
        return [];
      }
    },
    async links(folder, apart) {
      const past = [...apart].flatMap((name) => ['-path', quoted(`./${name}`), '-o']).slice(0, -1).join(' ');
      const { code, out, err } = await machine.ask(`find . \\( ${past} \\) -prune -o -type l -print0`, folder);
      if (code === undefined) throw new FarError('gone', 'the connection ended');
      // A folder in it that may not be read is passed over, as here; no answer at all is none.
      if (code !== 0 && out.length === 0 && err.trim() !== '') throw new Error(err.trim());
      const found = out.toString('utf8').split('\0').filter((name) => name !== '').map((name) => posix.join(folder, name));
      return Promise.all(found.map(async (path) => ({ path, to: await leadsTo(path) })));
    },
    async copy(from, to) {
      const { code, err } = await machine.ask(`cp -p -- ${quoted(from)} ${quoted(to)}`, '/');
      if (code === undefined) throw new FarError('gone', 'the connection ended');
      if (code !== 0) throw new Error(err.trim() || `${from} could not be copied`);
    },
    // Tidying up: it says nothing of what was done.
    remove: async (paths) => void (await Promise.all(paths.map((path) => machine.files((sftp) => sftp.remove(path)).catch(() => undefined)))),
    async local(address, from) {
      let path: string;
      try {
        if (/^file:\/\//i.test(address)) path = decodeURIComponent(new URL(address).pathname);
        else if (posix.isAbsolute(address) || !/^[^/]*:/.test(address)) path = posix.resolve(from, address);
        else return undefined;
      } catch {
        return undefined;
      }
      return (await at(path))?.kind === 'folder' ? real(path) : undefined;
    },
  };
}

/** Which computer a project on a server lies on, and its folder there; undefined for any other. */
export type RepositoryThere = (project: string) => { readonly ground: RepositoryGround; readonly folder: string } | undefined;

export function repositoriesThere(home: Home, machine: (which: FarServer) => FarMachine): RepositoryThere {
  const known = new WeakMap<FarMachine, RepositoryGround>();
  return (project) => {
    const place = farAt(home, project);
    const folder = place === undefined ? undefined : thereOf(place, project);
    if (place === undefined || folder === undefined) return undefined;
    const its = machine(place);
    const ground = known.get(its) ?? groundThere(its);
    known.set(its, ground);
    return { ground, folder };
  };
}

/** The acts on every project, wherever it lies: `own` on those of this computer. */
export function repositoriesOf(own: Repositories, there: RepositoryThere): Repositories {
  const known = new WeakMap<RepositoryGround, Repositories>();
  const on = (project: string): readonly [Repositories, string] => {
    const far = there(project);
    if (far === undefined) return [own, project];
    const its = known.get(far.ground) ?? repositories({}, far.ground);
    known.set(far.ground, its);
    return [its, far.folder];
  };
  type Acts = Omit<Repositories, 'run'>;
  const act = <Name extends keyof Acts>(name: Name) =>
    ((project: string, ...rest: unknown[]) => {
      const [its, folder] = on(project);
      return (its[name] as (...given: unknown[]) => unknown)(folder, ...rest);
    }) as Acts[Name];
  return {
    look: act('look'),
    branches: act('branches'),
    about: act('about'),
    commit: act('commit'),
    uncommit: act('uncommit'),
    push: act('push'),
    fetch: act('fetch'),
    pull: act('pull'),
    resolve: act('resolve'),
    unmerge: act('unmerge'),
    move: act('move'),
    stop: act('stop'),
    run(cwd, program, ...rest) {
      const [its, folder] = on(cwd);
      // What asks a host on the web is this computer's, and finds no repository in the folder that stands for one there.
      return its === own || program === 'git' || program === 'ssh' ? its.run(folder, program, ...rest) : own.run(homedir(), program, ...rest);
    },
  };
}
