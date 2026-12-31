import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, test } from 'vitest';

import { until } from '../../limits.ts';
import { openAskpass, UNSAID, type Askpass, type Prompt } from './askpass.ts';
import { addressIn, keyFile, knownHosts, nameFor, shownAs, sshConfig } from './config.ts';
import { dial, inNetwork, whyEnded, type Dial, type DialEvent, type HostKey } from './dial.ts';
import { madeUpSsh, type MadeUpServer } from './testing.ts';

describe('the way to a server', () => {
  test('what the person types is taken as they would give it to ssh', () => {
    expect(addressIn('deploy@web-1.example')).toEqual({ to: 'deploy@web-1.example' });
    expect(addressIn(' ssh -p 2222 deploy@web-1 ')).toEqual({ to: 'deploy@web-1', port: 2222 });
    expect(addressIn('ssh web-1 -p2222 -l ops')).toEqual({ to: 'ops@web-1', port: 2222 });
    expect(addressIn('ops@192.0.2.7:22')).toEqual({ to: 'ops@192.0.2.7' });
    expect(addressIn('ops@[2001:db8::7]:2200')).toEqual({ to: 'ops@2001:db8::7', port: 2200 });
    expect(addressIn('2001:db8::7')).toEqual({ to: '2001:db8::7' });
    expect(addressIn('ssh://root@host:23/')).toEqual({ to: 'root@host', port: 23 });
    for (const bad of ['', 'ssh', 'a b', '-oProxyCommand=x', 'web:99999', 'web:0', 'ssh web reboot', 'web -p', '$(id)', 'x;y']) expect(addressIn(bad), bad).toBeUndefined();
    expect(shownAs({ to: 'ops@2001:db8::7', port: 2200 })).toBe('ops@[2001:db8::7]:2200');
    expect(shownAs({ to: 'web', port: 23 })).toBe('web:23');
  });

  test('a line as a cloud service gives it is read whole: its key, and what it is reached through', () => {
    expect(addressIn('ssh -i "web 1.pem" ubuntu@ec2-192-0-2-7.example', 'linux')).toEqual({ to: 'ubuntu@ec2-192-0-2-7.example', key: 'web 1.pem' });
    expect(addressIn('ssh -i ~/Downloads/web\\ 1.pem -p 2222 ubuntu@web', 'darwin')).toEqual({ to: 'ubuntu@web', port: 2222, key: '~/Downloads/web 1.pem' });
    expect(addressIn("ssh ubuntu@web -i'/keys/web.pem'", 'linux')).toEqual({ to: 'ubuntu@web', key: '/keys/web.pem' });
    expect(addressIn('ssh -i C:\\Users\\me\\web.pem ubuntu@web', 'win32')).toEqual({ to: 'ubuntu@web', key: 'C:\\Users\\me\\web.pem' });
    expect(addressIn('ssh -i "C:\\my keys\\web.pem" ubuntu@web', 'win32')).toEqual({ to: 'ubuntu@web', key: 'C:\\my keys\\web.pem' });
    expect(addressIn('ssh -J ops@gate.example:2200,[2001:db8::7]:22 deploy@10.0.0.4')).toEqual({ to: 'deploy@10.0.0.4', jump: 'ops@gate.example:2200,[2001:db8::7]:22' });
    for (const bad of ['ssh -i', 'ssh web -i', 'ssh -i web', 'ssh -J "a;b" web', 'ssh -J "$(id)" web', 'ssh -J %h web', 'ssh -J -oProxyCommand=x web', 'ssh -J a, web', 'ssh -J']) expect(addressIn(bad), bad).toBeUndefined();
  });

  test('the file of a key is one that is there: by its whole path, in the own folder, or beside the other keys', () => {
    const home = mkdtempSync(join(tmpdir(), 'sccode-keys-'));
    mkdirSync(join(home, '.ssh'));
    mkdirSync(join(home, 'keys'));
    for (const one of ['web.pem', '.ssh/db.pem', 'keys/ci.pem']) writeFileSync(join(home, one), 'made up');
    expect(keyFile('~/keys/ci.pem', home)).toBe(join(home, 'keys', 'ci.pem'));
    expect(keyFile(join(home, 'web.pem'), home)).toBe(join(home, 'web.pem'));
    expect(keyFile('web.pem', home)).toBe(join(home, 'web.pem'));
    expect(keyFile('db.pem', home)).toBe(join(home, '.ssh', 'db.pem'));
    for (const none of ['ci.pem', '~/keys', '/not/there.pem', '']) expect(keyFile(none, home), none).toBeUndefined();
  });

  test('a server has a name of its own', () => {
    expect(nameFor('deploy@web-1.example.com', [])).toBe('web-1');
    expect(nameFor('root@10.0.0.5', [])).toBe('10.0.0.5');
    expect(nameFor('web-1.example', ['web-1', 'web-1-2'])).toBe('web-1-3');
  });

  test("the person's own hosts are read by their names, with what is included, and no pattern is one", () => {
    const home = mkdtempSync(join(tmpdir(), 'sccode-hosts-'));
    expect(knownHosts(home)).toEqual([]);
    mkdirSync(join(home, '.ssh/conf.d'), { recursive: true });
    writeFileSync(join(home, '.ssh/config'), 'Include conf.d/*.conf\r\nUser all\r\nHost web-1 web-2\n  HostName %h.example\n  User deploy\n  User late\nHost *\n  User nobody\nHost jump !inner\n  Port 9\nMatch host x\n  Port 1\nHost db\n  Port = 2222\nHost a?b *.example\n  Port 3\nInclude ~/.ssh/config\n');
    writeFileSync(join(home, '.ssh/conf.d/one.conf'), 'host "staging"\nhostname 192.0.2.8\nport 22\n');
    expect(knownHosts(home)).toEqual([
      { name: 'staging', to: '192.0.2.8' },
      { name: 'web-1', to: 'deploy@web-1.example' },
      { name: 'web-2', to: 'deploy@web-2.example' },
      { name: 'db', to: 'db', port: 2222 },
    ]);
  });

  test("sccode's servers are said first, then the person's own settings hold", () => {
    expect(
      sshConfig(
        [
          { name: 'web-1', to: 'deploy@web-1.example', port: 2222, alias: false, shared: '/run/c 1' },
          { name: 'db', to: 'db', alias: true },
          { name: 'api', to: 'ubuntu@10.0.0.4', key: '/home/me/my keys/100%.pem', jump: 'ops@gate.example:2200', alias: false },
        ],
        '/home/me',
        'linux',
      ),
    ).toBe('Host web-1\n  HostName web-1.example\n  User deploy\n  Port 2222\n  ControlMaster no\n  ControlPath "/run/c 1"\n\nHost db\n\nHost api\n  HostName 10.0.0.4\n  User ubuntu\n  Port 22\n  IdentityFile "/home/me/my keys/100%%.pem"\n  IdentitiesOnly yes\n  ProxyJump ops@gate.example:2200\n\nHost *\n  Include "/home/me/.ssh/config"\n  Include "/etc/ssh/ssh_config"\n');
    expect(sshConfig([], 'C:\\Users\\me', 'win32', 'C:\\ProgramData')).toBe('Host *\n  Include "C:/Users/me/.ssh/config"\n  Include "C:/ProgramData/ssh/ssh_config"\n');
  });
});

describe('a connection', () => {
  let askpass: Askpass | undefined;
  let open: Dial | undefined;
  afterEach(() => {
    open?.close();
    askpass?.close();
    open = askpass = undefined;
  });

  async function dialled(server: MadeUpServer, answers: (string | undefined)[] = [], patienceMs?: number, taken: { readonly windows?: boolean; readonly sure?: boolean } = {}) {
    const made = madeUpSsh({ 'web-1.example': server });
    askpass = await openAskpass();
    const config = join(made.home, 'config');
    writeFileSync(config, sshConfig([{ name: 'web-1', to: 'deploy@web-1.example', alias: false }], made.home));
    const events: DialEvent[] = [];
    const asked: { prompt: Prompt; key: HostKey | undefined }[] = [];
    const shared = process.platform === 'win32' ? undefined : join(made.home, 'shared');
    open = dial({
      ssh: made.ssh.program,
      first: made.ssh.first,
      name: 'web-1',
      config,
      ...(shared === undefined ? {} : { shared }),
      env: process.env,
      askpass,
      answer: async (prompt, key) => (asked.push({ prompt, key }), answers.shift()),
      heard: (event) => events.push(event),
      ...taken,
      ...(patienceMs === undefined ? {} : { patienceMs }),
    });
    const kinds = (): string[] => events.map(({ kind }) => kind);
    return { made, events, asked, open, kinds, shared, ended: () => events.find((one) => one.kind === 'ended') };
  }

  test('one that runs Windows is found out by its first words, before anything is asked, and dialled as that', async () => {
    const first = await dialled({ windows: true, password: 'made-up', cpu: 0.25 }, ['made-up']);
    await until(() => first.kinds().includes('turn'));
    expect(first.events).toEqual([{ kind: 'turn', windows: true }]);
    expect(first.asked).toEqual([]);
    const second = await dialled({ windows: true, password: 'made-up', cpu: 0.25, memory: 0.5 }, ['made-up'], undefined, { windows: true, sure: true });
    second.open.look(['s']);
    await until(() => second.kinds().includes('look'));
    expect(second.events[3]).toEqual({ kind: 'ready', system: 'Windows Server 2022', shell: 'cmd', ip: '192.0.2.9' });
  });

  test('one that did not say so is found out by the shell that is not there; and one that is no Windows, taken for that', async () => {
    const hidden = await dialled({ windows: 'hidden' });
    await until(() => hidden.kinds().includes('ended') || hidden.kinds().includes('turn'));
    expect(hidden.kinds()).toEqual(['reached', 'in', 'at', 'ended']);
    const other = await dialled({}, [], undefined, { windows: true });
    await until(() => other.kinds().includes('ended') || other.kinds().includes('turn'));
    expect(other.events.at(-1)).toEqual({ kind: 'turn', windows: false });
    // It was turned about once: what it says now is why.
    const sure = await dialled({}, [], undefined, { windows: true, sure: true });
    await until(() => sure.kinds().includes('ended'));
    expect(sure.ended()).toMatchObject({ why: 'silent' });
  });

  test('one whose state cannot be read is there, look after look', async () => {
    const { open, kinds, events } = await dialled({ system: 'FreeBSD 14.2', unread: '' });
    open.look();
    await until(() => kinds().includes('there'));
    expect(events.find(({ kind }) => kind === 'ready')).toMatchObject({ system: 'FreeBSD 14.2', unread: { why: 'system', said: '' } });
    open.look();
    await until(() => kinds().filter((kind) => kind === 'there').length === 2);
  });

  test('is told as it comes about, and is asked how the server stands', async () => {
    const { open, events, kinds, made, asked, shared } = await dialled({ cpu: 0.25, memory: 0.5 });
    open.look();
    open.look(['s']);
    await until(() => kinds().includes('look'));
    expect(kinds()).toEqual(['reached', 'in', 'at', 'ready', 'look']);
    expect(events[0]).toEqual({ kind: 'reached', key: { kind: 'ED25519', print: 'SHA256:p2QmXc7Rk1vT9dLw4ZbNf8sYh3GjUe6AqKo5xMiVtBE' } });
    expect(events.slice(1, 4)).toEqual([{ kind: 'in', by: 'publickey' }, { kind: 'at', ip: '192.0.2.9' }, { kind: 'ready', system: 'Debian 12', ip: '192.0.2.9' }]);
    // Both were asked for before it was there: one look, with what either wanted.
    expect(events[4]).toMatchObject({ look: { cores: 2, memory: { used: 8_192_000_000 }, services: { others: 1 } } });
    expect(asked).toEqual([]);
    if (shared !== undefined) await until(() => existsSync(shared));

    made.set({ 'web-1.example': { down: 'client_loop: send disconnect: Broken pipe' } });
    open.look();
    await until(() => kinds().includes('ended'));
    expect(events.at(-1)).toEqual({ kind: 'ended', why: 'lost', said: 'client_loop: send disconnect: Broken pipe' });
    if (shared !== undefined) expect(existsSync(shared)).toBe(false);
  });

  test("a server not known yet and a password are the person's to answer", async () => {
    const { asked, kinds, events } = await dialled({ unknown: true, password: 'made-up' }, ['yes', 'wrong', 'made-up']);
    await until(() => kinds().includes('ready') || kinds().includes('ended'));
    expect(asked.map(({ prompt }) => prompt.kind)).toEqual(['print', 'password', 'password']);
    expect(asked[0]!.key?.kind).toBe('ED25519');
    expect(events.find((one) => one.kind === 'in')).toEqual({ kind: 'in', by: 'password' });
  });

  test('an older ssh tells it in other words', async () => {
    const { open, kinds, events } = await dialled({ older: true, password: 'made-up' }, ['made-up']);
    open.look();
    await until(() => kinds().includes('look'));
    expect(kinds()).toEqual(['reached', 'in', 'at', 'ready', 'look']);
    expect(events[1]).toEqual({ kind: 'in', by: 'password' });
  });

  test('ends saying why when the person takes no key, gives no password, or the server lets no one in', async () => {
    const declined = await dialled({ unknown: true }, ['no']);
    await until(() => declined.kinds().includes('ended'));
    expect(declined.ended()).toMatchObject({ why: 'declined' });
    const denied = await dialled({ password: 'made-up' });
    await until(() => denied.kinds().includes('ended'));
    expect(denied.ended()).toMatchObject({ why: 'denied', said: 'deploy@web-1.example: Permission denied (publickey,password).' });
  });

  test('a slow answer is told as late, and the connection stays: commands may go through it', async () => {
    const { open, kinds, made } = await dialled({ slow: 600 }, [], 250);
    open.look();
    await until(() => kinds().includes('look'));
    expect(kinds()).toEqual(['reached', 'in', 'at', 'ready', 'late', 'look']);
    made.set({ 'web-1.example': { choked: true } });
    open.look();
    await until(() => kinds().length === 7);
    made.set({ 'web-1.example': {} });
    open.look();
    await until(() => kinds().length === 8);
    expect(kinds().slice(6)).toEqual(['late', 'look']);
  });

  test('one that is closed says nothing more, and one whose server says nothing is given up', async () => {
    const { open, kinds } = await dialled({});
    await until(() => kinds().includes('ready'));
    open.close();
    const before = kinds().length;
    await new Promise((wait) => setTimeout(wait, 200));
    expect(kinds()).toHaveLength(before);
  });

  test('no ssh on this computer', async () => {
    askpass = await openAskpass();
    const events: DialEvent[] = [];
    dial({ ssh: join(tmpdir(), 'no-such-ssh'), name: 'web-1', config: 'x', env: process.env, askpass, answer: async () => undefined, heard: (event) => events.push(event) });
    await until(() => events.length > 0);
    expect(events).toMatchObject([{ kind: 'ended', why: 'ssh' }]);
  });

  test('why it ended is told by what ssh said, its own account left out', () => {
    const why = (text: string, more: { isIn?: boolean; online?: boolean } = {}) => whyEnded(text, { isIn: more.isIn ?? false, online: () => more.online ?? true }).why;
    expect(why('debug1: Connecting\nssh: connect to host 192.0.2.1 port 22: Operation timed out')).toBe('timeout');
    expect(why('ssh: connect to host web port 22: Connection refused')).toBe('refused');
    expect(why('ssh: Could not resolve hostname web: nodename nor servname provided, or not known')).toBe('name');
    expect(why('ssh: Could not resolve hostname web: nodename nor servname provided, or not known', { online: false })).toBe('offline');
    expect(why('ssh: connect to host web port 22: No route to host')).toBe('route');
    expect(why('kex_exchange_identification: Connection closed by remote host')).toBe('closed');
    expect(why('@ WARNING: REMOTE HOST IDENTIFICATION HAS CHANGED! @\nHost key verification failed.')).toBe('changed');
    expect(why('Host key verification failed.')).toBe('declined');
    expect(why('me@web: Permission denied (publickey).')).toBe('denied');
    // In ssh's own words, before it goes on without that key.
    const open = '@ WARNING: UNPROTECTED PRIVATE KEY FILE! @\nPermissions 0644 for \'/keys/web.pem\' are too open.\nIt is required that your private key files are NOT accessible by others.\nThis private key will be ignored.\nLoad key "/keys/web.pem": bad permissions\n';
    expect(whyEnded(`${open}one more line\nand another\nubuntu@web: Permission denied (publickey).`, { isIn: false, online: () => true })).toEqual({ why: 'key', said: 'Load key "/keys/web.pem": bad permissions\nubuntu@web: Permission denied (publickey).' });
    // Let in by another one after all.
    expect(why(`${open}Connection closed by 192.0.2.7`, { isIn: true })).toBe('lost');
    expect(whyEnded(`${UNSAID}\r\nHost key verification failed.\r\n`, { isIn: false, online: () => true })).toEqual({ why: 'other', said: `${UNSAID}\nHost key verification failed.` });
    expect(why('Timeout, server web not responding.', { isIn: true })).toBe('lost');
    expect(whyEnded('debug1: x\nOpenSSH_9.9\nBad owner or permissions on /home/me/.ssh/config', { isIn: false, online: () => true })).toEqual({ why: 'other', said: 'Bad owner or permissions on /home/me/.ssh/config' });
    const face = (address: string, internal = false) => ({ address, internal }) as never;
    expect(inNetwork({ lo: [face('127.0.0.1', true)], en0: [face('fe80::1'), face('169.254.3.4')] })).toBe(false);
    expect(inNetwork({ en0: [face('192.0.2.24')] })).toBe(true);
  });
});
