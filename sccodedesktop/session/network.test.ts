/** What a process does about its network before it asks anything of it. */

import * as net from 'node:net';

import { afterEach, expect, it, vi } from 'vitest';

import { connect } from '@sccode/model';

import { useThisNetwork } from './network.ts';

const [fetchBefore, given] = [globalThis.fetch, net.getDefaultAutoSelectFamilyAttemptTimeout()];
afterEach(() => {
  vi.unstubAllGlobals();
  globalThis.fetch = fetchBefore;
  net.setDefaultAutoSelectFamilyAttemptTimeout(given);
});

it('a model service whose first address was left too soon is asked again with more time, before anyone is told it failed', async () => {
  net.setDefaultAutoSelectFamilyAttemptTimeout(250);
  let asked = 0;
  globalThis.fetch = async () => {
    asked += 1;
    if (net.getDefaultAutoSelectFamilyAttemptTimeout() < 1000) throw new TypeError('fetch failed', { cause: new AggregateError(['ETIMEDOUT', 'ENETUNREACH'].map((code) => Object.assign(new Error(code), { code }))) });
    return new Response('data: {"id":"c","choices":[{"index":0,"delta":{"content":"ok"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n', { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  useThisNetwork({ env: {} });
  const { model } = connect({ protocol: 'openai', model: 'm', baseUrl: 'https://two.example/v1' }, { retries: 0, sleep: async () => undefined });
  const answer = await model.ask({ system: 'S', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi' }], source: { session: 's', line: 0 } }] }, new AbortController().signal, () => undefined);
  expect(answer).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'ok' }] });
  expect(asked).toBe(2);
});
