/** The person's hand on the outside services: what the window lists, and each change it makes. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it, vi } from 'vitest';

import { addRule, changeService, joinLine, openHome, readServices, readSignIn } from '@sccode/home/store';
import type { Confinement, Places } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { serve } from '../hands/oauth-server.ts';
import { openConnections, type ServiceList, type ServiceTested, type ServiceView } from './connect.ts';
import { openHost, type Host } from './host.ts';
import type { Notice, Request, Response } from './protocol.ts';
import { projectServiceName } from './services.ts';
import { LONG_MS, posixShell, until as came } from './testing.ts';

const FAKE = fileURLToPath(new URL('../hands/mcp-server.mjs', import.meta.url));
vi.setConfig({ testTimeout: atLeast(30_000) });

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

type Asking = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never;
function setup(ask: Model['ask'] = async () => said('Done.'), confinement: Confinement = notShutIn) {
  const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-connect-')));
  made.push(dir);
  const project = join(dir, 'shop');
  mkdirSync(join(project, '.git'), { recursive: true });
  const notices: Notice[] = [];
  const begin = (): Host => {
    const host = openHost({ home: join(dir, '.sccode'), user: join(dir, 'person'), confinement, shell: posixShell, env: { ...process.env, TRACKER_KEY: 'k-123' }, scheduleEveryMs: 0, connect: () => ({ model: { ask } }) }, (notice) => notices.push(notice));
    hosts.push(host);
    return host;
  };
  let host = begin();
  writeFileSync(host.home.models, JSON.stringify({ models: { m: { protocol: 'anthropic', model: 'x' } } }));
  let id = 0;
  const answer = async <T extends object = object>(request: Asking): Promise<T> => {
    const got: Response = await host.handle({ ...request, id: (id += 1) } as Request);
    if (!got.ok) throw new Error(got.error);
    return got as unknown as T;
  };
  const list = async (of?: string): Promise<ServiceList> => (await answer<{ serviceList: ServiceList }>({ kind: 'services', ...(of === undefined ? {} : { project: of }) })).serviceList;
  const one = async (name: string, of?: string): Promise<ServiceView> => (await list(of)).services.find((service) => service.name === name)!;
  const fake = (env: Readonly<Record<string, string | null>> = {}) => ({ command: process.execPath, args: `"${FAKE}"`, env: { FAKE_TOOLS: 'few', FAKE_NOTES: dir, ...env } });
  const until = async (is: () => boolean | Promise<boolean>): Promise<void> => {
    await came(is, LONG_MS);
  };
  return { dir, project, home: host.home, notices, answer, list, one, fake, until, again: async () => (await host.close(), (host = begin())) };
}

describe('the services the person connects', () => {
  it('added, listed without its keys, tried: its tools, and which of them ask; kept for the next opening', async () => {
    const { answer, one, list, fake, home, again, notices } = setup();
    const none = await list();
    expect(none).toMatchObject({ services: [], presets: [{ id: 'blender' }, { id: 'godot' }], confined: false });
    // Its folders as they are called on this computer, not by the variables they are found with.
    for (const { writes } of none.presets!) expect(writes.length > 0 && writes.every((one) => !one.includes('$'))).toBe(true);
    await answer({ kind: 'service-save', name: 'tracker', service: fake({ TOKEN: 'sk-secret', FROM: '${TRACKER_KEY}' }), add: true });
    expect(await one('tracker')).toEqual({
      name: 'tracker',
      line: `${process.execPath} ${/\s/.test(FAKE) ? `"${FAKE}"` : FAKE}`,
      command: { command: process.execPath, args: /\s/.test(FAKE) ? `"${FAKE}"` : FAKE },
      keys: [{ name: 'FAKE_TOOLS' }, { name: 'FAKE_NOTES' }, { name: 'TOKEN' }, { name: 'FROM', reads: '${TRACKER_KEY}' }],
      state: 'idle',
    });
    expect(JSON.stringify(await list())).not.toContain('sk-secret');
    expect(notices.some((notice) => notice.notice === 'services')).toBe(true);

    addRule(home, { allow: 'service', tool: 'tracker.create_issue' });
    const { serviceTested } = await answer<{ serviceTested: ServiceTested }>({ kind: 'service-test', name: 'tracker' });
    expect(serviceTested.ms).toBeGreaterThan(0);
    expect(serviceTested.why).toBeUndefined();
    const tools = [{ name: 'list_issues', description: '列出议题', may: 'free' }, { name: 'get_issue', description: '读取一个议题', may: 'free' }, { name: 'create_issue', description: '新建议题', may: 'allowed' }];
    expect(serviceTested.tools).toEqual(tools);
    expect(await one('tracker')).toMatchObject({ state: 'ready', tools, at: expect.any(String) as unknown });
    await again();
    expect(await one('tracker')).toMatchObject({ state: 'ready', tools });
    // One that only reads needs no yes, and is refused like any other.
    addRule(home, { deny: 'service', tool: 'tracker.list_issues' });
    expect((await one('tracker'))!.tools!.map((tool) => tool.may)).toEqual(['never', 'free', 'allowed']);
  });

  it('changed: a key not named stays, one given anew counts, one given as null goes; what was known of it goes too', async () => {
    const { answer, one, fake, home } = setup();
    await answer({ kind: 'service-save', name: 'tracker', service: fake({ TOKEN: 'one', OTHER: 'x' }), add: true });
    await answer({ kind: 'service-test', name: 'tracker' });
    await answer({ kind: 'service-save', name: 'tracker', service: { command: process.execPath, args: `"${FAKE}" --more`, env: { OTHER: null, NEW: 'y' }, unconfined: true, cwd: '/tmp' } });
    expect(readServices(home).services['tracker']).toEqual({ command: process.execPath, args: [FAKE, '--more'], env: { FAKE_TOOLS: 'few', FAKE_NOTES: expect.any(String) as unknown, TOKEN: 'one', NEW: 'y' }, unconfined: true, cwd: '/tmp' });
    expect(await one('tracker')).toMatchObject({ state: 'idle', command: { unconfined: true, cwd: '/tmp' } });
    // A whole command line written in one field is taken for what it is.
    await answer({ kind: 'service-save', name: 'tracker', service: { command: 'npx -y "tracker mcp"', args: '', env: {} } });
    expect(readServices(home).services['tracker']).toMatchObject({ command: 'npx', args: ['-y', 'tracker mcp'], env: { TOKEN: 'one' } });
    // A program whose path has a space in it is no line: one that is there, and what it was before the form was opened.
    const tool = join(home.root, 'My Tool');
    writeFileSync(tool, '');
    await answer({ kind: 'service-save', name: 'tool', service: { command: tool, args: '', env: {} }, add: true });
    expect(readServices(home).services['tool']).toEqual({ command: tool });
    changeService(home, 'far', { command: 'D:\\My Tools\\far.exe' });
    await answer({ kind: 'service-save', name: 'far', service: { command: 'D:\\My Tools\\far.exe', args: '', env: { LEVEL: 'high' } } });
    expect(readServices(home).services['far']).toEqual({ command: 'D:\\My Tools\\far.exe', env: { LEVEL: 'high' } });
    // It becomes one at an address: what was a command's is gone.
    await answer({ kind: 'service-save', name: 'tracker', service: { url: 'https://tracker.example/mcp', headers: { Authorization: 'Bearer k' } } });
    expect(readServices(home).services['tracker']).toEqual({ url: 'https://tracker.example/mcp', headers: { Authorization: 'Bearer k' } });
    expect(await one('tracker')).toEqual({ name: 'tracker', line: 'https://tracker.example/mcp', address: { url: 'https://tracker.example/mcp' }, keys: [{ name: 'Authorization' }], state: 'idle' });
  });

  it('what cannot be kept is refused, with which of its fields', async () => {
    const { answer, fake } = setup();
    await answer({ kind: 'service-save', name: 'tracker', service: fake(), add: true });
    const kind = async (request: Asking): Promise<string> => (await answer<{ refused: { kind: string } }>(request)).refused.kind;
    expect(await kind({ kind: 'service-save', name: 'tracker', service: fake(), add: true })).toBe('there');
    expect(await kind({ kind: 'service-save', name: '日历', service: fake(), add: true })).toBe('name');
    expect(await kind({ kind: 'service-save', name: 'a.b', service: fake(), add: true })).toBe('name');
    expect(await kind({ kind: 'service-save', name: 'x', service: { command: ' ', args: '', env: {} }, add: true })).toBe('command');
    expect(await kind({ kind: 'service-save', name: 'x', service: { url: 'docs.example/mcp', headers: {} }, add: true })).toBe('address');
    expect(await kind({ kind: 'service-save', name: 'gone', service: fake() })).toBe('gone');
  });

  it('turned off and on, taken away', async () => {
    const { answer, one, list, fake } = setup();
    await answer({ kind: 'service-save', name: 'tracker', service: fake(), add: true });
    await answer({ kind: 'service-set', name: 'tracker', on: false });
    expect((await one('tracker')).state).toBe('off');
    await answer({ kind: 'service-set', name: 'tracker', on: true });
    expect((await one('tracker')).state).toBe('idle');
    await answer({ kind: 'service-remove', name: 'tracker' });
    expect((await list()).services).toEqual([]);
  });

  it('one that cannot be reached: why, in its kind and the particulars; a file that cannot be read is said', async () => {
    const { answer, one, list, fake, home } = setup();
    const why = async (service: Extract<Asking, { kind: 'service-test' }>['service']) => (await answer<{ serviceTested: ServiceTested }>({ kind: 'service-test', name: 'x', ...(service === undefined ? {} : { service }) })).serviceTested.why;
    // Before it is kept at all.
    expect(await why({ command: 'no-such-command-here', args: '', env: {} })).toEqual({ kind: 'no-command', detail: 'no-such-command-here', words: 'x could not be reached: there is no command no-such-command-here on this computer' });
    expect(await why(fake({ FAKE_BROKEN: 'Error: TOKEN is required' }))).toEqual({ kind: 'ended', detail: 'Error: TOKEN is required', words: 'x ended: exit code 1 (Error: TOKEN is required)' });
    expect(await why({ url: 'http://127.0.0.1:9/mcp', headers: {} })).toMatchObject({ kind: 'unreachable' });
    expect(await why(fake({ KEY: '${NOT_SET_ANYWHERE}' }))).toMatchObject({ kind: 'variables', detail: 'NOT_SET_ANYWHERE' });
    expect((await list()).services).toEqual([]);

    await answer({ kind: 'service-save', name: 'x', service: fake({ FAKE_BROKEN: 'Error: TOKEN is required' }), add: true });
    await answer({ kind: 'service-test', name: 'x' });
    expect(await one('x')).toMatchObject({ state: 'failed', why: { kind: 'ended', detail: 'Error: TOKEN is required' } });
    // A draft of one that is kept uses the keys kept, and the draft's own; what is kept is untouched by it.
    expect(await why({ command: process.execPath, args: `"${FAKE}"`, env: { FAKE_BROKEN: null } })).toBeUndefined();
    expect((await one('x')).state).toBe('failed');

    writeFileSync(join(home.root, 'mcp.json'), '{ "servers": { "good": { "command": "a" }, "bad": {} } }');
    expect(await one('bad')).toEqual({ name: 'bad', line: '', keys: [], state: 'failed', why: { kind: 'settings', detail: 'it has neither a command nor an address' } });
    writeFileSync(join(home.root, 'mcp.json'), '{ half');
    expect(await list()).toMatchObject({ services: [], problem: expect.stringContaining('mcp.json') as unknown });
  });

  it('one whose folder cannot be taken away works all the same', async () => {
    const { answer, dir } = setup();
    const temp = process.env['TMPDIR'];
    process.env['TMPDIR'] = dir;
    // It leaves a file there that nothing can take away. On Windows the program itself is enough, until it has ended.
    const service = { command: posixShell, args: joinLine(['-c', 'mkdir held && : > held/file && chmod 555 held && exec "$0" "$1"', process.execPath, FAKE]), env: { FAKE_TOOLS: 'few' } };
    try {
      const { serviceTested } = await answer<{ serviceTested: ServiceTested }>({ kind: 'service-test', name: 'x', service });
      expect(serviceTested.why).toBeUndefined();
      expect(serviceTested.tools).toHaveLength(3);
    } finally {
      if (temp === undefined) delete process.env['TMPDIR'];
      else process.env['TMPDIR'] = temp;
      for (const own of readdirSync(dir).filter((name) => name.startsWith('sccode-service-'))) if (existsSync(join(dir, own, 'held'))) chmodSync(join(dir, own, 'held'), 0o755);
    }
  });

  it('a test is stopped when the person does not want to wait', async () => {
    const { answer, fake } = setup();
    const began = Date.now();
    const testing = answer<{ serviceTested: ServiceTested }>({ kind: 'service-test', name: 'slow', service: fake({ FAKE_DELAY: '20000' }) });
    await new Promise((done) => setTimeout(done, 150));
    await answer({ kind: 'service-stop', name: 'slow' });
    expect((await testing).serviceTested.why).toEqual({ kind: 'stopped' });
    expect(Date.now() - began).toBeLessThan(5_000);
  });

  it('tried again while the one before still starts: that one gives way, and the new one can be stopped', async () => {
    const { answer, fake } = setup();
    const began = Date.now();
    const test = () => answer<{ serviceTested: ServiceTested }>({ kind: 'service-test', name: 'slow', service: fake({ FAKE_DELAY: '20000' }) });
    const first = test();
    await new Promise((done) => setTimeout(done, 150));
    const second = test();
    expect((await first).serviceTested.why).toEqual({ kind: 'stopped' });
    await answer({ kind: 'service-stop', name: 'slow' });
    expect((await second).serviceTested.why).toEqual({ kind: 'stopped' });
    expect(Date.now() - began).toBeLessThan(5_000);
  });

  /** The connections alone, with one service at an address that never answers. */
  const unanswered = () => {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-connect-')));
    made.push(dir);
    const silent = (_url: unknown, init?: RequestInit): Promise<Response> => new Promise((_done, fail) => init?.signal?.addEventListener('abort', () => fail(new Error('aborted')), { once: true }));
    const services = openConnections({ home: openHome(join(dir, '.sccode'), ''), confinement: notShutIn, now: () => new Date(), env: process.env, fetch: silent as unknown as typeof fetch, folders: () => [], running: () => [], changed: () => undefined });
    services.save('docs', { url: 'https://docs.example/mcp', headers: {} }, true);
    /** What comes of it once it is stopped, or that nothing does. */
    const stopped = async (work: Promise<unknown>): Promise<unknown> => {
      setTimeout(() => services.stop('docs', undefined), 50);
      return Promise.race([work.catch((error: { kind?: unknown }) => error.kind), new Promise((done) => setTimeout(() => done('still out'), 2_000))]);
    };
    return { services, stopped };
  };

  it('a test of an address that never answers is over as soon as it is stopped', async () => {
    const { services, stopped } = unanswered();
    expect(await stopped(services.test('docs', undefined, undefined))).toMatchObject({ why: { kind: 'stopped' } });
    services.close();
  });

  it('a sign-in stopped while the service is first asked where to sign in: nothing is wrong with the service', async () => {
    const { services, stopped } = unanswered();
    expect(await stopped(services.signIn('docs', undefined, { title: '', done: '', failed: '' }))).toBe('stopped');
    expect((await services.list(undefined)).services[0]).toMatchObject({ name: 'docs', state: 'idle' });
    services.close();
  });

  it('pasted: shown first, then those chosen are kept; one that is there is replaced only when the person says so', async () => {
    const { answer, list, home } = setup();
    const text = '{"mcpServers":{"tracker":{"command":"npx","args":["-y","tracker-mcp"],"env":{"TOKEN":"sk-secret"}},"docs":{"url":"https://docs.example/mcp"},"bad":{}}}';
    const read = await answer<{ servicesRead: unknown }>({ kind: 'service-read', text });
    expect(read.servicesRead).toEqual({
      services: [{ name: 'tracker', line: 'npx -y tracker-mcp', keys: [{ name: 'TOKEN' }] }, { name: 'docs', line: 'https://docs.example/mcp', keys: [] }],
      problems: { bad: 'it has neither a command nor an address' },
    });
    expect(await answer({ kind: 'service-read', text: 'nonsense' })).toMatchObject({ refused: { kind: 'not-json' } });
    await answer({ kind: 'service-paste', text, names: ['docs'] });
    expect(Object.keys(readServices(home).services)).toEqual(['docs']);
    expect(await answer({ kind: 'service-paste', text, names: ['tracker', 'docs'] })).toMatchObject({ refused: { kind: 'there', detail: 'docs' } });
    expect((await list()).services).toHaveLength(1);
    await answer({ kind: 'service-paste', text, names: ['tracker', 'docs'], replace: true });
    expect(readServices(home).services['tracker']).toMatchObject({ env: { TOKEN: 'sk-secret' } });
  });
});

describe('those a project’s file names, in the window', () => {
  it('listed with what the file would start; yes and no are to exactly what was shown', async () => {
    const { answer, list, one, project, home } = setup();
    const file = join(project, '.mcp.json');
    writeFileSync(file, JSON.stringify({ mcpServers: { tracker: { command: process.execPath, args: [FAKE], env: { FAKE_TOOLS: 'few', KEY: '${TRACKER_KEY}' } }, gone: { command: 'x', disabled: true } } }));
    const shown = (await list(project)).project!;
    expect(shown).toMatchObject({ path: file, said: 'new' });
    expect(await one('tracker', project)).toMatchObject({ project: true, ruled: projectServiceName('tracker', join(project, '.mcp.json')), state: 'asks', keys: [{ name: 'FAKE_TOOLS' }, { name: 'KEY', reads: '${TRACKER_KEY}' }] });
    // Word for word what the lock's question says, with what is set for the process: a variable can change what a command does.
    expect(shown.starts).toMatch(/^tracker: .* \(sets FAKE_TOOLS, KEY; reads TRACKER_KEY from the environment\)$/);
    // Not started before the yes, not to try it either.
    expect(await answer({ kind: 'service-test', name: 'tracker', project })).toMatchObject({ refused: { kind: 'asks' } });

    writeFileSync(file, readFileSync(file, 'utf8').replace('"few"', '"few" '));
    expect(await answer({ kind: 'service-approve', project, hash: shown.hash, allow: true })).toMatchObject({ refused: { kind: 'changed' } });
    const now = (await list(project)).project!;
    await answer({ kind: 'service-approve', project, hash: now.hash, allow: true });
    expect((await list(project)).project).toMatchObject({ said: 'yes' });
    expect((await one('tracker', project)).state).toBe('idle');
    expect(await answer({ kind: 'service-test', name: 'tracker', project })).toMatchObject({ serviceTested: { tools: [{ name: 'list_issues' }, { name: 'get_issue' }, { name: 'create_issue', may: 'asks' }] } });

    await answer({ kind: 'service-set', name: 'tracker', project, on: false });
    expect((await one('tracker', project)).state).toBe('off');
    await answer({ kind: 'service-set', name: 'tracker', project, on: true });
    await answer({ kind: 'service-approve', project, hash: now.hash, allow: false });
    expect((await one('tracker', project)).state).toBe('refused');
    // The person's own of that name is the one used.
    await answer({ kind: 'service-save', name: 'tracker', service: { command: 'mine', args: '', env: {} }, add: true });
    const both = (await list(project)).services.filter((service) => service.name === 'tracker');
    expect(both.map((service) => [service.project, service.covered])).toEqual([[undefined, undefined], [true, true]]);
    expect(existsSync(join(home.root, 'project-services.json'))).toBe(true);
  });

  it('one that code calls by another name than its own says which; the person’s come first', async () => {
    const { list, project, home } = setup();
    const it = { command: 'x' };
    writeFileSync(join(home.root, 'mcp.json'), JSON.stringify({ mcpServers: { 天气: it, 航班: it, tracker: it, 地图: { ...it, disabled: true } } }));
    writeFileSync(join(project, '.mcp.json'), JSON.stringify({ mcpServers: { 航班: it, 酒店: it, 'my docs': it } }));
    expect((await list(project)).services.map(({ name, called }) => [name, called])).toEqual([
      ['天气', '__'], ['航班', '___2'], ['tracker', undefined], ['地图', undefined],
      ['航班', '___2'], ['酒店', '___3'], ['my docs', 'my_docs'],
    ]);
  });

  it('one a session has running is shown so, by itself; ended with the session, it is known from then', async () => {
    let steps = 0;
    const world = setup(async () => ((steps += 1) === 1 ? said('', [{ tool: 'shell', args: { command: 'sccode call mcp.tracker.list_issues' } }]) : said('Done.')));
    const { answer, one, fake, until, project, notices } = world;
    await answer({ kind: 'service-save', name: 'tracker', service: fake(), add: true });
    const { session } = await answer<{ session: string }>({ kind: 'open', project });
    notices.length = 0;
    await answer({ kind: 'send', session, text: 'What is open?' });
    await until(async () => (await one('tracker', project)).state === 'connected');
    expect((await one('tracker')).tools).toHaveLength(3);
    expect(notices.some((notice) => notice.notice === 'services')).toBe(true);
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    await answer({ kind: 'close', session });
    expect((await one('tracker')).state).toBe('ready');
  });
});

describe('changed in the window while a session has it', () => {
  it('while it still starts: the end of the old one is not told of the new settings', async () => {
    let steps = 0;
    const { answer, one, fake, until, project } = setup(async () => ((steps += 1) === 1 ? said('', [{ tool: 'shell', args: { command: 'sccode call mcp.tracker.list_issues' } }]) : said('Done.')));
    await answer({ kind: 'service-save', name: 'tracker', service: { command: process.execPath, args: `-e "setTimeout(() => { console.error('Error: the old address is wrong'); process.exit(1); }, 2500)"`, env: {} }, add: true });
    const { session } = await answer<{ session: string }>({ kind: 'open', project });
    await answer({ kind: 'send', session, text: 'What is open?' });
    await until(async () => (await one('tracker', project)).state === 'starting');
    await answer({ kind: 'service-save', name: 'tracker', service: fake() });
    await answer({ kind: 'service-test', name: 'tracker' });
    await new Promise((over) => setTimeout(over, 3_000));
    expect((await one('tracker', project)).state).toMatch(/^(?:ready|connected)$/);
  });
});

describe('what the person keeps from being read', () => {
  it('is kept from a service tested in the window too, as from one in a session', async () => {
    const drawn: Places[] = [];
    const { answer, dir, fake, home } = setup(undefined, { ...notShutIn, wrap: (argv, places) => (drawn.push(places), [...argv]) });
    const secret = join(dir, 'person', 'secret');
    mkdirSync(secret, { recursive: true });
    addRule(home, { deny: 'read', path: secret });
    await answer({ kind: 'service-save', name: 'tracker', service: fake(), add: true });
    await answer({ kind: 'service-test', name: 'tracker' });
    expect(drawn.at(-1)!.unreadable).toContain(secret);
  });
});

describe('signing in from the window', () => {
  const page = { title: 'Signed in', done: 'Done', failed: 'Not done' };
  it('asked for when the service asks; the address is the window’s to open; then its tools are known; signed out, asked for again', async () => {
    const service = await serve();
    try {
      const { answer, one, until, home } = setup();
      await answer({ kind: 'service-save', name: 'docs', service: { url: service.url, headers: {} }, add: true });
      await answer({ kind: 'service-test', name: 'docs' });
      expect(await one('docs')).toMatchObject({ state: 'sign-in' });
      const { signIn } = await answer<{ signIn: { address: string } }>({ kind: 'service-sign-in', name: 'docs', page });
      expect(signIn.address).toContain(`${service.base}/authorize?`);
      expect((await one('docs')).state).toBe('signing-in');
      expect(await (await fetch(signIn.address)).text()).toContain('Done');
      await until(async () => (await one('docs')).state === 'ready');
      expect(await one('docs')).toMatchObject({ signedIn: expect.any(String) as unknown, tools: [{ name: 'search_docs', may: 'free' }, { name: 'add_comment', may: 'asks' }] });

      await answer({ kind: 'service-sign-out', name: 'docs' });
      expect(readSignIn(home, service.url)).toBeUndefined();
      expect((await one('docs')).state).toBe('sign-in');
      await until(() => service.seen.revoked.length >= 2);
    } finally {
      await service.close();
    }
  });

  it('given up, or refused: said, and it can be begun again', async () => {
    const service = await serve({ deny: true });
    try {
      const { answer, one, until } = setup();
      await answer({ kind: 'service-save', name: 'docs', service: { url: service.url, headers: {} }, add: true });
      await answer({ kind: 'service-sign-in', name: 'docs', page });
      await answer({ kind: 'service-stop', name: 'docs' });
      await until(async () => (await one('docs')).state === 'sign-in');
      const { signIn } = await answer<{ signIn: { address: string } }>({ kind: 'service-sign-in', name: 'docs', page });
      await fetch(signIn.address);
      await until(async () => (await one('docs')).state !== 'signing-in');
      expect(await one('docs')).toMatchObject({ state: 'sign-in', why: { kind: 'denied', detail: 'access_denied' } });
    } finally {
      await service.close();
    }
  });
});
