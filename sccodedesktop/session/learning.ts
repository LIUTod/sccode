/**
 * Learning by itself: its switches.
 */

import { readSettings, type Home } from '@sccode/home/store';

/**
 * Tokens it may spend in a day of the person's, without a number of theirs. A turn of work takes some twenty to sixty
 * thousand; a way tried on two earlier tasks, each done twice without it and twice with it, is eight of them. So this
 * is one way looked into and tried, a day. A first number: what a redo really takes is still to be measured.
 */
export const DAY_TOKENS = 400_000;

export interface LearningSettings {
  /** It begins by itself. */
  readonly on: boolean;
  /** It may look at pages of the web. */
  readonly web: boolean;
  readonly cap: number;
}

/** The switches as they stand. While the settings cannot be read, nothing is begun: the person may have turned it off. */
export function learningSettings(home: Home): LearningSettings {
  try {
    const { learning } = readSettings(home);
    return { on: learning?.on !== false, web: learning?.web === true, cap: learning?.cap ?? DAY_TOKENS };
  } catch {
    return { on: false, web: false, cap: DAY_TOKENS };
  }
}
