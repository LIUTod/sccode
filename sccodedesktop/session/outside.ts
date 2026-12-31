/**
 * What happened between two of a session's turns that the model cannot see, told before its next question: that the
 * person ended the last one; and what changed in the project, whoever did it, in another program or with a command that
 * was still at work: the files it knows from the turn before may read differently by now. That is from the snapshots
 * taken as one turn ended and the next began. What the person changed in sccode is told on its own (`byhand.ts`,
 * `takeback.ts`), and so is an undo.
 */

import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path';

import { real } from '@sccode/hands';
import type { Line } from '@sccode/home/format';

import { takenIn, type Snapshots, type Taken } from './snapshot.ts';
import { lastTold } from './undo.ts';

const MOST_TOLD = 20;

const STOPPED = 'The person stopped your last turn before it was done.';
/** Of a member's: its lead can stop it as well, and the record says of either that it was stopped. */
const HALTED = 'Your last turn was stopped before it was done.';

/** What the model is told once, with the first question of a turn: that the one it goes on from ended by the person's hand. The words before and after it say nothing of that. */
export function stoppedNews(lines: readonly Line[]): string | undefined {
  const now = lines.findLast((line) => line.kind === 'turn-start');
  // One that carries on a turn cut off is told how that one ended.
  if (now?.kind !== 'turn-start' || now.continues !== undefined || now.again !== undefined) return undefined;
  const last = lines.findLast((line) => line.kind === 'turn-end' && line.n === now.after);
  if (last?.kind !== 'turn-end' || last.reason !== 'stopped' || last.by === 'app') return undefined;
  const said = now.by === 'lead' ? HALTED : STOPPED;
  return (lastTold(lines, said) ?? -1) > now.line ? undefined : said;
}

export interface Between {
  /** The project's files as the last turn left them. */
  readonly from: Taken;
  /** Changed in sccode since: told already. */
  readonly known: ReadonlySet<string>;
}

/** Where to look from, in a record as it stands while no turn runs; undefined when the last turn has no snapshot, or was undone. */
export function sinceLast(lines: readonly Line[]): Between | undefined {
  const known = new Set<string>();
  for (const line of lines.toReversed()) {
    if (line.kind === 'edit' || line.kind === 'restore') for (const { path } of line.changed) known.add(path);
    if (line.kind === 'undo' || line.kind === 'turn-end') return undefined;
    if (line.kind === 'snapshot') return line.edge === 'end' ? { from: takenIn(line), known } : undefined;
  }
  return undefined;
}

/** The files changed from there to `to`, as the model is told of them. */
export async function changedBetween({ from, known }: Between, to: Taken, snapshots: Pick<Snapshots, 'changes'>): Promise<readonly string[]> {
  if (from.tree === to.tree && JSON.stringify(from.also) === JSON.stringify(to.also)) return [];
  const files = await snapshots.changes(from, to);
  return files.filter(({ path }) => !known.has(path)).map(({ path, before, after }) => `${path}${after === undefined ? ' (removed)' : before === undefined ? ' (new)' : ''}`);
}

export function outsideNews(files: readonly string[], project: string): string {
  const named = files.slice(0, MOST_TOLD).map((file) => {
    // Either may be named by way of a link: the same folder all the same.
    const inside = relative(real(project), join(real(dirname(file)), basename(file)));
    return inside.startsWith('..') || isAbsolute(inside) ? file : inside.split(sep).join('/');
  });
  return `Changed in the project since your last turn ended: ${named.join(', ')}${files.length > MOST_TOLD ? `, and ${String(files.length - MOST_TOLD)} more` : ''}.`;
}
