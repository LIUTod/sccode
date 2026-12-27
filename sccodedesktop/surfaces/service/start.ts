/**
 * Starting the service as a process of its own, which outlives the one that starts it. Its standard error is its log:
 * what the runtime prints when it cannot load the code, or runs out of memory, is all there is to know then. And how it
 * ended, when it could not say so itself (killed, or fallen in native code), is written there by its parent, the only
 * one the system tells.
 */

import { spawn } from 'node:child_process';
import { closeSync, readdirSync, rmSync } from 'node:fs';
import { getCompileCacheDir } from 'node:module';
import { basename, dirname, join } from 'node:path';

import { reasonOf } from './ending.ts';
import { logLine, openLog } from './log.ts';

/** The relay's exit code when the service it was connected to ended without meaning to: the window tells the person. */
export const SERVICE_FELL = 3;

/**
 * Where the runtime keeps what it compiled of the service's code, for the next start. The service runs what it finds
 * there: so it is in the home, where nothing that is shut in may write, and never among the caches tools keep, which are
 * open to every command. The service takes the name out of its environment (`main.ts`): it is no matter of what it runs.
 */
export const compiledIn = (home: string): string => join(home, 'derived', 'compiled');

/** What another version of the runtime compiled of the service: never used again. `inUse`: the folder of the one that runs. */
export function dropOldCompiled(home: string, inUse = getCompileCacheDir()): void {
  if (inUse === undefined || dirname(inUse) !== compiledIn(home)) return;
  for (const name of readdirSync(dirname(inUse))) {
    if (name === basename(inUse)) continue;
    try {
      rmSync(join(dirname(inUse), name), { recursive: true, force: true });
    } catch {
      // Left.
    }
  }
}

/**
 * Gives back when it has ended, and that is written; a process that leaves before that hears nothing. `image`: what is
 * started is an AppImage, which the environment no longer says where it was cleaned (`image.ts`).
 */
export function startApart(home: string, command: readonly string[], env: NodeJS.ProcessEnv = process.env, image = env['APPIMAGE'] !== undefined): Promise<void> {
  const [program = process.execPath, ...args] = command;
  const log = openLog(home);
  return new Promise((over) => {
    const failed = (error: unknown): void => {
      logLine(home, `the service could not be started: ${reasonOf(error)}`);
      over();
    };
    try {
      // An AppImage's files are in another place at every start: what is kept of them would never be found, and pile up.
      const compiled = image ? undefined : compiledIn(home);
      const child = spawn(program, args, { env: { ...env, ELECTRON_RUN_AS_NODE: '1', NODE_COMPILE_CACHE: compiled }, detached: true, stdio: ['ignore', 'ignore', log ?? 'ignore'], windowsHide: true });
      child.once('error', failed);
      child.once('exit', (code, signal) => {
        if (code !== 0) logLine(home, `the service (process ${String(child.pid)}) ended ${signal === null ? `with exit code ${String(code)}` : `by ${signal}`}`);
        over();
      });
      child.unref();
    } catch (error) {
      failed(error);
    } finally {
      if (log !== undefined) closeSync(log);
    }
  });
}
