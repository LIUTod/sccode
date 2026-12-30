/**
 * What was said of a goal and is not in the record yet (`goal.ts`). The record is told of a goal only between turns:
 * said while a turn runs, it is in a file of the session's folder from that moment until the record has it, as the words
 * for after the turn are (`later.ts`), and holds where sccode stopped in that turn. When the turn has ended the record
 * is told once, the last that was said.
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import type { Line } from '@sccode/home/format';
import { removeHeld, renameOver } from '@sccode/home/store';

import { badBudget, goalOf, limitsOf, type Goal, type NextGoal } from './goal.ts';

export interface GoalSaid {
  /** The goal there is, as it is by what was said of it. */
  readonly goal?: Goal;
  readonly by?: 'person' | 'app';
  /** The one that is to take its place when the turn has ended. */
  readonly next?: NextGoal;
}

/** `dir`: the session's folder. */
export const goalFileIn = (dir: string): string => join(dir, 'next-goal.json');

/**
 * What was said when the session was last open and its record does not have; undefined when there is nothing, or it
 * cannot be read as that. Where the record sets a goal after the line the file was written at, it has what the file says:
 * sccode stopped before it could take the file away.
 */
export function goalSaidIn(file: string, record: readonly Line[]): GoalSaid | undefined {
  try {
    const { line, goal: there, by, ...next } = JSON.parse(readFileSync(file, 'utf8')) as Partial<NextGoal> & { readonly line?: unknown; readonly goal?: unknown; readonly by?: unknown };
    if (typeof line === 'number' && record.some((one) => one.line > line && one.kind === 'set' && one.what === 'goal')) return undefined;
    const goal = goalOf(there);
    const follows = typeof next.text === 'string' && typeof next.budget === 'object' && next.budget !== null && badBudget(next.budget) === undefined;
    if (goal === undefined && !follows) return undefined;
    return { ...(goal === undefined ? {} : { goal, by: by === 'app' ? 'app' : 'person' }), ...(follows ? { next: { ...(next as NextGoal), budget: limitsOf(next.budget!) } } : {}) };
  } catch {
    return undefined;
  }
}

/** Keeps that there, or nothing. `line`: the last of the record now. */
export function keepGoalSaid(file: string, { goal, by, next }: GoalSaid, line: number): void {
  try {
    if (goal === undefined && next === undefined) return removeHeld(file);
    writeFileSync(`${file}.partial`, `${JSON.stringify({ ...next, line, ...(goal === undefined ? {} : { goal, by }) }, null, 2)}\n`, { flush: true });
    renameOver(`${file}.partial`, file);
  } catch {
    // A full disk, or one that cannot be written: it is held here, as long as the program runs.
  }
}
