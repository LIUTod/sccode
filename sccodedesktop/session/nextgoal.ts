/**
 * A goal set while a turn runs, until that ends (`goal.ts`). The record holds what is set only between turns: meanwhile
 * the goal is in a file of the session's folder, as the words for after the turn are (`later.ts`), and is still there
 * where sccode stopped in that turn.
 */

import { readFileSync, rmSync, writeFileSync } from 'node:fs';

import { renameOver } from '@sccode/home/store';

import { badBudget, type NextGoal } from './goal.ts';

/** The one that waited when the session was last open; none when there is no such file, or it cannot be read as that. */
export function nextGoalIn(file: string): NextGoal | undefined {
  try {
    const read = JSON.parse(readFileSync(file, 'utf8')) as Partial<NextGoal> | null;
    return typeof read?.text === 'string' && typeof read.budget === 'object' && read.budget !== null && badBudget(read.budget) === undefined ? (read as NextGoal) : undefined;
  } catch {
    return undefined;
  }
}

/** Keeps this one there, or none. */
export function keepNextGoal(file: string, next: NextGoal | undefined): void {
  try {
    if (next === undefined) return rmSync(file, { force: true });
    writeFileSync(`${file}.partial`, `${JSON.stringify(next, null, 2)}\n`);
    renameOver(`${file}.partial`, file);
  } catch {
    // A full disk, or one that cannot be written: it waits here, as long as the program runs.
  }
}
