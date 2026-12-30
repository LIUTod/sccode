/**
 * What the person's acts on a repository (`repository.ts`) and the look at what these would run (`programs.ts`) need of
 * the computer it lies on: this one, or a server a project is on (`farrepository.ts`). Its files are looked at there, and
 * its programs run there.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { copyFileSync, existsSync, lstatSync, readlinkSync, rmSync, statSync, utimesSync, type Stats } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import path, { dirname, isAbsolute, join, resolve, type PlatformPath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

import { inside, killGroup, personsEnvironment, printedText, real, type Environment } from '@sccode/hands';

import { foundAt, stampOf } from './fileside.ts';
import { gitProgram, LOOK, LOOK_ENV, NOT_FROM_HERE, oneThread, programAt } from './gitlook.ts';

export interface Ran {
  readonly code: number | null;
  readonly out: Buffer;
  /** Everything it wrote, in order, without colours. */
  readonly said: string;
}
/** Stands in for a program of the person's: gives what it would write, and runs nothing. */
export type StandInFor = (args: readonly string[], input: string) => Promise<{ readonly code: number; readonly out?: string; readonly said?: string }>;
export type Run = (cwd: string, program: string, args: readonly string[], more?: Running) => Promise<Ran>;
export interface Running {
  readonly input?: string | Buffer;
  readonly env?: Readonly<Record<string, string>>;
  /** The act it is part of, so the person can stop it. */
  readonly act?: Act;
  readonly timeout?: number;
  /** Goes before git's command: settings for this run. */
  readonly settings?: readonly string[];
}
export interface Act {
  /** The project it is done in. */
  readonly root: string;
  child?: ChildProcess;
  stopped?: true;
}

/** What is at a path. */
export interface At {
  readonly kind: 'file' | 'folder' | 'link' | 'other';
  readonly size: number;
  /** In milliseconds. */
  readonly changed: number;
  readonly mode: number;
}

export interface RepositoryGround {
  /** Tells what is asked here from the same asked elsewhere. */
  readonly name: string;
  readonly path: Pick<PlatformPath, 'basename' | 'dirname' | 'isAbsolute' | 'join' | 'relative' | 'resolve' | 'sep'>;
  /** Whether a path is a folder or in it, as the disks there tell names apart. */
  inside(path: string, folder: string): boolean;
  readonly run: Run;
  /** Git asked, not told: nothing changes, and not for longer than one waits for an answer. */
  ask(cwd: string, args: readonly string[], env?: Readonly<Record<string, string>>): Promise<Ran>;
  /** A project's folder by its real name, as an act is known by it, before anything is looked at. */
  named(project: string): string;
  /** A path with every link in it followed, also where nothing is yet. */
  real(path: string): Promise<string>;
  /** Undefined: nothing is there. `itself`: a link as a link. */
  at(path: string, itself?: boolean): Promise<At | undefined>;
  /** Whether the file is as it was when its state was listed (`stampOf`). */
  same(path: string, stamp: string): Promise<boolean>;
  /** Whether a file can be run as a program, where the system has that in its permissions. */
  runs(its: At): boolean;
  read(path: string): Promise<Buffer>;
  /** The names in a folder with what each is, itself; none where it cannot be read. */
  entries(path: string): Promise<readonly { readonly name: string; readonly kind: At['kind'] }[]>;
  /** Every link in a folder and those under it, with where it leads; not in these of its own folders. */
  links(folder: string, apart: ReadonlySet<string>): Promise<readonly { readonly path: string; readonly to: string }[]>;
  /** A copy of a file, as old as what it is of. */
  copy(from: string, to: string): Promise<void>;
  remove(paths: readonly string[]): Promise<void>;
  /** A folder of this computer's that an address leads to; undefined: it is somewhere else, or nothing is there. */
  local(address: string, from: string): Promise<string | undefined>;
}

/** How long what git printed last may take to arrive once it was ended. */
const LINGER_MS = 300;
/** What git wrote is shown, not searched: its end is what says why. */
const SAID = 20_000;
const LOOK_MS = 20_000;

/** What a program wrote for a terminal, as it would stand there: a line written over counts as it was left. */
export const plain = (written: string): string => {
  const text = stripVTControlCharacters(written)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\r+$/, '').split('\r').at(-1)!.trimEnd())
    .join('\n')
    .trim();
  return text.length <= SAID ? text : `…${text.slice(-SAID)}`;
};

/** What a program prints until it ends, or is ended: by the person (`act`), or for want of time. */
export function ranOf(child: ChildProcess, { act, timeout }: Pick<Running, 'act' | 'timeout'>): Promise<Ran> {
  return new Promise((done) => {
    if (act !== undefined) act.child = child;
    const out: Buffer[] = [];
    const all: Buffer[] = [];
    let late = false;
    const timer = timeout === undefined ? undefined : setTimeout(() => ((late = true), killGroup(child, 'SIGKILL')), timeout);
    child.stdout!.on('data', (chunk: Buffer) => (out.push(chunk), all.push(chunk)));
    child.stderr!.on('data', (chunk: Buffer) => all.push(chunk));
    let over = false;
    const end = (code: number | null, said?: string): void => {
      if (over) return;
      over = true;
      clearTimeout(timer);
      if (act?.child === child) delete act.child;
      done({ code, out: Buffer.concat(out), said: said ?? plain(printedText(Buffer.concat(all))) });
    };
    child.on('error', (error) => end(null, error.message));
    child.on('close', (code) => end(late ? null : code));
    // Ended from here, it is over when it is gone: what a hook of it had started may live on, away from it, and hold
    // the output open (on Windows, any program a hook's shell runs).
    child.on('exit', (code) => {
      if (!late && act?.stopped !== true) return;
      setTimeout(() => {
        for (const stream of [child.stdout!, child.stderr!]) stream.destroy();
        end(late ? null : code);
      }, LINGER_MS).unref();
    });
  });
}

export interface GroundSetup {
  /** The person's environment, as their terminal has it. */
  readonly env?: () => Promise<Environment>;
  /** For trying the app: these answer in the place of the programs of their names. */
  readonly tools?: Readonly<Record<string, StandInFor>>;
}

const KIND = (its: Stats): At['kind'] => (its.isFile() ? 'file' : its.isDirectory() ? 'folder' : its.isSymbolicLink() ? 'link' : 'other');
const atOf = (its: Stats | undefined): At | undefined => (its === undefined ? undefined : { kind: KIND(its), size: its.size, changed: its.mtimeMs, mode: its.mode });

/** This computer. */
export function groundHere(setup: GroundSetup = {}): RepositoryGround {
  const environment = setup.env ?? (() => personsEnvironment());
  const run: Run = async (cwd, program, args, more = {}) => {
    const standIn = setup.tools?.[program];
    if (standIn !== undefined) {
      const { code, out = '', said = '' } = await standIn(args, String(more.input ?? ''));
      return { code, out: Buffer.from(out), said: plain(`${out}\n${said}`) };
    }
    // Where git is called from (a hook, another git) is not where these begin.
    const { GIT_DIR: _dir, GIT_WORK_TREE: _tree, GIT_INDEX_FILE: _index, GIT_PREFIX: _prefix, ...env } = await environment();
    // Stopped before it began.
    if (more.act?.stopped === true) return { code: null, out: Buffer.alloc(0), said: '' };
    // No terminal to ask on: what would ask for a password says it cannot instead of waiting for ever.
    const child = spawn(program === 'git' ? gitProgram(env) : programAt(program, env), args, { cwd, env: { ...env, ...NOT_FROM_HERE, GIT_TERMINAL_PROMPT: '0', ...more.env }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32' });
    child.stdin.on('error', () => {});
    const ran = ranOf(child, more);
    child.stdin.end(more.input);
    return ran;
  };
  return {
    name: '',
    path,
    inside,
    run,
    ask: (cwd, args, env) => run(cwd, 'git', [...LOOK, ...oneThread(cwd), ...args], { env: { ...LOOK_ENV, ...env }, timeout: LOOK_MS }),
    named: real,
    real: async (path) => real(path),
    at: async (path, itself = false) => atOf(itself ? foundAt(path) : statSync(path, { throwIfNoEntry: false })),
    same: async (path, stamp) => stampOf(path) === stamp,
    runs: ({ mode }) => process.platform !== 'win32' && (mode & 0o111) !== 0,
    read: (path) => readFile(path),
    entries: async (path) =>
      (await readdir(path, { withFileTypes: true }).catch(() => [])).map((one) => ({ name: one.name, kind: one.isFile() ? 'file' : one.isDirectory() ? 'folder' : one.isSymbolicLink() ? 'link' : 'other' })),
    async links(folder, apart) {
      const found: { readonly path: string; readonly to: string }[] = [];
      const walk = async (at: string, first: boolean): Promise<void> => {
        for (const entry of await readdir(at, { withFileTypes: true }).catch(() => [])) {
          const path = join(at, entry.name);
          if (entry.isSymbolicLink()) found.push({ path, to: leadsTo(path) });
          else if (entry.isDirectory() && !(first && apart.has(entry.name))) await walk(path, false);
        }
      };
      await walk(folder, true);
      return found;
    },
    async copy(from, to) {
      copyFileSync(from, to);
      const { atime, mtime } = statSync(from);
      utimesSync(to, atime, mtime);
    },
    remove: async (paths) => paths.forEach((path) => rmSync(path, { force: true })),
    async local(address, from) {
      let path: string;
      try {
        // `host:path` is another computer, unless a folder comes before the colon; on Windows `C:\…` is not.
        if (/^file:\/\//i.test(address)) path = fileURLToPath(address);
        else if (isAbsolute(address) || !/^[^/\\]*:/.test(address)) path = resolve(from, address);
        else return undefined;
        return existsSync(path) && statSync(path).isDirectory() ? real(path) : undefined;
      } catch {
        return undefined;
      }
    },
  };
}

/** Where a link leads, also to where nothing is yet: git would make the file there. */
function leadsTo(link: string): string {
  let at = link;
  for (let links = 0; links < 40 && lstatSync(at, { throwIfNoEntry: false })?.isSymbolicLink() === true; links += 1) at = resolve(real(dirname(at)), readlinkSync(at));
  return real(at);
}
