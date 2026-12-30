/** What the record alone says of a session's changes, and how the window names a changed file. */

import { documentKind, handedOver, oftenPassing, type DocumentKind } from '@sccode/session/documents';
import type { FileChange } from '@sccode/session/requests/changes';
import { standIn } from '@sccode/session/standinpath';

import { pathThere } from './foldername.ts';
import { folderNames } from './historyrows.ts';
import { scanned } from './scanned.ts';
import type { Line } from './store.ts';

export interface TurnThatChanged {
  /** What it changed will not change any more: it has ended, and the picture taken at its end is in the record. */
  readonly over: boolean;
  /** The files the hands recorded, each once. */
  readonly recorded: readonly string[];
  /** Finished files of it no snapshot shows: outside the project, or ignored in it. */
  readonly made: readonly string[];
}

type Picture = Extract<Line, { kind: 'snapshot' }>;
/** Whether two snapshots show a change: in the project, or in a folder beside it that both have. */
const differ = (a: Picture, b: Picture): boolean => a.tree !== b.tree || (b.also ?? []).some((one) => a.also?.some((had) => had.folder === one.folder && had.tree !== one.tree) === true);

/** What the record says of a turn. Its first snapshot is there before the turn begins, so each is made by whatever names it first. */
interface Said {
  begun: boolean;
  ended: boolean;
  start?: Picture;
  end?: Picture;
  made?: readonly string[];
  readonly recorded: Set<string>;
}
const saidIn = scanned<{ readonly turns: Map<number, Said>; last: number }>(
  () => ({ turns: new Map(), last: 0 }),
  (seen, line) => {
    const turn = (n: number): Said => {
      const its = seen.turns.get(n) ?? { begun: false, ended: false, recorded: new Set() };
      seen.turns.set(n, its);
      return its;
    };
    if (line.kind === 'turn-start') turn((seen.last = line.n)).begun = true;
    else if (line.kind === 'turn-end') turn(seen.last).ended = true;
    else if (line.kind === 'snapshot') turn(line.turn)[line.edge] = line;
    else if (line.kind === 'made') turn(line.turn).made = line.files;
    else if (line.kind === 'result') for (const { path } of line.changed ?? []) turn(seen.last).recorded.add(path);
  },
);

const known = new WeakMap<readonly Line[], { readonly running: boolean; readonly turns: ReadonlyMap<number, TurnThatChanged> }>();

/** The turns that changed files, whoever did: those whose two snapshots differ, those in which a hand recorded a change, those that made a finished file elsewhere. */
export function turnsThatChanged(lines: readonly Line[], running: boolean): ReadonlyMap<number, TurnThatChanged> {
  const had = known.get(lines);
  if (had?.running === running) return had.turns;
  const { turns, last } = saidIn(lines);
  const found = new Map<number, TurnThatChanged>();
  for (const [n, { begun, ended, start, end, made, recorded }] of turns) {
    const seen = start !== undefined && end !== undefined;
    if (!begun || (!(seen && differ(start, end)) && recorded.size === 0 && made === undefined)) continue;
    found.set(n, { over: ended && (seen || !running || n !== last), recorded: [...recorded], made: made ?? [] });
  }
  known.set(lines, { running, turns: found });
  return found;
}

/** A path inside its project, with `/`; one outside of it as it is. */
export function within(path: string, project: string): string {
  // In a project on a server a path is the one there, whichever of the two it is given by.
  const [its, root] = [pathThere(path), pathThere(project).replace(/[\\/]+$/, '')];
  if (project === '' || !its.startsWith(root) || !/[\\/]/.test(its[root.length] ?? '') || (root === '' && its === path)) return its;
  return its.slice(root.length + 1).replaceAll('\\', '/');
}

/** For showing only: a path in a folder worked in beside the project by that folder's name, `api/src/a.ts`; any other as it is. */
export function besideName(path: string, folders: readonly string[]): string {
  for (const folder of folders.toSorted((a, b) => b.length - a.length)) {
    const inside = within(path, folder);
    if (inside !== pathThere(path)) return `${folderNames(folders).get(folder)!}/${inside}`;
  }
  return path;
}

/** Where a file of instructions a session was told is opened: the person's own (`mine`) in the settings, one of the project among its files, one beside it in the system's folder; one there beside a project on a server is only named. */
export function instructionsAt(path: string, project: string, mine: string | undefined): 'settings' | 'project' | 'beside' | 'server' {
  if (path === mine) return 'settings';
  return within(path, project) !== pathThere(path) ? 'project' : standIn(project) === undefined ? 'beside' : 'server';
}

export function namesIn(path: string): { readonly folder: string; readonly name: string } {
  const at = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\')) + 1;
  return { folder: path.slice(0, at), name: path.slice(at) };
}

const content = (ref: string): string => ref.replace(/\+(?:x|link)$/, '');

/** What happened to the file, beyond its lines changing. */
export function kindOf(file: Pick<FileChange, 'path' | 'from' | 'before' | 'after'>): 'new' | 'gone' | 'renamed' | 'mode' | undefined {
  if (file.before === undefined) return 'new';
  if (file.after === undefined) return 'gone';
  if (file.from !== undefined) return 'renamed';
  return file.before !== file.after && content(file.before) === content(file.after) ? 'mode' : undefined;
}

/** A finished file a turn left: opened in its own program, not read as a change. */
export interface Finished {
  /** Within the project, or the whole path of one elsewhere. */
  readonly path: string;
  readonly kind: DocumentKind;
  /** Its change, where the changes show it. */
  readonly change?: FileChange;
}

/** The finished files among a turn's changes and those it `made` where no snapshot looks; `rest`: what is read as a change. */
export function finishedIn(files: readonly FileChange[], made: readonly string[], project: string): { readonly docs: readonly Finished[]; readonly rest: readonly FileChange[] } {
  const docs = new Map<string, Finished>();
  const rest: FileChange[] = [];
  const add = (path: string, change?: FileChange): void => {
    const kind = documentKind(path);
    if (kind !== undefined) docs.set(path, { path, kind, ...(change === undefined ? {} : { change }) });
  };
  for (const file of files) {
    const path = within(file.path, project);
    const what = kindOf(file);
    if (what !== 'gone' && handedOver(path, { fresh: what === 'new', outside: isWhole(path) })) add(path, file);
    else rest.push(file);
  }
  for (const file of made) if (!docs.has(within(file, project))) add(within(file, project));
  // Those put outside the project were asked for there: first.
  const later = (doc: Finished): number => Number(oftenPassing(doc.path)) * 2 + Number(!isWhole(doc.path));
  return { docs: [...docs.values()].sort((a, b) => later(a) - later(b)), rest };
}
const isWhole = (path: string): boolean => /^(?:[\\/]|[A-Za-z]:[\\/])/.test(path);

/** Lines added and removed as shares of the bar, in percent; what there is at all takes at least a visible part. */
export function shareOf(added: number, removed: number): { readonly added: number; readonly removed: number } {
  if (added + removed === 0) return { added: 0, removed: 0 };
  if (added === 0 || removed === 0) return { added: added === 0 ? 0 : 100, removed: removed === 0 ? 0 : 100 };
  const share = Math.max(8, Math.min(92, Math.round((added / (added + removed)) * 100)));
  return { added: share, removed: 100 - share };
}

/** Turn numbers as they are written, runs of them together: 2, 4–6, 9. */
export function ofTurns(turns: readonly number[], between: string): string {
  const runs: [number, number][] = [];
  for (const turn of [...turns].sort((a, b) => a - b)) {
    const last = runs.at(-1);
    if (last !== undefined && turn === last[1] + 1) last[1] = turn;
    else runs.push([turn, turn]);
  }
  return runs.map(([from, to]) => (from === to ? String(from) : `${String(from)}–${String(to)}`)).join(between);
}

/** A file named from the repository's top, as the project names it: `web/a.ts` is `a.ts` in `web/`, and `b.ts` is `../b.ts`. */
export const inProject = (path: string, under = ''): string => (path.startsWith(under) ? path.slice(under.length) : `${under.replace(/[^/]+/g, '..')}${path}`);
