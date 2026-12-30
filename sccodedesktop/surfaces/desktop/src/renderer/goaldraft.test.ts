import { describe, expect, it } from 'vitest';

import type { TurnView } from '@sccode/session/transcript';
import { checkIn, goalNews, type Goal } from '@sccode/session/goal';

import { budgetOf, changedIn, draftFrom, goalRounds, NEW_GOAL, over, putBack, setByModel, type GoalDraft } from './goaldraft.ts';
import { backIn, drafted, inMessage, lasting, DRAFT_CHARACTERS, type Draft } from './inputs.ts';

const goal: Goal = { text: 'pass the tests\non all three', budget: { turns: 10, tokens: 200_000 }, state: 'active', from: 3 };

describe('the budget typed for a goal', () => {
  it('starts with ten turns and no other limit', () => {
    expect(NEW_GOAL).toMatchObject({ turns: '10', tokens: '0', minutes: '0' });
    expect(budgetOf(NEW_GOAL)).toEqual({ budget: { turns: 10 } });
  });
  it('a part at 0, or left empty, is no limit, all three may be so; any other is a whole number', () => {
    for (const none of ['0', ' 0 ', '00', '', ' ']) {
      expect(budgetOf({ ...NEW_GOAL, turns: none, minutes: '30' })).toEqual({ budget: { minutes: 30 } });
      expect(budgetOf({ ...NEW_GOAL, turns: none, tokens: none, minutes: none })).toEqual({ budget: {} });
    }
    for (const turns of ['-2', '1.5', 'ten']) expect(budgetOf({ ...NEW_GOAL, turns })).toMatchObject({ why: 'number', unread: ['turns'] });
  });
  it('reads each part as a person writes a number', () => {
    for (const part of ['turns', 'tokens', 'minutes'] as const) for (const typed of ['20万', '20 萬', '200k', '200,000']) expect(budgetOf({ ...NEW_GOAL, [part]: typed })).toEqual({ budget: { turns: 10, [part]: 200_000 } });
  });
  it('takes no million or thousand million for turns and minutes: `30m` may be minutes', () => {
    for (const part of ['turns', 'minutes'] as const) for (const typed of ['30m', '3 M', '2b']) expect(budgetOf({ ...NEW_GOAL, [part]: typed })).toMatchObject({ why: 'number', unread: [part] });
    expect(budgetOf({ ...NEW_GOAL, turns: '1k', tokens: '1.5m', minutes: '1万' })).toEqual({ budget: { turns: 1000, tokens: 1_500_000, minutes: 10_000 } });
  });
  it('names each part that cannot be read, and is no budget with one', () => {
    expect(budgetOf({ ...NEW_GOAL, tokens: '12e' })).toEqual({ budget: { turns: 10 }, why: 'number', unread: ['tokens'] });
    expect(budgetOf({ ...NEW_GOAL, turns: '1e3', minutes: '两小时' })).toMatchObject({ why: 'number', unread: ['turns', 'minutes'] });
  });
  it('is the budget it had, when a goal is changed', () => {
    expect(draftFrom(goal)).toEqual({ turns: '10', tokens: '200000', minutes: '0', check: '', auto: false });
    expect(budgetOf(draftFrom({ ...goal, budget: {} }))).toEqual({ budget: {} });
    expect(draftFrom({ ...goal, before: 'careful' })).toMatchObject({ auto: true });
  });
});

describe('the check written with a goal', () => {
  it('is a command, or none: a new goal has none, nor a draft kept from before there was one', () => {
    const before: GoalDraft = { turns: '10', tokens: '', minutes: '', auto: false };
    expect([NEW_GOAL, { ...NEW_GOAL, check: '  ' }, before].map(({ check }) => checkIn(check))).toEqual([undefined, undefined, undefined]);
    expect(checkIn(' npm test ')).toBe('npm test');
  });
  it('is the one it had, when a goal is changed', () => {
    expect(draftFrom({ ...goal, check: 'npm test', checked: { how: 'failed', times: 1, at: '2026-12-30T08:00:00.000Z' } }).check).toBe('npm test');
  });
});

describe('a goal that is changed in the input', () => {
  const stood: Draft = { text: 'half a sentence', at: [5, 9], quotes: [{ text: 'line 3', turn: 2 }], pastes: [{ key: 'p', text: 'a log' }], mentions: [{ text: '@a.ts', kind: 'file' }], chip: { kind: 'remember', name: '' } };
  const written: Draft = { text: goal.text, chip: { kind: 'goal', name: '', goal: draftFrom(goal) } };
  it('stands there alone; all that stood there is set aside, and comes back whole', () => {
    const now = over(stood, ['server.log'], written);
    expect({ text: now.text, quotes: now.quotes, pastes: now.pastes, mentions: now.mentions, at: now.at }).toEqual({ text: goal.text });
    expect(now.chip?.goal).toEqual({ ...draftFrom(goal), stood: { draft: stood, files: ['server.log'], text: goal.text } });
    expect(putBack(now)).toBe(stood);
    expect(putBack(over({ text: '' }, [], written))).toEqual({ text: '' });
  });
  it('any other draft is as it is', () => {
    expect(putBack(stood)).toBe(stood);
    const fresh: Draft = { text: 'a goal', chip: { kind: 'goal', name: '', goal: NEW_GOAL } };
    expect(putBack(fresh)).toBe(fresh);
  });
  it('not taken, it is there again with what went with it, over what has been written since', () => {
    const sent = { ...over(stood, ['server.log'], written), text: 'pass them', quotes: [{ text: 'the rule' }] };
    const since = { ...stood, text: 'half a sentence, and more' };
    const again = over(since, ['server.log', 'late.log'], sent);
    expect(again).toMatchObject({ text: 'pass them', quotes: [{ text: 'the rule' }] });
    expect(putBack(again)).toBe(since);
  });
  it('a message that was not taken meanwhile waits with what was set aside', () => {
    const now = inMessage(over(stood, ['server.log'], written), (message) => backIn(message, { text: 'fix it', quotes: [{ text: 'line 9' }] }), ['late.log']);
    expect({ text: now.text, quotes: now.quotes, files: now.chip?.goal?.stood?.files }).toEqual({ text: goal.text, files: ['server.log', 'late.log'] });
    expect(putBack(now)).toMatchObject({ text: 'half a sentence\nfix it', quotes: [{ text: 'line 3', turn: 2 }, { text: 'line 9' }] });
  });
  it('its words are changed when they are no longer the ones that came, taken or not', () => {
    const now = over(stood, [], written);
    expect(changedIn(now)).toBe('');
    expect(changedIn({ ...now, text: ` ${goal.text}\n` })).toBe('');
    expect(changedIn({ ...now, text: 'pass them ' })).toBe('pass them');
    expect(changedIn(over({ text: 'later' }, [], { ...now, text: 'pass them' }))).toBe('pass them');
    expect(changedIn(stood)).toBe('');
  });
  it('is kept with it past a restart, and counted with it', () => {
    const all = drafted({}, 'a', over(stood, [], written));
    expect(putBack((JSON.parse(JSON.stringify(lasting(all))) as Record<string, Draft>)['a']!)).toEqual(stood);
    expect(lasting(drafted({}, 'a', over({ text: '', pastes: [{ key: 'p', text: 'x'.repeat(DRAFT_CHARACTERS) }] }, [], written)))).toEqual({});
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
