// What a start takes and what the app uses while nothing happens: the real window, with the
// self-test's made-up home and as many sessions as asked for. Opens on screen; nothing of the person's is touched.
// node scripts/measure.mjs [sessions=2000] [starts=3] [idle seconds=20]
import { execFileSync, spawn } from 'node:child_process';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { example } from '../example.mjs';
import { all, under } from './load/processes.mjs';

const app = dirname(dirname(fileURLToPath(import.meta.url)));
const [many = 2000, starts = 3, idle = 20] = process.argv.slice(2).map(Number);
const sleep = (ms) => new Promise((done) => setTimeout(done, ms));
execFileSync(process.execPath, [join(app, 'build.mjs')], { stdio: 'inherit' });

const root = mkdtempSync(join(tmpdir(), 'sccode-measure-'));
const { home, env } = await example(root);
const sessions = join(home, 'sessions');
const have = readdirSync(sessions);
// The made-up sessions over again, an hour apart, under names of their own.
for (let n = have.length; n < many; n += 1) {
  const at = new Date(Date.now() - n * 3_600_000);
  const copy = join(sessions, `${at.toISOString().replace(/[-:]|\.\d+/g, '')}-${n.toString(16).padStart(4, '0')}`);
  cpSync(join(sessions, have[n % have.length]), copy, { recursive: true });
  for (const name of readdirSync(copy)) utimesSync(join(copy, name), at, at);
}
console.log(`${String(readdirSync(sessions).length)} sessions`);

const serviceProcess = () => JSON.parse(readFileSync(join(home, 'service.lock'), 'utf8')).pid;
const endService = async () => {
  try {
    process.kill(serviceProcess(), 'SIGTERM');
  } catch {
    // Gone already.
  }
  await sleep(1500);
};

/** The app opened, and its page to ask things of. */
async function open() {
  const begun = Date.now();
  const child = spawn(createRequire(import.meta.url)('electron'), ['.', '--remote-debugging-port=0', `--user-data-dir=${join(root, 'chromium')}`, ...(process.env.SCCODE_SELFTEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-gpu-sandbox'] : [])], { cwd: app, env: { ...process.env, ...env, SCCODE_USER_DATA: join(root, 'data') }, stdio: ['ignore', 'ignore', 'pipe'] });
  let said = '';
  // Asked over the debugging port, which Chromium only opens for a folder other than its usual one.
  const port = await new Promise((done) => child.stderr.on('data', (chunk) => {
    said += chunk;
    const found = /ws:\/\/127\.0\.0\.1:(\d+)/.exec(said);
    if (found !== null) done(found[1]);
  }));
  let page;
  while (page === undefined) {
    page = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((one) => one.type === 'page' && one.url.includes('index.html'));
    if (page === undefined) await sleep(10);
  }
  const link = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((done) => (link.onopen = done));
  const waiting = new Map();
  link.onmessage = (message) => {
    const { id, result } = JSON.parse(message.data);
    waiting.get(id)?.(result?.result?.value);
  };
  let asked = 0;
  const ask = (expression) => new Promise((done) => {
    asked += 1;
    waiting.set(asked, done);
    link.send(JSON.stringify({ id: asked, method: 'Runtime.evaluate', params: { expression, returnByValue: true } }));
  });
  const close = async () => {
    link.close();
    child.kill('SIGTERM');
    await new Promise((done) => child.once('exit', done));
  };
  return { begun, child, ask, close };
}

/** The app's processes and the service's, what the system said of each; the service is a program of its own. */
function used(first) {
  const service = serviceProcess();
  return under([first, service], all()).map((one) => ({ ...one, kind: one.pid === service ? 'service' : one.pid === first ? 'main' : one.name }));
}

for (let start = 1; start <= starts; start += 1) {
  const { begun, child, ask, close } = await open();
  let input;
  let filled;
  while (filled === undefined && Date.now() - begun < 20_000) {
    const [ready, rows] = (await ask("[document.querySelector('.capsule textarea')?.disabled === false, document.querySelectorAll('.bench').length]")) ?? [false, 0];
    if (ready) input ??= Date.now() - begun;
    if (rows > 0) filled = Date.now() - begun;
    await sleep(10);
  }
  const paint = await ask("performance.timeOrigin + (performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? NaN)");
  console.log(`start ${String(start)}: painted ${String(Math.round(paint - begun))} ms, can type ${String(input)} ms, workbench filled ${String(filled)} ms`);
  if (start === starts && idle > 0) {
    // Half a minute after it starts the service looks over the earlier sessions, once: measured after that.
    await sleep(45_000);
    const before = new Map(used(child.pid).map((one) => [one.pid, one.seconds]));
    await sleep(idle * 1000);
    let processor = 0;
    let own = 0;
    let resident = 0;
    for (const one of used(child.pid)) {
      const share = ((one.seconds - (before.get(one.pid) ?? one.seconds)) / idle) * 100;
      processor += share;
      own += one.own;
      resident += one.resident;
      console.log(`  ${one.kind.padEnd(28)} ${share.toFixed(2)}% of a core, ${one.own.toFixed(0)} MB`);
    }
    console.log(`idle: ${processor.toFixed(2)}% of a core, ${own.toFixed(0)} MB of its own (${resident.toFixed(0)} MB with what is shared, counted once for each process)`);
  }
  await close();
  // The next start is a cold one: the service starts too.
  await endService();
}
rmSync(root, { recursive: true, force: true });
