/**
 * What is not lost with a file though no snapshot holds it (a project too large for them, a repository of its own, a
 * folder that is not looked at): what the project's own repository has in a commit, unchanged, and what this session
 * wrote itself, byte for byte. Asked before a deletion is put to the person as one that cannot be taken back.
 *
 * The repository is only looked at, and nothing it names is run (`gitlook.ts`). Where it cannot say, the file counts as
 * lost.
 */

import { lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { hashOf, HERE, type Lookup, type Lost } from '@sccode/hands';
import type { Line } from '@sccode/home/format';

import { LOOK, LOOK_ENV, oneThread, passingOver } from './gitlook.ts';
import type { Run } from './repository.ts';

/** A command waits for the answer: a repository that needs longer does not say. */
const MS = 5000;
/** So many files in a folder are held against what was written; of more, the folder is not looked through. */
const MOST = 500;

const listed = (out: Buffer): string[] => out.toString('utf8').split('\0').filter((one) => one !== '');

/** Of these paths in `root`, what its repository does not hold; undefined when it cannot say. `disk`: that of the server they are on, where `run` runs git there. */
export async function notCommitted(run: Run, root: string, paths: readonly string[], disk: Lookup = HERE): Promise<readonly Lost[] | undefined> {
  const { inside } = disk;
  const ask = (args: readonly string[]) => run(root, 'git', [...LOOK, ...(disk === HERE ? oneThread(root) : []), '--literal-pathspecs', ...args], { env: LOOK_ENV, timeout: MS });
  try {
    const top = await ask(['rev-parse', '--show-toplevel']);
    if (top.code !== 0) return undefined;
    const names = ['--', ...paths.map((path) => disk.path.relative(root, path) || '.')];
    const over = await passingOver(ask);
    const [tracked, status] = await Promise.all([
      ask(['ls-files', '-v', '-s', '-z', '--full-name', ...names]),
      ask([...over.args, 'status', '--porcelain', '-z', '--no-renames', '--ignored=traditional', '--untracked-files=normal', '--ignore-submodules=all', ...names]),
    ]);
    if (tracked.code !== 0 || status.code !== 0) return undefined;
    const folder = top.out.toString('utf8').trim();
    const at = (name: string): string => disk.path.join(folder, ...name.split('/').filter((part) => part !== ''));
    // `H 100644 <blob> 0<tab>path`. Another letter: git was told not to look at its changes; 160000: a repository of its own.
    const files = listed(tracked.out).map((entry) => ({ path: at(entry.slice(entry.indexOf('\t') + 1)), known: /^H (?!160000)/.test(entry) }));
    // One said to be deleted that is not there has nothing left to lose.
    const said = await Promise.all(
      listed(status.out)
        .map((entry) => ({ path: at(entry.slice(3)), ignored: entry.startsWith('!!'), changed: !/^(?:\?\?|!!)/.test(entry), gone: entry.slice(0, 2).includes('D') }))
        .map(async (one) => (one.gone && (await disk.kind(one.path)) === undefined ? [] : [one])),
    );
    const states = said.flat();
    const each = paths.map(async (path): Promise<Lost[]> => {
      const own = (its: string, changed = false): Lost => ({ path: its, why: 'not-kept', own: true, ...(changed ? { changed } : {}) });
      const about = states.filter((one) => inside(one.path, path) || inside(path, one.path)).map(({ path: its, ignored, changed }) => ({ path: inside(path, its) ? path : its, ignored, changed }));
      const passed = files.filter((one) => !one.known && inside(one.path, path)).map((one) => own(one.path));
      if (about.length > 0 || passed.length > 0) return [...about.map(({ path: its, ignored, changed }): Lost => (ignored ? { path: its, why: 'ignored' } : own(its, changed))), ...passed];
      // Nothing said of it: it is held when git lists it, not when git does not look there (inside another repository).
      const empty = (await disk.kind(path)) === 'folder' && (await disk.names(path))?.length === 0;
      return empty || files.some((one) => inside(one.path, path)) ? [] : [own(path)];
    });
    return (await Promise.all(each)).flat();
  } catch {
    return undefined;
  }
}

/** Whether every file at a path is as this session's file tools made it: a new file of theirs, not changed since. */
export function writtenHere(lines: readonly Line[]): (path: string) => boolean {
  /** The last contents of each file they made, as the record names them (`files/<hash>`). */
  const made = new Map<string, string>();
  for (const line of lines) {
    if (line.kind === 'edit') for (const { path } of line.changed) made.delete(path);
    if (line.kind !== 'result') continue;
    for (const { path, before, after } of line.changed ?? []) {
      if (after === undefined) made.delete(path);
      else if (before === undefined || made.get(path) === before) made.set(path, after);
      else made.delete(path);
    }
  }
  const same = (path: string): boolean => {
    const after = made.get(path);
    return after !== undefined && after === `files/${hashOf(readFileSync(path))}`;
  };
  return (path) => {
    if (made.size === 0) return false;
    try {
      const waiting = [path];
      let left = MOST;
      for (let one = waiting.pop(); one !== undefined; one = waiting.pop()) {
        left -= 1;
        const found = lstatSync(one);
        if (left < 0 || (!found.isDirectory() && !(found.isFile() && same(one)))) return false;
        if (found.isDirectory()) waiting.push(...readdirSync(one).map((name) => join(one, name)));
      }
      return true;
    } catch {
      return false;
    }
  };
}
