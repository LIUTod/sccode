/**
 * What is known about a project is kept by its folder's path (`projectNotesFile`), and people rename folders and move
 * them. To the system it is still the same folder: its number and the moment it was made stay. Kept for each project a
 * session was opened in (`derived/folders.json`); a session opened in a folder known by another path takes the notes
 * and what is known of its repository's programs along, and its earlier sessions are found again. On another disk, or cloned anew, it is another folder.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { movePrograms, renameOver, type History, type Home } from '@sccode/home/store';

import { projectNotesFile } from './prompt.ts';

interface Folder {
  /** The system's number for it, and when it was made (ns). */
  readonly is: string;
  /** The paths it had before, the last one first. */
  readonly was?: readonly string[];
}

const file = (home: Home): string => join(home.derived, 'folders.json');

function known(home: Home): Record<string, Folder> {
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
function identity(path: string): string | undefined {
  try {
    const { ino, birthtimeNs } = statSync(path, { bigint: true });
    return birthtimeNs <= 0n || ino === 0n ? undefined : `${String(ino)} ${String(birthtimeNs)}`;
  } catch {
    return undefined;
  }
}

/** The paths a project's folder had before the one it has. */
export const formerly = (home: Home, project: string): readonly string[] => known(home)[project]?.was ?? [];

/** A session is opened in this folder: what is known of it by the path it had before is its own again. */
export function knowFolder(home: Home, project: string, history?: History): void {
  const is = identity(project);
  if (is === undefined) return;
  const folders = known(home);
  if (folders[project]?.is === is) return;
  // Still there by the old path, it is one folder with two paths (a link), not one that moved; only its case may differ.
  const from = Object.keys(folders).find((path) => path !== project && folders[path]!.is === is && (identity(path) !== is || path.toLowerCase() === project.toLowerCase()));
  const was = [...new Set([...(from === undefined ? [] : [from, ...(folders[from]!.was ?? [])]), ...(folders[project]?.was ?? [])])].filter((path) => path !== project);
  if (from !== undefined) {
    delete folders[from];
    movePrograms(home, from, project);
    const [old, now] = [projectNotesFile(home, from), projectNotesFile(home, project)];
    if (existsSync(old)) {
      if (existsSync(now)) {
        const lines = (path: string): string[] => readFileSync(path, 'utf8').split(/\r?\n/).filter((line) => line !== '');
        const there = lines(now);
        writeFileSync(now, `${[...lines(old).filter((line) => !there.includes(line)), ...there].join('\n')}\n`);
        rmSync(old);
      } else renameOver(old, now);
      void history?.keep(`notes went along with their project: ${basename(from)} to ${basename(project)}`);
    }
  }
  folders[project] = { is, ...(was.length === 0 ? {} : { was }) };
  mkdirSync(dirname(file(home)), { recursive: true });
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify(folders, null, 2)}\n`, { flush: true });
  renameOver(partial, file(home));
}
