/**
 * Where a home's service listens and keeps its lock: a socket file in the home, or a named pipe on Windows. A socket's
 * path has a length limit (104 bytes on macOS, 108 on Linux): for a home deep enough to pass it, the socket goes to the
 * person's own temporary folder (macOS) or runtime folder (Linux) — never a folder other users can write to, where
 * someone could put a socket of their own in its place.
 *
 * It is said here, not in the service, because the lock needs it too: whoever connects speaks as the person (approves,
 * opens a terminal, changes a setting), so nothing the agent runs may connect (`hands/lock/places.ts`).
 */

import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { posix, win32 } from 'node:path';

const LIMIT = 100;

export function servicePlace(home: string, platform: NodeJS.Platform = process.platform, env: NodeJS.ProcessEnv = process.env): { readonly socket: string; readonly lock: string } {
  const { join } = platform === 'win32' ? win32 : posix;
  const lock = join(home, 'service.lock');
  const name = `sccode-${createHash('sha256').update(home).digest('hex').slice(0, 16)}`;
  if (platform === 'win32') return { socket: `\\\\.\\pipe\\${name}`, lock };
  const inHome = join(home, 'service.sock');
  if (Buffer.byteLength(inHome) <= LIMIT) return { socket: inHome, lock };
  const own = platform === 'darwin' ? tmpdir() : env['XDG_RUNTIME_DIR'];
  const elsewhere = own === undefined || own === '' ? undefined : join(own, `${name}.sock`);
  if (elsewhere === undefined || Buffer.byteLength(elsewhere) > LIMIT) throw new Error(`the home's path is too long for its socket (${home}): set SCCODE_HOME to a shorter one`);
  return { socket: elsewhere, lock };
}

/**
 * A process that speaks for the person keeps its debugger shut. On macOS and Linux, Node opens one on a port of this
 * computer when another program of the same user sends SIGUSR1, and whoever connects runs any code in the process: a
 * command shut in by the lock can do both. With a listener of its own the signal does nothing.
 */
export function keepDebuggerShut(): void {
  if (process.platform !== 'win32') process.on('SIGUSR1', () => undefined);
}
