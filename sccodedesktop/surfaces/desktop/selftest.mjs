// The window's self-test: opens the real app on screen with a fake model and an empty home, walks through its parts
// (src/renderer/selftest.ts), keeps a picture of each step and writes a report (report.html) beside them.
// node selftest.mjs build, run, report
// SCCODE_SELFTEST_AREAS=a,b only these areas (src/renderer/selftest/<area>.ts), from a new session
// SCCODE_SELFTEST_AREAS=first the first time it is opened: nothing set up yet. The whole walk ends with it, and with
// SCCODE_SELFTEST_AREAS=theme that the theme follows the system. On a CI computer the system's is really changed for it
// SCCODE_SELFTEST_AREAS=part:1/4 one part of the whole walk, for several computers at the same time (two parts or more)
// SCCODE_SELFTEST_HIDE=1 draw the window off screen
// SCCODE_SELFTEST_SCALE=2 as on a screen of two points for each of the window's (off screen it is one)
// SCCODE_SELFTEST_BARS=1 scroll bars that take up room, as with a mouse and on Windows and Linux (macOS: for this one start)
// SCCODE_SELFTEST_LESS=1 as on a computer that asks for less movement, as those of the CI do
// SCCODE_SELFTEST_APP=<path> an app already packed (scripts/package.mjs --dir) instead of the sources: the .app, the
// program, or the AppImage
// SCCODE_SELFTEST_NO_SANDBOX=1 start Electron without its sandbox (where the sandbox cannot run)
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { example } from './example.mjs';
import { changeable, systemTheme, told } from './src/main/platform/systemtheme.ts';

const here = dirname(fileURLToPath(import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'sccode-selftest-'));
const out = join(root, 'out');
mkdirSync(out);
// Set to nothing by a CI step that names none: as if it were not there.
const areas = process.env.SCCODE_SELFTEST_AREAS || undefined;
const { home, project, env: exampleEnv } = await example(root, { first: areas === 'first' });

const packed = process.env.SCCODE_SELFTEST_APP === undefined ? undefined : resolve(process.env.SCCODE_SELFTEST_APP);
if (packed === undefined && spawnSync(process.execPath, [join(here, 'build.mjs')], { stdio: 'inherit' }).status !== 0) process.exit(1);
const env = { ...process.env, ...exampleEnv, SCCODE_SELFTEST: out, SCCODE_SELFTEST_PROJECT: project };
// Without a graphics card the program that draws ends now and then under Linux and Windows; the third time, there the sixth, the browser would end with it.
const args = [...(process.platform !== 'darwin' ? ['--disable-gpu-process-crash-limit'] : []), ...(packed === undefined ? ['.'] : []), ...(process.env.SCCODE_SELFTEST_SCALE === undefined ? [] : [`--force-device-scale-factor=${process.env.SCCODE_SELFTEST_SCALE}`]), ...(process.env.SCCODE_SELFTEST_LESS === '1' ? ['--force-prefers-reduced-motion'] : []), ...(process.env.SCCODE_SELFTEST_BARS === '1' && process.platform === 'darwin' ? ['-AppleShowScrollBars', 'Always'] : []), ...(process.env.SCCODE_SELFTEST_NO_SANDBOX === '1' ? ['--no-sandbox', '--disable-gpu-sandbox'] : [])];
const electron = packed === undefined ? createRequire(import.meta.url)('electron') : packed.endsWith('.app') ? join(packed, 'Contents/MacOS', basename(packed, '.app')) : packed;
// The theme: the app is opened on a system turned dark, where that may be done.
const system = areas === 'theme' ? await systemTheme() : undefined;
if (system !== undefined) {
  env.SCCODE_SELFTEST_SYSTEM = 'dark';
  // No desktop to ask: then the look of the toolkit is what the app goes by, and only from the start.
  if (!(await system.turn(true)) && process.platform === 'linux') env.GTK_THEME = 'Adwaita:dark';
}
// A packed app is opened from anywhere: nothing of the sources is where it starts.
const begun = Date.now();
const child = spawn(electron, args, { cwd: packed === undefined ? here : root, env, stdio: 'inherit' });
// However long the walk is, a step takes seconds: three minutes without one, and it hangs.
const STILL = 3 * 60_000;
const newest = () => Math.max(begun, ...readdirSync(out).map((name) => statSync(join(out, name)).mtimeMs));
const watch = setInterval(() => Date.now() - newest() > STILL && child.kill(), 5000);
await new Promise((done) => child.on('exit', done));
clearInterval(watch);
await system?.back();
// Its service stays while something runs, and a walk ends with some that does: a card nobody answers, a command without an end.
try {
  process.kill(JSON.parse(readFileSync(join(home, 'service.lock'), 'utf8')).pid);
} catch {
  // It has left: the lock goes with it.
}

const WORDS = {
  bench: '工作台：窗口打開，連上後台服務', 'new-session': '新會話：空的，輸入框在底部', streaming: '正在回答：字到了就排好版', answer: '回答落定：標題、列表、任務勾選、提示塊、表格',
  code: '代碼塊：語言、換行、複製；超過 20 行摺到 12 行', formula: '公式：第一次用到才加載引擎', diagram: '流程圖：畫成圖，頭上有源碼、複製、放大', 'diagram-view': '流程圖鋪滿窗口看',
  away: '往上翻：輸入框上方出現「回到最新」', 'back-to-latest': '點「回到最新」，回到底部', 'follows-while-streaming': '流的時候一直貼在底部', 'to-latest-shown': '「回到最新」出現了', 'back-at-end': '回到了底部', 'to-latest-gone': '按鈕收起了',
  'menu-mode': '輸入框：權限菜單', 'menu-model': '輸入框：模型和思考強度菜單', 'context-bar': '工具行：上下文的圓環打開用量', 'panel-full': '小窗鋪滿', 'escape-twice': '連按兩次 Esc 停止這一輪', 'new-tab': '新開標籤', 'title-menu': '標題欄：點項目的名字，菜單長在它底下', 'title-menu-items': '新建會話、切換分支、打開文件夾、管理項目', 'title-menu-under': '在名字底下，左邊對齊', 'title-projects': '標題欄：從菜單到項目窗口', docked: '小窗停靠在右側，和對話並排',
  'dock-there': '停靠了，小窗沒了', 'dock-beside': '不蓋住對話', 'dock-folded': '折疊成右邊一條', 'dock-strip': '40 寬的一條', todo: '待辦：輸入框上面一行，寫做到幾分之幾、正在做哪一項', 'todo-shown': '那一行在', 'todo-now': '寫著正在做的一項', 'todo-open': '點開是整張單子',
  'todo-list': '四項都在', 'todo-doing': '正在做的那項在轉', 'todo-done': '做完：四項都打勾', 'todo-all-done': '四項都完成', 'todo-folds': '做完、這一輪結束後收成一行', 'card-covers-nothing': '卡片不蓋住對話的最後一行', 'question-colour': '和批准卡同樣的卡，顏色不同', 'answer-kept': '問題和答案留在對話裡',
  members: '派出兩個成員：小窗裡同時在做，批准卡寫著是哪個成員', 'members-two': '兩個成員都在做', 'member-card': '批准卡標出成員', 'member-tell': '做完後對一個成員補充', 'members-ended': '兩個都做完了', 'tell-open': '補充的輸入框打開', 'member-work': '成員自己的標籤頁：看得到它做過的一切', 'member-again': '補充後它接著做',
  'member-tab': '標籤寫成員的名字', 'member-words': '主會話的任務和人的補充都在', 'member-follows': '權限和模型跟主會話，不能在這裡改', 'goal-form': '/goal：在輸入框裡寫，下面一行是預算，兩輪', 'goal-form-open': '那一行出現', 'goal-start-ready': '可以開始', 'goal-pill': '開始後輸入框裡多一顆目標膠囊', 'goal-pill-shown': '膠囊出現',
  'goal-pop': '兩輪跑完：膠囊點開是用量和原因', 'goal-ran-out': '預算用完停下', 'goal-reason': '寫明原因', 'goal-parts': '三項預算各一行，兩輪各一行', 'goal-turn-notes': '對話裡「目标 · 第 2 轮」一行', 'goal-ended': '點結束：膠囊消失', 'goal-pill-gone': '膠囊沒了', 'fn-menu': '輸入框打 /：功能菜單，按用途分組',
  'fn-open': '菜單打開', 'fn-groups': '至少兩組', 'fn-narrow': '打 /压缩：只剩壓縮上下文，字標出來', 'fn-one': '只剩一項', 'fn-mark': '打的字標亮', 'fn-chip': '選「記住」：輸入框裡一個標記，後面接著寫', 'chip-shown': '標記在輸入框裡', 'fn-closed': '菜單關了',
  'fn-sent': '發出去是「记住：…」一句話', 'chip-words-sent': '對話裡是「记住：commits in English」', 'plus-menu': '點 +：短菜單（圖片或文件、技能、壓縮、全部功能）', 'plus-open': '菜單打開', 'plus-mention': '從 + 引用文件：字裡多一個 @，名單打開', 'plus-at': '名單打開了', 'fn-export': '/导出：存成 Markdown', exported: '寫出了文件',
  'fn-fork': '/另开：新會話帶著對話', forked: '多了一個標籤', 'fork-carries': '新會話先顯示帶過來的對話（沒有編輯、撤銷按鈕），再是一行分界', compacted: '壓縮上下文：單獨一輪只寫交接，對話裡一行，點開看摘要', 'compact-line': '對話裡有「已压缩上下文」一行', 'handoff-shown': '交接摘要點開看得見', 'git-branch': '標題欄寫著分支 main', 'git-dirty': '標題欄寫著未提交的數',
  'rail-memory': '按鈕欄：記憶', 'rail-skills': '按鈕欄：技能', 'rail-tasks': '按鈕欄：定時任務', 'rail-settings': '按鈕欄：設置', rail: '左側按鈕欄：九顆，工作台亮著', 'rail-buttons': '九顆按鈕', 'workbench-on': '工作台是當前頁', 'menu-open': '菜單打開了',
  'thinking-in-model-menu': '思考強度在模型菜單裡', 'stopped-by-escape': '停下來了', 'button-missing': '按鈕不在', 'rail-sessions': '按鈕欄：會話',
  thinking: '思考中：一行在動，秒數在走，後面是最後想到的一句', 'thinking-shown': '思考那一行出現了', 'thinking-last-line': '有最後想到的一句', 'thought-kept': '答完收成「已思考 N 秒」',
  approval: '「默认」檔：跑命令前，待批准長在輸入框裡', 'approval-shown': '待批准的卡片在輸入框裡', 'four-answers': '四顆鍵：拒絕、批准、本會話批准、始終批准', 'rule-said': '寫明會保存的規則',
  'approved-for-session': '點了本會話批准：同樣的命令不再問', 'not-asked-again': '沒有再問',
  question: '模型提問：長在輸入框裡，帶選項', 'options-offered': '兩個選項', 'question-answered': '點了第一個選項', 'answer-chosen': '答上了', attachment: '發出去的圖片在對話裡顯示', 'picture-view': '點開圖片看大圖', 'panel-changes': '小窗：改動', 'panel-budget': '小窗：用量和預算', 'panel-memory': '小窗：記憶', light: '淺色主題', error: '自檢中途出錯',
  connected: '連上後台服務', input: '輸入框在', 'session-open': '打開了會話', 'laid-out-while-streaming': '流的時候已經排版（有小標題）', 'turn-ended': '這一輪結束了', 'task-boxes': '任務列表是進度標記，不是方框', 'warning-alert': '警告提示塊', 'table-box': '表格在可橫向滾動的框裡',
  'code-folded': '長代碼摺起來了', 'code-copy': '代碼塊頭上有複製', 'diff-lines': 'diff 整行上底色', 'formula-block': '塊級公式排好了', 'formula-inline': '行內公式排好了', 'diagram-drawn': '流程圖畫出來了', 'diagram-viewer': '查看器打開了',
  'question-shown': '問題出現了', 'picture-in-bubble': '圖片在氣泡裡', 'picture-viewer': '大圖打開了', 'panel-open': '小窗打開了', 'light-theme': '換成了淺色',
};
let results;
try {
  results = JSON.parse(readFileSync(join(out, 'results.json'), 'utf8'));
} catch {
  console.error(`self-test: no results (the window did not finish); pictures so far in ${out}`);
  process.exit(1);
}
Object.assign(WORDS, results.titles);
const checks = results.steps.flatMap((step) => step.checks);
const bad = checks.filter((check) => !check.ok);
const escape = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const html = `<!doctype html><meta charset="utf-8"><title>sccode 自檢</title><style>body{margin:0;padding:24px;font:14px/1.6 system-ui;background:#16181d;color:#e8eaf0}h1{font-size:18px;margin:0 0 4px}.sum{color:#9aa0ad;margin-bottom:20px}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(520px,1fr));gap:20px}figure{margin:0;background:#1f2229;border-radius:12px;overflow:hidden}img{width:100%;display:block;border-bottom:1px solid #2c3039}figcaption{padding:10px 14px}b{display:block;margin-bottom:4px}.ok{color:#5fd38d}.no{color:#ff6b6b}</style>
<h1>sccode 自檢</h1><div class="sum">${escape(results.at)} · ${checks.length - bad.length}/${checks.length} 項通過</div><div class="grid">${results.steps
  .map((step) => `<figure>${step.picture ? `<img src="${escape(step.picture)}" alt="">` : ''}<figcaption><b>${escape(WORDS[step.name] ?? step.name)}</b>${step.checks.map((check) => `<div class="${check.ok ? 'ok' : 'no'}">${check.ok ? '✓' : '✗'} ${escape(WORDS[check.what] ?? check.what)}</div>`).join('')}</figcaption></figure>`)
  .join('')}</div>`;
writeFileSync(join(out, 'report.html'), html);
// How long a start takes, for comparing builds: until the window is drawn, and until it talks to the service.
const log = readdirSync(join(home, 'derived')).filter((name) => /^service-.*\.log$/.test(name)).map((name) => readFileSync(join(home, 'derived', name), 'utf8')).join('');
const met = Date.parse(/^(\S+) a face connected/m.exec(log)?.[1] ?? '') - begun;
console.log(`start: ${results.drawn === undefined ? '' : `window drawn in ${Math.round(results.drawn - begun)} ms, `}service reached in ${met} ms`);
console.log(`self-test: ${checks.length - bad.length}/${checks.length} passed; report ${join(out, 'report.html')}`);
for (const step of results.steps) for (const check of step.checks) if (!check.ok) console.log(`  failed: ${step.name} · ${WORDS[check.what] ?? check.what}`);
// Beside a check that is red for its time: whether the service stood still then, and whether it was at work or had no time given.
for (const [, at, held] of log.matchAll(/^(\S+) (the service answered nothing for .*)$/gm)) console.log(`${at} ${held}`);
if (results.ended !== true) console.log(`  the window ended before the walk did, after ${results.steps.at(-1)?.name}`);
// The service starts once, and once more after the step that makes it fail: any other end is a fault of its own.
const starts = log.match(/ started \(process \d+\)$/gm)?.length ?? 0;
const meant = 1 + (results.steps.some((step) => step.name === 'term-fell') ? 1 : 0);
if (starts !== meant) {
  console.log(`  the service was started ${starts} times, not ${meant}: see ${join(home, 'derived')}`);
  // How each of them ended, with what it said last: on another computer this is all there is to read.
  const lines = log.trimEnd().split('\n');
  const told = new Set(lines.flatMap((line, at) => (/ the service \(process \d+\) ended |could not be started/.test(line) ? Array.from({ length: 12 }, (_, back) => at - back) : [])));
  for (const at of [...told].filter((one) => one >= 0).sort((a, b) => a - b)) console.log(`    ${lines[at].slice(0, 300)}`);
}
const good = bad.length === 0 && results.ended === true && starts === meant;
/** One area in a start of its own; says whether it was well. */
const alone = (area) => {
  const itself = [process.execPath, fileURLToPath(import.meta.url)];
  const { command: [program, ...rest], env: more } = area === 'theme' && changeable() ? told(itself, join(root, 'config')) : { command: itself, env: {} };
  return spawnSync(program, rest, { env: { ...process.env, ...more, SCCODE_SELFTEST_AREAS: area }, stdio: 'inherit' }).status === 0;
};
const ends = areas === undefined || areas.startsWith('part:1/') ? ['first', 'theme'].map(alone) : [];
process.exit(good && ends.every(Boolean) ? 0 : 1);
