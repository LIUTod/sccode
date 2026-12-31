/**
 * How a skill did when earlier tasks were done again without it and with it, by what the skill holds: another version
 * is another skill to it. The place where the redo (`growth.redo`) is joined: the tree and the judging of skills
 * (`tree.ts`, `aside.ts`) ask here, and nowhere else.
 */

import type { Home } from '@sccode/home/store';

import type { LimbProof, RedoneTask } from './requests/learning.ts';

// The two names of the redo, until it is there: `import { fingerprintOf, redone } from './redo.ts'` takes their place.
const fingerprintOf = (_folder: string): string => '';
const redone = (_home: Home, _fingerprint: string): readonly { readonly at: string; readonly task: RedoneTask }[] => [];

export type Redone = Omit<Extract<LimbProof, { readonly how: 'redone' }>, 'how'>;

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
  return { at: last.at, tasks: all.map((one) => one.task), came: came.includes('worse') ? 'worse' : came.includes('better') ? 'better' : 'same' };
}

/** The same for a skill's folder as it is now. */
export type ProofOf = (home: Home, folder: string) => Redone | undefined;
export const proofOf: ProofOf = (home, folder) => {
  const mark = markOf(folder);
  return mark === undefined ? undefined : proofBy(home, mark);
};
