/** A level a service refuses: the nearest left is asked with at once, and what was refused is not sent again. */

import { describe, expect, it } from 'vitest';

import { modelOf } from './connect.ts';
import { noneRefused, openDepth, type Refused } from './depth.ts';
import { APIStatusError } from './wire/errors.ts';
import type { ChatProvider, StreamedMessage, ThinkingEffort } from './wire/provider.ts';
import type { ThinkingWays } from './wire/thinking.ts';

const SIX: ThinkingWays = { efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] };

/** A service that takes only `takes`, and says so in `words`. Every question it was asked, by its level. */
function service(takes: readonly (ThinkingEffort | undefined)[], words: (level: ThinkingEffort) => string): { provider: ChatProvider; asked: (ThinkingEffort | undefined)[] } {
  const asked: (ThinkingEffort | undefined)[] = [];
  const at = (level: ThinkingEffort | undefined): ChatProvider => ({
    name: 'fake',
    modelName: 'm',
    thinkingEffort: level ?? null,
    withThinking: (next) => at(next),
    async generate() {
      asked.push(level);
      if (level !== undefined && !takes.includes(level)) throw new APIStatusError(400, words(level), null);
      return {
        id: null, usage: null, finishReason: 'completed', rawFinishReason: 'stop',
        async *[Symbol.asyncIterator]() { yield { type: 'text' as const, text: 'yes' }; },
      } as StreamedMessage;
    },
  });
  return { provider: at(undefined), asked };
}
const ask = (provider: ChatProvider, chosen: ThinkingEffort | undefined, known: Refused, ways: ThinkingWays | undefined = SIX) =>
  modelOf(provider, { retries: 0, sleep: async () => {} }, undefined, undefined, undefined, openDepth(chosen, ways, 'openai', known)).ask({ system: '', messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'x' }] }], tools: [] } as never, new AbortController().signal, () => {});

describe('a level its service refuses', () => {
  it('that names the ones it takes: the nearest of those, and only those from then on', async () => {
    const known = noneRefused();
    const { provider, asked } = service(['low', 'medium', 'high'], (level) => `Unsupported value: '${level}' is not supported with this model. Supported values are: 'low', 'medium', and 'high'. (reasoning_effort)`);
    expect(await ask(provider, 'max', known)).toMatchObject({ finish: 'end' });
    expect(asked).toEqual(['max', 'high']);
    expect([...known.levels].toSorted()).toEqual(['max', 'minimal', 'off', 'xhigh']);
    expect(await ask(provider, 'off', known)).toMatchObject({ finish: 'end' });
    expect(asked.slice(2)).toEqual(['low']);
  });

  it('that says only no: once more with another, then with none, and it is not said again', async () => {
    const known = noneRefused();
    const { provider, asked } = service([], () => 'Unrecognized request argument supplied: reasoning_effort');
    expect(await ask(provider, 'high', known)).toMatchObject({ finish: 'end' });
    expect(asked).toEqual(['high', 'xhigh', undefined]);
    expect(known.all).toBe(true);
    await ask(provider, 'low', known);
    expect(asked.slice(3)).toEqual([undefined]);
  });

  it('of a model nothing is known of: asked without it', async () => {
    const { provider, asked } = service([], () => 'unknown field `reasoning_effort`');
    expect(await openless(provider)).toMatchObject({ finish: 'end' });
    expect(asked).toEqual(['high', undefined]);
  });
  const openless = (provider: ChatProvider) => modelOf(provider, { retries: 0, sleep: async () => {} }, undefined, undefined, undefined, openDepth('high', undefined, 'openai', noneRefused())).ask({ system: '', messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'x' }] }], tools: [] } as never, new AbortController().signal, () => {});

  it('another refusal is what it is: not asked again, and nothing learnt', async () => {
    const known = noneRefused();
    const { provider, asked } = service([], () => 'messages: at least one message is required');
    expect(await ask(provider, 'high', known)).toMatchObject({ failure: 'refused', kind: 'request' });
    expect(asked).toEqual(['high']);
    expect(known.levels.size).toBe(0);
  });
});
