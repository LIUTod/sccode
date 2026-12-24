/**
 * The person's environment as their own terminal has it (PATH, version managers), for all that sccode starts for them.
 * On macOS and Linux their shell prints it, started as a login and interactive one. On Windows this process has it, but
 * for what was put on PATH since it began, which is in the registry.
 *
 * Reading takes a moment, so one that went well is kept: after `FRESH_MS` it is read anew behind a command, and before
 * the next command when one found no program of its name (it may have been installed just now).
 */

import { execFile, spawn, type ChildProcess } from 'node:child_process';

import { programAt } from '@sccode/home/store';

import { printedText } from './encoding.ts';
import { killGroup } from './ending.ts';
import { valueOf } from './gitbash.ts';
import { guarded } from './guard.ts';

export type Environment = Readonly<Record<string, string | undefined>>;

/** What a shell ends with when there is no program of the name given. */
export const NOT_FOUND = 127;
const FRESH_MS = 5 * 60_000;
/** The longest a reading takes. */
const LIMIT_MS = 10_000;
/** Once one has failed, the longest a command waits for another: it goes on behind it. */
const AGAIN_MS = 2_000;

/** This process's environment, without what makes sccode's own program run as Node (the service does): a command would hand it on to any other built the same way. */
export const ownEnvironment = (): Environment => Object.fromEntries(Object.entries(process.env).filter(([name]) => name.toUpperCase() !== 'ELECTRON_RUN_AS_NODE'));

/** Keeps what `read` gives; `otherwise` stands for it as long as none went well. */
export function keptEnvironment(otherwise: () => Environment, time: () => number = Date.now) {
  let last: { readonly env: Environment; readonly at: number } | undefined;
  let reading: Promise<void> | undefined;
  let missing = false;
  let failed = false;
  const start = (read: () => Promise<Environment | undefined>): Promise<void> =>
    (reading ??= (async () => {
      missing = false;
      const env = await read().catch(() => undefined);
      failed = env === undefined;
      if (env !== undefined) last = { env, at: time() };
    })().finally(() => (reading = undefined)));
  return {
    async now(read: () => Promise<Environment | undefined>): Promise<Environment> {
      if (last === undefined || missing) {
        // One begun before the program was missed may not know of it either.
        if (missing) await reading;
        const next = start(read);
        await (failed ? Promise.race([next, new Promise((wait) => setTimeout(wait, AGAIN_MS).unref())]) : next);
      } else if (time() - last.at > FRESH_MS) void start(read);
      return last?.env ?? otherwise();
    },
    /** A command found no program of its name. */
    missed(): void {
      missing = true;
    },
  };
}

/** What a shell has once its startup files are done; undefined when it does not say. What those left running goes on, and is not waited for. */
export function fromLogin(shell: string): Promise<Environment | undefined> {
  return new Promise((done) => {
    const mark = `sccode-env-${String(process.pid)}-${String(Date.now())}`;
    const print = `"${process.execPath}" -e 'process.stdout.write("${mark}" + JSON.stringify(process.env) + "${mark}")'`;
    let child: ChildProcess;
    let letGo: () => void;
    try {
      child = spawn(shell, ['-i', '-l', '-c', print], { stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, detached: true });
      letGo = guarded(child);
    } catch {
      // Not allowed to run it: refused at once, not told later.
      return done(undefined);
    }
    // Bytes until the end, decoded once: a character split between chunks (a non-ASCII value) stays whole.
    const out: Buffer[] = [];
    const over = (found?: string): void => {
      clearTimeout(timer);
      try {
        const env = found === undefined ? undefined : (JSON.parse(found) as Record<string, string>);
        if (env !== undefined) delete env['ELECTRON_RUN_AS_NODE'];
        done(env);
      } catch {
        done(undefined);
      }
    };
    const timer = setTimeout(() => {
      void killGroup(child, 'SIGKILL');
      over();
    }, LIMIT_MS);
    child.stdout!.on('data', (chunk: Buffer) => {
      out.push(chunk);
      const [, found, after] = Buffer.concat(out).toString('utf8').split(mark);
      if (after === undefined) return;
      over(found);
      letGo();
      // Read on, for nothing: a program that finds its output closed ends.
      child.stdout!.removeAllListeners('data').resume();
      (child.stdout as unknown as { unref?: () => void }).unref?.();
      child.unref();
    });
    child.on('error', () => over());
    child.on('close', () => over());
  });
}

/** Where Windows keeps the PATH of everyone, and of the person: a new terminal has the one and then the other. */
const PATHS = ['HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment', 'HKCU\\Environment'];
const asked = (key: string): Promise<string> =>
  new Promise((done) => execFile(programAt('reg'), ['query', key, '/v', 'Path'], { encoding: 'buffer', timeout: LIMIT_MS, windowsHide: true }, (_error, out) => done(printedText(out))));

/** `env` with PATH as a terminal opened now would have it, and after that what only this process has on it; undefined when the registry does not say. */
export async function fromRegistry(env: Environment = ownEnvironment(), ask: (key: string) => Promise<string> = asked): Promise<Environment | undefined> {
  const [everyones, persons] = (await Promise.all(PATHS.map(ask))).map((printed) => /^\s*Path\s+REG_(?:EXPAND_)?SZ\s+(.*?)\s*$/im.exec(printed)?.[1]);
  if (everyones === undefined) return undefined;
  const folders = new Map<string, string>();
  const said = [everyones, persons ?? ''].join(';').replace(/%([^%;]+)%/g, (whole, name: string) => valueOf(env, name) ?? whole);
  for (const folder of `${said};${valueOf(env, 'PATH') ?? ''}`.split(';').map((one) => one.trim())) {
    const key = folder.replace(/\\$/, '').toLowerCase();
    if (folder !== '' && !folders.has(key)) folders.set(key, folder);
  }
  return { ...env, [Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'Path']: [...folders.values()].join(';') };
}
