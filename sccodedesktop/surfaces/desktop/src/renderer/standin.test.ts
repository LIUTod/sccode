/** What the conversation says when another model answered in place of the session's own (`standin.ts`). */

import { describe, expect, it } from 'vitest';

import { standInsIn, standInWords } from './standin.ts';
import type { Line } from './store.ts';
import { switchesIn } from './switches.ts';

const lines = (...facts: readonly Record<string, unknown>[]): Line[] => facts.map((fact, at) => ({ at: '2026-12-23T00:00:00.000Z', line: at + 1, ...fact }) as unknown as Line);
const own = { by: 'spare (small)', of: 'main (large-2026)' };

describe('another model in its place', () => {
  it('is said once a turn, by the models\u2019 names in the settings, with why; and is no change of model', () => {
    const its = lines(
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'model', finish: 'other' },
      { kind: 'model', finish: 'calls', standIn: { ...own, why: 'overloaded', error: '529' } },
      { kind: 'said', who: 'agent', model: own.by, parts: [] },
      { kind: 'model', finish: 'end', standIn: own },
      { kind: 'turn-end', n: 1, reason: 'done' },
      { kind: 'turn-start', n: 2, after: 1, by: 'person' },
      { kind: 'model', finish: 'end' },
      { kind: 'said', who: 'agent', model: own.of, parts: [] },
      { kind: 'set', what: 'model', to: 'main (large-2026) thinking=high', by: 'person' },
    );
    expect([...standInsIn(its)].map(([turn, all]) => [turn, all.map((one) => [one.line, standInWords(one)])])).toEqual([[1, [[3, 'main 无法使用（模型服务繁忙），本轮由备用模型 spare 继续']]]]);
    expect(switchesIn(its).size).toBe(0);
  });

  it('found the conversation too long after all: it did not go on with the turn, and is not said to have', () => {
    const its = lines(
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'model', finish: 'full', standIn: { ...own, why: 'overloaded', error: '529' } },
      { kind: 'model', finish: 'other', noStandIn: { by: own.by, used: 125_000, window: 128_000 } },
    );
    expect([...standInsIn(its).values()].flat().map((one) => one.line)).toEqual([3]);
  });

  it('did not answer either, or could not be asked: said as that', () => {
    const its = lines(
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'model', finish: 'other', standIn: { ...own, why: 'key', error: '401' } },
      { kind: 'turn-start', n: 2, after: 1, by: 'person' },
      { kind: 'model', finish: 'other', noStandIn: { by: own.by, used: 151_200, window: 128_000 } },
    );
    expect([...standInsIn(its).values()].flat().map((one) => standInWords(one))).toEqual(['main 无法使用（密钥无效），备用模型 spare 也未能回复', '备用模型 spare 最多读取 12.8 万，当前对话约 15.1 万，因此未使用']);
  });
});
