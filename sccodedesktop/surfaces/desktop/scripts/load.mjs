// How the app does under load: the real one in a window no one sees, with a made-up home that is
// large in every way (load/home.mjs), used as a person uses it. Each part is done several times, each time with the
// app opened anew; the middle value is what counts, beside its line (load/lines.mjs). Not a part of the self-test: it
// takes a while, and its numbers mean little on a busy computer, so the load at the time is told with them.
// node scripts/load.mjs [parts=all] [times=3] [rate=1] parts: turns,answer,six,many,changes,terminal,aging,idle; tabs,kept,terminals,pages,marks,crew
// rate 4: the page's thread four times slower, as on an ordinary laptop
// LOAD_FLAGS=--disable-gpu everything drawn by the processor, as where the graphics cannot be used
// LOAD_OUT=<file.json> every number; one that is there gains these
// LOAD_BESIDE=<file.json> told beside the ones of an earlier run (another build's)
// LOAD_PROFILE=<folder> also where the page's time went, a profile for each part
// LOAD_PICTURES=<folder> what the window showed at each number, to see that it is what the number says
// LOAD_BUILT=1 what is in out/ as it is, not built again
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, loadavg, tmpdir } from 'node:os';
import { join } from 'node:path';

import { desktop, endService, openApp } from './load/app.mjs';
import { madeUp } from './load/home.mjs';
import { lineOf } from './load/lines.mjs';
import * as used from './load/parts.mjs';
import * as weighed from './load/weight.mjs';

const parts = { ...used, ...weighed };
const [asked = 'all', times = '3', rate = '1'] = process.argv.slice(2);
const names = asked === 'all' ? ['turns', 'answer', 'six', 'stage', 'many', 'changes', 'terminal', 'aging', 'idle', 'tabs', 'kept', 'terminals', 'pages', 'marks', 'crew'] : asked.split(',');
for (const name of names) if (parts[name] === undefined) throw new Error(`no such part: ${name}`);
if (process.env.LOAD_BUILT !== '1') execFileSync(process.execPath, [join(desktop, 'build.mjs')], { stdio: 'inherit' });

const at = rate === '1' ? '' : ` at 1/${rate}`;
const read = (file) => (file !== undefined && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { numbers: {} });
const beside = read(process.env.LOAD_BESIDE).numbers;
const numbers = {};
const loads = [];
const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
for (let time = 1; time <= Number(times); time += 1)
  for (const name of names) {
    const root = mkdtempSync(join(tmpdir(), 'sccode-load-'));
    const made = { ...(await madeUp(root)), meter: join(root, 'meter') };
    const load = loadavg()[0];
    loads.push(load);
    console.log(`${name}${at}, ${String(time)} of ${times}; the computer's load ${load.toFixed(1)} on ${String(cpus().length)} cores`);
    let app;
    try {
      app = await openApp(made);
      if (rate !== '1') await app.slowed(Number(rate));
      const note = (what, value) => {
        (numbers[`${name}${at} | ${what}`] ??= []).push(value);
        console.log(`  ${what}: ${String(value)}`);
      };
      const { during } = app;
      if (process.env.LOAD_PICTURES !== undefined) {
        let taken = 0;
        app.during = async (what) => {
          const seen = await during(what);
          mkdirSync(process.env.LOAD_PICTURES, { recursive: true });
          await app.picture(join(process.env.LOAD_PICTURES, `${name}-${String((taken += 1)).padStart(2, '0')}.png`));
          return seen;
        };
      }
      const run = () => parts[name]({ app, made, note });
      if (process.env.LOAD_PROFILE === undefined) await run();
      else {
        mkdirSync(process.env.LOAD_PROFILE, { recursive: true });
        console.log((await app.profiled(run, { file: join(process.env.LOAD_PROFILE, `${name}.cpuprofile`) })).join('\n'));
      }
    } catch (error) {
      console.error(`  ${name} stopped: ${error instanceof Error ? error.message : String(error)}`);
      const picture = join(tmpdir(), `sccode-load-${name}.png`);
      if (app !== undefined) await app.picture(picture).then(() => console.error(`  a picture: ${picture}`), () => undefined);
      process.exitCode = 1;
    }
    await app?.close().catch(() => undefined);
    await endService(made);
    // What the app or its service started and left running: nothing, once both are gone.
    const left = (await app?.left()) ?? [];
    for (const one of left) console.log(`  left behind: ${one.name} (${String(one.pid)}), ${String(Math.round(one.own))} MB`);
    if (app !== undefined) (numbers[`${name}${at} | processes left behind`] ??= []).push(left.length);
    rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 });
  }

console.log(`\nmiddle of ${times}; load ${Math.min(...loads).toFixed(1)} to ${Math.max(...loads).toFixed(1)} on ${String(cpus().length)} cores`);
let over = 0;
for (const [key, values] of Object.entries(numbers)) {
  const value = middle(values);
  const line = lineOf(key.slice(key.indexOf(' | ') + 3));
  const bad = line !== undefined && value > line;
  if (bad) over += 1;
  const was = beside[key] === undefined ? '' : `was ${String(middle(beside[key]))}`;
  console.log(`${bad ? 'over ' : '     '}${key.padEnd(74)} ${String(value).padStart(8)}  ${(line === undefined ? '' : `line ${String(line)}`).padEnd(10)} ${was.padEnd(12)} (${values.join(', ')})`);
}
console.log(`${String(over)} over their line`);
if (process.env.LOAD_OUT !== undefined) writeFileSync(process.env.LOAD_OUT, JSON.stringify({ at: new Date().toISOString(), cores: cpus().length, loads, numbers: { ...read(process.env.LOAD_OUT).numbers, ...numbers } }, null, 2));
process.exit();
