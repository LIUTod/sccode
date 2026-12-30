/**
 * The ground of a session whose project lies on a server (`home/store/far.ts`). Where another session looks at this
 * computer's disk, this one asks the server: what the model is told of the project as it begins, what an undo would not
 * bring back, a file as it is now. The session, its record and the keys of its models stay on this computer, and
 * nothing is put on the server for it.
 *
 * What is told of the project is read once before the first question and again beside each turn. A server that does not
 * answer keeps no turn from beginning: the model is told that it was not reached, and why.
 */

import { randomBytes } from 'node:crypto';
import { posix } from 'node:path';

import { FarError, farDisk, farLookup, farWhy, hashOf, quoted, type Disk, type FarMachine, type FarStat, type Lost, type OnServer, type Sftp } from '@sccode/hands';
import { textIn } from '@sccode/hands/encoding';
import { thereIn, type Line } from '@sccode/home/format';
import type { FarPlace } from '@sccode/home/store';

import { LOOK, LOOK_ENV } from './gitlook.ts';
import { INSTRUCTION_NAMES, instructedIn } from './instructed.ts';
import { holds, isLookedIn, type Elsewhere, type Entry } from './prompt.ts';
import type { Run } from './repository.ts';
import { notCommitted } from './standby.ts';

/** What is told of the project, as it was read last. */
export interface FarSeen extends Elsewhere {
  /** What is in it, in one line; and the files of instructions in folders below it. */
  readonly inProject?: string;
  readonly instructed?: readonly string[];
  readonly shell?: string;
  readonly user?: string;
  /** Nothing of it could be read, and why. */
  readonly away?: string;
}

/** A file there as it is now: all of it; or why it cannot be read; undefined: there is none. */
export type FarFound = { readonly bytes: Buffer; readonly mark: '' } | { readonly why: string } | undefined;
/** The files of the project one by one, by the paths that stand for them. Unlike the hands', these are the person's own acts. */
export interface FarFiles {
  at(path: string): Promise<FarFound>;
  /** Puts it there, the permissions of the one there kept; why not, when it could not be. */
  put(path: string, bytes: Buffer): Promise<string | undefined>;
  remove(path: string): Promise<string | undefined>;
  /** What git says there in the project, asked and never told; undefined when it does not. */
  git(args: readonly string[]): Promise<Buffer | undefined>;
}

export interface FarGround {
  readonly place: FarPlace;
  /** The project's folder there: the place's, or one in it (a member's). */
  readonly folder: string;
  readonly machine: FarMachine;
  /** For the lock. */
  readonly on: OnServer;
  readonly files: FarFiles;
  disk(own: Disk, isHere: (path: string) => boolean): Disk;
  readonly seen: FarSeen;
  /** Reads it anew, and goes on when the signal ends the wait. Waited for only while nothing of it is known: at first longer than later. */
  look(signal?: AbortSignal): Promise<void>;
  /** The program's own words, with the paths there in place of those that stand for them. */
  said(text: string): string;
}

/** Of a file the program reads to put it back or to show it, at most. */
const LARGEST = 256 * 1024 * 1024;
/** Of a file of instructions; and folders in the project that are looked into, at most. */
const [INSTRUCTIONS, LOOKED_IN] = [1024 * 1024, 60];
const GIT_MS = 5_000;
/** A turn waits so long at most for what is in the project: signing in there and a look around; and one after it, when that gave nothing. */
const [FIRST_LOOK_MS, LATER_LOOK_MS] = [20_000, 5_000];

const NOT_A_FILE = (kind: FarStat['kind']): string => `it is not a regular file but a ${kind}`;

/** `git` with these arguments, as a line for the shell there. */
export const gitLine = (args: readonly string[]): string => ['git', ...args].map(quoted).join(' ');

export function farGround(setup: { readonly place: FarPlace; readonly folder: string; readonly machine: FarMachine; readonly lines: () => readonly Line[] }): FarGround {
  const { place, folder, machine } = setup;
  const there = (path: string): string => thereIn(path) ?? path;
  let seen: FarSeen = { folder, git: null, instructions: [] };
  let home: string | undefined;

  const files: FarFiles = {
    async at(path) {
      try {
        return await machine.files(async (sftp): Promise<FarFound> => {
          const read = await sftp.read(there(path), LARGEST);
          if ('bytes' in read) return { bytes: read.bytes, mark: '' };
          if ('tooBig' in read) return { why: `it is ${String(read.tooBig)} bytes` };
          return read.not === 'folder' ? undefined : { why: NOT_A_FILE(read.not) };
        }, true);
      } catch (error) {
        return error instanceof FarError && error.why === 'missing' ? undefined : { why: farWhy(error) };
      }
    },
    async put(path, bytes) {
      try {
        await machine.files((sftp) => sftp.replace(there(path), bytes, `.sccode-${randomBytes(6).toString('hex')}`));
        return undefined;
      } catch (error) {
        return farWhy(error);
      }
    },
    async remove(path) {
      try {
        await machine.files((sftp) => sftp.remove(there(path)));
        return undefined;
      } catch (error) {
        return error instanceof FarError && error.why === 'missing' ? undefined : farWhy(error);
      }
    },
    git: (args) => run(folder, 'git', ['--literal-pathspecs', ...LOOK, ...args], { timeout: 15_000 }).then(({ code, out }) => (code === 0 ? out : undefined), () => undefined),
  };

  const run: Run = async (cwd, _program, args, more = {}) => {
    const { code, out, err } = await machine.ask(gitLine(args), cwd, { env: { ...LOOK_ENV, ...more.env }, ms: more.timeout ?? GIT_MS });
    return { code: code ?? null, out, said: err };
  };

  /** What was written there by this session's own file tools alone, and is as they left it. */
  const itsOwn = async (paths: readonly string[]): Promise<ReadonlySet<string>> => {
    const made = new Map<string, string>();
    for (const line of setup.lines()) {
      if (line.kind === 'edit') for (const { path } of line.changed) made.delete(there(path));
      if (line.kind !== 'result') continue;
      for (const { path, before, after } of line.changed ?? []) {
        const its = there(path);
        if (after !== undefined && (before === undefined || made.get(its) === before)) made.set(its, after);
        else made.delete(its);
      }
    }
    const same = await Promise.all(
      paths.map(async (path) => {
        const after = made.get(path);
        const now = after === undefined ? undefined : await files.at(path);
        return now !== undefined && 'bytes' in now && after === `files/${hashOf(now.bytes)}`;
      }),
    );
    return new Set(paths.filter((_, at) => same[at]));
  };
  const lookup = farLookup(machine, place);
  const lost = async (paths: readonly string[]): Promise<readonly Lost[]> => {
    const mine = await itsOwn(paths);
    const left = paths.filter((path) => !mine.has(path));
    if (left.length === 0) return [];
    return (await notCommitted(run, folder, left, lookup)) ?? left.map((path): Lost => ({ path, why: 'not-kept' }));
  };

  /** The branch, read from `.git` there; `at`: the folder it is in. */
  const branchIn = async (sftp: Sftp, at: string, kind: FarStat['kind']): Promise<{ readonly branch?: string }> => {
    const text = async (path: string): Promise<string | undefined> => {
      const read = await sftp.read(path, INSTRUCTIONS).catch(() => undefined);
      return read !== undefined && 'bytes' in read ? read.bytes.toString('utf8') : undefined;
    };
    const dotGit = posix.join(at, '.git');
    // A worktree or submodule has a file pointing at its git folder.
    const gitDir = kind === 'folder' ? dotGit : /^gitdir:\s*(.+)$/m.exec((await text(dotGit)) ?? '')?.[1]?.trim();
    const branch = gitDir === undefined ? undefined : /^ref: refs\/heads\/(.+)$/m.exec((await text(posix.join(posix.resolve(at, gitDir), 'HEAD'))) ?? '')?.[1]?.trim();
    return branch === undefined ? {} : { branch };
  };
  const readAll = async (): Promise<FarSeen> => {
    const account = await machine.account();
    home = account.home;
    const its = await machine.files(async (sftp): Promise<Pick<FarSeen, 'git' | 'instructions' | 'inProject'>> => {
      const chain: string[] = [];
      for (let at = folder; ; at = posix.dirname(at)) {
        chain.push(at);
        if (posix.dirname(at) === at) break;
      }
      const gits = await Promise.all(chain.map((at) => sftp.look(posix.join(at, '.git')).catch(() => undefined)));
      const top = gits.findIndex((found) => found !== undefined);
      const from = top === -1 ? [folder] : chain.slice(0, top + 1).reverse();
      const instructed = from.map(async (at) => {
        for (const name of INSTRUCTION_NAMES) {
          const path = posix.join(at, name);
          const read = await sftp.read(path, INSTRUCTIONS).catch(() => undefined);
          const text = read !== undefined && 'bytes' in read ? (textIn(read.bytes)?.text ?? read.bytes.toString('utf8')).trim() : '';
          if (read !== undefined && 'bytes' in read) return text === '' ? [] : [{ path, text }];
        }
        return [];
      });
      const entries = async (at: string): Promise<readonly Entry[] | undefined> => (await sftp.entries(at).catch(() => undefined))?.map(({ name, stat }) => ({ name, dir: stat.kind === 'folder' }));
      const all = await entries(folder);
      if (all === undefined) throw new FarError('missing', `there is no folder ${folder} there, or it cannot be read`);
      const within = new Map(await Promise.all(all.filter(isLookedIn).slice(0, LOOKED_IN).map(async ({ name }) => [name, await entries(posix.join(folder, name))] as const)));
      const inProject = holds(all, (name) => within.get(name));
      return { git: top === -1 ? null : await branchIn(sftp, chain[top]!, gits[top]!.kind), instructions: (await Promise.all(instructed)).flat(), ...(inProject === undefined ? {} : { inProject }) };
    }, true);
    const listed = its.git === null ? undefined : await run(folder, 'git', [...LOOK, 'ls-files', '-s', '-z', '--', ...INSTRUCTION_NAMES.map((name) => `:(glob)**/${name}`)]).catch(() => undefined);
    const instructed = listed?.code === 0 ? instructedIn(listed.out.toString('utf8')) : [];
    return { folder, ...its, ...(instructed.length === 0 ? {} : { instructed }), shell: account.shell, user: account.home };
  };
  let reading: Promise<void> | undefined;
  let known = false;
  const look = (): Promise<void> =>
    (reading ??= readAll()
      .then(
        (its) => {
          seen = its;
          known = true;
        },
        // One that was read before stands as it was: that it is away now, whatever is done there says.
        (error: unknown) => void (known || (seen = { folder, git: null, instructions: [], away: farWhy(error) })),
      )
      .finally(() => {
        reading = undefined;
      }));

  return {
    place,
    folder,
    machine,
    on: { name: place.server, place: { root: place.root, folder }, user: () => home, there: lookup, lost },
    files,
    disk: (own, isHere) => farDisk(machine, place, own, isHere, folder),
    get seen() {
      return seen;
    },
    async look(signal) {
      const its = look();
      if (known) return;
      const late = AbortSignal.any([AbortSignal.timeout(seen.away === undefined ? FIRST_LOOK_MS : LATER_LOOK_MS), ...(signal === undefined ? [] : [signal])]);
      await Promise.race([its, new Promise<void>((done) => (late.aborted ? done() : late.addEventListener('abort', () => done(), { once: true })))]);
      if (!known && seen.away === undefined) seen = { folder, git: null, instructions: [], away: 'it has not answered yet' };
    },
    said: (text) => text.replaceAll(new RegExp(`${place.root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:[\\\\/][^\\s,;:'"\`)\\]]*)?`, 'g'), (path) => thereIn(path) ?? path),
  };
}
