// Opens the app to measure it (../load.mjs): the real one, in a window no one sees (electron.mjs), and
// gives hands for it. Clicks, keys, compositions and wheels go in where the system's own do.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { build } from 'esbuild';

import { still, under } from './processes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
export const desktop = dirname(dirname(here));
export const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

const inpage = async () => (await build({ absWorkingDir: desktop, entryPoints: ['src/renderer/selftest/clock.ts'], bundle: true, write: false, format: 'iife', target: 'chrome140' })).outputFiles[0].text;

/** The service of a home: its process number while it runs. */
export const serviceOf = (home) => {
  try {
    return JSON.parse(readFileSync(join(home, 'service.lock'), 'utf8')).pid;
  } catch {
    return undefined;
  }
};
/** Ends it, asked over the folder it listens in (`meter`): a signal to a process that is no child of this one is refused on some computers. */
export async function endService({ home, meter }) {
  if (serviceOf(home) === undefined) return;
  writeFileSync(join(meter, 'leave'), '');
  for (let n = 0; n < 200 && serviceOf(home) !== undefined; n += 1) await sleep(100);
  rmSync(join(meter, 'leave'), { force: true });
}

/** What Electron calls its processes, and what they are here. */
const KINDS = { Browser: 'main', GPU: 'graphics', Tab: 'page', 'Network Service': 'network', 'sccode relay': 'relay' };

/** `home`, `data`, `env`: as `example.mjs` gives them. */
export async function openApp({ home, data, env, meter }) {
  mkdirSync(data, { recursive: true });
  mkdirSync(meter, { recursive: true });
  const prefs = join(data, 'prefs.json');
  let kept = {};
  try {
    kept = JSON.parse(readFileSync(prefs, 'utf8'));
  } catch {
    // None yet.
  }
  // Nothing of it reaches the person's screen: no icon in the menu bar, no notification.
  writeFileSync(prefs, JSON.stringify({ ...kept, tray: false, tellKey: false, tellAnswer: false, tellDone: false }));
  const begun = Date.now();
  const child = spawn(createRequire(import.meta.url)('electron'), [join(here, 'electron.mjs'), ...(process.env.LOAD_FLAGS?.split(' ') ?? []), ...(process.env.SCCODE_SELFTEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-gpu-sandbox'] : [])], { cwd: desktop, env: { ...process.env, ...env, SCCODE_LOAD: meter }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'] });
  let said = '';
  child.stderr.on('data', (chunk) => (said = `${said}${String(chunk)}`.slice(-4000)));
  let asked = 0;
  const waiting = new Map();
  const listening = new Set();
  // Its channel can close under a message on its way: the exit says so.
  child.on('error', () => undefined);
  child.on('message', ({ id, value, error, event, params }) => {
    if (event !== undefined) return listening.forEach((listener) => listener(event, params));
    const [done, failed] = waiting.get(id) ?? [];
    waiting.delete(id);
    if (error === undefined) done?.(value);
    else failed?.(new Error(error));
  });
  const gone = new Promise((done) => child.once('exit', done));
  void gone.then(() => waiting.forEach(([, failed]) => failed(new Error(`the app ended: ${said}`))));
  const tell = (what, rest = {}) =>
    new Promise((done, failed) => {
      if (child.exitCode !== null || !child.connected) return failed(new Error(`the app ended: ${said}`));
      asked += 1;
      waiting.set(asked, [done, failed]);
      child.send({ id: asked, what, ...rest }, (error) => error !== null && failed(error));
    });
  const link = (method, params = {}) => tell('page', { method, params });
  /** What an expression comes to in the page. */
  const ev = async (expression) => {
    const { result, exceptionDetails } = await link('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails !== undefined) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression, ms = 30_000) => {
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await ev(`Boolean(${expression})`)) return;
    throw new Error(`not within ${String(ms)} ms: ${expression}`);
  };
  const seen = new Map();
  const script = await inpage();
  const ready = async () => {
    while (!(await tell('loaded'))) await sleep(20);
    await ev(script);
    await until("document.querySelector('.capsule textarea')?.disabled === false");
  };
  const mouse = (type, x, y, more = {}) => link('Input.dispatchMouseEvent', { type, x, y, ...more });
  const app = {
    begun,
    pid: child.pid,
    tell,
    link,
    ev,
    until,
    on: (listener) => (listening.add(listener), () => listening.delete(listener)),
    visible: (on) => tell('visible', { on }),
    /** Loaded again, as a window opened anew: what it keeps between launches set first. */
    async reload(keeps, before) {
      await link('Page.enable');
      if (before !== undefined) await link('Page.addScriptToEvaluateOnNewDocument', { source: before });
      // Set as the new page begins: the one that goes writes down its own as it leaves.
      const kept = keeps === undefined ? undefined : (await link('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('sccode.window', ${JSON.stringify(JSON.stringify(keeps))})` })).identifier;
      await link('Page.reload');
      await sleep(200);
      await ready();
      if (kept !== undefined) await link('Page.removeScriptToEvaluateOnNewDocument', { identifier: kept });
    },
    /** A press in the middle of what `find` (a selector, or an expression in parentheses) gives. */
    async click(find) {
      const at = await ev(`(() => { const one = ${find.startsWith('(') ? find : `document.querySelector(${JSON.stringify(find)})`}; if (!one) return null; one.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' }); const box = one.getBoundingClientRect(); return [box.left + Math.min(box.width / 2, 60), box.top + box.height / 2]; })()`);
      if (at === null) throw new Error(`nothing to press: ${find}`);
      await mouse('mouseMoved', ...at);
      await mouse('mousePressed', ...at, { button: 'left', clickCount: 1 });
      await mouse('mouseReleased', ...at, { button: 'left', clickCount: 1 });
    },
    async key(key, { code = key, keyCode = 0, text, modifiers = 0 } = {}) {
      await link('Input.dispatchKeyEvent', { type: text === undefined ? 'rawKeyDown' : 'keyDown', key, code, windowsVirtualKeyCode: keyCode, modifiers, ...(text === undefined ? {} : { text }) });
      await link('Input.dispatchKeyEvent', { type: 'keyUp', key, code, windowsVirtualKeyCode: keyCode, modifiers });
    },
    enter: () => app.key('Enter', { keyCode: 13, text: '\r' }),
    escape: () => app.key('Escape', { keyCode: 27 }),
    /** Letters, one after another, `every` ms apart: 90 is a fast typist's. */
    async type(words, every = 90) {
      for (const letter of words) {
        const began = Date.now();
        await app.key(letter, { code: '', keyCode: letter.toUpperCase().charCodeAt(0), text: letter });
        await sleep(Math.max(0, every - (Date.now() - began)));
      }
    },
    /** Words through an input method: each `[letters, words]` composed letter by letter, then put in. */
    async compose(pairs, every = 90) {
      for (const [letters, words] of pairs) {
        for (let n = 1; n <= letters.length; n += 1) {
          await link('Input.imeSetComposition', { text: letters.slice(0, n), selectionStart: n, selectionEnd: n });
          await sleep(every);
        }
        await link('Input.insertText', { text: words });
        await sleep(every);
      }
    },
    /** Turned as by a wheel or a trackpad: so many pixels, so many a second. */
    scroll: async (find, distance, speed) => {
      const at = await ev(`(() => { const box = document.querySelector(${JSON.stringify(find)}).getBoundingClientRect(); return [box.left + box.width / 2, box.top + box.height / 2]; })()`);
      await link('Input.synthesizeScrollGesture', { x: at[0], y: at[1], yDistance: distance, speed, gestureSourceType: 'mouse', preventFling: true });
    },
    /** How long from a press to the frame with what was asked for; without `press`: from the one just timed, whose end is still to come. */
    async timed(press, holds, most) {
      const time = ev(`window.load.when(${JSON.stringify(holds)}, ${String(most ?? 30_000)}, ${String(press === undefined)})`);
      if (press !== undefined) await sleep(60);
      await press?.();
      const ms = await time;
      if (ms === null) throw new Error(`never came: ${holds}`);
      return ms;
    },
    /** The frames while something goes on, and what share of the time the page's thread was at work. */
    async during(what) {
      const before = await app.counters();
      const from = performance.now();
      await ev('window.load.frames()');
      await what();
      const frames = await ev('window.load.framesSeen()');
      const now = await app.counters();
      const seconds = (performance.now() - from) / 1000;
      const share = (name) => Math.round(((now[name] - before[name]) / seconds) * 1000) / 10;
      return { ...frames, layouts: now.LayoutCount - before.LayoutCount, seconds: Math.round(seconds * 10) / 10, busy: share('TaskDuration'), script: share('ScriptDuration'), style: share('RecalcStyleDuration'), layout: share('LayoutDuration') };
    },
    async counters({ collect = false } = {}) {
      await link('Performance.enable');
      if (collect) await link('HeapProfiler.collectGarbage');
      const { metrics } = await link('Performance.getMetrics');
      return Object.fromEntries(metrics.map((one) => [one.name, one.value]));
    },
    slowed: (rate) => link('Emulation.setCPUThrottlingRate', { rate }),
    /** Where the page's time went while something was done: the functions with the most of it. */
    async profiled(what, { most = 25, file } = {}) {
      await link('Profiler.enable');
      await link('Profiler.setSamplingInterval', { interval: 200 });
      await link('Profiler.start');
      await what();
      const { profile } = await link('Profiler.stop');
      if (file !== undefined) writeFileSync(file, JSON.stringify(profile));
      return heaviest(profile, most);
    },
    async picture(file) {
      writeFileSync(file, Buffer.from((await link('Page.captureScreenshot', { format: 'png' })).data, 'base64'));
    },
    /** The service, as it tells of itself (`service/scripts/load.ts`): memory, seconds of processor, what is open in it. */
    async service() {
      const told = join(meter, 'told');
      rmSync(told, { force: true });
      writeFileSync(join(meter, 'ask'), String(Date.now()));
      for (let n = 0; n < 400 && !existsSync(told); n += 1) await sleep(25);
      return JSON.parse(readFileSync(told, 'utf8'));
    },
    /** Every process of the app, and its service: what kind, seconds of processor, memory. */
    async processes() {
      const own = (await tell('processes')).map(({ type, name, ...rest }) => ({ kind: name ?? type, ...rest }));
      const { pid, seconds, megabytes } = await app.service();
      return [...own, { pid, kind: 'service', seconds, megabytes }];
    },
    /**
     * The app, its service and all they run, as the system counts them, over so many seconds: by kind how many there are,
     * the memory each kind takes alone and as it stands, and its share of a core.
     */
    async weighs(seconds = 5) {
      const own = new Map((await tell('processes')).map(({ pid, type, name }) => [pid, KINDS[name] ?? KINDS[type] ?? 'other']));
      const service = serviceOf(home);
      const roots = [child.pid, ...(service === undefined ? [] : [service])];
      const from = performance.now();
      const first = new Map(under(roots).map((one) => [one.pid, one]));
      await sleep(seconds * 1000);
      const took = (performance.now() - from) / 1000;
      const kinds = {};
      for (const one of under(roots)) {
        const kind = own.get(one.pid) ?? (one.pid === service ? 'service' : one.path.some((name) => /chrom|edge|brave/i.test(name)) ? 'browser' : 'commands');
        const its = (kinds[kind] ??= { many: 0, own: 0, resident: 0, processor: 0 });
        its.many += 1;
        its.own += one.own;
        its.resident += one.resident;
        its.processor += Math.max(0, one.seconds - (first.get(one.pid)?.seconds ?? 0)) / took * 100;
        seen.set(`${String(one.pid)} ${String(one.began)}`, one);
      }
      return kinds;
    },
    /** Of all processes ever seen under it, those there still. */
    left: async () => {
      await sleep(3000);
      return still([...seen.values()]);
    },
    async close() {
      // What is still asked of it has no answer any more, and no one waits for one.
      waiting.clear();
      if (child.connected) child.disconnect();
      await gone;
    },
  };
  try {
    await app.visible(true).catch(async () => {
      // Its window is not there yet.
      while (!(await tell('loaded'))) await sleep(20);
      await app.visible(true);
    });
    await ready();
  } catch (error) {
    child.kill();
    throw new Error(`${error instanceof Error ? error.message : String(error)}\n${said}`);
  }
  app.ready = Date.now() - begun;
  return app;
}

/** A profile's functions by their own time, in ms, with where they are. */
export function heaviest(profile, most) {
  const own = new Map();
  const nodes = new Map(profile.nodes.map((node) => [node.id, node]));
  profile.samples.forEach((id, n) => {
    const { callFrame } = nodes.get(id);
    const name = `${callFrame.functionName || '(anonymous)'} ${callFrame.url.split('/').at(-1)}:${String(callFrame.lineNumber + 1)}`;
    own.set(name, (own.get(name) ?? 0) + profile.timeDeltas[n] / 1000);
  });
  return [...own].filter(([name]) => !name.startsWith('(idle)')).sort((a, b) => b[1] - a[1]).slice(0, most).map(([name, ms]) => `${ms.toFixed(1).padStart(8)} ms  ${name}`);
}
