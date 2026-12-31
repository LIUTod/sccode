import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { expect, test } from 'vitest';

import { until } from '../../limits.ts';
import { busyBetween, greetingOf, listeningIn, lookScript, mostOf, readLook } from './look.ts';

const STAT = (busy: number, idle: number): string => `cpu  ${String(busy)} 0 100 ${String(idle)} 50 0 10 0 0 0\ncpu0 1 0 1 1 1 0 1 0 0 0\ncpu1 1 0 1 1 1 0 1 0 0 0\nintr 12345 0 9\n`;
const MEMORY = 'MemTotal:       16000000 kB\nMemFree:         1000000 kB\nMemAvailable:    4000000 kB\nBuffers:          200000 kB\nCached:          2000000 kB\nSwapCached:            0 kB\n';
const NET = `Inter-|   Receive                                                |  Transmit
 face |bytes    packets errs drop fifo frame compressed multicast|bytes    packets errs drop fifo colls carrier compressed
    lo: 9999999 1 0 0 0 0 0 0 9999999 1 0 0 0 0 0 0
  eth0: 5000000 1 0 0 0 0 0 0 700000 1 0 0 0 0 0 0
docker0: 4000000 1 0 0 0 0 0 0 4000000 1 0 0 0 0 0 0
veth12ab@if4: 4000000 1 0 0 0 0 0 0 4000000 1 0 0 0 0 0 0
`;
const process_ = (pid: number, name: string, ticks: number, pages: number): string => `${String(pid)} (${name}) S 1 1 1 0 -1 4194560 100 0 0 0 ${String(ticks)} 5 0 0 20 0 1 0 100 1000000 ${String(pages)} 18446744073709551615 1 1 0 0\n`;

/** A folder that stands for `/proc`, and programs that stand for a server's own. */
function madeUpServer() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-look-'));
  const proc = join(root, 'proc');
  const bin = join(root, 'bin');
  for (const dir of [join(proc, 'net'), join(proc, '101'), join(proc, '102'), join(proc, '103'), bin]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(proc, 'stat'), STAT(1000, 8000));
  writeFileSync(join(proc, 'meminfo'), MEMORY);
  writeFileSync(join(proc, 'uptime'), '3628800.55 7000000.10\n');
  writeFileSync(join(proc, 'net/dev'), NET);
  writeFileSync(join(proc, '101/stat'), process_(101, 'node', 500, 100_000));
  writeFileSync(join(proc, '102/stat'), process_(102, 'node', 100, 50_000));
  writeFileSync(join(proc, '103/stat'), process_(103, 'my (odd) name', 1, 7));
  writeFileSync(join(root, 'release'), 'PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"\nNAME="Debian GNU/Linux"\nVERSION_ID="12"\n');
  const program = (name: string, text: string): void => writeFileSync(join(bin, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  program('df', `case "$*" in *l*) printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/vda1 100 60 40 60%% /\\n/dev/vdb 1000 840 60 94%% /data disk\\n/dev/loop3 10 10 0 100%% /snap/core\\ntmpfs 5 5 0 100%% /run\\n';; *) printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/vda1 100 60 40 60%% /\\n';; esac`);
  program('getconf', 'echo 4096');
  // Reads all of what it is given to read: were that the lines the script is sent, the next look would never come.
  program('docker', "cat >/dev/null; printf 'shop-api|Up 3 days (healthy)\\nqueue|Restarting (1) 5 seconds ago\\nweb|Up About an hour (unhealthy)\\nmigrate|Exited (0) 2 weeks ago\\n'");
  program(
    'systemctl',
    `case $1 in
list-units) printf 'nginx.service loaded active running A\\ncron.service loaded active running B\\nsystemd-logind.service loaded active running C\\nworker.service loaded failed failed D\\nsshd.service loaded failed failed E\\n';;
show) printf 'NRestarts=0\\nId=nginx.service\\nActiveState=active\\nSubState=running\\nActiveEnterTimestampMonotonic=28800000000\\n\\nNRestarts=0\\nId=cron.service\\nActiveState=active\\nSubState=running\\nActiveEnterTimestampMonotonic=1\\n\\nNRestarts=0\\nId=systemd-logind.service\\nActiveState=active\\nSubState=running\\nActiveEnterTimestampMonotonic=1\\n\\nNRestarts=3\\nId=worker.service\\nActiveState=failed\\nSubState=failed\\nActiveEnterTimestampMonotonic=0\\n\\nNRestarts=0\\nId=sshd.service\\nActiveState=failed\\nSubState=failed\\nActiveEnterTimestampMonotonic=0\\n';;
esac`,
  );
  return { root, proc, release: join(root, 'release'), env: { ...process.env, PATH: `${bin}${delimiter}${process.env['PATH'] ?? ''}`, SSH_CONNECTION: '192.0.2.1 50000 192.0.2.9 22' } };
}

const shells = process.platform === 'win32' ? [] : ['/bin/sh', '/bin/dash', '/bin/bash', '/bin/ksh'].filter((path) => existsSync(path));

/** The script at work in one of the shells: sent a line at a time, as the connection does. */
function atWork(shell: string, server: ReturnType<typeof madeUpServer> & { readonly panel?: string }) {
  const child = spawn(shell, [], { env: server.env, stdio: ['pipe', 'pipe', 'pipe'] });
  let said = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => (said += text));
  const ended = new Promise<number | null>((done) => child.once('close', done));
  const until = async (words: string): Promise<string[]> => {
    for (const limit = Date.now() + 10_000; !said.includes(words); await new Promise((wait) => setTimeout(wait, 5))) if (Date.now() > limit) throw new Error(`it only said:\n${said}`);
    const before = said.slice(0, said.indexOf(words));
    said = said.slice(said.indexOf(words) + words.length);
    return before.split('\n');
  };
  child.stdin.write(lookScript('m1', server.proc, server.release, server.panel ?? join(server.root, 'no-panel')));
  return { send: (words: string) => child.stdin.write(`${words}\n`), until, end: () => (child.stdin.end(), ended), rest: () => said };
}

test.each(shells)('%s reads how the server stands, once for each line it is sent, and ends with the connection', async (shell) => {
  const server = madeUpServer();
  const its = atWork(shell, server);
  await its.until('@m1 here\n');
  expect(greetingOf(await its.until('@m1 ready\n'))).toEqual({ system: 'Debian 12', ip: '192.0.2.9' });
  await new Promise((wait) => setTimeout(wait, 50));
  expect(its.rest(), 'it says nothing it was not asked for').toBe('');

  its.send('ps');
  await its.until('@m1 begin\n');
  const first = readLook(await its.until('@m1 end\n'))!;
  expect(first).toMatchObject({
    cores: 2,
    memory: { used: 12_000_000 * 1024, all: 16_000_000 * 1024 },
    disk: { used: 840 * 1024, all: 900 * 1024, at: '/data disk' },
    net: { down: 5_000_000, up: 700_000 },
    up: 3_628_800.55,
  });
  expect(first.programs!.get('node')).toEqual({ ticks: 610, memory: 150_000 * 4096 });
  expect(first.programs!.get('my (odd) name')).toEqual({ ticks: 6, memory: 7 * 4096 });
  expect(first.services).toEqual({
    others: 2,
    list: [
      { name: 'queue', kind: 'container', is: 'bad' },
      { name: 'worker', kind: 'service', is: 'bad', again: 3 },
      { name: 'sshd', kind: 'service', is: 'bad' },
      { name: 'web', kind: 'container', is: 'wait', up: 3_600 },
      { name: 'shop-api', kind: 'container', is: 'ok', up: 259_200 },
      { name: 'nginx', kind: 'service', is: 'ok', up: 3_600_001 },
    ],
  });
  expect(mostOf('memory', undefined, first)).toEqual({ name: 'node', of: 150_000 * 4096 });

  writeFileSync(join(server.proc, 'stat'), STAT(1300, 8100));
  writeFileSync(join(server.proc, '101/stat'), process_(101, 'node', 700, 100_000));
  its.send('p');
  await its.until('@m1 begin\n');
  const second = readLook(await its.until('@m1 end\n'))!;
  expect(second.services).toBeUndefined();
  expect(busyBetween(first, second)).toBeCloseTo(0.75);
  expect(mostOf('cpu', first, second)).toEqual({ name: 'node', of: 0.5 });
  expect(await its.end()).toBe(0);
});

test.each(shells)('%s: the ports its programs take connections at are read when they are asked for', async (shell) => {
  const server = madeUpServer();
  const row = (at: string, state: string): string => `   0: ${at} 00000000:0000 ${state} 00000000:00000000 00:00000000 00000000  1000        0 1 1 0 100 0 0 10 0\n`;
  const head = '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode\n';
  writeFileSync(join(server.proc, 'net/tcp'), `${head}${row('00000000:0BB8', '0A')}${row('0100007F:0CEA', '0A')}${row('0104000A:2328', '0A')}${row('0100007F:1F90', '01')}`);
  writeFileSync(join(server.proc, 'net/tcp6'), `${head}${row('00000000000000000000000000000000:0050', '0A')}`);
  // What another account runs has no name there.
  writeFileSync(join(server.root, 'bin/ss'), `#!/bin/sh
cat <<'END'
State  Recv-Q Send-Q Local Address:Port Peer Address:Port Process
LISTEN 0      511          0.0.0.0:3000      0.0.0.0:*     users:(("node",pid=101,fd=18))
LISTEN 0      128          0.0.0.0:22        0.0.0.0:*
LISTEN 0      80         127.0.0.1:3306      0.0.0.0:*
END
`, { mode: 0o755 });
  const its = atWork(shell, server);
  await its.until('@m1 ready\n');
  its.send('p');
  await its.until('@m1 begin\n');
  expect(readLook(await its.until('@m1 end\n'))!.listens).toBeUndefined();
  its.send('o');
  await its.until('@m1 begin\n');
  expect(readLook(await its.until('@m1 end\n'))!.listens).toEqual([{ port: 3000, by: 'node' }, { port: 80 }, { port: 3306 }]);
  expect(await its.end()).toBe(0);
});

test('where programs take connections, as each system says it', () => {
  const said = (...lines: string[]) => listeningIn(lines.map((line) => `listen ${line}`));
  // macOS: `lsof` for the account's own, `netstat` for all.
  expect(said('*:3000 node', '[::1]:5173 my\\x20app', '127.0.0.1:8080 java', '*.3000', '*.5432', '::1.5173', '192.0.2.9.9000', '*:5000 ControlCe', '*:49152 rapportd', '*.49152')).toEqual([
    { port: 3000, by: 'node' },
    { port: 5173, by: 'my app' },
    { port: 8080, by: 'java' },
    { port: 5432 },
  ]);
  // Windows: its web server is the system's own process.
  expect(said(':::3000 node', '0.0.0.0:80 System', '0.0.0.0:445 System', '0.0.0.0:49664 lsass', '0.0.0.0:3389 svchost', '192.0.2.9:139 System', '127.0.0.1:1433 sqlservr')).toEqual([
    { port: 1433, by: 'sqlservr' },
    { port: 3000, by: 'node' },
    { port: 80 },
  ]);
  expect(said('[::]:50000', '0.0.0.0:50001 java', '0000000000000000FFFF00000100007F:0BB8', '00000000000000000000000001000000:0BB9', 'words', '*:0 x')).toEqual([{ port: 50_001, by: 'java' }, { port: 3000 }, { port: 3001 }]);
});

/** `timeout` as on Linux: a program is ended after its time, and that is told by 124. */
const ENDED = `limit=$1; shift; "$@" & its=$!; ( sleep 3; kill $its 2>/dev/null ) >/dev/null & wait $its; code=$?; [ $code = 143 ] && code=124; exit $code`;
test.each(shells)('%s: a service manager that gives no answer holds up nothing else', async (shell) => {
  const server = madeUpServer();
  const program = (name: string, text: string): void => writeFileSync(join(server.root, 'bin', name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  program('docker', 'exec sleep 60');
  program('timeout', ENDED);
  const its = atWork(shell, server);
  await its.until('@m1 ready\n');
  its.send('s');
  await its.until('@m1 begin\n');
  const look = readLook(await its.until('@m1 end\n'));
  expect(look).toMatchObject({ cores: 2 });
  // Which of them there are is not known now, not even that one has gone.
  expect(look!.services).toBeUndefined();
  program('docker', "printf 'shop-api|Up 3 days\\n'");
  its.send('s');
  await its.until('@m1 begin\n');
  expect(readLook(await its.until('@m1 end\n'))!.services!.list).toContainEqual({ name: 'shop-api', kind: 'container', is: 'ok', up: 259_200 });
  await its.end();
});

test.each(shells)('%s: what can only be read and has no room is full as it was made, and no disk to watch', async (shell) => {
  const server = madeUpServer();
  const disk = async (df: readonly string[], mounts: readonly string[]) => {
    writeFileSync(join(server.root, 'bin/df'), `#!/bin/sh\nprintf '%s\\n' ${df.map((one) => `'${one}'`).join(' ')}\n`, { mode: 0o755 });
    writeFileSync(join(server.proc, 'mounts'), `${mounts.join('\n')}\n`);
    const its = atWork(shell, server);
    await its.until('@m1 ready\n');
    its.send('');
    await its.until('@m1 begin\n');
    const look = readLook(await its.until('@m1 end\n'));
    await its.end();
    return look?.disk;
  };
  const [root, data] = ['/dev/vda1 100 60 40 60% /', '/dev/vdb 100 100 0 100% /data'];
  const [cd, rom] = ['/dev/sr0 700 700 0 100% /mnt/install disc', '/dev/root 9 9 0 100% /rom'];
  const mounted = ['/dev/vda1 / ext4 rw,relatime 0 0', '/dev/sr0 /mnt/install\\040disc iso9660 ro,relatime 0 0', '/dev/root /rom squashfs ro 0 0'];
  expect(await disk([root, cd, rom], mounted)).toMatchObject({ at: '/' });
  // One that can be written is full, and one that can only be read has room: both count.
  expect(await disk([root, cd, data], [...mounted, '/dev/vdb /data ext4 rw,nodev 0 0'])).toMatchObject({ at: '/data' });
  // Made read-only by the system for an error of the disk, and full.
  expect(await disk([root, data], [...mounted, '/dev/vdb /data ext4 ro,nodev 0 0'])).toMatchObject({ at: '/data' });
  expect(await disk([root, '/dev/vdc 100 90 10 90% /old'], [...mounted, '/dev/vdc /old ext4 ro,nodev 0 0'])).toMatchObject({ at: '/old' });
  // Nothing else is there: it is told as it is, rather than nothing at all.
  expect(await disk(['/dev/sr0 700 700 0 100% /'], ['/dev/sr0 / iso9660 ro 0 0'])).toMatchObject({ at: '/' });
});

test.each(shells)('%s tells what a hosting panel runs by the process files it keeps, not by the list of the system', async (shell) => {
  const server = madeUpServer();
  const panel = join(server.root, 'www');
  const runs = (file: string, pid: number, name?: string): void => {
    mkdirSync(join(panel, file, '..'), { recursive: true });
    writeFileSync(join(panel, file), `${String(pid)}\n`);
    if (name === undefined) return;
    mkdirSync(join(server.proc, String(pid)), { recursive: true });
    writeFileSync(join(server.proc, String(pid), 'comm'), `${name}\n`);
  };
  runs('panel/logs/panel.pid', 201, 'BT-Panel');
  runs('nginx/logs/nginx.pid', 202, 'nginx');
  // One file is of a name the server had before.
  runs('data/old-name.pid', 9_001);
  runs('data/web-1.pid', 203, 'mysqld');
  runs('php/74/var/run/php-fpm.pid', 204, 'php-fpm');
  // Ended by itself: its number is no process now, or another's.
  runs('php/81/var/run/php-fpm.pid', 9_002);
  runs('redis/redis.pid', 205, 'node');
  const its = atWork(shell, { ...server, panel });
  await its.until('@m1 ready\n');
  its.send('s');
  await its.until('@m1 begin\n');
  const { list } = readLook(await its.until('@m1 end\n'))!.services!;
  const of = (names: RegExp) => list.filter(({ name }) => names.test(name)).map(({ name, is }) => `${name} ${is}`).sort();
  expect(of(/^(?:bt|nginx|mysqld|redis|php.*|httpd|memcached)$/)).toEqual(['bt ok', 'mysqld ok', 'nginx ok', 'php-fpm-74 ok', 'php-fpm-81 bad', 'redis bad']);
  expect(of(/^worker$/), 'and the system\'s own as before').toEqual(['worker bad']);
  await its.end();
});

/** One whose `uname` says another name, and that has no `/proc`. */
const another = (name: string): ReturnType<typeof madeUpServer> => {
  const server = madeUpServer();
  writeFileSync(join(server.root, 'bin/uname'), `#!/bin/sh\n[ "$1" = -r ] && echo 14.2-RELEASE || echo ${name}\n`, { mode: 0o755 });
  return { ...server, proc: join(server.root, 'nowhere') };
};
test.each(shells)('%s: a system not known here says what it is, and is there all the same', async (shell) => {
  const its = atWork(shell, another('FreeBSD'));
  expect(greetingOf(await its.until('@m1 ready\n'))).toEqual({ system: 'FreeBSD 14.2-RELEASE', ip: '192.0.2.9', unread: { why: 'system', said: '' } });
  for (let n = 0; n < 2; n += 1) {
    its.send('ps');
    await its.until('@m1 begin\n');
    expect(await its.until('@m1 end\n')).toEqual(['']);
  }
  expect(await its.end()).toBe(0);
});
test.each(shells)('%s: a shell that was brought to Windows says so, and is not taken for a Linux by what it has under /proc', async (shell) => {
  const server = madeUpServer();
  const its = atWork(shell, { ...another('MINGW64_NT-10.0-20348'), proc: server.proc });
  expect(await its.until('@m1 windows\n')).toEqual(['']);
  expect(await its.end()).toBe(0);
});

const MAC: Readonly<Record<string, string>> = {
  uname: 'echo Darwin',
  sw_vers: 'echo 15.7',
  sysctl: "case $2 in hw.ncpu) echo 4;; hw.memsize) echo 17179869184;; kern.boottime) echo \"{ sec = $(($(date +%s) - 86400)), usec = 5 } Tue Dec 29 10:00:00 2026\";; esac",
  iostat: "printf '      cpu    load average\\n us sy id   1m   5m   15m\\n  9  9 82  1.0 1.0 1.0\\n 20  5 75  1.0 1.0 1.0\\n'",
  vm_stat: "printf 'Mach Virtual Memory Statistics: (page size of 16384 bytes)\\nPages free:                 100000.\\nPages active:               300000.\\nPages purgeable:              24288.\\nFile-backed pages:          137856.\\n'",
  netstat: "printf 'Name       Mtu   Network       Address            Ipkts Ierrs     Ibytes    Opkts Oerrs     Obytes  Coll\\nlo0        16384 <Link#1>                           5     0    7777777       5     0    7777777     0\\nen0        1500  <Link#11>   aa:bb:cc:dd:ee:ff     10     0    5000000       9     0     700000     0\\nen0        1500  192.168.1     192.168.1.8       10     -    5000000       9     -     700000     -\\nutun4*     1380  <Link#20>                          3     0    4000000       2     0    4000000     0\\n'",
  df: "printf 'Filesystem 1024-blocks Used Available Capacity Mounted on\\n/dev/disk3s1s1 1000 260 100 73%% /\\n/dev/disk3s6 1000 900 100 90%% /System/Volumes/VM\\n/dev/disk3s5 1000 700 100 88%% /System/Volumes/Data\\n/dev/disk5s1 50 50 0 100%% /Volumes/An installer\\n/dev/disk6s1 1000 100 900 10%% /Volumes/Backup\\n'",
  mount: "printf '/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)\\n/dev/disk5s1 on /Volumes/An installer (hfs, local, nodev, nosuid, read-only)\\n/dev/disk6s1 on /Volumes/Backup (apfs, local)\\n'",
  ps: "printf '  1:02.50 2048 /usr/local/bin/node\\n  0:07.50 1024 /opt/my tool/node\\n 01:00:00 512 /Applications/An App.app/Contents/MacOS/An App\\n'",
  launchctl: `case "$2" in
system) printf 'system = {\\n\\ttype = system\\n\\tservices = {\\n\\t\\t     310      - \\tcom.apple.logd\\n\\t\\t     512      - \\torg.nginx.nginx\\n\\t\\t       0      1 \\tcom.shop.worker\\n\\t\\t       0     78 \\tcom.shop.once\\n\\t\\t       0      0 \\tcom.shop.rests\\n\\t}\\n\\n\\tunmanaged processes = {\\n\\t\\t 9 9 com.shop.no\\n\\t}\\n}\\n';;
system/com.shop.worker) printf 'system/com.shop.worker = {\\n\\tstate = not running\\n\\tproperties = keepalive | runatload\\n}\\n';;
system/*) printf 'x = {\\n\\tproperties = runatload\\n}\\n';;
*) echo 'Could not find domain' >&2; exit 113;;
esac`,
};
test.each(shells)('%s reads a Mac by its own programs', async (shell) => {
  const server = { ...madeUpServer(), proc: '/nowhere' };
  for (const [name, text] of Object.entries(MAC)) writeFileSync(join(server.root, 'bin', name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  const its = atWork(shell, server);
  expect(greetingOf(await its.until('@m1 ready\n'))).toEqual({ system: 'macOS 15.7', ip: '192.0.2.9' });
  const looks = [];
  for (const wanted of ['ps', '']) {
    if (looks.length > 0) await new Promise((wait) => setTimeout(wait, 1100));
    its.send(`${wanted}.`);
    await its.until('@m1 begin\n');
    looks.push(readLook(await its.until('@m1 end\n'))!);
  }
  const [first, second] = looks as [NonNullable<ReturnType<typeof readLook>>, NonNullable<ReturnType<typeof readLook>>];
  expect(first).toMatchObject({ cores: 4, memory: { used: 17179869184 - 262144 * 16384, all: 17179869184 }, disk: { used: 700 * 1024, all: 800 * 1024, at: '/' }, net: { down: 5_000_000, up: 700_000 } });
  expect(Math.abs(first.up - 86_400)).toBeLessThan(10);
  expect(first.programs!.get('node')).toEqual({ ticks: 7000, memory: 3072 * 1024 });
  expect(first.programs!.get('An App')).toEqual({ ticks: 360_000, memory: 512 * 1024 });
  expect(first.services!.list.filter(({ kind }) => kind === 'service')).toEqual([{ name: 'com.shop.worker', kind: 'service', is: 'bad' }, { name: 'org.nginx.nginx', kind: 'service', is: 'ok' }]);
  expect(first.services!.list.some(({ kind }) => kind === 'container')).toBe(true);
  expect(busyBetween(first, second)).toBeCloseTo(0.25);
  await its.end();
});

test.each(shells)('%s: on a Mac what can only be read is no disk to watch, though a little of it is left', async (shell) => {
  const server = { ...madeUpServer(), proc: '/nowhere' };
  const disk = async (df: readonly string[], mounts: readonly string[]) => {
    const say = (lines: readonly string[]): string => `printf '%s\\n' ${lines.map((one) => `'${one}'`).join(' ')}`;
    for (const [name, text] of Object.entries({ ...MAC, df: say(df), mount: say(mounts) })) writeFileSync(join(server.root, 'bin', name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
    const its = atWork(shell, server);
    await its.until('@m1 ready\n');
    its.send('.');
    await its.until('@m1 begin\n');
    const look = readLook(await its.until('@m1 end\n'));
    await its.end();
    return look?.disk;
  };
  // The system's own ground can only be read as well, and stands for the disk with what is written beside it.
  const [system, data] = ['/dev/disk3s1s1 1000 20 300 7% /', '/dev/disk3s5 1000 600 300 67% /System/Volumes/Data'];
  const mounted = ['/dev/disk3s1s1 on / (apfs, sealed, local, read-only, journaled)', '/dev/disk3s5 on /System/Volumes/Data (apfs, local, journaled, nobrowse, protect, root data)'];
  const [phone, tools] = ['/dev/disk5s1 1000 975 25 98% /Library/Developer/CoreSimulator/Volumes/iOS_23F77', '/dev/disk7s1 900 880 20 98% /private/var/run/com.apple.security.cryptexd/mnt/Tools-v17'];
  const images = ['/dev/disk5s1 on /Library/Developer/CoreSimulator/Volumes/iOS_23F77 (apfs, sealed, local, nodev, nosuid, read-only, journaled, noowners, noatime, nobrowse)', '/dev/disk7s1 on /private/var/run/com.apple.security.cryptexd/mnt/Tools-v17 (apfs, sealed, local, nodev, nosuid, read-only, journaled, noowners, noatime, nobrowse)'];
  expect(await disk([system, data, phone, tools], [...mounted, ...images])).toMatchObject({ at: '/' });
  // One that can be written, and is as full, counts.
  expect(await disk([system, data, phone, '/dev/disk9s1 1000 975 25 98% /Volumes/Work'], [...mounted, ...images, '/dev/disk9s1 on /Volumes/Work (apfs, local, nodev, nosuid, journaled, noowners)'])).toMatchObject({ at: '/Volumes/Work' });
});

test.each(shells)('%s: the service manager of a Mac that gives no answer holds up nothing else', async (shell) => {
  const server = { ...madeUpServer(), proc: '/nowhere' };
  for (const [name, text] of Object.entries({ ...MAC, launchctl: 'exec sleep 60', timeout: ENDED })) writeFileSync(join(server.root, 'bin', name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  const its = atWork(shell, server);
  await its.until('@m1 ready\n');
  its.send('s.');
  await its.until('@m1 begin\n');
  const look = readLook(await its.until('@m1 end\n'));
  expect(look).toMatchObject({ cores: 4 });
  expect(look!.services).toBeUndefined();
  await its.end();
});

// By the programs it really has, as a server of that system is read.
test.runIf(process.platform === 'linux' || process.platform === 'darwin')('this computer is read by its own programs', async () => {
  const child = spawn('sh', [], { env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: process.env['HOME'], SSH_CONNECTION: '192.0.2.1 50000 192.0.2.9 22' }, stdio: ['pipe', 'pipe', 'pipe'] });
  let said = '';
  child.stdout.setEncoding('utf8').on('data', (text: string) => (said += text));
  child.stdin.write(lookScript('m1'));
  // Asked for once it says that it is there, as sccode does: a shell may read on in what it is sent, and take a line that comes sooner for its own.
  await until(() => said.includes('@m1 ready\n'));
  const looks: ReturnType<typeof readLook>[] = [];
  for (const wanted of ['', 's', 'p', 'o']) {
    child.stdin.write(`${wanted}.\n`);
    const from = Date.now();
    while (!said.includes('@m1 end\n')) {
      if (Date.now() - from > 20_000) {
        const works = spawnSync('ps', ['-A', '-o', 'pid=,ppid=,etime=,command='], { encoding: 'utf8' }).stdout;
        throw new Error(`no answer to "${wanted}" in ${String(Date.now() - from)} ms:\n${said}\n${works.split('\n').filter((line) => /launchctl|iostat|vm_stat|netstat|sysctl|\bdf\b|mount|lsof|docker|systemctl|perl|awk/.test(line)).join('\n').slice(0, 4_000)}`);
      }
      await new Promise((wait) => setTimeout(wait, 20));
    }
    const [before, after] = [said.slice(0, said.indexOf('@m1 end\n')), said.slice(said.indexOf('@m1 end\n') + 8)];
    looks.push(readLook(before.slice(before.indexOf('@m1 begin\n') + 10).split('\n')));
    expect(looks.at(-1), `"${wanted}": ${before}`).toBeDefined();
    said = after;
  }
  child.stdin.end();
  // Where a sandbox keeps a list of what runs from it there is none.
  if (process.platform === 'linux' || spawnSync('ps', ['-A']).status === 0) expect(looks[2]!.programs!.size).toBeGreaterThan(3);
  expect(looks[3]!.listens).toBeDefined();
  expect(looks[0]!.memory.used).toBeGreaterThan(0);
});

test('what a server that runs Windows says is read as that', () => {
  const said = (lines: string) => greetingOf(lines.split('\n'));
  expect(said('caption Microsoft Windows Server 2022 Datacenter\nshell cmd.exe\nip 192.0.2.1 50000 192.0.2.9 22')).toEqual({ system: 'Windows Server 2022', shell: 'cmd', ip: '192.0.2.9' });
  expect(said('caption Microsoft Windows 11 专业版\nshell powershell.exe').system).toBe('Windows 11');
  expect(said('caption Microsoft® Windows Server® 2008 R2 Standard').system).toBe('Windows Server 2008 R2');
  expect(said('unread Access is denied.\ncaption ')).toEqual({ system: 'Windows', unread: { why: 'rights', said: 'Access is denied.' } });

  const look = (idle: number, all: number): string[] => `cores 4\ncpu ${String(all - idle)} 0 0 ${String(idle)}\nMemTotal: 1000 kB\nMemAvailable: 250 kB\nup 60\ndisk 700 300 C:\ndisk 100 900 D:\nnic 500 60 1 Intel(R) Ethernet\nnic 500 60 1 Hyper-V Virtual Ethernet Adapter\nps 90\t4096\tnode\npage 1\nservices\nsvc ok 60 1 nginx\nsvc ok 60 0 Dhcp\nsvc ok 60 0 W3SVC\nsvc ok 60 1 VMTools\nsvc bad - 0 Spooler\nsvc bad - 1 shop worker\ncontainers\nweb|Up 3 days`.split('\n');
  const [first, second] = [readLook(look(1000, 2000))!, readLook(look(1750, 3000))!];
  expect(first).toMatchObject({ cores: 4, memory: { used: 750 * 1024, all: 1000 * 1024 }, disk: { used: 700, all: 1000, at: 'C:' }, net: { down: 500, up: 60 } });
  expect(first.services).toEqual({
    others: 2,
    list: [
      { name: 'Spooler', kind: 'service', is: 'bad' },
      { name: 'shop worker', kind: 'service', is: 'bad' },
      { name: 'web', kind: 'container', is: 'ok', up: 259_200 },
      { name: 'nginx', kind: 'service', is: 'ok', up: 60 },
      { name: 'W3SVC', kind: 'service', is: 'ok', up: 60 },
    ],
  });
  expect(busyBetween(first, second)).toBeCloseTo(0.25);
  // Two clocks: at rest it may come to a little less than nothing, and that is nothing. Much less is another start.
  expect(busyBetween(first, readLook(look(2005, 3000))!)).toBe(0);
  expect(busyBetween(first, readLook(look(2500, 3000))!)).toBeUndefined();
  // Every card it has belongs to the network of its guests: the one that leads out counts.
  const host = readLook(look(0, 10).map((line) => line.replace('Intel(R) Ethernet', 'Hyper-V Virtual Ethernet Adapter #2').replace(/^nic 500 60 1 Hyper-V Virtual Ethernet Adapter$/, 'nic 9 9 0 Hyper-V Virtual Ethernet Adapter')));
  expect(host!.net).toEqual({ down: 500, up: 60 });
});

test('what goes through an interface of its own and then through the card is counted once', () => {
  const its = (names: readonly string[]): string => names.map((name) => `${name}: 1000 1 0 0 0 0 0 0 100 1 0 0 0 0 0 0`).join('\n');
  const read = (...names: string[]): number => readLook(`${STAT(1, 1)}${MEMORY}up 5 5\nroot /dev/root 100 90 0 100% /\n${its(names)}`.split('\n'))!.net.down;
  // Two cards as one, with a network of its own on it; a host of virtual machines; tunnels.
  expect(read('eno1', 'eno2', 'bond0', 'bond0.100')).toBe(2000);
  expect(read('enp3s0', 'vmbr0', 'tap101i0', 'fwbr101i0', 'fwln101i0', 'fwpr101p0', 'br0')).toBe(1000);
  expect(read('ens3', 'wg0', 'tun0', 'tailscale0', 'zt7nnig26', 'ppp0', 'podman0', 'lxcbr0')).toBe(1000);
  for (const card of ['eth0', 'ens160', 'enp0s31f6', 'enx0c37965f8a0a', 'em1', 'p1p1', 'wlan0', 'wlp2s0', 'venet0', 'ib0', 'end0']) expect(read(card), card).toBe(1000);
});

test('what is not whole is no reading, and an old kernel, a disk and a clock are read as they are', () => {
  const lines = (text: string): string[] => text.split('\n');
  const disk = 'root /dev/root 100 90 0 100% /';
  expect(readLook(lines(`${STAT(1, 1)}${MEMORY}up 5 5\n`))).toBeUndefined();
  expect(readLook(lines(`${MEMORY}up 5 5\n${disk}`))).toBeUndefined();
  const old = readLook(lines(`${STAT(1, 1)}${MEMORY.replace(/^MemAvailable.*\n/m, '')}up 5 5\n${disk}`))!;
  expect(old.memory.used).toBe((16_000_000 - 3_200_000) * 1024);
  // Full for everyone but root, though a tenth of it is left.
  expect(old.disk).toEqual({ used: 90 * 1024, all: 90 * 1024, at: '/' });
  // Started again meanwhile: its clock begins anew.
  const after = readLook(lines(`cpu 5 0 5 5 0 0 0 0\n${MEMORY}up 1 1\n${disk}`))!;
  expect(busyBetween(old, after)).toBeUndefined();
  expect(greetingOf(['NAME=Alpine Linux', 'VERSION_ID=3.20.1', 'ip '])).toEqual({ system: 'Alpine 3.20.1' });
  expect(greetingOf([])).toEqual({ system: 'Linux' });
});
