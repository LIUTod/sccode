/**
 * The list of what a task takes: kept by the model where the person sees it, whole each time.
 * It is for the person to see how far the work is. Nothing is made of it: the program does not check it, does not
 * remind the model of it, and ends no turn by it. It lives in the record like any call, so it goes and comes back
 * with its turn. Read by faces too: no Node modules here.
 */

import type { Hand, HandResult } from '@sccode/kernel';

import type { Transcript } from './transcript.ts';

export const TODO_STATES = ['todo', 'doing', 'done'] as const;
export interface TodoItem {
  readonly text: string;
  readonly state: (typeof TODO_STATES)[number];
}
/** What models write for a state from the lists they know elsewhere, also after they were told these. */
const MEANT: Readonly<Record<string, TodoItem['state']>> = { todo: 'todo', doing: 'doing', done: 'done', pending: 'todo', not_started: 'todo', in_progress: 'doing', completed: 'done', complete: 'done' };
const MOST_ITEMS = 40;
const TEXT_CHARACTERS = 200;

/** The items a call gave, or undefined when they are not a list of items. */
export function itemsOf(args: unknown): TodoItem[] | undefined {
  const items = (args as { items?: unknown } | null | undefined)?.items;
  if (!Array.isArray(items) || items.length > MOST_ITEMS) return undefined;
  const read = items.flatMap((item: { readonly text?: unknown; readonly state?: unknown } | null): TodoItem[] => {
    const text = typeof item?.text === 'string' ? item.text.trim() : '';
    const state = typeof item?.state === 'string' && Object.hasOwn(MEANT, item.state) ? MEANT[item.state] : undefined;
    return text === '' || state === undefined ? [] : [{ text: text.length > TEXT_CHARACTERS ? `${text.slice(0, TEXT_CHARACTERS - 1)}…` : text, state }];
  });
  return read.length === items.length ? read : undefined;
}

export const todoHand: Hand = {
  name: 'todo',
  description: 'The steps of a task that takes several, shown to the person, so they see how far it is. Give the whole list each time.',
  parameters: {
    type: 'object',
    properties: { items: { type: 'array', items: { type: 'object', properties: { text: { type: 'string' }, state: { type: 'string', enum: [...TODO_STATES] } }, required: ['text', 'state'] } } },
    required: ['items'],
    additionalProperties: false,
  },
  concurrent: false,
  async run(raw): Promise<HandResult> {
    const items = itemsOf(raw);
    if (items === undefined) return { ok: false, text: `Not shown: give up to ${String(MOST_ITEMS)} items, each a text and a state: ${TODO_STATES.slice(0, -1).join(', ')} or ${TODO_STATES.at(-1)!}.` };
    return { ok: true, text: `Shown: ${String(items.filter((item) => item.state === 'done').length)} of ${String(items.length)} done.` };
  },
};

export interface Todo {
  readonly items: readonly TodoItem[];
  readonly done: number;
  /** The turn it was last given in. */
  readonly turn: number;
}

/** The list last given in a turn; undefined when none was. Asked of every turn of a session without one, at each step of it. */
function lastIn(turn: Transcript['turns'][number]): readonly TodoItem[] | undefined {
  for (let n = turn.items.length - 1; n >= 0; n -= 1) {
    const item = turn.items[n]!;
    const call = item.kind === 'work' ? item.calls.findLast((one) => one.tool === 'todo' && one.result?.ok !== false && itemsOf(one.args) !== undefined) : undefined;
    if (call !== undefined) return itemsOf(call.args);
  }
  return undefined;
}

/**
 * The list as it stands on the branch shown: the last one given. One with work left stays through later turns; one
 * all done is shown to the end of its turn's stay and goes when the next turn begins; an empty one takes it away.
 */
export function todoIn(view: Transcript): Todo | undefined {
  for (let at = view.turns.length - 1; at >= 0; at -= 1) {
    const turn = view.turns[at]!;
    const items = lastIn(turn);
    if (items === undefined) continue;
    const done = items.filter((item) => item.state === 'done').length;
    return items.length === 0 || (done === items.length && turn !== view.turns.at(-1)) ? undefined : { items, done, turn: turn.n };
  }
  return undefined;
}
