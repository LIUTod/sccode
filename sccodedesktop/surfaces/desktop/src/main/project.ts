/**
 * The project's files, for the window: a folder as it is opened, a file to look at, every
 * file for finding one by name, and what is not committed. Read only, and only inside the project: a path is followed
 * to where it really is first, so no link leads out of it, and sccode's own home stays closed.
 *
 * Git is asked, never told: no command here takes its lock or refreshes its index, so the agent's own git commands
 * are not disturbed, and no program the repository names is run (`session/gitlook.ts`). Of what reads the whole project
 * one is at work at a time, all of its programs end with it, and where that takes too long, or in a folder that is no
 * project (`session/wide.ts`), the files are listed from the disk for a moment, the nearest first.
 */

import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { lstat, mkdir, open, readdir, realpath, stat } from 'node:fs/promises';
import { extname, isAbsolute, join, relative, sep } from 'node:path';

import { KEY_FILES, OWN } from '@sccode/session/closed';
import { documentKind } from '@sccode/session/documents';
import { behind, clearLocks, EMPTY_TO_GIT, endWhole, gitProgram, LOOK, LOOK_ENV, madeWhole, oneAtATime, oneThread, passingOver, restsFor, Round, tookTooLong, wasInTime } from '@sccode/session/gitlook';
import { mostOf, sideOf, stampOf, type FileSide } from '@sccode/session/fileside';
import { differences, ONE_PAIR, type Differs } from '@sccode/session/snapshot';
import { editable } from '@sccode/session/textbytes';
import { wideOf } from '@sccode/session/wide';

export interface Entry {
  readonly name: string;
  readonly folder: boolean;
  /** The project's `.gitignore` leaves it out. */
  readonly ignored?: true;
}

export interface FileView extends FileSide {
  /** When it last changed, in milliseconds. */
  readonly changed: number;
  /** Which contents these are, for text whose bytes would all come back when it is written again: it can be changed in the window. */
  readonly hash?: string;
}

export interface Index {
  /** Every file of the project that is not ignored, relative, with `/`, one after another with a zero byte between. */
  readonly paths: string;
  /** Files touched lately, with when (milliseconds), the latest first. */
  readonly recent: readonly (readonly [string, number])[];
  /** There are more files than are listed. */
  readonly cut?: true;
}

/** A file not committed, and which state of it this is (`stampOf`). */
export interface HeadFile extends Differs {
  readonly stamp: string;
}

export interface Head {
  readonly branch: string;
  /** Commits not pushed yet; undefined when the branch follows none elsewhere. */
  readonly ahead?: number;
  readonly files: readonly HeadFile[];
  readonly count: number;
  readonly added: number;
  readonly removed: number;
  /** Files git does not have yet are not among them: looking for them takes too long there. */
  readonly unlisted?: true;
}

/** Folders that can be made again, for a project git cannot be asked about (`session/snapshot.ts` skips the same). */
const REMADE: ReadonlySet<string> = new Set(['node_modules', '.venv', 'venv', '__pycache__', '.pytest_cache', '.mypy_cache']);
const NEVER: ReadonlySet<string> = new Set(['.git', '.DS_Store', 'Thumbs.db']);
const MOST_ENTRIES = 100_000;
const MOST_FILES = 200_000;
const MOST_CHANGED = 2000;
const TIME_MS = 15_000;
/** So often in a row before git is not asked for a while. */
const MOST_LATE = 2;
/** How long files are listed from the disk. */
const WALK_MS = 2000;
/** What a system keeps out of sight in the person's own folder. */
const unseen = (name: string): boolean => name.startsWith('.') || (process.platform === 'darwin' && name === 'Library') || (process.platform === 'win32' && name === 'AppData');

/** What opening with the system would run rather than show, by name; on Windows scripts too, and elsewhere those marked as programs. */
const RUNS = /\.(app|command|tool|terminal|workflow|action|scpt|scptd|applescript|pkg|mpkg|dmg|exe|com|bat|cmd|msi|msp|scr|pif|cpl|ps1|psm1|vbs|vbe|jse|wsf|wsh|hta|reg|lnk|url|webloc|fileloc|inetloc|jar|desktop|appimage|run|deb|rpm)$/i;
const SCRIPT = /\.(sh|bash|zsh|fish|ksh|csh|js|py|pyw|pyz|rb|pl|php)$/i;
export const runsWhenOpened = (name: string, mode: number): boolean => RUNS.test(name) || (process.platform === 'win32' ? SCRIPT.test(name) : (mode & 0o111) !== 0 && (extname(name) === '' || SCRIPT.test(name)));

export interface ProjectFiles {
  list(project: string, folder: string, all: boolean): Promise<Entry[]>;
  read(project: string, path: string): Promise<FileView>;
  /** Which of these are files of the project. */
  exist(project: string, paths: readonly string[]): Promise<boolean[]>;
  index(project: string): Promise<Index>;
  /** What is not committed; undefined where there is no repository. */
  head(project: string): Promise<Head | undefined>;
  headSides(project: string, path: string, from?: string): Promise<{ readonly before?: FileSide; readonly after?: FileSide }>;
  /** Where a path of the project really is, for the system to open or show. */
  place(project: string, path: string): Promise<string>;
  /** The same for a finished file anywhere else, by its absolute path: only a document (`session/documents.ts`), so nothing named here can be run. */
  document(path: string): Promise<string>;
}

/** `home`: sccode's own, which stays closed. `spare`: where an empty repository may be kept, for projects that are none. */
export function projectFiles(setup: { readonly home: string; readonly spare: string; /** The person's own folder. */ readonly person?: string }): ProjectFiles {
  const git = (cwd: string, args: readonly string[], input?: string, env?: Readonly<Record<string, string>>, round?: Round): Promise<{ readonly code: number | null; readonly out: Buffer }> =>
    new Promise((done) => {
      if (round?.ended !== undefined) return done({ code: null, out: Buffer.alloc(0) });
      const child = spawn(gitProgram(), [...LOOK, ...oneThread(cwd), ...args], { cwd, env: { ...process.env, ...LOOK_ENV, ...env }, stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
      let late = false;
      const timer = setTimeout(() => {
        late = true;
        endWhole(child);
      }, TIME_MS);
      behind(child);
      round?.add(child);
      const out: Buffer[] = [];
      child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
      child.stdin.on('error', () => {});
      child.on('error', () => (clearTimeout(timer), done({ code: null, out: Buffer.alloc(0) })));
      child.on('close', (code) => {
        clearTimeout(timer);
        done({ code: late || round?.ended !== undefined ? null : code, out: Buffer.concat(out) });
      });
      child.stdin.end(input);
    });

  const isInside = (path: string, root: string): boolean => {
    const between = relative(root, path);
    return between === '' || (between !== '..' && !between.startsWith(`..${sep}`) && !isAbsolute(between));
  };
  const rootOf = async (project: string): Promise<string> => {
    const root = isAbsolute(project) ? await realpath(project).catch(() => undefined) : undefined;
    if (root === undefined || join(root, '..') === root || !(await stat(root)).isDirectory()) throw new Error(`${project} is not a project folder`);
    return root;
  };
  /** Where a path of the project really is; throws when that is outside of it, or closed. */
  const placeIn = async (root: string, path: string): Promise<string> => {
    if (path.includes('\0') || isAbsolute(path)) throw new Error(`${path} is not in the project`);
    const real = await realpath(join(root, path)).catch(() => undefined);
    if (real === undefined) {
      if (!isInside(join(root, path), root)) throw new Error(`${path} is not in the project`);
      throw new Error(`${path} is not there`);
    }
    if (!isInside(real, root)) throw new Error(`${path} is not in the project`);
    await closed(real, path);
    return real;
  };
  /** sccode's home, but for the agent's own skills and the copies of projects sessions work in (`copies/<id>/<name>/`, without the note beside it), and its keys under any other name (a hard link). */
  const closed = async (real: string, path: string): Promise<void> => {
    const home = await realpath(setup.home).catch(() => setup.home);
    const copied = relative(join(home, 'copies'), real).split(sep);
    const inCopy = isInside(real, join(home, 'copies')) && (copied.length > 2 || (copied.length === 2 && (await stat(real)).isDirectory()));
    if (isInside(real, home) && !isInside(real, join(home, OWN)) && !inCopy) throw new Error(`${path} is kept out of reach`);
    // Whole numbers of any size: a file's own is longer on Windows than a plain number holds exactly.
    const found = await stat(real, { bigint: true });
    if (found.nlink < 2n || !found.isFile()) return;
    for (const name of Object.keys(KEY_FILES)) {
      const key = await stat(join(home, name), { bigint: true }).catch(() => undefined);
      if (key !== undefined && key.dev === found.dev && key.ino === found.ino) throw new Error(`${path} is kept out of reach`);
    }
  };

  /** How git is asked about this folder: as the repository it is in, or, when it is in none, with an empty one beside it. */
  const spare = new Map<string, Promise<Readonly<Record<string, string>> | undefined>>();
  const asRepository = (root: string): Promise<Readonly<Record<string, string>> | undefined> => {
    // Looked at again each time while it is none: the person may make it one.
    const known = spare.get(root) ?? look(root);
    spare.set(root, known);
    void known.then((env) => env === undefined || Object.keys(env).length > 0 ? spare.delete(root) : undefined);
    return known;
  };
  const look = async (root: string): Promise<Readonly<Record<string, string>> | undefined> => {
    const own = await git(root, ['rev-parse', '--is-inside-work-tree']);
    if (own.code === 0 && own.out.toString().trim() === 'true') return {};
    if (own.code === null) return undefined;
    if (!madeWhole(setup.spare)) {
      await mkdir(setup.spare, { recursive: true });
      // A new lock may be another window's, making it now; no git is let run longer.
      clearLocks(setup.spare, TIME_MS);
      if ((await git(setup.spare, ['init', '--quiet', '--bare', '.'])).code !== 0) return undefined;
    }
    return { GIT_DIR: setup.spare, GIT_WORK_TREE: root, GIT_CONFIG_GLOBAL: EMPTY_TO_GIT };
  };

  const list = (out: Buffer): string[] => out.toString('utf8').split('\0').filter((path) => path !== '');
  /** For a question that reads the project's files: goes before git's command. */
  const over = async (root: string, env?: Readonly<Record<string, string>>): Promise<readonly string[]> => (await passingOver((args) => git(root, args, undefined, env))).args;

  /**
   * Which of these the project ignores. The patterns are asked first, which takes no time however many the names are;
   * then, only of what they name, which is tracked all the same: git holds each name against every tracked file for
   * that, twenty seconds for a folder of 50,000.
   */
  const ignoredOf = async (root: string, names: readonly string[], env: Readonly<Record<string, string>>): Promise<string[]> => {
    const ask = async (some: readonly string[], ...how: readonly string[]): Promise<string[]> => (some.length === 0 ? [] : list((await git(root, ['check-ignore', ...how, '-z', '--stdin'], some.join('\0'), env)).out));
    return ask(await ask(names, '--no-index'));
  };

  const indexNow = async (root: string): Promise<Index> => {
    if (wideOf(root, setup.person) !== undefined) return walked(root, unseen);
    const env = await asRepository(root);
    if (env === undefined || restsFor(`index:${root}`) !== undefined) return walked(root);
    // One list without another would show files that are gone, or hide those that are there: all of them, or none.
    const round = new Round(endWhole);
    let failed = false;
    const fail = (): string[] => {
      failed = true;
      void round.end('one of them did not end in time');
      return [];
    };
    const run = async (args: readonly string[]): Promise<string[]> => {
      const { code, out } = await git(root, args, undefined, env, round);
      return code === null ? fail() : list(out);
    };
    const [known, fresh, gone, changed, log] = await Promise.all([
      run(['ls-files', '-z', '--cached']),
      run(['ls-files', '-z', '--others', '--exclude-standard']),
      run(['ls-files', '-z', '--deleted']),
      over(root, env).then((args) => run([...args, 'ls-files', '-z', '--modified']), fail),
      // The last commits' files, each commit's moment before them.
      run(['log', '-40', '--no-merges', '--name-only', '--relative', '--diff-filter=d', '-z', '--format=%x01%ct']),
    ]);
    if (failed) {
      tookTooLong(`index:${root}`, 'it takes too long', MOST_LATE);
      return walked(root);
    }
    wasInTime(`index:${root}`);
    const missing = new Set(gone);
    const paths = [...new Set([...known.filter((path) => !missing.has(path)), ...fresh.filter((path) => !path.endsWith('/'))])];
    const recent = new Map<string, number>();
    const touched = [...changed, ...fresh].filter((path) => !missing.has(path) && !path.endsWith('/')).slice(0, 500);
    // A project with no history of its own to read: its files' own times, while they are few.
    const looked = touched.length === 0 && log.length === 0 && paths.length <= 5000 ? paths : touched;
    await Promise.all(
      looked.map(async (path) => {
        const found = await stat(join(root, path)).catch(() => undefined);
        if (found !== undefined) recent.set(path, Math.round(found.mtimeMs));
      }),
    );
    let at = 0;
    let first = false;
    for (const piece of log) {
      const moment = /^\u0001(\d+)$/.exec(piece)?.[1];
      if (moment !== undefined) {
        at = Number(moment) * 1000;
        first = true;
        continue;
      }
      // Git puts a line's end between a commit's moment and its first name.
      const name = first ? piece.replace(/^\n/, '') : piece;
      first = false;
      if (!recent.has(name)) recent.set(name, at);
    }
    const all = new Set(paths);
    return { paths: paths.slice(0, MOST_FILES).join('\0'), recent: [...recent].filter(([path]) => all.has(path)).sort((a, b) => b[1] - a[1]).slice(0, 500), ...(paths.length > MOST_FILES ? { cut: true as const } : {}) };
  };

  /** Files git does not have yet; undefined where looking for them takes too long. */
  const newIn = async (root: string): Promise<string[] | undefined> => {
    const question = `new files:${root}`;
    if (wideOf(root, setup.person) !== undefined || restsFor(question) !== undefined) return undefined;
    const { code, out } = await git(root, ['ls-files', '-z', '--others', '--exclude-standard']);
    if (code === null) tookTooLong(question, 'it takes too long', MOST_LATE);
    else wasInTime(question);
    return code === null ? undefined : list(out).filter((path) => !path.endsWith('/'));
  };
  const headNow = async (root: string): Promise<Head | undefined> => {
    // Before the first commit: against nothing at all.
    const [past, base] = await Promise.all([over(root).catch(() => undefined), git(root, ['rev-parse', '--verify', '--quiet', 'HEAD']).then(({ code }) => (code === 0 ? 'HEAD' : EMPTY_TREE))]);
    if (past === undefined) return undefined;
    const said = await git(root, [...past, 'status', '--porcelain=v1', '-b', '--untracked-files=no', '--ignore-submodules', '--', '.']);
    if (said.code !== 0) return undefined;
    const first = said.out.toString('utf8').split('\n')[0] ?? '';
    const branch = /^## (?:No commits yet on |Initial commit on )?(HEAD \(no branch\)|.+?)(?:\.\.\..*)?$/.exec(first)?.[1]?.replace(/^HEAD .*/, 'HEAD') ?? '';
    const ahead = first.includes('...') && !first.includes('[gone]') ? Number(/\[ahead (\d+)/.exec(first)?.[1] ?? 0) : undefined;
    const [differ, fresh] = await Promise.all([
      git(root, [...past, 'diff', '--raw', '--numstat', '-z', '-M', '--no-abbrev', '--no-ext-diff', '--no-textconv', '--ignore-submodules', '--relative', base, '--', '.']),
      newIn(root),
    ]);
    if (differ.code === null) throw new Error('git did not list the changes in time');
    const files: Differs[] = [...(differences(`${ONE_PAIR}${differ.out.toString('utf8')}`)[0] ?? [])];
    for (const [n, path] of (fresh ?? []).entries()) files.push({ path, after: 'here', ...(n < 300 ? await linesIn(join(root, path), path) : {}) });
    files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    const sum = (of: 'added' | 'removed'): number => files.reduce((total, file) => total + (file[of] ?? 0), 0);
    return { branch, ...(ahead === undefined ? {} : { ahead }), files: files.slice(0, MOST_CHANGED).map((file) => ({ ...file, stamp: stampOf(join(root, file.path)) })), count: files.length, added: sum('added'), removed: sum('removed'), ...(fresh === undefined ? { unlisted: true as const } : {}) };
  };

  return {
    async list(project, folder, all) {
      const root = await rootOf(project);
      const at = await placeIn(root, folder === '' ? '.' : folder);
      const home = await realpath(setup.home).catch(() => setup.home);
      const found = (await readdir(at, { withFileTypes: true })).filter((entry) => !NEVER.has(entry.name) && join(at, entry.name) !== home).slice(0, MOST_ENTRIES);
      const env = await asRepository(root);
      const ignored = new Set<string>();
      if (env === undefined) for (const entry of found) if (REMADE.has(entry.name)) ignored.add(entry.name);
      if (env !== undefined && found.length > 0) {
        const within = relative(root, at).split(sep).join('/');
        const named = (name: string): string => (within === '' ? name : `${within}/${name}`);
        const back = new Map(found.map((entry) => [named(entry.name), entry.name]));
        for (const path of await ignoredOf(root, [...back.keys()], env)) ignored.add(back.get(path) ?? '');
      }
      const entries: Entry[] = [];
      for (const entry of found) {
        const hidden = ignored.has(entry.name);
        if (hidden && !all) continue;
        // A link is what it leads to, when that is in the project; otherwise it is only a name.
        const folderHere = entry.isDirectory() || (entry.isSymbolicLink() && (await stat(join(at, entry.name)).then((one) => one.isDirectory(), () => false)));
        entries.push({ name: entry.name, folder: folderHere, ...(hidden ? { ignored: true as const } : {}) });
      }
      // In plain order first, which costs little and leaves few to change places: tens of thousands compared by the
      // rules of the language alone would hold the main process, and the window with it, for a sixth of a second.
      return entries.sort((a, b) => (a.name < b.name ? -1 : 1)).sort((a, b) => Number(b.folder) - Number(a.folder) || BY_NAME.compare(a.name, b.name));
    },
    async read(project, path) {
      const real = await placeIn(await rootOf(project), path);
      // Opened once, then asked what it is: a pipe or a device would hang, and another file could take its place.
      const file = await open(real, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
      try {
        const found = await file.stat();
        if (!found.isFile()) throw new Error(`${path} is not a file`);
        const changed = Math.round(found.mtimeMs);
        if (found.size > mostOf(path)) return { bytes: found.size, changed, big: true };
        const bytes = await file.readFile();
        const side = sideOf(bytes, path);
        return { ...side, changed, ...(side.text !== undefined && editable(bytes) ? { hash: createHash('sha256').update(bytes).digest('hex') } : {}) };
      } finally {
        await file.close();
      }
    },
    async exist(project, paths) {
      const root = await rootOf(project);
      return Promise.all(paths.map((path) => placeIn(root, path).then((real) => lstat(real)).then((found) => found.isFile(), () => false)));
    },
    async index(project) {
      const root = await rootOf(project);
      return oneAtATime(`index:${root}`, () => indexNow(root));
    },
    async head(project) {
      const root = await rootOf(project);
      return oneAtATime(`head:${root}`, () => headNow(root));
    },
    async headSides(project, path, from) {
      const root = await rootOf(project);
      if (path.includes('\0') || !isInside(join(root, path), root) || (from !== undefined && !isInside(join(root, from), root))) throw new Error(`${path} is not in the project`);
      const name = `HEAD:./${from ?? path}`;
      const size = await git(root, ['cat-file', '-s', name]);
      const bytes = Number(size.out.toString('utf8'));
      const before = size.code !== 0 ? undefined : bytes > mostOf(path) ? { bytes, big: true as const } : sideOf((await git(root, ['cat-file', 'blob', name])).out, path);
      const after = await this.read(project, path).then(({ changed: _changed, ...side }) => side, () => undefined);
      return { ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) };
    },
    async place(project, path) {
      return placeIn(await rootOf(project), path);
    },
    async document(path) {
      const real = isAbsolute(path) && !path.includes('\0') ? await realpath(path).catch(() => undefined) : undefined;
      if (real === undefined) throw new Error(`${path} is not there`);
      if (documentKind(path) === undefined || documentKind(real) === undefined || !(await stat(real)).isFile()) throw new Error(`${path} is not a document`);
      await closed(real, path);
      return real;
    },
  };

  /** Lines of a new file, which git does not count until it is added. */
  async function linesIn(real: string, path: string): Promise<{ added?: number; removed?: number; binary?: true }> {
    const found = await stat(real).catch(() => undefined);
    if (found === undefined || !found.isFile() || found.size > mostOf(path)) return {};
    const file = await open(real, 'r');
    try {
      const { text } = sideOf(await file.readFile(), path);
      return text === undefined ? { binary: true } : { added: text === '' ? 0 : text.split('\n').length - (text.endsWith('\n') ? 1 : 0), removed: 0 };
    } finally {
      await file.close();
    }
  }

  /** Every file, where git cannot be asked: a level of folders after another, without those that can be made again, for as long as this takes. */
  async function walked(root: string, passes: (name: string) => boolean = () => false): Promise<Index> {
    const paths: string[] = [];
    const until = performance.now() + WALK_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // A folder may be long in answering: a drive elsewhere, or the person asked whether it may be read.
    const over = new Promise<undefined>((done) => (timer = setTimeout(() => done(undefined), WALK_MS)));
    let folders = [''];
    let cut = false;
    while (folders.length > 0 && !cut) {
      const next: string[] = [];
      for (const at of folders) {
        const found = await Promise.race([readdir(join(root, at), { withFileTypes: true }).catch(() => []), over]);
        if (found === undefined || performance.now() > until || paths.length >= MOST_FILES) {
          cut = true;
          break;
        }
        for (const entry of found) {
          const path = at === '' ? entry.name : `${at}/${entry.name}`;
          if (NEVER.has(entry.name) || REMADE.has(entry.name) || passes(entry.name)) continue;
          if (entry.isDirectory()) next.push(path);
          else if (entry.isFile()) paths.push(path);
        }
      }
      folders = next;
    }
    clearTimeout(timer);
    return { paths: paths.slice(0, MOST_FILES).join('\0'), recent: [], ...(cut ? { cut: true as const } : {}) };
  }
}

const BY_NAME = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
/** Git's name for a tree with nothing in it, the same everywhere. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
