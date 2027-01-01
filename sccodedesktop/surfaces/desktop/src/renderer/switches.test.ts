/** Where the conversation says the model was changed (`switches.ts`). */

import type { Line } from './store.ts';
import { describe, expect, it } from 'vitest';

import { modelAsked, modelName, switchAhead, switchesIn } from './switches.ts';

const lines = (...facts: readonly Record<string, unknown>[]): Line[] => facts.map((fact, at) => ({ at: '2026-12-23T00:00:00.000Z', line: at + 1, ...fact }) as unknown as Line);
const model = (to: string): Record<string, unknown> => ({ kind: 'set', what: 'model', to, by: 'person' });
const begins = (n: number): Record<string, unknown> => ({ kind: 'turn-start', n, after: n - 1, by: 'person' });
const ends = (n: number): Record<string, unknown> => ({ kind: 'turn-end', n, reason: 'done' });

describe('the model changed on the way', () => {
  it('is named as in the settings, not by the id its service gives it', () => {
    expect(modelName('Large 4.1 Flash 1214 (large-flash) thinking=high')).toBe('Large 4.1 Flash 1214');
    expect(modelName('main thinking=high')).toBe('main');
    expect(modelName('main ()')).toBe('main');
    expect(modelName(null)).toBe('');
  });

  it('two set up for one model are two; another set up under the name of the first is told apart by its id', () => {
    expect(switchesIn(lines(model('Large (large)'), begins(1), ends(1), model('Large · Gateway (large)'))).get(1)).toEqual([{ line: 4, from: 'Large', to: 'Large · Gateway' }]);
    const its = lines(model('Large (large-1)'), begins(1), ends(1));
    expect(switchesIn([...its, ...lines(model('Large (large-2)')).map((line) => ({ ...line, line: 4 }))]).get(1)).toEqual([{ line: 4, from: 'large-1', to: 'large-2' }]);
    expect(switchAhead(its, 'Large (large-2)')).toMatchObject({ from: 'large-1', to: 'large-2' });
    // Its id is not known just then: no change is made up.
    for (const now of ['Large ()', 'Large']) expect(switchAhead(its, now), now).toBeUndefined();
  });

  it('chosen before the first turn is no change; after it, it is said where it was made', () => {
    const its = lines(model('main (large-2026)'), model('quick (fast)'), begins(1), ends(1), model('main (large-2026)'), begins(2), ends(2));
    expect([...switchesIn(its)]).toEqual([[1, [{ line: 5, from: 'quick', to: 'main' }]]]);
  });

  it('only the thinking changed: nothing to say', () => {
    expect(switchesIn(lines(model('main (large-2026)'), begins(1), ends(1), model('main (large-2026) thinking=high'))).size).toBe(0);
  });

  it('several tried before the next request are one; back where it began, none', () => {
    const tried = lines(model('a (a1)'), begins(1), ends(1), model('b (b1)'), model('c (c1)'));
    expect(switchesIn(tried).get(1)).toEqual([{ line: 4, from: 'a', to: 'c' }]);
    expect(switchesIn(lines(model('a (a1)'), begins(1), ends(1), model('b (b1)'), model('a (a1)'))).get(1)).toEqual([]);
  });

  it('changed from the model the settings gave, which no `set` names: its words say which it was', () => {
    const its = lines(begins(1), { kind: 'said', who: 'agent', text: 'Hi.', model: 'main (large-2026)' }, ends(1), model('quick (fast)'));
    expect(switchesIn(its).get(1)).toEqual([{ line: 4, from: 'main', to: 'quick' }]);
  });

  it('changed while the session was closed: said after what there is, until the record says it', () => {
    const its = lines(model('a (a1)'), begins(1), ends(1));
    expect(switchAhead(its, 'b (b1) thinking=low')).toEqual({ line: 4, from: 'a', to: 'b', turn: 1 });
    for (const now of ['a (a1)', 'a (a1) thinking=high', '']) expect(switchAhead(its, now), now).toBeUndefined();
    expect(switchAhead(lines(model('a (a1)')), 'b (b1)')).toBeUndefined();
    expect(switchAhead(lines(model('a (a1)'), begins(1), ends(1), model('b (b1)')), 'b (b1)')).toBeUndefined();
  });

  it('the model a turn was asked of: the one set, the one that spoke, or the session\'s own while none was changed', () => {
    expect(modelAsked(lines(model('main (large-2026)'), begins(1), ends(1)), undefined, 'quick (fast)')).toBe('main');
    expect(modelAsked(lines(begins(1), { kind: 'said', who: 'agent', text: 'Hi.', model: 'main (large-2026)' }, ends(1)), undefined, undefined)).toBe('main');
    expect(modelAsked(lines(begins(1), ends(1)), undefined, 'main (large-2026) thinking=high')).toBe('main');
    const later = lines(begins(1), ends(1)).concat({ ...lines(model('quick (fast)'))[0]!, at: '2026-12-24T00:00:00.000Z' });
    expect(modelAsked(later, '2026-12-23T00:00:00.000Z', 'quick (fast)')).toBe('');
    // Changed while it ran: the one its last question went to, not the one of the words before.
    const during = lines(model('main (large-2026)'), begins(1), { kind: 'said', who: 'agent', text: 'Hi.', model: 'main (large-2026)' }, { kind: 'model', asked: 'quick (fast)', finish: 'other' }, ends(1));
    expect(modelAsked(during, undefined, 'quick (fast)')).toBe('quick');
  });

  it('one that waits is no change, until it is taken', () => {
    const next = (to: string | null): Record<string, unknown> => ({ kind: 'set', what: 'model-next', to, by: 'person' });
    const its = lines(model('a (a1)'), begins(1), ends(1), next('b (b1)'));
    expect(switchesIn(its).size).toBe(0);
    expect(switchAhead(its, 'a (a1)')).toBeUndefined();
    expect(modelAsked(its, undefined, 'a (a1)')).toBe('a');
    expect(switchesIn(lines(begins(1), ends(1), next('b (b1)'), next(null))).size).toBe(0);
    expect(modelAsked(lines(begins(1), ends(1), next('b (b1)')), undefined, 'a (a1)')).toBe('a');
    expect([...switchesIn(lines(model('a (a1)'), begins(1), ends(1), next('b (b1)'), begins(2), model('b (b1)'), { kind: 'model' }, ends(2)))].flatMap(([, all]) => all)).toEqual([{ line: 6, from: 'a', to: 'b' }]);
  });

  it('while a turn runs, each that a request was made with is said', () => {
    const its = lines(model('a (a1)'), begins(1), model('b (b1)'), { kind: 'model' }, model('c (c1)'), { kind: 'model' }, ends(1));
    expect(switchesIn(its).get(1)).toEqual([{ line: 3, from: 'a', to: 'b' }, { line: 5, from: 'b', to: 'c' }]);
    // After an undo: after the turn gone back to, not after one that is no longer shown.
    expect(switchesIn(lines(model('a (a1)'), begins(1), ends(1), begins(2), ends(2), { kind: 'undo', to: 1 }, model('b (b1)')))).toEqual(new Map([[1, [{ line: 7, from: 'a', to: 'b' }]]]));
  });
});
