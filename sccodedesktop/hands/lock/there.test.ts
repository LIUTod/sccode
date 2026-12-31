import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { lockOf, type Asking, type Mode } from './lock.ts';
import { saidFromHere } from './danger.ts';
import { farIn, othersIn, type LockServer } from './there.ts';
import { placesFor, real } from './places.ts';

const WEB: LockServer = { name: 'web-1', hosts: ['web-1.example', '192.0.2.9'], joined: true };
const DB: LockServer = { name: 'db', hosts: ['db.example'], joined: false };
const shell = { cwd: '/p', dialect: 'posix' as const };

describe('which servers a command goes to', () => {
  const far = (line: string) => farIn(line, [WEB, DB], shell);
  test('by the name, the address, with who signs in, in every program that goes there', () => {
    for (const line of ["ssh web-1 'df -h'", 'ssh -p 22 deploy@web-1.example uptime', 'ssh ssh://root@192.0.2.9:22 uptime', 'scp a.txt web-1:/srv/', 'rsync -az dist/ deploy@web-1.example:/srv/', 'sftp web-1', 'cd /p && sudo ssh web-1 reboot', "bash -c 'ssh web-1 reboot'"]) expect(far(line)?.servers.map(({ name }) => name), line).toEqual(['web-1']);
    expect(far('scp web-1:/a db:/b')?.servers.map(({ name }) => name)).toEqual(['web-1', 'db']);
    for (const line of ['echo ssh web-1', 'git push origin web-1', 'ssh other uptime', 'ssh web-12 uptime', 'cat web-1', 'rsync -a web-1/ out/']) expect(far(line), line).toBeUndefined();
  });

  test('a line that cannot be read, and code of another kind, go by their text', () => {
    expect(farIn("subprocess.run(['ssh', 'db', 'uptime'])", [WEB, DB])?.servers).toEqual([DB]);
    expect(farIn("subprocess.run(['ssh', 'database', 'uptime'])", [WEB, DB])).toBeUndefined();
    expect(farIn("client = paramiko.SSHClient(); client.connect('web-1.example')", [WEB, DB])).toMatchObject({ servers: [WEB], looks: false });
    expect(farIn("db = connect('db')", [WEB, DB])).toBeUndefined();
  });

  test('behind what starts it, through another, to several by a variable, in code, and by any spelling of the address', () => {
    for (const line of [
      'sshpass -p made-up ssh db reboot', 'sudo -u deploy ssh db reboot', 'timeout -s KILL 10 ssh db reboot', 'setsid ssh db reboot', 'watch -n 5 ssh db uptime', "watch 'ssh db uptime'", 'xargs -n1 ssh db < list', 'autossh -M 0 -f db', 'mosh deploy@db', 'ssh-copy-id -i k.pub deploy@db.example',
      'for h in db other; do ssh $h reboot; done', 'H=db; ssh "deploy@$H" reboot', 'echo db | xargs -I{} ssh {} reboot',
      'ssh -J db other reboot', 'ssh -o ProxyJump=deploy@db.example:22 other reboot', "ssh -o 'ProxyCommand=ssh -W %h:%p db' other reboot", 'ssh -o HostName=db.example other reboot', 'scp -J db a other:/b', "ssh other 'ssh db reboot'",
      'ssh -fNL 5432:localhost:5432 db', 'ssh -vp 22 db reboot', 'ssh DB.Example reboot', 'ssh deploy@[fd00::4] reboot', 'ssh fd00::4 reboot', 'scp a [fd00::4]:/b',
      'bash <<EOF\nssh db reboot\nEOF', `python3 -c 'import os; os.system("ssh db reboot")'`, `node -e 'require("child_process").execSync("ssh db reboot")'`, "tmux new -d 'ssh db reboot'",
      'git clone deploy@db.example:/srv/r.git', 'git clone --depth 1 ssh://deploy@db.example/srv/r.git', 'git push db:/srv/r main', 'docker -H ssh://deploy@db ps', 'DOCKER_HOST=ssh://db docker ps',
    ])
      expect(farIn(line, [WEB, { ...DB, hosts: [...DB.hosts, 'fd00::4'] }], shell)?.servers.map(({ name }) => name), line).toEqual(['db']);
    expect(far("ssh web-1 'ssh db reboot'")?.servers.map(({ name }) => name)).toEqual(['web-1', 'db']);
    expect(far('for h in web-1 db; do ssh $h uptime; done')?.servers).toHaveLength(2);
    for (const line of ['git commit -m "ssh to db"', 'grep -rn "ssh db" docs', 'git push origin db:main', 'git log --grep="ssh db"', 'cat <<EOF > notes.md\nssh db\nEOF', 'scp db.sql other:/tmp/', "ssh other 'systemctl restart db'", 'ssh-keygen -R db', 'for h in db; do echo $h; done; ssh other uptime', 'ls db && ssh-add -l', 'psql -h localhost db']) expect(far(line), line).toBeUndefined();
  });

  test('of several behind one address, the one at the port that is said', () => {
    const [first, second]: LockServer[] = [{ name: 'nat-1', hosts: ['nat.example'], port: 2201, joined: true }, { name: 'nat-2', hosts: ['nat.example'], port: 2202, joined: false }];
    const to = (line: string) => farIn(line, [first!, second!], shell)?.servers.map(({ name }) => name);
    expect(to('ssh -p 2202 root@nat.example reboot')).toEqual(['nat-2']);
    expect(to('ssh -p2201 root@nat.example reboot')).toEqual(['nat-1']);
    expect(to('scp -P 2202 a root@nat.example:/b')).toEqual(['nat-2']);
    expect(to('ssh ssh://root@nat.example:2202 reboot')).toEqual(['nat-2']);
    expect(to('ssh nat-2 reboot')).toEqual(['nat-2']);
  });

  test('what only looks there', () => {
    for (const there of ['ip addr show', 'ip route show', 'ip a', 'ip -br link', 'ip addr show eth0', 'df -h', 'free -m', 'uptime', 'ps aux --sort=-%mem | head -20', 'ps -eo pid,comm,rss', 'top -b -n 1 | head -30', 'systemctl status nginx --no-pager -l', 'systemctl list-units --type=service --state=failed', 'systemctl --failed', 'systemctl show -p MemoryCurrent worker', 'sudo journalctl -u worker -n 50 --no-pager', 'journalctl -u worker --since "1 hour ago" | grep -i error', 'docker ps -a', 'docker logs --tail 100 api', 'docker stats --no-stream', 'docker compose logs api', 'ss -tlnp', 'ip addr', 'tail -n 100 /var/log/nginx/error.log', 'crontab -l', 'cd /srv && git status', 'du -sh /var/log', 'dmesg -T | tail -20'])
      expect(far(saidFromHere('ssh web-1', there))?.looks, there).toBe(true);
    expect(far("ssh web-1 'df -h' 2>&1 | head -5")?.looks).toBe(true);
    expect(far("ssh web-1 uptime && ssh deploy@web-1.example 'free -m'")?.looks).toBe(true);
  });

  test('what does more, or may', () => {
    for (const there of ['ip r a default via 10.0.0.1', 'ip a a 10.0.0.2/24 dev eth0', 'ip link set eth0 down', 'systemctl restart worker', 'sudo systemctl stop worker', 'journalctl --vacuum-time=1d', 'journalctl --rotate', 'docker rm api', 'docker inspect api', 'docker compose up -d', 'docker exec api ls', 'docker system prune', 'ps auxe', 'systemctl show worker', 'systemctl show -p Environment worker', 'systemctl cat worker', 'sudo cat /etc/shadow', 'cat /srv/.env', 'cat /etc/shadow', 'cd /etc && cat shadow', 'cat /proc/1/environ', "tr '\\0' '\\n' < /proc/812/environ", 'crontab -r', 'crontab new', 'dmesg -C', 'ss -K dst 1.2.3.4', 'ip link set eth0 down', 'ip addr add 10.0.0.1/8 dev eth0', 'top', 'reboot', 'kill 12', 'df -h; rm -rf /srv', 'df -h > /etc/motd', 'echo $(reboot)', 'sudo -u root df', 'sudo rm x', 'npm test'])
      expect(far(saidFromHere('ssh web-1', there))?.looks, there).toBe(false);
    for (const line of ['ssh web-1', 'ssh -o ProxyCommand=reboot web-1 df', 'ssh web-1 df > out.txt', 'ssh web-1 df | sh', 'ssh web-1 df && npm test', 'scp web-1:/a .', 'ssh web-1 uptime && ssh other reboot']) expect(far(line)?.looks, line).toBe(false);
  });
});

describe('which machines a command signs in to that are none of theirs', () => {
  const others = (line: string) => othersIn(line, [WEB, DB], shell);
  test('each as it was given to ssh, with its port, once', () => {
    expect(others("ssh root@198.51.100.7 'df -h'")).toEqual(['root@198.51.100.7']);
    expect(others("sshpass -e ssh -o StrictHostKeyChecking=no -p 2222 root@198.51.100.7 uptime && scp -P 2222 a.txt root@198.51.100.7:/srv/")).toEqual(['root@198.51.100.7:2222']);
    expect(others('rsync -az dist/ deploy@shop.example:/srv/ && ssh staging uptime')).toEqual(['deploy@shop.example', 'staging']);
    expect(others('ssh ssh://ops@[2001:db8::7]:2200')).toEqual(['ops@[2001:db8::7]:2200']);
    expect(others('ssh web-1 uptime; ssh root@198.51.100.7')).toEqual(['root@198.51.100.7']);
  });

  test('not one of theirs, not this computer, not a place of repositories, nor what only the shell knows', () => {
    for (const line of ['ssh web-1 uptime', 'ssh deploy@192.0.2.9', 'ssh localhost true', 'ssh -p 2222 me@127.0.0.1', 'ssh me@[::1]', 'ssh -T git@github.example', 'git push git@github.example:a/b.git', 'ssh "$HOST" uptime', 'ssh', 'ssh -V', 'scp a.txt b.txt', 'echo ssh root@198.51.100.7', 'sftp-server']) expect(others(line), line).toEqual([]);
  });
});

describe('the lock and the servers', () => {
  function lock(mode: Mode, { answer = true, rules = [] as readonly { readonly allow: 'run'; readonly command: string }[] } = {}) {
    const asked: Asking[] = [];
    const servers = [{ ...WEB }, { ...DB }];
    const one = lockOf({
      places: placesFor({ project: '/p', home: '/home-of-sccode' }),
      confinement: { working: true, offline: true } as never,
      mode: () => mode,
      ask: async (question) => (asked.push(question), answer),
      rules: () => rules as never,
      undo: { project: '/p' },
      servers: { all: () => servers, join: (names) => void servers.forEach((each, at) => names.includes(each.name) && (servers[at] = { ...each, joined: true })) },
    });
    const run = (command: string, more: object = {}) => one.check({ kind: 'run', command, unconfined: false, shell, ...more }, new AbortController().signal);
    const type = (line: string, more: object = {}) => one.check({ kind: 'type', what: line, program: 'ssh', line, shell, ...more }, new AbortController().signal);
    return { asked, run, type };
  }

  test('the file of a key given for one is read by no name and no program, but for the ssh that goes there', async () => {
    const key = join(real(mkdtempSync(join(tmpdir(), 'sccode-key-'))), 'web.pem');
    writeFileSync(key, 'made up');
    const signal = new AbortController().signal;
    const lockIn = (mode: Mode, rules: readonly object[] = []) =>
      lockOf({
        places: placesFor({ project: '/p', home: '/home-of-sccode' }),
        confinement: { working: true, offline: true } as never,
        mode: () => mode,
        ask: async () => true,
        rules: () => rules as never,
        undo: { project: '/p' },
        servers: { all: () => [{ ...WEB, key }, { ...DB, joined: true }], keys: () => [key], join: () => undefined },
      });
    const run = async (mode: Mode, command: string, more: object = {}, rules: readonly object[] = []) => lockIn(mode, rules).check({ kind: 'run', command, unconfined: false, shell, ...more }, signal);
    for (const mode of ['read-only', 'careful', 'ask', 'trust'] as const) {
      const lock = lockIn(mode);
      expect(lock.places.unreadable, mode).toContain(key);
      const { allow, note } = await lock.check({ kind: 'read', path: key }, signal);
      expect({ allow, note }, mode).toEqual({ allow: false, note: expect.stringContaining('the key file of one of the servers') as string });
      for (const line of [`cat ${key}`, `cp '${key}' a`, `python3 -c "print(open('${key}').read())"`, `ssh web-1 uptime; cat ${key}`]) expect((await run(mode, line)).allow, `${mode} ${line}`).toBe(false);
      expect((await lock.check({ kind: 'type', what: `cat ${key}`, program: 'zsh', line: `cat ${key}`, shell }, signal)).allow, mode).toBe(false);
      expect((await run(mode, 'ssh web-1 uptime')).within!.unreadable, mode).not.toContain(key);
      expect((await run(mode, 'ssh db uptime')).within!.unreadable, mode).toContain(key);
      expect((await run(mode, 'ls')).within!.unreadable, mode).toContain(key);
    }
    // A script that signs in by itself runs where the person let it run without the lock.
    expect((await run('ask', './deploy.sh', { unconfined: true })).within!.unreadable).not.toContain(key);
    // What the person said is never read is not, whatever goes there.
    expect((await run('trust', 'ssh web-1 uptime', {}, [{ deny: 'read', path: key }])).within!.unreadable).toContain(key);
  });

  test('one that is joined is looked at in every mode without asking', async () => {
    for (const mode of ['read-only', 'careful', 'ask', 'trust'] as const) {
      const { run, asked } = lock(mode);
      expect(await run("ssh web-1 'systemctl status worker'"), mode).toMatchObject({ allow: true, by: 'rule', rule: 'looks' });
      expect(asked, mode).toEqual([]);
    }
  });

  test('a change there is asked about as any beyond this computer', async () => {
    for (const mode of ['careful', 'ask'] as const) {
      const { run, asked } = lock(mode);
      expect((await run("ssh web-1 'systemctl restart worker'")).by, mode).toBe('person');
      expect(asked[0]!.joins, mode).toBeUndefined();
      expect(asked[0]!.offers?.length, mode).toBeGreaterThan(0);
    }
    const full = lock('trust');
    expect(await full.run("ssh web-1 'systemctl restart worker'")).toMatchObject({ allow: true, rule: 'trust' });
    expect(full.asked).toEqual([]);
    expect(await lock('read-only').run("ssh web-1 'systemctl restart worker'")).toMatchObject({ allow: false, rule: 'read-only' });
  });

  test('one that is not joined is used with a yes in every mode, once: the yes joins it', async () => {
    for (const mode of ['careful', 'ask', 'trust'] as const) {
      const { run, asked } = lock(mode);
      expect(await run('ssh db uptime'), mode).toMatchObject({ allow: true, by: 'person' });
      expect(asked, mode).toMatchObject([{ joins: ['db'], why: 'use a server this session is not joined to (db): ssh db uptime' }]);
      expect(asked[0]!.offers, mode).toBeUndefined();
      expect(await run('ssh db uptime'), mode).toMatchObject({ allow: true, rule: 'looks' });
      expect(asked, mode).toHaveLength(1);
    }
    const no = lock('trust', { answer: false });
    expect((await no.run('ssh db reboot')).allow).toBe(false);
    expect((await no.run('ssh db uptime')).allow).toBe(false);
    expect(no.asked).toHaveLength(2);
    const reads = lock('read-only');
    expect(await reads.run('ssh db uptime')).toMatchObject({ allow: false, rule: 'read-only' });
    expect(reads.asked).toEqual([]);
  });

  test('what cannot be taken back is said with it, and a rule of theirs about the command answers', async () => {
    const { run, asked } = lock('ask');
    await run("ssh db 'rm -rf /srv/old'");
    expect(asked).toMatchObject([{ joins: ['db'], dangers: [{ kind: 'remote' }] }]);
    const ruled = lock('ask', { rules: [{ allow: 'run', command: 'ssh db uptime' }] });
    expect(await ruled.run('ssh db uptime')).toMatchObject({ allow: true, by: 'rule' });
    expect(ruled.asked).toEqual([]);
  });

  test('the same for what is entered there in a terminal', async () => {
    const line = saidFromHere('ssh web-1', 'df -h');
    const { type, asked } = lock('careful');
    expect(await type(line, { also: ['df -h'] })).toMatchObject({ allow: true, rule: 'looks' });
    expect(asked).toEqual([]);
    await type(saidFromHere('ssh web-1', 'systemctl restart worker'), { also: ['systemctl restart worker'] });
    expect(asked).toHaveLength(1);
    const other = lock('trust');
    await other.type(saidFromHere('ssh db', 'df -h'), { also: ['df -h'] });
    expect(other.asked).toMatchObject([{ joins: ['db'] }]);
    const opened = lock('trust');
    await opened.run('ssh db', { typed: true });
    expect(opened.asked).toMatchObject([{ joins: ['db'] }]);
  });

  test('hosts that are none of the person\'s servers are judged as before', async () => {
    const { run, asked } = lock('trust');
    expect(await run('ssh other reboot')).toMatchObject({ allow: true, rule: 'trust' });
    expect(asked).toEqual([]);
  });

  test('adding one, and joining one that is there, is put to the person in every mode that lets anything be done', async () => {
    for (const mode of ['careful', 'ask', 'trust', 'read-only'] as const) {
      const asked: string[] = [];
      const lock = lockOf({ places: placesFor({ project: real(mkdtempSync(join(tmpdir(), 'sccode-adds-'))), home: '/nowhere' }), confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, mode: () => mode, rules: () => [], ask: async ({ why, offers }) => (asked.push(`${why} ${String(offers?.length ?? 0)}`), { yes: true }) });
      const adds = await lock.check({ kind: 'server', how: 'adds', what: 'root@198.51.100.7' }, new AbortController().signal);
      const joins = await lock.check({ kind: 'server', how: 'joins', what: 'db (db.example)' }, new AbortController().signal);
      expect([adds.allow, joins.allow], mode).toEqual(mode === 'read-only' ? [false, false] : [true, true]);
      expect(asked, mode).toEqual(mode === 'read-only' ? [] : ['add a server and join this session to it: root@198.51.100.7 0', 'join this session to a server: db (db.example) 0']);
    }
  });
});
