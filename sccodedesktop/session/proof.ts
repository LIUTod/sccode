/**
 * How a skill did when earlier tasks were done again without it and with it, by what the skill holds: another version
 * is another skill to it. The place where the redo (`growth.redo`) is joined: it keeps what came of it under these two
 * names, and the tree and the judging of skills (`tree.ts`, `aside.ts`) ask here.
 */

import type { Home } from '@sccode/home/store';

import type { LimbProof } from './requests/learning.ts';

export type Redone = Omit<Extract<LimbProof, { readonly how: 'redone' }>, 'how'>;

/** What a skill's folder holds, as one mark; undefined when it cannot be read. */
export const fingerprintOf = (_folder: string): string | undefined => undefined;
/** What came of doing earlier tasks again with exactly this version; undefined when that was not done. */
export const redone = (_home: Home, _fingerprint: string): Redone | undefined => undefined;

/** Both at once, for a skill's folder as it is now. */
export type ProofOf = (home: Home, folder: string) => Redone | undefined;
export const proofOf: ProofOf = (home, folder) => {
  const mark = fingerprintOf(folder);
  return mark === undefined ? undefined : redone(home, mark);
};
