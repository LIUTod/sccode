/**
 * The system's own ssh and a real sshd, on this computer's own address: the way in, what is asked on it, a look, and a
 * command by way of the connection that is open. Only on the build farm: nowhere else is a server begun or reached.
 */

import { execFile, execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type AddressInfo } from 'node:net';
import { tmpdir, userInfo } from 'node:os';
import { join } from 'node:path';

import { openHome } from '@sccode/home/store';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';

import { until } from '../limits.ts';
import { openServers, type Servers } from './servers.ts';

describe.runIf(process.env['CI'] !== undefined && process.platform === 'linux')('a real server', () => {
  const place = mkdtempSync(join(tmpdir(), 'sccode-sshd-'));
  const word = ['open', 'made', 'up'].join('-');
  let sshd: ChildProcess;
  let servers: Servers | undefined;
  let said = '';

  beforeAll(async () => {
    for (const [name, its] of [['host', ''], ['mine', word]] as const) execFileSync('ssh-keygen', ['-q', '-t', 'ed25519', '-N', its, '-C', 'made up', '-f', join(place, name)]);
    writeFileSync(join(place, 'allowed'), readFileSync(join(place, 'mine.pub')));
    const free = createServer().listen(0, '127.0.0.1');
    await new Promise((done) => free.once('listening', done));
    const { port } = free.address() as AddressInfo;
    await new Promise((done) => free.close(done));
    writeFileSync(join(place, 'sshd_config'), [`ListenAddress 127.0.0.1:${String(port)}`, `HostKey ${join(place, 'host')}`, `AuthorizedKeysFile ${join(place, 'allowed')}`, `PidFile ${join(place, 'pid')}`, 'StrictModes no', 'UsePAM no', 'PasswordAuthentication no', 'Subsystem sftp internal-sftp', ''].join('\n'));
    sshd = spawn('/usr/sbin/sshd', ['-D', '-e', '-f', join(place, 'sshd_config')], { stdio: ['ignore', 'ignore', 'pipe'] });
    sshd.on('error', (error) => (said += error.message));
    sshd.stderr!.on('data', (text: Buffer) => (said += text.toString()));
    await until(() => said.includes('Server listening') || sshd.exitCode !== null);
    expect(said).toContain('Server listening');
    mkdirSync(join(place, 'person', '.ssh'), { recursive: true });
    writeFileSync(join(place, 'person', '.ssh', 'config'), `Host farm\n  HostName 127.0.0.1\n  Port ${String(port)}\n  User ${userInfo().username}\n  IdentityFile "${join(place, 'mine')}"\n  IdentitiesOnly yes\n  IdentityAgent none\n  UserKnownHostsFile "${join(place, 'known')}"\n`);
  });
  afterAll(() => {
    servers?.close();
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
    await until(() => one.one('farm')?.state === 'ok' || one.coming()?.why !== undefined);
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
    await until(() => one.one('farm')?.state === 'ok');
    const its = one.one('farm');
    expect(its, `${JSON.stringify(one.coming())}\n${said}`).toMatchObject({ state: 'ok', by: 'publickey' });
    expect(its!.cores).toBeGreaterThan(0);
    for (const { id, of } of its!.readings) expect(of > 0 && of <= 1, `${id} ${String(of)}`).toBe(true);
    // No one is asked again: through the connection that is open.
    const { bin } = one.forSessions.wayFor(() => true).way()!;
    expect(execFileSync(join(bin, 'ssh'), ['farm', "printf '%s' \"it's $((6 * 7))\""], { encoding: 'utf8', env: { ...process.env, SSH_ASKPASS: '/bin/false', SSH_ASKPASS_REQUIRE: 'force' } })).toBe("it's 42");
    writeFileSync(join(place, 'sent'), 'as it is\n');
    execFileSync(join(bin, 'scp'), ['-q', join(place, 'sent'), `farm:${join(place, 'came')}`]);
    expect(readFileSync(join(place, 'came'), 'utf8')).toBe('as it is\n');
  });
});
