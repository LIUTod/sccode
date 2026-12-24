/**
 * The Python there is. On Windows a `python.exe` is on the PATH of every new account that is none: the store's alias,
 * which only says where to get one. And the installer leaves the real one off the PATH unless told otherwise, so it is
 * looked for where installers put it as well; the registry is not asked.
 */

import { existsSync, readdirSync, readlinkSync } from 'node:fs';
import { delimiter, isAbsolute, join, win32 } from 'node:path';

import { standsInOnly } from '@sccode/home/store';

import { foldersOnPath, valueOf } from './gitbash.ts';
import type { Environment } from './shell.ts';

/** An executable on the PATH of `env`. */
export function onPath(names: readonly string[], env: Environment): string | undefined {
  const dirs = (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter(isAbsolute);
  const suffixes = process.platform === 'win32' ? ['.exe', ''] : [''];
  for (const name of names) {
    for (const dir of dirs) {
      for (const suffix of suffixes) {
        const path = join(dir, name + suffix);
        if (existsSync(path) && !standsInOnly(path, env)) return path;
      }
    }
  }
  return undefined;
}

export interface Disk {
  exists(path: string): boolean;
  /** The names in a folder; none when it is not there. */
  list(folder: string): readonly string[];
  /** What an alias of the store starts. */
  starts(alias: string): string | undefined;
}
const DISK: Disk = {
  exists: existsSync,
  list: (folder) => {
    try {
      return readdirSync(folder);
    } catch {
      return [];
    }
  },
  starts: (alias) => {
    try {
      return readlinkSync(alias);
    } catch {
      return undefined;
    }
  },
};

const NAMES = ['python.exe', 'python3.exe'] as const;
const STORE = /\\WindowsApps\\?$/i;
/** `Python313`, `Python312-32`; not `Python27`. */
const VERSION = /^Python3(\d+)(-32|-arm64)?$/i;

export function pythonOnWindows(env: Environment, disk: Disk = DISK): string | undefined {
  const folders = foldersOnPath(env).filter((folder) => !/\\Python2\d*(?:\\|$)/i.test(folder));
  const inOne = (folder: string): string | undefined => NAMES.map((name) => win32.join(folder, name)).find((path) => disk.exists(path));
  for (const folder of folders) {
    const found = STORE.test(folder) ? undefined : inOne(folder);
    if (found !== undefined) return found;
  }
  const under = [...['LOCALAPPDATA'].map((name) => [name, 'Programs', 'Python']), ['ProgramFiles'], ['ProgramFiles(x86)'], ['SystemDrive', '\\']];
  const installed = under.flatMap(([name, ...parts]) => {
    const root = valueOf(env, name!);
    if (root === undefined) return [];
    const at = win32.join(root, ...parts);
    return disk.list(at).flatMap((folder) => ((found) => (found === null ? [] : [{ path: win32.join(at, folder, 'python.exe'), version: Number(found[1]), other: found[2] !== undefined }]))(VERSION.exec(folder)));
  });
  const newest = installed.sort((a, b) => Number(a.other) - Number(b.other) || b.version - a.version).find(({ path }) => disk.exists(path));
  if (newest !== undefined) return newest.path;
  // The store's own Python is started by an alias too; the alias of one not installed starts the store.
  return folders
    .filter((folder) => STORE.test(folder))
    .flatMap((folder) => NAMES.map((name) => win32.join(folder, name)))
    .find((path) => /\\python[\d.]*\.exe$/i.test(disk.starts(path) ?? ''));
}

export const findPython = (env: Environment): string | undefined => (process.platform === 'win32' ? pythonOnWindows(env) : onPath(['python3', 'python'], env));
