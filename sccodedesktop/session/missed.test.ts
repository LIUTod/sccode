import { describe, expect, it } from 'vitest';

import type { Line } from '@sccode/home/format';

import { answered, noAnswers } from './meters.ts';
import { missing, noneMissed, type Missed, type Why } from './missed.ts';

const START = Date.UTC(2026, 11, 30, 8);
let n = 0;
let minute = 0;
const at = (): string => new Date(START + minute * 60_000).toISOString();
const line = (fields: Record<string, unknown>): Line => ({ line: ++n, at: at(), ...fields }) as Line;
/** A question that read so much, so much of it from the cache. */
const asked = (all: number, cached: number, more: Record<string, unknown> = {}): Line => line({ kind: 'model', asked: 'a (m1)', thinking: 'low', ms: 1000, out: 100, in: all - cached, cacheRead: cached, cacheWrite: 0, finish: 'end', ...more });
const turn = (its: number, after = its - 1): Line => line({ kind: 'turn-start', n: its, after });
const over = (its: number): Line => line({ kind: 'turn-end', n: its, reason: 'done' });

const missedOf = (lines: readonly Line[]): Missed => {
  const seen = noneMissed();
  for (const one of lines) missing(seen, one);
  return seen;
};
/** Only what there is of it: how much, and how often. */
const told = (lines: readonly Line[]): Partial<Record<Why, readonly [number, number]>> =>
  Object.fromEntries(Object.entries(missedOf(lines).parts).flatMap(([why, { tokens, times }]) => (times === 0 ? [] : [[why, [tokens, times]]])));

describe('what did not come from the cache', () => {
  it('is new the first time it is read, whatever of it the service had from others', () => {
    expect(told([turn(1), asked(12_000, 0)])).toEqual({ new: [12_000, 1] });
    expect(told([turn(1), asked(12_000, 9_000)])).toEqual({ new: [3000, 1] });
  });

  it('and so are the words and results after it; a rest smaller than the blocks a service reads its cache in is told apart', () => {
    expect(told([turn(1), asked(12_000, 0), asked(13_000, 12_000), asked(20_000, 13_000)])).toEqual({ new: [20_000, 3] });
    // 13,000 read before; 12,288 of them found.
    expect(told([turn(1), asked(12_000, 0), asked(13_000, 12_000), asked(20_000, 12_288)])).toEqual({ new: [20_000, 3], step: [712, 1] });
    // More from the cache than was read before (it keeps the answers as well): all the rest is new.
    expect(told([turn(1), asked(12_000, 0), asked(13_000, 12_100)])).toEqual({ new: [12_900, 2] });
  });

  const before = (): Line[] => [turn(1), asked(30_000, 0), over(1), turn(2)];
  const NEW = { new: [31_000, 2] };
  it.each<[Why, string, () => Line[]]>([
    ['model', 'another model was asked', () => [asked(31_000, 0, { asked: 'b (m2)' })]],
    ['model', 'another stood in for it', () => [asked(31_000, 0, { asked: undefined, standIn: { by: 'b (m2)', of: 'a (m1)' } })]],
    ['level', 'it was to think harder', () => [asked(31_000, 0, { thinking: 'high' })]],
    ['begun', 'its tools were others', () => [line({ kind: 'shown', toolsRemoved: ['browser'] }), asked(31_000, 0)]],
    ['begun', 'what stands before the conversation was another', () => [line({ kind: 'shown', system: 'S', here: 'H', tools: [] }), asked(31_000, 0)]],
    ['pause', 'it was asked more than five minutes after the last', () => ((minute += 6), [asked(31_000, 0)])],
    ['other', 'nothing came between', () => [asked(31_000, 0)]],
    ['other', 'a change was told after the conversation', () => [line({ kind: 'shown', parts: [{ name: 'seed', text: 'Be brief.' }] }), asked(31_000, 0)]],
    ['other', 'how hard it was to think then is not known', () => [asked(31_000, 0, { thinking: undefined })]],
  ])('read anew: %s, where %s', (why, _what, lines) => {
    expect(told([...before(), ...lines()])).toEqual({ ...NEW, [why]: [30_000, 1] });
  });

  it('a change the service kept its cache through is no loss', () => {
    expect(told([...before(), asked(31_000, 30_000, { thinking: 'high' })])).toEqual(NEW);
  });

  it('a small conversation read anew by another model is that, not the blocks', () => {
    expect(told([turn(1), asked(1500, 0), asked(1600, 0, { asked: 'b (m2)' })])).toEqual({ new: [1600, 2], model: [1500, 1] });
  });

  it('after a handoff the shorter one is read once, for that reason, whatever else is written with it', () => {
    const forgot = line({ kind: 'forgot', keep_from: n, note: 'handoff', by: 'agent' });
    const shown = line({ kind: 'shown', system: 'S', here: 'H', tools: [] });
    expect(told([...before(), forgot, shown, asked(9000, 5000), asked(10_000, 9000)])).toEqual({ new: [31_000, 2], packed: [4000, 1] });
  });

  it('a handoff asked for at the end of the conversation is a question like another, but what follows is not compared with it', () => {
    expect(told([...before(), asked(30_600, 30_000, { handoff: true }), asked(30_100, 30_000)])).toEqual({ new: [30_700, 3] });
    // Of the conversation told in short: other words, none of which it has.
    expect(told([...before(), asked(8000, 0, { handoff: true })])).toEqual({ new: [30_000, 1], packed: [8000, 1] });
  });

  it('gone back from: compared with the question it went back to', () => {
    const back = [turn(1), asked(30_000, 0), over(1), turn(2), asked(90_000, 30_000), over(2), line({ kind: 'undo', to: 1 }), turn(3, 1)];
    expect(told([...back, asked(31_000, 30_000)])).toEqual({ new: [91_000, 3] });
    expect(told([...back, asked(31_000, 0)])).toEqual({ new: [91_000, 3], other: [30_000, 1] });
  });

  it('a question the service counted nothing of, or that was counted by length, says nothing', () => {
    expect(told([...before(), asked(0, 0, { finish: 'other' }), asked(500, 0, { estimated: true }), asked(31_000, 30_000)])).toEqual(NEW);
  });

  it('in all it is what the share says is missing, whatever came', () => {
    let seed = 7;
    const some = (most: number): number => ((seed = (seed * 16_807) % 2_147_483_647), seed % most);
    for (let round = 0; round < 200; round += 1) {
      const lines: Line[] = [turn(1)];
      let its = 1;
      for (let k = 0; k < 40; k += 1) {
        const what = some(12);
        minute += some(9);
        if (what === 0) lines.push(over(its), turn(++its));
        else if (what === 1) lines.push(line({ kind: 'undo', to: some(its) }), turn(++its, some(its)));
        else if (what === 2) lines.push(line({ kind: 'forgot', keep_from: n, note: 'x', by: 'agent' }));
        else if (what === 3) lines.push(line({ kind: 'shown', toolsRemoved: ['x'] }));
        else {
          const all = some(60_000);
          lines.push(asked(all, some(all + 1), { asked: `a (m${some(2)})`, thinking: ['low', 'high', undefined][some(3)], ...(some(6) === 0 ? { handoff: true } : {}), ...(some(9) === 0 ? { estimated: true } : {}) }));
        }
      }
      const meters = noAnswers();
      for (const one of lines) answered(meters, one);
      const parts = Object.values(missedOf(lines).parts);
      expect(parts.reduce((sum, { tokens }) => sum + tokens, 0)).toBe(meters.total - meters.cached);
      expect(parts.every(({ tokens, times }) => tokens >= 0 && times >= 0 && (tokens === 0) === (times === 0))).toBe(true);
    }
  });
});
