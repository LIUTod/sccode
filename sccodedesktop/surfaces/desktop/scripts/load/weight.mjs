// What the app costs the computer beside its window (../load.mjs): the memory and the processor time of the app, its
// service and all they run, as more is opened in it, when none of that is in view, when it is all closed again, and
// what is there still after the app has gone.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { sleep } from './app.mjs';

const input = '.capsule textarea';
const keeps = (project, tabs) => ({ tabs, projects: [project], corner: 'tr', docked: [], defaults: { mode: 'trust' } });
const tab = (id) => `.tab[data-session="${id}"]`;
const round = (value) => Math.round(value * 10) / 10;
const ORDER = ['main', 'page', 'graphics', 'network', 'relay', 'service', 'browser', 'commands', 'other'];

/** How it stands: over all of it, and by kind. `settle`: after what was just done has come to rest. */
export async function stands(app, note, name, { settle = 6000, seconds = 5 } = {}) {
  await sleep(settle);
  const kinds = await app.weighs(seconds);
  const all = Object.values(kinds);
  const sum = (what) => all.reduce((total, one) => total + one[what], 0);
  const told = (what) => ORDER.filter((kind) => kinds[kind] !== undefined).map((kind) => `${kind} ${kinds[kind].many > 1 ? `×${String(kinds[kind].many)} ` : ''}${String(round(kinds[kind][what]))}`).join(', ');
  note(`${name}: memory, MB`, Math.round(sum('own')));
  note(`${name}: the same with what is shared, MB`, Math.round(sum('resident')));
  console.log(`      ${told('own')}`);
  note(`${name}: processor, %`, round(sum('processor')));
  console.log(`      ${told('processor')}`);
  return kinds;
}

async function say(app, words) {
  await app.click(input);
  await app.link('Input.insertText', { text: words });
  await app.enter();
}
const begun = (app) => app.until("document.querySelector('.msg.note.live')");
const ended = (app, ms = 60_000) => app.until("!document.querySelector('.msg.note.live') && !document.querySelector('.tab.on .dot.running')", ms);
async function fresh(app) {
  const had = await app.ev("document.querySelectorAll('.tab-list .tab[data-session]').length");
  await app.click('.rail [data-rail="bench"]');
  await app.until("document.querySelector('.bench')");
  await sleep(250);
  await say(app, 'load: turn 1');
  await app.until(`document.querySelectorAll('.tab-list .tab[data-session]').length > ${String(had)}`);
  await app.until("document.querySelector('.chat')?.textContent.includes('已处理第 1 处')");
  await ended(app);
}
const shut = async (app, tool) => {
  if (await app.ev("document.querySelector('.panel') !== null")) await app.click(`.tools [data-tool="${tool}"]`);
  await app.until("!document.querySelector('.panel')");
};

/** A page as many are: it draws something that moves, counts, and does a little work many times a second, in view or not. */
const BUSY = (n) => `<!doctype html><meta charset="utf-8"><title>page ${String(n)}</title><style>body{font:14px system-ui;margin:0}.row{display:flex;flex-wrap:wrap;gap:8px;padding:12px}.card{width:180px;height:120px;border-radius:12px;box-shadow:0 2px 12px #0002;background:linear-gradient(120deg,#cde,#edf)}.spin{animation:s 2s linear infinite;width:40px;height:40px;background:#36c}@keyframes s{to{transform:rotate(360deg)}}</style>
<div class="spin"></div><canvas id="c" width="600" height="200"></canvas><div class="row">${Array.from({ length: 300 }, (_, k) => `<div class="card">card ${String(k)}</div>`).join('')}</div>
<script>const kept=[];for(let n=0;n<40;n+=1)kept.push(new Float64Array(65536).fill(n));const c=document.getElementById('c').getContext('2d');let t=0;const draw=()=>{t+=1;c.clearRect(0,0,600,200);for(let n=0;n<200;n+=1)c.fillRect((t*2+n*13)%600,100+60*Math.sin((t+n)/20),6,6);requestAnimationFrame(draw)};draw();setInterval(()=>{const until=performance.now()+4;let x=0;while(performance.now()<until)x+=Math.sqrt(x+1);document.title='page ${String(n)} '+Math.round(x%10)},50)</script>`;

const PRINT = "yes 'src/auth/session.ts: warning, a line printed over and over 0123456789'";

async function open(app, id, words) {
  await app.key('k', { code: 'KeyK', keyCode: 75, modifiers: process.platform === 'darwin' ? 4 : 2 });
  await app.until("document.querySelector('.find input')");
  await app.link('Input.insertText', { text: words });
  await app.until(`document.querySelector('.find .hit')?.textContent.includes(${JSON.stringify(words)})`);
  await app.enter();
  await app.until(`document.querySelector('.tab.on')?.dataset.session === '${id}' && document.querySelectorAll('.chat .msg').length > 0`);
  await app.escape();
}
/** Every tab closed, one after another. */
async function closeAll(app) {
  while (await app.ev("document.querySelector('.tab-list .tab[data-session] .x') !== null")) {
    await app.click('.tab-list .tab[data-session] .x');
    await sleep(120);
  }
}

/** One tab, five, twenty; all closed again. */
export async function tabs({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  await stands(app, note, 'just opened', { settle: 10_000 });
  for (const [from, to] of [[0, 1], [1, 5], [5, 20]]) {
    for (let n = from; n < to; n += 1) await open(app, made.few[n], `第 ${String(n + 1)} 件`);
    await stands(app, note, `${String(to)} ${to === 1 ? 'tab' : 'tabs'}`);
  }
  await open(app, made.hard.turns, '三千轮的会话');
  await stands(app, note, 'and one of 3,000 turns');
  await closeAll(app);
  await stands(app, note, 'tabs closed', { settle: 10_000 });
}

/** Started with twenty tabs open, three of them long: how soon it is at rest, and what it takes then. */
export async function kept({ app, made, note }) {
  const all = [...made.few.slice(0, 17), made.hard.turns, made.hard.steps, made.hard.answer];
  const began = Date.now();
  await app.reload(keeps(made.project, all));
  await app.until(`document.querySelectorAll('.tab-list .tab[data-session]').length === ${String(all.length)}`);
  await stands(app, note, 'twenty tabs, soon after', { settle: Math.max(0, 1500 - (Date.now() - began)), seconds: 6 });
  await stands(app, note, 'twenty tabs', { settle: 8000 });
  note('a tab gone to for the first time: ms', await app.timed(() => app.click(tab(made.few[3])), `document.querySelector('.chat .msg') !== null`));
  note('one of 3,000 turns: ms', await app.timed(() => app.click(tab(made.hard.turns)), `document.querySelector('.chat')?.textContent.includes('末行：三千轮')`));
  await stands(app, note, 'two of them gone to', { settle: 5000 });
}

/** Three terminals, one of them printing without end: in view, out of it, and with the window hidden; its end; all closed. */
export async function terminals({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  await fresh(app);
  await stands(app, note, 'a session', { settle: 5000 });
  await app.click('.tools [data-tool="terminal"]');
  await app.until("document.querySelector('.tbox .xterm')");
  await sleep(1500);
  for (let n = 2; n <= 3; n += 1) {
    await app.click('.terminal [data-act="new"]');
    await app.until(`document.querySelectorAll('.terminal .ttab').length >= ${String(n)}`);
    await sleep(1500);
  }
  await stands(app, note, 'three terminals');
  await app.click('.tbox');
  await app.link('Input.insertText', { text: PRINT });
  await app.enter();
  await stands(app, note, 'one of them printing', { settle: 6000 });
  await shut(app, 'terminal');
  await stands(app, note, 'it prints out of view', { settle: 6000 });
  await app.visible(false);
  await stands(app, note, 'it prints, the window hidden', { settle: 6000 });
  await app.visible(true);
  await app.click('.tools [data-tool="terminal"]');
  await app.until("document.querySelector('.tbox .xterm')");
  await sleep(1000);
  await app.click('.tbox');
  await app.key('c', { code: 'KeyC', keyCode: 67, modifiers: 2 });
  await sleep(500);
  await stands(app, note, 'it has ended', { settle: 6000 });
}

/** Three pages that are never at rest: one in view, none, a while later; all closed. */
export async function pages({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  await fresh(app);
  await stands(app, note, 'a session', { settle: 5000 });
  const folder = join(made.project, 'pages');
  mkdirSync(folder, { recursive: true });
  await app.click('.tools [data-tool="browser"]');
  for (let n = 1; n <= 3; n += 1) {
    const file = join(folder, `page-${String(n)}.html`);
    writeFileSync(file, BUSY(n));
    if (n > 1) await app.click('.browser [data-act="new"]');
    await app.until("document.querySelector('.bstart input')");
    await app.click('.bstart input');
    await app.link('Input.insertText', { text: pathToFileURL(file).href });
    await app.enter();
    await app.until(`document.querySelectorAll('.browser .ttab').length >= ${String(n)} && document.querySelector('.bstage canvas.there')`, 40_000);
    await sleep(1000);
  }
  await stands(app, note, 'three pages, one in view');
  await shut(app, 'browser');
  await stands(app, note, 'three pages, none in view');
  await stands(app, note, 'a while later', { settle: 40_000 });
  await closeAll(app);
  await stands(app, note, 'their session closed', { settle: 40_000 });
}

/** An answer that hardly comes: what the marks of a session at work cost by themselves. */
export async function marks({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  await fresh(app);
  await stands(app, note, 'at rest', { settle: 5000 });
  await say(app, 'load: answer 1 6');
  await begun(app);
  await stands(app, note, 'at work', { settle: 4000, seconds: 10 });
  await app.visible(false);
  await stands(app, note, 'at work, the window hidden', { settle: 4000 });
  await app.visible(true);
}

/** Four members and their lead answering at once, seen and with the window hidden; stopped, and closed. */
export async function crew({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  await fresh(app);
  await stands(app, note, 'a session', { settle: 5000 });
  await say(app, 'load: lead 4');
  await begun(app);
  await stands(app, note, 'four members and their lead', { settle: 5000, seconds: 8 });
  await app.visible(false);
  await stands(app, note, 'the same, the window hidden', { settle: 4000, seconds: 8 });
  await app.visible(true);
  await app.click(input);
  for (let n = 0; n < 4 && (await app.ev("document.querySelector('.msg.note.live') !== null")); n += 1) {
    await app.escape();
    await sleep(400);
  }
  await ended(app);
  await closeAll(app);
  await stands(app, note, 'stopped and closed', { settle: 8000 });
}
