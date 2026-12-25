/**
 * Words said to a session on their way into its record: those that join a turn wait for its next question, and those
 * that begin one for the picture of the project taken first. They are shown meanwhile, so that no one takes them for
 * lost; the session and the window work out the same way which of them the record has. Pure.
 */

import type { Line, Part } from '@sccode/home/format';

export interface Spoken {
  /** As the record will have them. */
  readonly parts: readonly Part[];
  readonly who: 'person' | 'lead';
  /** When they were said, no two of a session's at one moment; the record keeps it of words that joined a turn (`typedAt`). */
  readonly at: string;
  /** They join the turn at work, before its next question; otherwise they begin one. */
  readonly joins: boolean;
  /** Of those that join: what they wait for, the model to have written its answer, or a step to end. Absent: nothing, they go with the question asked next. */
  readonly waits?: 'answer' | 'step';
}

/** Those still on their way once the record has this line; the same list when it is none of them. */
export function spokenAfter(spoken: readonly Spoken[], line: Line): readonly Spoken[] {
  if (line.kind !== 'said' || line.who === 'agent' || line.who === 'app') return spoken;
  const { typedAt } = line;
  const at = spoken.findIndex((one) => (typedAt === undefined ? !one.joins : one.at === typedAt));
  return at < 0 ? spoken : spoken.toSpliced(at, 1);
}
