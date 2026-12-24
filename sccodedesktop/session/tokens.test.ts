/** How large a message and a request are, by their length. */

import type { Message } from '@sccode/home/format';
import type { Answer, Failure } from '@sccode/kernel';
import { describe, expect, it } from 'vitest';

import { counting, messageTokens, PICTURE_TOKENS, requestTokens } from './tokens.ts';

const source = { session: 's', line: 1 };

describe('tokens by length', () => {
  it('words, calls with their arguments, results; a picture as one, thinking as it goes back to its service', () => {
    const asked: Message = { role: 'user', who: 'person', parts: [{ type: 'text', text: 'abc'.repeat(100) }, { type: 'image', path: 'files/a.png' }], source };
    expect(messageTokens(asked)).toBe(100 + PICTURE_TOKENS);
    const answer: Message = { role: 'assistant', parts: [{ type: 'think', text: 'short', opaque: 'xyz'.repeat(50) }], calls: [{ id: 'c1.1', tool: 'sum', args: { a: '一二' } }], source };
    expect(messageTokens(answer)).toBeCloseTo(50 + 1 + 8 / 3 + 2);
    expect(requestTokens({ system: 'abc', here: 'def', tools: [], messages: [asked, answer] })).toBe(Math.ceil(2 + 2 / 3 + messageTokens(asked) + messageTokens(answer)));
  });
});

describe('what an answer used, where its service does not say', () => {
  const request = { system: 'abc', here: '', tools: [], messages: [{ role: 'user' as const, who: 'person' as const, parts: [{ type: 'text' as const, text: 'abc'.repeat(100) }], source }] };
  const asked = async (outcome: Answer | Failure) => (await counting({ ask: async () => outcome }).ask(request, new AbortController().signal, () => {})).cost;
  const said = [{ type: 'text' as const, text: 'xyz'.repeat(10) }];

  it('is counted by length and marked so, its calls too, also when it was stopped or broke off', async () => {
    const near = { in: requestTokens(request), out: 10, estimated: true };
    expect(await asked({ said, calls: [], cost: { ms: 5 }, finish: 'end' })).toEqual({ ...near, ms: 5 });
    expect((await asked({ said, calls: [{ tool: 'sum', args: {} }], cost: {}, finish: 'calls' }))!.out).toBeGreaterThan(10);
    expect(await asked({ said, calls: [], cost: {}, finish: 'stopped' })).toEqual(near);
    expect(await asked({ failure: 'other', message: 'broke off', said })).toEqual(near);
  });

  it('is what the service says, where it does; and nothing for a request nothing came back for', async () => {
    const cost = { in: 7, out: 1 };
    expect(await asked({ said, calls: [], cost, finish: 'end' })).toEqual(cost);
    expect(await asked({ failure: 'unavailable', message: 'no such key' })).toBeUndefined();
    expect(await asked({ said: [], calls: [], cost: { ms: 3 }, finish: 'stopped' })).toEqual({ ms: 3 });
  });
});
