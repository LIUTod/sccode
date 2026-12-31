/** The person's servers, asked for by a face: adding one, how it stands, the sessions joined to it, and what sccode looks into by itself. */

import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import type { Answer, Request as ModelRequest } from '@sccode/kernel';

import { canBeFar } from '../../hands/far/testing.ts';
import { madeUpSsh, networkHere, type MadeUpServer } from '../../hands/servers/testing.ts';
import { until } from '../../limits.ts';
import { openHost, type Host } from '../host.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import { readRecord, readServers, sessionFolder, openHome, addSchedule, placeFar } from '@sccode/home/store';
import { posixShell } from '../testing.ts';
import type { ServerView } from './servers.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: {}, finish: 'end' });

async function setup(world: Readonly<Record<string, MadeUpServer>>, answers: (Answer | ((request: ModelRequest) => Answer | Promise<Answer>))[] = []) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-asked-')));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const ssh = madeUpSsh(world);
  const notices: Notice[] = [];
  const asked: ModelRequest[] = [];
  const model = {
    async ask(request: ModelRequest) {
      asked.push(request);
      const next = answers.shift() ?? said('ok');
      return typeof next === 'function' ? next(request) : next;
    },
  };
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0, servers: { ssh: ssh.ssh, person: ssh.home, paces: { near: 40, far: 40, again: [60] } }, plainShells: true }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async <R = Response>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const servers = async (): Promise<readonly ServerView[]> => (await ask<{ servers: readonly ServerView[] }>({ kind: 'servers', near: true })).servers;
  const add = async (to: string): Promise<void> => {
    const before = (await servers()).length;
    expect(await ask({ kind: 'server-add', to })).toMatchObject({ ok: true });
    await until(async () => (await servers()).length > before);
  };
  const begin = async (): Promise<string> => (await ask<{ session: string }>({ kind: 'open', project })).session;
  return { root, project, host, ask, ssh, notices, asked, servers, add, begin, home: openHome(join(root, '.sccode'), '') };
}

describe('the servers, asked for', () => {
  it('one is added; each change is told with those that changed alone; removed, it is gone from the sessions too', async () => {
    const { ask, add, servers, notices, begin } = await setup({ 'web-1.example': {}, 'db.example': {} });
    expect(await ask({ kind: 'server-add', to: 'no address at all' })).toMatchObject({ ok: true, serverNot: 'address' });
    await add('web-1.example');
    await add('db.example');
    expect((await servers()).map(({ name }) => name)).toEqual(['web-1', 'db']);
    const told = () => notices.filter((one) => one.notice === 'servers');
    await until(() => told().at(-1)?.names.length === 2);
    expect(told().at(-1)!.names).toEqual(['web-1', 'db']);
    expect(told().some(({ changed }) => changed.length === 1)).toBe(true);
    const session = await begin();
    expect(await ask({ kind: 'session-servers', session, join: 'web-1' })).toMatchObject({ ok: true, joined: ['web-1'] });
    expect(notices.filter((one) => one.notice === 'session-servers')).toEqual([{ notice: 'session-servers', session, joined: ['web-1'] }]);
    expect(await ask({ kind: 'session-servers', session, join: 'nowhere' })).toMatchObject({ ok: false, error: 'there is no server nowhere' });
    expect(await ask({ kind: 'server-change', server: 'web-1', patch: { lines: { cpu: 0.5 } } })).toMatchObject({ ok: true });
    expect(await ask({ kind: 'server-change', server: 'web-1', patch: { lines: { disk: 0.7 } } })).toMatchObject({ ok: true });
    expect((await servers())[0]!.readings.map(({ line }) => line)).toEqual([0.5, 0.9, 0.7]);
    expect(await ask({ kind: 'server-change', server: 'web-1', patch: { to: 'two words' } })).toMatchObject({ ok: true, serverNot: 'address' });
    expect(await ask({ kind: 'server-change', server: 'web-1', patch: { to: 'db.example' } })).toMatchObject({ ok: true, serverNot: 'there' });
    expect((await servers())[0]).toMatchObject({ name: 'web-1', address: 'web-1.example' });
    expect(await ask({ kind: 'server-change', server: 'web-1', patch: { to: 'ops@web-9.example -p 2222' } })).toMatchObject({ ok: true });
    expect((await servers())[0]).toMatchObject({ name: 'web-1', address: 'ops@web-9.example:2222' });
    await until(async () => (await servers())[0]!.state === 'away');
    expect(await ask({ kind: 'server-do', server: 'web-1', what: 'remove' })).toMatchObject({ ok: true });
    expect((await servers()).map(({ name }) => name)).toEqual(['db']);
    expect(await ask({ kind: 'session-servers', session })).toMatchObject({ joined: [] });
    expect(await ask({ kind: 'server-do', server: 'web-1', what: 'retry' })).toMatchObject({ ok: false });
  }, 30_000);

  it('a port of it is opened on this computer once, told, and closed; an address there by its port here, any other as it is', async () => {
    const shop = mkdtempSync(join(tmpdir(), 'sccode-shop-'));
    made.push(shop);
    const at = process.platform === 'win32' ? `\\\\.\\pipe\\sccode-shop-${String(process.pid)}` : join(shop, 's');
    const page = createServer((socket) => socket.on('data', () => socket.end('HTTP/1.1 200 OK\r\ncontent-length: 4\r\nconnection: close\r\n\r\nshop')).on('error', () => undefined));
    await new Promise<void>((done) => page.listen(at, done));
    const { ask, add, servers, ssh } = await setup({ 'web-1.example': { ports: { '3000': at } } });
    await add('web-1.example');
    const opened = async (address: string): Promise<string> => (await ask<{ address: string }>({ kind: 'server-address', server: 'web-1', address })).address;
    const [first, second] = await Promise.all([opened('http://0.0.0.0:3000/a?b=1#c'), opened('http://web-1:3000/')]);
    const here = Number(new URL(first!).port);
    expect([first, second]).toEqual([`http://localhost:${String(here)}/a?b=1#c`, `http://localhost:${String(here)}/`]);
    expect((await servers())[0]!.ports).toEqual([{ port: 3000, here }]);
    for (const other of ['https://example.com/a', 'file:///srv/shop/a.html']) expect(await opened(other)).toBe(other);
    expect(await ask({ kind: 'server-port', server: 'web-1', port: 3000 })).toMatchObject({ ok: true, here });
    expect(await ask({ kind: 'server-port', server: 'web-1', port: 0 })).toMatchObject({ ok: false });
    expect(await ask({ kind: 'server-port', server: 'nowhere', port: 80 })).toMatchObject({ ok: false });
    if (await networkHere()) {
      expect(await (await fetch(first!)).text()).toBe('shop');
      expect(readFileSync(ssh.log, 'utf8').split('\n').filter((line) => line.includes('-W localhost:3000'))).toHaveLength(1);
      // The number is taken here: another stands for it, and what was there stays as it is.
      const taken = createServer((socket) => socket.end()).listen(0, '127.0.0.1');
      await new Promise((done) => taken.once('listening', done));
      const { port } = taken.address() as { port: number };
      const { here: other } = await ask<{ here: number }>({ kind: 'server-port', server: 'web-1', port });
      expect(other).not.toBe(port);
      await ask({ kind: 'server-port', server: 'web-1', port: other, off: true });
      taken.close();
    }
    expect(await ask({ kind: 'server-port', server: 'web-1', port: here, off: true })).toMatchObject({ ok: true });
    expect((await servers())[0]!.ports).toBeUndefined();
    page.close();
  }, 30_000);

  it('a full disk is told once, and looked into only where the person said so: read-only, joined to that server alone', async () => {
    const { ask, add, notices, asked, ssh, begin, home } = await setup({ 'web-1.example': {} }, [said('hello')]);
    const session = await begin();
    await ask({ kind: 'send', session, text: 'hello' });
    await until(() => notices.some((one) => one.notice === 'turn' && !one.running));
    await add('web-1.example');
    ssh.set({ 'web-1.example': { disk: 0.97 } });
    await until(() => notices.some((one) => one.notice === 'server-news'));
    expect(notices.filter((one) => one.notice === 'server-news')).toMatchObject([{ server: 'web-1', news: { kind: 'over', what: 'disk', line: 0.85 } }]);
    expect(asked).toHaveLength(1);
    await ask({ kind: 'server-change', server: 'web-1', patch: { looks: true, lines: { disk: 0.99 } } });
    await until(() => notices.some((one) => one.notice === 'servers' && one.changed[0]?.state === 'ok' && one.changed[0].notes[0]?.kind === 'back'));
    await ask({ kind: 'server-change', server: 'web-1', patch: { lines: { disk: 0.9 } } });
    await until(() => asked.length > 1);
    const noted = () => notices.findLast((one) => one.notice === 'servers')?.changed[0]?.notes.find((one) => one.kind === 'check');
    await until(() => noted() !== undefined);
    const check = (noted() as { session: string }).session;
    const { lines } = readRecord(sessionFolder(home, check));
    expect(lines.filter((line) => line.kind === 'set').map((line) => [line.what, line.to])).toEqual(expect.arrayContaining([['servers', ['web-1']], ['permission', 'read-only']]));
    expect(JSON.stringify(asked[1])).toContain('A check of the server web-1 (web-1.example, Debian 12), which sccode watches. No one is watching this run. Disk (/) is at 97 %, its line is 90 %.');
  }, 30_000);

  it('the project of a session that is joined to one works with it from then on: named, begun there or allowed; what was handed over is no such word', async () => {
    const { ask, add, begin, servers, project, root } = await setup({ 'web-1.example': {} });
    await add('web-1.example');
    const projects = async (): Promise<readonly string[]> => (await servers())[0]!.projects;
    expect(await projects()).toEqual([]);
    const first = await begin();
    await ask({ kind: 'session-servers', session: first, join: 'web-1', only: true });
    expect(await projects()).toEqual([]);
    const session = await begin();
    await ask({ kind: 'session-servers', session, join: 'web-1' });
    expect(await projects()).toEqual([project]);
    // It leaves the session, and the project all the same works with it.
    await ask({ kind: 'session-servers', session, leave: 'web-1' });
    expect(await projects()).toEqual([project]);
    const other = join(root, 'other');
    mkdirSync(other);
    const { session: beside } = await ask<{ session: string }>({ kind: 'open', project: other });
    await ask({ kind: 'send', session: beside, text: 'Is @web-1 well?' });
    expect(await projects()).toEqual([other, project]);
    expect(await ask({ kind: 'server-project', server: 'web-1', project: other, off: true })).toMatchObject({ ok: true });
    expect(await projects()).toEqual([project]);
    expect(await ask({ kind: 'server-project', server: 'web-1', project: join(root, 'nowhere') })).toMatchObject({ ok: false });
    await ask({ kind: 'server-project', server: 'web-1', project: other });
    expect(await projects()).toEqual([other, project]);
  }, 30_000);

  it('a session of a project that works with one is told of it, and that a command there asks; joined, it is told that alone', async () => {
    const { ask, add, begin, asked, notices, project } = await setup({ 'web-1.example': {}, 'db.example': {} });
    await add('web-1.example');
    await add('db.example');
    const over = (n: number) => until(() => notices.filter((one) => one.notice === 'turn' && !one.running).length === n);
    const plain = await begin();
    await ask({ kind: 'send', session: plain, text: 'hello' });
    await over(1);
    // By name alone, one its project does not work with.
    expect(JSON.stringify(asked[0])).toContain("- Other servers of the person's: web-1, db. ");
    expect(JSON.stringify(asked[0])).not.toMatch(/web-1\.example|this project works with/);
    await ask({ kind: 'server-project', server: 'web-1', project });
    const session = await begin();
    await ask({ kind: 'send', session, text: 'hello' });
    await over(2);
    const known = "Servers of the person's this project works with, this session not: web-1 (web-1.example, Debian 12).";
    expect(JSON.stringify(asked[1])).toContain(known);
    expect(JSON.stringify(asked[1])).not.toContain('db.example');
    await ask({ kind: 'send', session, text: 'Look at @web-1.' });
    await over(3);
    const now = JSON.stringify(asked.at(-1)!.messages.slice(asked[1]!.messages.length));
    expect(now).toContain("Servers of the person's this session works on: web-1");
    expect(now).not.toContain('No longer so');
    expect(now).not.toContain('this project works with');
  }, 30_000);

  it('one is looked into in the project that works with it, not in the one last worked in', async () => {
    const { ask, add, begin, asked, notices, project, root, ssh, home } = await setup({ 'web-1.example': {} }, [said('hello'), said('hello')]);
    await add('web-1.example');
    await ask({ kind: 'server-project', server: 'web-1', project });
    const last = join(root, 'last');
    mkdirSync(last);
    await begin();
    const { session } = await ask<{ session: string }>({ kind: 'open', project: last });
    await ask({ kind: 'send', session, text: 'hello' });
    await until(() => notices.some((one) => one.notice === 'turn' && !one.running));
    await ask({ kind: 'server-change', server: 'web-1', patch: { looks: true } });
    ssh.set({ 'web-1.example': { disk: 0.97 } });
    await until(() => asked.length > 1);
    const noted = () => notices.findLast((one) => one.notice === 'servers')?.changed[0]?.notes.find((one) => one.kind === 'check');
    await until(() => noted() !== undefined);
    const its = (noted() as { session: string }).session;
    expect(readRecord(sessionFolder(home, its)).lines[0]).toMatchObject({ kind: 'session', project });
    const { sessions } = await ask<{ sessions: readonly { readonly id: string; readonly title: string }[] }>({ kind: 'sessions' });
    expect(sessions.find(({ id }) => id === its)?.title).toBe('web-1 · / 97%');
  }, 30_000);

  it('named with @ in what the person says, one is joined at once; the address of one is no such word', async () => {
    const { ask, add, begin, notices, asked } = await setup({ 'web-1.example': {}, 'db.example': {} }, [said('ok'), () => new Promise((done) => setTimeout(() => done(said('ok')), 600))]);
    await add('web-1.example');
    await add('db.example');
    const session = await begin();
    const over = () => notices.filter((one) => one.notice === 'turn' && !one.running).length;
    await ask({ kind: 'send', session, text: 'Mail ops@db and look at @web-10.' });
    await until(() => over() === 1);
    expect(await ask({ kind: 'session-servers', session })).toMatchObject({ joined: [] });
    await ask({ kind: 'send', session, text: 'Is @web-1 well?' });
    await until(() => over() === 2);
    expect(await ask({ kind: 'open', session })).toMatchObject({ servers: ['web-1'] });
    expect(notices.findLast((one) => one.notice === 'doing' && one.session === session && one.doing !== null)).toMatchObject({ doing: { servers: ['web-1'] } });
    expect(JSON.stringify(asked.at(-1))).toContain('this session works on: web-1 (');
    await ask({ kind: 'server-checked', server: 'web-1', session });
    const { servers } = await ask<{ servers: readonly ServerView[] }>({ kind: 'servers' });
    expect(servers[0]!.notes[0]).toMatchObject({ kind: 'check', session });
  }, 30_000);

  it.skipIf(process.platform === 'win32')('whatever goes there from a session, it reaches those it is joined to and no others', async () => {
    const script = (tool: string, args: object): Answer => ({ said: [], calls: [{ tool, args }], cost: {}, finish: 'calls' }) as Answer;
    const { ask, add, begin, notices, project, ssh } = await setup({ 'web-1.example': { runs: { uptime: 'web up\n' } }, 'db.example': { runs: { uptime: 'db up\n' } } }, [
      ...[1, 2, 3].flatMap(() => [script('shell', { command: 'sh go.sh' }), said('ok')]),
      script('python', { code: "import subprocess; print(subprocess.run(['sh', 'go.sh'], capture_output=True, text=True).stdout)" }), said('ok'),
    ]);
    await add('web-1.example');
    await add('db.example');
    writeFileSync(join(project, 'go.sh'), 'ssh web-1 uptime; ssh db uptime; true\n');
    const session = await begin();
    await ask({ kind: 'mode', session, mode: 'trust' });
    const run = async (): Promise<string> => {
      const over = () => notices.filter((one) => one.notice === 'turn' && !one.running).length;
      const before = over();
      await ask({ kind: 'send', session, text: 'run it' });
      await until(() => over() > before);
      const { lines } = await ask<{ lines: readonly { readonly kind: string; readonly text?: string }[] }>({ kind: 'open', session });
      return lines.findLast((line) => line.kind === 'result')!.text!;
    };
    await ask({ kind: 'session-servers', session, join: 'web-1' });
    const first = await run();
    expect(first).toContain('web up');
    expect(first).not.toContain('db up');
    await ask({ kind: 'session-servers', session, join: 'db' });
    expect(await run()).toMatch(/web up\s+db up/);
    await ask({ kind: 'session-servers', session, leave: 'web-1' });
    expect(await run()).not.toContain('web up');
    expect(await run()).toMatch(/^\s*db up\s*$/);
    // A no is no connection either.
    expect(readFileSync(ssh.log, 'utf8').split('\n').filter((line) => line.includes('uptime') && line.includes('db.example'))).toHaveLength(3);
  }, 30_000);

  it.skipIf(!canBeFar)('a terminal of the person\'s in a project that lies on one is there; one that ended is opened again where it was', async () => {
    const user = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-account-')));
    made.push(user);
    const folder = join(user, "ana's shop");
    mkdirSync(join(folder, 'src'), { recursive: true });
    const { ask, add, home, project, notices } = await setup({ 'web-1.example': { real: user } });
    await add('deploy@web-1.example');
    const { name: server, added, to } = readServers(home)[0]!;
    const place = placeFar(home, { server, added, to }, folder);
    const { session } = await ask<{ session: string }>({ kind: 'open', project: place.project });
    type Opened = { ok: boolean; error?: string; terminal: { id: string; on?: string; cwd: string; name: string; by: string; project: string } };
    /** Its screen, once the words are on it. */
    const shows = async (terminal: string, words: string): Promise<void> => {
      await ask({ kind: 'terminal-follow', terminal, follow: terminal });
      await until(() => notices.some((one) => one.notice === 'terminal-output' && one.follow === terminal && JSON.stringify(one).includes(words)));
    };
    const { terminal: first } = await ask<Opened>({ kind: 'terminal-open', session, project: place.project });
    expect(first).toMatchObject({ on: 'web-1', cwd: folder, name: 'web-1', by: 'person', project: place.project });
    await ask({ kind: 'terminal-write', terminal: first.id, data: 'echo "in $(basename "$PWD")"\r' });
    await shows(first.id, "in ana's shop");
    // Where it stood when it ended: a folder there, as its view had it.
    const { terminal: again } = await ask<Opened>({ kind: 'terminal-open', session, project: place.project, cwd: join(folder, 'src'), on: 'web-1' });
    expect(again).toMatchObject({ on: 'web-1', cwd: join(folder, 'src') });
    // One on it from a project of this computer, and that again.
    const { session: here } = await ask<{ session: string }>({ kind: 'open', project });
    const { terminal: beside } = await ask<Opened>({ kind: 'server-terminal', server: 'web-1', project });
    expect(beside).toMatchObject({ on: 'web-1', cwd: '~', project });
    expect((await ask<Opened>({ kind: 'terminal-open', session: here, project, cwd: '~', on: 'web-1' })).terminal).toMatchObject({ on: 'web-1', cwd: '~', project });
    // Taken away, it is said; this computer's shell is not opened instead.
    await ask({ kind: 'server-do', what: 'remove', server: 'web-1' });
    expect(await ask<Opened>({ kind: 'terminal-open', session, project: place.project })).toMatchObject({ ok: false, error: 'there is no server web-1' });
  });

  it('a scheduled task is joined to the servers its words name', async () => {
    const { host, add, project, asked, home } = await setup({ 'web-1.example': {}, 'db.example': {} });
    await add('web-1.example');
    await add('db.example');
    addSchedule(home, { task: 'Look at the log of web-1 (the db-backup is another matter).', project, every: { kind: 'day', at: '08:00' }, budget: 1000 }, new Date('2026-12-29T00:00:00Z'));
    await host.tick(new Date('2026-12-30T08:00:10Z'));
    await until(() => asked.length > 0);
    const text = JSON.stringify(asked[0]);
    expect(text).toContain("Servers of the person's this session works on: web-1 (web-1.example, Debian 12).");
  }, 30_000);
});
