/**
 * Touching the person's files so that what the lock judged is what gets touched.
 *
 * The lock judges a real path; between that and the touch, a running command could swap a link in. So:
 * - reading opens the judged path without following a last link, then asks the open file itself what it is: a
 * regular file (a pipe or a device would hang the program), and not one of the hidden files by identity (a hard
 * link to the keys has their identity), nor in a hidden folder;
 * - writing never writes into an existing file: a new one is written beside it and renamed into place, which replaces
 * whatever is at that name, a link included, rather than writing through it. Where the system shuts processes in,
 * the writing is done by a shut-in process, so the system checks the final path itself; elsewhere it is done here,
 * and the folder is checked again just before the rename.
 */

import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { closeSync, constants, existsSync, fchmodSync, fstatSync, fsyncSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeSync, type BigIntStats, type Stats } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { renameOverSoon } from '@sccode/home/store';
import { asCompared } from '@sccode/home/within';

import type { Confinement } from './lock/confine.ts';
import type { Places } from './lock/places.ts';

/**
 * The path as the disk has it. One kind of space looks like another and is typed for it (the Mac puts a narrow one
 * before AM and PM in a screenshot's name): where nothing has the name given, it is the one beside it, when there is
 * one, that differs from it in nothing else.
 */
export function asThere(path: string): string {
  const plain = (name: string): string => name.replace(/\p{Zs}/gu, ' ');
  const name = plain(basename(path));
  if (!name.includes(' ') || existsSync(path)) return path;
  try {
    const like = readdirSync(dirname(path)).filter((one) => plain(one) === name);
    return like.length === 1 ? join(dirname(path), like[0]!) : path;
  } catch {
    return path;
  }
}

/**
 * Which file it is, whatever it is called. Whole numbers of any size: on Windows a file's number is longer than what a
 * plain number holds exactly, and two files beside each other on the disk would be taken for one.
 */
export interface Identity {
  readonly dev: bigint;
  readonly ino: bigint;
}

/** The identities of those of `paths` that exist. */
export function identities(paths: readonly string[]): Identity[] {
  const found: Identity[] = [];
  for (const path of paths) {
    try {
      const { dev, ino } = statSync(path, { bigint: true });
      found.push({ dev, ino });
    } catch {
      // Not there: nothing to hide.
    }
  }
  return found;
}

export type Opened =
  | { readonly kind: 'file'; readonly bytes: Buffer; readonly mode: number; readonly changed: Date }
  | { readonly kind: 'missing' }
  | { readonly kind: 'refused'; readonly why: string };

/** The folders a path goes through, as they are now: one of them may be hidden, whatever it is called now. */
function foldersOf(path: string): Identity[] {
  const folders: string[] = [];
  for (let at = dirname(path); ; at = dirname(at)) {
    folders.push(at);
    if (dirname(at) === at) return identities(folders);
  }
}

/** Refuses a last link; 0 where the system has no such thing (Windows). */
const NO_FOLLOW = constants.O_NOFOLLOW ?? 0;
const NO_WAIT = constants.O_NONBLOCK ?? 0;
const BECAME_LINK = 'it turned into a link while it was being opened';

/** Why something that is not a regular file is not read, by what it is. */
const isNot = (what: Stats | BigIntStats): string => (what.isDirectory() ? 'it is a folder, not a file' : `it is not a regular file but ${what.isFIFO() ? 'a pipe' : what.isSocket() ? 'a socket' : 'a device'}`);

/** Reads the regular file at `path` (already real), unless it is one of `hidden` or larger than `limit` bytes. */
export function readRegular(path: string, hidden: readonly Identity[], limit: number, noFollow: number = NO_FOLLOW): Opened {
  let fd: number;
  try {
    fd = openSync(path, constants.O_RDONLY | noFollow | NO_WAIT);
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') return { kind: 'missing' };
    if (code === 'ELOOP') return { kind: 'refused', why: BECAME_LINK };
    // Windows opens no folder, and a socket is opened nowhere: what the system says of it does not say what it is.
    const there = lstatSync(path, { throwIfNoEntry: false });
    return { kind: 'refused', why: there === undefined || there.isFile() || there.isSymbolicLink() ? (error as Error).message : isNot(there) };
  }
  try {
    // Opened through a link, then: what stands at the path is looked at once it is open.
    if (noFollow === 0 && lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink() !== false) return { kind: 'refused', why: BECAME_LINK };
    const stat = fstatSync(fd, { bigint: true });
    if (!stat.isFile()) return { kind: 'refused', why: isNot(stat) };
    if ([stat, ...foldersOf(path)].some((one) => hidden.some((secret) => secret.dev === one.dev && secret.ino === one.ino))) return { kind: 'refused', why: 'sccode keeps its keys and what its browser holds out of reach' };
    if (stat.size > limit) return { kind: 'refused', why: `it is ${String(stat.size)} bytes, more than this hand reads (${String(limit)})` };
    return { kind: 'file', bytes: readFileSync(fd), mode: Number(stat.mode) & 0o7777, changed: new Date(Number(stat.mtimeMs)) };
  } finally {
    closeSync(fd);
  }
}

/** The last change begun of each file, until it is done. */
const changing = new Map<string, Promise<unknown>>();

/**
 * Does `work`, which reads the file at `path` (already real) again and replaces it, once every change of that file begun
 * before in this process is done: between a reading and its replacing, no other comes in. Names differing only in case
 * wait for each other where a disk usually takes them for one.
 */
export function oneAtATime<T>(path: string, work: () => Promise<T>): Promise<T> {
  const key = asCompared(path);
  const before = changing.get(key);
  const mine = (async () => {
    await before?.catch(() => {});
    return work();
  })();
  changing.set(key, mine);
  const done = (): void => {
    if (changing.get(key) === mine) changing.delete(key);
  };
  mine.then(done, done);
  return mine;
}

export interface Writing {
  readonly confinement: Confinement;
  /** The table the lock gave this write. */
  readonly within: Places;
  /** Permission bits to keep (the file being replaced had them). */
  readonly mode?: number;
}

/** Writes all of it, in as many pieces as it takes: a disk with a little room left takes a part, and says that it is full at the next. */
export function writeWhole(fd: number, bytes: Uint8Array): void {
  for (let at = 0; at < bytes.length; ) at += writeSync(fd, bytes, at, bytes.length - at);
}

/** The new file's name until it is renamed: not made from the target's, which may be as long as a name can be. */
const temporaryName = (): string => `.sccode-${randomBytes(6).toString('hex')}`;

/** What the shut-in writer runs: a new file beside the target, its permissions, a rename. */
const WRITER = [
  'set -e',
  'dest=$1; mode=$2; own=$3',
  'dir=$(dirname -- "$dest")',
  'mkdir -p -- "$dir"',
  'tmp="$dir/$own"',
  'trap \'rm -f -- "$tmp"\' EXIT',
  'cat > "$tmp"',
  'if [ -n "$mode" ]; then chmod "$mode" "$tmp"; fi',
  'mv -f -- "$tmp" "$dest"',
  'trap - EXIT',
].join('\n');

/** Replaces the file at `path` (already real) with `contents`. Undefined when done; otherwise why not. */
export async function writeReplacing(path: string, contents: Buffer, how: Writing): Promise<string | undefined> {
  return how.confinement.working ? writeShutIn(path, contents, how) : writeHere(path, contents, how.mode);
}

function writeShutIn(path: string, contents: Buffer, how: Writing): Promise<string | undefined> {
  const argv = how.confinement.wrap(['/bin/sh', '-c', WRITER, 'sccode-write', path, how.mode === undefined ? '' : how.mode.toString(8), temporaryName()], how.within);
  return new Promise((done) => {
    const child = spawn(argv[0]!, argv.slice(1), { stdio: ['pipe', 'ignore', 'pipe'], env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } });
    // Bytes until the end, decoded once: a message split between chunks stays whole.
    const err: Buffer[] = [];
    child.stderr.on('data', (chunk: Buffer) => err.push(chunk));
    child.stdin.on('error', () => {});
    child.on('error', (error) => done(`the writer could not start: ${error.message}`));
    child.on('close', (code) => {
      const said = Buffer.concat(err).toString('utf8').trim();
      done(code === 0 ? undefined : `the system refused it${said === '' ? '' : `: ${said.split('\n')[0]!}`}`);
    });
    child.stdin.end(contents);
  });
}

async function writeHere(path: string, contents: Buffer, mode: number | undefined): Promise<string | undefined> {
  const folder = dirname(path);
  try {
    mkdirSync(folder, { recursive: true });
  } catch (error) {
    return (error as Error).message;
  }
  // The folder was a real path when the lock judged it; if a link was swapped in on the way since, this differs.
  const unchanged = (): boolean => {
    try {
      return realpathSync.native(folder) === folder;
    } catch {
      return false;
    }
  };
  if (!unchanged()) return 'its folder changed into a link while it was being written';
  const temporary = join(folder, temporaryName());
  try {
    const fd = openSync(temporary, 'wx', 0o666);
    try {
      writeWhole(fd, contents);
      if (mode !== undefined) fchmodSync(fd, mode);
      fsyncSync(fd);
    } finally {
      closeSync(fd);
    }
    await renameOverSoon(temporary, path, {
      rename: (from, to) => {
        if (!unchanged()) throw new Error('its folder changed into a link while it was being written');
        renameSync(from, to);
      },
    });
    return undefined;
  } catch (error) {
    rmSync(temporary, { force: true });
    return (error as Error).message;
  }
}
