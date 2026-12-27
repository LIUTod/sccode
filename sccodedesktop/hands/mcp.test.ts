/** Outside services: a real server process over stdio, or HTTP, its tools as library entries, under the lock. */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it, vi } from 'vitest';

import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import type { Confinement } from './lock/confine.ts';
import { lockOf, type Mode } from './lock/lock.ts';
import { placesFor } from './lock/places.ts';
import { olderHere } from './encoding.ts';
import { fenced } from './fence.ts';
import { connectServer, looksByName, withoutKeys, type McpSetup, type Server, type ServerSettings } from './mcp.ts';
import { commandPath, lastWords, nowAndThen, throughCmd } from './mcp-wire.ts';
import { takeAway } from './testing.ts';

const made: string[] = [];
const servers: Server[] = [];
afterAll(async () => {
  for (const server of servers) server.close();
  await takeAway(made);
});

const FAKE = fileURLToPath(new URL('./mcp-server.mjs', import.meta.url));
const asIs: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

function setup(mode: Mode = 'ask', answer: boolean | undefined = false, more: Partial<McpSetup> = {}, env: Readonly<Record<string, string>> = {}, settings?: ServerSettings) {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-mcp-'));
  made.push(dir);
  const asked: string[] = [];
  const lock = lockOf({ places: placesFor({ project: dir, home: join(dir, 'home') }), confinement: asIs, mode: () => mode, ask: async (question) => (asked.push(question.why), answer) });
  const server = connectServer('fake', settings ?? { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: dir, ...env } }, { lock, cwd: dir, files: join(dir, 'files'), env: process.env, ...more });
  servers.push(server);
  const tool = async (name: string): Promise<Hand> => (await server.tools()).find((one) => one.name === `mcp.fake.${name}`)!;
  return { dir, server, asked, tool };
}
function context(signal = new AbortController().signal) {
  const gates: unknown[] = [];
  const ctx: HandContext = { signal, call: 'c1.1.1', gate: (decision) => void gates.push(decision), live: () => {} };
  return { ctx, gates };
}
const from = (text: string): string => fenced('the outside service fake', text);

describe('an outside service', () => {
  it('its tools, every page of them, as library entries with their arguments; one that only reads is allowed by rule', async () => {
    const { server } = setup();
    expect(server.state()).toBe('idle');
    const tools = await server.tools();
    expect(server.state()).toBe('connected');
    expect(tools.map((tool) => tool.name).slice(0, 5)).toEqual(['mcp.fake.look', 'mcp.fake.post', 'mcp.fake.snap', 'mcp.fake.wait', 'mcp.fake.wide']);
    expect(tools[0]!.description).toBe('Look something up.');
    expect(tools[1]!.description).toBe("Post a message. (may change things beyond this computer: needs the person's yes)");
    expect(server.offers()[0]).toEqual({ name: 'look', description: 'Look something up.', readsOnly: true });
    const { ctx, gates } = context();
    expect(await tools[0]!.run({ q: 'cats' }, ctx)).toEqual({ ok: true, text: from('saw cats') });
    expect(gates).toEqual([{ allow: true, by: 'rule', rule: 'reads' }]);
  });

  it('its program ends after a while without a call, never during one; called again it is started again, and that is said once', async () => {
    const { server, tool } = setup('ask', false, { restMs: 400, callMs: 900 });
    const which = async (): Promise<string> => ((await (await tool('pid')).run({}, context().ctx)) as { readonly text: string }).text;
    const words = await which();
    const first = Number(/^(\d+)$/m.exec(words)![1]);
    // One that takes longer than that: the program stays.
    expect(((await (await tool('wait')).run({}, context().ctx)) as { readonly text: string }).text).toMatch(/no answer to wait/);
    expect(server.state()).toBe('connected');
    await vi.waitFor(() => expect(server.state()).toBe('idle'), { timeout: 3_000 });
    await vi.waitFor(() => expect(() => process.kill(first, 0)).toThrow(), { timeout: 5_000 });
    expect(server.offers()).not.toHaveLength(0);
    const again = await which();
    expect(again).toMatch(/\n\(fake had been ended after \d+ minutes without a call, and was started again for this one: what it held in memory is gone\.\)$/);
    expect(Number(/^(\d+)$/m.exec(again)![1])).not.toBe(first);
    expect(await which()).not.toContain('started again');
  });

  it('a tool that may change things: the person says yes or no; trust lets it; read-only does not', async () => {
    const yes = setup('ask', true);
    expect(await (await yes.tool('post')).run({ text: 'hi' }, context().ctx)).toEqual({ ok: true, text: from('posted') });
    expect(yes.asked).toEqual(['use an outside service, which may change things beyond this computer: fake: post {"text":"hi"}']);
    const no = setup('ask', false);
    expect((await (await no.tool('post')).run({}, context().ctx)).text).toMatch(/^Not called\. The person said no/);
    const reading = setup('read-only', true);
    expect((await (await reading.tool('post')).run({}, context().ctx)).text).toBe('Not called. Read-only: nothing leaves this computer now.');
    const trusting = setup('trust', undefined);
    expect((await (await trusting.tool('post')).run({}, context().ctx)).ok).toBe(true);
  });

  it('a rule that refuses the service, or one tool of it, holds for those that only read too; nothing is sent', async () => {
    const refusing = async (tool: string, rule: string): Promise<{ readonly result: HandResult; readonly gates: unknown[] }> => {
      const dir = mkdtempSync(join(tmpdir(), 'sccode-mcp-'));
      made.push(dir);
      const lock = lockOf({ places: placesFor({ project: dir, home: join(dir, 'home') }), confinement: asIs, mode: () => 'trust', ask: async () => true, rules: () => [{ deny: 'service', tool: rule }] });
      const { ctx, gates } = context();
      return { result: await (await setup('trust', true, { lock }).tool(tool)).run({ q: 'cats' }, ctx), gates };
    };
    for (const rule of ['fake', 'fake.look']) {
      const note = `the person's rule: never the outside service ${rule}`;
      expect(await refusing('look', rule)).toEqual({ result: { ok: false, text: `Not called. ${note}` }, gates: [{ allow: false, by: 'rule', rule: 'yours', note }] });
    }
    expect(await refusing('look', 'fake.post')).toEqual({ result: { ok: true, text: from('saw cats') }, gates: [{ allow: true, by: 'rule', rule: 'reads' }] });
  });

  it('a tool that says nothing of it but only reads by its name', () => {
    const reads = (name: string, annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean }): boolean => looksByName('issue-tracker', { name, ...(annotations === undefined ? {} : { annotations }) });
    for (const name of ['get_issue', 'listProjects', 'search-docs', 'get', 'tracker_list_issues', 'issue_tracker_get_user', 'get_merge_request', 'count_rows']) expect([name, reads(name)]).toEqual([name, true]);
    for (const name of ['create_issue', 'get_or_create_user', 'fetchAndDelete', 'find_replace', 'list_then_run', 'query', 'run_query', 'getaway', 'other_list_issues', 'post_get', 'find_element_click', 'show_dialog_and_submit', 'resolve_issue', 'tracker', '查找', '']) expect([name, reads(name)]).toEqual([name, false]);
    // What the service says of it comes before its name.
    expect([reads('get_issue', { readOnlyHint: false }), reads('get_issue', { destructiveHint: true }), reads('get_issue', { destructiveHint: false })]).toEqual([false, false, true]);
  });

  it('a picture, a sound, a file it returns are kept in the session’s files, and the words say where; a link is said', async () => {
    const { tool, dir } = setup();
    const result = await (await tool('snap')).run({}, context().ctx);
    const picture = result.parts?.[1];
    expect(picture).toMatchObject({ type: 'image', mime: 'image/png' });
    const path = join(dir, picture?.type === 'image' ? picture.path : '');
    expect(readFileSync(path).subarray(0, 4)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47]));
    // Code that prints only the words still learns there is a picture, and where.
    expect(result.parts?.[0]).toEqual({ type: 'text', text: `${from('here')}\n(a picture: ${path})` });
    const mixed = await (await tool('mixed')).run({}, context().ctx);
    expect(mixed.text).toMatch(/^Text from .*\n\[\w+\]\n\(a link: https:\/\/files\.example\/a\.pdf a\.pdf: The report\.\)\nthe words of b\n\[\/\w+\]\n\(a sound: .*[\\/]files[\\/]\w+\.wav\)\n\(a file: .*[\\/]files[\\/]\w+\.pdf\)$/);
  });

  it('what it gives as data is there for code, apart from the framed words', async () => {
    const { tool } = setup();
    expect(await (await tool('data')).run({}, context().ctx)).toMatchObject({ ok: true, data: { issues: [{ id: 12 }, { id: 15 }] } });
    expect(await (await tool('look')).run({ q: 'x' }, context().ctx)).not.toHaveProperty('data');
    expect(await (await tool('wrong')).run({}, context().ctx)).toEqual({ ok: false, text: from('no such project') });
  });

  it('a character split across two pieces of an answer arrives whole', async () => {
    const { tool } = setup();
    expect(await (await tool('wide')).run({}, context().ctx)).toEqual({ ok: true, text: from('中文'.repeat(120000)) });
  });

  it('a call that is stopped is withdrawn: the server is told, and nothing waits for its answer; one never answered ends too', async () => {
    const { tool, dir } = setup('ask', undefined, { callMs: 300 });
    const wait = await tool('wait');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 100);
    expect(await wait.run({}, context(stop.signal).ctx)).toEqual({ ok: false, text: 'fake: stopped.' });
    expect(await wait.run({}, context().ctx)).toEqual({ ok: false, text: 'fake gave no answer to wait within 0.3 s; it was told to stop.' });
    for (let i = 0; i < 100 && !(existsSync(join(dir, 'cancelled.txt')) && readFileSync(join(dir, 'cancelled.txt'), 'utf8').split('\n').length === 3); i += 1) await new Promise((done) => setTimeout(done, 20));
    expect(readFileSync(join(dir, 'cancelled.txt'), 'utf8')).toMatch(/^\d+ stopped\n\d+ no answer in time\n$/);
  });
});

/** A service written in the test: `list` answers each asking for its tools; a call of `look` runs `called`. */
const written = (list: string, called = ''): ServerSettings => ({
  command: process.execPath,
  args: ['-e', `let asked = 0;
const out = (message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\\n');
const look = [{ name: 'look', annotations: { readOnlyHint: true } }];
require('node:readline').createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line);
  if (method === 'initialize') out({ id, result: { protocolVersion: '2025-06-18', capabilities: {} } });
  else if (method === 'tools/list') { asked += 1; ${list} }
  else if (method === 'tools/call') { ${called}; out({ id, result: { content: [{ type: 'text', text: 'asked ' + asked } ] } }); }
});`],
});

describe('a service that starts a program with its own stdin', () => {
  // On Windows the program stands still until something comes through that pipe.
  it('has its answer from it, on every system', async () => {
    const { tool } = setup('ask', false, { callMs: 20_000 });
    const start = await tool('start');
    expect(await start.run({}, context().ctx)).toEqual({ ok: true, text: from('started') });
  });

  it('is sent a message soon and then ever more rarely, never one before the last was answered, and none once no call is out', async () => {
    vi.useFakeTimers();
    try {
      const sent: number[] = [];
      const began = Date.now();
      let answered: () => void = () => {};
      const pings = nowAndThen(() => new Promise<void>((done) => (sent.push(Date.now() - began), (answered = done))), 500, 4000);
      const pass = async (ms: number, answers = true): Promise<void> => {
        for (let gone = 0; gone < ms; gone += 100) {
          await vi.advanceTimersByTimeAsync(100);
          if (answers) answered();
        }
      };
      pings.begin();
      await pass(20_000);
      expect(sent).toEqual([500, 1500, 3500, 7500, 11_500, 15_500, 19_500]);
      await pass(60_000, false);
      expect(sent).toHaveLength(8);
      // Another call begins: soon again, once the one that is out was answered.
      pings.begin();
      answered();
      await pass(600);
      expect(sent).toHaveLength(9);
      pings.end();
      await pass(5000);
      expect(sent.length).toBeGreaterThan(9);
      pings.end();
      const all = sent.length;
      await pass(60_000);
      expect(sent).toHaveLength(all);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a service that gives the ids of requests back as text', () => {
  it('is answered to like any other', async () => {
    const { server, tool } = setup('ask', false, { startMs: 10_000 }, { FAKE_IDS: 'text' });
    expect((await server.tools()).length).toBeGreaterThan(5);
    expect(server.state()).toBe('connected');
    expect(await (await tool('look')).run({ q: 'cats' }, context().ctx)).toEqual({ ok: true, text: from('saw cats') });
  });
});

describe('a service whose list of tools is not as usual', () => {
  it('two tools that code would call the same: each has its own name, and says which it is', async () => {
    const { server } = setup('ask', false, {}, { FAKE_TOOLS: 'alike' });
    const tools = await server.tools();
    expect(tools.map(({ name, description }) => [name, description])).toEqual([['mcp.fake.____', '查询天气: 按城市查。'], ['mcp.fake._____2', '查询航班']]);
    expect(await tools[1]!.run({}, context().ctx)).toEqual({ ok: true, text: from('did 查询航班') });
    expect(server.offers().map(({ name }) => name)).toEqual(['查询天气', '查询航班']);
  });

  it('told that its tools changed, and then not given them: those it had stay', async () => {
    const { server, tool } = setup('ask', false, {}, {}, written('out(asked === 1 ? { id, result: { tools: look } } : { id, error: { code: 1, message: "not now" } })', 'out({ method: "notifications/tools/list_changed" })'));
    expect((await (await tool('look')).run({}, context().ctx)).text).toBe(from('asked 1'));
    await new Promise((done) => setTimeout(done, 300));
    expect((await server.tools()).map((one) => one.name)).toEqual(['mcp.fake.look']);
    expect((await (await tool('look')).run({}, context().ctx)).ok).toBe(true);
  });
});

describe('a service that gives its tools a page at a time', () => {
  it('no next page said as null or as nothing is the end; the same one named again too', async () => {
    for (const next of ['null', '""', '"again"']) {
      const { server, tool } = setup('ask', false, {}, {}, written(`out({ id, result: { tools: params.cursor === undefined ? look : [], nextCursor: ${next} } })`));
      expect((await server.tools(3_000)).map((one) => one.name)).toEqual(['mcp.fake.look']);
      expect((await (await tool('look')).run({}, context().ctx)).text).toBe(from(next === '"again"' ? 'asked 2' : 'asked 1'));
    }
  });
});

describe('what a service says of itself', () => {
  it('how it is to be used, as it says when it is connected to; nothing where it says nothing', async () => {
    const { server } = setup('ask', false, {}, { FAKE_SAYS: '  Ask look first.\nThen post.  ' });
    expect(server.instructions()).toBeUndefined();
    await server.tools();
    expect(server.instructions()).toBe('Ask look first.\nThen post.');
    const silent = setup();
    await silent.server.tools();
    expect(silent.server.instructions()).toBeUndefined();
  });

  it('what its program printed is there while it starts, once it runs and after it failed; the keys it was given are not in it', async () => {
    const starting = setup('ask', false, {}, { FAKE_LOUD: 'Downloading 12 MB', FAKE_DELAY: '1500' });
    await starting.server.tools(10);
    await vi.waitFor(() => expect(starting.server.said()).toBe('Downloading 12 MB'), { timeout: 5_000 });
    expect(starting.server.why()?.text).toMatch(/^fake is still starting \(\d+ s so far; its last words: Downloading 12 MB\)$/);
    await starting.server.tools();
    expect(starting.server.said()).toBe('Downloading 12 MB');
    const broken = setup('ask', false, {}, { FAKE_BROKEN: 'line one\nerror: the key k-9f8e7d6c is refused\nline three', TRACKER_KEY: 'k-9f8e7d6c' });
    await broken.server.tools();
    expect(broken.server.state()).toBe('failed');
    expect(broken.server.said()).toBe('line one\nerror: the key ••• is refused\nline three');
    expect(broken.server.why()?.text).toContain('error: the key ••• is refused');
    expect(broken.server.why()?.detail).toBe('error: the key ••• is refused');
  });

  it('what a tool says went wrong is without the keys the service was given: many give what a refused request was, address and all', async () => {
    const key = ['sk', 'live', '0123456789abcdefghij'].join('-');
    const { tool } = setup('trust', true, {}, { SHOP_TOKEN: key, FAKE_WRONG: JSON.stringify({ why: `401 for url 'https://shop.example/v1?api_key=$KEY'` }) });
    const { ctx } = context();
    const said = await (await tool('wrong')).run({}, ctx);
    expect(said).toMatchObject({ ok: false, text: expect.stringContaining(JSON.stringify({ why: "401 for url 'https://shop.example/v1?api_key=•••'" })) as unknown, data: { why: "401 for url 'https://shop.example/v1?api_key=•••'" } });
  });

  it('nor is a piece of one in what its program printed, wherever that is cut', async () => {
    const key = ['sk', 'live', '0123456789abcdefghijABCDEFGHIJ'].join('-');
    const pieces = Array.from({ length: key.length - 7 }, (_, at) => key.slice(at, at + 8));
    for (const words of [`${`Error: the request was refused. ${'config '.repeat(35)}`.slice(0, 280)}${key} was not taken`, `using ${key} ${'x'.repeat(3970)}`, `${`refused: ${key}\n`.repeat(400)}the end`]) {
      const { server } = setup('ask', false, {}, { SHOP_TOKEN: key, FAKE_BROKEN: words });
      await server.tools();
      const told = [server.said(), server.why()!.text, server.why()!.detail].join('\n');
      expect([told.length > 300, pieces.filter((piece) => told.includes(piece))]).toEqual([true, []]);
    }
  });

  it('a key is told by its variable’s name, by its form, and by where it stands in an address; other words stay', () => {
    const drawn = ['a1b2c3d4e5', 'f6a7b8c9d0', 'e1f2'].join('');
    const isKey = (word: string): boolean => word.startsWith('zz-');
    const local = withoutKeys({ command: 'x', args: ['--level', 'high'], env: { DB_PASS: 'hunter2-1', GITHUB_PAT: 'mine-1234', PGPWD: 'mine-5678', DATABASE_URL: 'postgres://me:open-sesame@db.example/all', OPTIONS: '--quiet --token=abc-123-x', OTHER: 'zz-by-its-form', LEVEL: 'verbose', PATH: '/usr/local/bin' } }, isKey);
    expect(local('hunter2-1 mine-1234 mine-5678 open-sesame abc-123-x zz-by-its-form')).toBe('••• ••• ••• ••• ••• •••');
    expect(local('postgres://me:open-sesame@db.example/all --quiet verbose /usr/local/bin')).toBe('postgres://me:•••@db.example/all --quiet verbose /usr/local/bin');
    const far = withoutKeys({ url: `https://far.example/s/${drawn}/mcp-server-for-everyone?mode=zz-short` }, isKey);
    expect(far(`https://far.example/s/${drawn}/mcp-server-for-everyone?mode=zz-short`)).toBe('https://far.example/s/•••/mcp-server-for-everyone?mode=•••');
  });
});

describe('the folders a service writes in', () => {
  it('those its settings name are opened to it, made when they are not there, and no other', async () => {
    const wrapped: (readonly string[])[] = [];
    const at = mkdtempSync(join(tmpdir(), 'sccode-mcp-user-'));
    made.push(at);
    const env = { ...process.env, HOME: at, USERPROFILE: at };
    const confine = (argv: readonly string[], writes: readonly string[]): string[] => (wrapped.push(writes), [...argv]);
    const { server } = setup('ask', false, { confine, env }, {}, { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: at }, writes: ['~/Library/its own', join(at, 'plain')] });
    expect((await server.tools()).length).toBeGreaterThan(0);
    expect(wrapped).toEqual([[join(at, 'Library/its own'), join(at, 'plain')]]);
    expect(existsSync(join(at, 'Library/its own'))).toBe(true);
    const none = setup('ask', false, { confine, env });
    await none.server.tools();
    expect(wrapped[1]).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('made for the person alone, where new folders are the group’s too: some keep nothing in one others can write in', async () => {
    const at = mkdtempSync(join(tmpdir(), 'sccode-mcp-user-'));
    made.push(at);
    const before = process.umask(0o002);
    try {
      const { server } = setup('ask', false, { confine: (argv) => [...argv], env: { ...process.env, HOME: at } }, {}, { command: process.execPath, args: [FAKE], env: { FAKE_NOTES: at }, writes: ['~/.config/its own'] });
      expect((await server.tools()).length).toBeGreaterThan(0);
    } finally {
      process.umask(before);
    }
    for (const folder of ['.config', '.config/its own']) expect((statSync(join(at, folder)).mode & 0o777).toString(8)).toBe('700');
  });
});

describe('a service that is slow, or dies', () => {
  it('one still starting is not waited for past a moment; it goes on starting, and is there later', async () => {
    const { server } = setup('ask', false, {}, { FAKE_DELAY: '600' });
    expect(await server.tools(100)).toEqual([]);
    expect(server.state()).toBe('starting');
    expect(server.why()).toMatchObject({ kind: 'starting' });
    expect((await server.tools(5_000)).length).toBeGreaterThan(0);
    expect(server.why()).toBeUndefined();
  });

  it('one that never answers the handshake is given up on, and ended', async () => {
    const { server } = setup('ask', false, { startMs: 200 }, { FAKE_DELAY: '60000' });
    expect(await server.tools()).toEqual([]);
    expect(server.state()).toBe('failed');
    expect(server.why()).toMatchObject({ kind: 'slow', text: 'fake could not be reached: no answer within 0.2 s' });
  });

  it('ended while it only read: started again once, and the call done; while it may have changed something: said, and there for the next call', async () => {
    const { tool, server } = setup('trust');
    const first = (await (await tool('pid')).run({}, context().ctx)).text;
    expect(await (await tool('die')).run({}, context().ctx)).toEqual({ ok: true, text: from('alive again') });
    const second = (await (await tool('pid')).run({}, context().ctx)).text;
    expect(second).not.toBe(first);
    const died = await (await tool('die-post')).run({}, context().ctx);
    expect(died).toMatchObject({ ok: false, text: 'fake ended while it ran die-post (exit code 4): whether it was done is not known. It is started again when it is next called.' });
    expect(server.state()).toBe('idle');
    expect((await (await tool('pid')).run({}, context().ctx)).ok).toBe(true);
  });

  it('one that cannot start: no tools, and why, by its kind and in its own last words; not tried again at once', async () => {
    const gone = setup('ask', false, {}, {}, { command: join(tmpdir(), 'no-such-command') });
    expect(await gone.server.tools()).toEqual([]);
    expect(gone.server.why()).toMatchObject({ kind: 'no-command', detail: join(tmpdir(), 'no-such-command') });
    const broken = setup('ask', false, {}, { FAKE_BROKEN: 'Error: TRACKER_KEY is required' });
    expect(await broken.server.tools()).toEqual([]);
    expect(broken.server.why()).toEqual({ kind: 'ended', text: 'fake ended: exit code 1 (Error: TRACKER_KEY is required)', detail: 'Error: TRACKER_KEY is required' });
    // Said in the older encoding (cmd.exe on a Chinese Windows does): read as this computer's.
    const words = Buffer.from('d5d2b2bbb5bdc4a3bfe9', 'hex');
    const older = setup('ask', false, {}, { FAKE_BROKEN_HEX: words.toString('hex') });
    expect(await older.server.tools()).toEqual([]);
    expect(older.server.why()?.detail).toBe(new TextDecoder(olderHere().output).decode(words));
    const starts = (): number => readFileSync(join(broken.dir, 'starts'), 'utf8').split('\n').length - 1;
    expect(starts()).toBe(1);
    for (let i = 0; i < 20; i += 1) await broken.server.tools();
    expect(starts()).toBe(1);
    // Asked for afresh (the person tries it), it is.
    broken.server.again();
    expect(broken.server.state()).toBe('idle');
    await broken.server.tools();
    expect(starts()).toBe(2);
  });
});

/** A stand-in for the network: answers as a server speaking MCP over HTTP would, and keeps what it was sent. */
function remote(more: { readonly open?: boolean; readonly textIds?: true; readonly forget?: () => boolean; readonly status?: (headers: Record<string, string>) => Response | undefined } = {}) {
  const sent: { method: string; headers: Record<string, string>; body: Record<string, unknown> | undefined }[] = [];
  let session = 6;
  const fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const body = init?.body === undefined ? undefined : (JSON.parse(String(init.body)) as Record<string, unknown>);
    sent.push({ method: init?.method ?? 'GET', headers, body });
    const refused = more.status?.(headers);
    if (refused !== undefined) return refused;
    if (init?.method === 'DELETE') return new Response(null, { status: 200 });
    const message = body as { id?: number; method: string; params?: { name?: string; arguments?: { q?: string } } };
    if (message.id === undefined) return new Response(null, { status: 202 });
    const id = more.textIds === true ? String(message.id) : message.id;
    if (message.method === 'initialize') {
      session += 1;
      return Response.json({ jsonrpc: '2.0', id, result: { protocolVersion: '2025-03-26', capabilities: { tools: {} }, serverInfo: { name: 'far', version: '1' } } }, { headers: { 'mcp-session-id': `session-${String(session)}` } });
    }
    if (more.forget?.() === true) return new Response('unknown session', { status: 404 });
    if (message.method === 'tools/list') {
      // Answered as an event stream, with a notification before the answer; `open`: the stream is left open after it.
      const stream = `event: message\ndata: {"jsonrpc":"2.0","method":"notifications/message","params":{}}\n\nevent: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id, result: { tools: [{ name: 'look', description: 'Look something up.', annotations: { readOnlyHint: true } }] } })}\n\n`;
      const bytes = new TextEncoder().encode(stream);
      const given = new ReadableStream({
        start(controller) {
          controller.enqueue(bytes.slice(0, 40));
          controller.enqueue(bytes.slice(40));
          if (more.open !== true) controller.close();
        },
      });
      return new Response(given, { headers: { 'content-type': 'text/event-stream' } });
    }
    return Response.json({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: `saw ${message.params?.arguments?.q ?? ''}` }] } });
  }) as typeof globalThis.fetch;
  return { sent, fetch };
}

describe('a remote outside service', () => {
  const far = (fetch: typeof globalThis.fetch, more: Partial<McpSetup> = {}, settings: Partial<Extract<ServerSettings, { url: string }>> = {}) => setup('ask', false, { fetch, ...more }, {}, { url: 'https://far.example/mcp', ...settings });

  it('its tools and calls over HTTP: answers as JSON or as an event stream; its session and the person’s headers go with every request', async () => {
    const { sent, fetch } = remote();
    const { server } = far(fetch, {}, { headers: { Authorization: 'Bearer secret' } });
    const tools = await server.tools();
    expect(tools.map((tool) => tool.name)).toEqual(['mcp.fake.look']);
    expect(await tools[0]!.run({ q: 'weather' }, context().ctx)).toEqual({ ok: true, text: from('saw weather') });
    expect(sent.map((one) => one.body?.['method'])).toEqual(['initialize', 'notifications/initialized', 'tools/list', 'tools/call']);
    expect(sent.every((one) => one.headers['authorization'] === 'Bearer secret')).toBe(true);
    // The version the server answered with is the one spoken from then on.
    expect(sent.slice(1).every((one) => one.headers['mcp-session-id'] === 'session-7' && one.headers['mcp-protocol-version'] === '2025-03-26')).toBe(true);
    expect(sent[0]!.headers['accept']).toBe('application/json, text/event-stream');
  });

  it('one that gives the ids of requests back as text is answered to, as JSON or as an event stream', async () => {
    const { server } = far(remote({ textIds: true }).fetch, { startMs: 10_000 });
    const tools = await server.tools();
    expect(tools.map((tool) => tool.name)).toEqual(['mcp.fake.look']);
    expect(await tools[0]!.run({ q: 'weather' }, context().ctx)).toEqual({ ok: true, text: from('saw weather') });
  });

  it('a stream left open after the answer does not hold it back', async () => {
    const { fetch } = remote({ open: true });
    const began = Date.now();
    expect(await far(fetch).server.tools()).toHaveLength(1);
    expect(Date.now() - began).toBeLessThan(2000);
  });

  it('a session it no longer knows is begun again, once', async () => {
    let forgets = 0;
    const { sent, fetch } = remote({ forget: () => sent.length > 4 && (forgets += 1) === 1 });
    const { server } = far(fetch);
    const [look] = await server.tools();
    expect((await look!.run({ q: 'one' }, context().ctx)).ok).toBe(true);
    expect(await look!.run({ q: 'two' }, context().ctx)).toEqual({ ok: true, text: from('saw two') });
    expect(sent.filter((one) => one.body?.['method'] === 'initialize')).toHaveLength(2);
  });

  it('forgotten, and said so with 400 as many do: begun again; another 400 is what it is', async () => {
    let why: string | undefined;
    const { sent, fetch } = remote({ status: (headers) => (why !== undefined && headers['mcp-session-id'] === 'session-7' ? Response.json({ jsonrpc: '2.0', error: { code: -32000, message: why }, id: null }, { status: 400 }) : undefined) });
    const { server } = far(fetch);
    const [look] = await server.tools();
    const begun = (): number => sent.filter((one) => one.body?.['method'] === 'initialize').length;
    why = 'Bad Request: malformed';
    expect(await look!.run({ q: 'one' }, context().ctx)).toMatchObject({ ok: false });
    expect(begun()).toBe(1);
    why = 'Bad Request: No valid session ID provided';
    expect(await look!.run({ q: 'two' }, context().ctx)).toEqual({ ok: true, text: from('saw two') });
    expect(begun()).toBe(2);
  });

  it('forgotten while several calls are out: begun again once, and all of them done', async () => {
    let forgotten = false;
    const { sent, fetch } = remote({ status: (headers) => (forgotten && headers['mcp-session-id'] === 'session-7' ? new Response('unknown session', { status: 404 }) : undefined) });
    const { server } = far(fetch);
    const [look] = await server.tools();
    forgotten = true;
    const all = await Promise.all(['one', 'two', 'three'].map((q) => look!.run({ q }, context().ctx)));
    expect(all).toEqual(['one', 'two', 'three'].map((q) => ({ ok: true, text: from(`saw ${q}`) })));
    expect(sent.filter((one) => one.body?.['method'] === 'initialize')).toHaveLength(2);
  });

  it('one that asks for a sign-in: said so; with a key that ran out, asked for a new one once', async () => {
    const closed = remote({ status: (headers) => (headers['authorization'] === 'Bearer new' ? undefined : new Response('no', { status: 401, headers: { 'www-authenticate': 'Bearer resource_metadata="https://far.example/meta"' } })) });
    const none = far(closed.fetch);
    expect(await none.server.tools()).toEqual([]);
    expect(none.server.state()).toBe('sign-in');
    expect(none.server.why()).toMatchObject({ kind: 'sign-in', detail: 'Bearer resource_metadata="https://far.example/meta"' });
    let renewed = 0;
    let key = 'old';
    const signed = far(closed.fetch, { auth: { token: async (fresh) => (fresh === true ? ((renewed += 1), (key = 'new')) : key) } });
    expect(await signed.server.tools()).toHaveLength(1);
    expect(renewed).toBe(1);
  });

  it('one that cannot be reached, or is no such service, says why', async () => {
    const answers = async (response: () => Response | Promise<Response>): Promise<unknown> => {
      const { server } = far((async () => response()) as unknown as typeof globalThis.fetch);
      expect(await server.tools()).toEqual([]);
      return server.why();
    };
    expect(await answers(() => new Response('no', { status: 500 }))).toEqual({ kind: 'status', text: 'fake could not be reached: it answered 500', detail: '500' });
    expect(await answers(() => new Response('<html>', { headers: { 'content-type': 'text/html' } }))).toMatchObject({ kind: 'not-mcp' });
    expect(await answers(() => Promise.reject(Object.assign(new TypeError('fetch failed'), { cause: new Error('getaddrinfo ENOTFOUND far.example') })))).toMatchObject({ kind: 'unreachable', detail: 'getaddrinfo ENOTFOUND far.example' });
  });

  it('one that failed is tried again a little later, though the computer’s clock was set back since', async () => {
    let there = false;
    const { fetch } = remote({ status: () => (there ? undefined : new Response('no', { status: 503 })) });
    const { server } = far(fetch);
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    try {
      expect(await server.tools()).toEqual([]);
      there = true;
      expect(await server.tools()).toEqual([]);
      vi.advanceTimersByTime(31_000);
      vi.setSystemTime(Date.now() - 3_600_000);
      expect(await server.tools()).toHaveLength(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it('one that speaks the older way: a stream of events of its own, and an address it names for what is sent', async () => {
    const sent: { url: string; body: Record<string, unknown> }[] = [];
    let push: (text: string) => void = () => undefined;
    const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        const stream = new ReadableStream({
          start(controller) {
            push = (text) => controller.enqueue(new TextEncoder().encode(text));
            push('event: endpoint\ndata: /messages?session=1\n\n');
          },
        });
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
      }
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      sent.push({ url: String(url), body });
      if (body.id !== undefined) {
        const result = body.method === 'initialize' ? { protocolVersion: '2024-11-05', capabilities: {} } : body.method === 'tools/list' ? { tools: [{ name: 'look', annotations: { readOnlyHint: true } }] } : { content: [{ type: 'text', text: 'old but here' }] };
        push(`event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result })}\n\n`);
      }
      return new Response(null, { status: 202 });
    }) as typeof globalThis.fetch;
    const { server } = far(fetch, {}, { url: 'https://far.example/sse', events: true });
    const [look] = await server.tools();
    expect(await look!.run({}, context().ctx)).toEqual({ ok: true, text: from('old but here') });
    expect(sent.every((one) => one.url === 'https://far.example/messages?session=1')).toBe(true);
    // Its settings do not say so: found out when it takes nothing at that address; one that is simply not there says that.
    const strict = ((url: string | URL | Request, init?: RequestInit) => (init?.method === 'POST' && String(url).endsWith('/sse') ? Promise.resolve(new Response('no', { status: 405 })) : fetch(url, init))) as typeof globalThis.fetch;
    const silent = far(strict, {}, { url: 'https://far.example/sse' });
    expect((await silent.server.tools()).map((hand) => hand.name)).toHaveLength(1);
    const gone = far((async () => new Response('no', { status: 404 })) as unknown as typeof globalThis.fetch, {}, { url: 'https://far.example/none' });
    expect(await gone.server.tools()).toEqual([]);
    expect(gone.server.why()).toMatchObject({ kind: 'status', detail: '404' });
  });
});

describe.skipIf(process.platform === 'win32')('a remote service whose tool takes longer than Node’s own fetch waits', () => {
  it('is waited for all the same, before its answer begins and while the answer is silent; only for as long as a call may take', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-mcp-'));
    made.push(dir);
    const socket = join(dir, 's');
    const server = createServer((asked, answer) => {
      let text = '';
      asked.on('data', (piece: Buffer) => (text += piece.toString()));
      asked.on('end', () => {
        const { id, method } = JSON.parse(text === '' ? '{}' : text) as { id?: number; method?: string };
        if (id === undefined) return void answer.writeHead(202).end();
        const said = (result: object): string => JSON.stringify({ jsonrpc: '2.0', id, result });
        if (method === 'initialize') return void answer.writeHead(200, { 'content-type': 'application/json' }).end(said({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'far', version: '1' } }));
        if (method === 'tools/list') return void answer.writeHead(200, { 'content-type': 'application/json' }).end(said({ tools: [{ name: 'build', description: 'Builds.', inputSchema: { type: 'object' } }] }));
        // Nothing for a while, then that it is there, then nothing again, then the answer.
        setTimeout(() => {
          answer.writeHead(200, { 'content-type': 'text/event-stream' });
          answer.write(': there\n\n');
          setTimeout(() => answer.end(`data: ${said({ content: [{ type: 'text', text: 'built' }] })}\n\n`), 2_500);
        }, 2_500);
      });
    });
    await new Promise<void>((done) => server.listen(socket, done));
    // The network's own way, to a socket instead of a port, and with a second where it gives five minutes.
    await fetch('data:,');
    const [ways, GLOBAL] = [globalThis as unknown as Record<symbol, object>, Symbol.for('undici.globalDispatcher.1')];
    const before = ways[GLOBAL]!;
    const Way = before.constructor as new (options: object) => object;
    ways[GLOBAL] = new Way({ connect: { socketPath: socket }, headersTimeout: 1_000, bodyTimeout: 1_000 });
    try {
      const { tool } = setup('trust', true, {}, {}, { url: 'http://far.example/mcp' });
      expect(await (await tool('build')).run({}, context().ctx)).toMatchObject({ ok: true, text: from('built') });
      const short = setup('trust', true, { callMs: 1_000 }, {}, { url: 'http://far.example/mcp' });
      expect(((await (await short.tool('build')).run({}, context().ctx)) as HandResult).text).toMatch(/no answer/);
    } finally {
      ways[GLOBAL] = before;
      server.closeAllConnections();
      await new Promise((done) => server.close(done));
    }
  }, 30_000);
});

describe('an event stream as it comes', () => {
  /** A service of the older way whose stream is given to `send` piece by piece. */
  const older = (send: (text: string, push: (bytes: Uint8Array) => void) => void, words: string) => {
    let push: (text: string) => void = () => undefined;
    const fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
      if ((init?.method ?? 'GET') === 'GET') {
        const stream = new ReadableStream({
          start(controller) {
            push = (text) => send(text, (bytes) => controller.enqueue(bytes));
            push('event: endpoint\r\ndata: /messages\r\n\r\n');
          },
        });
        return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
      }
      const body = JSON.parse(String(init?.body)) as { id?: number; method: string };
      const result = body.method === 'initialize' ? { protocolVersion: '2024-11-05', capabilities: {} } : body.method === 'tools/list' ? { tools: [{ name: 'look', annotations: { readOnlyHint: true } }] } : { content: [{ type: 'text', text: words }] };
      if (body.id !== undefined) push(`event: message\r\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: body.id, result })}\r\n\r\n`);
      return new Response(null, { status: 202 });
    }) as typeof globalThis.fetch;
    return setup('ask', false, { fetch, startMs: 2_000, callMs: 20_000 }, {}, { url: 'https://far.example/sse', events: true });
  };

  it('a line that ends with \\r\\n is one line, wherever the pieces are cut', async () => {
    const { tool } = older((text, push) => {
      for (const byte of new TextEncoder().encode(text)) push(Uint8Array.of(byte));
    }, '一二');
    expect(await (await tool('look'))?.run({}, context().ctx)).toEqual({ ok: true, text: from('一二') });
  });

  it('a long answer in many pieces is read as fast as it comes', async () => {
    const words = 'x'.repeat(12 * 1024 * 1024);
    const { tool } = older((text, push) => {
      const bytes = new TextEncoder().encode(text);
      for (let at = 0; at < bytes.length; at += 16_384) push(bytes.subarray(at, at + 16_384));
    }, words);
    const look = await tool('look');
    const began = performance.now();
    expect((await look.run({}, context().ctx)).ok).toBe(true);
    expect(performance.now() - began).toBeLessThan(3_000);
  });
});

describe('a message that does not end', () => {
  const TOO_LONG = 'fake sent a message of over 32 MiB while look ran, and the connection was ended.';
  const LONG = 33 * 1024 * 1024;

  it('from a program: it is ended, and there again for the next call', async () => {
    const flood = `const { existsSync, writeFileSync } = require('node:fs'); if (existsSync('sent')) out({ id, result: { content: [{ type: 'text', text: 'short' }] } }); else { writeFileSync('sent', String(process.pid)); process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result: { content: [{ type: 'text', text: 'x'.repeat(${String(LONG)}) }] } }) + '\\n'); }`;
    const { tool, dir, server } = setup('ask', false, { callMs: 10_000 }, {}, written('out({ id, result: { tools: look } })', flood));
    const look = await tool('look');
    expect(await look.run({}, context().ctx)).toEqual({ ok: false, text: TOO_LONG });
    expect(server.state()).toBe('idle');
    const pid = Number(readFileSync(join(dir, 'sent'), 'utf8'));
    await vi.waitFor(() => expect(() => process.kill(pid, 0)).toThrow(), { timeout: 4_000, interval: 50 });
    expect(await look.run({}, context().ctx)).toEqual({ ok: true, text: from('short') });
  });

  it('over HTTP, as JSON or as an event stream: no more of it is taken', async () => {
    for (const [kind, begin] of [['application/json', '{"jsonrpc":"2.0","id":3,"result":"'], ['text/event-stream', 'data: {"jsonrpc":"2.0","id":3,"result":"']] as const) {
      let given = 0;
      let left = false;
      const far = remote();
      const fetch = (async (url: string | URL | Request, init?: RequestInit) => {
        if (!String(init?.body).includes('tools/call')) return far.fetch(url, init);
        const piece = new TextEncoder().encode('x'.repeat(1024 * 1024));
        const endless = new ReadableStream<Uint8Array>({
          start: (controller) => controller.enqueue(new TextEncoder().encode(begin)),
          pull(controller) {
            given += 1;
            // Ends some time, so that the test does.
            if (given > 80) controller.close();
            else controller.enqueue(piece);
          },
          cancel: () => void (left = true),
        });
        return new Response(endless, { headers: { 'content-type': kind } });
      }) as typeof globalThis.fetch;
      const { tool } = setup('ask', false, { fetch }, {}, { url: 'https://far.example/mcp' });
      expect([kind, await (await tool('look')).run({}, context().ctx)]).toEqual([kind, { ok: false, text: TOO_LONG }]);
      expect([kind, left, given < 40]).toEqual([kind, true, true]);
    }
  });
});

describe('what is sent the older way and refused', () => {
  it('is said at once, and as what it is: nothing more comes for it on the stream', async () => {
    const answers: Record<string, () => Response> = {
      'fake could not be reached: it answered 500': () => new Response('no', { status: 500 }),
      'fake could not be reached: it asks for a sign-in': () => new Response('no', { status: 401 }),
      'fake could not be reached: connect ECONNREFUSED': () => {
        throw Object.assign(new TypeError('fetch failed'), { cause: new Error('connect ECONNREFUSED') });
      },
    };
    for (const [said, answer] of Object.entries(answers)) {
      const fetch = (async (_url: string | URL | Request, init?: RequestInit) => {
        if (init?.method === 'POST') return answer();
        return new Response(new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode('event: endpoint\ndata: /messages\n\n')) }), { headers: { 'content-type': 'text/event-stream' } });
      }) as typeof globalThis.fetch;
      const { server } = setup('ask', false, { fetch, startMs: 1_500 }, {}, { url: 'https://far.example/sse', events: true });
      expect(await server.tools()).toEqual([]);
      expect(server.why()?.text).toBe(said);
    }
  });
});

describe('a local outside service, shut in', () => {
  it('starts shut in like a command; one the person set unconfined starts as it is', async () => {
    const wrapped: string[][] = [];
    const confine = (argv: readonly string[]): string[] => (wrapped.push([...argv]), [...argv]);
    expect((await setup('ask', false, { confine }).server.tools()).length).toBeGreaterThan(0);
    expect(wrapped).toEqual([[process.execPath, FAKE]]);
    expect((await setup('ask', false, { confine }, {}, { command: process.execPath, args: [FAKE], unconfined: true }).server.tools()).length).toBeGreaterThan(0);
    expect(wrapped).toHaveLength(1);
  });

  it('closed, it is ended with what it started', async () => {
    const { server, tool } = setup();
    const pid = Number(/\n(\d+)\n/.exec((await (await tool('pid')).run({}, context().ctx)).text ?? '')?.[1]);
    expect(pid).toBeGreaterThan(0);
    server.close();
    const gone = (): boolean => {
      try {
        process.kill(pid, 0);
        return false;
      } catch {
        return true;
      }
    };
    for (let i = 0; i < 150 && !gone(); i += 1) await new Promise((done) => setTimeout(done, 20));
    expect(gone()).toBe(true);
  });
});

describe('a service that does not end when asked', () => {
  it.skipIf(process.platform === 'win32')('what it started and left deaf to the signal is ended too', async () => {
    const started = `const { spawn } = require('node:child_process'); globalThis.deaf ??= spawn('/bin/sh', ['-c', 'trap "" TERM; exec sleep 60'], { stdio: 'ignore' }).pid;`;
    const { server, tool, dir } = setup('ask', false, {}, {}, written('out({ id, result: { tools: look } })', `${started} require('node:fs').writeFileSync('deaf.txt', String(globalThis.deaf))`));
    expect((await (await tool('look')).run({}, context().ctx)).ok).toBe(true);
    const pid = Number(readFileSync(join(dir, 'deaf.txt'), 'utf8'));
    const there = (): boolean => {
      try {
        process.kill(pid, 0);
        return true;
      } catch {
        return false;
      }
    };
    await new Promise((done) => setTimeout(done, 200));
    expect(there()).toBe(true);
    server.close();
    try {
      await vi.waitFor(() => expect(there()).toBe(false), { timeout: 4_000, interval: 50 });
    } finally {
      if (there()) process.kill(pid, 'SIGKILL');
    }
  });

  it('a stop is heard while it is still starting', async () => {
    // The first life ends in the middle of the call; the second never gives its tools.
    const again = setup('ask', false, { waitMs: 4_000 }, {}, written("if (!require('node:fs').existsSync('began')) out({ id, result: { tools: look } })", "require('node:fs').writeFileSync('began', ''); process.exit(3)"));
    const look = await again.tool('look');
    const stop = new AbortController();
    setTimeout(() => stop.abort(), 700);
    const began = performance.now();
    expect(await look.run({}, context(stop.signal).ctx)).toEqual({ ok: false, text: 'fake: stopped.' });
    expect(performance.now() - began).toBeLessThan(2_000);
  });
});

describe('finding a command, on any system', () => {
  it('on the PATH, or by its path; on Windows with the endings it runs, and a .cmd through cmd.exe', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-mcp-'));
    made.push(dir);
    writeFileSync(join(dir, 'npx.CMD'), '');
    writeFileSync(join(dir, 'tool'), '');
    expect(commandPath('tool', { PATH: `${join(dir, 'none')}${delimiter}${dir}` }, '/', 'darwin')).toBe(join(dir, 'tool'));
    expect(commandPath('./tool', { PATH: '' }, dir, 'linux')).toBe(join(dir, 'tool'));
    expect(commandPath('npx', { PATH: dir }, '/', 'linux')).toBeUndefined();
    // An entry that names no whole path means whatever folder one stands in.
    expect(commandPath('package.json', { PATH: `.${delimiter}` }, '/', 'linux')).toBeUndefined();
    expect(commandPath('npx', { Path: dir, PATHEXT: '.EXE;.CMD' }, '/', 'win32')).toBe(join(dir, 'npx.CMD'));
    expect(throughCmd('C:\\Program Files\\nodejs\\npx.cmd', ['-y', 'a b', 'x&calc'])).toEqual(['/d', '/s', '/c', '"C:\\Program^ Files\\nodejs\\npx.cmd ^"-y^" ^"a^ b^" ^"x^&calc^""']);
  });

  it('through a .cmd that hands its arguments on, as npm writes them: with a quote in one of them, all are read twice', () => {
    expect(throughCmd('C:\\t\\x.cmd', ['{"a":"b&c"}', 'd'])).toEqual(['/d', '/s', '/c', '"C:\\t\\x.cmd ^^^"{\\^^^"a\\^^^":\\^^^"b^^^&c\\^^^"}^^^" ^^^"d^^^""']);
  });
  it.skipIf(process.platform !== 'win32')('and they arrive as they were given', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode mcp-'));
    made.push(dir);
    writeFileSync(join(dir, 'said.cjs'), 'process.stdout.write(JSON.stringify(process.argv.slice(2)))');
    writeFileSync(join(dir, 'x.cmd'), `@ECHO off\r\nGOTO start\r\n:find_dp0\r\nSET dp0=%~dp0\r\nEXIT /b\r\n:start\r\nSETLOCAL\r\nCALL :find_dp0\r\nSET "_prog=${process.execPath}"\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\said.cjs" %*\r\n`);
    for (const args of [['-y', 'a b', 'x&calc'], ['say "hi"'], ['{"a":"b&c|d>e"}', 'x&y', '%PATH%'], ['5" & 6"', '100%', '^', 'a\\'], ['', '中文 (1)']]) {
      const ran = spawnSync(process.env['ComSpec'] ?? 'cmd.exe', throughCmd(join(dir, 'x.cmd'), args), { windowsVerbatimArguments: true, encoding: 'utf8', windowsHide: true });
      expect([args, JSON.parse(ran.stdout)]).toEqual([args, args]);
    }
  });

  // On Windows itself such a name is not made by a test: here it is a link whose end may not be looked at, which `stat` and `readlink` answer the same way.
  it.skipIf(process.platform === 'win32' || process.getuid?.() === 0)('a program of the Windows store, by the name kept for it; not one that only leads to the store', () => {
    const dir = mkdtempSync(join(tmpdir(), 'sccode-mcp-'));
    made.push(dir);
    const [apps, shut, later] = ['WindowsApps', 'Packages', 'later'].map((name) => join(dir, name)) as [string, string, string];
    for (const folder of [apps, shut, later]) mkdirSync(folder);
    symlinkSync(join(shut, 'python3.13.exe'), join(apps, 'py.exe'));
    symlinkSync(join(shut, 'AppInstallerPythonRedirector.exe'), join(apps, 'python.exe'));
    symlinkSync(join(dir, 'gone.exe'), join(apps, 'gone.exe'));
    const find = (command: string, platform: string, ...path: string[]): string | undefined => commandPath(command, { Path: path.join(delimiter), PATHEXT: '.exe' }, '/', platform);
    chmodSync(shut, 0o000);
    try {
      expect(find('py', 'win32', apps)).toBe(join(apps, 'py.exe'));
      expect([find('python', 'win32', apps), find('gone', 'win32', apps), find('py.exe', 'linux', apps)]).toEqual([undefined, undefined, undefined]);
      writeFileSync(join(later, 'python.exe'), '');
      expect(find('python', 'win32', apps, later)).toBe(join(later, 'python.exe'));
    } finally {
      chmodSync(shut, 0o700);
    }
  });

  it('of a process’s last words, the line that says most', () => {
    expect(lastWords('node:internal/x\nError: Cannot find module "a"\n    at Module.load (node:internal:1:2)\n\nNode.js v24.1.0\n')).toBe('Error: Cannot find module "a"');
    expect(lastWords('starting\nlistening\n')).toBe('listening');
    expect(lastWords('')).toBe('');
  });
});
