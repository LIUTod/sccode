/**
 * The kernel's promise: whatever the model answers, whatever the hands return or
 * throw, wherever the person stops, interjects or runs out of budget, the record keeps every rule it is
 * held to, and every question the model was asked could be sent.
 */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { check, readLines, writeLine } from '@sccode/home/format';

import { answer, fake, hand, sendable, type Fake } from './testing.ts';
import { NOT_RUN_ENDED, runTurn } from './turn.ts';
import type { Answer, Failure, Hand, ProposedCall } from './types.ts';

/** Something that may happen while a hand runs or while the model writes. */
const event = fc.constantFrom('none', 'none', 'none', 'stop', 'say', 'spend');

const proposed: fc.Arbitrary<ProposedCall> = fc.oneof(
  fc.record({ tool: fc.constantFrom('quick', 'slow', 'shaky', 'missing'), args: fc.constant({}) }),
  fc.record({ tool: fc.constantFrom('quick', 'slow'), argsText: fc.constant('{"half":') }),
);

/** One question to the model: what it answers, and what happens while it writes. */
const step = fc.record({
  outcome: fc.oneof(
    { weight: 5, arbitrary: fc.record({ text: fc.constantFrom('', 'words'), calls: fc.array(proposed, { maxLength: 3 }), finish: fc.constantFrom<Answer['finish']>('end', 'calls', 'cut', 'stopped') }) },
    { weight: 1, arbitrary: fc.record({ failure: fc.constantFrom<Failure['failure']>('full', 'other') }) },
  ),
  during: event,
});

/** What each hand does when called, in order of calls. */
const handBehaviour = fc.record({ result: fc.constantFrom('ok', 'fail', 'throw'), during: event });

function act(f: Fake, what: string): void {
  if (what === 'stop') f.stop();
  if (what === 'say') f.say('also this');
  if (what === 'spend') f.spent();
}

describe('the kernel, under anything', () => {
  it('always leaves a sound record and only ever asks sendable questions', async () => {
    await fc.assert(
      fc.asyncProperty(fc.array(step, { minLength: 1, maxLength: 6 }), fc.array(handBehaviour, { maxLength: 12 }), fc.boolean(), async (steps, behaviours, startWithWords) => {
        let f: Fake | undefined;
        const queue = [...behaviours];
        const run = (concurrent: boolean, delay: number): Hand['run'] => async (_args, ctx) => {
          const next = queue.shift() ?? { result: 'ok', during: 'none' };
          if (next.result !== 'throw') ctx.gate({ allow: true, by: 'rule' });
          if (delay > 0) await new Promise((done) => setTimeout(done, delay));
          if (f !== undefined) act(f, next.during);
          if (next.result === 'throw') throw new Error('boom');
          return { ok: next.result === 'ok', text: concurrent ? 'together' : 'alone' };
        };
        const hands = [hand('quick', run(false, 0)), hand('slow', run(true, 1), true), hand('shaky', run(true, 0), true)];
        const script = steps.map((s) => () => {
          if (f !== undefined) act(f, s.during);
          const o = s.outcome;
          if ('failure' in o) return { failure: o.failure, message: o.failure } satisfies Failure;
          const finish = o.calls.length > 0 && o.finish === 'end' ? 'calls' : o.finish;
          return answer(o.text, o.calls, finish);
        });
        f = fake(script, hands);
        if (startWithWords) f.say('one more');
        const ended = await runTurn({ n: 1, after: 0, by: 'person', said: { who: 'person', text: 'go' } }, f.world);

        const read = readLines(f.facts.map(writeLine).join(''));
        expect(check(read.lines)).toEqual({ broken: [], unfinished: false });
        expect(f.facts.filter((fact) => fact.kind === 'turn-end')).toHaveLength(1);
        expect(f.facts.at(-1)).toMatchObject({ kind: 'turn-end', reason: ended.reason });
        for (const request of f.requests) expect(sendable(request.messages)).toBe(true);
        // Sound by construction, not by the safety nets: every call got its own result before the next question,
        // and the turn's last-resort "not run" was never needed.
        expect(f.problems).toEqual([]);
        expect(f.facts.some((fact) => fact.kind === 'result' && fact.text === NOT_RUN_ENDED)).toBe(false);
      }),
      { numRuns: 500 },
    );
  });
});
