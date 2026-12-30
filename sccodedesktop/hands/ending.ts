/**
 * Ending a command, and everything it started.
 *
 * On macOS and Linux a command is started as the leader of a process group, and a signal to the group reaches all of it.
 *
 * Windows has no such groups. It keeps which process started which, and `taskkill /T` ends a process with those it
 * started. That is not enough for Git's bash: a program it runs is started a second time by a process that then ends, so
 * for Windows it belongs to no one. What that bash runs does have groups of its own, which its `ps` lists beside the
 * numbers Windows knows: what is left of the groups `taskkill` found a part of is ended after it.
 *
 * Once the shell has ended there is no process left to begin from. So a bash started here writes its group down before
 * its command (`noteGroup`), and what it leaves running can still be found.
 */

import { execFile, spawnSync, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, win32 } from 'node:path';

import { bashOnWindows } from './gitbash.ts';

type Env = Readonly<Record<string, string | undefined>>;

// ---------- which processes

/** A process as the `ps` of Git's bash lists it: its number there, who started it, its group, and its number in Windows. */
export interface Listed {
  readonly pid: number;
  readonly parent: number;
  readonly group: number;
  readonly windows: number;
}

export const listedIn = (printed: string): Listed[] =>
  [...printed.matchAll(/^\s*(?:[A-Z]\s+)?(\d+)\s+(\d+)\s+(\d+)\s+(\d+)\s/gm)].map(([, pid, parent, group, windows]) => ({ pid: Number(pid), parent: Number(parent), group: Number(group), windows: Number(windows) }));

/** Of `all`, those that belong with a process in `ended` or are in one of `groups`: of one group with it, or started by it. Never `own`, sccode itself. */
export function belonging(all: readonly Listed[], ended: ReadonlySet<number>, groups: readonly number[], own: number): Listed[] {
  const found = new Set<Listed>();
  for (let before = -1; before < found.size; ) {
    before = found.size;
    for (const one of all) {
      if (one.windows === own || found.has(one)) continue;
      if (ended.has(one.windows) || groups.includes(one.group) || [...found].some((other) => other.group === one.group || other.pid === one.parent)) found.add(one);
    }
  }
  return [...found];
}

const psOf = (bash: string): string => win32.join(bash, '..', ...(/\\usr\\bin\\[^\\]*$/i.test(bash) ? [] : ['..', 'usr', 'bin']), 'ps.exe');

/** What is run to end `trees` (numbers of Windows) and what is left of `groups` (numbers of Git's bash); each step is given what the one before it printed. */
export function* steps(trees: readonly number[], groups: readonly number[], bash: string | undefined, own: number): Generator<readonly [string, readonly string[]], void, string> {
  const taskkill = win32.join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'taskkill.exe');
  const end = (numbers: readonly number[]): readonly [string, readonly string[]] => [taskkill, ['/T', '/F', ...numbers.flatMap((number) => ['/PID', String(number)])]];
  // Listed before anything is ended: afterwards those that have ended are not there to begin from.
  const all = bash === undefined ? [] : listedIn(yield [psOf(bash), []]);
  // Each line names a process that was ended and the one that started it, in the words of the system's language.
  const ended = new Set(trees.length === 0 ? [] : [...(yield end(trees)).matchAll(/\d+/g)].map(([number]) => Number(number)));
  ended.delete(own);
  const left = belonging(all, ended, groups, own).map((one) => one.windows).filter((number) => !ended.has(number));
  if (left.length > 0) yield end(left);
}

const RUN_MS = 5000;
/** What a program prints. Some it is to end may have ended by themselves meanwhile, which it says as a failure: what it printed is what counts. */
const printed = (program: string, args: readonly string[]): Promise<string> => new Promise((done) => execFile(program, args, { encoding: 'latin1', timeout: RUN_MS, windowsHide: true }, (_error, out) => done(out)));
/** Each step in turn, while this program goes on. */
async function inTurn(work: ReturnType<typeof steps>): Promise<void> {
  for (let step = work.next(''); step.done !== true; ) step = work.next(await printed(...step.value));
}
/** Each step in turn, over when this returns. */
function atOnce(work: ReturnType<typeof steps>): void {
  for (let step = work.next(''); step.done !== true; ) {
    const [program, args] = step.value;
    step = work.next(spawnSync(program, args, { encoding: 'latin1', timeout: RUN_MS, windowsHide: true }).stdout ?? '');
  }
}

// ---------- the group of a bash started here

const known = new WeakMap<ChildProcess, () => number | undefined>();
let folder: string | undefined;
let count = 0;

/** Read by a bash before its command (`BASH_ENV`): it writes its group down, and leaves the command an environment without a trace of it, with the person's own such file read. */
const NOTE = `printf %s "$$" > "$SCCODE_GROUP"
unset SCCODE_GROUP BASH_ENV
if [ -n "\${SCCODE_BASH_ENV+set}" ]; then
  export BASH_ENV="$SCCODE_BASH_ENV"
  unset SCCODE_BASH_ENV
  if [ -r "$BASH_ENV" ]; then . "$BASH_ENV"; fi
fi
:
`;

/** A path where bash would replace what is in it: slashes one way, and nothing taken for a variable. */
const plain = (path: string): string => path.replaceAll('\\', '/').replace(/[$`"]/g, '\\$&');

/** The environment for a bash about to be started on Windows, and, once it is, how its group is known. Nothing changes for another shell or system. */
export function noteGroup(shell: string, env: Env, platform: NodeJS.Platform = process.platform): { readonly env: Env; of(child: ChildProcess): void } {
  if (platform !== 'win32' || !/(?:^|[\\/])bash(?:\.exe)?$/i.test(shell)) return { env, of: () => undefined };
  try {
    if (folder === undefined || !existsSync(join(folder, 'note'))) {
      const made = mkdtempSync(join(tmpdir(), 'sccode-groups-'));
      writeFileSync(join(made, 'note'), NOTE);
      process.once('exit', () => rmSync(made, { recursive: true, force: true }));
      folder = made;
    }
  } catch {
    // No room to write it in: what it leaves running is then not found, and all else is as it was.
    return { env, of: () => undefined };
  }
  count += 1;
  const file = join(folder, String(count));
  const theirs = env['BASH_ENV'];
  return {
    env: { ...env, SCCODE_GROUP: file.replaceAll('\\', '/'), BASH_ENV: plain(join(folder, 'note')), ...(theirs === undefined || theirs === '' ? {} : { SCCODE_BASH_ENV: theirs }) },
    of(child) {
      let group: number | undefined;
      const read = (): number | undefined => {
        if (group !== undefined) return group;
        try {
          const written = Number(readFileSync(file, 'utf8'));
          if (written > 1) group = written;
        } catch {
          // It ended before it wrote it.
        }
        return group;
      };
      known.set(child, read);
      child.once('exit', () => {
        read();
        rmSync(file, { force: true });
      });
    },
  };
}

/** The group of a bash started here, by its own number; undefined when it is not known. */
export const groupOf = (child: ChildProcess): number | undefined => known.get(child)?.();

// ---------- a command on another machine

/** What this computer's system says of one is only of the ssh it is reached by: it says itself what runs there, and ends it (`far/run.ts`). */
export interface Elsewhere {
  readonly remains: () => boolean;
  readonly emptied: () => Promise<void>;
  readonly end: (signal: NodeJS.Signals) => void;
}
const elsewhere = new WeakMap<ChildProcess, Elsewhere>();
export const standsElsewhere = (child: ChildProcess, how: Elsewhere): void => void elsewhere.set(child, how);

// ---------- what a shell that has ended left running

/** A program may be ending just as the shell has: what is still there this much later was left (ms). */
const SETTLES_MS = 200;
/** How often a group is looked at until it is empty (ms): on Windows a program is started to look. */
const AGAIN_MS = process.platform === 'win32' ? 10_000 : 1_000;
/** Those looked at now and then, each with how to look at once. */
const looking = new WeakMap<ChildProcess, () => void>();

/**
 * Whether something runs in the group of a shell that has ended. As long as something does, the system gives the group's
 * number to no other. What has ended and is still to be collected does not count for long: it is the system's own first
 * process that collects it. A program that made a group of its own is not found here, nor, on Windows, what a shell
 * other than Git's bash left: nothing says any more that it came from the command.
 */
export async function remains(child: ChildProcess): Promise<boolean> {
  const far = elsewhere.get(child);
  if (far !== undefined) return far.remains();
  if (process.platform !== 'win32') {
    try {
      return child.pid !== undefined && process.kill(-child.pid, 0);
    } catch {
      return false;
    }
  }
  const group = groupOf(child);
  const bash = group === undefined ? undefined : bashOf([child]);
  return bash !== undefined && listedIn(await printed(psOf(bash), [])).some((one) => one.group === group);
}

/** Whether a shell that has just ended left something running. One that left nothing is answered at once. */
export async function leaves(child: ChildProcess): Promise<boolean> {
  if (!(await remains(child))) return false;
  await new Promise((wait) => setTimeout(wait, SETTLES_MS));
  return remains(child);
}

/** Resolved once nothing runs in its group. */
export async function emptied(child: ChildProcess): Promise<void> {
  const far = elsewhere.get(child);
  if (far !== undefined) return far.emptied();
  while (await remains(child)) {
    await new Promise<void>((again) => {
      looking.set(child, again);
      setTimeout(again, AGAIN_MS).unref();
    });
  }
}

// ---------- ending them

const running = (child: ChildProcess): boolean => child.exitCode === null && child.signalCode === null;
const bashOf = (children: readonly ChildProcess[]): string | undefined => children.map((child) => child.spawnfile).find((path) => /^[A-Za-z]:\\.*\\bash\.exe$/i.test(path)) ?? bashOnWindows();
/** On Windows, what `endTogether` ends at its end. */
let together: ChildProcess[] | undefined;

/** What is run for these: one that has ended is not named any more, its number may be another's by now. */
function stepsFor(children: readonly ChildProcess[]): ReturnType<typeof steps> | undefined {
  const trees = children.filter(running).flatMap((child) => child.pid ?? []);
  const groups = children.flatMap((child) => groupOf(child) ?? []);
  return trees.length === 0 && groups.length === 0 ? undefined : steps(trees, groups, bashOf(children), process.pid);
}

/**
 * Signals the process and everything it started: its group, which it was started as the leader of. On Windows they are
 * ended at once, whatever the signal; resolved when that is done.
 */
export function killGroup(child: ChildProcess, signal: NodeJS.Signals): Promise<void> {
  if (child.pid === undefined) return Promise.resolve();
  const far = elsewhere.get(child);
  if (far !== undefined) {
    far.end(signal);
    return Promise.resolve();
  }
  if (process.platform === 'win32') {
    if (together !== undefined) {
      together.push(child);
      return Promise.resolve();
    }
    const work = stepsFor([child]);
    return work === undefined ? Promise.resolve() : inTurn(work).then(() => looking.get(child)?.());
  }
  try {
    process.kill(-child.pid, signal);
  } catch {
    // Already gone.
  }
  return Promise.resolve();
}

/** Programs asked to end, each with what ends the rest of it. */
const asked = new Map<ChildProcess, NodeJS.Timeout>();

/** Asks a program and everything it started to end. Ended itself by then or not, what is left of them after `ms` is ended: something it started may be deaf to the signal. */
export function askToEnd(child: ChildProcess, ms = 2000): void {
  void killGroup(child, 'SIGTERM');
  const rest = setTimeout(() => {
    asked.delete(child);
    void killGroup(child, 'SIGKILL');
  }, ms);
  rest.unref();
  asked.set(child, rest);
}

/** Before sccode itself ends, when no timer of its goes on: what was asked to end has `ms` at most, then it is ended. None of it is left once this is done. */
export async function endAsked(ms = 1000): Promise<void> {
  const ended = (child: ChildProcess, within: number): Promise<void> =>
    new Promise((done) => {
      if (child.exitCode !== null || child.signalCode !== null || child.pid === undefined) return done();
      const over = setTimeout(done, within);
      child.once('exit', () => (clearTimeout(over), done()));
    });
  await Promise.all(
    [...asked].map(async ([child, rest]) => {
      await ended(child, ms);
      clearTimeout(rest);
      asked.delete(child);
      await killGroup(child, 'SIGKILL');
      await ended(child, ms);
    }),
  );
}

/** On Windows: ends a shell that runs in a terminal, by its number there, and everything started in it. */
export const endShell = (pid: number, shell: string): Promise<void> => inTurn(steps([pid], [], /\\bash\.exe$/i.test(shell) ? shell : bashOnWindows(), process.pid));

/**
 * Does `work`, which ends processes with `killGroup`. On Windows all of them have ended when this returns: sccode itself
 * may be about to end, and no later step of its would come.
 */
export function endTogether(work: () => void): void {
  if (process.platform !== 'win32' || together !== undefined) return work();
  const children: ChildProcess[] = (together = []);
  try {
    work();
  } finally {
    together = undefined;
  }
  const all = stepsFor(children);
  if (all !== undefined) atOnce(all);
  for (const child of children) looking.get(child)?.();
}
