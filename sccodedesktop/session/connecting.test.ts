/** Whether a model service answers, and why not in a word the window can turn into what to do. */

import { describe, expect, it } from 'vitest';

import type { Model } from '@sccode/kernel';

import { isNear, LOCAL_ADDRESSES, localModels, modelsAt, tryModel, whyNot } from './connecting.ts';

it('an address at hand: this computer, or the network it stands in; a name that only begins like one is not', () => {
  for (const near of ['http://localhost:11434/v1', 'http://127.0.0.1:1234', 'http://[::1]:8080/v1', 'http://192.168.1.20:11434', 'http://10.0.0.3', 'http://172.20.0.2/v1', 'http://studio.local:1234/v1']) expect([near, isNear(near)]).toEqual([near, true]);
  for (const far of ['https://api.example.com/v1', 'https://localhost.example.com', 'https://10.example.com', 'http://172.40.0.2', 'http://192.169.1.1', 'not an address', undefined]) expect([far, isNear(far)]).toEqual([far, false]);
});

describe('why a service did not answer', () => {
  // The words are those the three SDKs and common gateways give (`model/connect.ts` passes them on as they are).
  const cases: readonly (readonly [string, string])[] = [
    ['401 Incorrect API key provided: sk-abc. You can find your API key at …', 'key'],
    ['401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}', 'key'],
    ['{"error":{"code":400,"message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}', 'key'],
    ['403 {"error":{"message":"Your account may not use this"}}', 'forbidden'],
    ['402 Insufficient Balance', 'credit'],
    ['429 You exceeded your current quota, please check your plan and billing details.', 'credit'],
    ['429 Rate limit reached for requests', 'limit'],
    ['404 {"type":"error","error":{"type":"not_found_error","message":"model: large-2027 not found"}}', 'model'],
    ['400 The model `large-2027` does not exist or you do not have access to it.', 'model'],
    ['404 status code (no body)', 'address'],
    ['The stream ended before the service said the answer was complete (no finish reason).', 'address'],
    ["Unexpected token '<', \"<!DOCTYPE \"... is not valid JSON", 'address'],
    ['Connection error.', 'unreachable'],
    ['Request timed out.', 'timeout'],
    ['503 upstream overloaded', 'server'],
    ['400 max_tokens must be positive', 'refused'],
    ['something else', 'other'],
  ];
  for (const [message, why] of cases) it(`${why}: ${message.slice(0, 60)}`, () => expect(whyNot(message)).toBe(why));
});

describe('a model tried', () => {
  const answering = (ask: Model['ask']): Model => ({ ask });
  it('answered: how long, how soon it began, its first words', async () => {
    const model = answering(async () => ({ said: [{ type: 'text', text: ' OK ' }], calls: [], cost: { ms: 900, firstMs: 400 }, finish: 'end' }));
    expect(await tryModel(model)).toEqual({ answered: true, ms: 900, firstMs: 400, said: 'OK' });
  });
  it('refused: why, and the service’s own words, cut short', async () => {
    const model = answering(async () => ({ failure: 'unavailable', message: `401 bad key ${'x'.repeat(600)}` }));
    const tried = await tryModel(model);
    expect(tried).toMatchObject({ answered: false, why: 'key' });
    expect((tried as { detail: string }).detail.length).toBeLessThanOrEqual(300);
  });
  it('told apart by the model\u2019s side already: that is taken before the words', async () => {
    const why = async (kind: string, message: string): Promise<unknown> => (await tryModel(answering(async () => ({ failure: 'other', kind: kind as never, message })))) as unknown;
    expect(await why('certificate', 'Connection error. (self-signed certificate in certificate chain)')).toMatchObject({ why: 'certificate' });
    expect(await why('proxy', 'Connection error. (connect ECONNREFUSED 127.0.0.1:7890)')).toMatchObject({ why: 'proxy' });
    expect(await why('unreachable', 'Connection error. (getaddrinfo ENOTFOUND x.example)')).toMatchObject({ why: 'unreachable' });
    expect(await why('service', 'The stream ended before the service said the answer was complete (no finish reason).')).toMatchObject({ why: 'address' });
  });
  it('silent: given up after a while', async () => {
    const model = answering((_request, signal) => new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }))));
    expect(await tryModel(model, 20)).toMatchObject({ answered: false, why: 'timeout' });
  });
  it('settings that cannot become a connection', async () => {
    expect(await tryModel(answering(async () => Promise.reject(new Error('Invalid URL'))))).toMatchObject({ answered: false, why: 'unreachable' });
  });
});

describe('the models an address offers', () => {
  it('why it gave none never says the key back', async () => {
    const get = async (): Promise<unknown> => Promise.reject(new Error('401 Incorrect API key provided: sk-0123456789'));
    await expect(modelsAt({ protocol: 'openai', baseUrl: 'https://x.example/v1', key: 'sk-0123456789' }, get)).rejects.toThrow('provided: ····');
  });
  it('asked in the way of its interface, the key where that interface wants it', async () => {
    const asked: [string, Record<string, string>][] = [];
    const get = async (url: string, headers: Readonly<Record<string, string>>): Promise<unknown> => {
      asked.push([url, { ...headers }]);
      return url.includes('v1beta') ? { models: [{ name: 'models/g-1' }] } : { data: [{ id: 'a' }, { id: 'b' }, { id: 'a' }, {}] };
    };
    expect(await modelsAt({ protocol: 'openai', baseUrl: 'https://x.example/v1/', key: 'sk-1' }, get)).toEqual({ models: ['a', 'b'] });
    expect(await modelsAt({ protocol: 'anthropic', baseUrl: 'https://y.example', key: 'sk-2' }, get)).toEqual({ models: ['a', 'b'] });
    expect(await modelsAt({ protocol: 'google-genai', key: 'sk-3' }, get)).toEqual({ models: ['g-1'] });
    expect(asked).toEqual([
      ['https://x.example/v1/models', { authorization: 'Bearer sk-1' }],
      ['https://y.example/v1/models?limit=500', { 'anthropic-version': '2023-06-01', 'x-api-key': 'sk-2' }],
      ['https://generativelanguage.googleapis.com/v1beta/models?pageSize=500', { 'x-goog-api-key': 'sk-3' }],
    ]);
  });
  it('an address with the version at its end is asked where the one without it is; for the others it is a part of the address', async () => {
    const asked: string[] = [];
    const get = async (url: string): Promise<unknown> => (asked.push(url), { data: [] });
    for (const [protocol, baseUrl] of [['anthropic', 'https://y.example/v1'], ['anthropic', 'https://y.example/api/v1/'], ['google-genai', 'https://z.example/v1beta'], ['google-genai', 'https://z.example/v1/'], ['openai', 'https://x.example/v1'], ['openai_responses', 'https://x.example/v1/']] as const) await modelsAt({ protocol, baseUrl }, get);
    expect(asked).toEqual(['https://y.example/v1/models?limit=500', 'https://y.example/api/v1/models?limit=500', 'https://z.example/v1beta/models?pageSize=500', 'https://z.example/v1beta/models?pageSize=500', 'https://x.example/v1/models', 'https://x.example/v1/models']);
  });
  it('how much each reads at once, where the list says it, by whichever name; what is no such number is not taken', async () => {
    const list = (...data: object[]) => modelsAt({ protocol: 'openai', baseUrl: 'https://x.example/v1' }, async () => ({ data }));
    // The names their services document.
    const named = ['context_length', 'context_window', 'max_context_length', 'max_model_len', 'max_input_tokens'].map((field, at) => ({ id: field, [field]: 400_000 + at }));
    expect((await list(...named)).windows).toEqual({ context_length: 400_000, context_window: 400_001, max_context_length: 400_002, max_model_len: 400_003, max_input_tokens: 400_004 });
    expect(await modelsAt({ protocol: 'google-genai' }, async () => ({ models: [{ name: 'models/g-1', inputTokenLimit: 1_048_576, outputTokenLimit: 65_536 }] }))).toEqual({ models: ['g-1'], windows: { 'g-1': 1_048_576 } });
    expect(await list({ id: 'a' }, ...[0, null, '128000', -1, 12.5, { max: 9 }].map((context_length, at) => ({ id: `n${String(at)}`, context_length })), { id: '__proto__', context_window: 64_000 })).toEqual({ models: ['a', 'n0', 'n1', 'n2', 'n3', 'n4', 'n5', '__proto__'], windows: Object.fromEntries([['__proto__', 64_000]]) });
    // A null beside the number, as one service has it for what it does not know.
    expect((await list({ id: 'a', max_input_tokens: null, context_length: 262_144 })).windows).toEqual({ a: 262_144 });
  });
  it('this computer: only the usual addresses, those that answer', async () => {
    const asked: string[] = [];
    const found = await localModels(async (url) => {
      asked.push(url);
      if (!url.includes(':1234/')) throw new Error('connect ECONNREFUSED');
      return { data: [{ id: 'small-local', max_model_len: 32_768 }] };
    });
    expect(asked).toEqual(LOCAL_ADDRESSES.map((address) => `${address}/models`));
    expect(found).toEqual([{ baseUrl: 'http://127.0.0.1:1234/v1', models: ['small-local'], windows: { 'small-local': 32_768 } }]);
  });
});
