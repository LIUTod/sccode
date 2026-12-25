/** What a model service counted of a question, in tokens, and sums of it. What a service did not say stays unsaid: unknown is not none. */

import type { FailureKind } from './facts.ts';

export interface Used {
  readonly in?: number;
  readonly out?: number;
  readonly cacheRead?: number;
  readonly cacheWrite?: number;
}

/**
 * The same question asked before and not answered: how many times, the time that took (the waits between included), why
 * the last one was not, and what they used, as far as their service said. That is paid for too, and says nothing of how
 * large the conversation is.
 */
export interface AskedBefore extends Used {
  readonly tries: number;
  readonly ms: number;
  readonly why: FailureKind;
}

const COUNTS = ['in', 'out', 'cacheRead', 'cacheWrite'] as const;

/** Two of them as one. */
export const bothUsed = (one: Used, two: Used = {}): Used => Object.fromEntries(COUNTS.flatMap((count) => (one[count] === undefined && two[count] === undefined ? [] : [[count, (one[count] ?? 0) + (two[count] ?? 0)]])));

/** All that was paid for an answer: its own, and what the same question used before it. */
export const paidFor = (cost: Used & { readonly before?: Used }): Used => bothUsed(cost, cost.before);

/** The same in one number. */
export const tokensOf = (cost: Used & { readonly before?: Used }): number => {
  const all = paidFor(cost);
  return COUNTS.reduce((sum, count) => sum + (all[count] ?? 0), 0);
};
