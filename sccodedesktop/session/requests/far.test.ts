/** A project on a server, from the window: its folder is chosen there, and its files are read as those of one here. */

import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import type { Answer } from '@sccode/kernel';

import { canBeFar } from '../../hands/far/testing.ts';
import { madeUpSsh, type MadeUpServer } from '../../hands/servers/testing.ts';
import { until } from '../../limits.ts';
import { openHost, type Host } from '../host.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import { posixShell } from '../testing.ts';
import type { FarAsked, FarFolder, FarNot, FarRead } from './far.ts';
import type { ServerView } from './servers.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

/** One server, `web-1`, whose account's own folder is `user`. */
async function setup(server: MadeUpServer = {}, answers: Answer[] = []) {
  const [root, user] = ['sccode-far-', 'sccode-farhome-'].map((name) => realpathSync(mkdtempSync(join(tmpdir(), name)))) as [string, string];
  made.push(root, user);
  const ssh = madeUpSsh({ 'web-1.example': { real: user, ...server } });
  const heard: string[] = [];
  const notices: Notice[] = [];
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async (request) => (heard.push(JSON.stringify(request.messages)), answers.shift() ?? { said: [], calls: [], cost: {}, finish: 'end' as const }) } }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0, servers: { ssh: ssh.ssh, person: ssh.home, paces: { near: 40, far: 40, again: [60] } } }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async <R = Response>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  await ask({ kind: 'server-add', to: 'deploy@web-1.example' });
  await until(async () => (await ask<{ servers: readonly ServerView[] }>({ kind: 'servers', near: true })).servers.length === 1);
  const look = async (path?: string, make?: string): Promise<{ readonly folder?: FarFolder; readonly not?: FarNot }> => ask({ kind: 'far-folder', server: 'web-1', ...(path === undefined ? {} : { path }), ...(make === undefined ? {} : { make }) });
  const choose = async (folder: string): Promise<string> => (await ask<{ project: string }>({ kind: 'far-project', server: 'web-1', folder })).project;
  const read = async <T = FarRead>(project: string, what: FarAsked): Promise<T> => {
    const answer = await ask<{ ok: boolean; error?: string; read?: T }>({ kind: 'far-files', project, ask: what });
    if (!answer.ok) throw new Error(answer.error);
    return answer.read as T;
  };
  return { root, user, ask, look, choose, read, ssh, heard, notices, host };
}

describe.skipIf(!canBeFar)('choosing a folder on a server', () => {
  it('begins at the account\'s own; the folders by name, which of them is a repository, and in which one it is', async () => {
    const { user, look } = await setup();
    for (const path of ['shop/src/deep', 'shop/.git', 'b10', 'b9', '.config', 'data']) mkdirSync(join(user, path), { recursive: true });
    writeFileSync(join(user, 'notes.txt'), '');
    symlinkSync(join(user, 'shop'), join(user, 'current'));
    symlinkSync(join(user, 'nowhere'), join(user, 'broken'));
    const { folder } = await look();
    expect(folder).toMatchObject({ path: user, up: join(user, '..'), files: 2, starts: expect.arrayContaining([user]) as unknown });
    expect(folder!.folders).toEqual([{ name: '.config' }, { name: 'b9' }, { name: 'b10' }, { name: 'current', repository: true }, { name: 'data' }, { name: 'shop', repository: true }]);
    expect(folder).not.toHaveProperty('repository');
    // Typed from the account's folder, and through a link: where it really is.
    expect((await look('~/shop/src')).folder).toMatchObject({ path: join(user, 'shop/src'), repository: join(user, 'shop'), folders: [{ name: 'deep' }] });
    expect((await look('current/src')).folder).toMatchObject({ path: join(user, 'shop/src') });
    expect((await look(join(user, 'shop'))).folder!.folders).toEqual([{ name: 'src' }]);
    expect((await look('/')).folder).not.toHaveProperty('up');
  });

  it('why one cannot be opened; a new one is made and opened', async () => {
    const { user, look } = await setup();
    writeFileSync(join(user, 'a.txt'), '');
    mkdirSync(join(user, 'shut'));
    chmodSync(join(user, 'shut'), 0o000);
    expect((await look('~/none')).not).toMatchObject({ why: 'missing', said: join(user, 'none') });
    expect((await look('~/a.txt')).not).toMatchObject({ why: 'file' });
    expect((await look('~/shut')).not).toMatchObject({ why: 'rights' });
    chmodSync(join(user, 'shut'), 0o700);
    expect((await look(user, ' new site ')).folder).toMatchObject({ path: join(user, 'new site'), folders: [], files: 0 });
    expect(existsSync(join(user, 'new site'))).toBe(true);
    expect((await look(user, 'new site')).not).toMatchObject({ why: 'there' });
    for (const name of ['', '..', 'a/b']) expect((await look(user, name)).not).toMatchObject({ why: 'name' });
    expect((await look(join(user, 'shut'), 'x')).folder).toMatchObject({ path: join(user, 'shut', 'x') });
  });

  it('chosen, it is a project like any other: once, among the projects, and with the server it lies on', async () => {
    const { user, choose, ask } = await setup();
    mkdirSync(join(user, 'shop'));
    symlinkSync(join(user, 'shop'), join(user, 'current'));
    const project = await choose(join(user, 'shop'));
    expect(await choose(join(user, 'current'))).toBe(project);
    const { projects } = await ask<{ projects: readonly { readonly path: string; readonly there: boolean }[] }>({ kind: 'projects' });
    expect(projects.map(({ path, there }) => [path, there])).toEqual([[project, true]]);
    expect((await ask<{ servers: readonly ServerView[] }>({ kind: 'servers' })).servers[0]).toMatchObject({ projects: [project] });
    expect(await ask({ kind: 'far-project', server: 'web-1', folder: join(user, 'none') })).toMatchObject({ not: { why: 'missing' } });
    expect(await ask({ kind: 'far-folder', server: 'db' })).toMatchObject({ ok: false });
  });
});

describe.skipIf(!canBeFar)('its files, for the window', () => {
  it('are read there, copied to this computer, and what is not committed is told', async () => {
    const { user, root, choose, read, ask } = await setup();
    const shop = join(user, 'shop');
    mkdirSync(join(shop, 'src'), { recursive: true });
    writeFileSync(join(shop, 'src/a.ts'), 'one\n');
    const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.invalid', ...args], { cwd: shop, encoding: 'utf8' });
    git('init', '-q', '-b', 'main');
    git('add', '-A');
    git('commit', '-qm', 'start');
    writeFileSync(join(shop, 'src/a.ts'), 'two\n');
    const project = await choose(shop);
    expect(await read(project, { what: 'list', folder: '' })).toEqual([{ name: 'src', folder: true }]);
    expect(await read(project, { what: 'read', path: 'src/a.ts' })).toMatchObject({ text: 'two\n' });
    expect(await read(project, { what: 'exist', paths: ['src/a.ts', 'b.ts'] })).toEqual([true, false]);
    expect(await read(project, { what: 'index' })).toMatchObject({ paths: 'src/a.ts' });
    expect(await read(project, { what: 'head' })).toMatchObject({ branch: 'main', files: [{ path: 'src/a.ts', added: 1, removed: 1 }] });
    expect(await read(project, { what: 'sides', path: 'src/a.ts' })).toMatchObject({ before: { text: 'one\n' }, after: { text: 'two\n' } });
    expect(await read(project, { what: 'state' })).toEqual({ branch: 'main', ahead: 0, changed: 1 });
    // A session that works in a folder of it.
    expect(await read(join(project, 'src'), { what: 'list', folder: '' })).toEqual([{ name: 'a.ts', folder: false }]);
    expect(await ask({ kind: 'far-copy', project, path: 'src/a.ts', to: join(root, 'copy.ts') })).toMatchObject({ copied: join(root, 'copy.ts') });
    expect(readFileSync(join(root, 'copy.ts'), 'utf8')).toBe('two\n');
    await expect(read(project, { what: 'read', path: '../secret' })).rejects.toThrow('is not');
    await expect(read(root, { what: 'list', folder: '' })).rejects.toThrow('not a project on a server');
  });

  it('of a server that was taken away, that is what is said', async () => {
    const { user, choose, read, ask } = await setup();
    mkdirSync(join(user, 'shop'));
    const project = await choose(join(user, 'shop'));
    await ask({ kind: 'server-do', server: 'web-1', what: 'remove' });
    await expect(read(project, { what: 'list', folder: '' })).rejects.toThrow('not among the servers');
  });
});

describe.skipIf(!canBeFar)('its repository', () => {
  it('is committed to, pushed from and put on a new branch there, by the presses that do it for one here', async () => {
    const { user, ask, choose, read } = await setup();
    const folder = join(user, 'shop');
    mkdirSync(join(folder, 'src'), { recursive: true });
    writeFileSync(join(folder, 'src/a.js'), 'one\n');
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: folder, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    git('init', '-q', '-b', 'main');
    for (const [key, value] of [['user.name', 'deploy'], ['user.email', 'deploy@example.invalid'], ['commit.gpgsign', 'false']] as const) git('config', key, value);
    git('add', '-A');
    git('commit', '-qm', 'Start');
    git('clone', '-q', '--bare', '.', join(user, 'team/shop.git'));
    git('remote', 'add', 'origin', join(user, 'team/shop.git'));
    git('fetch', '-q', 'origin');
    git('branch', '-q', '--set-upstream-to=origin/main');
    const project = await choose(folder);
    writeFileSync(join(folder, 'src/a.js'), 'two\n');
    const act = async (what: Record<string, unknown>) => (await ask<{ did: unknown }>({ kind: 'repository-do', project, act: what })).did;
    const { files } = await read<{ files: readonly { path: string; stamp: string }[] }>(project, { what: 'head' });
    expect(files).toMatchObject([{ path: 'src/a.js' }]);
    const did = (await act({ what: 'commit', files: files.map(({ path, stamp }) => ({ path, stamp })), message: 'Two' })) as { readonly commit: string };
    expect(did).toMatchObject({ ok: true, subject: 'Two' });
    expect(await ask({ kind: 'repository', project })).toMatchObject({ repository: { branch: 'main', ahead: 1, to: { remote: 'origin', branch: 'main' } } });
    expect(await act({ what: 'push', commit: did.commit, remote: 'origin', branch: 'main' })).toMatchObject({ ok: true });
    expect(git('ls-remote', 'origin', 'main')).toContain(did.commit);
    expect(await act({ what: 'fetch', quiet: true })).toMatchObject({ ok: true });
    expect(await act({ what: 'move', branch: 'fix/size', create: true })).toMatchObject({ ok: true });
    expect(git('branch', '--show-current')).toBe('fix/size');
  });
});

describe.skipIf(!canBeFar)('a scheduled task in it', () => {
  const edit = (): Answer[] => [
    { said: [], calls: [{ tool: 'edit', args: { path: 'a.js', old_string: 'one', new_string: 'two' } }], cost: {}, finish: 'calls' },
    { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' },
  ];
  /** A task in a project there, run now; the session it had, once it has ended. */
  const ran = async (made: Awaited<ReturnType<typeof setup>>, before: () => Promise<void> = async () => undefined): Promise<string> => {
    const { user, ask, choose, notices } = made;
    mkdirSync(join(user, 'shop'));
    writeFileSync(join(user, 'shop/a.js'), 'one\n');
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const project = await choose(join(user, 'shop'));
    const { schedule } = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task: 'Say two.', project, every: { kind: 'day', at: '03:00' }, budget: 50_000 } });
    await before();
    const { ran: session } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule: schedule.id });
    await until(() => notices.some((one) => one.notice === 'turn' && one.session === session && !one.running));
    return session;
  };

  it('works there, unwatched', async () => {
    const made = await setup({}, edit());
    await ran(made);
    expect(readFileSync(join(made.user, 'shop/a.js'), 'utf8')).toBe('two\n');
    expect(made.notices.filter((one) => one.notice === 'question')).toEqual([]);
  });

  it('with the server away, nothing is changed and the model is told why', async () => {
    const made = await setup({}, edit());
    await ran(made, async () => {
      made.ssh.set({ 'web-1.example': { real: made.user, down: 'ssh: connect to host web-1.example port 22: Connection refused' } });
      await until(() => readFileSync(made.ssh.log, 'utf8').includes('"ended":"sftp"'));
    });
    expect(readFileSync(join(made.user, 'shop/a.js'), 'utf8')).toBe('one\n');
    expect(made.heard.at(-1)).toContain('web-1');
    expect(made.heard.at(-1)).toMatch(/refused|cannot be reached/);
  });
});
