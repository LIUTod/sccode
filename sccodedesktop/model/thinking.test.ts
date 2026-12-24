/** How hard a model is told to think: the levels each has, and what goes over the wire to each kind of service. */

import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { readCatalog } from './catalog.ts';
import { connect, type Connection } from './connect.ts';
import { levelsOf, nearestOf, readWays, standardOf, waysByName, waysIn, type ThinkingWays } from './wire/thinking.ts';

describe('the levels a model has', () => {
  const levels = (options: unknown, protocol = 'openai'): readonly string[] => levelsOf(readWays(options)!, protocol);
  it('named efforts, off where it is one of them or said apart', () => {
    expect(levels([{ type: 'effort', values: ['low', 'medium', 'high', 'xhigh', 'max'] }])).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(levels([{ type: 'effort', values: ['none', 'minimal', 'low', 'medium', 'high'] }])).toEqual(['off', 'minimal', 'low', 'medium', 'high']);
    expect(levels([{ type: 'toggle' }, { type: 'effort', values: ['low', 'high', 'max'] }])).toEqual(['off', 'low', 'high', 'max']);
  });
  it('a number of tokens is three levels where the protocol takes one, on and off where it does not', () => {
    expect(levels([{ type: 'toggle' }, { type: 'budget_tokens', min: 1024 }], 'anthropic')).toEqual(['off', 'low', 'medium', 'high']);
    expect(levels([{ type: 'budget_tokens' }], 'openai')).toEqual(['off', 'on']);
  });
  it('only on and off, or always and nothing to choose', () => {
    expect(levels([{ type: 'toggle' }])).toEqual(['off', 'on']);
    expect(levels([])).toEqual(['on']);
    expect(readWays(undefined)).toBeUndefined();
  });
  it('the usual one is the middle, or the next above it', () => {
    expect(standardOf(['off', 'low', 'medium', 'high'])).toBe('medium');
    expect(standardOf(['low', 'high', 'max'])).toBe('high');
    expect(standardOf(['off', 'on'])).toBe('on');
    expect(standardOf([])).toBeUndefined();
  });
  it('one carried to another model becomes the nearest there: the next more, else the next less', () => {
    expect(nearestOf(['low', 'high', 'max'], 'medium')).toBe('high');
    expect(nearestOf(['low', 'medium', 'high'], 'max')).toBe('high');
    expect(nearestOf(['low', 'medium', 'high'], 'off')).toBe('low');
    expect(nearestOf(['minimal', 'low', 'high'], 'off')).toBe('minimal');
    expect(nearestOf(['low', 'medium', 'high'], 'minimal')).toBe('low');
    expect(nearestOf(['off', 'on'], 'high')).toBe('on');
    expect(nearestOf(['low', 'medium', 'high'], 'on')).toBe('medium');
  });
  it('told from the name where the catalogue is not at hand', () => {
    const of = (model: string): readonly string[] | undefined => {
      const ways = waysByName(model);
      return ways === undefined ? undefined : levelsOf(ways, 'anthropic');
    };
    expect(of('claude-opus-5-6')).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(of('claude-fable-5')).toEqual(['low', 'medium', 'high', 'xhigh', 'max']);
    expect(of('claude-opus-5')).toEqual(['off', 'low', 'medium', 'high', 'xhigh', 'max']);
    expect(of('claude-haiku-5-5')).toEqual(['off', 'low', 'medium', 'high', 'xhigh', 'max']);
    expect(of('anthropic/claude-sonnet-4.6')).toEqual(['off', 'low', 'medium', 'high', 'max']);
    expect(of('claude-haiku-4-5-20251001')).toEqual(['off', 'low', 'medium', 'high']);
    expect(of('claude-3-5-sonnet-20241022')).toBeUndefined();
    expect(of('some-model')).toBeUndefined();
  });
  it('the catalogue carries it, and settings give it back whatever was written there', () => {
    const [one] = readCatalog({ one: { id: 'one', name: 'One', npm: '@ai-sdk/openai-compatible', api: 'https://one.example/v1', models: { a: { id: 'a', reasoning: true, reasoning_options: [{ type: 'effort', values: ['none', 'high'] }] }, b: { id: 'b', reasoning: false, reasoning_options: [] } } } });
    expect(one?.models.map((model) => model.ways)).toEqual([{ efforts: ['none', 'high'] }, undefined]);
    expect(waysIn({ efforts: ['low', 3], toggle: 'yes', budget: true })).toEqual({ efforts: ['low'], budget: true });
    expect(waysIn('high')).toBeUndefined();
  });
});

describe('what a service is sent', () => {
  let server: Server;
  let at = '';
  let sent: Record<string, unknown> = {};
  beforeAll(async () => {
    server = createServer((request, response) => {
      let body = '';
      request.on('data', (piece: Buffer) => (body += piece.toString()));
      request.on('end', () => {
        sent = JSON.parse(body) as Record<string, unknown>;
        response.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"enough"}}');
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    at = `http://127.0.0.1:${String((server.address() as AddressInfo).port)}`;
  });
  afterAll(() => void server.close());

  const body = async (connection: Omit<Connection, 'baseUrl' | 'key'>): Promise<Record<string, unknown>> => {
    sent = {};
    const { model } = connect({ baseUrl: connection.protocol === 'openai' ? `${at}/v1` : at, key: 'k-000000', ...connection } as Connection, { retries: 0, sleep: async () => undefined });
    await model.ask({ system: 's', messages: [{ role: 'user', parts: [{ type: 'text', text: 'hello' }] }], tools: [] } as never, new AbortController().signal, () => undefined);
    return sent;
  };
  const FIVE: ThinkingWays = { efforts: ['low', 'medium', 'high', 'xhigh', 'max'] };

  it('messages: an effort and as much thinking as the question needs; never told to stop where that is refused', async () => {
    const usual = await body({ protocol: 'anthropic', model: 'claude-opus-5-6' });
    expect([usual['thinking'], usual['output_config']]).toEqual([{ type: 'adaptive', display: 'summarized' }, { effort: 'medium' }]);
    const off = await body({ protocol: 'anthropic', model: 'claude-opus-5-6', thinking: 'off' });
    expect([off['thinking'], off['output_config']]).toEqual([{ type: 'adaptive', display: 'summarized' }, { effort: 'low' }]);
    for (const model of ['claude-opus-5', 'claude-fable-5-2', 'claude-sonnet-5-6', 'claude-opus-4-8']) expect((await body({ protocol: 'anthropic', model, thinking: 'xhigh' }))['output_config']).toEqual({ effort: 'xhigh' });
    expect((await body({ protocol: 'anthropic', model: 'claude-opus-5', thinking: 'off' }))['thinking']).toEqual({ type: 'disabled' });
  });
  it('messages: a number of tokens stays under the answer it is part of', async () => {
    const old = await body({ protocol: 'anthropic', model: 'claude-opus-4-1', thinking: 'high' });
    expect(old['thinking']).toEqual({ type: 'enabled', budget_tokens: 16_000 });
    expect(old['max_tokens']).toBe(32_000);
    expect((await body({ protocol: 'anthropic', model: 'claude-opus-5-6' }))['max_tokens']).toBe(128_000);
  });
  it('chat: the effort by its own name, off as none where there is one', async () => {
    const ways: ThinkingWays = { efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] };
    expect(await body({ protocol: 'openai', model: 'm', ways })).toMatchObject({ reasoning_effort: 'medium' });
    expect(await body({ protocol: 'openai', model: 'm', ways, thinking: 'xhigh' })).toMatchObject({ reasoning_effort: 'xhigh' });
    const off = await body({ protocol: 'openai', model: 'm', ways, thinking: 'off' });
    expect([off['reasoning_effort'], off['thinking']]).toEqual(['none', undefined]);
  });
  it('the least of all, by its name where the protocol has one, else the next more', async () => {
    const ways: ThinkingWays = { efforts: ['minimal', 'low', 'medium', 'high'] };
    expect(await body({ protocol: 'openai', model: 'm', ways, thinking: 'minimal' })).toMatchObject({ reasoning_effort: 'minimal' });
    expect((await body({ protocol: 'openai_responses', model: 'm', ways, thinking: 'minimal' }))['reasoning']).toMatchObject({ effort: 'minimal' });
    expect((await body({ protocol: 'anthropic', model: 'claude-opus-5-6', thinking: 'minimal' }))['output_config']).toEqual({ effort: 'low' });
  });
  it('chat: turned on and off in the word its maker gave it', async () => {
    const ways: ThinkingWays = { efforts: ['low', 'high', 'max'], toggle: true };
    const on = await body({ protocol: 'openai', model: 'deepseek-v4-pro', ways });
    expect([on['thinking'], on['reasoning_effort']]).toEqual([{ type: 'enabled' }, 'high']);
    const off = await body({ protocol: 'openai', model: 'deepseek-v4-pro', ways, thinking: 'off' });
    expect([off['thinking'], off['reasoning_effort']]).toEqual([{ type: 'disabled' }, undefined]);
    expect(await body({ protocol: 'openai', model: 'qwen3.5-27b', ways: { toggle: true }, thinking: 'off' })).toMatchObject({ enable_thinking: false });
  });
  it('nothing is said of thinking to a model that does not, or that always does and cannot be told; nor chosen for one not known', async () => {
    for (const connection of [{ thinks: false as const, thinking: 'high' as const }, { ways: {} }, {}]) {
      const said = await body({ protocol: 'openai', model: 'm', ...connection });
      expect(['reasoning_effort', 'thinking', 'enable_thinking', 'reasoning'].filter((field) => field in said)).toEqual([]);
    }
  });
  it('responses: none is said, and every effort the model names', async () => {
    const ways: ThinkingWays = { efforts: ['none', ...FIVE.efforts!] };
    expect((await body({ protocol: 'openai_responses', model: 'm', ways, thinking: 'off' }))['reasoning']).toMatchObject({ effort: 'none' });
    expect((await body({ protocol: 'openai_responses', model: 'm', ways, thinking: 'max' }))['reasoning']).toMatchObject({ effort: 'max' });
  });
  it('content: a named level from the third version on, the fourth as well', async () => {
    const config = async (connection: Omit<Connection, 'baseUrl' | 'key' | 'protocol'>): Promise<unknown> => ((await body({ protocol: 'google-genai', ...connection }))['generationConfig'] as { thinkingConfig?: unknown } | undefined)?.thinkingConfig;
    expect(await config({ model: 'gemini-4-argon', ways: { efforts: ['low', 'medium', 'high', 'xhigh'] }, thinking: 'xhigh' })).toEqual({ includeThoughts: true, thinkingLevel: 'XHIGH' });
    expect(await config({ model: 'gemini-4-argon', thinking: 'low' })).toEqual({ includeThoughts: true, thinkingLevel: 'LOW' });
    expect(await config({ model: 'gemini-4-argon', ways: { efforts: ['minimal', 'low', 'high'] }, thinking: 'minimal' })).toEqual({ includeThoughts: true, thinkingLevel: 'MINIMAL' });
    expect(await config({ model: 'gemini-2.5-pro', thinking: 'low' })).toEqual({ includeThoughts: true, thinkingBudget: 1024 });
  });
});
