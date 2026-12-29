/** What the instruments over the workbench say of none, one and several sessions at work. */

import { describe, expect, it } from 'vitest';

import type { Doings } from './benchrows.ts';
import { dotsOf, gaugesOf, paced } from './gauges.ts';

type Its = Doings[string];
const turn = { n: 1, by: 'person', since: '2026-12-29T01:00:00.000Z' } as const;
const at = (used: number, model = 'main', waits: readonly number[] = [700], speed = 50, more: Partial<Its> = {}, begun = 0): Its => ({
  turn,
  meters: { context: { used, window: 200_000 }, firstMs: waits.at(-1)!, speed, hit: 0.9, model, waits: waits.map((ms, n) => [begun + n * 10, ms] as const), speeds: [speed] },
  ...more,
});

describe('the instruments', () => {
  it('say nothing of sessions while none is at a turn: a command left running is none', () => {
    expect(gaugesOf({})).toEqual({ kind: 'rest' });
    expect(gaugesOf({ a: { jobs: 1, behind: { command: 'pnpm dev', began: turn.since } } })).toEqual({ kind: 'rest' });
  });

  it('say of one what its own page says, and nothing made up before a model has answered', () => {
    expect(gaugesOf({ a: at(124_000), b: { jobs: 1 } })).toMatchObject({ kind: 'single', session: 'a', full: { share: 0.62, over: false }, its: { speed: 50, firstMs: 700, hit: 0.9 } });
    expect(gaugesOf({ a: { turn } })).toEqual({ kind: 'single', session: 'a', full: { session: 'a', line: 0.8, over: false } });
    // Set aside: how full it is is known with the next request.
    const aside = { ...at(0).meters!, context: { used: 0, window: 200_000, setAside: true as const } };
    expect(gaugesOf({ a: { turn, meters: aside } })).not.toHaveProperty('full.share');
  });

  it('of several: the three fullest, past the handoff marked; the speeds together; each model by all that ask it', () => {
    const doing: Doings = { a: at(20_000), b: at(190_000, 'main', [900], 100, {}, 5), c: at(60_000, 'side', [600, 2600], 30), d: { between: true }, e: at(80_000, 'near', [300], 200) };
    const its = gaugesOf(doing);
    expect(its).toMatchObject({ kind: 'many', count: 5, speed: 380 });
    if (its.kind !== 'many') return;
    expect(its.fullest.map(({ session, over }) => [session, over])).toEqual([['b', true], ['e', false], ['c', false]]);
    expect(its.models).toEqual([{ model: 'main', waits: [700, 900], late: false }, { model: 'near', waits: [300], late: false }, { model: 'side', waits: [600, 2600], late: true }]);
  });

  it('no model is late alone, nor for being slower by little', () => {
    const late = (doing: Doings): readonly boolean[] => ((its) => (its.kind === 'many' ? its.models.map((one) => one.late) : []))(gaugesOf(doing));
    expect(late({ a: at(1, 'main', [4000]), b: at(1, 'main', [4000]) })).toEqual([false]);
    expect(late({ a: at(1, 'main', [300]), b: at(1, 'side', [900]) })).toEqual([false, false]);
  });

  it('columns of dots go by the highest; the speed of all together is kept as it changes, and goes with the last turn', () => {
    expect(dotsOf([10, 60, 30])).toEqual([1, 6, 3]);
    expect(dotsOf(Array.from({ length: 40 }, () => 5))).toHaveLength(27);
    const one = paced([], { a: at(1) });
    expect([one, paced(one, { a: at(1) }), paced(one, { a: at(1), b: at(1) }), paced(one, {})]).toEqual([[50], [50], [50, 100], []]);
  });
});
