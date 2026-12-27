/** What a face asks of the settings: connections changed one at a time, tried before they are saved, rules checked. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { readRecord, readRules, sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { openHost, type Host, type HostSetup } from '../host.ts';
import type { Notice, Request, Response, SettingsView } from '../protocol.ts';
import { posixShell, until } from '../testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { ms: 800, firstMs: 300 }, finish: 'end' });

/** A host whose models say which key they were made with; a key with "bad" in it is refused. */
function setup(more: Partial<HostSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-settings-'));
  made.push(root);
  const used: { name: string; model: string; key: string | undefined }[] = [];
  const asked: string[] = [];
  const notices: Notice[] = [];
  const host = openHost(
    {
      home: join(root, '.sccode'),
      confinement: notShutIn,
      connect: (name, settings) => ({
        model: {
          ask: async (_request: ModelRequest) => {
            used.push({ name, model: settings.model, key: settings.key });
            return settings.key?.includes('bad') === true ? { failure: 'unavailable' as const, kind: 'key' as const, message: '401 Incorrect API key provided' } : said('OK');
          },
        } as Model,
      }),
      fetchJson: async (url, headers) => {
        asked.push(`${url} ${headers['authorization'] ?? ''}`.trim());
        if (url.startsWith('http://127.0.0.1:') && !url.includes(':1234/')) throw new Error('connect ECONNREFUSED');
        return { data: [{ id: 'one' }, { id: 'two', context_length: 262_144 }] };
      },
      shell: posixShell,
      env: process.env,
      timeZone: 'UTC',
      scheduleEveryMs: 0,
      ...more,
    },
    (notice) => notices.push(notice),
  );
  hosts.push(host);
  let id = 0;
  const ask = async <R extends object>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as unknown as R;
  const change = async (what: object): Promise<SettingsView> => {
    const answer = await ask<Response & { settings?: SettingsView; error?: string }>({ kind: 'connections', change: what });
    if (answer.settings === undefined) throw new Error(answer.error);
    return answer.settings;
  };
  const file = (name: string): Record<string, unknown> => JSON.parse(readFileSync(join(host.home.root, name), 'utf8')) as Record<string, unknown>;
  return { root, host, ask, change, file, used, asked, notices };
}
const large = { protocol: 'openai', model: 'large-2026', baseUrl: 'https://x.example/v1', window: 200000, service: 'Example', output: 64000, pictures: true, thinks: true };

describe('connections', () => {
  it('the first is the default; one more; the order, the default, the one for background work; keys never shown', async () => {
    const { change, file } = setup();
    const first = await change({ put: 'large-2026', settings: large, key: ' sk-one \n' });
    expect(first).toEqual({ default: 'large-2026', models: { 'large-2026': { ...large, sees: true, hasKey: true, keyMask: '····' } } });
    await change({ put: 'small', settings: { protocol: 'openai', model: 'small' }, add: true });
    expect(Object.keys((await change({ order: ['small', 'large-2026'] })).models)).toEqual(['small', 'large-2026']);
    expect(await change({ background: 'small' })).toMatchObject({ default: 'large-2026', background: 'small' });
    expect(await change({ default: 'small' })).toMatchObject({ default: 'small', background: 'small' });
    expect((await change({ background: null })).background).toBeUndefined();
    expect(await change({ fallback: 'large-2026' })).toMatchObject({ default: 'small', fallback: 'large-2026' });
    await expect(change({ fallback: 'nowhere' })).rejects.toThrow('there is no model "nowhere"');
    expect((await change({ fallback: null })).fallback).toBeUndefined();
    expect(file('keys.json')).toEqual({ 'large-2026': 'sk-one' });
    expect(JSON.stringify(file('models.json'))).not.toContain('sk-one');
  });

  it('a name taken, a name the record could not hold, an interface that does not exist: refused, nothing written', async () => {
    const { change, file } = setup();
    await change({ put: 'a', settings: large });
    await expect(change({ put: 'a', settings: large, add: true })).rejects.toThrow('there already is a model "a"');
    for (const name of ['', 'a (b)', '2026', 'x\ny', ' a']) await expect(change({ put: name, settings: large }), name).rejects.toThrow("cannot be a connection's name");
    await expect(change({ put: 'b', settings: { ...large, protocol: 'smoke' } })).rejects.toThrow('protocol "smoke" is not one of');
    await expect(change({ order: [] })).rejects.toThrow('names every connection once');
    expect(Object.keys(file('models.json')['models'] as object)).toEqual(['a']);
  });

  it('taken away and put back: its place, its key, what it was for', async () => {
    const { change, file } = setup();
    for (const name of ['a', 'b', 'c']) await change({ put: name, settings: { ...large, model: name }, key: `sk-${name}` });
    await change({ default: 'b' });
    await change({ background: 'b' });
    await change({ fallback: 'b' });
    const without = await change({ remove: 'b' });
    expect(without).toMatchObject({ default: '' });
    expect(without.background).toBeUndefined();
    expect(without.fallback).toBeUndefined();
    expect(file('keys.json')).toEqual({ a: 'sk-a', c: 'sk-c' });
    const again = await change({ restore: 'b' });
    expect(Object.keys(again.models)).toEqual(['a', 'b', 'c']);
    expect(again).toMatchObject({ default: 'b', background: 'b', fallback: 'b' });
    expect(file('keys.json')).toEqual({ a: 'sk-a', b: 'sk-b', c: 'sk-c' });
    await expect(change({ restore: 'b' })).rejects.toThrow('cannot be put back');
  });

  it('the last one taken away: no model is set up, said plainly, and one can be added again', async () => {
    const { change } = setup();
    await change({ put: 'a', settings: large });
    expect((await change({ remove: 'a' })).problem).toContain('lists no models');
    expect(await change({ put: 'b', settings: large })).toMatchObject({ default: 'b' });
  });

  it('the one to stand in answers for one that fails; saved over, it stays named', async () => {
    const { root, host, ask, change, used } = setup();
    await change({ put: 'main', settings: large, key: 'sk-bad' });
    await change({ put: 'spare', settings: { protocol: 'openai', model: 'small' }, key: 'sk-good' });
    await change({ fallback: 'spare' });
    mkdirSync(join(root, 'project'));
    const opened = await ask<{ session: string }>({ kind: 'open', project: join(root, 'project') });
    await ask({ kind: 'send', session: opened.session, text: 'hello' });
    const lines = () => readRecord(sessionFolder(host.home, opened.session)).lines;
    await until(() => lines().some((line) => line.kind === 'turn-end'));
    expect(lines().find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'done' });
    expect(lines().find((line) => line.kind === 'model' && line.standIn !== undefined)).toMatchObject({ standIn: { by: 'spare (small)', of: 'main (large-2026)' } });
    expect(used.map((one) => one.name)).toContain('spare');
    const saved = await ask<{ settings: { fallback?: string } }>({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'large-2026' }, spare: { protocol: 'openai', model: 'small' } } } });
    expect(saved.settings.fallback).toBe('spare');
  });

  it('the one for background work is asked for a session\u2019s name; the session itself keeps its own', async () => {
    const { root, ask, change, used } = setup({ face: 'window' });
    mkdirSync(join(root, 'project'));
    await change({ put: 'large', settings: large, key: 'sk-l' });
    await change({ put: 'small', settings: { protocol: 'openai', model: 'small-1' }, key: 'sk-s', add: true });
    await change({ background: 'small' });
    const opened = await ask<{ session: string }>({ kind: 'open', project: join(root, 'project') });
    await ask({ kind: 'send', session: opened.session, text: 'Find out why the build is slow.' });
    await until(() => used.length >= 2);
    expect(used.map((one) => one.name)).toEqual(['large', 'small']);
  });

  it('how much it reads at once, changed: told of each session open with it, as they go by it from then on', async () => {
    const { root, ask, change, notices } = setup({ connect: (_name, settings) => ({ ...(settings.window === undefined ? {} : { window: settings.window }), model: { ask: async () => said('OK') } as Model }) });
    mkdirSync(join(root, 'project'));
    await change({ put: 'a', settings: { ...large, window: 32_000 } });
    await change({ put: 'b', settings: { ...large, model: 'other', window: 200_000 } });
    const { session, window } = await ask<{ session: string; window: number }>({ kind: 'open', project: join(root, 'project') });
    expect(window).toBe(32_000);
    await change({ put: 'a', settings: { ...large, window: 1_000_000 } });
    const told = () => notices.filter((notice) => notice.notice === 'model');
    expect(told()).toEqual([{ notice: 'model', session, name: 'a', model: 'a (large-2026)', window: 1_000_000 }]);
    // The only one left in its place.
    await change({ remove: 'a' });
    expect(told().at(-1)).toEqual({ notice: 'model', session, name: 'b', model: 'b (other)', window: 200_000 });
  });

  it('settings changed while a session waits for a handoff to go to that model: it goes to it as it is set by then', async () => {
    const used: string[] = [];
    let written: (() => void) | undefined;
    const { root, ask, change, notices } = setup({
      connect: (name, settings) => ({
        ...(settings.window === undefined ? {} : { window: settings.window }),
        model: {
          ask: async () => {
            used.push(`${name} ${settings.key ?? ''}`);
            if (used.length === 1) return { ...said('Read.'), cost: { in: 50_000, out: 10 } };
            if (used.length === 2) await new Promise<void>((done) => (written = done));
            return said('OK');
          },
        } as Model,
      }),
    });
    mkdirSync(join(root, 'project'));
    await change({ put: 'a', settings: large, key: 'sk-a' });
    await change({ put: 'b', settings: { ...large, model: 'small', window: 32_000 }, key: 'sk-old' });
    const { session } = await ask<{ session: string }>({ kind: 'open', project: join(root, 'project') });
    const over = (turns: number) => until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === turns);
    await ask({ kind: 'send', session, text: 'Read it.' });
    await over(1);
    expect(await ask({ kind: 'model', session, name: 'b' })).toMatchObject({ waits: true });
    await until(() => written !== undefined);
    await change({ put: 'b', settings: { ...large, model: 'small', window: 64_000 }, key: 'sk-new' });
    written!();
    await over(2);
    await ask({ kind: 'send', session, text: 'Go on.' });
    await over(3);
    expect(used.at(-1)).toBe('b sk-new');
    expect(notices.findLast((notice) => notice.notice === 'model')).toMatchObject({ name: 'b', window: 64_000 });
  });

  it('a new key reaches the sessions already open with it', async () => {
    const { root, ask, change, used, notices } = setup();
    mkdirSync(join(root, 'project'));
    await change({ put: 'a', settings: large, key: 'sk-old' });
    const opened = await ask<{ session: string }>({ kind: 'open', project: join(root, 'project') });
    await change({ put: 'a', settings: large, key: 'sk-new' });
    await ask({ kind: 'send', session: opened.session, text: 'Hello.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(used.at(-1)).toMatchObject({ name: 'a', key: 'sk-new' });
  });
});

describe('a model taken away', () => {
  const MODELS = ['a', 'b', 'c'];
  /** Several models, the first the default; a session open in a project. */
  const with3 = async (names = MODELS) => {
    const kit = setup();
    mkdirSync(join(kit.root, 'project'));
    for (const name of names) await kit.change({ put: name, settings: { ...large, model: `m${name}` } });
    const open = async (session?: string) => kit.ask<{ session: string; model: string }>(session === undefined ? { kind: 'open', project: join(kit.root, 'project') } : { kind: 'open', session });
    const send = async (session: string, text = 'Hello.') => kit.ask<{ ok: boolean; error?: string }>({ kind: 'send', session, text });
    const lines = (session: string) => readRecord(sessionFolder(kit.host.home, session)).lines;
    const ends = (session: string) => lines(session).filter((line) => line.kind === 'turn-end');
    /** So many of its turns are over, with what follows them. */
    const over = (session: string, turns = 1) => until(() => kit.notices.filter((notice) => notice.notice === 'turn' && notice.session === session && !notice.running).length === turns);
    /** The models the record says were in use, in order, and who said so. */
    const saidOf = (session: string) => lines(session).flatMap((line) => (line.kind === 'set' && line.what === 'model' ? [`${String(line.to)} by ${line.by}`] : []));
    return { ...kit, open, send, ends, over, saidOf };
  };

  it('the default: none is in its place while several are left, and a new session waits for one to be chosen', async () => {
    const { change, file, open, send, used, over, ask } = await with3();
    expect(await change({ remove: 'a' })).toMatchObject({ default: '', models: { b: {}, c: {} } });
    expect(file('models.json')['default']).toBeNull();
    const { session, model } = await open();
    expect(model).toBe('');
    expect(await send(session)).toMatchObject({ ok: false, error: 'no model is chosen' });
    // One more added is not the choice either.
    expect(await change({ put: 'd', settings: large })).toMatchObject({ default: '' });
    expect(used).toEqual([]);
    expect(await ask({ kind: 'model', session, name: 'c' })).toMatchObject({ ok: true });
    await send(session);
    await over(session);
    expect(used.map((one) => one.name)).toEqual(['c']);
    expect(await change({ default: 'b' })).toMatchObject({ default: 'b' });
    expect((await open()).model).toBe('b (mb)');
  });

  it('the default, put back: it is the default again, unless one was chosen meanwhile', async () => {
    const { change } = await with3();
    await change({ remove: 'a' });
    expect(await change({ restore: 'a' })).toMatchObject({ default: 'a' });
    await change({ remove: 'a' });
    await change({ default: 'c' });
    expect(await change({ restore: 'a' })).toMatchObject({ default: 'c' });
  });

  it.each(['background', 'fallback'] as const)('the %s one, put back: it is that again, unless another or none was chosen meanwhile', async (role) => {
    const { change } = await with3();
    await change({ [role]: 'b' });
    await change({ remove: 'b' });
    expect(await change({ restore: 'b' })).toMatchObject({ [role]: 'b' });
    await change({ remove: 'b' });
    await change({ [role]: 'c' });
    expect(await change({ restore: 'b' })).toMatchObject({ [role]: 'c' });
    await change({ [role]: 'b' });
    await change({ remove: 'b' });
    await change({ [role]: 'c' });
    await change({ [role]: null });
    expect((await change({ restore: 'b' }))[role]).toBeUndefined();
  });

  it('a session\u2019s own: it keeps its name, and nothing is asked of another until the person chooses', async () => {
    const { change, open, send, used, over, ask } = await with3();
    const { session } = await open();
    await ask({ kind: 'model', session, name: 'b' });
    await send(session);
    await over(session);
    await change({ remove: 'b' });
    // Open now, and opened again.
    expect(await send(session)).toMatchObject({ ok: false, error: 'the model "b" is no longer in the settings' });
    await ask({ kind: 'close', session });
    expect((await open(session)).model).toBe('b (mb)');
    expect(await send(session)).toMatchObject({ ok: false, error: 'the model "b" is no longer in the settings' });
    expect(used.map((one) => one.name)).toEqual(['b']);
    // Put back, it goes on with it.
    await change({ restore: 'b' });
    await send(session);
    await over(session, 2);
    expect(used.map((one) => one.name)).toEqual(['b', 'b']);
  });

  it('one begun from a session whose model was taken away: it waits for the choice too, under the same name', async () => {
    const { change, open, send, used, over, ask, saidOf } = await with3();
    const { session } = await open();
    await ask({ kind: 'model', session, name: 'b' });
    await send(session);
    await over(session);
    await change({ remove: 'b' });
    const { forked } = (await ask({ kind: 'fork', session, turn: 1 })) as Extract<Response, { forked: string }>;
    expect((await open(forked)).model).toBe('b (mb)');
    expect(saidOf(forked).at(-1)).toMatch(/^b \(mb\)/);
    expect(await send(forked)).toMatchObject({ ok: false, error: 'the model "b" is no longer in the settings' });
    // One left: it is used, and the new one's record says it was not the person's choice.
    await change({ remove: 'c' });
    const { forked: another } = (await ask({ kind: 'fork', session, turn: 1 })) as Extract<Response, { forked: string }>;
    await send(another);
    await over(another);
    expect(used.at(-1)!.name).toBe('a');
    expect(saidOf(another).at(-1)).toBe('a (ma) by app');
  });

  it('what goes on by itself in a session asks no model that was taken away', async () => {
    const { change, open, used, ends, over, ask } = await with3();
    const { session } = await open();
    await change({ remove: 'a' });
    await ask({ kind: 'goal', session, set: { text: 'Tidy up.', budget: { turns: 3 } } });
    await over(session);
    expect(ends(session)[0]).toMatchObject({ reason: 'failed', failure: 'model', error: 'the model "a" is no longer in the settings' });
    expect(used).toEqual([]);
  });

  it('one left: it is used, and the record says so', async () => {
    const { change, open, send, used, over, ask, saidOf } = await with3(['a', 'b']);
    const [first, second] = [(await open()).session, (await open()).session];
    for (const session of [first, second]) await send(session);
    await over(first, 1);
    await over(second, 1);
    await ask({ kind: 'close', session: second });
    used.splice(0);
    expect(await change({ remove: 'a' })).toMatchObject({ default: 'b' });
    expect(saidOf(first)).toEqual(['a (ma) by app', 'b (mb) by app']);
    // Closed meanwhile: looked at, its record does not grow; it says so before the first question.
    expect((await open(second)).model).toBe('b (mb)');
    expect(saidOf(second)).toEqual(['a (ma) by app']);
    for (const session of [first, second]) await send(session);
    await over(first, 2);
    await over(second, 2);
    expect(saidOf(second)).toEqual(['a (ma) by app', 'b (mb) by app']);
    expect(used.map((one) => one.name)).toEqual(['b', 'b']);
  });

  it('the one of two put back: the sessions that went to the other go back to it, as hard as it thought; not one the person chose for since', async () => {
    const { change, open, send, used, over, ask, saidOf } = await with3(['a', 'b']);
    const [first, second] = [(await open()).session, (await open()).session];
    await ask({ kind: 'thinking', session: first, level: 'high' });
    await change({ remove: 'a' });
    await ask({ kind: 'model', session: second, name: 'b' });
    expect(await change({ restore: 'a' })).toMatchObject({ default: 'a' });
    expect(saidOf(first).slice(-2)).toEqual(['b (mb) by app', 'a (ma) thinking=high by app']);
    expect(saidOf(second).at(-1)).toBe('b (mb) by person');
    for (const session of [first, second]) {
      await send(session);
      await over(session);
    }
    expect(used.map((one) => one.name)).toEqual(['a', 'b']);
  });

  it('work no one watches goes by the default and says which; without one it does not run, with that as the reason', async () => {
    const { root, change, ask, used, over, saidOf } = await with3();
    const { schedule: made } = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task: 'Check the tests.', project: join(root, 'project'), every: { kind: 'day', at: '03:00' }, budget: 5000 } });
    const schedule = made.id;
    const { ran } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule });
    await over(ran);
    expect(saidOf(ran)).toEqual(['a (ma) by app']);
    await change({ remove: 'a' });
    used.splice(0);
    expect(await ask({ kind: 'run-schedule', schedule })).toMatchObject({ ok: false, error: 'no model is chosen' });
    expect((await ask<{ runs: { why?: string }[] }>({ kind: 'schedule-runs', schedule })).runs[0]).toMatchObject({ why: 'no model is chosen' });
    expect(used).toEqual([]);
  });
});

describe('one key, several models of a service', () => {
  const KEY = 'sk-0123456789abcdef7f2a';
  const other = { ...large, model: 'small-2026' };

  it('one more goes by the key already saved: which connection\u2019s, said by name; the key itself is given once', async () => {
    const { ask, change, file, used } = setup();
    await change({ put: 'large', settings: large, key: KEY });
    expect(await ask({ kind: 'try-connection', name: 'large', settings: other })).toMatchObject({ tried: { answered: true } });
    expect(used.at(-1)).toMatchObject({ model: 'small-2026', key: KEY });
    const both = await change({ put: 'small', settings: other, keyFrom: 'large', add: true });
    expect(both.models).toMatchObject({ large: { hasKey: true, keyMask: 'sk-····7f2a', keyWith: ['small'] }, small: { hasKey: true, keyMask: 'sk-····7f2a', keyWith: ['large'] } });
    expect(file('keys.json')).toEqual({ large: KEY, small: KEY });
    // An address of the same host is the same service, named or not.
    const { service: _service, ...unnamed } = other;
    await change({ put: 'by hand', settings: unnamed, keyFrom: 'large', add: true });
    expect(file('keys.json')).toMatchObject({ 'by hand': KEY });
  });

  it('a key goes to no other service, and there must be one', async () => {
    const { ask, change, file, used } = setup();
    await change({ put: 'large', settings: large, key: KEY });
    await change({ put: 'open', settings: { ...large, model: 'open' }, key: null });
    const elsewhere = { protocol: 'openai', model: 'm', baseUrl: 'https://y.example/v1', service: 'Another' };
    await expect(change({ put: 'm', settings: elsewhere, keyFrom: 'large', add: true })).rejects.toThrow('is for another service');
    await expect(change({ put: 'm', settings: other, keyFrom: 'open', add: true })).rejects.toThrow('has no key');
    await expect(change({ put: 'm', settings: other, keyFrom: 'nobody', add: true })).rejects.toThrow('there is no model "nobody"');
    expect(Object.keys(file('models.json')['models'] as object)).toEqual(['large', 'open']);
    expect(await ask({ kind: 'try-connection', name: 'large', settings: elsewhere })).toMatchObject({ ok: false });
    expect(await ask({ kind: 'models-at', at: { protocol: 'openai', baseUrl: 'https://y.example/v1', name: 'large' } })).toMatchObject({ ok: false });
    expect(used).toEqual([]);
  });

  it('replaced at one of them, it is replaced at all of them, the sessions open with the others too', async () => {
    const { root, ask, change, file, used, notices } = setup();
    mkdirSync(join(root, 'project'));
    await change({ put: 'large', settings: large, key: KEY });
    await change({ put: 'small', settings: other, keyFrom: 'large', add: true });
    await change({ put: 'mine', settings: { ...large, service: 'Third', baseUrl: 'https://z.example/v1' }, key: 'sk-third', add: true });
    const opened = await ask<{ session: string }>({ kind: 'open', project: join(root, 'project') });
    await change({ put: 'small', settings: other, key: 'sk-new' });
    expect(file('keys.json')).toEqual({ large: 'sk-new', small: 'sk-new', mine: 'sk-third' });
    await ask({ kind: 'send', session: opened.session, text: 'Hello.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(used.at(-1)).toMatchObject({ name: 'large', key: 'sk-new' });
  });

  it('it stays while one of them does, and goes with the last; one put back has the key they have now', async () => {
    const { change, file, host } = setup();
    await change({ put: 'large', settings: large, key: KEY });
    await change({ put: 'small', settings: other, keyFrom: 'large', add: true });
    await change({ remove: 'large' });
    expect(file('keys.json')).toEqual({ small: KEY });
    await change({ put: 'small', settings: other, key: 'sk-new' });
    await change({ restore: 'large' });
    expect(file('keys.json')).toEqual({ small: 'sk-new', large: 'sk-new' });
    // A name left in the file by hand, whose connection is no more: the last use gone, the key is gone from it as well.
    writeFileSync(host.home.keys, JSON.stringify({ ...file('keys.json'), gone: 'sk-new' }));
    await change({ remove: 'small' });
    await change({ remove: 'large' });
    expect(readFileSync(host.home.keys, 'utf8')).toBe('{}\n');
  });

  it('files from before are read as they are: the same key under two names is one key', async () => {
    const { ask, change, file, host } = setup();
    writeFileSync(host.home.models, JSON.stringify({ default: 'a', models: { a: large, b: other } }));
    writeFileSync(host.home.keys, JSON.stringify({ a: KEY, b: KEY }));
    expect((await ask<{ settings: SettingsView }>({ kind: 'settings' })).settings.models).toMatchObject({ a: { keyWith: ['b'] }, b: { keyWith: ['a'] } });
    await change({ put: 'a', settings: large, key: 'sk-new' });
    expect(file('keys.json')).toEqual({ a: 'sk-new', b: 'sk-new' });
  });

  it('pasted with its quotes, spaces and signs that cannot be seen: kept without them', async () => {
    const { change, file } = setup();
    for (const [n, pasted] of [` "${KEY}",\n`, `\u201c${KEY}\u201d`, `\ufeff${KEY}\u200b`, `'${KEY}';`].entries()) {
      await change({ put: `k${String(n)}`, settings: { ...large, model: `m${String(n)}` }, key: pasted });
      expect(file('keys.json')[`k${String(n)}`]).toBe(KEY);
    }
  });

  it('a key is in nothing a face is told, also when a service says it back', async () => {
    const echo = (key: string | undefined): string => `401 Incorrect API key provided: ${key ?? ''}`;
    const told: unknown[] = [];
    const { ask, change, notices } = setup({
      connect: (_name, settings) => ({ model: { ask: async () => ({ failure: 'unavailable' as const, message: echo(settings.key) }) } as Model }),
      fetchJson: async (_url, headers) => {
        throw new Error(echo(headers['authorization']));
      },
    });
    told.push(await change({ put: 'a', settings: large, key: KEY }));
    told.push(await change({ put: 'b', settings: other, keyFrom: 'a', add: true }));
    told.push(await ask({ kind: 'try-connection', settings: large, key: KEY }), await ask({ kind: 'try-connection', name: 'a', settings: large }));
    told.push(await ask({ kind: 'models-at', at: { protocol: 'openai', baseUrl: 'https://x.example/v1', key: KEY } }), await ask({ kind: 'models-at', at: { protocol: 'openai', baseUrl: 'https://x.example/v1', name: 'a' } }));
    told.push(await change({ remove: 'a' }), await change({ restore: 'a' }), await ask({ kind: 'settings' }), notices);
    expect(told[2]).toMatchObject({ tried: { answered: false, why: 'key', detail: '401 Incorrect API key provided: ····' } });
    expect(JSON.stringify(told)).not.toContain(KEY);
    expect(JSON.stringify(told)).toContain('sk-····7f2a');
  });
});

describe('a connection tried before it is saved', () => {
  it('with the key given, or the one saved; nothing written', async () => {
    const { ask, change, used, host } = setup();
    expect(await ask({ kind: 'try-connection', settings: large, key: 'sk-good' })).toMatchObject({ ok: true, tried: { answered: true, ms: 800, firstMs: 300 } });
    expect(existsSync(host.home.models)).toBe(false);
    expect(await ask({ kind: 'try-connection', settings: large, key: 'sk-bad' })).toMatchObject({ ok: true, tried: { answered: false, why: 'key' } });
    await change({ put: 'a', settings: large, key: 'sk-saved' });
    await ask({ kind: 'try-connection', name: 'a', settings: large });
    expect(used.at(-1)?.key).toBe('sk-saved');
  });

  it('the models an address offers, with the saved key; this computer’s usual ones when no address is given', async () => {
    const { ask, change, asked } = setup();
    await change({ put: 'a', settings: large, key: 'sk-saved' });
    expect(await ask({ kind: 'models-at', at: { protocol: 'openai', baseUrl: 'https://x.example/v1', name: 'a' } })).toMatchObject({ found: [{ baseUrl: 'https://x.example/v1', models: ['one', 'two'], windows: { two: 262_144 } }] });
    expect(asked).toEqual(['https://x.example/v1/models Bearer sk-saved']);
    expect(await ask({ kind: 'models-at' })).toMatchObject({ found: [{ baseUrl: 'http://127.0.0.1:1234/v1', models: ['one', 'two'], windows: { two: 262_144 } }] });
  });
});

describe('rules written by hand', () => {
  it('checked: what would do nothing, or not what it says, is refused with why', async () => {
    const { root, ask, host } = setup();
    const add = async (rule: object, place?: number): Promise<{ rules: object[]; whyNot?: string }> => ask({ kind: 'add-rule', rule, ...(place === undefined ? {} : { place }) });
    mkdirSync(join(root, 'notes 笔记'));
    expect((await add({ deny: 'run', command: '  git   push ' })).rules).toMatchObject([{ deny: 'run', command: 'git push' }]);
    expect((await add({ allow: 'write', path: join(root, 'notes 笔记', '..', 'notes 笔记') })).rules).toHaveLength(2);
    expect((await add({ allow: 'fetch', host: 'https://Docs.Example.com/guide?x=1' })).rules.at(-1)).toMatchObject({ host: 'docs.example.com' });
    const why = async (rule: object): Promise<string | undefined> => (await add(rule)).whyNot;
    expect(await why({ deny: 'run', command: ' ' })).toBe('empty');
    expect(await why({ allow: 'run', command: 'npm test && rm -rf x' })).toBe('chained');
    expect(await why({ allow: 'write', path: 'relative/folder' })).toBe('not-absolute');
    expect(await why({ allow: 'write', path: join(root, 'nowhere') })).toBe('not-there');
    expect(await why({ allow: 'write', path: join(host.home.root, 'notes') })).toBe('home');
    expect(await why({ allow: 'fetch', host: 'not a site' })).toBe('not-a-site');
    expect(await why({ deny: 'run', command: 'git push' })).toBe('same');
    expect(readRules(host.home)).toHaveLength(3);
    expect(await ask({ kind: 'add-rule', rule: { allow: 'fly' } })).toMatchObject({ ok: false });
    expect(readRules(host.home)).toHaveLength(3);
  });

  it('one taken away, put back in its place', async () => {
    const { ask } = setup();
    for (const command of ['a', 'b', 'c']) await ask({ kind: 'add-rule', rule: { deny: 'run', command } });
    const before = (await ask<{ rules: { command: string }[] }>({ kind: 'rules' })).rules;
    await ask({ kind: 'rules', remove: 1 });
    expect((await ask<{ rules: object[] }>({ kind: 'add-rule', rule: before[1], place: 1 })).rules).toEqual(before);
    // One kept from a card is for a file, which need not be there now.
    const file = { allow: 'write', path: join(tmpdir(), 'nowhere', 'day.md'), at: '2026-01-01T00:00:00.000Z' };
    expect((await ask<{ rules: object[] }>({ kind: 'add-rule', rule: file, place: 0 })).rules).toEqual([file, ...before]);
  });
});

describe('the home, kept', () => {
  it('its room by kind; cleared; copied without keys', async () => {
    const { root, ask, host, change } = setup();
    await change({ put: 'a', settings: large, key: 'sk-1' });
    writeFileSync(join(host.home.derived, 'model-catalog.json'), 'x'.repeat(500));
    const room = await ask<{ room: { kind: string; bytes: number }[] }>({ kind: 'room' });
    expect(room.room.find((one) => one.kind === 'caches')?.bytes).toBe(500);
    expect(await ask({ kind: 'room', clear: true })).toMatchObject({ freed: 500 });
    mkdirSync(join(root, 'out'));
    const { copied } = await ask<{ copied: string }>({ kind: 'copy-home', to: join(root, 'out') });
    expect(existsSync(join(copied, 'models.json'))).toBe(true);
    expect(existsSync(join(copied, 'keys.json'))).toBe(false);
  });
});
