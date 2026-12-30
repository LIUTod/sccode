/** Which thinking levels each of the person's models has: from its connection, the kept catalogue, its name; and what a model is made with. */

import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Model } from '@sccode/kernel';
import { afterEach, describe, expect, it } from 'vitest';

import { openHost, type Host } from './host.ts';
import type { Response } from './protocol.ts';
import { posixShell } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterEach(async () => {
  for (const host of hosts.splice(0)) await host.close();
  for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const model = (id: string, options?: unknown): Record<string, unknown> => ({ id, reasoning: options !== undefined, ...(options === undefined ? {} : { reasoning_options: options }) });
const CATALOG = {
  one: { id: 'one', name: 'One', npm: '@ai-sdk/openai-compatible', api: 'https://one.example/v1', models: { large: model('large', [{ type: 'effort', values: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] }]), plain: model('plain'), always: model('always', []) } },
  two: { id: 'two', name: 'Two', npm: '@ai-sdk/openai-compatible', api: 'https://two.example/v1', models: { 'maker/large': model('maker/large', [{ type: 'effort', values: ['low', 'high'] }]), 'maker/rare': model('maker/rare', [{ type: 'toggle' }]) } },
};

function open(models: Record<string, unknown>, catalog?: unknown): { host: Host; asked: Record<string, unknown>; root: string } {
  const root = mkdtempSync(join(tmpdir(), 'sccode-levels-'));
  made.push(root);
  mkdirSync(join(root, 'project'));
  mkdirSync(join(root, '.sccode', 'derived'), { recursive: true });
  if (catalog !== undefined) writeFileSync(join(root, '.sccode', 'derived', 'model-catalog.json'), JSON.stringify({ at: new Date().toISOString(), catalog }));
  writeFileSync(join(root, '.sccode', 'models.json'), JSON.stringify({ default: Object.keys(models)[0], models }));
  const asked: Record<string, unknown> = {};
  const host = openHost({ home: join(root, '.sccode'), confinement: { bwrap: undefined, seatbelt: undefined } as never, connect: (name, settings) => ((asked[name] = settings), { model: { ask: async () => ({ failure: 'refused', kind: 'request', message: '' }) } as unknown as Model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => {});
  hosts.push(host);
  return { host, asked, root };
}
const shown = async (host: Host): Promise<Record<string, unknown>> => {
  const { settings } = (await host.handle({ id: 1, kind: 'settings' })) as Extract<Response, { settings: unknown }>;
  return Object.fromEntries(Object.entries(settings.models).map(([name, { levels, usual }]) => [name, [levels, usual]]));
};

describe('the thinking levels of the models set up', () => {
  it('from the connection itself, the catalogue at its address, the catalogue by its name elsewhere, or its own name', async () => {
    const { host } = open({
      own: { protocol: 'openai', model: 'x', ways: { efforts: ['low', 'high', 'max'] } },
      here: { protocol: 'openai', model: 'large', baseUrl: 'https://one.example/v1/' },
      elsewhere: { protocol: 'openai', model: 'rare', baseUrl: 'https://gateway.example/v1' },
      plain: { protocol: 'openai', model: 'plain', baseUrl: 'https://one.example/v1' },
      always: { protocol: 'openai', model: 'always', baseUrl: 'https://one.example/v1' },
      claude: { protocol: 'anthropic', model: 'claude-opus-5-6' },
      unknown: { protocol: 'openai', model: 'nobody-knows', baseUrl: 'http://127.0.0.1:1234/v1' },
    }, CATALOG);
    expect(await shown(host)).toEqual({
      own: [['low', 'high', 'max'], 'high'],
      here: [['off', 'low', 'medium', 'high', 'xhigh', 'max'], 'medium'],
      elsewhere: [['off', 'on'], 'on'],
      plain: [[], undefined],
      always: [['on'], 'on'],
      claude: [['low', 'medium', 'high', 'xhigh', 'max'], 'medium'],
      unknown: [undefined, undefined],
    });
  });

  it('a name its service made of another: that one\'s levels, and which it is taken for', async () => {
    const options = (values: readonly string[]) => [{ type: 'effort', values }];
    const { host } = open(
      Object.fromEntries(['near-4.1-flash-1214-tuned', '[k]near-4.1-flash', 'near-4-1-flash-high', 'near-4.1-flash (fast)', 'maker/near-4.1-flash:free', 'near-4.1-pro', 'near', 'other-2-x'].map((name) => [name, { protocol: 'openai', model: name, baseUrl: 'https://gateway.example/v1' }])),
      { one: { ...CATALOG.one, models: { 'near-4.1-flash': model('near-4.1-flash', options(['none', 'low', 'high', 'max'])), 'near-4.1': model('near-4.1', options(['low', 'high'])), 'other-2': model('other-2') } } },
    );
    const { settings } = (await host.handle({ id: 1, kind: 'settings' })) as Extract<Response, { settings: unknown }>;
    const flash = [['off', 'low', 'high', 'max'], 'near-4.1-flash'];
    expect(Object.fromEntries(Object.entries(settings.models).map(([name, { levels, like }]) => [name, [levels, like]]))).toEqual({
      'near-4.1-flash-1214-tuned': flash,
      '[k]near-4.1-flash': flash,
      'near-4-1-flash-high': flash,
      'near-4.1-flash (fast)': flash,
      'maker/near-4.1-flash:free': flash,
      'near-4.1-pro': [['low', 'high'], 'near-4.1'],
      // No version in it: too little to go by. And that a similar one does not think is not said of this one.
      near: [undefined, undefined],
      'other-2-x': [undefined, undefined],
    });
  });

  it('a model is made with what is known of it, and the catalogue pulled later is read again', async () => {
    // A name the catalogue that comes with the program does not have either.
    const { host, asked, root } = open({ main: { protocol: 'openai', model: 'not-out-yet', baseUrl: 'https://one.example/v1' } });
    expect(await shown(host)).toEqual({ main: [undefined, undefined] });
    const file = join(root, '.sccode', 'derived', 'model-catalog.json');
    writeFileSync(file, JSON.stringify({ at: new Date().toISOString(), catalog: CATALOG }).replaceAll('"large"', '"not-out-yet"'));
    utimesSync(file, new Date(), new Date(Date.now() + 5000));
    await host.handle({ id: 2, kind: 'open', project: join(root, 'project') });
    expect(asked['main']).toMatchObject({ ways: { efforts: ['none', 'low', 'medium', 'high', 'xhigh', 'max'] } });
  });

  it('kept when chosen from the catalogue, never what only the window was told', async () => {
    const { host } = open({ main: { protocol: 'openai', model: 'm' } });
    const settings = { protocol: 'openai', model: 'n', ways: { toggle: true }, levels: ['off'], usual: 'off' } as never;
    await host.handle({ id: 2, kind: 'connections', change: { put: 'second', settings, add: true } });
    const { settings: now } = (await host.handle({ id: 3, kind: 'settings' })) as Extract<Response, { settings: unknown }>;
    expect(now.models['second']).toMatchObject({ ways: { toggle: true }, levels: ['off', 'on'], usual: 'on' });
  });

  it('whether what its service has read holds when the level is changed: only where its own pages say so', async () => {
    const sol = { protocol: 'openai_responses', model: 'gpt-6-sol' };
    const { host } = open({ own: sol, before: { ...sol, model: 'gpt-5.6' }, relay: { ...sol, baseUrl: 'https://relay.example/v1' }, signed: { ...sol, plan: 'chatgpt' }, chat: { protocol: 'openai', model: 'gpt-6-sol' }, still: { ...sol, thinks: false } });
    const { settings } = (await host.handle({ id: 1, kind: 'settings' })) as Extract<Response, { settings: unknown }>;
    expect(Object.entries(settings.models).flatMap(([name, { keeps }]) => (keeps === true ? [name] : []))).toEqual(['own']);
  });

  it('its longest answer: what the catalogue says at its address, the least said of its name elsewhere, or what the settings say', async () => {
    const long = (id: string, output: number): Record<string, unknown> => ({ ...model(id), limit: { context: 200_000, output } });
    const { host, asked } = open(
      {
        here: { protocol: 'openai', model: 'long', baseUrl: 'https://one.example/v1' },
        elsewhere: { protocol: 'openai', model: 'long', baseUrl: 'https://gateway.example/v1' },
        own: { protocol: 'openai', model: 'long', baseUrl: 'https://one.example/v1', output: 9_000 },
        unknown: { protocol: 'openai', model: 'nobody-knows', baseUrl: 'https://one.example/v1' },
      },
      { one: { ...CATALOG.one, models: { long: long('long', 64_000) } }, two: { ...CATALOG.two, models: { 'maker/long': long('maker/long', 32_000) } } },
    );
    for (const name of ['here', 'elsewhere', 'own', 'unknown']) await host.handle({ id: 2, kind: 'test-model', name });
    expect(Object.fromEntries(Object.entries(asked).map(([name, settings]) => [name, (settings as { output?: number }).output]))).toEqual({ here: 64_000, elsewhere: 32_000, own: 9_000, unknown: undefined });
  });

  it('the longest answer of Claude over its own protocol is known by its name: what others say of theirs is not taken for its', async () => {
    const claude = (protocol: string, baseUrl?: string) => ({ protocol, model: 'claude-sonnet-5', ...(baseUrl === undefined ? {} : { baseUrl }) });
    const long = (output: number) => ({ 'claude-sonnet-5': { ...model('claude-sonnet-5'), limit: { context: 200_000, output } } });
    const { host, asked } = open(
      { listed: claude('anthropic', 'https://three.example'), relay: claude('anthropic', 'https://relay.example'), chat: claude('openai', 'https://relay.example/v1') },
      { three: { id: 'three', name: 'Three', npm: '@ai-sdk/anthropic', api: 'https://three.example/v1', models: long(64_000) }, four: { id: 'four', name: 'Four', npm: '@ai-sdk/anthropic', api: 'https://four.example/v1', models: long(8_000) } },
    );
    for (const name of ['listed', 'relay', 'chat']) await host.handle({ id: 2, kind: 'test-model', name });
    expect(Object.fromEntries(Object.entries(asked).map(([name, settings]) => [name, (settings as { output?: number }).output]))).toEqual({ listed: 64_000, relay: undefined, chat: 8_000 });
  });
});
