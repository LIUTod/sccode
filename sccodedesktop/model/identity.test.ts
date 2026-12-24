/** What a model service sees of who asks, whichever protocol it speaks. */

import { afterEach, expect, it, vi } from 'vitest';

import { AGENT } from '@sccode/home/identity';

import { connect, type Connection } from './connect.ts';

afterEach(() => vi.unstubAllGlobals());

const PROTOCOLS: readonly Connection['protocol'][] = ['anthropic', 'openai', 'openai_responses', 'google-genai'];

it.each(PROTOCOLS)('%s: a request says that it is sccode, not the library it is made with', async (protocol) => {
  const seen: (string | null)[] = [];
  vi.stubGlobal('fetch', async (input: string | URL | Request, init?: RequestInit) => {
    seen.push(new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined)).get('user-agent'));
    return new Response('{"error":{"message":"no"}}', { status: 401, headers: { 'content-type': 'application/json' } });
  });
  for (const key of ['sk-test', undefined]) {
    const { model } = connect({ protocol, model: 'some-model', baseUrl: 'https://models.example.com/v1', ...(key === undefined ? {} : { key }) }, { retries: 0, sleep: async () => {} });
    await model.ask({ system: 's', messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'hello' }] }], tools: [] } as never, new AbortController().signal, () => {});
  }
  expect(seen).toEqual([AGENT, AGENT]);
});
