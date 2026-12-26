/** The relay as a process of its own, against services that are made up here: what it leaves with, which the window tells the person of. */

import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { SERVICE_FELL, servicePlace } from '@sccode/service/client';
import { afterAll, expect, it } from 'vitest';

import { atLeast } from '../../../../limits.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-relay-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

/** A service that says who it is, makes way when it is asked to, and otherwise ends as `then` says. */
const SERVICE = `
import { rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
const [socket, lock, then] = process.argv.slice(2);
writeFileSync(lock, '');
// On Windows the socket is no file: it goes with the process.
const gone = () => (rmSync(lock, { force: true }), process.platform === 'win32' || rmSync(socket, { force: true }), process.exit(0));
createServer((face) => {
  if (then === 'falls') setTimeout(() => process.exit(9), 300);
  face.setEncoding('utf8').on('error', () => {}).on('data', (text) => {
    if (text.includes('"hello"')) face.write(JSON.stringify({ service: 'hello', stamp: 'other code', running: 0 }) + '\\n');
    if (text.includes('"leave"')) face.end(JSON.stringify({ service: 'leaving' }) + '\\n', gone);
  });
}).listen(socket);
`;

/** Until something answers at the socket: a computer with much to do is slow to start a program. */
const there = async (socket: string): Promise<void> => {
  const answers = (): Promise<boolean> =>
    new Promise((done) => {
      const link = connect(socket, () => (link.destroy(), done(true))).on('error', () => done(false));
    });
  while (!(await answers())) await new Promise((wait) => setTimeout(wait, 50));
};

/** One that asks what the system's proxy is, and writes down what it is told. */
const ASKING = `
import { appendFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
const [socket, lock, stamp, told] = process.argv.slice(2);
writeFileSync(lock, '');
// Slow to end, and the newer one slow to start: what the old one says last, and that its end of the socket closes, comes when the newer one is being waited for.
const leave = (face) => (server.close(), rmSync(lock, { force: true }), setTimeout(() => face.end(JSON.stringify({ service: 'leaving' }) + '\\n', () => process.exit(0)), 400));
const server = createServer((face) => {
  face.setEncoding('utf8').on('error', () => {}).on('data', (text) => {
    if (text.includes('"hello"')) face.write(JSON.stringify({ service: 'hello', stamp, running: stamp === 'busy' ? 1 : 0 }) + '\\n' + JSON.stringify({ service: 'ways', of: ['https://' + stamp + '.example'] }) + '\\n');
    if (text.includes('"leave"')) appendFileSync(told, stamp + ' ' + text.split('\\n').find((line) => line.includes('"leave"')) + '\\n'), leave(face);
    for (const line of text.split('\\n')) if (line.includes('"ways"')) appendFileSync(told, stamp + ' ' + JSON.stringify(JSON.parse(line).ways) + '\\n');
  });
});
setTimeout(() => server.listen(socket), stamp === 'newer' ? 1000 : 0);
`;

it('what the system says of its proxy goes from the main process to the service, also to one that took the place of an older one', async () => {
  const home = join(root, 'proxied');
  const { socket, lock } = servicePlace(home);
  for (const file of [socket, lock]) if (!file.startsWith('\\\\')) mkdirSync(dirname(file), { recursive: true });
  const program = join(root, 'asking.mjs');
  const told = join(root, 'told');
  writeFileSync(program, ASKING);
  writeFileSync(told, '');
  // The main process, made up: it answers each question with the address it was asked about.
  const relay = join(root, 'asked.mjs');
  writeFileSync(
    relay,
    `let hears;\nprocess.parentPort = { on: (_, listener) => (hears = listener), postMessage: ({ of }) => hears({ data: { service: 'ways', ways: { [of[0]]: 'DIRECT' } }, ports: [] }) };\nawait import(${JSON.stringify(new URL('./index.ts', import.meta.url).href)});\nsetInterval(() => {}, 1000);\n`,
  );
  const old = spawn(process.execPath, [program, socket, lock, 'older', told], { stdio: 'inherit' });
  await there(socket);
  const child = spawn(process.execPath, [relay], { env: { ...process.env, SCCODE_HOME: home, SCCODE_SERVICE: JSON.stringify([process.execPath, program, socket, lock, 'newer', told]) }, stdio: 'inherit' });
  try {
    await expect.poll(() => readFileSync(told, 'utf8').split('\n'), { timeout: 20_000 }).toContain('newer {"https://newer.example":"DIRECT"}');
  } finally {
    child.kill();
    old.kill();
    // The newer one lives on by itself: asked to leave.
    connect(socket).on('error', () => undefined).end('{"service":"leave"}\n');
  }
}, atLeast(30_000));

it('one at work that is to make way is told how the newer one is started', async () => {
  const home = join(root, 'busy');
  const { socket, lock } = servicePlace(home);
  for (const file of [socket, lock]) if (!file.startsWith('\\\\')) mkdirSync(dirname(file), { recursive: true });
  const [program, told, relay] = ['busy.mjs', 'busy-told', 'busy-relay.mjs'].map((name) => join(root, name)) as [string, string, string];
  writeFileSync(program, ASKING);
  writeFileSync(told, '');
  writeFileSync(relay, `process.parentPort = { on() {}, postMessage() {} };\nawait import(${JSON.stringify(new URL('./index.ts', import.meta.url).href)});\nsetInterval(() => {}, 1000);\n`);
  const old = spawn(process.execPath, [program, socket, lock, 'busy', told], { stdio: 'inherit' });
  await there(socket);
  const child = spawn(process.execPath, [relay], { env: { ...process.env, SCCODE_HOME: home, SCCODE_SERVICE: JSON.stringify(['/new/sccode', 'service.mjs']) }, stdio: 'inherit' });
  try {
    await expect.poll(() => readFileSync(told, 'utf8'), { timeout: 20_000 }).toContain('busy {"service":"leave","next":["/new/sccode","service.mjs"]}');
  } finally {
    child.kill();
    old.kill();
  }
}, atLeast(30_000));

it('a service that falls is told of, also when it took the place of an older one', async () => {
  const home = join(root, 'home');
  const { socket, lock } = servicePlace(home);
  for (const file of [socket, lock]) if (!file.startsWith('\\\\')) mkdirSync(dirname(file), { recursive: true });
  const program = join(root, 'service.mjs');
  writeFileSync(program, SERVICE);
  const relay = join(root, 'relay.mjs');
  writeFileSync(relay, `process.parentPort = { on() {} };\nawait import(${JSON.stringify(new URL('./index.ts', import.meta.url).href)});\nsetInterval(() => {}, 1000);\n`);
  const old = spawn(process.execPath, [program, socket, lock, 'stays'], { stdio: 'inherit' });
  await there(socket);
  const child = spawn(process.execPath, [relay], { env: { ...process.env, SCCODE_HOME: home, SCCODE_SERVICE: JSON.stringify([process.execPath, program, socket, lock, 'falls']) }, stdio: 'inherit' });
  try {
    expect(await new Promise((done) => child.once('exit', done))).toBe(SERVICE_FELL);
    expect(old.exitCode).toBe(0);
  } finally {
    child.kill();
    old.kill();
  }
}, atLeast(30_000));
