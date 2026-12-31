/**
 * The project once more as it stood when a turn began, for its task to be done again beside it (`redo.ts`): the files
 * from the session's snapshot, on the commit and the branch of then where there is a repository. It lies in sccode's
 * home (`copies/redo-<id>/`), can be laid out anew at the same place, and is taken away at the end; what a program that
 * died left, and what could not go as it was in use, is taken away the next time.
 *
 * What git ignores is in no snapshot. It is brought along from the project as it is now, for most tests need some of it
 * (`node_modules`, an environment of Python's, what a build made): shared with the project's by the file system where that
 * can (a copy that takes no room until one side is written), else copied up to a size, and what is over it left out
 * whole. Files that hold keys are not brought, nor what cannot be read: another account's, or one a program has for itself.
 *
 * Nothing in it leads back into the project. It has no remote, only borrows the objects of the project's repository,
 * which git never writes to; a link into the project leads to the same place in the copy, one to a folder the project is
 * in is left out, and so is a checkout of its own among what git ignores, which may be one of the same repository; a
 * Python environment, whose programs name it by its whole path, is made to name its own (on Windows they hold it in a
 * form that is not rewritten: left out), and a build folder of CMake's, which would go on building in the project, is left out.
 */

import { randomBytes } from 'node:crypto';
import { constants, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { chmod, copyFile, lstat, mkdir, readdir, readFile, readlink, rm, rmdir, stat, statfs, symlink, unlink, writeFile } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';

import { inside, real } from '@sccode/hands';
import { holdsKeys } from '@sccode/hands/secrets';
import { holderGone, homeAt, renameOverSoon, sessionFolder, thisProcess, type Home } from '@sccode/home/store';

import { opened } from './copies.ts';
import { EMPTY_TO_GIT, LOOK, LOOK_ENV } from './gitlook.ts';
import { REMADE, unlinked } from './onlyhere.ts';
import type { Ran, Run } from './repositoryground.ts';
import { wideOf } from './wide.ts';

export interface AsItWasSetup {
  readonly home: Home;
  /** The person's git (`repository.ts`). */
  readonly run: Run;
  /** The person's own folder. */
  readonly person?: string;
  readonly project: string;
  /** When the turn began, and the snapshot taken then, in the session's store. */
  readonly at: string;
  readonly store: string;
  readonly tree: string;
  readonly hidden?: string;
  /** The session that has it laid out: what is recorded beside it is that one's (`keepRecords`). */
  readonly asks?: string;
  /** Whether the file system shares what is copied; tried without it. */
  readonly shares?: boolean;
  /** The most of what git ignores that is brought along. */
  readonly most?: Most;
}
interface Most {
  readonly bytes: number;
  readonly files: number;
}

export interface AsItWas {
  /** Where to work: the project's folder in the copy. */
  readonly project: string;
  /** The folder it lies in: what else is there goes with it. */
  readonly place: string;
  /** Lays it out, and again as it was at first whatever was done in it; gives what in it is not as it was then, in words. */
  lay(signal?: AbortSignal): Promise<readonly string[]>;
  /** What could not be copied one of the times it was laid out, and was not there then: by its path from the project, folders with a `/` at the end. */
  readonly unread: ReadonlySet<string>;
  /** Whether this line stands in a file of it, as it is now. */
  holds(line: string): Promise<boolean>;
  /** Takes it away, and what is recorded beside it to the session that asked; what cannot go now stays for the next time (`takeAwayLeft`). */
  remove(): Promise<void>;
}

const NAME = /^redo-[0-9a-f]{8}$/;
const HELD = 'held.json';
/** What is copied byte for byte takes room and time; what is shared only time (10,000 files a second or so). */
const COPIED: Most = { bytes: 1_000_000_000, files: 100_000 };
const SHARED: Most = { bytes: Number.POSITIVE_INFINITY, files: 400_000 };
const GIT_MS = 120_000;
const LANES = 16;
/** The settings of the project's own repository that say how its files are read, and who commits. */
const TAKEN_OVER = ['core.autocrlf', 'core.eol', 'user.name', 'user.email'];
/** No room, or nothing more can be opened: not one file is left out for these, there is no copy. */
const STOPS_ALL: ReadonlySet<string> = new Set(['ENOSPC', 'EDQUOT', 'EROFS', 'EMFILE', 'ENFILE', 'ENOMEM']);
/** A program of a Python environment is a few lines of text; what is longer is none. */
const SCRIPT_BYTES = 256_000;

const placeOf = (home: Home): string => join(real(home.root), 'copies');
/** Something beside a copy, by the folder both lie in. The copy has the project's name, which may be any: this one has the copy's own number in it. */
const beside = (place: string, what: string): string => join(place, `${what}-${place.slice(-8)}`);
const listed = (out: Buffer): string[] => out.toString('utf8').split('\0').filter((one) => one !== '');
const byName = (paths: readonly string[]): string => [...paths].sort().join(', ');
export const slashed = (path: string): string => path.split(sep).join('/');

/** A text as a pattern that is found where the same text is. */
export const asPattern = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&');
/** Where a text names one of these folders, or what is in it; not one beside it whose name begins alike. In Chinese the next word follows a path without a space. */
export const naming = (folders: readonly string[]): RegExp => {
  const longestFirst = [...new Set(folders.flatMap((one) => [one, slashed(one)]))].sort((a, b) => b.length - a.length);
  return new RegExp(`(?:${longestFirst.map(asPattern).join('|')})(?![\\w-]|\\.\\w)`, 'g');
};
/** Paths of the project named in a text lead to the same place in the copy. */
export const moved = (text: string, from: readonly string[], to: string): string => text.replace(naming(from), (one) => (from.includes(one) ? to : slashed(to)));

/** Some at a time. When one fails no other is begun, and it is over once those begun are. */
async function each<T>(all: readonly T[], work: (one: T) => Promise<void>): Promise<void> {
  let at = 0;
  const failed: unknown[] = [];
  await Promise.all(Array.from({ length: Math.min(LANES, all.length) }, async () => {
    while (at < all.length && failed.length === 0) await work(all[at++]!).catch((error: unknown) => failed.push(error));
  }));
  if (failed.length > 0) throw failed[0] as Error;
}

/** Takes a folder away with all that is in it. */
export async function away(folder: string): Promise<void> {
  // What deletes a folder there may go through a link in it.
  if (process.platform === 'win32' && existsSync(folder)) await unlinked(folder);
  const clear = (): Promise<void> => rm(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  try {
    await clear();
  } catch (error) {
    // A folder in it that nothing may be taken out of, as some package stores write theirs.
    if (process.platform === 'win32') throw error;
    opened(folder);
    await clear();
  }
}

/** The runs a session had done (`redo.ts`), as a home of their own: the same store reads them. */
export const runsOf = (home: Home, session: string): Home => ({ ...home, sessions: join(home.sessions, session, 'redone') });

/** The homes runs had beside a copy, by the folder it lies in: one, unless one before could not be taken away in time. */
export const homesIn = (place: string): string[] => readdirSync(place).map((name) => join(place, name)).filter((one) => one.startsWith(beside(place, 'home')));

/**
 * The records of runs, out of a home they had beside the copy and into the folder of the session that asked for them.
 * False when some stay where they are for now: another program has one open (Windows).
 */
export async function keepRecords(from: Home, home: Home, session: string): Promise<boolean> {
  if (!existsSync(from.sessions) || !existsSync(sessionFolder(home, session).dir)) return true;
  const to = runsOf(home, session).sessions;
  let all = true;
  for (const one of readdirSync(from.sessions, { withFileTypes: true })) {
    if (!one.isDirectory() || existsSync(join(to, one.name))) continue;
    try {
      mkdirSync(to, { recursive: true });
      await renameOverSoon(join(from.sessions, one.name), join(to, one.name));
    } catch {
      all = false;
    }
  }
  return all;
}
const allKept = async (place: string, home: Home, session: string): Promise<boolean> => {
  let all = true;
  for (const one of homesIn(place)) all = (await keepRecords(homeAt(one), home, session)) && all;
  return all;
};

/** A home for the next run beside a copy. That of the run before goes, its records kept; where it cannot go now, the next has another name. */
export async function homeFor(place: string, home: Home, session: string): Promise<string> {
  for (let n = 1; ; n += 1) {
    const folder = `${beside(place, 'home')}${n === 1 ? '' : `-${String(n)}`}`;
    if ((await keepRecords(homeAt(folder), home, session)) && (await away(folder).then(() => true, () => false))) return folder;
  }
}

/** Takes away those whose program died before it did, or that were in use then; what was recorded in them, and spent, is kept. */
export async function takeAwayLeft(home: Home): Promise<void> {
  for (const name of await readdir(placeOf(home)).catch(() => [])) {
    if (!NAME.test(name)) continue;
    const place = join(placeOf(home), name);
    let holder: Parameters<typeof holderGone>[0] & { readonly asks?: string } = {};
    try {
      holder = JSON.parse(readFileSync(join(place, HELD), 'utf8')) as typeof holder;
    } catch {
      // Cut short: named by nobody.
    }
    if (!holderGone(holder)) continue;
    try {
      if (typeof holder.asks === 'string' && /^[\w-]+$/.test(holder.asks) && !(await allKept(place, home, holder.asks))) continue;
      await away(place);
    } catch {
      // In use (Windows): it stays until the next time.
    }
  }
}

export async function asItWas(setup: AsItWasSetup): Promise<AsItWas> {
  const { home, run, store, tree } = setup;
  const project = real(setup.project);
  const place = join(placeOf(home), `redo-${randomBytes(4).toString('hex')}`);
  await mkdir(place, { recursive: true });
  writeFileSync(join(place, HELD), JSON.stringify({ ...thisProcess(), ...(setup.asks === undefined ? {} : { asks: setup.asks }) }));

  /** Asked, not told, and no program the repository names is run (`gitlook.ts`). */
  const ask = (cwd: string, args: readonly string[]): Promise<Ran> => run(cwd, 'git', [...LOOK, ...args], { env: LOOK_ENV, timeout: GIT_MS });
  const words = async (cwd: string, args: readonly string[]): Promise<string | undefined> => {
    const ran = await ask(cwd, args);
    return ran.code === 0 ? ran.out.toString('utf8').replace(/\n$/, '') : undefined;
  };
  const found = wideOf(project, setup.person) === undefined ? await words(project, ['rev-parse', '--show-toplevel']) : undefined;
  /** The repository's folder; the project's own where there is none, or it is the person's whole folder. */
  const top = found === undefined || wideOf(found, setup.person) !== undefined ? project : real(found);
  const repository = found !== undefined && real(found) === top;
  const folder = join(place, basename(top) || 'project');
  const its = join(folder, relative(top, project));

  /** Git in the copy, or on the session's store: nobody's settings hold. */
  const made = async (args: readonly string[], more: { readonly env?: Readonly<Record<string, string>>; readonly input?: string } = {}): Promise<Buffer> => {
    const ran = await run(folder, 'git', ['-c', 'core.longpaths=true', ...args], { env: { ...LOOK_ENV, GIT_CONFIG_GLOBAL: EMPTY_TO_GIT, GIT_CONFIG_NOSYSTEM: '1', ...more.env }, timeout: GIT_MS, ...(more.input === undefined ? {} : { input: more.input }) });
    if (ran.code !== 0) throw new Error(`the project could not be laid out as it was: ${ran.said === '' ? `git ${args[0]!} failed` : ran.said}`);
    return ran.out;
  };
  const kept = { GIT_DIR: store, GIT_WORK_TREE: its, GIT_INDEX_FILE: beside(place, 'index') };

  /** The same place in the copy, or as it is outside the project; undefined: a folder the project is in. */
  const leads = (to: string, at: string): string | undefined => {
    const whole = resolve(dirname(at), to);
    if (!isAbsolute(to) && inside(whole, top)) return to;
    const its = real(whole);
    if (inside(its, top)) return join(folder, relative(top, its));
    return inside(top, its) ? undefined : whole;
  };
  /** Makes the link at `at` of the project in the copy; false when it is left out. */
  const linked = async (at: string, to: string): Promise<boolean> => {
    const target = leads(await readlink(at), at);
    if (target === undefined) return false;
    const type = process.platform === 'win32' ? ((await stat(at).then((found) => found.isDirectory(), () => false)) ? 'junction' : 'file') : undefined;
    // A file's link takes a right on Windows that not everyone has.
    await symlink(target, to, type).catch(async (error: unknown) => (type === 'file' ? copyFile(at, to) : Promise.reject(error as Error)));
    return true;
  };

  /** The repository as it was: the commit HEAD was at then, and what was tagged by then. */
  const history = async (): Promise<string | undefined> => {
    const [common, format, branch = 'main', base, ...own] = await Promise.all([
      words(top, ['rev-parse', '--git-common-dir']),
      words(top, ['rev-parse', '--show-object-format']),
      words(top, ['symbolic-ref', '--quiet', '--short', 'HEAD']),
      words(top, ['rev-parse', '--verify', '--quiet', `HEAD@{${setup.at}}^{commit}`]).then((it) => it ?? words(top, ['rev-parse', '--verify', '--quiet', 'HEAD^{commit}'])),
      ...TAKEN_OVER.map((key) => words(top, ['config', '--local', '--get', key])),
    ]);
    await made(['init', '--quiet', '--template=', ...(format === 'sha256' ? ['--object-format=sha256'] : []), folder]);
    const git = join(folder, '.git');
    const lent = resolve(top, common ?? '.git');
    await mkdir(join(git, 'objects/info'), { recursive: true });
    await writeFile(join(git, 'objects/info/alternates'), `${join(lent, 'objects').split(sep).join('/')}\n`);
    if (existsSync(join(lent, 'shallow'))) await copyFile(join(lent, 'shallow'), join(git, 'shallow'));
    for (const [n, value] of own.entries()) if (value !== undefined) await made(['config', TAKEN_OVER[n]!, value]);
    await made(['symbolic-ref', 'HEAD', `refs/heads/${branch}`]);
    // The log of HEAD goes back no further than the first commit: that one may have come after the turn.
    if (base === undefined || Date.parse(setup.at) < Number(await words(top, ['show', '--no-patch', '--format=%ct', base])) * 1000) return undefined;
    const tags = (await words(top, ['for-each-ref', `--merged=${base}`, '--format=create %(refname) %(objectname)', 'refs/tags'])) ?? '';
    await made(['update-ref', '--stdin'], { input: `create refs/heads/${branch} ${base}\n${tags === '' ? '' : `${tags}\n`}` });
    await made(['read-tree', base]);
    return base;
  };

  /** What git ignored then, by its path from the project, folders with a `/` at the end. */
  const ignored = async (): Promise<string[]> => {
    const [own, rest] = await Promise.all([
      setup.hidden === undefined ? Buffer.alloc(0) : made(['cat-file', 'blob', setup.hidden], { env: kept }),
      top === project || !repository ? undefined : ask(top, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']),
    ]);
    const beside = rest?.code !== 0 ? [] : listed(rest.out).filter((path) => !inside(join(top, path), project) && !inside(project, join(top, path)));
    return [...listed(own), ...beside.map((path) => `${relative(project, join(top, path)).split(sep).join('/')}${path.endsWith('/') ? '/' : ''}`)];
  };

  /** Whether a file of the project and its copy here share their room: on one disk, whose file system does that. */
  const sharing = async (): Promise<boolean> => {
    if (setup.shares !== undefined) return setup.shares;
    const [one, other, tried] = [await stat(project), await stat(place), beside(place, 'tried')];
    if (one.dev !== other.dev) return false;
    const done = await copyFile(join(place, HELD), tried, constants.COPYFILE_FICLONE_FORCE).then(() => true, () => false);
    await rm(tried, { force: true });
    return done;
  };
  /** How much is in a folder; undefined: more than there is room for. */
  const sizeOf = async (path: string, room: Most, counts: boolean): Promise<Most | undefined> => {
    let [bytes, files] = [0, 0];
    let level = [path];
    while (level.length > 0) {
      const next: string[] = [];
      await each(level, async (one) => {
        if (bytes > room.bytes || files > room.files) return;
        for (const entry of await readdir(one, { withFileTypes: true }).catch(() => [])) {
          files += 1;
          if (entry.isDirectory()) next.push(join(one, entry.name));
          else if (counts && entry.isFile()) bytes += await lstat(join(one, entry.name)).then((it) => it.size, () => 0);
        }
      });
      level = next;
    }
    return bytes > room.bytes || files > room.files ? undefined : { bytes, files };
  };

  interface Without {
    readonly keys: string[];
    readonly above: string[];
    readonly large: string[];
    /** Folders that go on writing into the project, or lead there: they name it by its whole path. */
    readonly tied: string[];
    readonly inner: string[];
    readonly unread: string[];
  }
  const tiedIn = (folder: string): boolean => existsSync(join(folder, 'CMakeCache.txt')) || (process.platform === 'win32' && existsSync(join(folder, 'pyvenv.cfg')));
  /** A folder of Python's: its programs, and what was installed to be edited, name the project by its whole path. */
  const itsOwn = async (environment: string): Promise<void> => {
    const texts = [join(environment, 'pyvenv.cfg'), ...(await readdir(join(environment, 'bin')).catch(() => [])).map((name) => join(environment, 'bin', name))];
    for (const version of await readdir(join(environment, 'lib')).catch(() => [])) {
      const packages = join(environment, 'lib', version, 'site-packages');
      texts.push(...(await readdir(packages).catch(() => [])).filter((name) => /\.(?:pth|egg-link)$|^__editable__.*\.py$/.test(name)).map((name) => join(packages, name)));
    }
    await each(texts, async (path) => {
      const is = await lstat(path).catch(() => undefined);
      if (is?.isFile() !== true || is.size > SCRIPT_BYTES) return;
      const text = await readFile(path);
      if (text.includes(0)) return;
      const now = moved(text.toString('utf8'), [top, resolve(setup.project, relative(project, top))], folder);
      if (now === text.toString('utf8')) return;
      // It may be read only, and stays so.
      await chmod(path, is.mode | 0o200);
      await writeFile(path, now);
      await chmod(path, is.mode);
    });
  };
  /** One of the ignored things, with all that is in it; false when it was not brought. */
  const bring = async (path: string, without: Without, signal: AbortSignal | undefined): Promise<boolean> => {
    const environments: string[] = [];
    const one = async (from: string, to: string, is: { isFile(): boolean; isDirectory(): boolean; isSymbolicLink(): boolean }, theirs: boolean): Promise<readonly string[]> => {
      if (signal?.aborted === true) throw new Error('stopped');
      const said = relative(project, from).split(sep).join('/');
      if (is.isSymbolicLink()) {
        if (!(await linked(from, to))) without.above.push(said);
      } else if (is.isDirectory()) {
        const out = tiedIn(from) ? without.tied : existsSync(join(from, '.git')) ? without.inner : undefined;
        if (out !== undefined) {
          out.push(`${said}/`);
          return [];
        }
        if (existsSync(join(from, 'pyvenv.cfg'))) environments.push(to);
        await mkdir(to, { recursive: true });
        return [from];
      } else if (is.isFile()) {
        if (theirs && holdsKeys(from)) without.keys.push(said);
        else await copyFile(from, to, constants.COPYFILE_FICLONE);
      }
      return [];
    };
    const at = (from: string): string => join(folder, relative(top, from));
    /** Without one that cannot be copied, the rest is there. One that went meanwhile is not in the project either. */
    const unless = async <T>(from: string, isFolder: boolean, work: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await work();
      } catch (error) {
        const { code } = error as NodeJS.ErrnoException;
        if (code === undefined || STOPS_ALL.has(code)) throw error;
        // A folder made before it was looked into is empty.
        if (isFolder) await rmdir(at(from)).catch(() => undefined);
        // One that could be read before is there as the snapshot has it from then.
        if (code !== 'ENOENT' && !existsSync(at(from))) without.unread.push(`${relative(project, from).split(sep).join('/')}${isFolder ? '/' : ''}`);
        return undefined;
      }
    };
    const from = join(project, path);
    const first = await lstat(from).catch(() => undefined);
    if (first === undefined) return false;
    await mkdir(dirname(at(from)), { recursive: true });
    let level = await unless(from, first.isDirectory(), () => one(from, at(from), first, true));
    if (level === undefined) return false;
    while (level.length > 0) {
      const next: string[] = [];
      await each(level, async (inner) => {
        for (const entry of (await unless(inner, true, () => readdir(inner, { withFileTypes: true }))) ?? []) {
          const path = join(inner, entry.name);
          next.push(...((await unless(path, entry.isDirectory(), () => one(path, at(path), entry, !relative(top, path).split(sep).some((name) => REMADE.has(name))))) ?? []));
        }
      });
      level = next;
    }
    for (const environment of environments) await itsOwn(environment);
    return true;
  };

  const unread = new Set<string>();
  return {
    project: its,
    place,
    unread,
    async lay(signal) {
      const goesOn = (): void => {
        if (signal?.aborted === true) throw new Error('stopped');
      };
      goesOn();
      await away(folder);
      await mkdir(its, { recursive: true });
      const without: Without = { keys: [], above: [], large: [], tied: [], inner: [], unread: [] };
      const notes: string[] = [];
      const base = repository ? await history() : undefined;
      goesOn();
      if (top !== project && repository) {
        const prefix = `${relative(top, project).split(sep).join('/')}/`;
        const rest = base === undefined ? [] : listed(await made(['ls-files', '-z'])).filter((path) => !path.startsWith(prefix));
        if (rest.length > 0) await made(['checkout-index', '--force', '--quiet', '-z', '--stdin'], { input: rest.join('\0') });
      }
      await made(['read-tree', tree], { env: kept });
      await made(['checkout-index', '--all', '--force', '--quiet'], { env: kept });
      goesOn();

      // What stands in git as a link leads where it did in the project; what stands as a repository of its own is empty here.
      const [here, all] = await Promise.all([made(['ls-tree', '-r', '-z', tree], { env: kept }), base === undefined || top === project ? Buffer.alloc(0) : made(['ls-tree', '-r', '-z', '--full-tree', base])]);
      const special = (out: Buffer, root: string): { readonly mode: string; readonly path: string }[] =>
        listed(out).flatMap((line) => (/^1[26]0000 /.test(line) ? [{ mode: line.slice(0, 6), path: join(root, line.slice(line.indexOf('\t') + 1)) }] : []));
      for (const { mode, path } of [...special(all, top).filter((one) => !inside(one.path, project)), ...special(here, project)]) {
        const said = relative(project, path).split(sep).join('/');
        if (mode === '160000') {
          without.inner.push(`${said}/`);
          continue;
        }
        const to = join(folder, relative(top, path));
        // Written as a file where links are not to be had.
        if (!((await lstat(to).catch(() => undefined))?.isSymbolicLink() ?? false)) continue;
        const [was, target] = [await readlink(to), leads(await readlink(to), path)];
        if (target === was) continue;
        await unlink(to);
        if (target === undefined) without.above.push(said);
        else await symlink(target, to);
      }

      const shared = await sharing();
      const free = await statfs(place).then(({ bavail, bsize }) => bavail * bsize, () => Number.POSITIVE_INFINITY);
      const most = setup.most ?? (shared ? SHARED : { ...COPIED, bytes: Math.min(COPIED.bytes, free / 4) });
      let room = most;
      const isRemade = (path: string): boolean => path.split('/').some((name) => REMADE.has(name));
      const brought: string[] = [];
      // What tests cannot do without first.
      for (const path of (await ignored()).sort((a, b) => Number(isRemade(b)) - Number(isRemade(a)))) {
        goesOn();
        const is = await lstat(join(project, path)).catch(() => undefined);
        if (is === undefined) continue;
        if (is.isFile() && holdsKeys(path)) {
          without.keys.push(path);
          continue;
        }
        const size = is.isDirectory() ? await sizeOf(join(project, path), room, !shared) : { bytes: shared ? 0 : is.size, files: 1 };
        if (size === undefined || size.bytes > room.bytes || size.files > room.files) {
          without.large.push(path);
          continue;
        }
        room = { bytes: room.bytes - size.bytes, files: room.files - size.files };
        if ((await bring(path, without, signal)) && ![...without.tied, ...without.inner, ...without.above, ...without.unread].includes(path)) brought.push(path);
      }
      for (const path of without.unread) unread.add(path);
      const say = (words: string, paths: readonly string[]): void => {
        if (paths.length > 0) notes.push(`${words}: ${byName(paths)}`);
      };
      say('what git ignores is there as it is now, not as it was then', brought);
      say('files that hold keys are not there', without.keys);
      say('too large to be copied, not there', without.large);
      say('folders of tools that name the project by its whole path are not there', without.tied);
      say('links to a folder the project is in are not there', without.above);
      say('repositories of their own in the project are not there', without.inner);
      if (top !== project && repository) notes.push('of the rest of the repository, only what was committed then is there');
      return notes;
    },
    // By its files, not by the repository: what git ignores is looked through too.
    holds: async (line) => (await run(folder, 'git', ['grep', '--no-index', '--quiet', '--fixed-strings', '-e', line], { env: { ...LOOK_ENV, GIT_CONFIG_GLOBAL: EMPTY_TO_GIT, GIT_CONFIG_NOSYSTEM: '1' }, timeout: GIT_MS })).code === 0,
    async remove() {
      const { asks } = setup;
      const kept = asks === undefined || (await allKept(place, home, asks));
      // Held by no one from now on.
      writeFileSync(join(place, HELD), JSON.stringify({ asks }));
      await away(kept ? place : folder);
    },
  };
}
