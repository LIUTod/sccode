// What a start takes, of an app that is packed or of the sources: from its program being started to a window that can
// be used, to the workbench filled, to a session's words. The window is drawn off screen and never shown; the home is a
// made-up one with many sessions (load/home.mjs), and nothing of the person's is touched. Several are started by turns,
// so what else the computer does falls on all alike; the first start of each does not count.
// node scripts/starts.mjs [--times 9] [--sessions 3000] [--warm] [<app>...]
// <app>: an app made with `scripts/package.mjs --checks` (what goes out cannot be drawn off screen), its .app or its
// program; `.`: the sources, as built in out/
// --warm: the service goes on running between the starts
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { cpus, loadavg, tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { serviceOf, sleep } from './load/app.mjs';
import { madeUp } from './load/home.mjs';

const desktop = dirname(dirname(fileURLToPath(import.meta.url)));
const given = process.argv.slice(2);
const option = (name, usual) => {
  const at = given.indexOf(name);
  return at < 0 ? usual : Number(given.splice(at, 2)[1]);
};
const [times, sessions] = [option('--times', 9), option('--sessions', 3000)];
const warm = given.includes('--warm') && given.splice(given.indexOf('--warm'), 1).length > 0;
const apps = (given.length === 0 ? ['.'] : given).map((name) => {
  if (name === '.') return { name: 'the sources', program: createRequire(import.meta.url)('electron'), args: ['.'], cwd: desktop };
  const path = resolve(name);
  return { name: path, program: path.endsWith('.app') ? join(path, 'Contents/MacOS', basename(path, '.app')) : path, args: [], cwd: tmpdir() };
});

const root = mkdtempSync(join(tmpdir(), 'sccode-starts-'));
const { home, data, env, few, project } = await madeUp(root, { sessions });
const tabs = few.slice(0, 12);
mkdirSync(data, { recursive: true });
writeFileSync(join(data, 'prefs.json'), JSON.stringify({ tray: false, tellKey: false, tellAnswer: false, tellDone: false }));
const keeps = JSON.stringify({ tabs, used: tabs, projects: [project], corner: 'tr', docked: [], defaults: { mode: 'trust' } });

/** Put into the page before anything of its own: what is there, and since when; the first tab is pressed once the workbench is filled. */
const WATCH = `(() => {
  if (location.protocol !== 'file:') return;
  localStorage.setItem('sccode.window', ${JSON.stringify(keeps)});
  const now = () => performance.timeOrigin + performance.now();
  const at = (window.startedAt = {});
  const see = (name, is) => (is && at[name] === undefined && (at[name] = now()), at[name] !== undefined);
  const look = () => {
    see('the window can be used', document.querySelector('.rail .rail-btn'));
    see('words can be typed', document.querySelector('.capsule textarea')?.disabled === false);
    const tab = document.querySelector('.tab[data-session=${JSON.stringify(tabs[0])}]');
    if (see('the workbench is filled', document.querySelector('.b-proj')) && tab && at.pressed === undefined) { at.pressed = now(); tab.click(); }
    if (see('a session pressed then is read', at.pressed !== undefined && document.querySelectorAll('.chat .msg').length > 1)) return;
    setTimeout(look, 2);
  };
  look();
})()`;

async function endService() {
  const pid = serviceOf(home);
  if (pid === undefined) return;
  try {
    process.kill(pid, 'SIGTERM');
  } catch {
    // Gone already.
  }
  for (let n = 0; n < 400 && serviceOf(home) !== undefined; n += 1) await sleep(25);
}

/** One start: when each thing was there, in ms from the program being started. */
async function start({ program, args, cwd }) {
  const begun = Date.now();
  const own = ['--remote-debugging-pipe', ...(process.env.SCCODE_SELFTEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-gpu-sandbox'] : [])];
  // As for a self-test that walks nothing: drawn off screen, and neither updates nor anything else of the system's is looked at.
  const child = spawn(program, [...args, ...own], { cwd, env: { ...process.env, ...env, SCCODE_SELFTEST: join(root, 'out'), SCCODE_SELFTEST_HIDE: '1', SCCODE_SELFTEST_AREAS: 'none' }, stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  let said = '';
  child.stderr.on('data', (chunk) => (said = `${said}${String(chunk)}`.slice(-4000)));
  const over = new Promise((done) => child.once('exit', done));
  const waiting = new Map();
  let asked = 0;
  let page;
  const ask = (method, params = {}, sessionId) => new Promise((done) => {
    asked += 1;
    waiting.set(asked, done);
    child.stdio[3].write(`${JSON.stringify({ id: asked, method, params, ...(sessionId === undefined ? {} : { sessionId }) })}\0`);
  });
  let held = '';
  child.stdio[3].on('error', () => undefined);
  child.stdio[4].on('data', (chunk) => {
    const parts = `${held}${String(chunk)}`.split('\0');
    held = parts.pop();
    for (const part of parts) {
      const { id, result, method, params } = JSON.parse(part);
      if (id !== undefined) waiting.get(id)?.(result);
      if (method !== 'Target.attachedToTarget') continue;
      const { sessionId, targetInfo, waitingForDebugger } = params;
      if (targetInfo.type === 'page' && page === undefined) {
        page = sessionId;
        void ask('Page.enable', {}, sessionId);
        void ask('Page.addScriptToEvaluateOnNewDocument', { source: WATCH }, sessionId);
      }
      if (waitingForDebugger) void ask('Runtime.runIfWaitingForDebugger', {}, sessionId);
    }
  });
  void ask('Target.setAutoAttach', { autoAttach: true, waitForDebuggerOnStart: true, flatten: true });
  let seen;
  for (const until = begun + 30_000; Date.now() < until; await sleep(50)) {
    if (child.exitCode !== null) throw new Error(`the app ended: ${said}`);
    if (page === undefined) continue;
    const answer = await Promise.race([ask('Runtime.evaluate', { expression: "JSON.stringify({ at: window.startedAt, painted: performance.timeOrigin + (performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? NaN), loads: performance.timeOrigin })", returnByValue: true }, page), over]);
    seen = JSON.parse(answer?.result?.value ?? '{}');
    if (seen.at?.['a session pressed then is read'] !== undefined) break;
  }
  void ask('Browser.close');
  await Promise.race([over, sleep(5000).then(() => child.kill())]);
  await over;
  const { pressed: _pressed, ...at } = seen?.at ?? {};
  if (at['a session pressed then is read'] === undefined) throw new Error(`not started within 30 s: ${JSON.stringify(seen)}\n${said}`);
  return Object.fromEntries(Object.entries({ 'the page begins to load': seen.loads, 'the first frame': seen.painted, ...at }).map(([what, when]) => [what, when - begun]));
}

const took = apps.map(() => ({}));
await endService();
const before = loadavg()[0];
for (let time = 0; time <= times; time += 1)
  for (const [n, app] of apps.entries()) {
    if (!warm) await endService();
    const at = await start(app);
    if (time > 0) for (const [what, ms] of Object.entries(at)) (took[n][what] ??= []).push(ms);
    // The app and what it started let go of the processor.
    await sleep(500);
  }
await endService();
const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const cell = (values) => `${Math.round(middle(values))} (${Math.round(Math.min(...values))}–${Math.round(Math.max(...values))})`.padStart(22);
console.log(`${warm ? 'the service running already' : 'the service started too'}; ${String(times)} starts each by turns, ${String(sessions)} sessions; load ${before.toFixed(1)} to ${loadavg()[0].toFixed(1)} on ${String(cpus().length)} cores; ms from the program being started, the middle one (the fastest–the slowest)`);
for (const [n, { name }] of apps.entries()) console.log(`${String(n + 1)}: ${name}`);
console.log(`${''.padEnd(34)}${apps.map((_, n) => String(n + 1).padStart(22)).join('')}`);
for (const what of Object.keys(took[0])) console.log(what.padEnd(34) + took.map((one) => cell(one[what])).join(''));
rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
process.exit();
