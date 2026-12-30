/** The browser's network for a project on a server: what lies there goes there, the rest from here, and what came to nothing is told as a browser tells it. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { connect, createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { until } from '../../limits.ts';
import { networkHere } from '../servers/testing.ts';
import { openPassage, thereAs, type Passage } from './passage.ts';
import { notThrough, portsOf, type Ports } from './ports.ts';

const folder = mkdtempSync(join(tmpdir(), 'sccode-passage-'));
const ends: (() => void)[] = [];
afterAll(() => {
  for (const end of ends) end();
  rmSync(folder, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
let count = 0;
const place = (): string => ((count += 1), process.platform === 'win32' ? `\\\\.\\pipe\\sccode-passage-${String(process.pid)}-${String(count)}` : join(folder, `s${String(count)}`));
const inNetwork = await networkHere();

/** Something that takes connections and answers each line with its own name before it. */
async function answers(name: string, at: string | number = place()): Promise<{ readonly at: string; readonly port: number; readonly server: Server }> {
  const server = createServer((socket) => {
    socket.on('error', () => undefined);
    socket.on('data', (chunk) => (String(chunk) === 'bye' ? socket.end('bye') : socket.write(`${name}: ${String(chunk)}`)));
  });
  await new Promise<void>((done) => (typeof at === 'number' ? server.listen(at, '127.0.0.1', done) : server.listen(at, done)));
  ends.push(() => server.close());
  const its = server.address();
  return { at: String(at), port: typeof its === 'object' && its !== null ? its.port : 0, server };
}

/** ssh, stood for by a program that joins `-W` to a socket here, or says what ssh says. */
function portsWith(those: Readonly<Record<string, string | { readonly says: string }>>, said = { asked: [] as string[], looks: '' }): Ports {
  const program = join(folder, `ssh${String((count += 1))}.mjs`);
  writeFileSync(
    program,
    `import { connect } from 'node:net';
const to = ${JSON.stringify(those)}[process.argv[2]] ?? { says: 'channel 0: open failed: connect failed: Connection refused\\nstdio forwarding failed' };
if (typeof to === 'object') { process.stderr.write(to.says + '\\n'); process.exitCode = 255; } else {
  const its = connect(to);
  process.stdin.pipe(its); its.pipe(process.stdout);
  its.on('close', () => process.exit(0));
}`,
  );
  return portsOf(
    async (before) => (said.asked.push(before.join(' ')), { argv: [process.execPath, program, before[1]!], env: process.env, done: () => undefined }),
    async () => ({ out: Buffer.from(said.looks) }),
  );
}

/** As a browser asks a SOCKS proxy: a name, or an address in bytes. `code`: what it was answered. */
async function through({ address }: Passage, host: string | readonly number[], port: number): Promise<{ readonly code: number; readonly socket: Socket; readonly heard: () => string; readonly ended: () => boolean }> {
  const socket = address.startsWith('socks5:') ? connect(Number(new URL(address).port), '127.0.0.1') : connect(address);
  ends.push(() => socket.destroy());
  let all = Buffer.alloc(0);
  let over = false;
  socket.on('data', (chunk: Buffer) => (all = Buffer.concat([all, chunk])));
  socket.on('error', () => undefined);
  socket.on('close', () => (over = true));
  // In pieces, as it may arrive.
  socket.write(Buffer.from([5]));
  await new Promise((done) => setTimeout(done, 5));
  socket.write(Buffer.from([1, 0]));
  await until(async () => all.length >= 2);
  const name = typeof host === 'string' ? Buffer.from([3, host.length, ...Buffer.from(host)]) : Buffer.from([host.length === 4 ? 1 : 4, ...host]);
  socket.write(Buffer.concat([Buffer.from([5, 1, 0]), name, Buffer.from([port >> 8, port & 255])]));
  await until(async () => all.length >= 12 || over);
  return { code: all[3] ?? -1, socket, heard: () => all.subarray(12).toString('utf8'), ended: () => over };
}

const open = async (ports: Ports, more: Partial<Parameters<typeof openPassage>[0]> = {}): Promise<Passage> => {
  const passage = await openPassage({ server: 'web-1', ports, names: () => ['web-1', '10.0.4.33'], wayOut: () => undefined, at: place(), ...more });
  ends.push(() => passage.close());
  return passage;
};

const FORBIDDEN = 'the ssh service of web-1 lets nobody through to its ports (AllowTcpForwarding in its sshd_config)';
describe('what lies on the server', () => {
  it('is what names itself, by whatever name, and the server by its own', () => {
    const names = ['Web-1', '10.0.4.33', 'fd00::1'];
    expect(['localhost', 'LOCALHOST', 'shop.localhost', '0.0.0.0', '127.0.0.1', '127.0.1.1', '[::1]', 'web-1', '10.0.4.33', '[fd00::1]'].map((host) => thereAs(host, names))).toEqual([
      'localhost',
      'localhost',
      'localhost',
      'localhost',
      '127.0.0.1',
      '127.0.1.1',
      '::1',
      'localhost',
      '10.0.4.33',
      'fd00::1',
    ]);
    expect(['example.com', 'localhost.example.com', '10.0.4.34', '1270.0.0.1', 'web-10'].map((host) => thereAs(host, names))).toEqual([undefined, undefined, undefined, undefined, undefined]);
  });

  it('is joined to its port there, both ways, and ends with it', async () => {
    const shop = await answers('shop');
    const said = { asked: [] as string[], looks: '' };
    const passage = await open(portsWith({ 'localhost:3000': shop.at, '[::1]:3000': shop.at, '127.0.0.1:3000': shop.at }, said));
    for (const host of ['localhost', [127, 0, 0, 1], [...Array.from({ length: 15 }, () => 0), 1]]) {
      const one = await through(passage, host, 3000);
      expect(one.code).toBe(0);
      one.socket.write('hello');
      await until(async () => one.heard() === 'shop: hello');
      one.socket.write('bye');
      await until(async () => one.ended());
      expect(one.heard()).toBe('shop: hellobye');
    }
    expect(said.asked).toEqual(['-W localhost:3000', '-W 127.0.0.1:3000', '-W [::1]:3000']);
    expect(passage.meant('http://localhost:3000/', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_EMPTY_RESPONSE');
    expect(await passage.whyNot('http://localhost:3000/', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_EMPTY_RESPONSE');
  });

  it('where nothing listens it is refused, as a browser says it; where ssh lets nobody through, that is said', async () => {
    const said = { asked: [] as string[], looks: '' };
    const passage = await open(portsWith({ 'localhost:4000': { says: 'channel 0: open failed: administratively prohibited: open failed\nstdio forwarding failed' }, 'localhost:5000': { says: 'Stdio forwarding request failed: Session open refused by peer' }, 'localhost:6000': { says: 'ssh: connect to host web-1 port 22: Connection refused' } }, said));
    const ended = async (port: number): Promise<void> => {
      const one = await through(passage, 'localhost', port);
      await until(async () => one.ended());
    };
    await ended(3000);
    expect(passage.meant('http://localhost:3000/a?b', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_CONNECTION_REFUSED');
    expect(passage.meant('ws://localhost:3000/', 'net::ERR_CONNECTION_CLOSED')).toBe('net::ERR_CONNECTION_REFUSED');
    expect(passage.meant('http://localhost:3000/', 'net::ERR_ABORTED')).toBe('net::ERR_ABORTED');
    expect(passage.meant('http://localhost:3001/', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_EMPTY_RESPONSE');
    expect(await passage.whyNot('http://localhost:3000/', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_CONNECTION_REFUSED');
    await ended(4000);
    expect(await passage.whyNot('http://localhost:4000/', 'net::ERR_EMPTY_RESPONSE')).toBe(FORBIDDEN);
    // Through a shared connection ssh does not say which: the server is asked whether something listens.
    await ended(5000);
    expect(await passage.whyNot('http://localhost:5000/', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_CONNECTION_REFUSED');
    said.looks = 'yes\n';
    expect(await passage.whyNot('http://localhost:5000/', 'net::ERR_EMPTY_RESPONSE')).toBe(FORBIDDEN);
    await ended(6000);
    expect(passage.meant('http://localhost:6000/', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_EMPTY_RESPONSE');
    expect(await passage.whyNot('http://localhost:6000/', 'net::ERR_EMPTY_RESPONSE')).toBe('web-1 is not reached: ssh: connect to host web-1 port 22: Connection refused');
  });

  it('where each connection signs in for itself, no more come at once than the server lets in', async () => {
    const page = await answers('page');
    const door = mkdtempSync(join(folder, 'door-'));
    const program = join(folder, 'busy.mjs');
    // As sshd does: one that comes while ten others have not signed in yet is dropped.
    writeFileSync(
      program,
      `import { connect } from 'node:net';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
const mine = ${JSON.stringify(door)} + '/' + process.pid;
if (readdirSync(${JSON.stringify(door)}).length >= 10) { process.stderr.write('Connection reset by 203.0.113.12 port 22\\n'); process.exit(255); }
writeFileSync(mine, '');
setTimeout(() => {
  rmSync(mine);
  const its = connect(${JSON.stringify(page.at)});
  process.stdin.pipe(its); its.pipe(process.stdout);
  its.on('close', () => process.exit(0));
}, 400);`,
    );
    const passage = await open(portsOf(async () => ({ argv: [process.execPath, program], env: process.env, done: () => undefined, alone: true }), async () => ({ out: Buffer.from('') })));
    const those = await Promise.all(Array.from({ length: 24 }, () => through(passage, 'localhost', 3000)));
    for (const [n, { socket }] of those.entries()) socket.write(String(n));
    await until(() => those.every(({ heard, ended }) => heard() !== '' || ended()));
    expect(those.map(({ heard }) => heard())).toEqual(those.map((_, n) => `page: ${String(n)}`));
  });

  it('a server that is not reached is told of, and one that is again is no longer', async () => {
    const shop = await answers('shop');
    let away = true;
    const passage = await open(portsOf(async (before) => (away ? Promise.reject(new Error('it does not answer')) : { argv: [process.execPath, '-e', `const its = require('net').connect(${JSON.stringify(shop.at)}); process.stdin.pipe(its); its.pipe(process.stdout)`, before[1]!], env: process.env, done: () => undefined }), async () => ({ out: Buffer.alloc(0) })));
    const one = await through(passage, 'localhost', 3000);
    await until(async () => one.ended());
    expect(await passage.whyNot('http://localhost:3000/', 'net::ERR_EMPTY_RESPONSE')).toBe('web-1 is not reached: it does not answer');
    away = false;
    const two = await through(passage, 'localhost', 3000);
    two.socket.write('hello');
    await until(async () => two.heard() === 'shop: hello');
    expect(await passage.whyNot('http://localhost:3000/', 'net::ERR_EMPTY_RESPONSE')).toBe('net::ERR_EMPTY_RESPONSE');
  });
  it('what ssh says, sorted', () => {
    expect(notThrough('channel 2: open failed: connect failed: Connection refused')).toBe('refused');
    expect(notThrough('channel 2: open failed: administratively prohibited: open failed')).toBe('forbidden');
    expect(notThrough('Stdio forwarding request failed: Session open refused by peer')).toBe('either');
    expect(notThrough('Warning: Permanently added')).toBeUndefined();
  });
});

describe.skipIf(!inNetwork)('every other address', () => {
  it('goes from this computer; what fails is told as a browser tells it', async () => {
    const site = await answers('site', 0);
    const passage = await open(portsWith({}), { names: () => [], wayOut: () => undefined });
    expect((await through(passage, 'site.invalid', site.port)).code).toBe(4);
    expect(passage.meant(`http://site.invalid:${String(site.port)}/`, 'net::ERR_SOCKS_CONNECTION_FAILED')).toBe('net::ERR_NAME_NOT_RESOLVED');
  });

  it('through the proxy it uses, with its name and word; one that is not there, or says no, is said', async () => {
    const heads: string[] = [];
    const proxy = createServer((socket) => {
      socket.on('error', () => undefined);
      socket.once('data', (chunk) => {
        heads.push(String(chunk));
        if (String(chunk).includes('CONNECT no.example')) return void socket.end('HTTP/1.1 403 Forbidden\r\n\r\n');
        // Its answer and the first words of the other side in one piece.
        socket.write('HTTP/1.1 200 Connection established\r\nVia: test\r\n\r\nwelcome ');
        socket.on('data', (more) => socket.write(`site: ${String(more)}`));
      });
    });
    await new Promise<void>((done) => proxy.listen(0, '127.0.0.1', done));
    ends.push(() => proxy.close());
    const { port } = proxy.address() as { port: number };
    const asked: string[] = [];
    const passage = await open(portsWith({}), { wayOut: (origin) => (asked.push(origin), origin.includes('gone') ? 'http://127.0.0.1:1' : `http://me:a%20word@127.0.0.1:${String(port)}`) });
    const one = await through(passage, 'docs.example', 443);
    expect(one.code).toBe(0);
    one.socket.write('hello');
    await until(async () => one.heard() === 'welcome site: hello');
    expect(heads[0]).toBe(`CONNECT docs.example:443 HTTP/1.1\r\nHost: docs.example:443\r\nProxy-Authorization: Basic ${Buffer.from('me:a word').toString('base64')}\r\n\r\n`);
    expect((await through(passage, 'no.example', 80)).code).toBe(4);
    expect(passage.meant('http://no.example/', 'net::ERR_SOCKS_CONNECTION_FAILED')).toBe('net::ERR_TUNNEL_CONNECTION_FAILED');
    expect((await through(passage, 'gone.example', 8080)).code).toBe(4);
    expect(passage.meant('http://gone.example:8080/', 'net::ERR_SOCKS_CONNECTION_FAILED')).toBe('net::ERR_PROXY_CONNECTION_FAILED');
    expect(asked).toEqual(['https://docs.example', 'http://no.example', 'http://gone.example:8080']);
  });

  it('through a SOCKS proxy: another passage is one', async () => {
    const shop = await answers('shop');
    const far = await open(portsWith({ 'localhost:3000': shop.at }), { names: () => ['far.example'], at: undefined as never });
    const near = await open(portsWith({}), { names: () => [], wayOut: () => far.address });
    const one = await through(near, 'far.example', 3000);
    expect(one.code).toBe(0);
    one.socket.write('hello');
    await until(async () => one.heard() === 'shop: hello');
  });
});
