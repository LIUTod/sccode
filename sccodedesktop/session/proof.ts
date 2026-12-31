/**
 * How a skill did when earlier tasks were done again without it and with it, by what the skill holds: another version
 * is another skill to it. The tree and the judging of skills (`tree.ts`, `aside.ts`) ask here what the redo
 * (`growth.redo`) came to, and nowhere else.
 */

import type { Home } from '@sccode/home/store';

import { fingerprintOf, redone } from './redo.ts';
import type { LimbProof } from './requests/learning.ts';

/** `worse`: when a task last went so with it, which is not when it was last tried (`at`). */
export type Redone = Omit<Extract<LimbProof, { readonly how: 'redone' }>, 'how'> & { readonly worse?: string };

/** What a skill's folder holds, as one mark; undefined when it cannot be read, or holds more than a skill does. */
export function markOf(folder: string): string | undefined {
  try {
    return fingerprintOf(folder) || undefined;
  } catch {
    return undefined;
  }
}

/** What came of the tasks one version was tried on: worse in one of them is worse, better in one and worse in none is better. */
export function proofBy(home: Home, mark: string): Redone | undefined {
  const all = redone(home, mark);
  const last = all.at(-1);
  if (last === undefined) return undefined;
  const came = all.map((one) => one.task.came);
  const worse = all.findLast((one) => one.task.came === 'worse')?.at;
  return { at: last.at, tasks: all.map((one) => one.task), came: worse !== undefined ? 'worse' : came.includes('better') ? 'better' : 'same', ...(worse === undefined ? {} : { worse }) };
}

/** The same for a skill's folder as it is now. */
export type ProofOf = (home: Home, folder: string) => Redone | undefined;
export const proofOf: ProofOf = (home, folder) => {
  const mark = markOf(folder);
  return mark === undefined ? undefined : proofBy(home, mark);
};
