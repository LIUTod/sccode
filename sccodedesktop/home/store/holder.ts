/**
 * Who holds a lock in the home: a process on this computer,
 * known by its number and when it started, so that a number another program was given later is not taken for it. The
 * home is this computer's; the computer's name is written only to be read.
 *
 * When a process started is asked of the system (`ps`), once for this process and only for another's lock that looks
 * held: never while idle. The same source on both sides, so a sleep or a clock change does not set them apart.
 * Windows has no such program: there a process is known by a pipe of its own, with a name no other has, that the system
 * takes away as the process ends. What cannot be told counts as alive.
 */

import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync } from 'node:fs';
import { createServer } from 'node:net';
import { hostname } from 'node:os';

/** A lock's holder as written in the lock. Older locks have only `pid` (and `host`). */
export interface Holder {
  readonly pid: number;
  /** When the process started, ISO. */
  readonly started?: string;
  readonly token?: string;
  readonly host?: string;
  /** Windows: the pipe that is there as long as the process is (`nameThisProcess`). */
  readonly pipe?: string;
}

/** How far apart two readings of one process's start may be (the system's is to the second). */
const SAME_START_MS = 10_000;

/**
 * What `ps -o lstart= -p <pid>` prints (`Mon Dec 22 10:00:00 2026`, in the C locale and in UTC: the computer's own zone
 * may have changed since this process began, and it would read another's start hours off); throws when it fails.
 */
const ps = (pid: number): string =>
  execFileSync('ps', ['-o', 'lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] });

/** When a process on this computer started (ms since the epoch); undefined when it cannot be told or nothing has the number. */
export function startedAt(pid: number, platform: NodeJS.Platform = process.platform, run: (pid: number) => string = ps): number | undefined {
  if (platform === 'win32' || !Number.isInteger(pid) || pid <= 0) return undefined;
  try {
    const at = Date.parse(`${run(pid).trim()} UTC`);
    return Number.isFinite(at) ? at : undefined;
  } catch {
    // No such process (ps exits non-zero), or no ps.
    return undefined;
  }
}

const PIPES = '\\\\.\\pipe\\';
let pipe: string | undefined;
/** Holds a pipe open, answering no one, without keeping the process for it. */
const listen = (path: string): Promise<void> =>
  new Promise((done, failed) => {
    const server = createServer((caller) => caller.destroy());
    server.once('error', failed);
    server.listen(path, () => {
      server.off('error', failed);
      server.on('error', () => undefined);
      done();
    });
    server.unref();
  });

/** On Windows, opens the pipe this process is known by: before its first lock is written. Without it, its locks are as before. */
export async function nameThisProcess(platform: NodeJS.Platform = process.platform, open: (path: string) => Promise<void> = listen): Promise<void> {
  if (platform !== 'win32' || pipe !== undefined) return;
  const name = `sccode-alive-${randomBytes(16).toString('hex')}`;
  try {
    await open(`${PIPES}${name}`);
    pipe = name;
  } catch {
    // Not allowed here: known by its number only.
  }
}

/** The pipes there are now; undefined when they cannot be told: a list that is empty, or without this process's own, is no list. */
export function pipesOf(list: () => readonly string[] = () => readdirSync(PIPES), own: string | undefined = pipe): ReadonlySet<string> | undefined {
  try {
    const names = new Set(list());
    return names.size === 0 || (own !== undefined && !names.has(own)) ? undefined : names;
  } catch {
    return undefined;
  }
}

let mine: number | undefined | null = null;

/** This process as a lock's holder, with a token of its own. */
export function thisProcess(token: string = randomBytes(8).toString('hex')): Holder & { readonly token: string } {
  if (mine === null) mine = startedAt(process.pid);
  return { pid: process.pid, ...(mine === undefined ? {} : { started: new Date(mine).toISOString() }), token, host: hostname(), ...(pipe === undefined ? {} : { pipe }) };
}

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
};

/**
 * The holder's process is gone: its number is free, or the process that has it now started at another time, or its pipe is not there. Anything
 * unsure counts as alive (better to wait than to take a lock from a live writer); a lock that names no process is gone.
 */
export function holderGone(
  holder: { readonly pid?: unknown; readonly started?: unknown; readonly pipe?: unknown },
  started: (pid: number) => number | undefined = startedAt,
  pipes: () => ReadonlySet<string> | undefined = pipesOf,
): boolean {
  if (typeof holder.pid !== 'number' || !Number.isInteger(holder.pid) || holder.pid <= 0) return true;
  if (!alive(holder.pid)) return true;
  if (typeof holder.pipe === 'string') return pipes()?.has(holder.pipe) === false;
  if (typeof holder.started !== 'string') return false;
  const written = Date.parse(holder.started);
  if (!Number.isFinite(written)) return false;
  const now = started(holder.pid);
  return now !== undefined && Math.abs(now - written) > SAME_START_MS;
}
