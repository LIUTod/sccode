/**
 * A goal being written in the input: its budget as it is typed, kept with the draft's mark (`slash.ts`), and the turns
 * a goal has had, for its small window; and whose words it is in. Pure.
 */

import type { Goal, GoalBudget } from '@sccode/session/goal';
import { plainLine } from '@sccode/session/titles';
import type { Item, TurnView } from '@sccode/session/transcript';
import { meant } from '@sccode/session/words';

import type { Draft } from './inputs.ts';
import { amountOf } from './taskrows.ts';

export interface GoalDraft {
  /** As typed; 0, or empty: no limit of its own. */
  readonly turns: string;
  readonly tokens: string;
  readonly minutes: string;
  /** A command that passes when the goal is reached, as typed; empty, or not in a draft kept from before there was one: the Agent says when it is. */
  readonly check?: string;
  /** Worked on in 自动 where the session asks each time. */
  readonly auto: boolean;
  /** A goal that is there already is changed, not another set: what stood in the input when its words came into it, and which files, is no part of it, and is back once it is saved or left. `text`: those words, as they came. */
  readonly stood?: { readonly draft: Draft; readonly files: readonly string[]; readonly text: string };
}

/** The turns the strip has a square for. */
export const MOST_SQUARES = 20;

export const NEW_GOAL: GoalDraft = { turns: '10', tokens: '0', minutes: '0', check: '', auto: false };
export const draftFrom = ({ budget, before, check = '' }: Goal): GoalDraft => ({ turns: String(budget.turns ?? 0), tokens: String(budget.tokens ?? 0), minutes: String(budget.minutes ?? 0), check, auto: before === 'careful' });
/** Nothing, or 0: no limit. */
export const isNone = (typed: string): boolean => /^0*$/.test(typed.trim());

/** A goal being changed (`written`, its draft) over what stands in the input now, which is set aside whole: words, mark, quotes, pastes, names, the caret, and the files by their keys. */
export const over = (now: Draft, files: readonly string[], written: Draft): Draft => ({ ...written, chip: { kind: 'goal', name: '', goal: { ...(written.chip?.goal ?? NEW_GOAL), stood: { draft: now, files, text: written.chip?.goal?.stood?.text ?? written.text } } } });
/** What stood in the input before a goal's words, once it is saved or left; any other draft as it is. */
export const putBack = (now: Draft): Draft => now.chip?.goal?.stood?.draft ?? now;
/** The words of a goal being changed, where they are no longer those that came; else none. */
export const changedIn = ({ text, chip }: Draft): string => (chip?.goal?.stood === undefined || text.trim() === chip.goal.stood.text.trim() ? '' : text.trim());

const PARTS = ['turns', 'tokens', 'minutes'] as const;
/** A part of the budget as typed: turns and minutes take no `m` or `b`, units of tokens (`30m` there may be half an hour). */
export const partOf = (part: (typeof PARTS)[number], typed: string): number | undefined => (part !== 'tokens' && /[mb]\s*$/i.test(typed) ? undefined : amountOf(typed));

/** The budget as typed, its limits alone, each read as a person writes a number (`taskrows.ts`); `why`: what keeps it from being one; `unread`: the parts that are no whole number, which are not in it. */
export function budgetOf(draft: GoalDraft): { readonly budget: GoalBudget; readonly why?: 'number'; readonly unread?: readonly (typeof PARTS)[number][] } {
  const given = PARTS.filter((part) => !isNone(draft[part])).map((part) => [part, partOf(part, draft[part])] as const);
  const budget: GoalBudget = Object.fromEntries(given.filter(([, amount]) => amount !== undefined));
  const unread = given.flatMap(([part, amount]) => (amount === undefined ? [part] : []));
  return unread.length > 0 ? { budget, why: 'number', unread } : { budget };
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
