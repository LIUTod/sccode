/**
 * Folders that hold far more than a project: a whole disk, and the person's own folder or one it is in. They are known
 * by where they are, without a look into them, so nothing that reads every file is begun there.
 */

import { realpathSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, resolve } from 'node:path';

import { inside } from '@sccode/home/within';

/** `root`: a drive, or all of the system; `person`: the person's own folder, or one it is in. */
export type Wide = 'root' | 'person';

/** Where a system puts other drives: one of these is a drive when it is on another device than the folder it is in. */
const DRIVES: ReadonlySet<string> = new Set(['/Volumes', '/mnt', '/media', '/run/media']);
function isDrive(path: string): boolean {
  const up = dirname(path);
  if (up === path) return true;
  if (process.platform === 'win32' || !(DRIVES.has(up) || DRIVES.has(dirname(up)))) return false;
  try {
    return statSync(path).dev !== statSync(up).dev;
  } catch {
    return false;
  }
}

const real = (path: string): string => {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
};

/** Which of them this folder is; undefined for any other. */
export function wideOf(folder: string, person = homedir()): Wide | undefined {
  const path = real(folder);
  if (isDrive(path)) return 'root';
  return inside(real(person), path) ? 'person' : undefined;
}
