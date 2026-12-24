/**
 * Starting the service as a process of its own, which outlives the one that starts it. Its standard error is its log:
 * what the runtime prints when it cannot load the code, or runs out of memory, is all there is to know then. And how it
 * ended, when it could not say so itself (killed, or fallen in native code), is written there by its parent, the only
 * one the system tells.
 */

import { spawn } from 'node:child_process';
import { closeSync } from 'node:fs';

import { reasonOf } from './ending.ts';
import { logLine, openLog } from './log.ts';

/** The relay's exit code when the service it was connected to ended without meaning to: the window tells the person. */
export const SERVICE_FELL = 3;

/** Gives back when it has ended, and that is written; a process that leaves before that hears nothing. */
export function startApart(home: string, command: readonly string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  const [program = process.execPath, ...args] = command;
  const log = openLog(home);
  return new Promise((over) => {
    const failed = (error: unknown): void => {
      logLine(home, `the service could not be started: ${reasonOf(error)}`);
      over();
    };
    try {
      const child = spawn(program, args, { env: { ...env, ELECTRON_RUN_AS_NODE: '1' }, detached: true, stdio: ['ignore', 'ignore', log ?? 'ignore'], windowsHide: true });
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
