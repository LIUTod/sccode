/**
 * What is kept of each server beside how it is reached (`derived/servers/<name>.json`): a day of its readings, what
 * happened to it, and what of that the person was told. Only for the window to show: without it, watching goes on.
 */

import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { renameOver, type Home, type ServerReading } from '@sccode/home/store';

/**
 * Something that happened to a server. `over`, `back`: a reading went over its line, and came back under it; `failed`,
 * `well`: a service or container of it; `away`, `again`: it could not be reached, and could again; `unwatched`: sccode
 * did not run, or the computer slept; `patrol`: looked through at its time (`needs`: how much was found); `check`:
 * the agent was given it to look into.
 */
export type ServerNote = { readonly at: string } & (
  | { readonly kind: 'added' }
  | { readonly kind: 'over'; readonly what: ServerReading; readonly line: number }
  | { readonly kind: 'back'; readonly what: ServerReading; readonly line: number; readonly ms: number }
  | { readonly kind: 'failed'; readonly name: string; readonly of: 'service' | 'container' }
  | { readonly kind: 'well'; readonly name: string; readonly of: 'service' | 'container' }
  | { readonly kind: 'away' }
  | { readonly kind: 'again' | 'unwatched'; readonly ms: number }
  | { readonly kind: 'patrol'; readonly needs: number; readonly session?: string }
  | { readonly kind: 'check'; readonly session: string }
);

/** So many parts a day has; the readings of one are kept as their mean. */
export const PARTS = 80;
export const PART_MS = (24 * 3_600_000) / PARTS;
export const MOST_NOTES = 60;

type Sums = Readonly<Record<ServerReading, number>>;
interface Part {
  /** Which it is, counted from the beginning of time. */
  readonly n: number;
  readonly count: number;
  readonly sums: Sums;
}
export interface ServerLog {
  readonly parts: readonly Part[];
  readonly notes: readonly ServerNote[];
  /** When it was read last. */
  readonly last?: string;
  /** Services and containers not well when they were last looked at. */
  readonly ailing: readonly string[];
  /** The day it was last looked through at its time (`2026-12-30`). */
  readonly patrolled?: string;
}
export const NO_LOG: ServerLog = { parts: [], notes: [], ailing: [] };

const READINGS: readonly ServerReading[] = ['cpu', 'memory', 'disk'];
const folder = (home: Home): string => join(home.derived, 'servers');
/** A name may hold what a file's may not (a colon, on Windows). */
const file = (home: Home, name: string): string => join(folder(home), `${encodeURIComponent(name).replaceAll('*', '%2A')}.json`);

/** One more reading, in the part of the day it falls in; those older than a day go. */
export function withReading(log: ServerLog, at: Date, of: Sums): ServerLog {
  const n = Math.floor(at.getTime() / PART_MS);
  const last = log.parts.at(-1);
  const now = last?.n === n ? last : { n, count: 0, sums: { cpu: 0, memory: 0, disk: 0 } };
  const next = { n, count: now.count + 1, sums: { cpu: now.sums.cpu + of.cpu, memory: now.sums.memory + of.memory, disk: now.sums.disk + of.disk } };
  return { ...log, last: at.toISOString(), parts: [...log.parts.filter((one) => one.n < n && one.n > n - PARTS), next] };
}
export const withNote = (log: ServerLog, note: ServerNote): ServerLog => ({ ...log, notes: [note, ...log.notes].slice(0, MOST_NOTES) });

/** The day up to now, a mean for each part of it; null where nothing was read. */
export function dayOf(log: ServerLog, id: ServerReading, now: Date): (number | null)[] {
  const last = Math.floor(now.getTime() / PART_MS);
  const parts = new Map(log.parts.map((one) => [one.n, one]));
  return Array.from({ length: PARTS }, (_, at) => {
    const part = parts.get(last - PARTS + 1 + at);
    return part === undefined ? null : Math.round((part.sums[id] / part.count) * 1000) / 1000;
  });
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
/** What is kept; one that cannot be read begins anew. */
export function readLog(home: Home, name: string): ServerLog {
  try {
    const { parts, notes, last, ailing, patrolled } = JSON.parse(readFileSync(file(home, name), 'utf8')) as Partial<ServerLog>;
    return {
      parts: (parts ?? []).filter((one) => isNumber(one?.n) && isNumber(one.count) && one.count > 0 && READINGS.every((id) => isNumber(one.sums?.[id]))),
      notes: (notes ?? []).filter((one) => typeof one?.kind === 'string' && typeof one.at === 'string'),
      ...(typeof last === 'string' ? { last } : {}),
      ailing: (ailing ?? []).filter((one) => typeof one === 'string'),
      ...(typeof patrolled === 'string' ? { patrolled } : {}),
    };
  } catch {
    return NO_LOG;
  }
}
export function writeLog(home: Home, name: string, log: ServerLog): void {
  try {
    mkdirSync(folder(home), { recursive: true });
    const partial = `${file(home, name)}.${String(process.pid)}.partial`;
    writeFileSync(partial, JSON.stringify(log));
    renameOver(partial, file(home, name));
  } catch {
    // The disk is full, say: what is shown now is in memory, and written with the next change.
  }
}
export const dropLog = (home: Home, name: string): void => {
  if (existsSync(folder(home))) rmSync(file(home, name), { force: true });
};
