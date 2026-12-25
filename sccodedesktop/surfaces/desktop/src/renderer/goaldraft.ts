/**
 * A goal being written in the input: its budget as it is typed, kept with the draft's mark (`slash.ts`), and the turns
 * a goal has had, for its small window; and whose words it is in. Pure.
 */

import { badBudget, type Goal, type GoalBudget } from '@sccode/session/goal';
import { plainLine } from '@sccode/session/titles';
import type { Item, TurnView } from '@sccode/session/transcript';
import { meant } from '@sccode/session/words';

export interface GoalDraft {
  /** As typed; empty: no limit of its own. */
  readonly turns: string;
  readonly tokens: string;
  readonly minutes: string;
  /** Worked on in 自动 where the session asks each time. */
  readonly auto: boolean;
  /** A goal that is there already is changed, not another set. */
  readonly changes?: true;
  /** What stood in the input when the goal's own words came into it: back once they are gone. */
  readonly was?: string;
}

/** The turns the strip has a square for. */
export const MOST_SQUARES = 20;

export const NEW_GOAL: GoalDraft = { turns: '10', tokens: '', minutes: '', auto: false };
export const draftFrom = ({ budget, before }: Goal, was: string): GoalDraft => ({ turns: String(budget.turns ?? ''), tokens: String(budget.tokens ?? ''), minutes: String(budget.minutes ?? ''), auto: before === 'careful', changes: true, ...(was.trim() === '' ? {} : { was }) });

/** The budget as typed; `why`: what keeps it from being one. */
export function budgetOf({ turns, tokens, minutes }: GoalDraft): { readonly budget: GoalBudget; readonly why?: 'none' | 'number' } {
  const budget = Object.fromEntries(Object.entries({ turns, tokens, minutes }).flatMap(([part, typed]) => (typed.trim() === '' ? [] : [[part, Number(typed)]]))) as GoalBudget;
  if (badBudget(budget) === undefined) return { budget };
  return { budget, why: Object.keys(budget).length === 0 ? 'none' : 'number' };
}

/** The goal the model set in one of these turns, in its words: `text` is one of them. The person's own is in no step. */
export const setByModel = (turns: readonly TurnView[], text: string): boolean =>
  turns.some((turn) => turn.items.some((item) => item.kind === 'work' && item.calls.flatMap((call) => [...meant(call), ...call.nested]).some(({ tool, args }) => tool === 'goal.set' && String((args as { goal?: unknown } | null)?.goal).trim() === text)));

/** What came of a turn, as full as its square: words alone, steps, files changed; it failed; or it is at work. */
export type GoalCame = 'said' | 'ran' | 'did' | 'bad' | 'live';

export interface GoalRound {
  readonly key: string;
  /** Which turn of the goal, and of the session. */
  readonly n: number;
  readonly turn: number;
  readonly came: GoalCame;
  /** What it ended with, or is saying; empty before any words. */
  readonly words: string;
  readonly files: number;
  readonly started: string;
  readonly ended: string | undefined;
}

type Words = Extract<Item, { kind: 'words' }>;
const textOf = ({ parts }: Words): string => parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');

/** The turns of the goal, the first of them first: those the host says are its own (`its`). What the person said in between counts as well. */
export const goalRounds = (turns: readonly TurnView[], its: readonly number[]): readonly GoalRound[] =>
  its.flatMap((of, at) => {
    const turn = turns.find((one) => one.n === of);
    if (turn === undefined) return [];
    const last = turn.items.findLast((item): item is Words => item.kind === 'words' && item.who === 'agent' && textOf(item).trim() !== '');
    return {
      key: String(of),
      n: at + 1,
      turn: of,
      came: turn.state === 'running' ? 'live' : turn.state === 'failed' ? 'bad' : turn.changed.length > 0 ? 'did' : turn.steps > 0 ? 'ran' : 'said',
      words: last === undefined ? '' : plainLine(textOf(last), 160),
      files: turn.changed.length,
      started: turn.started,
      ended: turn.ended,
    };
  });
