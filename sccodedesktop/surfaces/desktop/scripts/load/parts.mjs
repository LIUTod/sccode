// What is measured under load, part by part (../load.mjs). Each is given the app, the home and `note`, and does what a
// person does; `note(name, value)` keeps a number under the name `lines.mjs` has its line for. `rate`: how many times
// slower the page's thread runs than this computer's.
import { sleep } from './app.mjs';
import { CHANGED, FILES, LINES, muchChanged, TURNS } from './home.mjs';
import { COUNTED } from './timers.mjs';

const text = (selector, words) => `([...document.querySelectorAll(${JSON.stringify(selector)})].find((one) => one.textContent.includes(${JSON.stringify(words)})))`;
const shown = (words) => `document.querySelector('.chat')?.textContent.includes(${JSON.stringify(words)})`;
const tab = (id) => `.tab[data-session="${id}"]`;
const keeps = (project, tabs) => ({ tabs, projects: [project], corner: 'tr', docked: [], defaults: { mode: 'trust' } });
const input = '.capsule textarea';
const middle = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const CMD = { modifiers: process.platform === 'darwin' ? 4 : 2 };
const tell = 'window.load.pressed()';

/** The frames while something went on: the slowest of twenty, the longest between two of them, the longest the page's thread was held. */
const frames = (note, name, seen) => {
  note(`${name}: frame, p95 ms`, seen.work.p95);
  note(`${name}: longest frame, ms`, Math.max(seen.work.max, seen.gap.max));
  note(`${name}: longest task, ms`, seen.long.max);
  note(`${name}: frames missed, %`, Math.round((seen.gap.missed / Math.max(1, seen.frames)) * 1000) / 10);
};
const keys = async (app, note, name) => {
  const { shown: total, work } = await app.ev(tell);
  note(`${name}: key to frame, p95 ms`, total.p95);
  note(`${name}: key to frame, longest ms`, total.max);
  note(`${name}: work for a key, p95 ms`, work.p95);
};
/** Something opened by one press: how long until it is there, and the longest the page's thread was held for it. */
async function opened(app, note, name, press, holds, after = 600) {
  let ms;
  const seen = await app.during(async () => {
    ms = await app.timed(press, holds);
    await sleep(after);
  });
  note(`${name}: ms`, ms);
  note(`${name}: longest task, ms`, seen.long.max);
}
/** Letters into a box where they are looked for as they come. */
async function searched(app, note, name, words) {
  await sleep(500);
  await app.ev(tell);
  const seen = await app.during(async () => {
    await app.type(words);
    await sleep(600);
  });
  await keys(app, note, name);
  note(`${name}: longest task, ms`, seen.long.max);
}
/** The box that scrolls around or in what is found, marked so it can be found again. */
const marked = (app, find) => app.ev(`(() => { document.querySelector('[data-measured]')?.removeAttribute('data-measured'); const has = (one) => one.scrollHeight > one.clientHeight + 100 && /auto|scroll/.test(getComputedStyle(one).overflowY); const at = document.querySelector(${JSON.stringify(find)}); let one = at; while (one && !has(one)) one = one.parentElement; one ??= [...at.querySelectorAll('*')].find(has); one?.setAttribute('data-measured', ''); return one != null; })()`);
/** Goes down the marked list until a row with these words is drawn in it. */
async function reach(app, find) {
  await app.ev("document.querySelector('[data-measured]').scrollTop = 0");
  for (let n = 0; n < 200; n += 1) {
    await sleep(60);
    if (await app.ev(`${find} !== undefined`)) return;
    await app.ev("(() => { const box = document.querySelector('[data-measured]'); box.scrollTop += box.clientHeight * 0.8; })()");
  }
  throw new Error(`not in the list: ${find}`);
}
const drag = (app, find, from, to, seconds) => app.ev(`window.load.drag(${JSON.stringify(find)}, ${from}, ${to}, ${seconds})`);

/** Typed the plain way, and composed as Chinese is: `[what is typed, what it becomes]`. */
const WORDS = 'also check the retry of the upload ';
const COMPOSED = [['zhege', '这个'], ['chaoshi', '超时'], ['yeyao', '也要'], ['jiaru', '加入'], ['ceshi', '测试']];
async function typing(app, note, name) {
  await app.click(input);
  await sleep(300);
  await app.ev(tell);
  await app.type(WORDS);
  await app.compose(COMPOSED);
  await sleep(300);
  await keys(app, note, `type, ${name}`);
  await app.ev(`document.querySelector(${JSON.stringify(input)}).select()`);
  await app.key('Backspace', { keyCode: 8 });
}

/** The page a new session begins from: the workbench has no input of its own. */
async function begin(app) {
  await app.click('.tab-add');
  await app.until("document.querySelector('.new-page')");
  await sleep(300);
}

/** Words said in the session in front, by the keyboard. */
async function say(app, words) {
  await app.click(input);
  await app.link('Input.insertText', { text: words });
  await app.enter();
}
const ended = (app, ms) => app.until("!document.querySelector('.chat .turn-line') && !document.querySelector('.tab.on .dot.running')", ms);

/** A session of 3,000 turns with long outputs: opened, gone through, found in, and an answer streaming into it. */
export async function turns({ app, made, note }) {
  const id = made.hard.turns;
  const last = '末行：三千轮';
  await app.reload(keeps(made.project, []));
  await app.until(text('.bench-row', '三千轮'));
  await sleep(1000);
  const find = async (words) => {
    await app.key('k', { code: 'KeyK', keyCode: 75, ...CMD });
    await app.until("document.querySelector('.ses-find input')");
    await app.link('Input.insertText', { text: words });
    await app.until(`document.querySelector('.ses .hist-row')?.textContent.includes(${JSON.stringify(words)})`);
    await sleep(300);
  };
  // What is new among the notes is told in the first one that is opened, which waits for all of it.
  await find('一轮三百步的会话');
  await app.enter();
  await sleep(1500);
  await app.click('.rail [data-rail="bench"]');
  await sleep(500);
  await find('三千轮的会话');
  // Its end is there first, and all of it a little later (`opening.ts`).
  let all;
  await opened(app, note, 'open 3,000 turns', async () => {
    await app.enter();
    all = app.timed(undefined, "document.querySelector('.chat .col:not([inert]) [data-entry]') !== null");
  }, shown(last));
  note('open 3,000 turns: all of it, ms', await all);
  const there = [];
  await app.click('.rail [data-rail="bench"]');
  await sleep(300);
  const switched = await app.during(async () => {
    for (let n = 0; n < 5; n += 1) {
      there.push(await app.timed(() => app.click(tab(id)), shown(last)));
      await sleep(250);
      await app.click('.rail [data-rail="bench"]');
      await sleep(250);
    }
  });
  note('its tab again: ms', middle(there));
  note('its tab again: longest task, ms', switched.long.max);
  await app.click(tab(id));
  await sleep(500);
  frames(note, 'wheel through it', await app.during(async () => {
    await app.scroll('.chat', 30_000, 6000);
    await app.scroll('.chat', -15_000, 12_000);
  }));
  frames(note, 'scrollbar over all of it', await app.during(async () => (all = await drag(app, '.chat', 1, 0, 8))));
  note('scrollbar over all of it: frames with empty room, %', Math.round((all.empty / all.frames) * 1000) / 10);

  await app.key('f', { code: 'KeyF', keyCode: 70, ...CMD });
  await app.until("document.querySelector('.find-bar input, .findbar input')");
  await searched(app, note, 'find in it', '第 1234 处');
  await app.escape();
  await opened(app, note, 'its turns', () => app.click('.tools [data-tool="turns"]'), `document.querySelector('.panel')?.textContent.includes('继续第 ${TURNS} 处')`);
  await app.escape();
  await sleep(400);

  // Words streaming into it, and typing meanwhile.
  await app.click('.to-latest').catch(() => undefined);
  await sleep(600);
  await say(app, 'load: answer 5');
  await app.until("document.querySelector('.chat .turn-line')");
  await app.click(input);
  await app.ev(tell);
  const streaming = await app.during(async () => {
    await sleep(2000);
    await app.type('while it is streaming, a few words more ');
    await app.compose(COMPOSED);
  });
  frames(note, 'stream into it', streaming);
  note('stream into it: thread at work, %', streaming.busy);
  await keys(app, note, 'type while it streams');
  await ended(app, 60_000);
  // A step each time words this short are over: what each line of the record costs in a session this long.
  await say(app, 'load: work 12');
  await app.until("document.querySelector('.chat .turn-line')");
  const steps = await app.during(() => ended(app, 60_000));
  frames(note, 'steps into it', steps);
  note('steps into it: thread at work, %', steps.busy);
}

/** One answer of 200 KB: streaming, read further up meanwhile, landing in the record, opened again. */
export async function answer({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  await begin(app);
  await say(app, 'load: answer 200 4000');
  await app.until("document.querySelector('.chat .turn-line') && document.querySelectorAll('.msg.agent').length > 0");
  frames(note, 'stream 200 KB, its end in view', await app.during(() => sleep(12_000)));
  await app.scroll('.chat', 2500, 4000);
  await sleep(400);
  await app.ev("window.load.hold('.chat', '.msg.agent .md p, .msg.agent .md li')");
  await app.click(input);
  await app.ev(tell);
  const away = await app.during(async () => {
    await sleep(8000);
    await app.type('while it is streaming, a few words more ');
    await sleep(4000);
  });
  frames(note, 'stream 200 KB, read further up', away);
  note('stream 200 KB, read further up: thread at work, %', away.busy);
  await keys(app, note, 'type while 200 KB stream');
  frames(note, 'the end of it, and into the record', await app.during(() => ended(app, 120_000).then(() => sleep(1500))));
  const held = await app.ev('window.load.released()');
  note('what is read meanwhile: moved, px', held.moved);
  note('what is read meanwhile: frames without it', held.lost);

  // Another one of the same length, read from the disk.
  const { answer: id } = made.hard;
  await app.click('.rail [data-rail="bench"]');
  await app.until(text('.bench-row', '一条很长'));
  await opened(app, note, 'open 200 KB', () => app.click(text('.bench-row', '一条很长')), `document.querySelector('.tab.on')?.dataset.session === '${id}' && document.querySelectorAll('.chat .msg.agent .md > *').length > 5`);
  const there = [];
  const switched = await app.during(async () => {
    for (let n = 0; n < 5; n += 1) {
      await app.click('.rail [data-rail="bench"]');
      await sleep(250);
      there.push(await app.timed(() => app.click(tab(id)), `document.querySelector('.tab.on')?.dataset.session === '${id}' && ${shown('刷新令牌')}`));
      await sleep(250);
    }
  });
  note('its tab again: ms', middle(there));
  note('its tab again: longest task, ms', switched.long.max);
  frames(note, 'scrollbar over 200 KB', await app.during(() => drag(app, '.chat', 1, 0, 5)));
  await typing(app, note, '200 KB in view');
}

/** Six sessions writing at once, each with three members at work. */
export async function six({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  const ids = [];
  for (let n = 1; n <= 6; n += 1) {
    await begin(app);
    await say(app, 'load: lead 3');
    await app.until(`document.querySelectorAll('.tab-list .tab[data-session]').length >= ${String(n)} && document.querySelector('.chat .turn-line')`);
    ids.push(await app.ev("document.querySelector('.tab.on').dataset.session"));
  }
  await sleep(2000);
  const seen = await app.during(() => sleep(6000));
  frames(note, 'six with three members', seen);
  note('six with three members: thread at work, %', seen.busy);
  await typing(app, note, 'six at work');
  const times = [];
  // Its last answer in full from the first, not from its beginning again; and its end in view, as it was left.
  const last = "[...document.querySelectorAll('.chat .msg.agent')].at(-1)?.textContent.length ?? 0";
  let [again, lost] = [0, 0];
  const along = await app.during(async () => {
    for (let n = 0; n < 24; n += 1) {
      const id = ids[(n * 5) % 6];
      times.push(await app.timed(() => app.click(tab(id)), `document.querySelector('.tab.on')?.dataset.session === '${id}' && document.querySelectorAll('.chat .msg').length > 0`));
      const first = await app.ev(last);
      await sleep(300);
      if ((await app.ev(last)) - first > 600) again += 1;
      if (await app.ev("document.querySelector('.to-latest') !== null")) lost += 1;
    }
  });
  note('from tab to tab: answers begun again, times', again);
  note('from tab to tab: its end lost, times', lost);
  frames(note, 'from tab to tab', along);
  note('from tab to tab: ms', middle(times));
  const before = await app.service();
  const from = performance.now();
  await sleep(4000);
  note('six with three members: the service, % of a core', Math.round((((await app.service()).seconds - before.seconds) / ((performance.now() - from) / 1000)) * 1000) / 10);
  // Its members open beside it.
  await app.click('.tools [data-tool="members"]');
  await app.until("document.querySelector('.panel')");
  frames(note, 'its members in view', await app.during(() => sleep(4000)));
  await app.escape();
  // The page hidden behind another window: all goes on but the drawing.
  await app.visible(false);
  await sleep(4000);
  await app.visible(true);
  frames(note, 'shown again', await app.during(() => sleep(1500)));
}

/** Twelve sessions at work, two of them with three members, all on the workbench. */
export async function stage({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  for (let n = 1; n <= 12; n += 1) {
    await begin(app);
    await say(app, n > 10 ? 'load: lead 3' : 'load: work 400');
    await app.until(`document.querySelectorAll('.tab-list .tab[data-session]').length >= ${String(n)} && document.querySelector('.chat .turn-line')`);
  }
  await app.key('1', { code: 'Digit1', keyCode: 49, ...CMD });
  await app.until("document.querySelectorAll('.bench .st-card').length >= 12");
  await sleep(2500);
  const seen = await app.during(() => sleep(8000));
  frames(note, 'twelve on the workbench', seen);
  note('twelve on the workbench: thread at work, %', seen.busy);
  console.log(`      script ${String(seen.script)}, styles ${String(seen.style)}, laying out ${String(seen.layout)}; laid out ${String(seen.layouts)} times`);
}

/** Three thousand sessions, sixty tabs, twenty projects. */
export async function many({ app, made, note }) {
  const tabs = made.few.slice(0, 60);
  note('start: ms to typing', app.ready);
  const from = Date.now();
  await app.reload(keeps(made.project, tabs));
  await app.until("document.querySelector('.bench .bench-row')");
  note('workbench: ms from loading', Date.now() - from);
  await sleep(4000);
  const show = (tool) => `.rail [data-tool="${tool}"]`;
  const close = async () => {
    await app.escape();
    await sleep(500);
  };
  await opened(app, note, 'sessions', () => app.click(show('sessions')), "document.querySelectorAll('.ses .hist-row').length > 5");
  await marked(app, '.ses .windowed');
  frames(note, 'scrollbar over the sessions', await app.during(() => drag(app, '[data-measured]', 0, 1, 5)));
  await close();

  await opened(app, note, 'sessions at a key', () => app.key('k', { code: 'KeyK', keyCode: 75, ...CMD }), "document.querySelectorAll('.ses .hist-row').length > 5");
  await searched(app, note, 'type in the sessions', 'session.ts');
  // Words that stand only deep in one conversation: found by the service, not in the names.
  await app.ev("document.querySelector('.ses-find input').select()");
  await opened(app, note, 'search in what was said', () => app.link('Input.insertText', { text: '第 1234 处' }), text('.ses .hist-row', '继续第 1234 处'));
  await close();
  await close();
  await sleep(500);

  await opened(app, note, 'usage', () => app.click('.rail [data-tool="usage"]'), "document.querySelector('.use-days, .usage')");
  await close();
  await opened(app, note, 'projects', () => app.click('.link[data-tool="projects"]'), "document.querySelector('.panel')?.textContent.includes('project-03')");
  await close();

  const all = [];
  const along = await app.during(async () => {
    for (const id of [...tabs.slice(0, 6), ...tabs.slice(50, 56)]) {
      all.push(await app.timed(() => app.click(tab(id)), `document.querySelector('.tab.on')?.dataset.session === '${id}' && document.querySelectorAll('.chat .msg').length > 2`));
      await sleep(200);
    }
  });
  note('from tab to tab of 60: ms', middle(all));
  frames(note, 'from tab to tab of 60', along);
  await typing(app, note, '60 tabs');
  // An answer in one of them, with all of these there.
  await say(app, 'load: answer 3');
  await app.until("document.querySelector('.chat .turn-line')");
  const streaming = await app.during(() => sleep(5000));
  frames(note, 'stream with 60 tabs', streaming);
  note('stream with 60 tabs: thread at work, %', streaming.busy);
}

/** 400 files changed, one of them in 30,000 lines; a folder of 50,000 files. */
export async function changes({ app, made, note }) {
  muchChanged(made);
  await app.reload(keeps(made.project, []));
  await sleep(1000);
  await begin(app);
  await say(app, 'load: turn 1');
  await app.until(shown('已处理第 1 处'));
  await ended(app);
  await app.click('.tools [data-tool="changes"]');
  await app.until("document.querySelector('.panel .segmented')");
  await sleep(600);
  await opened(app, note, `${CHANGED + 1} files not committed`, () => app.click(text('.panel .segmented button', '未提交')), "document.querySelectorAll('.review .file-row').length > 5");
  await app.click('.panel [data-act="full"]').catch(() => undefined);
  await sleep(600);
  await marked(app, '.review .file-row');
  frames(note, 'scrollbar over the files', await app.during(() => drag(app, '[data-measured]', 0, 1, 3)));
  await reach(app, text('.review .file-row', 'part-120.ts'));
  await opened(app, note, 'change of a few lines', () => app.click(text('.review .file-row', 'part-120.ts')), "document.querySelector('.file-head')?.textContent.includes('part-120.ts') && document.querySelector('.review .dr')");
  await reach(app, text('.review .file-row', 'large.ts'));
  await opened(app, note, `change of ${LINES.toLocaleString('en')} lines`, () => app.click(text('.review .file-row', 'large.ts')), "document.querySelector('.file-head')?.textContent.includes('large.ts') && document.querySelector('.review .dr')", 2500);
  await marked(app, '.review .dr');
  frames(note, `scrollbar over ${LINES.toLocaleString('en')} lines`, await app.during(() => drag(app, '[data-measured]', 0, 1, 5)));
  // From change to change, held down.
  frames(note, 'from change to change', await app.during(async () => {
    for (let n = 0; n < 15; n += 1) {
      await app.key('p', { code: 'KeyP', keyCode: 80, text: 'p' });
      await sleep(100);
    }
  }));
  await app.escape();
  await app.escape();
  await app.until("!document.querySelector('.panel')");
  await sleep(300);

  await app.click('.tools [data-tool="files"]');
  await app.until(text('.tree-row', 'entries'));
  await sleep(1500);
  await opened(app, note, `folder of ${FILES.toLocaleString('en')} files`, () => app.click(text('.tree-row', 'entries')), text('.tree-row', 'entry-000'), 1500);
  await marked(app, '.tree-row');
  frames(note, `scrollbar over ${FILES.toLocaleString('en')} files`, await app.during(() => drag(app, '[data-measured]', 0, 1, 5)));
  await app.click('.fs-find input');
  // From the first letter until names stand there, not only until the next frame.
  await app.ev(`(() => { const box = document.querySelector('.fs-find input'); box.addEventListener('keydown', () => { const from = performance.now(); const look = () => (document.querySelector('.fs-tree .tree-row .dim') === null ? requestAnimationFrame(look) : (window.namesThere = performance.now() - from)); requestAnimationFrame(look); }, { once: true }); })()`);
  await searched(app, note, 'find a file', 'entry-049');
  note('find a file: first names there, ms', Math.round(await app.ev('window.namesThere')));
}

/** A command that prints without end, typing meanwhile, and its end by Ctrl+C. */
export async function terminal({ app, made, note }) {
  await app.reload(keeps(made.project, []));
  await sleep(1000);
  await begin(app);
  await say(app, 'load: turn 1');
  await app.until(shown('已处理第 1 处'));
  await ended(app);
  await app.click('.tools [data-tool="terminal"]');
  await app.until("document.querySelector('.tbox .xterm')");
  await sleep(1500);
  await app.click('.tbox');
  const before = await app.service();
  const from = performance.now();
  // Bounded, should its end not come: some three minutes of it.
  await app.link('Input.insertText', { text: "yes 'src/auth/session.ts: warning, a line printed over and over 0123456789' | head -c 3000000000" });
  await app.enter();
  await sleep(500);
  const printing = await app.during(() => sleep(5000));
  frames(note, 'terminal printing', printing);
  note('terminal printing: thread at work, %', printing.busy);
  await typing(app, note, 'a terminal printing');
  const now = await app.service();
  note('terminal printing: the service, % of a core', Math.round(((now.seconds - before.seconds) / ((performance.now() - from) / 1000)) * 1000) / 10);
  note('terminal printing: the service, MB more', Math.round(now.megabytes - before.megabytes));
  await app.click('.tbox');
  await sleep(300);
  // At its prompt again it takes the next line, which ends the shell: what the window says of it can be read.
  note('Ctrl+C, then the next command: ms', await app.timed(async () => {
    await app.key('c', { code: 'KeyC', keyCode: 67, modifiers: 2 });
    await app.link('Input.insertText', { text: 'exit 0' });
    await app.enter();
  }, "document.querySelector('.ttab .dot.ok')"));
}

/** Two hundred sessions opened and closed, then two hours' worth of turns in one: what stays. And what goes on once all is still. */
export async function aging({ app, made, note, opens = 200, turns: many = 400 }) {
  await app.reload(keeps(made.project, []), COUNTED);
  await sleep(3000);
  const memory = async () => {
    await sleep(1500);
    await app.counters({ collect: true });
    await sleep(500);
    const now = await app.counters({ collect: true });
    const timers = await app.ev('window.timersNow()');
    const service = await app.service();
    return { 'heap, MB': Math.round(now.JSHeapUsedSize / 104857.6) / 10, nodes: now.Nodes, listeners: now.JSEventListeners, timers: timers.repeat + timers.once, 'service heap, MB': Math.round(service.heap * 10) / 10, 'service, MB': Math.round(service.megabytes), 'service open things': Object.values(service.open).reduce((sum, one) => sum + one, 0) };
  };
  const told = (name, now) => Object.entries(now).forEach(([what, value]) => note(`${name}: ${what}`, value));
  const visit = async (n) => {
    const id = made.few[n];
    await app.key('k', { code: 'KeyK', keyCode: 75, ...CMD });
    await app.until("document.querySelector('.ses-find input')");
    await app.link('Input.insertText', { text: `第 ${String(n + 1)} 件` });
    await app.until(`document.querySelector('.ses .hist-row')?.textContent.includes('第 ${String(n + 1)} 件')`);
    await app.enter();
    await app.until(`document.querySelector('.tab.on')?.dataset.session === '${id}' && document.querySelectorAll('.chat .msg').length > 0`);
    await app.click(`${tab(id)} .x`);
    await app.until(`!document.querySelector('${tab(id)}')`);
    await app.escape();
  };
  for (let n = 0; n < 20; n += 1) await visit(n);
  const first = await memory();
  told('20 sessions opened and closed', first);
  for (let n = 20; n < opens; n += 1) await visit(n);
  const then = await memory();
  told(`${String(opens)} sessions opened and closed`, then);

  await begin(app);
  const turn = async (n) => {
    await say(app, `load: turn ${String(n)}`);
    await app.until(`document.querySelector('.chat')?.textContent.includes('已处理第 ${String(n)} 处') && !document.querySelector('.chat .turn-line')`);
  };
  for (let n = 1; n <= many; n += 1) await turn(n);
  told(`${String(many)} turns`, await memory());
  await app.ev(tell);
  frames(note, `turn ${String(many + 1)}`, await app.during(() => turn(many + 1)));
  await app.click('.tab.on .x');
  await sleep(1000);
  const closed = await memory();
  told('that session closed', closed);
  for (const what of ['heap, MB', 'nodes', 'listeners', 'timers', 'service heap, MB']) note(`from 20 sessions to the end: ${what.replace(', MB', '')} grown, %`, Math.round((closed[what] / first[what] - 1) * 1000) / 10);
  await still(app, note, 'after all of it', 20);
}

/** What the app uses while nothing happens. */
async function still(app, note, name, seconds) {
  // The slowdown itself keeps a processor busy: without it.
  await app.slowed(1);
  const before = new Map((await app.processes()).map((one) => [one.pid, one]));
  const page = await app.counters();
  const from = performance.now();
  await sleep(seconds * 1000);
  const took = (performance.now() - from) / 1000;
  const kinds = {};
  for (const one of await app.processes()) kinds[one.kind] = (kinds[one.kind] ?? 0) + ((one.seconds - (before.get(one.pid)?.seconds ?? 0)) / took) * 100;
  const now = await app.counters();
  const round = (value) => Math.round(value * 100) / 100;
  note(`idle, ${name}: processor, % of a core`, round(Object.values(kinds).reduce((sum, one) => sum + one, 0)));
  for (const [kind, share] of Object.entries(kinds)) if (share >= 0.02) note(`idle, ${name}: ${kind}, %`, round(share));
  note(`idle, ${name}: the page's thread, %`, round(((now.TaskDuration - page.TaskDuration) / took) * 100));
  note(`idle, ${name}: animations`, await app.ev("document.getAnimations().filter((one) => one.playState === 'running').map((one) => one.animationName ?? one.transitionProperty ?? 'other').join(' ') || 'none'"));
}

/** Nothing going on, the workbench or a long session in front, then hidden. */
export async function idle({ app, made, note }) {
  await app.reload(keeps(made.project, [made.hard.turns, ...made.few.slice(0, 8)]));
  // Half a minute after it starts the service looks over the earlier sessions, once: measured after that.
  await sleep(90_000);
  await still(app, note, 'the workbench', 20);
  await app.click(tab(made.hard.turns));
  await sleep(15_000);
  await still(app, note, '3,000 turns', 20);
  await app.visible(false);
  await sleep(4000);
  await still(app, note, 'hidden', 20);
}
