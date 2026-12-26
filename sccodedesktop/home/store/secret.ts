/**
 * Files that hold keys and that nothing the agent runs may read (`closed.ts`, `UNREADABLE`). Where the lock
 * covers a file by a mount (Linux), what covers it is the file that was there when a command started: one made later,
 * or put in its place by a rename, would be in plain sight of a command still running. So each is there from the
 * beginning, and is written where it stands.
 */

import { chmodSync, closeSync, existsSync, fsyncSync, ftruncateSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs';

/** All of `bytes`, from `at` in the file on. */
function put(file: number, bytes: Uint8Array, at: number): void {
  for (let done = 0; done < bytes.length; ) done += writeSync(file, bytes, done, bytes.length - done, at + done);
}

/**
 * Written so that a full disk takes nothing away: room for the new words is made first, behind the old ones, and where
 * there is none the old ones have not been touched. The room is blanks, which JSON does not mind, so whoever reads the
 * file in between, or after the program was ended there, finds the old words or the new ones.
 */
export function writeSecret(path: string, value: unknown): void {
  const words = Buffer.from(`${JSON.stringify(value, null, 2)}\n`);
  if (!existsSync(path)) {
    try {
      return writeFileSync(path, words, { mode: 0o600, flush: true });
    } catch (error) {
      // One without its words would be there the next time, and be read.
      rmSync(path, { force: true });
      throw error;
    }
  }
  chmodSync(path, 0o600);
  const file = openSync(path, 'r+');
  try {
    const old = readFileSync(file);
    const blanks = (count: number): Buffer => Buffer.alloc(Math.max(0, count), ' ');
    let touched = false;
    try {
      put(file, blanks(words.length - old.length), old.length);
      // Many systems look for the room only now.
      fsyncSync(file);
      touched = true;
      put(file, Buffer.concat([words, blanks(old.length - words.length)]), 0);
      ftruncateSync(file, words.length);
      fsyncSync(file);
    } catch (error) {
      try {
        if (touched) put(file, old, 0);
        ftruncateSync(file, old.length);
      } catch {
        // What was wrong first is what is said.
      }
      throw error;
    }
  } finally {
    closeSync(file);
  }
}
