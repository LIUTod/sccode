/**
 * How the person keeps their sessions and projects: a session's name, pinned,
 * archived, deleted; a project added, pinned, taken out of the list. A session's record holds what the agent went
 * through and is only appended to, so what the person sets about it is kept here instead. The person's: no hand the
 * agent has writes the home.
 *
 * A session deleted is moved aside (`trash/<id>/`) for thirty days, its members with it, then removed. The file is
 * written first and the folders moved after, so what the file says holds, and a move cut short is finished later.
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Home } from './home.ts';
import { BadSettings } from './models.ts';
import { renameOver } from './over.ts';

export interface KeptSession {
  readonly title?: string;
  /** Who gave the name: the person, the model asked for one, or the scheduled task it ran for. */
  readonly titleBy?: 'person' | 'model' | 'schedule';
  /** The turn a model's name was made from; absent for names made before turns that only greet were passed over. */
  readonly titleFrom?: number;
  /** Since when, each of these. */
  readonly pinned?: string;
  readonly archived?: string;
  readonly deleted?: string;
  /** Deleted because this session was, whose member it is. */
  readonly lead?: string;
}

export interface KeptProject {
  /** Chosen by the person: in the list before any session was in it. */
  readonly added?: string;
  readonly pinned?: string;
  /** Taken out of the list; a session begun in it later puts it back. */
  readonly removed?: string;
}

export interface Shelf {
  readonly sessions: Readonly<Record<string, KeptSession>>;
  readonly projects: Readonly<Record<string, KeptProject>>;
}

/** What to change: a field with its new value, or null to take it away. */
export type Patch<T> = { readonly [K in keyof T]?: T[K] | null };

export const TRASH_DAYS = 30;

const file = (home: Home): string => join(home.root, 'shelf.json');
const trash = (home: Home, id: string): string => join(home.root, 'trash', id);

/** The file as last read, by its path: read again only when it changed. */
const last = new Map<string, { readonly mtime: number; readonly size: number; readonly value: Shelf }>();

/** What is kept; nothing when there is no file. A file that cannot be used says why. */
export function readShelf(home: Home): Shelf {
  const path = file(home);
  let stat: ReturnType<typeof statSync>;
  try {
    stat = statSync(path);
  } catch {
    return { sessions: {}, projects: {} };
  }
  const had = last.get(path);
  if (had !== undefined && had.mtime === stat.mtimeMs && had.size === stat.size) return had.value;
  let raw: unknown;
  try {
    raw = JSON.parse(readFileSync(path, 'utf8')) as unknown;
  } catch (error) {
    throw new BadSettings(`${path} is not valid JSON: ${(error as Error).message}`);
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new BadSettings(`${path} is not valid: it holds { "sessions": { … }, "projects": { … } }`);
  const value = { ...raw, sessions: (raw as Partial<Shelf>).sessions ?? {}, projects: (raw as Partial<Shelf>).projects ?? {} };
  last.set(path, { mtime: Number(stat.mtimeMs), size: Number(stat.size), value });
  return value;
}

function write(home: Home, shelf: Shelf): void {
  const partial = `${file(home)}.${String(process.pid)}.partial`;
  writeFileSync(partial, `${JSON.stringify(shelf, null, 2)}\n`, { flush: true });
  renameOver(partial, file(home));
  last.delete(file(home));
}

/** An entry with the change made; undefined when nothing is left in it. */
function changed<T extends object>(entry: T | undefined, patch: Patch<T>): T | undefined {
  const next = Object.fromEntries(Object.entries({ ...entry, ...patch }).filter(([, value]) => value !== null && value !== undefined));
  return Object.keys(next).length === 0 ? undefined : (next as T);
}

function entries<T extends object>(all: Readonly<Record<string, T>>, patches: Readonly<Record<string, Patch<T>>>): Record<string, T> {
  const next: Record<string, T> = { ...all };
  for (const [name, patch] of Object.entries(patches)) {
    const entry = changed(next[name], patch);
    if (entry === undefined) delete next[name];
    else next[name] = entry;
  }
  return next;
}

/** Several sessions changed at once: one writing of the file. */
function keepSessions(home: Home, patches: Readonly<Record<string, Patch<KeptSession>>>): void {
  const shelf = readShelf(home);
  write(home, { ...shelf, sessions: entries(shelf.sessions, patches) });
}

/** Changes what is kept of a session; gives it as it is now. */
export function keepSession(home: Home, id: string, patch: Patch<KeptSession>): KeptSession {
  keepSessions(home, { [id]: patch });
  return readShelf(home).sessions[id] ?? {};
}

/** Changes what is kept of a project, by its folder; gives it as it is now. */
export function keepProject(home: Home, path: string, patch: Patch<KeptProject>): KeptProject {
  const shelf = readShelf(home);
  write(home, { ...shelf, projects: entries(shelf.projects, { [path]: patch }) });
  return readShelf(home).projects[path] ?? {};
}

/** Moves a session's folder between the sessions and what was moved aside; false when it could not be (a file still held open): done later. */
function move(home: Home, id: string, aside: boolean): boolean {
  const [from, to] = aside ? [join(home.sessions, id), trash(home, id)] : [trash(home, id), join(home.sessions, id)];
  if (!existsSync(from)) return existsSync(to);
  try {
    mkdirSync(join(home.root, 'trash'), { recursive: true });
    renameSync(from, to);
    return true;
  } catch {
    return false;
  }
}

/** Deletes a session with its members' sessions: said in the file, then moved aside. */
export function moveAside(home: Home, id: string, members: readonly string[], now: Date): void {
  const at = now.toISOString();
  keepSessions(home, { [id]: { deleted: at }, ...Object.fromEntries(members.map((member) => [member, { deleted: at, lead: id }])) });
  for (const one of [id, ...members]) move(home, one, true);
}

/** Brings a deleted session back, its members with it; false when it is not one. */
export function bringBack(home: Home, id: string): boolean {
  const { sessions } = readShelf(home);
  if (sessions[id]?.deleted === undefined) return false;
  const all = [id, ...Object.keys(sessions).filter((one) => sessions[one]?.lead === id)];
  if (!existsSync(trash(home, id)) && !existsSync(join(home.sessions, id))) return false;
  keepSessions(home, Object.fromEntries(all.map((one) => [one, { deleted: null, lead: null }])));
  for (const one of all) move(home, one, false);
  return true;
}

/** Finishes what a stop cut short: a folder where the file says it is not. */
export function settleShelf(home: Home): void {
  const { sessions } = readShelf(home);
  for (const [id, kept] of Object.entries(sessions)) if (kept.deleted !== undefined && existsSync(join(home.sessions, id))) move(home, id, true);
  const aside = join(home.root, 'trash');
  for (const id of existsSync(aside) ? readdirSync(aside) : []) if (sessions[id]?.deleted === undefined) move(home, id, false);
}

/** Removes for good the sessions moved aside thirty days ago or more; gives which. */
export function purge(home: Home, now: Date): string[] {
  const { sessions } = readShelf(home);
  const gone = Object.keys(sessions)
    .filter((id) => sessions[id]?.deleted !== undefined && now.getTime() - Date.parse(sessions[id].deleted) >= TRASH_DAYS * 86_400_000)
    .sort();
  if (gone.length === 0) return [];
  for (const id of gone) {
    try {
      rmSync(trash(home, id), { recursive: true, force: true });
    } catch {
      // Open in another program (Windows), or not to be removed: it is still there, seen below.
    }
  }
  // Its entry goes with it, whole; one still in the way (its folder could not be moved or removed yet) waits for another night.
  const left = gone.filter((id) => !existsSync(trash(home, id)) && !existsSync(join(home.sessions, id)));
  const shelf = readShelf(home);
  write(home, { ...shelf, sessions: Object.fromEntries(Object.entries(shelf.sessions).filter(([id]) => !left.includes(id))) });
  return left;
}
