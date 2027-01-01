/**
 * The folders projects were opened in, as the system knows them: what is known of a project is kept by its path, and
 * this says which paths one folder had (`moved.ts` takes along what is kept by the old one).
 */

import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from '@sccode/home/store';

export interface Folder {
  /** The system's number for it, and when it was made (ns). */
  readonly is: string;
  /** The paths it had before, the last one first. */
  readonly was?: readonly string[];
}

export const file = (home: Home): string => join(home.derived, 'folders.json');

export function known(home: Home): Record<string, Folder> {
  try {
    const read = JSON.parse(readFileSync(file(home), 'utf8')) as unknown;
    return typeof read === 'object' && read !== null && !Array.isArray(read) ? (read as Record<string, Folder>) : {};
  } catch {
    return {};
  }
}

/**
 * Undefined when it is not there, or the disk does not say when it was made: numbers alone are given out again. Some
 * systems then give the moment it last changed instead. That one is not told from a true one here (they are the same
 * for a folder just made, on a clock that ticks slowly), and does no harm: a rename changes it, so nothing is taken along.
 */
export function identity(path: string): string | undefined {
  try {
    const { ino, birthtimeNs } = statSync(path, { bigint: true });
    return birthtimeNs <= 0n || ino === 0n ? undefined : `${String(ino)} ${String(birthtimeNs)}`;
  } catch {
    return undefined;
  }
}

/** The paths a project's folder had before the one it has. */
export const formerly = (home: Home, project: string): readonly string[] => known(home)[project]?.was ?? [];
/** Those of them no other project has now: what someone keeps by one of these is about this one still. */
export const formerlyAlone = (home: Home, project: string): readonly string[] => ((all) => (all[project]?.was ?? []).filter((path) => all[path] === undefined))(known(home));
/** Where the folder that had this path is now; the path itself while it is there, or when nothing else is known. */
export const nowAt = (home: Home, path: string): string => (existsSync(path) ? path : (Object.entries(known(home)).find(([, folder]) => folder.was?.includes(path) === true)?.[0] ?? path));
