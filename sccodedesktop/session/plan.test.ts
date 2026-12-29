import type { Server } from 'node:http';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zstdDecompressSync } from 'node:zlib';

import { openHome, readSignIn, writeSignIn, type Home } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import { connect } from '@sccode/model';
import { afterEach, expect, it, vi } from 'vitest';

import { openHost } from './host.ts';
import { listed, openPlan, PLAN_AT, planKeys, planned, type Plan } from './plan.ts';
import { quotaIn, readQuota } from './planquota.ts';
import { APP_SEED } from './session.ts';
import { posixShell } from './testing.ts';

/** The servers opened, for a request to be handed to where a computer lets no program reach another. */
const servers: Server[] = [];
vi.mock('node:http', async (real) => {
  const http = await real<typeof import('node:http')>();
  return { ...http, createServer: (...given: Parameters<typeof http.createServer>) => (servers.push(http.createServer(...given)), servers.at(-1)) };
});
const handed = (to: URL): void => void servers.at(-1)!.emit('request', { url: to.pathname + to.search } as never, { writeHead: () => undefined, end: () => undefined } as never);

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const made: string[] = [];
afterEach(() => {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const home = (): Home => {
  const root = mkdtempSync(join(tmpdir(), 'sccode-plan-'));
  made.push(root);
  return openHome(join(root, '.sccode'), APP_SEED);
};
const PAGE = { title: 'sccode', done: 'done', failed: 'failed' };
const USES = 'openid email chatgpt.tokens.use.direct';
const json = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** The accounts' side: what it was asked, and what it gives. */
function accounts(given: { scope?: string; nonce?: string; refused?: boolean } = {}) {
  const asked: { url: string; form: Record<string, string> }[] = [];
  let nonce = '';
  const ask: typeof fetch = async (to, init) => {
    const url = String(to);
    const form = Object.fromEntries(new URLSearchParams(String(init?.body ?? '')));
    asked.push({ url, form });
    if (url.endsWith('/revoke')) return json({});
    if (given.refused === true) return json({ error: 'invalid_grant' }, 400);
    const who = Buffer.from(JSON.stringify({ aud: form['client_id'], nonce: given.nonce ?? nonce, email: 'ada@example.com' })).toString('base64url');
    return json({ access_token: `access-${String(asked.length)}`, refresh_token: `refresh-${String(asked.length)}`, expires_in: 3600, scope: given.scope ?? USES, id_token: `x.${who}.x` });
  };
  /** The person's browser: opens the page, and comes back from it. */
  const browser = async (address: string, extra: Record<string, string> = { code: 'the-code', client_id: 'client-7' }): Promise<URL> => {
    const page = new URL(address);
    nonce = page.searchParams.get('nonce') ?? '';
    const back = new URL(page.searchParams.get('redirect_uri')!);
    for (const [name, value] of Object.entries({ state: page.searchParams.get('state')!, ...extra })) back.searchParams.set(name, value);
    await fetch(back).catch(() => handed(back));
    return page;
  };
  return { asked, ask, browser };
}
const settled = async (plan: Plan): Promise<void> => {
  for (let n = 0; n < 200 && plan.view().state === 'waiting'; n += 1) await new Promise((done) => setTimeout(done, 5));
};

it('signed in: the page is asked for the use of the plan, the name given on the way back is the one gone by, and whose it is is known', async () => {
  const at = home();
  const service = accounts();
  const plan = openPlan({ home: at, changed: () => undefined, fetch: service.ask });
  expect(plan.view()).toEqual({ state: 'out' });
  const page = await service.browser(await plan.signIn(PAGE));
  await settled(plan);
  expect(page.origin + page.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
  expect(page.searchParams.get('client_id')).toBe('dynamic_agent_client');
  expect(page.searchParams.get('scope')).toContain('chatgpt.tokens.use.direct');
  expect(new URL(page.searchParams.get('redirect_uri')!).pathname).toBe('/auth/callback');
  expect(service.asked[0]!.form).toMatchObject({ client_id: 'client-7', grant_type: 'authorization_code', resource: PLAN_AT });
  expect(plan.view()).toEqual({ state: 'in', email: 'ada@example.com' });
  // Signed in again, it goes by the name it has.
  const again = await service.browser(await plan.signIn(PAGE));
  await settled(plan);
  expect([again.searchParams.get('client_id'), again.searchParams.get('login_hint'), again.searchParams.has('agent_name_hint')]).toEqual(['client-7', 'ada@example.com', false]);
  expect(again.searchParams.get('ext_agent_host_id')).toBe(page.searchParams.get('ext_agent_host_id'));
  plan.signOut();
  expect(plan.view()).toEqual({ state: 'out' });
  await new Promise((done) => setTimeout(done, 20));
  expect(service.asked.filter((one) => one.url.endsWith('/revoke')).length).toBeGreaterThan(0);
});

it('a yes to signing in without the use of the plan, a no, and an answer for another sign-in keep nothing', async () => {
  for (const [given, extra, why] of [[{ scope: 'openid email' }, undefined, { kind: 'withheld' }], [{}, { error: 'access_denied', error_description: 'not for this workspace' }, { kind: 'denied', detail: 'access_denied: not for this workspace' }], [{ nonce: 'of another' }, undefined, { kind: 'denied' }]] as const) {
    const at = home();
    const service = accounts(given);
    const plan = openPlan({ home: at, changed: () => undefined, fetch: service.ask });
    await service.browser(await plan.signIn(PAGE), extra);
    await settled(plan);
    expect(plan.view()).toMatchObject({ state: 'out', why });
    expect(readSignIn(at, PLAN_AT)).toBeUndefined();
  }
});

const grant = { url: PLAN_AT, issuer: 'https://auth.openai.com', tokenEndpoint: 'https://auth.openai.com/api/accounts/oauth/token', clientId: 'client-7', access: 'access-0', refresh: 'refresh-0', email: 'ada@example.com', at: '2026-01-01T00:00:00.000Z' };

it('a key that ends is renewed and keeps whose it is; refused for good, the sign-in has ended, and it is still known whose it was', async () => {
  const at = home();
  writeSignIn(at, PLAN_AT, { ...grant, expires: new Date(Date.now() - 1000).toISOString() });
  expect(await planKeys(at, accounts().ask).token()).toBe('access-1');
  expect(readSignIn(at, PLAN_AT)).toMatchObject({ access: 'access-1', refresh: 'refresh-1', email: 'ada@example.com', clientId: 'client-7' });
  expect(await planKeys(at, accounts({ refused: true }).ask).token(true)).toBeUndefined();
  const plan = openPlan({ home: at, changed: () => undefined });
  expect(plan.view()).toEqual({ state: 'ended', email: 'ada@example.com' });
  expect(await planKeys(at).token()).toBeUndefined();
});

it('a model of the plan is asked with the sign-in, once more with a new key when that is refused, and a long question goes packed', async () => {
  const at = home();
  writeSignIn(at, PLAN_AT, { ...grant, expires: new Date(Date.now() + 3_600_000).toISOString() });
  const seen: { key: string | null; packed: string | null; body: string }[] = [];
  const own = globalThis.fetch;
  globalThis.fetch = (async (to: Parameters<typeof fetch>[0], init?: RequestInit) => {
    const url = to instanceof Request ? to.url : String(to);
    if (url.includes('/oauth/token')) return accounts().ask(to as string, init);
    const headers = new Headers(init?.headers);
    const packed = headers.get('content-encoding');
    seen.push({ key: headers.get('authorization'), packed, body: packed === null ? String(init?.body) : zstdDecompressSync(init!.body as Uint8Array).toString('utf8') });
    if (seen.length === 1) return json({ error: { message: 'the key is not valid' } }, 401);
    return json({ error: { code: 'subscription_sharing_usage_limit_exceeded', message: 'There is no more of it for now.' } }, 429);
  }) as typeof fetch;
  try {
    const { model } = connect({ protocol: 'openai_responses', model: 'gpt-6-sol', baseUrl: PLAN_AT, ...planned(at, { plan: 'chatgpt', baseUrl: PLAN_AT }) }, { retries: 5, sleep: async () => undefined });
    const answer = await model.ask({ system: '', messages: [{ role: 'user', parts: [{ type: 'text', text: 'word '.repeat(200_000) }] }], tools: [] } as never, new AbortController().signal, () => undefined);
    expect(seen.map((one) => [one.key, one.packed])).toEqual([['Bearer access-0', 'zstd'], ['Bearer access-1', 'zstd']]);
    expect(seen[1]!.body).toContain('word word');
    // Used up: said as that, and not asked again and again.
    expect(answer).toMatchObject({ kind: 'quota' });
    await model.ask({ system: '', messages: [{ role: 'user', parts: [{ type: 'text', text: '字'.repeat(400_000) }] }], tools: [] } as never, new AbortController().signal, () => undefined);
    expect(seen.splice(2).map((one) => one.packed)).toEqual(['zstd']);
    writeSignIn(at, PLAN_AT, { ...grant, access: '' });
    expect(await model.ask({ system: '', messages: [], tools: [] } as never, new AbortController().signal, () => undefined)).toMatchObject({ failure: 'unavailable', kind: 'key' });
    expect(seen).toHaveLength(2);
  } finally {
    globalThis.fetch = own;
  }
});

it('the models are those the account shows a person and a program may ask', () => {
  const one = { slug: 'gpt-6-sol', display_name: 'GPT-6 Sol', visibility: 'list', supported_in_api: true, context_window: 272_000, input_modalities: ['text', 'image'] };
  expect(listed({ models: [one, { ...one, slug: 'hidden', visibility: 'hide' }, { ...one, slug: 'inside', supported_in_api: false }, { ...one, slug: 'words', input_modalities: ['text'] }] })).toEqual([
    { model: 'gpt-6-sol', name: 'GPT-6 Sol', window: 272_000, pictures: true },
    { model: 'words', name: 'GPT-6 Sol', window: 272_000, pictures: false },
  ]);
  expect(listed(null)).toEqual([]);
});

it('a model added from the plan stays one of it when it is kept', async () => {
  const at = home();
  const host = openHost({ home: at.root, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => undefined);
  const settings = { protocol: 'openai_responses', model: 'gpt-6-sol', baseUrl: PLAN_AT, service: 'ChatGPT', plan: 'chatgpt' as const };
  await host.handle({ id: 1, kind: 'connections', change: { put: 'sol', settings, add: true } });
  const answer = (await host.handle({ id: 2, kind: 'settings' })) as unknown as { settings: { models: Record<string, object> } };
  expect(answer.settings.models['sol']).toMatchObject({ ...settings, hasKey: false });
  await host.close();
});

const NOW = new Date('2026-01-01T00:00:00.000Z');
it('what is left is told by how long each stretch is, not by its place; a seat without any has its month', () => {
  const account = { account: { type: 'chatgpt', email: 'ada@example.com', planType: 'plus' } };
  const week = { usedPercent: 19.4, windowDurationMins: 10_080, resetsAt: 1_767_600_000 };
  expect(quotaIn(account, { rateLimits: { primary: week, secondary: { usedPercent: 38, windowDurationMins: 300, resetsAt: null }, planType: 'plus' }, rateLimitResetCredits: { availableCount: 1 } }, NOW)).toEqual({
    at: NOW.toISOString(), plan: 'plus', email: 'ada@example.com', resets: 1,
    limits: [{ minutes: 300, left: 62 }, { minutes: 10_080, left: 81, resetsAt: '2026-01-05T08:00:00.000Z' }],
  });
  expect(quotaIn(account, { rateLimits: { individualLimit: { remainingPercent: 40 } } }, NOW).limits).toEqual([{ minutes: 43_200, left: 40 }]);
  expect(quotaIn(undefined, undefined, NOW).limits).toEqual([]);
});

it('the program is asked in its own order, and let go; none there, none signed in, and one that says nothing are told apart', async () => {
  const known = (...ask: [string, ...string[]]) => ({ name: 'another', ask });
  const program = (type: string) => known(process.execPath, '-e', `
    let ready = false;
    require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
      const { id, method } = JSON.parse(line);
      const say = (result) => console.log(JSON.stringify({ id, result }));
      if (method === 'initialize') say({});
      else if (method === 'initialized') ready = true;
      else if (method === 'account/read' && ready) say({ account: ${type === '' ? 'null' : `{ type: '${type}', email: 'ada@example.com' }`} });
      else if (method === 'account/rateLimits/read') say({ rateLimits: { primary: { usedPercent: 90, windowDurationMins: 300 } } });
    });`);
  expect(await readQuota(process.env, () => NOW, program('chatgpt'))).toEqual({ program: 'another', quota: { at: NOW.toISOString(), email: 'ada@example.com', limits: [{ minutes: 300, left: 10 }] } });
  expect(await readQuota(process.env, () => NOW, program(''))).toMatchObject({ none: 'signed-out' });
  expect(await readQuota(process.env, () => NOW, known('sccode-no-such-program'))).toMatchObject({ none: 'no-program' });
  expect(await readQuota(process.env, () => NOW, known(process.execPath, '-e', 'setInterval(() => {}, 1000)'), 200)).toMatchObject({ none: 'failed' });
});

it('one that is not on the path is asked where it is kept inside an application', async () => {
  const answers = `require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => { const { id, method } = JSON.parse(line); if (id !== undefined) console.log(JSON.stringify({ id, result: method === 'account/read' ? { account: null } : {} })); });`;
  expect(await readQuota(process.env, () => NOW, { name: 'another', ask: ['sccode-no-such-program', '-e', answers], also: ['/no/such/place', process.execPath] })).toEqual({ program: 'another', none: 'signed-out' });
});

it('the sign-in goes to the service it is of, and to no other address', () => {
  const at = home();
  writeSignIn(at, PLAN_AT, grant);
  expect(planned(at, { plan: 'chatgpt', baseUrl: PLAN_AT }).token).toBeDefined();
  for (const to of [{ baseUrl: 'https://relay.example/v1' }, {}]) expect(planned(at, { plan: 'chatgpt', ...to })).toEqual({});
});

it('nothing of a sign-in is in what the settings say', () => {
  const at = home();
  writeSignIn(at, PLAN_AT, grant);
  expect(readFileSync(join(at.root, 'signins.json'), 'utf8')).toContain('access-0');
  expect(JSON.stringify(openPlan({ home: at, changed: () => undefined }).view())).not.toContain('access-0');
});
