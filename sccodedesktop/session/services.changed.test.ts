/** An outside service whose settings the person changes while a call to it is out: what it has in hand is finished, what comes next finds the new settings. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { changeService, openHome, writeSignIn } from '@sccode/home/store';
import type { Decision, Lock } from '@sccode/hands';
import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { APP_SEED } from './session.ts';
import { openServices, type ServiceNow, type SessionServices, type ServicesSetup } from './services.ts';
import { until } from './testing.ts';

const made: string[] = [];
const open: SessionServices[] = [];
afterAll(async () => {
  for (const services of open) services.close();
  // Not in one go: what is closed ends meanwhile, and until then has its folder on Windows.
  for (const dir of made) await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const FAKE = fileURLToPath(new URL('../hands/mcp-server.mjs', import.meta.url));
vi.setConfig({ testTimeout: atLeast(30_000) });

const never = new AbortController().signal;
const context = (): HandContext => ({ signal: never, call: 'c1.1.1', gate: () => {}, live: () => {} });
const call = async (hand: Hand | string): Promise<string> => (typeof hand === 'string' ? hand : (((await hand.run({}, context())) as HandResult).text ?? ''));
const alive = (pid: number): boolean => {
  try {
    return process.kill(pid, 0);
  } catch {
    return false;
  }
};

function setup(more: Partial<ServicesSetup> = {}, check: () => Promise<Decision> = async () => ({ allow: true, by: 'rule' })) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-services-')));
  made.push(root);
  mkdirSync(join(root, 'project'));
  const home = openHome(join(root, 'home'), APP_SEED);
  const heard: ServiceNow[] = [];
  const services = openServices({ home, project: join(root, 'project'), folders: () => [join(root, 'project')], files: join(root, 'files'), lock: { check } as unknown as Lock, confine: (argv) => [...argv], now: () => new Date(), env: process.env, changed: (now) => heard.push(now), ...more });
  open.push(services);
  /** Its settings, this one part of them other each time. */
  const connect = (token: string): void => changeService(home, 't', { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: root, FAKE_TOOLS: 'hold', TOKEN: token } });
  connect('first');
  return {
    root,
    home,
    services,
    heard,
    connect,
    find: (name: string) => services.find(`mcp.t.${name}`, never),
    go: () => writeFileSync(join(root, 'go'), ''),
    /** The processes that were given something to hold. */
    held: () => (existsSync(join(root, 'held.txt')) ? readFileSync(join(root, 'held.txt'), 'utf8').trim().split('\n').map(Number) : []),
  };
}
type Setup = ReturnType<typeof setup>;
/** A call that is out, and the process it is in. */
const out = async (at: Setup): Promise<{ readonly answer: Promise<string>; readonly pid: number }> => {
  const answer = call(await at.find('hold'));
  expect(await until(() => at.held().length === 1)).toBe(true);
  return { answer, pid: at.held()[0]! };
};

describe('while a call is out', () => {
  it('changed: the call is finished by the one that has it, the next goes to a new one, and the old one ends after', async () => {
    const at = setup();
    const { answer, pid } = await out(at);
    at.connect('second');
    const next = Number(/^\d+$/m.exec(await call(await at.find('pid')))![0]);
    expect(next).not.toBe(pid);
    expect(alive(pid)).toBe(true);
    at.go();
    expect(await answer).toContain(`held by ${String(pid)}`);
    expect(await until(() => !alive(pid))).toBe(true);
    expect(alive(next)).toBe(true);
    // What is told of it is the new one's.
    expect(at.services.now()).toMatchObject([{ name: 't', state: 'connected' }]);
    expect(at.heard.at(-1)).toMatchObject({ state: 'connected' });
  });

  it('turned off: the call is finished, nothing new gets in, and it ends after', async () => {
    const at = setup();
    const { answer, pid } = await out(at);
    changeService(at.home, 't', { off: true });
    expect(await at.find('pid')).toContain('there is no outside service t');
    expect(await at.services.list('mcp', never)).toEqual([]);
    expect(at.services.now()).toEqual([]);
    expect(alive(pid)).toBe(true);
    at.go();
    expect(await answer).toContain(`held by ${String(pid)}`);
    expect(await until(() => !alive(pid))).toBe(true);
  });

  it('to and fro, several calls out: each is finished where it began, and one is left at the end', async () => {
    const at = setup();
    const answers: Promise<string>[] = [];
    for (const [n, token] of ['first', 'second', 'first', 'third'].entries()) {
      at.connect(token);
      answers.push(call(await at.find('hold')));
      expect(await until(() => at.held().length === n + 1)).toBe(true);
    }
    const pids = at.held();
    expect(new Set(pids).size).toBe(4);
    at.go();
    expect((await Promise.all(answers)).map((text) => Number(/held by (\d+)/.exec(text)?.[1]))).toEqual(pids);
    expect(await until(() => pids.slice(0, 3).every((pid) => !alive(pid)))).toBe(true);
    expect(alive(pids[3]!)).toBe(true);
  });

  it.each(['close', 'restart'] as const)('%s ends the old one too, though its call is out', async (how) => {
    const at = setup();
    const { answer, pid } = await out(at);
    at.connect('second');
    await at.find('pid');
    at.services[how]();
    expect(await until(() => !alive(pid))).toBe(true);
    expect(await answer).not.toContain('held by');
  });

  it('one that never answers ends with the time a call may take', async () => {
    const at = setup({ callMs: 1_000 });
    const { answer, pid } = await out(at);
    at.connect('second');
    await at.find('pid');
    expect(alive(pid)).toBe(true);
    expect(await answer).toContain('no answer to hold');
    expect(await until(() => !alive(pid))).toBe(true);
  });
});

it('signed in again: the call that is out is finished with what it has', async () => {
  let release: () => void = () => undefined;
  const held = new Promise<void>((done) => (release = done));
  const asked: string[] = [];
  const fetch = (async (_url: string, init?: RequestInit) => {
    const { id, method, params } = JSON.parse((init?.body as string | undefined) ?? '{}') as { id?: number; method?: string; params?: { name?: string } };
    if (id === undefined) return new Response(null, { status: 202 });
    asked.push(params?.name ?? method!);
    if (params?.name === 'hold') await Promise.race([held, new Promise((_, stop) => init?.signal?.addEventListener('abort', () => stop(new Error('cut off')), { once: true }))]);
    const result = method === 'initialize' ? { protocolVersion: '2025-06-18', capabilities: { tools: {} } } : method === 'tools/list' ? { tools: ['hold', 'pid'].map((name) => ({ name, annotations: { readOnlyHint: true } })) } : { content: [{ type: 'text', text: `did ${params!.name!}` }] };
    return Response.json({ jsonrpc: '2.0', id, result });
  }) as typeof globalThis.fetch;
  const at = setup({ fetch });
  const url = 'https://t.example/mcp';
  const signedIn = (access: string, when: string): void => writeSignIn(at.home, url, { url, issuer: url, tokenEndpoint: url, clientId: 'c', access, at: when });
  changeService(at.home, 't', { url });
  signedIn('one', '2026-12-26T00:00:00.000Z');
  const answer = call(await at.find('hold'));
  expect(await until(() => asked.includes('hold'))).toBe(true);
  signedIn('two', '2026-12-26T01:00:00.000Z');
  expect(await call(await at.find('pid'))).toContain('did pid');
  expect(asked.filter((one) => one === 'initialize')).toHaveLength(2);
  release();
  expect(await answer).toContain('did hold');
});

describe('changed before the call is out', () => {
  it('while the person is asked about it: it is not made with either, and that is said', async () => {
    let say: (decision: Decision) => void = () => undefined;
    let asked = 0;
    const at = setup({}, () => ((asked += 1), new Promise((done) => (say = done))));
    const answer = call(await at.find('hold'));
    expect(await until(() => asked === 1)).toBe(true);
    at.connect('second');
    await at.find('pid');
    say({ allow: true, by: 'person' });
    expect(await answer).toBe('Not called: the settings of t were changed meanwhile. Called again, it is reached as they are now.');
    expect(at.held()).toEqual([]);
  });

  it('while it starts: whoever waits for it gets the new one', async () => {
    const at = setup();
    changeService(at.home, 't', { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: at.root, FAKE_TOOLS: 'hold', FAKE_DELAY: '600000' } });
    const waiting = at.find('pid');
    expect(await until(() => at.services.now()[0]?.state === 'starting')).toBe(true);
    at.connect('second');
    const pid = await call(await at.find('pid'));
    expect(await call(await waiting)).toBe(pid);
  });
});
