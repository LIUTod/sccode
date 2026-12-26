/**
 * Snapshots of the project's files and of the folders beside it (`folders.ts`), so an undo can put back what anything changed — commands included.
 * A git object store of the session's own (`sessions/<id>/snapshots/`), with its own
 * index for each folder: the project's git, its index and its HEAD are never touched.
 *
 * Bytes are kept exactly: the store's own attributes turn off every conversion and filter (a project's
 * `.gitattributes` could otherwise store `\r\n` as `\n`), and the person's git configuration is not read (no filters,
 * hooks or line-ending settings of theirs apply). The project's `.gitignore` is followed, and folders that can be made
 * again (`node_modules`, virtual environments, caches) are skipped; what was left out is listed with each snapshot, so
 * a file a turn stops hiding is not taken for one it made.
 *
 * Big files are left out, and the biggest of too much at once: films, disk images and data sets would be copied whole
 * for each session, and every turn would wait for them. Deleting one is asked about first, as what an undo would not
 * bring back.
 *
 * Every turn waits for two of them, and on Windows starting a program costs what a small one takes elsewhere: git is
 * started twice, both at the same time, to see that nothing changed, and only when something did to keep it.
 *
 * No git on this computer, or a snapshot that takes too long: no snapshot, said why; undo then puts back only what
 * the file hands recorded. One that takes too long is not waited for and goes on by itself, so the next begins from it;
 * no other is begun meanwhile. A folder whose files cannot even be listed in a minute is left alone for a while
 * (`home/store/lane.ts`), and a whole disk or the person's own folder is never looked at (`wide.ts`).
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstat, open } from 'node:fs/promises';
import { closeSync, copyFileSync, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, rmSync, statSync, utimesSync, writeFileSync, type Stats } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import type { Environment, Lost } from '@sccode/hands';
// By itself: the desktop's main process has this file too, and takes in none of the hands.
import { holdsKeys, keysUnder } from '@sccode/hands/secrets';
import type { SnapshotFact } from '@sccode/home/format';
import { behind, clearLocks, EMPTY_TO_GIT, endNow, enter, gitAlone, linksIn, linkText, LONG_PATHS, madeWhole, nestedOf, onDisk, oneCase, oneThread, passingBy, restsFor, Round, sameLetters, STAGED, tookTooLong, wasInTime } from '@sccode/home/store';
import { holderOf } from '@sccode/home/within';

import { INSTRUCTION_NAMES, instructedIn } from './instructed.ts';
import { wideOf } from './wide.ts';

/**
 * A snapshot: the project's files as a tree, and what was there but left out (`hidden`: a blob listing the paths the
 * project's `.gitignore` and the skipped folders hid at that moment, NUL-separated, folders ending in `/`).
 */
export interface Taken extends Tree {
  /** The folders beside the project that could be taken; absent when there are none. */
  readonly also?: readonly (Tree & { readonly folder: string })[];
}
interface Tree {
  readonly tree: string;
  /** Absent in snapshots taken before it was kept: then nothing is known about what was hidden. */
  readonly hidden?: string;
}

/** A snapshot as the record has it. */
export const takenIn = ({ tree, hidden, also }: Taken | SnapshotFact): Taken => ({ tree, ...(hidden === undefined ? {} : { hidden }), ...(also === undefined ? {} : { also }) });
/** The later of two with only the folders the earlier has as well: of another, the two say nothing. */
export const shared = (from: Taken | undefined, to: Taken): Taken => (to.also === undefined ? to : { ...to, also: to.also.filter((one) => from?.also?.some((had) => had.folder === one.folder) === true) });

/**
 * A file that differs between two snapshots: its contents before and after, named `git:<blob>`, with `+x` when it can be
 * run and `+link` when it is a link (its contents are then where it leads); absent: no file.
 */
export interface Differs {
  readonly path: string;
  /** Renamed: where it was before. */
  readonly from?: string;
  readonly before?: string;
  readonly after?: string;
  /** Lines added and taken away, when they were counted; none for a file that is not text (`binary`). */
  readonly added?: number;
  readonly removed?: number;
  readonly binary?: true;
}

export interface Snapshots {
  /** The project's files now; undefined when they could not be taken. */
  take(): Promise<Taken | undefined>;
  /**
   * The same for looking only: beside the snapshots turns take, never in their way (its own index, its own queue).
   * Nothing is recorded by it.
   */
  glance(): Promise<Taken | undefined>;
  /**
   * What differs in each pair of snapshots, in the folders both have, all of them compared by one run of git. `lines`: counted. `renames`: a file
   * gone and one like it made are one file renamed.
   */
  compare(pairs: readonly { readonly from: Taken; readonly to: Taken }[], options: { readonly lines: boolean; readonly renames: boolean }): Promise<Differs[][]>;
  /** Of these files (absolute paths), those a snapshot does not show: in no folder it has, hidden, in a repository of their own. */
  leftOut(taken: Taken, paths: readonly string[]): Promise<ReadonlySet<string>>;
  /** Files left out for their size (absolute paths) that are there and came between two snapshots; `to` a glance: between it and now. */
  tooBig(from: Taken, to: Taken): Promise<readonly string[]>;
  /**
   * What changed between two snapshots, each file with its contents before and after (`git:<blob>`; absent: no file).
   * A file hidden when `from` was taken was there already, out of sight: showing up later (a turn changed the
   * `.gitignore`) is not a change, so it is not one.
   */
  changes(from: Taken, to: Taken): Promise<{ path: string; before?: string; after?: string }[]>;
  /** The bytes a `git:<blob>` reference stands for. */
  content(ref: string): Promise<Buffer>;
  /** The same for many, by one run of git; what the store does not have is left out. */
  contents(refs: readonly string[]): Promise<ReadonlyMap<string, Buffer>>;
  /** How many bytes that is, without reading them. */
  size(ref: string): Promise<number>;
  /** The reference the file at `path` would have now; undefined when there is no such file. */
  refOf(path: string): Promise<string | undefined>;
  /**
   * Of these paths of the project or of a folder beside it, what a snapshot taken now would leave out, so an undo would not bring it back: the
   * path itself when it is ignored, else what is ignored in it, and repositories of their own in it (`not-kept`).
   * Everything, when there are no snapshots. `since`: a snapshot an undo would go back to; what git ignores and was not
   * there then came since, and is no loss, but for a file that holds keys: those the person puts in by hand.
   */
  lost(paths: readonly string[], since?: Taken): Promise<readonly Lost[]>;
  /** The files of instructions for agents in folders below the project, or below this one beside it (`instructed.ts`), as the last `take` saw them; undefined before the first. */
  instructed(folder?: string): readonly string[] | undefined;
  /** Waits until `instructed` knows them of the project and of each folder beside it, and no longer than this. */
  told(ms: number): Promise<void>;
  /** Why there are none of the project, or of this folder, once that is known. */
  why(folder?: string): string | undefined;
  /** None is taken any more, and one being taken ends: once this is done, nothing of it works in the folders. */
  close(): Promise<void>;
}

export interface SnapshotOptions {
  /** The folders beside the project (`folders.ts`). */
  readonly folders?: () => readonly string[];
  /** A new file over so many bytes is left out. */
  readonly big?: number;
  /** New files are kept up to so many bytes in one snapshot: of more, the biggest are left out. */
  readonly most?: number;
  /** How long one is waited for, and the first of a session, which reads every file. */
  readonly waitMs?: number;
  readonly firstMs?: number;
  /** How long listing a folder's files may take before it is left alone. */
  readonly lookingMs?: number;
  /** So many files are left out each by its name; of more, whole folders of them are. */
  readonly names?: number;
  /** The person's own folder. */
  readonly person?: string;
  /** The person's environment, for git to be found where their own terminal finds it; this process's without it. */
  readonly env?: () => Promise<Environment>;
}
/** Text is smaller than this, however long; what is bigger was hardly made by hand. */
const BIG = 10_000_000;
/** About five seconds of a first snapshot, and the most a session's store begins with. */
const MOST = 200_000_000;
const WAIT_MS = 20_000;
/** With nothing on the disk read before, a large project takes longer than anyone should wait for a first answer. */
const FIRST_MS = 8_000;
/** Git itself is ended after this: when it is asked something, when it lists a folder's files, and when it keeps them. */
const ASKED_MS = 20_000;
const LOOKING_MS = 60_000;
const TAKING_MS = 600_000;
/** So often in a row one is not waited for to its end before the folder is left alone: a computer is busy now and then. */
const MOST_LATE = 2;
/**
 * Git holds the name of every file against each name left out: 60,000 names of 60,000 files took ten seconds a look.
 * A folder in which nearly all is left out goes as one name.
 */
const NAMES = 1000;
const MOST_NAMES = 5000;
const NEARLY = 0.9;
const FEWEST = 20;
/** Git ended by a close is waited for so long. */
const ENDING_MS = 2000;
/** A look that took longer read files that only their times set apart: they are written down then, so the next is quick again. */
const LONG_MS = 1000;
/** So many files are looked at together. */
const TOGETHER = 256;
/** A file that cannot be read, and could until now, is waited for so long. */
const HELD_MS = 1000;

/** Said of a folder with files left out all over it. */
const TOO_MANY = 'it holds too many files too large to be kept';

/** Folders that can be made again, skipped whatever the project's `.gitignore` says. */
export const SKIPPED: readonly string[] = ['node_modules/', '.venv/', 'venv/', '__pycache__/', '.pytest_cache/', '.mypy_cache/', '.DS_Store', 'Thumbs.db'];


export const exec = (ref: string): boolean => ref.endsWith('+x');
export const link = (ref: string): boolean => ref.endsWith('+link');
/** A reference, without what it says of the file besides its contents. */
export const blobIn = (ref: string): string => ref.replace(/^git:/, '').replace(/\+(x|link)$/, '');
const refTo = (blob: string, mode: string): string => `git:${blob}${mode === '100755' ? '+x' : mode === '120000' ? '+link' : ''}`;

const ADD: readonly string[] = ['-c', 'core.autocrlf=false', '-c', 'core.safecrlf=false'];
/**
 * The first look at a project keeps every file of it: all in one pack, not each in a file of its own (50,000 files:
 * 8 s and 9 MB instead of 45 s and 200 MB). Later ones keep the few that changed, each in its file: a pack for each
 * snapshot would be many to look through.
 */
const AT_ONCE: readonly string[] = ['-c', 'core.bigFileThreshold=1'];
/**
 * How many are a few. More of them, as a command makes, go into one pack as well: where making a file is slow (Windows,
 * a busy computer), thousands would not be kept in the time a snapshot may take, and what the turn did could be neither
 * shown nor undone.
 */
const FEW = 200;

/**
 * On Windows git waits for the disk with each file it keeps unless told not to, on the other systems it does not: a turn
 * that made thousands came near the time a snapshot may take, after which it could not be undone. After a power cut a
 * file kept in the last moment may be missing here; the project's own are not touched by this. An older git passes it by.
 */
const UNFLUSHED: readonly string[] = ['-c', 'core.fsync=-loose-object'];
/**
 * On Windows git asks for a whole folder at once instead of for each file in it: so it is set where git is installed
 * there, in the system's settings, which are not read here. Elsewhere it says nothing.
 */
const BY_FOLDER: readonly string[] = ['-c', 'core.fscache=true'];
/** Whether git takes names that differ in case for one. */
const inOneCase = (is: boolean): readonly string[] => ['-c', `core.ignorecase=${String(is)}`];

/** Git on a Mac joins the marks of letters to them, whatever the disk has (`é`, `が`): a name of its as the disk has it, which is how the hands record it. */
function asOnDisk(path: string): string {
  if (process.platform !== 'darwin' || path.normalize('NFD') === path) return path;
  const has = onDisk(path);
  return sameLetters(has, path) ? has : path;
}
/** And a name of the disk's as git has it. */
const asInGit = (name: string): string => (process.platform === 'darwin' ? name.normalize('NFC') : name);

interface Ran {
  readonly code: number | null;
  readonly out: Buffer;
  readonly err: string;
}

/**
 * What `git diff-tree --stdin -z --raw [--numstat]` printed: for each pair asked, its files (paths as git gives them).
 * What `git diff` prints the same way has no pairs: put `ONE_PAIR` before it.
 */
export function differences(printed: string): Differs[][] {
  const pairs: Map<string, Differs>[] = [];
  const fields = printed.split('\0');
  let at = 0;
  while (at < fields.length) {
    let field = fields[at++]!;
    // A pair begins with its two trees on a line of their own, whatever separates the rest.
    for (let head = PAIR.exec(field); head !== null; head = PAIR.exec(field)) {
      pairs.push(new Map());
      field = field.slice(head[0].length);
    }
    const files = pairs.at(-1);
    if (field === '' || files === undefined) continue;
    if (field.startsWith(':')) {
      const [oldMode, newMode, oldBlob, newBlob, status] = field.slice(1).split(' ') as [string, string, string, string, string];
      const from = /^[RC]/.test(status) ? fields[at++] : undefined;
      const path = fields[at++]!;
      // Nested repositories are recorded as links, not files: nothing to put back.
      if (oldMode === '160000' || newMode === '160000') continue;
      // By its letter, not by a name of zeros: against the files on disk git gives no name for the new side.
      files.set(path, { path, ...(from === undefined ? {} : { from }), ...(status === 'A' ? {} : { before: refTo(oldBlob, oldMode) }), ...(status === 'D' ? {} : { after: refTo(newBlob, newMode) }) });
      continue;
    }
    const [added, removed, name] = field.split('\t') as [string, string, string];
    // Renamed: both names follow, each on its own.
    if (name === '') at += 2;
    const file = files.get(name === '' ? fields[at - 1]! : name);
    if (file !== undefined) files.set(file.path, added === '-' ? { ...file, binary: true } : { ...file, added: Number(added), removed: Number(removed) });
  }
  return pairs.map((files) => [...files.values()]);
}

/** What git names these bytes. */
const nameOf = (bytes: Buffer): string => createHash('sha1').update(`blob ${String(bytes.length)}\0`).update(bytes).digest('hex');

/** What git would name the file at `path`, worked out here: no process for each of hundreds of files. */
function refOf(path: string): string | undefined {
  let found: Stats;
  try {
    found = lstatSync(path);
  } catch {
    return undefined;
  }
  if (found.isSymbolicLink()) return `git:${nameOf(Buffer.from(linkText(path)))}+link`;
  if (!found.isFile()) return 'not a regular file';
  const name = createHash('sha1').update(`blob ${String(found.size)}\0`);
  const fd = openSync(path, 'r');
  try {
    const piece = Buffer.alloc(1024 * 1024);
    for (let read = readSync(fd, piece); read > 0; read = readSync(fd, piece)) name.update(piece.subarray(0, read));
  } finally {
    closeSync(fd);
  }
  return `git:${name.digest('hex')}${process.platform !== 'win32' && (found.mode & 0o100) !== 0 ? '+x' : ''}`;
}
export const ONE_PAIR = `${'0'.repeat(40)} ${'0'.repeat(40)}\n`;
const PAIR = /^[0-9a-f]{40,64} [0-9a-f]{40,64}\n/;

/** One folder in the store: its index for the snapshots turns take, and the one for those only looked at. */
interface Place {
  readonly root: string;
  readonly index: string;
  readonly glance: string;
}
type At = Pick<Place, 'root' | 'index'>;

/** How the files of a folder are different from its index, those left out for their size not counted. */
interface Look {
  /** Changed, new and gone; a repository of its own ends in `/`. */
  readonly names: readonly string[];
  /** Of these, how many are to be read and kept. */
  readonly kept: number;
  /** Other files than before are left out. */
  readonly left: boolean;
  readonly long: boolean;
}

/** `folders`: those beside the project, asked for with each snapshot. */
export function openSnapshots(store: string, project: string, { folders = () => [], big = BIG, most = MOST, waitMs = WAIT_MS, firstMs = FIRST_MS, lookingMs = LOOKING_MS, names: mostNames = NAMES, person, env = async () => process.env }: SnapshotOptions = {}): Snapshots {
  /** Why the last one of each folder could not be taken; the project's also why there is no store. */
  const whys = new Map<string, string>();
  let ready: Promise<boolean> | undefined;
  /** Snapshots one at a time: two at once would fight over the same index. */
  let queue: Promise<unknown> = Promise.resolve();
  /** The next one, not begun: whoever asks for one meanwhile means it. */
  let next: Promise<Taken | undefined> | undefined;
  /** One was taken: from then on only what changed is read. */
  let begun = false;

  /** One that was not waited for to its end and goes on: none is begun, and none waited for, until it is over. */
  let goesOn: Promise<unknown> | undefined;
  let looking: Promise<Taken | undefined> | undefined;

  /** Why the project is not looked at: for what it is, or for now. */
  let wide: string | undefined | null = null;
  const closedTo = (): string | undefined => {
    if (wide === null) {
      const is = wideOf(project, person);
      wide = is === undefined ? undefined : is === 'root' ? 'the project is a whole disk: no snapshots are taken of it' : "the project is the person's own folder, or one it is in: no snapshots are taken of it";
    }
    return wide ?? restsFor(project);
  };

  /** What runs now, to be ended with the session. */
  const running = new Set<ChildProcess>();
  let closed = false;

  const placeOf = (root: string): Place => {
    const index = join(store, root === project ? 'index' : `index-${createHash('sha256').update(root).digest('hex').slice(0, 16)}`);
    return { root, index, glance: `${index}-glance` };
  };
  /** Of each folder, whether its disk takes names that differ in case for one: asked of that disk, as git looks at the store's. */
  const cases = new Map<string, boolean>();
  const caseOf = (root: string): boolean | undefined => {
    const known = cases.get(root) ?? oneCase(root);
    if (known !== undefined) cases.set(root, known);
    return known;
  };
  /** Repositories in a folder, as each index of the store has them: read with one snapshot, for the next `add` to pass by. */
  const links = new Map<string, readonly string[]>();
  /** What an index holds, as a tree: known until something is put into it. */
  const trees = new Map<string, string>();
  const instructed = new Map<string, readonly string[]>();
  /** Those who wait for the first of it. */
  const hears = new Set<() => void>();
  const knows = (root: string, paths: readonly string[]): void => {
    instructed.set(root, paths);
    for (const wake of hears) wake();
    hears.clear();
  };
  const readLinks = async (root: string, index: string, round?: Round): Promise<void> => {
    const printed = existsSync(index) ? (await git(STAGED, undefined, { root, index }, round)).out.toString('utf8') : '';
    links.set(index, linksIn(printed));
    // Nothing kept yet says nothing of what is there.
    if (index === placeOf(root).index && existsSync(index)) knows(root, instructedIn(printed));
  };
  const passed = async (root: string, index: string, round: Round): Promise<string[]> => {
    if (!links.has(index)) await readLinks(root, index, round);
    const nested = nestedOf(root, links.get(index)!);
    // Plain files by now: git would go on taking the folder for a repository, and keep nothing of it.
    const gone = links.get(index)!.filter((path) => !nested.includes(path));
    if (gone.length > 0) {
      trees.delete(index);
      await git(['update-index', '-z', '--force-remove', '--stdin'], gone.join('\0'), { root, index }, round);
      links.set(index, nested);
    }
    return passingBy(nested);
  };

  /** `round`: what it is a part of, which says how long it may take; without one it is a question of its own. */
  const git = async (args: readonly string[], input?: Buffer | string, at: { readonly root: string; readonly index?: string } = { root: project }, round?: Round): Promise<Ran> => {
    const its = await env();
    const oneOf = caseOf(at.root);
    return new Promise((done) => {
      if (closed || round?.ended !== undefined) return done({ code: null, out: Buffer.alloc(0), err: round?.ended ?? 'the session is closed' });
      const child = spawn(gitAlone(its), [...LONG_PATHS, ...UNFLUSHED, ...BY_FOLDER, ...oneThread(at.root), '-c', `core.excludesFile=${leftFile(at.root)}`, ...(oneOf === undefined ? [] : inOneCase(oneOf)), ...args], {
        cwd: at.root,
        env: {
          ...its,
          GIT_DIR: store,
          GIT_WORK_TREE: at.root,
          // The person's own git settings never apply to the store.
          GIT_CONFIG_GLOBAL: EMPTY_TO_GIT,
          GIT_CONFIG_NOSYSTEM: '1',
          GIT_TERMINAL_PROMPT: '0',
          // Names are worked out here too (`refOf`): the store's are SHA-1 whatever the person set for new repositories.
          GIT_DEFAULT_HASH: 'sha1',
          ...(at.index === undefined ? {} : { GIT_INDEX_FILE: at.index }),
        },
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      });
      const out: Buffer[] = [];
      let err = '';
      behind(child);
      running.add(child);
      round?.add(child);
      const timer = round === undefined ? setTimeout(() => endNow(child), ASKED_MS) : undefined;
      child.stdout.on('data', (chunk: Buffer) => out.push(chunk));
      child.stderr.on('data', (chunk: Buffer) => (err += chunk.toString('utf8')));
      child.stdin.on('error', () => {});
      child.on('error', (error) => {
        clearTimeout(timer);
        running.delete(child);
        done({ code: null, out: Buffer.alloc(0), err: error.message });
      });
      child.on('close', (code, signal) => {
        clearTimeout(timer);
        running.delete(child);
        done({ code, out: Buffer.concat(out), err: signal === 'SIGKILL' ? (round?.ended ?? `took longer than ${String(ASKED_MS / 1000)} s`) : err });
      });
      child.stdin.end(input);
    });
  };

  /** What a git that was cut off had written of a pack stays there under a name nothing reads. */
  const sweep = (): void => {
    const packs = join(store, 'objects', 'pack');
    for (const name of existsSync(packs) ? readdirSync(packs) : []) if (name.startsWith('tmp_')) rmSync(join(packs, name), { force: true });
  };

  /** Makes the store the first time. */
  const prepare = (): Promise<boolean> =>
    (ready ??= (async () => {
      if (!madeWhole(store)) {
        mkdirSync(store, { recursive: true });
        // This session's alone: a lock there is of one that was cut off.
        clearLocks(store);
        const made = await git(['init', '--quiet', '--template=']);
        if (made.code !== 0) {
          whys.set(project, made.err.includes('ENOENT') || made.code === null ? 'git is not installed on this computer' : `git could not make the store: ${made.err.trim()}`);
          return false;
        }
      }
      sweep();
      const info = join(store, 'info');
      mkdirSync(info, { recursive: true });
      writeFileSync(join(info, 'exclude'), `${SKIPPED.join('\n')}\n`);
      // Highest precedence of all attributes: no conversion, no filter, bytes as they are; and whether a file is text is
      // seen from its bytes (`!diff`), not from what the project says of it.
      writeFileSync(join(info, 'attributes'), '* -text -filter -ident -eol !diff -merge\n');
      return true;
    })());

  /**
   * The files of a folder left out for their size, relative to it, written down where git reads what to ignore. One left
   * out stays so for as long as it is there: a turn that made it smaller did not make it.
   */
  const left = new Map<string, Set<string>>();
  const leftFile = (root: string): string => `${placeOf(root).index}-left-out`;
  const leftIn = (root: string): Set<string> => {
    const had = left.get(root);
    if (had !== undefined) return had;
    const file = leftFile(root);
    const read = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter((line) => line !== '').map((line) => line.slice(1).replace(/\\(.)/g, '$1')) : []);
    // Written before folders went as one name: found again with the next look.
    if (read.size > MOST_NAMES) {
      rmSync(file);
      read.clear();
    }
    left.set(root, read);
    return read;
  };
  /** Whether a path, relative and with `/`, is left out for its size: by its own name, or with a folder it is in. */
  const isLeft = (known: ReadonlySet<string>, path: string): boolean => {
    if (known.has(path)) return true;
    for (let end = path.indexOf('/'); end >= 0; end = path.indexOf('/', end + 1)) if (known.has(path.slice(0, end + 1))) return true;
    return false;
  };
  /**
   * These names, with each folder in which nearly every file is one of them as one name (ending in `/`), the outermost
   * that is so. A folder something is kept of is none: what is new in it would be left out with it.
   */
  const gathered = async (at: At, all: readonly string[], out: readonly string[], round: Round): Promise<string[]> => {
    const kept = existsSync(at.index) ? (await git(['ls-files', '-z', '--cached'], undefined, at, round)).out.toString('utf8').split('\0') : [];
    const [count, big] = [new Map<string, number>(), new Map<string, number>()];
    const add = (to: Map<string, number>, path: string): void => {
      for (let end = path.indexOf('/'); end >= 0; end = path.indexOf('/', end + 1)) to.set(path.slice(0, end + 1), (to.get(path.slice(0, end + 1)) ?? 0) + 1);
    };
    for (const path of [...all, ...kept]) add(count, path);
    for (const path of out) add(big, path);
    const has = new Map<string, number>();
    for (const path of kept) add(has, path);
    const found = new Set<string>();
    for (const path of out) {
      let name = path;
      for (let end = path.indexOf('/'); end >= 0; end = path.indexOf('/', end + 1)) {
        const folder = path.slice(0, end + 1);
        const its = big.get(folder)!;
        if (has.has(folder) || its < FEWEST || its < count.get(folder)! * NEARLY) continue;
        name = folder;
        break;
      }
      found.add(name);
    }
    return [...found];
  };
  /** Of files not kept before, leaves out those too big; returns whether others are left out now than before. */
  const leaveOut = async (at: At, fresh: readonly string[], round: Round): Promise<boolean> => {
    const { root } = at;
    const known = leftIn(root);
    const gone = [...known].filter((path) => !existsSync(join(root, path)));
    // A name with a line end in it cannot be written where git reads what to ignore.
    const names = fresh.filter((name) => !name.endsWith('/') && !name.includes('\n'));
    const sizes: { readonly name: string; readonly size: number }[] = [];
    for (let from = 0; from < names.length && round.ended === undefined; from += TOGETHER) {
      const seen = await Promise.all(names.slice(from, from + TOGETHER).map(async (name) => ({ name, size: await lstat(join(root, name)).then((stat) => stat.size, () => 0) })));
      sizes.push(...seen);
    }
    sizes.sort((a, b) => b.size - a.size);
    let sum = sizes.reduce((all, one) => all + one.size, 0);
    const out: string[] = [];
    for (const { name, size } of sizes) {
      if (size <= big && sum <= most) break;
      out.push(name);
      sum -= size;
    }
    if (gone.length === 0 && out.length === 0) return false;
    const now = new Set([...known].filter((path) => !gone.includes(path)));
    for (const path of now.size + out.length > mostNames ? await gathered(at, names, out, round) : out) now.add(path);
    // Ended meanwhile: what was not looked at is not known.
    if (round.ended !== undefined) return false;
    if (now.size > MOST_NAMES) throw new Error(TOO_MANY);
    left.set(root, now);
    writeFileSync(leftFile(root), [...now].map((path) => `/${path.replace(/[\\*?[\]!# ]/g, '\\$&')}\n`).join(''));
    return true;
  };

  /** What git leaves out of a folder now (NUL-separated, folders ending in `/`), as the project's `.gitignore` and the store's own list say. */
  const leavesOut = async (at: At, round: Round): Promise<Buffer> => {
    const listed = await git(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory'], undefined, at, round);
    if (listed.code !== 0) throw new Error(listed.err);
    return listed.out;
  };
  /**
   * Of files whose names are new, those the index has under a name in another case: that name goes from it, as it did
   * from the disk. Their new names; from `names` goes what is not new but left out, which git minds the case of here.
   */
  const recased = async (at: At, names: Map<string, string>, hidden: () => Promise<Buffer>, round: Round): Promise<ReadonlySet<string>> => {
    const fresh = (): string[] => [...names].flatMap(([name, mark]) => (mark === '?' ? [name] : []));
    if (fresh().length === 0) return new Set();
    const isHidden = hides((await hidden()).toString('utf8').split('\0').filter((entry) => entry !== ''));
    for (const name of fresh()) if (isHidden(name)) names.delete(name);
    const others = new Map(fresh().map((name) => [name.replace(/\/$/, '').toLowerCase(), name]));
    if (others.size === 0 || !existsSync(at.index)) return new Set();
    const is = (name: string): string => {
      const { dev, ino } = lstatSync(join(at.root, name), { bigint: true, throwIfNoEntry: false }) ?? {};
      return `${String(dev)} ${String(ino)}`;
    };
    const kept = (await git(['ls-files', '-z', '--cached'], undefined, at, round)).out.toString('utf8').split('\0');
    const had = kept.flatMap((name) => {
      const other = name === '' ? undefined : others.get(name.toLowerCase());
      return other !== undefined && other.replace(/\/$/, '') !== name && is(other) === is(name) ? [{ name, other }] : [];
    });
    if (had.length === 0) return new Set();
    trees.delete(at.index);
    const gone = await git(['update-index', '-z', '--force-remove', '--stdin'], had.map(({ name }) => name).join('\0'), at, round);
    if (gone.code !== 0) throw new Error(gone.err);
    for (const { name } of had) names.delete(name);
    return new Set(had.map(({ other }) => other));
  };

  /** Undefined: git could not say. `hidden`: what it leaves out, asked for when it is needed. */
  const lookAt = async (at: At, passing: readonly string[], round: Round, hidden: () => Promise<Buffer>): Promise<Look | undefined> => {
    const { root, index } = at;
    const began = performance.now();
    // By their exact names: where the disk takes two for one, git takes a file for the one it has, and its new name for none.
    const exactly = caseOf(root) === true;
    const listed = await git([...(exactly ? inOneCase(false) : []), 'ls-files', '-z', '-t', '--others', '--modified', '--deleted', '--exclude-standard', '--', '.', ...passing], undefined, at, round);
    if (listed.code !== 0) return undefined;
    // Each with a letter before it: `?` new, `C` changed, `R` gone (then said to be changed too).
    const names = new Map<string, string>();
    for (const entry of listed.out.toString('utf8').split('\0')) if (entry !== '' && names.get(entry.slice(2)) !== 'R') names.set(entry.slice(2), entry[0]!);
    const renamed = exactly ? await recased(at, names, hidden, round) : new Set<string>();
    // Of a folder not kept before they are known by now: keeping its files takes longer than naming them.
    if (index === placeOf(root).index && !instructed.has(root)) knows(root, instructedIn([...names.keys()].filter((name) => INSTRUCTION_NAMES.includes(name.slice(name.lastIndexOf('/') + 1))).map((name) => `\t${name}\0`).join('')));
    const left = await leaveOut(at, [...names].flatMap(([name, mark]) => (mark === '?' && !renamed.has(name) ? [name] : [])), round);
    if (left) for (const [name, mark] of names) if (mark === '?' && isLeft(leftIn(root), name)) names.delete(name);
    return { names: [...names.keys()], kept: [...names.values()].filter((mark) => mark !== 'R').length, left, long: performance.now() - began > LONG_MS };
  };

  /** By index: the files the last look at a folder passed by, since they could not be read then. */
  const unread = new Map<string, readonly string[]>();
  /** Which of these cannot be opened: another account's (what a container wrote), or held by a program for itself alone (Windows). */
  const unreadable = async (root: string, names: readonly string[]): Promise<string[]> => {
    const found: string[] = [];
    for (let from = 0; from < names.length; from += TOGETHER) {
      const seen = await Promise.all(
        names.slice(from, from + TOGETHER).map(async (name) => {
          const path = join(root, name);
          try {
            if ((await lstat(path)).isFile()) await (await open(path, 'r')).close();
            return false;
          } catch (error) {
            return ['EACCES', 'EPERM', 'EBUSY'].includes((error as NodeJS.ErrnoException).code ?? '');
          }
        }),
      );
      found.push(...names.slice(from, from + TOGETHER).filter((_, at) => seen[at]));
    }
    return found;
  };

  /**
   * The files of a folder as they are now, as a tree in the store; throws what git has to say when they cannot be kept.
   * Git keeps nothing at all when one file cannot be read, or went while it looked: it is asked once more, without
   * those that cannot be read. Of them the tree has what was kept before, if anything was.
   */
  const treeNow = async (at: At, passing: readonly string[], look: Look | undefined, round: Round): Promise<string> => {
    const { root, index } = at;
    const first = !existsSync(index);
    const same = look?.names.length === 0;
    const known = trees.get(index);
    if (known !== undefined && same && !look.long) return known;
    trees.delete(index);
    const shut = new Set(unread.get(index) ?? unread.get(placeOf(root).index));
    unread.delete(index);
    if (first || !same || look.long) {
      const add = [...ADD, ...(first || (look?.kept ?? 0) > FEW ? AT_ONCE : []), 'add', '--all'];
      let added = await git([...add, '--', '.', ...passing], undefined, at, round);
      if (added.code !== 0 && added.code !== null) {
        let held = await unreadable(root, look?.names ?? []);
        // Passed by, a file the turn just made would be in no undo, and no one told: what looks through new files (Windows) has it for a moment.
        for (const end = performance.now() + HELD_MS; held.some((name) => !shut.has(name)) && performance.now() < end && round.ended === undefined; ) {
          await sleep(50);
          held = await unreadable(root, held);
        }
        unread.set(index, held);
        added = await git([...add, '--pathspec-from-file=-', '--pathspec-file-nul'], ['.', ...passing, ...unread.get(index)!.map((name) => `:(exclude,literal)${name}`)].join('\0'), at, round);
      }
      if (added.code !== 0) throw new Error(added.err);
    }
    // Every file of the index is read for these: only when one of them may be new or gone.
    const others = look === undefined || look.names.some((name) => name.endsWith('/') || INSTRUCTION_NAMES.includes(name.slice(name.lastIndexOf('/') + 1)));
    const [tree] = await Promise.all([git(['write-tree'], undefined, at, round), others ? readLinks(root, index, round) : undefined]);
    if (tree.code !== 0) throw new Error(tree.err);
    const name = tree.out.toString('utf8').trim();
    trees.set(index, name);
    return name;
  };

  /** Bytes into the store; git is started only for what it does not have yet. */
  const keep = async (bytes: Buffer): Promise<string> => {
    const name = nameOf(bytes);
    if (existsSync(join(store, 'objects', name.slice(0, 2), name.slice(2)))) return name;
    const kept = await git(['hash-object', '-w', '--stdin'], bytes);
    if (kept.code !== 0) throw new Error(kept.err);
    return name;
  };

  const takeAt = async (root: string): Promise<Tree | undefined> => {
    const at: At = placeOf(root);
    const leave = await enter(root, 'snapshot');
    const round = new Round();
    const fail = (why: string): undefined => void whys.set(root, why);
    try {
      // Another session may have found it too large while this one stood in line.
      const rests = restsFor(root);
      if (rests !== undefined) return fail(rests);
      if (!existsSync(root)) throw new Error('the folder is not there');
      round.within(lookingMs, `its files cannot be listed in ${String(lookingMs / 1000)} s`);
      // The store is this session's alone and snapshots run one at a time, so a lock still there was left by a git
      // cut off in the middle (it took too long): without clearing it, every later snapshot would fail.
      rmSync(`${at.index}.lock`, { force: true });
      // What the folder's .gitignore and the store's own exclude hide is left out. It is listed: without that, a file
      // the next `.gitignore` stops hiding would look new, and undo would delete it.
      const passing = await passed(root, at.index, round);
      const leaves = leavesOut(at, round);
      const parts = [lookAt(at, passing, round, () => leaves), leaves] as const;
      const [look, listed] = await Promise.all(parts).catch(async (error: unknown) => {
        // One of them is not enough: the other is not left at work, nor is the next one begun beside it.
        await round.end((error as Error).message);
        await Promise.allSettled(parts);
        throw error;
      });
      const out = look?.left === true ? await leavesOut(at, round) : listed;
      if (round.ended !== undefined) throw new Error(round.ended);
      round.within(TAKING_MS, `its files cannot be kept in ${String(TAKING_MS / 1000)} s`);
      const tree = await treeNow(at, passing, look, round);
      // One that could not be read is there all the same: read later, it is not one made since.
      const hidden = await keep(Buffer.concat([out, ...(unread.get(at.index) ?? []).map((name) => Buffer.from(`${name}\0`))]));
      whys.delete(root);
      if (root === project) begun = true;
      return { tree, hidden };
    } catch (error) {
      const why = `the snapshot could not be taken: ${(error as Error).message.trim().split('\n')[0] ?? ''}`;
      if (round.late || (error as Error).message === TOO_MANY) tookTooLong(root, why);
      return fail(why);
    } finally {
      await round.end('it is over');
      if (round.late && running.size === 0) sweep();
      leave();
    }
  };

  const glanceAt = async (root: string): Promise<Tree | undefined> => {
    // An index of its own, begun from the turns' own whenever that one is newer: what they looked at is not read again.
    const { index, glance: own } = placeOf(root);
    for (;;) {
      if (closed || !existsSync(root) || restsFor(root) !== undefined || restsFor(own) !== undefined) return undefined;
      const round = new Round();
      let madeWay = false;
      const leave = await enter(root, 'look', () => {
        madeWay = true;
        void round.end('a snapshot goes first');
      });
      try {
        round.within(waitMs, 'it takes too long');
        rmSync(`${own}.lock`, { force: true });
        const age = (path: string): number => (existsSync(path) ? statSync(path).mtimeMs : 0);
        if (age(index) > age(own)) {
          copyFileSync(index, own);
          links.delete(own);
          trees.delete(own);
          if (links.has(index)) links.set(own, links.get(index)!);
          if (trees.has(index)) trees.set(own, trees.get(index)!);
          // As old as it is: git looks into a file written in the same moment as the index, and at no other of the same size and time.
          const { atime, mtime } = statSync(index);
          utimesSync(own, atime, mtime);
        }
        const at = { root, index: own };
        const passing = await passed(root, own, round);
        const tree = await treeNow(at, passing, await lookAt(at, passing, round, () => leavesOut(at, round)), round);
        wasInTime(own);
        return { tree };
      } catch {
        if (!madeWay) {
          if (round.late) tookTooLong(own, 'it takes too long', MOST_LATE);
          return undefined;
        }
      } finally {
        await round.end('it is over');
        leave();
      }
    }
  };

  /** The project's and each folder's at the same time; one of a folder that could not be taken is left out. */
  const all = async (one: (root: string) => Promise<Tree | undefined>): Promise<Taken | undefined> => {
    const why = closedTo();
    if (why !== undefined) whys.set(project, why);
    if (why !== undefined || !(await prepare())) return undefined;
    const beside = folders();
    const [main, ...rest] = await Promise.all([project, ...beside].map(one));
    const also = rest.flatMap((tree, n) => (tree === undefined ? [] : [{ folder: beside[n]!, ...tree }]));
    return main === undefined ? undefined : { ...main, ...(also.length === 0 ? {} : { also }) };
  };

  /** The paths hidden when a snapshot was taken, relative to its folder; folders end in `/`. */
  const hiddenIn = async (taken: Tree): Promise<readonly string[]> => {
    if (taken.hidden === undefined) return [];
    const ran = await git(['cat-file', 'blob', taken.hidden]);
    if (ran.code !== 0) throw new Error(`what snapshot ${taken.tree} left out cannot be read: ${ran.err.trim()}`);
    return ran.out.toString('utf8').split('\0').filter((entry) => entry !== '');
  };

  /** Whether a path (relative, with `/`) is one of the hidden ones or in one of the hidden folders. */
  const hides = (hidden: readonly string[]): ((path: string) => boolean) => {
    const files = new Set(hidden.filter((entry) => !entry.endsWith('/')));
    const folders = new Set(hidden.filter((entry) => entry.endsWith('/')));
    return (path) => {
      if (files.has(path)) return true;
      for (let end = path.indexOf('/'); end >= 0; end = path.indexOf('/', end + 1)) if (folders.has(path.slice(0, end + 1))) return true;
      return false;
    };
  };

  const compare: Snapshots['compare'] = async (pairs, { lines, renames }) => {
    if (pairs.length === 0) return [];
    const each = pairs.flatMap(({ from, to }, pair) => [
      { pair, root: project, from: from as Tree, to: to as Tree },
      ...(to.also ?? []).flatMap((after) => (from.also ?? []).flatMap((before) => (before.folder === after.folder ? [{ pair, root: after.folder, from: before, to: after }] : []))),
    ]);
    const asked = `${each.map(({ from, to }) => `${from.tree} ${to.tree}`).join('\n')}\n`;
    const args = ['diff-tree', '--stdin', '--always', '-r', '-z', '--raw', ...(renames ? ['-M', '-l400'] : ['--no-renames'])];
    let ran = await git(lines ? [...args, '--numstat'] : args, asked);
    // Counting reads every changed file: when that takes too long, what changed is still said, without the lines.
    if (ran.code !== 0 && lines) ran = await git(args, asked);
    if (ran.code !== 0) throw new Error(`the snapshots ${pairs[0]!.from.tree} and ${pairs[0]!.to.tree} cannot be compared: ${ran.err.trim()}`);
    const read = differences(ran.out.toString('utf8'));
    const found = await Promise.all(
      each.map(async ({ root, from }, at) => {
        const its = read[at] ?? [];
        const isHidden = hides(await hiddenIn(from));
        return (
          its
            // There all along, out of sight until the `.gitignore` changed.
            .filter((file) => file.before !== undefined || !isHidden(file.path))
            .map((file) => ({ ...file, path: asOnDisk(join(root, file.path)), ...(file.from === undefined ? {} : { from: asOnDisk(join(root, file.from)) }) }))
        );
      }),
    );
    return pairs.map((_, pair) => each.flatMap((one, at) => (one.pair === pair ? found[at]! : [])));
  };

  const lostAt = async (root: string, paths: readonly string[]): Promise<Lost[]> => {
    const all = (): Lost[] => paths.map((path) => ({ path, why: 'not-kept' }));
    if (closedTo() !== undefined || !(await prepare())) return all();
    const at = { root, index: placeOf(root).index };
    const named = paths.map((path) => ({ path, name: asInGit(relative(root, path)) }));
    const checked = await git(['check-ignore', '--no-index', '-z', '--stdin'], Buffer.from(named.map((one) => one.name).filter((name) => name !== '').join('\0')), at);
    // 1: none of them is ignored; anything else is git unable to say.
    if (checked.code !== 0 && checked.code !== 1) return all();
    const ignored = new Set(checked.out.toString('utf8').split('\0').filter((name) => name !== ''));
    const tooBig = leftIn(root);
    const why = (name: string): Lost['why'] => (isLeft(tooBig, name.split(sep).join('/')) ? 'not-kept' : 'ignored');
    const lost: Lost[] = named.filter((one) => ignored.has(one.name)).map((one) => ({ path: one.path, why: why(one.name) }));
    for (const name of unread.get(at.index) ?? []) if (named.some((one) => one.name === '' || name === one.name.split(sep).join('/') || name.startsWith(`${one.name.split(sep).join('/')}/`))) lost.push({ path: join(root, name), why: 'not-kept' });
    const looked = named.filter((one) => !ignored.has(one.name) && lstatSync(one.path, { throwIfNoEntry: false })?.isDirectory() === true);
    if (looked.length === 0) return lost;
    const inside = await git(['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory', '--', ...looked.map((one) => (one.name === '' ? '.' : one.name))], undefined, at);
    if (inside.code !== 0) return all();
    for (const entry of inside.out.toString('utf8').split('\0')) if (entry !== '') lost.push({ path: join(root, entry.replace(/\/$/, '')), why: why(entry) });
    for (const one of looked) if (one.name !== '' && existsSync(join(one.path, '.git'))) lost.push({ path: one.path, why: 'not-kept' });
    return lost;
  };

  /** Without what git ignores that was not there when this snapshot was taken. */
  const cameSince = async (root: string, before: Tree | undefined, lost: readonly Lost[]): Promise<readonly Lost[]> => {
    if (before?.hidden === undefined || !lost.some((one) => one.why === 'ignored')) return lost;
    const hidden = await hiddenIn(before).catch(() => undefined);
    if (hidden === undefined) return lost;
    const isHidden = hides(hidden);
    const wasThere = (path: string): boolean => {
      const name = asInGit(relative(root, path)).split(sep).join('/');
      return isHidden(name) || hidden.some((entry) => entry === `${name}/` || entry.startsWith(`${name}/`));
    };
    const keys = async (path: string): Promise<boolean> => holdsKeys(path) || (await keysUnder(path))?.length !== 0;
    const stays = await Promise.all(lost.map(async (one) => one.why !== 'ignored' || wasThere(one.path) || (await keys(one.path))));
    return lost.filter((_, n) => stays[n]);
  };

  return {
    async take() {
      if (goesOn !== undefined) return undefined;
      let own = next;
      if (own === undefined) {
        own = queue.then(() => {
          next = undefined;
          return all(takeAt);
        }).catch(() => undefined);
        next = own;
        queue = own;
      }
      const longest = begun ? waitMs : firstMs;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const over = new Promise<'late'>((done) => (timer = setTimeout(() => done('late'), longest)));
      const taken = await Promise.race([own, over]);
      clearTimeout(timer);
      if (taken !== 'late') {
        if (taken !== undefined) wasInTime(project);
        return taken;
      }
      const why = `the snapshot could not be taken: it takes longer than ${String(longest / 1000)} s`;
      whys.set(project, why);
      if (goesOn === undefined) {
        const first = !begun;
        goesOn = own.finally(() => {
          goesOn = undefined;
          // The first may take its time; when the later ones do as well, they are of no use to any turn.
          if (!first && !closed) tookTooLong(project, why, MOST_LATE);
        });
      }
      return undefined;
    },
    async close() {
      closed = true;
      const over = [...running].map((child) => new Promise<void>((done) => child.once('close', () => done())));
      for (const child of running) endNow(child);
      if (over.length > 0) await Promise.race([Promise.all(over), new Promise((done) => setTimeout(done, ENDING_MS).unref())]);
    },
    async glance() {
      looking ??= all(glanceAt).catch(() => undefined).finally(() => (looking = undefined));
      let timer: ReturnType<typeof setTimeout> | undefined;
      const over = new Promise<undefined>((done) => (timer = setTimeout(() => done(undefined), waitMs)));
      const seen = await Promise.race([looking, over]);
      clearTimeout(timer);
      return seen;
    },
    async changes(from, to) {
      return (await compare([{ from, to }], { lines: false, renames: false }))[0]!;
    },
    compare,
    async leftOut(taken, paths) {
      if (paths.length === 0) return new Set();
      const trees = new Map<string, Tree>([[project, taken], ...(taken.also ?? []).map((one) => [one.folder, one] as const)]);
      const hidden = new Map(await Promise.all([...trees].map(async ([root, tree]) => [root, hides(await hiddenIn(tree))] as const)));
      const left = new Set<string>();
      for (const path of paths) {
        const root = holderOf(path, [...trees.keys()]);
        if (root === undefined || path === root || hidden.get(root)!(asInGit(relative(root, path)).split(sep).join('/'))) {
          left.add(path);
          continue;
        }
        // A folder that is a repository of its own is recorded as a link to it, not as its files.
        for (let folder = dirname(path); folder !== root && folder.length > root.length; folder = dirname(folder)) {
          if (!existsSync(join(folder, '.git'))) continue;
          left.add(path);
          break;
        }
      }
      return left;
    },
    async tooBig(from, to) {
      const each = [{ root: project, from: from as Tree, to: to as Tree }, ...(to.also ?? []).flatMap((after) => (from.also ?? []).flatMap((before) => (before.folder === after.folder ? [{ root: after.folder, from: before, to: after }] : [])))];
      const found = await Promise.all(
        each.map(async ({ root, from: before, to: after }) => {
          const out = [...leftIn(root)].filter((path) => existsSync(join(root, path)));
          // Not known what was hidden then: nothing can be said to have come since.
          if (out.length === 0 || before.hidden === undefined) return [];
          const [had, has] = await Promise.all([hiddenIn(before), hiddenIn(after)]);
          return out.filter((path) => !had.includes(path) && (after.hidden === undefined || has.includes(path))).map((path) => join(root, path.replace(/\/$/, '')));
        }),
      );
      return found.flat().sort();
    },
    async size(ref) {
      const ran = await git(['cat-file', '-s', blobIn(ref)]);
      if (ran.code !== 0) throw new Error(`the snapshot store has no ${ref}`);
      return Number(ran.out.toString('utf8'));
    },
    async content(ref) {
      const ran = await git(['cat-file', 'blob', blobIn(ref)]);
      if (ran.code !== 0) throw new Error(`the snapshot store has no ${ref}`);
      return ran.out;
    },
    async contents(refs) {
      const blobs = [...new Set(refs.map(blobIn))];
      const found = new Map<string, Buffer>();
      if (blobs.length === 0) return found;
      const ran = await git(['cat-file', '--batch'], `${blobs.join('\n')}\n`);
      if (ran.code !== 0) throw new Error(`the snapshot store cannot be read: ${ran.err.trim()}`);
      // Each: a line saying its name, kind and size, that many bytes, a line end; `<name> missing` for one it has not.
      const byBlob = new Map<string, Buffer>();
      for (let at = 0; at < ran.out.length; ) {
        const end = ran.out.indexOf(10, at);
        const [name, kind, size] = ran.out.toString('utf8', at, end).split(' ');
        at = end + 1;
        if (kind !== 'blob') continue;
        byBlob.set(name!, ran.out.subarray(at, at + Number(size)));
        at += Number(size) + 1;
      }
      for (const ref of refs) {
        const bytes = byBlob.get(blobIn(ref));
        if (bytes !== undefined) found.set(ref, bytes);
      }
      return found;
    },
    async lost(paths, since) {
      const roots = [project, ...folders()];
      const its = new Map<string | undefined, string[]>();
      for (const path of paths) {
        const root = holderOf(path, roots);
        its.set(root, [...(its.get(root) ?? []), path]);
      }
      const before = (root: string): Tree | undefined => (since === undefined ? undefined : root === project ? since : since.also?.find((one) => one.folder === root));
      return (await Promise.all([...its].map(async ([root, some]) => (root === undefined ? some.map((path): Lost => ({ path, why: 'not-kept' })) : cameSince(root, before(root), await lostAt(root, some)))))).flat();
    },
    refOf: async (path) => refOf(path),
    instructed: (folder = project) => instructed.get(folder),
    async told(ms) {
      if (closedTo() !== undefined) return;
      const known = async (root: string): Promise<void> => {
        const { index } = placeOf(root);
        // Kept before: the index names them, whatever has changed in the folder since.
        const had = instructed.has(root) || !existsSync(index) ? undefined : await git(STAGED, undefined, { root, index });
        if (had?.code === 0 && !instructed.has(root)) knows(root, instructedIn(had.out.toString('utf8')));
        while (!instructed.has(root)) await new Promise<void>((done) => hears.add(done));
      };
      let timer: ReturnType<typeof setTimeout> | undefined;
      const over = new Promise<void>((done) => (timer = setTimeout(done, ms)));
      await Promise.race([Promise.all([project, ...folders()].map(known)), over]);
      clearTimeout(timer);
    },
    why: (folder = project) => whys.get(project) ?? whys.get(folder),
  };
}
