/**
 * Files that hold keys and that nothing the agent runs may read (`closed.ts`, `UNREADABLE`). Where the lock
 * covers a file by a mount (Linux), what covers it is the file that was there when a command started: one made later,
 * or put in its place by a rename, would be in plain sight of a command still running. So each is there from the
 * beginning, and is written where it stands.
 */

import { chmodSync, closeSync, existsSync, fsyncSync, ftruncateSync, openSync, writeFileSync, writeSync } from 'node:fs';

export function writeSecret(path: string, value: unknown): void {
  const bytes = Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  if (!existsSync(path)) return writeFileSync(path, bytes, { mode: 0o600, flush: true });
  chmodSync(path, 0o600);
  const file = openSync(path, 'r+');
  try {
    // The new words over the old, then what is left of the old cut off: at no moment is it empty.
    for (let at = 0; at < bytes.length; ) at += writeSync(file, bytes, at, bytes.length - at, at);
    ftruncateSync(file, bytes.length);
    fsyncSync(file);
  } finally {
    closeSync(file);
  }
}
