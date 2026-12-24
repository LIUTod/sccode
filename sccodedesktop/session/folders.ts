/**
 * The folders a session works in beside its project: a front end and a back end that are two repositories, say. Only the
 * person adds one or takes it away (`set folders`, their paths as the system has them); the agent sees that they are
 * there. The session belongs to its project all the same: its notes, its schedules and where its commands start.
 */

import { existsSync, statSync } from 'node:fs';
import { dirname, isAbsolute, join } from 'node:path';

import { inside, real } from '@sccode/hands';
import type { Line } from '@sccode/home/format';
import type { Home } from '@sccode/home/store';

import type { Digests } from './digest.ts';
import { formerly } from './moved.ts';

/**
 * Why a folder cannot be added. `missing`: there is no such folder; `root`: a drive, or all of the system; `person`:
 * the person's own folder, or one it is in; `home`: sccode's, or one that holds it; `around`: it holds the project;
 * `inside`: it is in the project, or is it; `there`: it was added already, or lies in one that was.
 */
export type FolderWhy = 'missing' | 'root' | 'person' | 'home' | 'around' | 'inside' | 'there';

/** One as it stands. `gone`: not there now, or something else is in its place; nothing is done in it until it is back. */
export interface FolderNow {
  readonly path: string;
  readonly gone?: true;
}

export interface Ground {
  readonly project: string;
  /** The project it is a copy of, when it is one. */
  readonly of?: string;
  /** The sccode home. */
  readonly home: string;
  /** The person's own folder. */
  readonly person: string;
  /** Those added already. */
  readonly folders: readonly string[];
}

const same = (one: string, other: string): boolean => inside(one, other) && inside(other, one);
const isFolder = (path: string): boolean => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};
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

/** Why this folder cannot be one of them; undefined when it can. */
export function cannotAdd(folder: string, ground: Ground): FolderWhy | undefined {
  if (!isAbsolute(folder) || !isFolder(folder)) return 'missing';
  const path = real(folder);
  if (isDrive(path)) return 'root';
  if (inside(real(ground.person), path)) return 'person';
  const home = real(ground.home);
  if (inside(path, home) || inside(home, path)) return 'home';
  for (const project of [ground.project, ...(ground.of === undefined ? [] : [ground.of])].map(real)) {
    if (inside(path, project)) return 'inside';
    if (inside(project, path)) return 'around';
  }
  const around = ground.folders.filter((one) => inside(path, one));
  // A repository in another folder is not looked into with that one: by itself, it is.
  if (around.some((one) => same(one, path)) || (around.length > 0 && !existsSync(join(path, '.git')))) return 'there';
  return undefined;
}

/** Those there are with this one: what of them it holds is there with it, but for the repositories. */
export const together = (folders: readonly string[], path: string): string[] => [...folders.filter((one) => !inside(one, path) || existsSync(join(one, '.git'))), path];

/** Whether work may go on in it: a folder, by the path it was added by. One a link has taken the place of is another folder. */
export const stands = (path: string): boolean => isFolder(path) && same(real(path), path);

/** Those of these that can be a session's, as the system has them. */
export function usable(folders: readonly string[], ground: Omit<Ground, 'folders'>): string[] {
  let kept: string[] = [];
  for (const one of folders) if (cannotAdd(one, { ...ground, folders: kept }) === undefined) kept = together(kept, real(one));
  return kept;
}

/** Every folder a record says was worked in beside the project, those taken away since too. */
export function everIn(lines: readonly Line[]): string[] {
  const all = new Set<string>();
  for (const line of lines) for (const path of line.kind === 'snapshot' ? (line.also ?? []).map((one) => one.folder) : (saidIn(line) ?? [])) all.add(path);
  return [...all];
}
/** The folders a line of the record says; undefined when it is about something else. */
const saidIn = (line: Line): readonly string[] | undefined => (line.kind === 'set' && line.what === 'folders' && Array.isArray(line.to) ? line.to.filter((path) => typeof path === 'string') : undefined);
/** Those said when each turn began. */
export function saidAt(lines: readonly Line[]): ReadonlyMap<number, readonly string[]> {
  const at = new Map<number, readonly string[]>();
  let now: readonly string[] = [];
  for (const line of lines) {
    if (line.kind === 'turn-start') at.set(line.n, now);
    else now = saidIn(line) ?? now;
  }
  return at;
}

/** What a session in this project begins with: the folders last said for one in it, by the person or as it began. */
export function lastSaid(home: Home, digests: Digests, project: string): readonly string[] {
  const its = new Set([project, ...formerly(home, project)]);
  let last: { readonly at: string; readonly paths: readonly string[] } | undefined;
  for (const one of digests.all()) {
    if (one.folders === undefined || one.lead !== undefined || one.aside === true || !its.has(one.belongs ?? one.project)) continue;
    if (last === undefined || one.folders.at >= last.at) last = one.folders;
  }
  return last?.paths ?? [];
}
