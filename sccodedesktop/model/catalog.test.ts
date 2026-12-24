/** The public model catalogue, read as providers this layer can reach: protocol, address, models and their windows. */

import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { readCatalog, trimCatalog } from './catalog.ts';
import { shippedCatalog } from './shipped.ts';

/** In the shape the public catalogue has (`api.json`), cut down. */
const SAMPLE = {
  anthropic: { id: 'anthropic', name: 'Anthropic', npm: '@ai-sdk/anthropic', env: ['ANTHROPIC_API_KEY'], models: { 'claude-x': { id: 'claude-x', name: 'Claude X', reasoning: true, limit: { context: 200000, output: 64000 }, modalities: { input: ['text', 'image'] } } } },
  someproxy: { id: 'someproxy', name: 'Some Proxy', npm: '@ai-sdk/anthropic', api: 'https://proxy.example/anthropic/v1', models: { m: { id: 'm', limit: { context: 128000 } } } },
  compatible: { id: 'compatible', name: 'Compatible', npm: '@ai-sdk/openai-compatible', api: 'https://api.compatible.example/v1', env: ['COMPAT_KEY'], models: { 'c-1': { id: 'c-1', name: 'C One', limit: { context: 64000, output: 8000 }, modalities: { input: ['text'] } } } },
  google: { id: 'google', name: 'Google', npm: '@ai-sdk/google', models: { g: { id: 'g', limit: { context: 1000000 } } } },
  vertex: { id: 'vertex', name: 'Vertex', npm: '@ai-sdk/google-vertex', models: { v: { id: 'v' } } },
  unknown: { id: 'unknown', name: 'Unknown', npm: '@someone/special-sdk', api: 'https://special.example', models: { u: { id: 'u' } } },
  nowhere: { id: 'nowhere', name: 'Nowhere', npm: '@ai-sdk/openai-compatible', models: { n: { id: 'n' } } },
};

describe('the model catalogue', () => {
  it('providers whose protocol can be told, with their address (an Anthropic one without the /v1 its SDK adds) and models', () => {
    const providers = readCatalog(SAMPLE);
    expect(providers.map((one) => one.id)).toEqual(['anthropic', 'compatible', 'google', 'someproxy']);
    expect(providers.find((one) => one.id === 'anthropic')).toEqual({
      id: 'anthropic', name: 'Anthropic', protocol: 'anthropic', keyNames: ['ANTHROPIC_API_KEY'],
      models: [{ id: 'claude-x', name: 'Claude X', window: 200000, output: 64000, thinking: true, pictures: true }],
    });
    expect(providers.find((one) => one.id === 'someproxy')).toMatchObject({ protocol: 'anthropic', baseUrl: 'https://proxy.example/anthropic' });
    expect(providers.find((one) => one.id === 'compatible')).toMatchObject({ protocol: 'openai', baseUrl: 'https://api.compatible.example/v1', models: [{ id: 'c-1', name: 'C One', window: 64000, output: 8000, thinking: false, pictures: false }] });
    expect(providers.find((one) => one.id === 'google')).toMatchObject({ protocol: 'google-genai', models: [{ id: 'g', window: 1000000 }] });
  });

  it('of each model: whether it calls tools, when it came out, that it is being taken away; those that do not answer in words are left out', () => {
    const [provider] = readCatalog({ one: { id: 'one', name: 'One', npm: '@ai-sdk/openai-compatible', api: 'https://one.example/v1', doc: 'https://one.example/docs', models: {
      new: { id: 'new', tool_call: true, release_date: '2026-08-26', modalities: { input: ['text'], output: ['text'] } },
      old: { id: 'old', tool_call: false, status: 'deprecated' },
      drawing: { id: 'drawing', modalities: { input: ['text'], output: ['image'] } },
      vectors: { id: 'vectors', type: 'embedding', modalities: { output: ['text'] } },
    } } });
    expect(provider).toMatchObject({ doc: 'https://one.example/docs' });
    expect(provider?.models).toEqual([
      { id: 'new', thinking: false, pictures: false, tools: true, released: '2026-08-26' },
      { id: 'old', thinking: false, pictures: false, tools: false, deprecated: true },
    ]);
  });

  it('a model its provider serves another way carries that way; one served in a way not known is left out', () => {
    const [provider] = readCatalog({ many: { id: 'many', name: 'Many', npm: '@ai-sdk/openai-compatible', api: 'https://many.example/v1', models: {
      plain: { id: 'plain' },
      messages: { id: 'messages', provider: { npm: '@ai-sdk/anthropic', api: 'https://many.example/anthropic/v1' } },
      responses: { id: 'responses', provider: { npm: '@ai-sdk/openai' } },
      generate: { id: 'generate', provider: { npm: '@ai-sdk/google', api: 'https://many.example/v1beta' } },
      moved: { id: 'moved', provider: { api: 'https://eu.many.example/v1' } },
      strange: { id: 'strange', provider: { npm: '@someone/special-sdk' } },
    } } });
    expect(provider?.models.map(({ id, protocol, baseUrl }) => [id, protocol, baseUrl])).toEqual([
      ['plain', undefined, undefined],
      ['messages', 'anthropic', 'https://many.example/anthropic'],
      ['responses', 'openai_responses', undefined],
      ['generate', 'google-genai', 'https://many.example'],
      ['moved', undefined, 'https://eu.many.example/v1'],
    ]);
  });

  it('what is not a catalogue gives nothing, not an error', () => {
    expect(readCatalog(null)).toEqual([]);
    expect(readCatalog('text')).toEqual([]);
    expect(readCatalog({ broken: 5 })).toEqual([]);
  });

  it('a service whose SDK has an address of its own is reached there', () => {
    const own = readCatalog({ a: { npm: '@ai-sdk/xai', models: {} }, b: { npm: '@ai-sdk/groq', models: {} }, c: { npm: '@ai-sdk/groq', api: 'https://else.example/v1', models: {} } });
    expect(own.map(({ id, protocol, baseUrl }) => [id, protocol, baseUrl])).toEqual([['a', 'openai', 'https://api.x.ai/v1'], ['b', 'openai', 'https://api.groq.com/openai/v1'], ['c', 'openai', 'https://else.example/v1']]);
  });
});

describe('the catalogue as it is kept', () => {
  it('without what is not read: nothing read from it is lost, whatever it holds', () => {
    const whole = { ...SAMPLE, compatible: { ...SAMPLE.compatible, description: 'long words', models: { 'c-1': { ...SAMPLE.compatible.models['c-1'], description: 'long words', cost: { input: 2 }, family: 'c', experimental: { modes: {} } } } } };
    const trimmed = trimCatalog(whole);
    expect(readCatalog(trimmed)).toEqual(readCatalog(whole));
    expect(JSON.stringify(trimmed)).not.toMatch(/long words|cost|family|experimental/);
    // What this layer cannot reach is not kept.
    expect(Object.keys(trimmed as object)).not.toContain('unknown');
    const value = fc.oneof(fc.string(), fc.integer(), fc.boolean(), fc.constant(null), fc.array(fc.string()), fc.dictionary(fc.string(), fc.string()));
    const field = (...some: unknown[]) => fc.option(fc.oneof(...some.map((one) => fc.constant(one)), value), { nil: undefined });
    const model = fc.record({
      id: field('m'), name: field('M'), type: field('embedding', 'chat'), reasoning: field(true, false), reasoning_options: field([{ type: 'effort', values: ['low', 'high'] }], [{ type: 'toggle' }], [{ type: 'budget_tokens', min: 1024, max: 32000 }]),
      tool_call: field(true, false), release_date: field('2026-08-26'), status: field('deprecated'), limit: field({ context: 1000, output: 100, input: 900 }), modalities: field({ input: ['text', 'image'], output: ['text'] }, { output: ['image'] }),
      provider: field({ npm: '@ai-sdk/anthropic', api: 'https://many.example/anthropic/v1' }, { npm: '@ai-sdk/openai', shape: 'completions' }, { npm: '@someone/special-sdk' }), description: field('long words'),
    });
    const service = fc.record({ id: field('s'), name: field('S'), npm: field('@ai-sdk/anthropic', '@ai-sdk/openai-compatible', '@ai-sdk/openai', '@ai-sdk/groq', '@someone/special-sdk'), api: field('https://many.example/v1'), env: field(['KEY']), doc: field('https://many.example/docs'), models: fc.oneof(fc.dictionary(fc.string(), fc.oneof(model, value)), value) });
    fc.assert(fc.property(fc.oneof(fc.dictionary(fc.string(), fc.oneof(service, value)), value), (any) => {
      expect(readCatalog(trimCatalog(any))).toEqual(readCatalog(any));
    }), { numRuns: 400 });
  });

  it('one comes with the program: dated, and as good as the one it was made from', () => {
    const shipped = shippedCatalog();
    expect(Date.parse(shipped?.at ?? '')).toBeGreaterThan(Date.parse('2026-12-01'));
    const services = readCatalog(shipped?.catalog);
    expect(services.length).toBeGreaterThan(200);
    expect(services.every((one) => one.models.length > 0 || one.name !== '')).toBe(true);
    expect(services.some((one) => one.models.some((model) => model.ways !== undefined && model.window !== undefined))).toBe(true);
  });
});
