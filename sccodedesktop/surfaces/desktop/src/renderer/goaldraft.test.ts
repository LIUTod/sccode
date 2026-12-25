import { describe, expect, it } from 'vitest';

import type { TurnView } from '@sccode/session/transcript';
import { goalNews, type Goal } from '@sccode/session/goal';

import { budgetOf, draftFrom, goalRounds, NEW_GOAL, setByModel } from './goaldraft.ts';

const goal: Goal = { text: 'pass the tests\non all three', budget: { turns: 10, tokens: 200_000 }, state: 'active', from: 3 };

describe('the budget typed for a goal', () => {
  it('starts with ten turns and no other limit', () => {
    expect(budgetOf(NEW_GOAL)).toEqual({ budget: { turns: 10 } });
  });
  it('needs one part at least, each a whole number above zero', () => {
    expect(budgetOf({ ...NEW_GOAL, turns: ' ' }).why).toBe('none');
    expect(budgetOf({ ...NEW_GOAL, turns: '', minutes: '30' })).toEqual({ budget: { minutes: 30 } });
    for (const turns of ['0', '-2', '1.5', 'ten']) expect(budgetOf({ ...NEW_GOAL, turns }).why).toBe('number');
  });
  it('reads each part as a person writes a number', () => {
    for (const part of ['turns', 'tokens', 'minutes'] as const) for (const typed of ['20万', '20 萬', '200k', '200,000']) expect(budgetOf({ ...NEW_GOAL, [part]: typed })).toEqual({ budget: { turns: 10, [part]: 200_000 } });
  });
  it('names each part that cannot be read, and is no budget with one', () => {
    expect(budgetOf({ ...NEW_GOAL, tokens: '12e' })).toEqual({ budget: { turns: 10 }, why: 'number', unread: ['tokens'] });
    expect(budgetOf({ ...NEW_GOAL, turns: '1e3', minutes: '两小时' })).toMatchObject({ why: 'number', unread: ['turns', 'minutes'] });
  });
  it('is the budget it had, when a goal is changed', () => {
    expect(draftFrom(goal, '')).toEqual({ turns: '10', tokens: '200000', minutes: '', auto: false, changes: true });
    expect(draftFrom({ ...goal, before: 'careful' }, 'half a sentence')).toMatchObject({ auto: true, was: 'half a sentence' });
  });
});

let made = 0;
const turn = (began: string | undefined, more: Partial<TurnView> & { readonly says?: string } = {}): TurnView => {
  made += 1;
  const { says, ...rest } = more;
  const words = (who: 'app' | 'person' | 'agent', text: string): unknown => ({ kind: 'words', who, parts: [{ type: 'text', text }], at: '2026-11-01T08:00:00.000Z' });
  return { n: made, after: made - 1, by: 'app', state: 'done', started: '2026-11-01T08:00:00.000Z', ended: '2026-11-01T08:01:00.000Z', items: [began === undefined ? words('person', 'and the docs') : words('app', began), ...(says === undefined ? [] : [words('agent', says)])] as TurnView['items'], steps: 0, tokens: 0, changed: [], ...rest };
};
const news = (turns: number, of = goal): string => goalNews(of, { turns, minutes: 0, tokens: 0 });

describe('the turns a goal has had', () => {
  const ns = (turns: readonly TurnView[]): readonly number[] => turns.map((one) => one.n);

  it('are the ones the host counts, in their order, what came of each, and what the person said between', () => {
    const turns = [turn(undefined), turn(news(0), { says: '## Two left\n\nof five', steps: 4, changed: ['a.ts', 'b.ts'] }), turn(undefined, { steps: 1 }), turn(news(2), { state: 'running', says: '' }), turn(news(3), { state: 'failed' })];
    const rounds = goalRounds(turns, ns(turns.slice(1)));
    expect(rounds.map(({ n, came, words, files }) => [n, came, words, files])).toEqual([
      [1, 'did', 'Two left of five', 2],
      [2, 'ran', '', 0],
      [3, 'live', '', 0],
      [4, 'bad', '', 0],
    ]);
    expect(rounds.map((one) => one.turn)).toEqual(ns(turns.slice(1)));
  });
  it('are not those that came after its end, nor those before it once its own are taken back', () => {
    const [before, first, second, ...after] = [turn(undefined), turn(news(0)), turn(news(1)), turn(undefined), turn(undefined), turn(undefined)] as const;
    expect(goalRounds([before, first, second, ...after], [first.n, second.n]).map(({ n, turn: at }) => [n, at])).toEqual([[1, first.n], [2, second.n]]);
    expect(goalRounds([before], [])).toEqual([]);
  });
  it('keep their places where one is not there to be shown yet', () => {
    const [first, second] = [turn(news(0)), turn(news(1))];
    expect(goalRounds([second], [first.n, second.n]).map((one) => one.n)).toEqual([2]);
  });
});

describe('whose words a goal is in', () => {
  const call = (tool: string, args: unknown, nested: readonly unknown[] = []): unknown => ({ id: 'c1', tool, args, nested });
  const did = (...calls: unknown[]): TurnView => turn(undefined, { items: [{ kind: 'work', calls, line: 4 }] as unknown as TurnView['items'] });
  it('the model’s, where a step of a turn before set it, by a script too', () => {
    expect(setByModel([did(call('goal.set', { goal: ' Ship it. ', turns: 2 }))], 'Ship it.')).toBe(true);
    expect(setByModel([did(call('shell', { command: 'node x.mjs' }, [call('goal.set', { goal: 'Ship it.', turns: 2 })]))], 'Ship it.')).toBe(true);
  });
  it('the person’s else', () => {
    expect(setByModel([did(call('goal.set', { goal: 'Another.' })), did(call('goal.set', null))], 'Ship it.')).toBe(false);
    expect(setByModel([], 'Ship it.')).toBe(false);
  });
});
