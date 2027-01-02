/**
 * The terminals' walk: the person opens one and types in it with the real keyboard's events; the agent opens one with
 * a full-screen program, and what it read is compared with what the window draws; the person takes it over and gives it
 * back; the session is left and come back to; words are found, selected, handed to the input; one at work is closed.
 */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { actions, getState } from '../store.ts';
import { terminals, terms, type TerminalView } from '../terminals.ts';
import { TermView, themeOf } from '../termview.ts';
import { limit } from './card.ts';
import { approveAll, numbered, pause, present, running, slashed, until, type AreaWalk } from './kit.ts';

const mac = bridge.platform === 'darwin';
const windows = bridge.platform === 'win32';
const key = async (code: string, ...held: string[]): Promise<void> => {
  await bridge.call('terminal.selftest-key', code, held);
  await pause(12);
};
const type = async (text: string): Promise<void> => {
  for (const letter of text) await key(letter);
};
const enter = (): Promise<void> => key('Enter');
const text = (whole = false): string => TermView.current?.text(whole) ?? '';
const shows = (what: string, ms = 8000): Promise<boolean> => until(() => text(true).includes(what), ms);
const click = (selector: string): void => {
  const element = document.querySelector<HTMLElement>(selector);
  element?.focus();
  element?.click();
};
const here = (): readonly TerminalView[] => terms.get().all.filter((one) => one.project === getState().sessions[getState().active]?.project);
/** Until what is written there has kept still for a moment: the shell has drawn its prompt, and nothing more comes by itself. */
const settled = async (): Promise<void> => {
  for (let round = 0, was = ''; round < 20 && was !== text(true); round += 1) {
    was = text(true);
    await pause(250);
  }
};
/** Whole on the page, over the input. */
const inPage = (selector: string): boolean => {
  const box = document.querySelector(selector)?.getBoundingClientRect();
  const input = document.querySelector('.composer')?.getBoundingClientRect();
  return box !== undefined && input !== undefined && box.width > 300 && box.top >= 0 && box.right <= window.innerWidth && box.bottom <= input.top + 1;
};
const inside = (): boolean => document.activeElement?.closest('.terminal .tbox') != null;
/** Asks the fake model, saying yes to every key, until its turn has ended. */
async function turn(words: string): Promise<boolean> {
  await actions.send(words);
  await until(running, 10_000);
  return until(() => (approveAll(), !running()), 60_000);
}
/** From a key's event to its letter on the screen's grid (`there`), and to the end of its drawing, for a run of letters. */
async function latency(letters: string): Promise<{ readonly there: number[]; readonly drawn: number[] }> {
  const term = TermView.current?.term;
  const there: number[] = [];
  const drawnAt: number[] = [];
  if (term === undefined) return { there, drawn: drawnAt };
  for (const letter of letters) {
    let pressed = 0;
    const heard = (event: KeyboardEvent): void => void (pressed = event.timeStamp);
    window.addEventListener('keydown', heard, { capture: true, once: true });
    const { active } = term.buffer;
    const was = `${String(active.cursorX)} ${String(active.cursorY)}`;
    const moved = (): boolean => `${String(active.cursorX)} ${String(active.cursorY)}` !== was;
    let parsed = 0;
    const echo = term.onWriteParsed(() => {
      if (parsed === 0 && moved()) parsed = performance.now();
    });
    const drawn = new Promise<boolean>((done) => {
      const over = term.onRender(() => {
        if (!moved()) return;
        over.dispose();
        done(true);
      });
    });
    await key(letter);
    const came = await Promise.race([drawn, pause(500).then(() => false)]);
    echo.dispose();
    drawnAt.push(came ? performance.now() - pressed : Infinity);
    there.push(parsed === 0 ? Infinity : parsed - pressed);
    await pause(40);
  }
  return { there: there.sort((a, b) => a - b), drawn: drawnAt.sort((a, b) => a - b) };
}
/** Every line of the screen the window draws stands in what the agent was given. */
const agrees = (given: string): boolean => {
  const lines = text().split('\n').map((line) => line.trim()).filter((line) => line !== '');
  const other = lines.filter((line) => !given.includes(line));
  if (lines.length <= 5 || other.length > 0) console.warn(`not in what the agent read: ${JSON.stringify(other)}; it read ${JSON.stringify(given)}`);
  return lines.length > 5 && other.length === 0;
};
const results = (): string[] => (getState().sessions[getState().active]?.lines ?? []).flatMap((line) => (line.kind === 'result' && line.text !== undefined ? [line.text] : []));

export const walk: AreaWalk = {
  titles: {
    'term-open': '終端：從工具行打開，沒有終端時自動開一個，光標在裡面',
    'term-one': '標籤行有一個終端，編號 1',
    'term-inside': '光標在終端裡',
    'term-typed': '人敲的命令顯示輸出（真的按鍵事件）',
    'term-output': '輸出在畫面上',
    'term-fast': '按鍵到畫好的中位數不到 16 毫秒',
    'term-colours': '16 色、中日韓文字、制表符、表情、鏈接',
    'term-aligned': '中英文混排，兩邊的豎線對齊',
    'term-escape': 'Esc 和 Ctrl+C 歸終端裡的程序：程序收到，小窗還開著',
    'term-kept': '切到別的會話再回來：畫面一樣',
    'term-same': '回來後的內容和離開前相同',
    'term-agent': 'Agent 打開全屏程序：標籤寫著 Agent，切到前面',
    'term-front': '2 號終端在前面，標著 Agent',
    'term-agrees': 'Agent 讀到的和畫面一致',
    'term-steps': '對話裡寫成一步一步：打開、按鍵、讀取',
    'term-quiet': '前台程序多久沒有輸出',
    'term-taken': '人一輸入即接手：橙色邊框，可交還',
    'term-taken-mark': '標籤改成「已接手」',
    'term-moved': '人的按鍵到了程序裡',
    'term-refused': '接手期間 Agent 的按鍵被拒絕，告訴它原因',
    'term-glance-there': '窗口關著時，Agent 用終端會出現懸浮小窗；人接手時不出現', 'term-glance-quiet': '光標和終端的大小都沒有變', 'term-glance-ink': '懸浮小窗裡的終端有和大窗口一樣的顏色',
    'term-back': '交還之後 Agent 可以再輸入',
    'term-back-out': '交還後光標回到輸入框，不會誤接手',
    'term-find': '查找：標出全部，寫著第幾個',
    'term-find-count': '有數目',
    'term-find-escape': 'Esc 只關查找，小窗還在',
    'term-menu': '更多菜單：全部終端、查找、清屏、字號、固定',
    'term-menu-open': '菜單打開',
    'term-menu-whole': '菜單整個看得見，沒有被小窗切掉',
    'term-split': '兩個終端同時看：第二個在下面',
    'term-split-two': '兩張畫面，第二格寫著是哪個',
    'term-swapped': '「換到主位」：兩格對調',
    'term-swapped-front': '原來的第二個在前面，原來的第一個在第二格',
    'term-split-wide': '鋪滿時兩格左右並排',
    'term-split-beside': '左右並排',
    'term-news': '看著 1 號時 2 號有新輸出：標籤上一個灰點',
    'term-news-dot': '2 號有灰點，前面的沒有',
    'term-news-seen': '看過以後點就沒了',
    'term-selected': '選中文字：加到對話、複製',
    'term-selected-pop': '選區旁邊有兩個按鈕',
    'term-handed': '加到對話：輸入框上方一個附件，寫著哪個終端、幾行',
    'term-handed-chip': '附件在',
    'term-pasted': '複製一行，從菜單粘貼到命令裡執行',
    'term-paste-ran': '粘貼的文字成了命令的一部分並執行',
    'term-elsewhere': '人的光標在 1 號，Agent 在 2 號輸入：一行提示',
    'term-elsewhere-said': '寫明 Agent 在幾號終端',
    'term-elsewhere-stays': '前面的終端沒有被換走',
    'term-many': '九個終端：標籤行可滾動',
    'term-many-reach': '新建和更多始終夠得著',
    'term-many-front': '前面那個的標籤在視野裡',
    'term-close': '關閉有程序在跑的終端：先問',
    'term-close-asked': '寫明會結束哪個程序',
    'term-closed': '點「關閉終端」後終端沒了，前一個在前面',
    'term-gone': '少了一個',
    'term-full': '鋪滿整頁',
    'term-wider': '列數跟著變多，提示符還在',
    'term-dock': '停靠在右側',
    'term-docked': '停靠的窗口裡有終端',
    'term-light': '淺色主題',
    'term-narrow': '窄窗口：標籤、畫面、提示都放得下',
    'term-fits': '沒有伸出窗口',
    'term-fell': '後台服務出錯退出：重新啟動後說一次，寫明結束了幾個終端',
    'term-fell-said': '頂上一條，寫著意外停止、已重新啟動、2 個終端已結束',
    'term-ended': '終端小窗列出已結束的，各有名字和文件夾',
    'term-ended-two': '兩行，各有「重新打開」',
    'term-ended-narrow': '窄窗口，淺色：一樣放得下',
    'term-ended-fits': '沒有伸出窗口',
    'term-again': '點「重新打開」：在同一個文件夾裡是新的終端，那一行沒了',
    'term-again-there': '新終端在 tools 文件夾，光標在裡面',
    'term-again-left': '還剩一行',
    'term-none': '全部關閉：寫明沒有打開的終端',
    'term-none-said': '有「打開終端」按鈕',
  },
  async run({ step, failed }) {
    // A session of its own, in the project its programs are in. A number is given once in a project: the person's own here and the agent's have the next two.
    const [mine, its] = [numbered.last + 1, numbered.last + 2].map(String) as [string, string];
    await actions.newSession(bridge.selftestProject);
    click('.tools [data-tool="terminal"]');
    const ready = await until(() => TermView.current !== undefined && text().trim() !== '' && inside(), 15_000);
    await step('term-open', [
      ['term-one', () => here().length === 1 && String(here()[0]!.n) === mine],
      ['term-inside', () => ready && inside()],
    ]);
    if (!ready) return failed('term-open', 'term-inside');

    await type('echo out-$((40+2)) && pwd');
    await enter();
    const answered = await shows('out-42');
    const taken = await latency('the quick brown fox jumps over it');
    const at = (list: readonly number[], share: number): number => list[Math.floor(list.length * share)] ?? Infinity;
    const said = (list: readonly number[]): string => `median ${at(list, 0.5).toFixed(1)}, 90% ${at(list, 0.9).toFixed(1)} ms`;
    console.warn(`terminal: ${String(taken.there.length)} keys; echo on the grid ${said(taken.there)}; drawn ${said(taken.drawn)}`);
    await step('term-typed', [
      ['term-output', () => answered],
      limit('term-fast', `按鍵到畫好的中位數 ${at(taken.drawn, 0.5).toFixed(1)} 毫秒`, () => at(taken.drawn, 0.5) < 16),
    ]);
    // The line taken away, as the shell there does it: PowerShell knows Ctrl+U only when told to.
    await (windows ? key('Escape') : key('U', 'control'));
    await until(() => !text().replaceAll('\n', '').includes('jumps over it'), 3000);

    await type('node tools/colours.mjs');
    await enter();
    // Its last row, short enough to stand on one line whatever the width of a letter here.
    const painted = await shows('└');
    await step('term-colours', [['term-aligned', () => painted && aligned()]]);

    // Escape is the program's, and Ctrl+C: it says that the one came, and that the other ended it; the small window stays.
    await type('node tools/keys.mjs');
    await enter();
    await shows('waiting for keys');
    // Whether a program is in front is not told by Windows.
    await until(() => windows || here()[0]?.busy === true, 5000);
    await key('Escape');
    const heard = await shows('escape came', 3000);
    await key('C', 'control');
    const stopped = (await shows('interrupt came', 3000)) && (await until(() => here()[0]?.busy === false, 5000));
    const stays = heard && stopped && present('.panel .terminal') && inside();
    // Its prompt is there again.
    await until(() => !text().endsWith('interrupt came'), 5000);
    await settled();
    const before = text(true);
    const session = getState().active;
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== session);
    const other = getState().active;
    actions.activate(session);
    // Each session keeps its own small window.
    const opened = await until(() => TermView.current !== undefined && text(true) === before, 8000);
    actions.activate(other);
    await until(() => TermView.current === undefined, 3000);
    actions.activate(session);
    await until(() => opened && TermView.current !== undefined && text(true) === before, 8000);
    await step('term-kept', [
      ['term-escape', () => stays],
      ['term-same', () => before.includes('out-42') && text(true) === before],
    ]);

    const ended = await turn('在终端中运行 review-bot，读取结果');
    const agents = here().find((one) => one.by === 'agent');
    await until(() => terms.get().fronts[getState().active]?.front === agents?.id && text().includes('发现 3 个问题'), 15_000);
    const quiet = await until(() => /秒无变化/.test(document.querySelector('.tfacts')?.textContent ?? ''), 6000);
    await step('term-agent', [
      ['term-front', () => ended && String(agents?.n) === its && document.querySelector('.ttab.on .kind')?.textContent === 'Agent'],
      ['term-agrees', () => agrees(results().at(-1) ?? '')],
      ['term-quiet', () => quiet],
      ['term-steps', () => /已打开 1 个终端、读取终端 2 次并在终端输入 1 次/.test(document.querySelector('.chat')?.textContent ?? '')],
    ]);

    // The person goes in and moves in it: theirs from then on.
    TermView.current?.focus();
    await key('j');
    const third = await until(() => here().some((one) => one.taken), 3000);
    await pause(300);
    const chosen = text();
    const refused = await turn('选择第一项');
    const alone = !present('.glance');
    await step('term-taken', [
      ['term-taken-mark', () => third && present('.tscreen.taken .handback') && document.querySelector('.ttab.on .kind')?.textContent === '已接手'],
      ['term-moved', () => /❯\s+稍后/.test(chosen)],
      ['term-refused', () => refused && /the person has taken the keyboard/.test(results().at(-1) ?? '') && /❯\s+稍后/.test(text())],
    ]);
    click('.handback');
    await until(() => !here().some((one) => one.taken), 3000);
    const out = document.activeElement?.closest('.capsule') != null;
    // Its window closed, the agent at work in it is seen over the conversation; nothing of the person's moves, and a press opens the window again.
    actions.closePanel();
    await until(() => !present('.panel'), 3000);
    const typing = document.activeElement;
    let glanced = false;
    let inked = false;
    let size = '';
    const before2 = `${String(here().find((one) => one.by === 'agent')?.cols)} ${String(here().find((one) => one.by === 'agent')?.rows)}`;
    await actions.send('再试一次：选择第一项');
    await until(running, 10_000);
    await until(() => {
      approveAll();
      if (present('.glance[data-glance="terminal"] .xterm-screen')) {
        glanced = true;
        const drawn = document.querySelector<HTMLElement>('.glance .gshell > div');
        const ink = drawn === null ? undefined : themeOf(drawn);
        inked ||= ink !== undefined && ink.green !== ink.foreground && ink.red !== ink.green;
        size = `${String(here().find((one) => one.by === 'agent')?.cols)} ${String(here().find((one) => one.by === 'agent')?.rows)}`;
      }
      return !running();
    }, 60_000);
    const again = !running();
    await pause(300);
    await step('term-glance', [
      ['term-glance-there', () => alone && glanced && inPage('.glance')],
      ['term-glance-quiet', () => document.activeElement === typing && size === before2],
      ['term-glance-ink', () => inked],
    ]);
    click('.glance .seen');
    await until(() => !present('.glance') && present('.panel .terminal') && TermView.current !== undefined, 5000);
    await until(() => /❯\s+只看差异/.test(text()), 3000);
    await step('term-back', [
      ['term-back', () => again && /❯\s+只看差异/.test(text())],
      ['term-back-out', () => out],
    ]);

    // Back to the person's own: words found, selected, handed on.
    click(`.ttab[data-n="${mine}"] [role="tab"]`);
    await until(() => text(true).includes('out-42') && inside(), 5000);
    await (mac ? key('F', 'meta') : key('F', 'control', 'shift'));
    await until(() => present('.tfind input'), 2000);
    await type('out');
    await until(() => /\d\/\d/.test(document.querySelector('.tfind .num')?.textContent ?? ''), 3000);
    await step('term-find', [['term-find-count', () => /\d\/\d/.test(document.querySelector('.tfind .num')?.textContent ?? '')]]);
    await key('Escape');
    const closed = await until(() => !present('.tfind'), 2000);
    const still = present('.panel .terminal') && inside();
    click('.terminal [data-act="more"]');
    await until(() => present('.tmenu'), 2000);
    await step('term-menu', [
      ['term-find-escape', () => closed && still],
      ['term-menu-open', () => present('.tmenu [role="menuitemradio"]')],
      ['term-menu-whole', () => { const menu = document.querySelector<HTMLElement>('.tmenu'); const box = menu?.getBoundingClientRect(); return menu !== null && box !== undefined && box.top >= 0 && box.bottom <= window.innerHeight && menu.scrollHeight <= menu.clientHeight; }],
    ]);
    // The other one beside it, in its place, and beside it again where the window is wide.
    click('.tmenu [data-act="beside"]');
    const two = await until(() => document.querySelectorAll('.tscreens.two .tscreen .xterm-screen').length === 2 && (document.querySelector('.split-bar')?.textContent ?? '').startsWith(`${its} · `), 5000);
    await pause(400);
    await step('term-split', [['term-split-two', () => two && document.querySelector('.ttab.on')?.getAttribute('data-n') === mine]]);
    click('.split-bar .lk');
    // The half it is in may be lower than what it shows: the line looked for is its last.
    const swapped = await until(() => text().includes('只看差异') && (document.querySelector('.split-bar')?.textContent ?? '').startsWith(`${mine} · `), 5000);
    await step('term-swapped', [['term-swapped-front', () => swapped && document.querySelector('.ttab.on')?.getAttribute('data-n') === its]]);
    click('.panel [data-act="full"]');
    await pause(700);
    await step('term-split-wide', [['term-split-beside', () => { const [one, other] = [...document.querySelectorAll('.tscreens .tscreen')].map((each) => each.getBoundingClientRect()); return one !== undefined && other !== undefined && one.right <= other.left; }]]);
    click('.panel [data-act="full"]');
    await pause(400);
    document.querySelectorAll<HTMLElement>('.split-bar .lk')[1]?.click();
    await until(() => !present('.split-bar'), 3000);
    click(`.ttab[data-n="${mine}"] [role="tab"]`);
    await until(() => text(true).includes('out-42') && inside(), 5000);
    const term = TermView.current?.term;
    const row = Array.from({ length: term?.buffer.active.length ?? 0 }, (_, at) => at).find((at) => term?.buffer.active.getLine(at)?.translateToString(true).startsWith('┌'));
    if (term !== undefined && row !== undefined) {
      term.scrollToLine(row);
      await pause(100);
      term.selectLines(row, row + 2);
    }
    await until(() => present('.sel-pop'), 2000);
    await step('term-selected', [['term-selected-pop', () => document.querySelectorAll('.sel-pop button').length === 2]]);
    click('.sel-pop button');
    await until(() => present('.capsule .with-file'), 2000);
    await step('term-handed', [['term-handed-chip', () => (document.querySelector('.capsule .with-file .t')?.textContent ?? '').startsWith(`终端 ${mine} · `) && (document.querySelector('.capsule .with-file')?.textContent ?? '').includes(' 3 行')]]);
    click('.capsule .with-file .off');

    // Copied by its button, pasted from the menu (the self-test's own clipboard, not the person's).
    TermView.current?.focus();
    const line = Array.from({ length: term?.buffer.active.length ?? 0 }, (_, at) => at).find((at) => term?.buffer.active.getLine(at)?.translateToString(true) === 'out-42');
    if (term !== undefined && line !== undefined) {
      term.scrollToLine(line);
      await pause(100);
      term.selectLines(line, line);
    }
    await until(() => present('.sel-pop'), 2000);
    document.querySelectorAll<HTMLElement>('.sel-pop button')[1]?.click();
    await until(() => !present('.sel-pop'), 2000);
    await type('echo again-');
    click('.terminal [data-act="more"]');
    await until(() => present('.tmenu'), 2000);
    document.querySelector<HTMLElement>('.tmenu [role="menuitem"]')?.click();
    // The prompt can be so long that the command goes on in the next row.
    const pasted = await until(() => text(true).replaceAll('\n', '').includes('echo again-out-42'), 3000);
    await enter();
    const ran = await until(() => /^again-out-42$/m.test(text(true)), 3000);
    await step('term-pasted', [['term-paste-ran', () => pasted && ran && inside()]]);

    // The person's cursor is in the first; the agent works in the second: said, and the front does not move.
    void actions.send('第三次：选择第一项');
    const strip = await until(() => (approveAll(), present('.telsewhere')), 15_000);
    const words = document.querySelector('.telsewhere')?.textContent ?? '';
    await step('term-elsewhere', [
      ['term-elsewhere-said', () => strip && words.includes(`${its} 号终端`)],
      ['term-elsewhere-stays', () => document.querySelector('.ttab.on')?.getAttribute('data-n') === mine],
    ]);
    await until(() => (approveAll(), !running()), 30_000);

    const news = await until(() => present(`.ttab[data-n="${its}"] .fresh.printed`), 5000);
    await step('term-news', [['term-news-dot', () => news && !present('.ttab.on .fresh')]]);
    click(`.ttab[data-n="${its}"] [role="tab"]`);
    await until(() => text().includes('review-bot'), 3000);
    click(`.ttab[data-n="${mine}"] [role="tab"]`);
    await until(() => text(true).includes('out-42') && inside(), 3000);
    await pause(2500);
    const seen = !present('.ttab .fresh');

    // Many: the row scrolls, adding and the menu stay in reach.
    const project = getState().sessions[session]?.project ?? '';
    for (let at = 0; at < 7; at += 1) await terminals.open(session, project);
    await until(() => here().length === 9 && text().trim() !== '', 8000);
    await step('term-many', [
      ['term-news-seen', () => seen],
      ['term-many-reach', () => ['new', 'more'].every((act) => (document.querySelector(`.ttabs [data-act="${act}"]`)?.getBoundingClientRect().right ?? Infinity) <= (document.querySelector('.panel')?.getBoundingClientRect().right ?? 0))],
      ['term-many-front', () => { const tab = document.querySelector('.ttab.on')?.getBoundingClientRect(); const list = document.querySelector('.ttab-list')?.getBoundingClientRect(); return tab !== undefined && list !== undefined && tab.left >= list.left - 1 && tab.right <= list.right + 1; }],
    ]);
    for (const one of here()) if (one.n > Number(its)) terminals.close(one.id);
    await until(() => here().length === 2, 8000);
    click(`.ttab[data-n="${mine}"] [role="tab"]`);
    await until(() => text(true).includes('out-42'), 3000);

    // The page's whole width, docked, light, narrow.
    const cols = TermView.current?.term.cols ?? 0;
    click('.panel [data-act="full"]');
    await until(() => (TermView.current?.term.cols ?? 0) > cols, 3000);
    await step('term-full', [['term-wider', () => (TermView.current?.term.cols ?? 0) > cols && text(true).includes('out-42')]]);
    click('.panel [data-act="full"]');
    await pause(400);
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock .terminal') && text(true).includes('out-42'), 5000);
    await step('term-dock', [['term-docked', () => present('.side-dock .terminal .xterm')]]);
    click('.side-dock [data-act="undock"]');
    setPrefs({ theme: 'light' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
    await until(() => text(true).includes('out-42'), 3000);
    await step('term-light', [['light-theme', () => matchMedia('(prefers-color-scheme: light)').matches]]);
    click(`.ttab[data-n="${its}"] [role="tab"]`);
    await bridge.call('terminal.selftest-size', 480, 640);
    await until(() => text().includes('review-bot'), 3000);
    await step('term-narrow', [['term-fits', () => fits()]]);
    setPrefs({ theme: 'dark' });
    await bridge.call('terminal.selftest-size', 1000, 860);
    // A question closes as the window changes its size: some systems tell of it late.
    await until(() => matchMedia('(prefers-color-scheme: dark)').matches && Math.abs(window.innerWidth - 1000) < 3, 3000);
    await pause(300);

    // Closing one with a program at work in it.
    click('.ttab.on .x');
    await until(() => present('.floating.confirm'), 2000);
    await step('term-close', [['term-close-asked', () => (document.querySelector('.floating.confirm')?.textContent ?? '').includes('review-bot')]]);
    click('.floating.confirm [data-act="yes"]');
    await until(() => here().length === 1, 5000);
    await step('term-closed', [['term-gone', () => here().length === 1 && document.querySelector('.ttab.on')?.getAttribute('data-n') === mine]]);
    terminals.close(here()[0]!.id);
    await until(() => present('.term-none .btn'), 5000);
    await step('term-none', [['term-none-said', () => present('.term-none .btn')]]);

    // The service fails with two open, one of them in another folder.
    click('.term-none .btn');
    await until(() => here().length === 1, 8000);
    await terminals.open(session, project, undefined, { cwd: `${here()[0]!.cwd}/tools` });
    await until(() => here().length === 2, 8000);
    await actions.closePanel();
    // Something loaded in the page meanwhile, as a preview does: the window is still there for the service that starts after this one.
    const loaded = document.createElement('iframe');
    loaded.srcdoc = '<p>';
    document.body.append(loaded);
    await pause(300);
    loaded.remove();
    await actions.send('自检：后台服务出错退出');
    await until(() => getState().hostDown, 10_000);
    const told = (): string => document.querySelector('.notices .banner.card')?.textContent ?? '';
    await until(() => told().includes('终端已结束'), 15_000);
    await step('term-fell', [['term-fell-said', () => told().includes('sccode 意外停止，已重新启动；2 个终端已结束')]]);
    click('.notices .banner.card .link');
    await until(() => document.querySelectorAll('.tended li').length === 2, 5000);
    await step('term-ended', [['term-ended-two', () => !present('.notices .banner.card') && [...document.querySelectorAll('.tended li')].every((one) => one.querySelector('button')?.textContent === '重新打开')]]);
    setPrefs({ theme: 'light' });
    await bridge.call('terminal.selftest-size', 480, 640);
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
    await pause(300);
    await step('term-ended-narrow', [['term-ended-fits', () => fits('.tended, .tended li, .tended .lk')]]);
    setPrefs({ theme: 'dark' });
    await bridge.call('terminal.selftest-size', 1000, 860);
    click('.tended li:last-child .lk');
    await until(() => here().length === 1 && inside(), 8000);
    await type('pwd');
    await enter();
    // A long folder goes on in the next line where the window ends.
    const inTools = (): boolean => slashed(text(true)).replaceAll('\n', '').includes('/tools');
    await until(inTools, 8000);
    await step('term-again', [
      ['term-again-there', () => inside() && inTools() && slashed(here()[0]?.cwd ?? '').endsWith('/tools')],
      ['term-again-left', () => document.querySelectorAll('.tended li').length === 1],
    ]);
    click('.tended header .icon');
    terminals.close(here()[0]!.id);
    await until(() => present('.term-none .btn') && !present('.tended'), 5000);
    await actions.closePanel();
    setPrefs({ theme: 'system' });
  },
};

/** The right edge of the drawn table stands in one column on every row, whatever the letters before it are. */
function aligned(): boolean {
  const term = TermView.current?.term;
  if (term === undefined) return false;
  const { active } = term.buffer;
  const edges: number[] = [];
  for (let y = 0; y < active.length; y += 1) {
    const line = active.getLine(y);
    const first = line?.getCell(0)?.getChars() ?? '';
    if (line === undefined || !['┌', '│', '└'].includes(first)) continue;
    for (let x = 1; x < term.cols; x += 1) if (['┬', '│', '┴'].includes(line.getCell(x)?.getChars() ?? '')) {
      edges.push(x);
      break;
    }
  }
  return edges.length === 3 && new Set(edges).size === 1;
}

/** Nothing of the terminal window stands outside it, or outside the page. */
function fits(what = '.terminal .ttabs, .terminal .tfacts, .terminal .tscreen, .terminal .tfoot, .terminal .handback'): boolean {
  const panel = document.querySelector('.panel')?.getBoundingClientRect();
  if (panel === undefined || panel.right > window.innerWidth || panel.left < 0) return false;
  return [...document.querySelectorAll(what)].every((one) => {
    const box = one.getBoundingClientRect();
    return box.width === 0 || (box.left >= panel.left - 1 && box.right <= panel.right + 1 && box.bottom <= panel.bottom + 1);
  });
}
