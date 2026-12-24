/**
 * The rows of a project's tree: its folders as far as they were opened, and the marks beside the names,
 * from what the session changed.
 */

import type { FileChange } from '@sccode/session/requests/changes';

import { kindOf } from './changed.ts';

export interface Entry {
  readonly name: string;
  readonly folder: boolean;
}

/** What the session did to a file; `in`: to one inside this folder. */
export type Mark = 'changed' | 'new' | 'in';
export type Row =
  | { readonly kind: 'folder'; readonly path: string; readonly name: string; readonly depth: number; readonly open: boolean; readonly mark?: Mark }
  | { readonly kind: 'file'; readonly path: string; readonly name: string; readonly depth: number; readonly mark?: Mark }
  /** A folder with nothing in it to show, or one that cannot be read. */
  | { readonly kind: 'none'; readonly path: string; readonly depth: number; readonly unread: boolean };

/** What is in a folder, from how the main process sends it: the names with a zero byte between, a folder's with a slash after it. */
export const entriesIn = (names: string): Entry[] => (names === '' ? [] : names.split('\0').map((name) => (name.endsWith('/') ? { name: name.slice(0, -1), folder: true } : { name, folder: false })));

/** Whether a folder reads as it did before: asked again after every step, it mostly does, and its rows need not be made again. */
export const sameEntries = (was: readonly Entry[] | null | undefined, now: readonly Entry[] | null): boolean =>
  was === now || (was !== undefined && was !== null && now !== null && was.length === now.length && now.every((entry, at) => entry.name === was[at]!.name && entry.folder === was[at]!.folder));

/** The folders above a path, the outermost first. */
export function above(path: string): string[] {
  const parts = path.split('/').slice(0, -1);
  return parts.map((_, at) => parts.slice(0, at + 1).join('/'));
}

export function marksOf(files: readonly FileChange[], name: (path: string) => string): ReadonlyMap<string, Mark> {
  const marks = new Map<string, Mark>();
  for (const file of files) {
    const path = name(file.path);
    if (kindOf(file) !== 'gone') marks.set(path, kindOf(file) === 'new' ? 'new' : 'changed');
    for (const folder of above(path)) marks.set(folder, 'in');
  }
  return marks;
}

/** The rows of a tree whose folders are known as far as they were opened. `null`: it could not be read. */
export function rowsOf(known: (folder: string) => readonly Entry[] | null | undefined, open: ReadonlySet<string>, marks: ReadonlyMap<string, Mark>): Row[] {
  const rows: Row[] = [];
  const add = (folder: string, depth: number): void => {
    const entries = known(folder);
    if (entries === undefined) return;
    if (entries === null || entries.length === 0) return void rows.push({ kind: 'none', path: folder, depth, unread: entries === null });
    for (const entry of entries) {
      const path = folder === '' ? entry.name : `${folder}/${entry.name}`;
      const mark = marks.get(path);
      if (!entry.folder) {
        rows.push({ kind: 'file', path, name: entry.name, depth, ...(mark === undefined ? {} : { mark }) });
        continue;
      }
      const isOpen = open.has(path);
      // Open, the files in it carry their own marks.
      rows.push({ kind: 'folder', path, name: entry.name, depth, open: isOpen, ...(mark === undefined || isOpen ? {} : { mark }) });
      if (isOpen) add(path, depth + 1);
    }
  };
  add('', 0);
  return rows;
}
