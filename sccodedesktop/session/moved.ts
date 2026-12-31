/**
 * What is known about a project is kept by its folder's path (`projectNotesFile`), and people rename folders and move
 * them. To the system it is still the same folder: its number and the moment it was made stay. Kept for each project a
 * session was opened in (`derived/folders.json`); a session opened in a folder known by another path takes the notes
 * and what is known of its repository's programs along, and its earlier sessions are found again. On another disk, or cloned anew, it is another folder.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname } from 'node:path';

import { movePrograms, renameOver, type History, type Home } from '@sccode/home/store';

import { file, identity, known } from './foldersknown.ts';
import { projectNotesFile } from './prompt.ts';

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
