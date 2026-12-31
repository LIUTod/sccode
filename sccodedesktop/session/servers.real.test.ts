/**
 * The system's own ssh and a real sshd, on this computer's own address: the way in, what is asked on it, a look, a
 * command by way of the connection that is open, the ports there, and a project there from the choice of its folder to
 * its commit. Only on the build farm: nowhere else is a server begun or reached.
 */

import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { appendFileSync, chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { createServer as createSite, type Server } from 'node:http';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

import { fetchThere } from '@sccode/hands';
import { openHome } from '@sccode/home/store';
import type { Answer } from '@sccode/kernel';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { atLeast, until } from '../limits.ts';
import { openHost } from './host.ts';
import type { Notice, Request } from './protocol.ts';
import { openServers, type ServerComing, type Servers } from './servers.ts';
import { posixShell } from './testing.ts';

describe.runIf(process.env['CI'] !== undefined && process.platform !== 'win32')('a real server', () => {
  // As near the root as a person's own folder is: in the temporary folder of a Mac the way to the open connection is too long for a socket, and there is none to share.
  const place = realpathSync(mkdtempSync(join(process.platform === 'darwin' ? '/tmp' : tmpdir(), 'sccode-sshd-')));
  /** Two sites there, of which others may come through to the first alone; and a port where nothing listens. */
  const sites: Server[] = [];
  let [open, shut, none] = [0, 0, 0];
  const word = ['open', 'made', 'up'].join('-');
  let sshd: ChildProcess;
  let servers: Servers | undefined;
  let said = '';

  beforeAll(async () => {
    for (const [name, its] of [['host', ''], ['mine', word]] as const) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', its, '-C', 'made up', '-f', join(place, name)]);
    writeFileSync(join(place, 'allowed'), readFileSync(join(place, 'mine.pub')));
    const free = async (): Promise<number> => {
      const its = createServer().listen(0, '127.0.0.1');
      await new Promise((done) => its.once('listening', done));
      const { port } = its.address() as AddressInfo;
      await new Promise((done) => its.close(done));
      return port;
    };
    const site = async (): Promise<number> => {
      const its = createSite((request, response) => response.end(`${request.headers.host ?? ''}${request.url ?? ''}`)).listen(0, '127.0.0.1');
      await new Promise((done) => its.once('listening', done));
      sites.push(its);
      return (its.address() as AddressInfo).port;
    };
    [open, shut] = [await site(), await site()];
    none = await free();
    const port = await free();
    writeFileSync(join(place, 'sshd_config'), [`ListenAddress 127.0.0.1:${String(port)}`, `HostKey ${join(place, 'host')}`, `AuthorizedKeysFile ${join(place, 'allowed')}`, `PidFile ${join(place, 'pid')}`, 'StrictModes no', 'UsePAM no', 'PasswordAuthentication no', 'Subsystem sftp internal-sftp', `PermitOpen localhost:${String(open)} 127.0.0.1:${String(open)} localhost:${String(none)}`, ''].join('\n'));
    sshd = spawn('/usr/sbin/sshd', ['-D', '-e', '-f', join(place, 'sshd_config')], { stdio: ['ignore', 'ignore', 'pipe'] });
    sshd.on('error', (error) => (said += error.message));
    sshd.stderr!.on('data', (text: Buffer) => (said += text.toString()));
    await until(() => said.includes('Server listening') || sshd.exitCode !== null);
    expect(said).toContain('Server listening');
    mkdirSync(join(place, 'person', '.ssh'), { recursive: true });
    writeFileSync(join(place, 'person', '.ssh', 'config'), `Host farm\n  HostName 127.0.0.1\n  Port ${String(port)}\n  User ${userInfo().username}\n  IdentityFile "${join(place, 'mine')}"\n  IdentitiesOnly yes\n  IdentityAgent none\n  UserKnownHostsFile "${join(place, 'known')}"\n`);
  });
  /** It is read, and stands well or not: a disk of this computer may be nearly full. */
  const isRead = (): boolean => ['ok', 'over'].includes(servers?.one('farm')?.state ?? '');
  /** Until it is read. What it says of itself, and what is still at work under it, where that does not come. */
  const read = async (): Promise<void> => {
    const one = servers!;
    await until(() => isRead() || one.coming()?.why !== undefined).catch((error: Error) => {
      const works = execFileSync('ps', ['-A', '-o', 'pid=,ppid=,etime=,command='], { encoding: 'utf8' }).split('\n').map((line) => /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line)?.slice(1) as [string, string, string] | undefined);
      const under = new Set([String(sshd.pid)]);
      const its = works.filter((line) => line !== undefined && under.has(line[1]) && under.add(line[0])).map((line) => line!.join(' ').slice(0, 160));
      throw new Error([error.message, JSON.stringify({ one: one.one('farm'), coming: one.coming() }), ...its, said.slice(-2_000)].join('\n'));
    });
  };
  afterAll(() => {
    servers?.close();
    for (const its of sites) its.close();
    sshd.kill();
  });

  test('its key and the word of the person\'s own key are asked for; then it is read, and a command goes the same way', async () => {
    servers = openServers({ home: openHome(join(place, 'home'), 'Own words.'), now: () => new Date(), environment: async () => process.env, person: join(place, 'person'), changed: () => undefined, news: () => undefined, paces: { near: 200, far: 200, again: [500] } });
    const one = servers;
    expect(one.add('farm')).toBeUndefined();
    await until(() => one.coming()?.asks !== undefined || one.coming()?.why !== undefined);
    const print = execFileSync('ssh-keygen', ['-l', '-f', join(place, 'host.pub')], { encoding: 'utf8' }).split(' ')[1];
    expect(one.coming(), said).toMatchObject({ step: 'print', asks: { kind: 'print', key: { kind: 'ED25519', print } } });
    one.answer(undefined, 'yes');
    await until(() => (one.coming()?.asks !== undefined && one.coming()?.asks?.kind !== 'print') || one.coming()?.why !== undefined);
    one.answer(undefined, 'another word');
    await until(() => one.coming()?.asks?.again === true || one.coming()?.why !== undefined);
    expect(one.coming()?.asks, said).toMatchObject({ again: true });
    one.answer(undefined, word);
    await read();
    // What goes through the connection goes on when it is not watched any more.
    const under = execFile(join(one.forSessions.wayFor(() => true).way()!.bin, 'ssh'), ['farm', 'echo begun; sleep 2; echo done'], { encoding: 'utf8' });
    const over = new Promise((done) => under.once('close', done));
    let heard = '';
    under.stdout!.on('data', (text: string) => (heard += text));
    await until(() => heard.includes('begun'));
    one.change('farm', { paused: new Date().toISOString() });
    await over;
    expect(heard).toBe('begun\ndone\n');
    one.change('farm', { paused: null });
    await read();
    const its = one.one('farm');
    expect(its, `${JSON.stringify(one.coming())}\n${said}`).toMatchObject({ by: 'publickey' });
    expect(isRead(), JSON.stringify(its)).toBe(true);
    expect(its!.cores).toBeGreaterThan(0);
    for (const { id, of } of its!.readings) expect(of > 0 && of <= 1, `${id} ${String(of)}`).toBe(true);
    // No one is asked again: through the connection that is open.
    const { bin } = one.forSessions.wayFor(() => true).way()!;
    expect(execFileSync(join(bin, 'ssh'), ['farm', "printf '%s' \"it's $((6 * 7))\""], { encoding: 'utf8', env: { ...process.env, SSH_ASKPASS: '/bin/false', SSH_ASKPASS_REQUIRE: 'force' } })).toBe("it's 42");
    writeFileSync(join(place, 'sent'), 'as it is\n');
    execFileSync(join(bin, 'scp'), ['-q', join(place, 'sent'), `farm:${join(place, 'came')}`]);
    expect(readFileSync(join(place, 'came'), 'utf8')).toBe('as it is\n');
  });

  test('a key in a file of its own, as a cloud service gives the line: not used while others may read it, and used alone once they may not', async () => {
    const key = join(place, 'cloud key.pem');
    execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', '', '-C', 'made up', '-f', key]);
    appendFileSync(join(place, 'allowed'), readFileSync(`${key}.pub`));
    const person = join(place, 'another');
    mkdirSync(join(person, '.ssh'), { recursive: true });
    writeFileSync(join(person, '.ssh', 'config'), `Host *\n  IdentityAgent none\n  UserKnownHostsFile "${join(place, 'known')}"\n`);
    const port = /Port (\d+)/.exec(readFileSync(join(place, 'person', '.ssh', 'config'), 'utf8'))![1]!;
    const its = openServers({ home: openHome(join(place, 'another-home'), 'Own words.'), now: () => new Date(), environment: async () => process.env, person, changed: () => undefined, news: () => undefined, paces: { near: 200, far: 200, again: [500] } });
    try {
      const line = `ssh -i "${key}" -p ${port} ${userInfo().username}@127.0.0.1`;
      const settled = (): boolean => its.coming()?.why !== undefined || its.coming()?.asks !== undefined || its.list().some(({ state }) => state === 'ok' || state === 'over');
      chmodSync(key, 0o644);
      expect(its.add(line)).toBeUndefined();
      await until(settled);
      expect(its.coming(), said).toMatchObject({ why: 'key', said: expect.stringContaining(`Load key "${key}": bad permissions`) as string });
      chmodSync(key, 0o600);
      its.leave();
      expect(its.add(line)).toBeUndefined();
      await until(settled);
      expect(its.one('127.0.0.1'), `${JSON.stringify(its.coming())}\n${said}`).toMatchObject({ by: 'publickey', key });
    } finally {
      its.close();
    }
  });

  test('its ports: many at once; where nothing listens, and where nobody is let through', async () => {
    const one = servers!;
    const get = fetchThere({ server: 'farm', ports: one.forSessions.machine(one.far('farm')!).ports, names: () => [] });
    const text = async (path: string): Promise<string> => (await get(`http://localhost:${String(open)}/${path}`)).text();
    expect(await text('a')).toBe(`localhost:${String(open)}/a`);
    const names = Array.from({ length: 24 }, (_, n) => String(n));
    expect(await Promise.all(names.map(text))).toEqual(names.map((name) => `localhost:${String(open)}/${name}`));
    await expect(get(`http://localhost:${String(none)}/`)).rejects.toMatchObject({ cause: { message: `nothing takes connections at localhost:${String(none)} on farm` } });
    await expect(get(`http://localhost:${String(shut)}/`)).rejects.toMatchObject({ cause: { message: 'the ssh service of farm lets nobody through to its ports (AllowTcpForwarding in its sshd_config)' } });
    // From this computer's own browser: by a port here.
    expect(await (await fetch(await one.openHere('farm', `http://0.0.0.0:${String(open)}/b`))).text()).toMatch(/^localhost:\d+\/b$/);
    // It is among those that are listed there, with the program that has it.
    one.listens('farm');
    await until(() => one.one('farm')?.listens !== undefined);
    expect(one.one('farm')!.listens!.find(({ port }) => port === open)?.by, JSON.stringify(one.one('farm')!.listens)).toBeTruthy();
  });

  test('a project there: its folder is chosen, a session works in it, its changes are committed there', { timeout: atLeast(120_000) }, async () => {
    const shop = join(place, 'srv', 'shop');
    mkdirSync(join(shop, 'src'), { recursive: true });
    writeFileSync(join(shop, 'src', 'a.js'), 'const price = 1;\n');
    const git = (...args: string[]): string => execFileSync('git', args, { cwd: shop, encoding: 'utf8' }).trim();
    git('init', '-q', '-b', 'main');
    for (const [key, value] of [['user.name', 'deploy'], ['user.email', 'deploy@example.invalid'], ['commit.gpgsign', 'false']] as const) git('config', key, value);
    git('add', '-A');
    git('commit', '-qm', 'Start');

    const calls = (...all: (readonly [tool: string, args: object])[]): Answer => ({ said: [], calls: all.map(([tool, args], n) => ({ id: `c${String(n)}`, tool, args })), cost: {}, finish: 'calls' });
    const answers: Answer[] = [
      calls(['read', { path: 'src/a.js' }]),
      calls(['edit', { path: 'src/a.js', old_string: 'price = 1', new_string: 'price = 100' }], ['write', { path: 'src/new/b.js', content: 'export {};\n' }]),
      calls(['shell', { command: 'pwd; echo "over $SSH_CONNECTION"; git status --short' }]),
      { said: [{ type: 'text', text: 'done' }], calls: [], cost: {}, finish: 'end' },
    ];
    const heard: string[] = [];
    const notices: Notice[] = [];
    const host = openHost(
      {
        home: join(place, 'home-2'),
        confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
        connect: () => ({ model: { ask: async (request) => (heard.push(JSON.stringify(request.messages.at(-1))), answers.shift()!) } }),
        shell: posixShell,
        env: process.env,
        timeZone: 'UTC',
        scheduleEveryMs: 0,
        servers: { person: join(place, 'person') },
      },
      (notice) => notices.push(notice),
    );
    let id = 0;
    const ask = async <R>(request: Record<string, unknown>): Promise<R> => {
      const answer = await host.handle({ id: (id += 1), ...request } as Request);
      if (!answer.ok) throw new Error(`${String(request['kind'])}: ${answer.error}\n${said}`);
      return answer as R;
    };
    try {
      await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
      expect(await ask({ kind: 'server-add', to: 'farm' })).not.toHaveProperty('serverNot');
      await until(async () => {
        const { servers: all, coming } = await ask<{ servers: readonly unknown[]; coming?: ServerComing }>({ kind: 'servers', near: true });
        if (coming?.why !== undefined) throw new Error(`${coming.why}: ${coming.said ?? ''}\n${said}`);
        if (coming?.asks !== undefined) await ask({ kind: 'server-answer', value: coming.asks.kind === 'print' ? 'yes' : word });
        return all.length === 1;
      });
      expect(await ask({ kind: 'far-folder', server: 'farm', path: join(place, 'srv') })).toMatchObject({ folder: { folders: [{ name: 'shop', repository: true }] } });
      const { project } = await ask<{ project: string }>({ kind: 'far-project', server: 'farm', folder: shop });
      const { session } = await ask<{ session: string }>({ kind: 'open', project });
      await ask({ kind: 'mode', session, mode: 'ask' });
      await ask({ kind: 'send', session, text: 'prices in cents' });
      await until(() => notices.some((one) => one.notice === 'turn' && !one.running) || notices.some((one) => one.notice === 'question'));
      expect(notices.filter((one) => one.notice === 'question')).toEqual([]);
      expect(readFileSync(join(shop, 'src', 'a.js'), 'utf8')).toBe('const price = 100;\n');
      expect(heard.at(-1)).toContain(shop);
      expect(heard.at(-1)).toContain('over 127.0.0.1');
      expect(heard.at(-1)).toContain('?? src/new/');
      const { read } = await ask<{ read: { files: readonly { path: string; stamp: string }[] } }>({ kind: 'far-files', project, ask: { what: 'head' } });
      expect(read.files.map(({ path }) => path).sort()).toEqual(['src/a.js', 'src/new/b.js']);
      expect(await ask({ kind: 'repository-do', project, act: { what: 'commit', files: read.files.map(({ path, stamp }) => ({ path, stamp })), message: 'In cents' } })).toMatchObject({ did: { ok: true, subject: 'In cents' } });
      expect(git('log', '-1', '--format=%an %s')).toBe('deploy In cents');
      expect(git('status', '--short')).toBe('');
    } finally {
      await host.close();
    }
  });
});
