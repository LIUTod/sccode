/** The web searched by a model's own service: what is asked, what is read out of its answer, and what is said when it did not. No service is asked here. */

import { describe, expect, it } from 'vitest';

import type { Connection } from './connect.ts';
import { forgetSearches, webSearchOf } from './web-search.ts';

const KEY = ['made', 'up', 'key'].join('-');
const messages: Connection = { protocol: 'anthropic', model: 'claude-made-up', key: KEY };
const responses: Connection = { protocol: 'openai_responses', model: 'gpt-made-up', key: KEY };
const signal = new AbortController().signal;

/** A service that answers so, and what it was asked. */
function service(...answers: readonly { readonly status?: number; readonly body: unknown }[]) {
  const asked: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[] = [];
  const get = (async (url: string, init: RequestInit) => {
    asked.push({ url, headers: init.headers as Record<string, string>, body: JSON.parse(init.body as string) as Record<string, unknown> });
    const { status = 200, body } = answers[Math.min(asked.length, answers.length) - 1]!;
    return new Response(typeof body === 'string' ? body : JSON.stringify(body), { status });
  }) as unknown as typeof fetch;
  return { asked, get };
}

const cited = {
  model: 'claude-made-up',
  content: [
    { type: 'server_tool_use', id: 's1', name: 'web_search', input: { query: 'tray icon' } },
    { type: 'web_search_tool_result', tool_use_id: 's1', content: [{ type: 'web_search_result', url: 'https://docs.example/tray', title: 'Tray', encrypted_content: 'x', page_age: 'May 2' }, { type: 'web_search_result', url: 'https://b.example/', title: 'B', encrypted_content: 'y' }] },
    { type: 'text', text: 'It is an icon.', citations: [{ type: 'web_search_result_location', url: 'https://docs.example/tray', title: 'Tray', cited_text: 'An icon in the row.' }, { type: 'web_search_result_location', url: 'https://docs.example/tray', title: 'Tray', cited_text: 'It has a menu.' }] },
  ],
  usage: { input_tokens: 900, output_tokens: 40, cache_read_input_tokens: 5, cache_creation_input_tokens: 0, server_tool_use: { web_search_requests: 1 } },
  stop_reason: 'end_turn',
};

describe('which services have one', () => {
  it('by the two interfaces whose own pages say so, with a model they are for and a key', () => {
    expect(webSearchOf(messages)?.host).toBe('api.anthropic.com');
    expect(webSearchOf(responses)?.host).toBe('api.openai.com');
    expect(webSearchOf({ ...messages, baseUrl: 'https://relay.example/v1/' })).toMatchObject({ host: 'relay.example', url: 'https://relay.example/v1/messages' });
    expect(webSearchOf({ ...responses, baseUrl: 'https://relay.example/v1/' })).toMatchObject({ host: 'relay.example', url: 'https://relay.example/v1/responses' });
    for (const none of [{ ...messages, model: 'other' }, { ...responses, model: 'other' }, { ...messages, protocol: 'openai' }, { ...messages, protocol: 'google-genai' }, { ...responses, key: undefined, token: async () => 'x' }, { ...messages, baseUrl: 'nowhere' }]) expect(webSearchOf(none as Connection)).toBeUndefined();
  });
});

describe('what is asked and read', () => {
  it('only that service\'s search goes with the words, for a few uses; the pages with what was cited of each', async () => {
    const { asked, get } = service({ body: cited });
    const came = await webSearchOf(messages, get)!.ask('tray icon', signal);
    expect(came).toMatchObject({ found: [{ title: 'Tray', url: 'https://docs.example/tray', text: 'An icon in the row. It has a menu.' }, { title: 'B', url: 'https://b.example/', text: '' }], cost: { model: 'claude-made-up', in: 900, out: 40, cacheRead: 5, cacheWrite: 0 } });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ url: 'https://api.anthropic.com/v1/messages', headers: { 'x-api-key': KEY }, body: { model: 'claude-made-up', tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 2 }] } });
    expect(JSON.stringify(asked[0]!.body['messages'])).toContain('tray icon');
  });

  it('the other interface: those it cites with the line each stands in, then what else it looked at', async () => {
    const text = 'Found:\n- An icon in the row. ([docs](https://docs.example/tray?utm_source=openai))';
    const body = {
      model: 'gpt-made-up',
      status: 'completed',
      output: [
        { type: 'web_search_call', status: 'completed', action: { type: 'search', queries: ['tray icon'], sources: [{ type: 'url', url: 'https://docs.example/tray' }, { type: 'url', url: 'https://b.example/a/b' }, { type: 'oai-weather' }] } },
        { type: 'message', content: [{ type: 'output_text', text, annotations: [{ type: 'url_citation', url: 'https://docs.example/tray?utm_source=openai', title: 'Tray', start_index: text.indexOf('('), end_index: text.length }] }] },
      ],
      usage: { input_tokens: 1000, output_tokens: 50, input_tokens_details: { cached_tokens: 300 } },
    };
    const { asked, get } = service({ body });
    expect(await webSearchOf(responses, get)!.ask('tray icon', signal)).toMatchObject({ found: [{ title: 'Tray', url: 'https://docs.example/tray', text: 'An icon in the row.' }, { title: 'b.example/a/b', url: 'https://b.example/a/b', text: '' }], cost: { in: 700, out: 50, cacheRead: 300 } });
    expect(asked[0]).toMatchObject({ url: 'https://api.openai.com/v1/responses', headers: { authorization: `Bearer ${KEY}` }, body: { tools: [{ type: 'web_search', search_context_size: 'low' }], tool_choice: 'required', max_tool_calls: 2, include: ['web_search_call.action.sources'], store: false } });
  });

  it('nothing matched is no failure; an error of the search itself is said, with what it cost', async () => {
    const none = { ...cited, content: [{ type: 'web_search_tool_result', tool_use_id: 's1', content: [] }] };
    expect(await webSearchOf(messages, service({ body: none }).get)!.ask('x', signal)).toMatchObject({ found: [] });
    const failed = { ...cited, content: [{ type: 'web_search_tool_result', tool_use_id: 's1', content: { type: 'web_search_tool_result_error', error_code: 'unavailable' } }] };
    expect(await webSearchOf(messages, service({ body: failed }).get)!.ask('x', signal)).toMatchObject({ why: 'could not search (unavailable)', cost: { in: 900 } });
  });
});

describe('when it does not', () => {
  it('a refusal of the search, or an answer without one, is remembered: that service is not asked again', async () => {
    forgetSearches();
    const refused = service({ status: 400, body: { error: { message: `Web search is not enabled for ${KEY}` } } });
    expect(await webSearchOf(messages, refused.get)!.ask('x', signal)).toEqual({ why: 'does not take a search (400)' });
    expect(webSearchOf(messages, refused.get)).toBeUndefined();
    const without = service({ body: { output: [{ type: 'message', content: [{ type: 'output_text', text: 'I know it.', annotations: [] }] }] } });
    expect(await webSearchOf(responses, without.get)!.ask('x', signal)).toMatchObject({ why: 'answered without searching' });
    expect(webSearchOf(responses, without.get)).toBeUndefined();
    forgetSearches();
    expect(webSearchOf(messages, refused.get)).toBeDefined();
  });

  it('another failure is said and may pass; the next key is tried where one is refused or used up', async () => {
    const busy = service({ status: 529, body: 'overloaded' });
    expect(await webSearchOf(messages, busy.get)!.ask('x', signal)).toEqual({ why: 'answered 529' });
    expect(webSearchOf(messages, busy.get)).toBeDefined();
    const second = service({ status: 429, body: '{}' }, { body: cited });
    expect(await webSearchOf({ ...messages, key: ['one-key', 'two-key'] }, second.get)!.ask('x', signal)).toMatchObject({ found: [{ title: 'Tray' }, { title: 'B' }] });
    expect(second.asked.map(({ headers }) => headers['x-api-key'])).toEqual(['one-key', 'two-key']);
    expect(await webSearchOf(messages, service({ body: '<html>' }).get)!.ask('x', signal)).toEqual({ why: 'gave an answer that could not be read' });
    const away = (async () => Promise.reject(Object.assign(new Error('fetch failed'), { cause: { code: 'ECONNREFUSED' } }))) as typeof fetch;
    expect(await webSearchOf(messages, away)!.ask('x', signal)).toEqual({ why: 'could not be reached (ECONNREFUSED)' });
  });

  it('stopped, it ends at once', async () => {
    const stop = new AbortController();
    const hangs = ((_url: string, init: RequestInit) => new Promise((_, no) => init.signal!.addEventListener('abort', () => no(new Error('aborted'))))) as unknown as typeof fetch;
    const asked = webSearchOf(messages, hangs)!.ask('x', stop.signal);
    stop.abort();
    expect(await asked).toEqual({ why: 'was stopped' });
  });
});
