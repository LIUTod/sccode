import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';

import { expect, test } from 'vitest';

import { busyBetween, greetingOf, lookScript, mostOf, readLook } from './look.ts';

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
function atWork(shell: string, server: ReturnType<typeof madeUpServer>) {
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
  child.stdin.write(lookScript('m1', server.proc, server.release));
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

test.each(shells)('%s: a service manager that gives no answer holds up nothing else', async (shell) => {
  const server = madeUpServer();
  const program = (name: string, text: string): void => writeFileSync(join(server.root, 'bin', name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  program('docker', 'exec sleep 60');
  // As on Linux: a program is ended after its time, and that is told by 124.
  program('timeout', `limit=$1; shift; "$@" & its=$!; ( sleep 3; kill $its 2>/dev/null ) >/dev/null & wait $its; code=$?; [ $code = 143 ] && code=124; exit $code`);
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

test.skipIf(shells.length === 0)('a machine that is no Linux says what it is, and nothing else', () => {
  const server = madeUpServer();
  const said = execFileSync('/bin/sh', { input: lookScript('m1', join(server.root, 'nowhere')), env: server.env, encoding: 'utf8' });
  expect(said).toMatch(/^@m1 other \w+\n$/);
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
