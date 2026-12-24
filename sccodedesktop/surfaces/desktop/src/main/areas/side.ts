/** The main process's part of one area: the input's files, the side question, commands, finding in a session, dangerous commands. */

import { open, stat } from 'node:fs/promises';

import { emulate } from './emulated.ts';
import type { MainKit } from './kit.ts';

/** A picture larger than this is not read for a small one of it: it goes with the words, or is refused, by its path. */
export const LOOK_BYTES = 60 * 1_048_576;

/** How large a chosen file is, and a picture's bytes, for the small one shown over the words. */
export async function look(path: unknown, picture: unknown): Promise<{ readonly bytes: number; readonly picture?: Uint8Array } | undefined> {
  if (typeof path !== 'string') return undefined;
  try {
    const found = await stat(path);
    if (!found.isFile()) return undefined;
    if (picture !== true || found.size > LOOK_BYTES || !/\.(png|jpe?g|gif|webp)$/i.test(path)) return { bytes: found.size };
    const file = await open(path, 'r');
    try {
      return { bytes: found.size, picture: new Uint8Array(await file.readFile()) };
    } finally {
      await file.close();
    }
  } catch {
    // Gone or not readable: sending it says so.
    return undefined;
  }
}

export function side(kit: MainKit): void {
  kit.answer('side.look', look);
  if (kit.selftest === undefined) return;
  // Only for the self-test: the system asking for less movement (true), for none less (`moves`), or left as it is.
  kit.answer('side.test-still', (asked: unknown) => emulate(kit.window()?.webContents, asked === true || asked === 'moves' ? [{ name: 'prefers-reduced-motion', value: asked === true ? 'reduce' : 'no-preference' }] : []));
}
