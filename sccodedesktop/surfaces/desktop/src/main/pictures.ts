/**
 * The person's own backgrounds, kept as copies in the window's own data (设置 → 外观 → 背景): each a picture and a small
 * one of it, by a name given here. The page never names a path: only these names, so nothing else can be read this way.
 */

import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { renameOver } from '@sccode/session/over';

const NAME = /^[a-z0-9-]{1,64}$/;
/** The most one may weigh: the page makes them far smaller than this. */
const MOST = 40 * 1_048_576;

const isJpeg = (bytes: unknown): bytes is Uint8Array => bytes instanceof Uint8Array && bytes.length > 4 && bytes.length <= MOST && bytes[0] === 0xff && bytes[1] === 0xd8;

export interface Pictures {
  /** Keeps one, with its small copy; its name, or undefined when these are not pictures or it could not be written. */
  keep(whole: unknown, small: unknown): string | undefined;
  read(id: unknown, small?: unknown): Uint8Array | undefined;
  drop(id: unknown): void;
}

export function pictures(folder: string): Pictures {
  const at = (id: string, small: boolean): string => join(folder, `${id}${small ? '.small' : ''}.jpg`);
  return {
    keep(whole, small) {
      if (!isJpeg(whole) || !isJpeg(small)) return undefined;
      const id = `${Date.now().toString(36)}-${randomBytes(4).toString('hex')}`;
      try {
        mkdirSync(folder, { recursive: true });
        // The whole one last: a name is there only once both are.
        writeFileSync(at(id, true), small);
        writeFileSync(`${at(id, false)}.partial`, whole);
        renameOver(`${at(id, false)}.partial`, at(id, false));
        return id;
      } catch {
        for (const path of [at(id, true), `${at(id, false)}.partial`]) rmSync(path, { force: true });
        return undefined;
      }
    },
    read(id, small) {
      if (typeof id !== 'string' || !NAME.test(id)) return undefined;
      const path = at(id, small === true);
      try {
        return existsSync(path) ? new Uint8Array(readFileSync(path)) : undefined;
      } catch {
        return undefined;
      }
    },
    drop(id) {
      if (typeof id !== 'string' || !NAME.test(id)) return;
      for (const small of [false, true]) rmSync(at(id, small), { force: true });
    },
  };
}

/** How much they take, for the settings' account of what is on disk. */
export function bytesIn(folder: string): number {
  if (!existsSync(folder)) return 0;
  let sum = 0;
  for (const entry of readdirSync(folder, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    try {
      sum += statSync(join(entry.parentPath, entry.name)).size;
    } catch {
      // Gone meanwhile.
    }
  }
  return sum;
}
