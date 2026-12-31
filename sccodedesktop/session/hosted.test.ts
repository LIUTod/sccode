/** Which service's own search is asked when no search page can be read (`hosted.ts`), and that it is counted. */

import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openHome } from '@sccode/home/store';
import type { Answer, Model } from '@sccode/kernel';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { takeAway } from '../hands/testing.ts';
import { atLeast } from '../limits.ts';
import { hostedSearch } from './hosted.ts';
import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell } from './testing.ts';
import { readSpent } from './usage.ts';

const roots: string[] = [];
afterEach(() => void vi.unstubAllGlobals());
afterAll(() => takeAway(roots));

const messages = { protocol: 'anthropic', model: 'claude-made-up', baseUrl: 'https://one.example' };
const responses = { protocol: 'openai_responses', model: 'gpt-made-up', baseUrl: 'https://two.example/v1' };
const other = { protocol: 'openai', model: 'other', baseUrl: 'https://three.example/v1' };
const near = { protocol: 'openai', model: 'other', baseUrl: 'http://127.0.0.1:11434/v1' };

function setup(models: Readonly<Record<string, object>>, named: string, more: object = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-hosted-'));
  roots.push(root);
  const home = openHome(join(root, 'home'), APP_SEED);
  writeFileSync(home.models, JSON.stringify({ default: Object.keys(models)[0], models, ...more }));
  writeFileSync(home.keys, JSON.stringify(Object.fromEntries(Object.keys(models).map((name) => [name, ['made', 'up'].join('-')]))));
  const asked: string[] = [];
  const get = (async (url: string) => {
    asked.push(url);
    return new Response(JSON.stringify({ model: 'claude-made-up', content: [{ type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://docs.example/', title: 'Docs' }] }], usage: { input_tokens: 900, output_tokens: 40 } }));
  }) as unknown as typeof fetch;
  return { home, asked, search: hostedSearch({ home, model: () => named, project: '/work/shop', day: () => '2026-01-02', fetch: get }) };
}

describe('the search of a model\'s service', () => {
  it('the session\'s own is asked, and what it used is noted with the rest of sccode\'s own', async () => {
    const { home, asked, search } = setup({ main: other, second: messages }, 'second');
    const its = search()!;
    expect(its).toMatchObject({ name: 'The model service (one.example)', url: 'https://one.example/v1/messages' });
    expect(await its.ask('tray', new AbortController().signal)).toEqual({ found: [{ title: 'Docs', url: 'https://docs.example/', text: '' }] });
    expect(asked).toEqual(['https://one.example/v1/messages']);
    expect(readSpent(home)).toMatchObject([{ day: '2026-01-02', what: 'search', model: 'second', project: '/work/shop', spent: [900, 40, 0, 0, 1] }]);
  });

  it('where its own has none: that for the small work, then the default; no other the person set up', () => {
    expect(setup({ main: messages, small: responses, own: other }, 'own', { background: 'small' }).search()?.name).toBe('The model service (two.example)');
    expect(setup({ main: messages, own: other }, 'own').search()?.name).toBe('The model service (one.example)');
    expect(setup({ main: other, second: messages }, 'main').search()).toBeUndefined();
  });

  it('what is said to a model at hand goes to no other service; none either when the settings cannot be read', () => {
    expect(setup({ main: messages, own: near }, 'own').search()).toBeUndefined();
    const { home, search } = setup({ main: messages }, 'main');
    writeFileSync(home.models, '{');
    expect(search()).toBeUndefined();
  });
});

it('what a search used counts in the budget of the session it was for, opened again too', { timeout: atLeast(60_000) }, async () => {
  const { home } = setup({ main: messages }, 'main');
  const usage = { input_tokens: 900, output_tokens: 40 };
  vi.stubGlobal('fetch', async (url: string | URL) =>
    String(url).startsWith('https://one.example') ? new Response(JSON.stringify({ model: 'claude-made-up', content: [{ type: 'web_search_tool_result', content: [{ type: 'web_search_result', url: 'https://docs.example/', title: 'Docs' }] }], usage })) : new Response('<form id="challenge-form">', { status: 202 }),
  );
  const project = join(home.root, '..', 'project');
  mkdirSync(project);
  const steps: Answer[] = [{ said: [], calls: [{ tool: 'shell', args: { command: `sccode call web.search '{"query":"tray"}'` } }], cost: { in: 10, out: 0 }, finish: 'calls' }];
  const model: Model = { ask: async () => steps.shift() ?? { said: [{ type: 'text', text: 'Found.' }], calls: [], cost: { in: 10, out: 0 }, finish: 'end' } };
  const begin = (id?: string): Session => {
    const session: Session = openSession({
      home,
      project,
      model,
      ...(id === undefined ? {} : { id }),
      snapshots: false,
      shell: posixShell,
      confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
      env: { ...process.env, SCCODE_BROWSER: process.execPath },
      hostedSearch: hostedSearch({ home, model: () => 'main', project, day: () => '2026-01-02', session: () => session.id }),
    });
    return session;
  };
  const session = begin();
  session.setBudget(500);
  // Ten of its own, and then more than there is with the search.
  expect(await session.send('look for it')).toMatchObject({ reason: 'budget' });
  expect(session.spent()).toEqual({ all: 950, beside: 940, limit: 500 });
  await session.close();
  const again = begin(session.id);
  expect(again.spent()).toMatchObject({ all: 950, beside: 940 });
  await again.close();
  expect(readSpent(home)).toMatchObject([{ day: '2026-01-02', what: 'search', session: session.id, spent: [900, 40, 0, 0, 1] }]);
});

it('in a session, web.search asks it when the search page is a check', { timeout: atLeast(60_000) }, async () => {
  vi.stubGlobal('fetch', async () => new Response('<form id="challenge-form">', { status: 202 }));
  const { home } = setup({ main: messages }, 'main');
  const project = join(home.root, '..', 'project');
  mkdirSync(project);
  const steps: Answer[] = [{ said: [], calls: [{ tool: 'shell', args: { command: `sccode call web.search '{"query":"tray"}'` } }], cost: {}, finish: 'calls' }, { said: [{ type: 'text', text: 'Found.' }], calls: [], cost: {}, finish: 'end' }];
  const model: Model = { ask: async () => steps.shift()! };
  const queries: string[] = [];
  const session = openSession({
    home,
    project,
    model,
    snapshots: false,
    shell: posixShell,
    confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
    // A program that is no browser, and ends at once: a name that is not there would leave it to look for this computer's own.
    env: { ...process.env, SCCODE_BROWSER: process.execPath },
    hostedSearch: () => ({ name: 'The model service (one.example)', url: 'https://one.example/v1/messages', ask: async (query) => (queries.push(query), { found: [{ title: 'Docs', url: 'https://docs.example/', text: '' }] }) }),
  });
  try {
    await session.send('look for it');
    const result = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    expect(result).toMatchObject({ ok: true, text: expect.stringContaining('The model service (one.example): 1 result for "tray".') as unknown });
    expect(queries).toEqual(['tray']);
  } finally {
    await session.close();
  }
});
