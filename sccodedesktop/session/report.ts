/**
 * What happened while the person was away: from
 * one session's record, the turns that ran since a moment — how each ended, what it changed, and what it was refused
 * because no one could be asked, which now waits on the person. Derived from the record alone, like every view.
 */

import type { Line, TurnLeft } from '@sccode/home/format';

import { capped } from './allowance.ts';
import { transcript, type CallView } from './transcript.ts';

export interface Refusal {
  readonly turn: number;
  readonly call: string;
  readonly tool: string;
  readonly args: unknown;
  /** Why it needed a yes. */
  readonly why: string;
}

export interface AwayTurn {
  readonly n: number;
  readonly by: string;
  readonly state: string;
  /** Done, and its last answer was no end: what it left undone. */
  readonly left?: TurnLeft;
  readonly started: string;
  readonly ended?: string;
  readonly error?: string;
  readonly changed: number;
  /** The day's limit for all scheduled tasks ended it, not its own budget. */
  readonly capped?: true;
}

export interface Away {
  readonly turns: readonly AwayTurn[];
  /** What needed the person's yes and was refused because no one could be asked: now theirs to decide. */
  readonly refused: readonly Refusal[];
  /** A turn still running. */
  readonly running: boolean;
}

export function whileAway(lines: readonly Line[], since: string): Away {
  const view = transcript(lines);
  const turns: AwayTurn[] = [];
  const refused: Refusal[] = [];
  const visit = (turn: number, call: CallView): void => {
    if (call.gate?.allow === false && call.gate.rule === 'no-one-to-ask') {
      refused.push({ turn, call: call.id, tool: call.tool, args: call.args, why: (call.gate.note ?? '').replace(/^Needs the person's yes, and no one can be asked now: /, '') });
    }
    for (const nested of call.nested) visit(turn, nested);
  };
  for (const turn of view.turns) {
    // Ended since the moment, or still running whenever it began.
    if (turn.ended !== undefined && turn.ended < since) continue;
    turns.push({ n: turn.n, by: turn.by, state: turn.state, ...(turn.left === undefined ? {} : { left: turn.left }), started: turn.started, ...(turn.ended === undefined ? {} : { ended: turn.ended }), ...(turn.error === undefined ? {} : { error: turn.error }), changed: turn.changed.length, ...(capped(turn) ? { capped: true } : {}) });
    for (const item of turn.items) if (item.kind === 'work') for (const call of item.calls) visit(turn.n, call);
  }
  return { turns, refused, running: view.turns.at(-1)?.state === 'running' };
}
