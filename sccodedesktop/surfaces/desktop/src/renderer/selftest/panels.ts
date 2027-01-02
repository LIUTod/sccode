/**
 * The small windows' walk: members at work and ended; windows docked, folded and gone between
 * by their marks in the strip; every one of them over a picture behind the window, with nothing in it that hides the picture;
 * a narrow window, the light look, the other language.
 */

import { bridge } from '../bridge.ts';
import { pages, visit } from '../pages.ts';
import { reducedMotion } from '../motion.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { wallState } from '../settings/wall.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { actions, getState, type Tool } from '../store.ts';
import { terminals, terms } from '../terminals.ts';
import { TermView } from '../termview.ts';
import { aligned } from './aligned.ts';
import { withCard } from './card.ts';
import { counters, keepNumbers } from './smooth.ts';
import { noPatch } from './wall.ts';
import { daylight, painted, hang } from './hang.ts';
import { approveAll, pause, present, press, running, sizeTo, until, type AreaWalk, type Walk, stands, middleOf } from './kit.ts';

const click = (selector: string): void => {
  const element = document.querySelector<HTMLElement>(selector);
  element?.focus();
  element?.click();
};
const words = (selector: string): string => [...document.querySelectorAll(selector)].map((one) => one.textContent ?? '').join('\n');
/** The marks in the strip at the right, in their order, and the one that is shown beside the conversation. */
const markOf = (one: HTMLElement): string => [one.dataset['tool'], one.dataset['n']].filter((part) => part !== undefined).join(' ');
/** The keys at the end of a small window's head, in their order. */
const keysOf = (): string => [...document.querySelectorAll<HTMLButtonElement>('.panel-head [data-act]:not(:disabled)')].map((one) => one.dataset['act']).filter((act) => ['dock', 'full', 'suspend', 'close'].includes(act ?? '')).join();
const strip = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.side-strip button')];
const marks = (): string[] => strip().map(markOf);
const on = (): string => strip().filter((one) => one.classList.contains('on')).map(markOf).join();
/** Those there are to be: other areas may have left terminals in the project, and the numbers go on from theirs. */
const shells = (): string[] => terms.get().all.filter((one) => one.project === getState().sessions[getState().active]?.project).map((one) => `terminal ${String(one.n)}`);
const web = (): string[] => (pages.get().views[getState().active]?.pages ?? []).map((one) => `browser ${String(one.page)}`);
/** Everything in a small window's head is within it, on one line. */
const heads = (): boolean => {
  const head = document.querySelector('.panel .panel-head')?.getBoundingClientRect();
  return head !== undefined && head.height <= 52 && [...document.querySelectorAll('.panel .panel-head > *')].every((one) => ((at) => at.left >= head.left && at.right <= head.right && at.bottom <= head.bottom)(one.getBoundingClientRect()));
};
const stripFits = (): boolean => {
  const box = document.querySelector('.side-strip')?.getBoundingClientRect();
  return box !== undefined && strip().every((one) => ((at) => at.top >= box.top && at.bottom <= box.bottom && at.left >= box.left && at.right <= box.right)(one.getBoundingClientRect()));
};

/** How much of what is behind it a colour lets through: 0 hides it. */
const through = (element: Element): number => {
  const [, , , alpha = '1'] = /rgba?\(([^)]+)\)/.exec(getComputedStyle(element).backgroundColor)?.[1]?.split(/[ ,/]+/) ?? [];
  const colour = getComputedStyle(element).backgroundColor;
  const share = /\/ ([\d.]+)\)$/.exec(colour)?.[1] ?? alpha;
  return colour === 'transparent' ? 1 : 1 - Number(share);
};
/** One beside the conversation, with nothing under it, shows it as the page does. */
const clear = (): boolean => shows(0.9, 1);
function shows(least: number, most: number): boolean {
  const [panel, page, rail] = ['.panel, .side-dock', '.page', '.rail'].map((one) => document.querySelector(one));
  return panel != null && page != null && rail != null && through(panel) >= least && through(panel) <= most && through(page) > 0.02 && through(rail) > 0.02;
}

/** What is drawn of the terminal, as one number, when it is drawn twice with nothing in between: the same both times. */
function twice(): boolean {
  const term = TermView.current?.term;
  const canvas = [...document.querySelectorAll<HTMLCanvasElement>('.terminal .xterm-screen canvas')].find((one) => !one.classList.contains('xterm-link-layer'));
  const renderer = (term as unknown as { readonly _core?: { readonly _renderService?: { readonly _renderer?: { readonly value?: { renderRows(start: number, end: number): void } } } } })?._core?._renderService?._renderer?.value;
  if (term === undefined || renderer === undefined) return false;
  // Without a graphics card the page's own elements are the letters: nothing is drawn over what was.
  if (canvas === undefined) return !withCard();
  const ink = (): number => {
    renderer.renderRows(0, term.rows - 1);
    const copy = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d')!;
    copy.drawImage(canvas, 0, 0);
    return copy.getImageData(0, 0, canvas.width, canvas.height).data.reduce((sum, part) => sum + part, 0);
  };
  const [first, second] = [ink(), ink()];
  if (first !== second) console.warn(`panels: the terminal drawn once ${String(first)}, twice ${String(second)}`);
  return first > 0 && first === second;
}

/** Where one stands, in whole pixels. */
const box = (selector: string): { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number } => {
  const { left = 0, right = 0, top = 0, bottom = 0 } = document.querySelector(selector)?.getBoundingClientRect() ?? {};
  return { left: Math.round(left), right: Math.round(right), top: Math.round(top), bottom: Math.round(bottom) };
};

/** A window about the whole app leaves the session's own there: it is seen again when that one closes. */
async function under(step: Walk['step']): Promise<void> {
  if (!present('.panel.is-changes')) toggleSmallWindow('changes');
  await until(() => present('.panel.is-changes'), 4000);
  toggleSmallWindow('settings');
  await until(() => present('.panel.is-settings'), 4000);
  press('Escape');
  await until(() => present('.panel.is-changes'), 3000);
  await step('pan-under', [['pan-under-back', () => present('.panel.is-changes') && document.querySelectorAll('.panel').length === 1]]);
  press('Escape');
  const gone = await until(() => !present('.panel'), 3000);
  toggleSmallWindow('changes');
  toggleSmallWindow('usage');
  await until(() => present('.panel.is-usage'), 3000);
  toggleSmallWindow('changes');
  await until(() => present('.panel.is-changes'), 3000);
  press('Escape');
  await step('pan-under-shut', [['pan-under-gone', () => gone && !present('.panel')]]);
}

/** With room for both, the conversation and the input stand beside a small window. */
async function beside(step: Walk['step']): Promise<void> {
  const none = async (): Promise<void> => {
    while (present('.panel')) {
      press('Escape');
      await pause(300);
    }
  };
  const open = async (): Promise<void> => {
    if (!present('.panel.is-changes')) toggleSmallWindow('changes');
    await until(() => present('.panel.is-changes'), 4000);
    await pause(400);
  };
  const clear = (): boolean => {
    const [panel, input, words] = [box('.panel'), box('.capsule'), box('.chat .col')];
    const side = panel.left > input.left ? [panel.left - input.right, panel.left - words.right] : [input.left - panel.right, words.left - panel.right];
    const least = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--beside'));
    if (side.some((room) => room < least)) console.warn(`panels: ${side.join(' and ')} between the window and the conversation`);
    return least > 0 && side.every((room) => room >= least);
  };
  await none();
  const corner = getState().corner;
  const was = [window.innerWidth, window.innerHeight] as const;
  actions.setCorner('tr');
  await sizeTo(1180, 860);
  await open();
  await step('pan-side-by-side', [['pan-clear', clear], ['pan-in-line', () => ['.titlebar', '.tabs', '.tools', '.panel', '.capsule'].every((part) => aligned(part))], ['pan-foot', () => box('.panel').bottom === box('.capsule').bottom && box('.panel').top === box('.tools').bottom + 10]]);
  // What is said at the top stands over the conversation, not over the window.
  actions.say('窗口宽度不足，无法在侧边打开');
  await until(() => present('.notices .banner'), 3000);
  await pause(300);
  await step('pan-side-notice', [['pan-notice-over', () => box('.notices .banner').right < box('.panel').left && Math.abs(box('.notices .banner').left + box('.notices .banner').right - box('.capsule').left - box('.capsule').right) <= 2]]);
  actions.setCorner('bl');
  await pause(300);
  await step('pan-side-left', [['pan-clear', clear], ['pan-foot', () => box('.panel').bottom === box('.capsule').bottom && box('.panel').left < box('.capsule').left]]);
  actions.setCorner('tr');
  setPrefs({ theme: 'light', language: 'en' });
  await sizeTo(1000, 860);
  await pause(300);
  await step('pan-side-en', [['pan-clear', clear], ['pan-in-line', () => ['.titlebar', '.tabs', '.tools', '.panel', '.capsule'].every((part) => aligned(part))]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo(920, 860);
  await pause(300);
  const [over, narrow] = [box('.panel').left < box('.capsule').right, box('.capsule')];
  await step('pan-side-narrow', [['pan-over', () => over]]);
  await none();
  const still = box('.capsule').left === narrow.left && box('.capsule').right === narrow.right;
  await sizeTo(1920, 1000);
  await pause(300);
  const [input, words] = [box('.capsule').left, box('.chat .col').left];
  await open();
  await step('pan-side-wide', [['pan-unmoved-wide', () => still && box('.capsule').left === input && box('.chat .col').left === words], ['pan-clear', clear]]);
  await none();
  actions.setCorner(corner);
  await sizeTo(...was);
}

export const walk: AreaWalk = {
  titles: {
    'pan-auto': '成員在幹活：最右側自動多一格',
    'pan-by-itself': '只多一格，沒有自己彈開窗口',
    'pan-unmoved': '對話和輸入框沒有被推動',
    'pan-one-place': '小窗開著時，右側那一格讓開',
    'pan-gone': '成員做完：那一格自己走了，整列也不在',
    'pan-one-at-a-time': '十四個小窗輪著開三遍，再開輸入框的菜單',
    'pan-one-window': '任何時候只有一個窗口',
    'pan-one-menu': '任何時候只有一個菜單',
    'pan-none-parting': '都關上以後，沒有離場的圖留在頁面上',
    'pan-nothing-left': '關掉以後，頁面元素、監聽和內存都沒有漲',
    'pan-members': '成員小窗：兩個在做的各一行，下面一行是共用的權限和預算',
    'pan-counts': '兩行都在',
    'pan-waits': '等批准的那個寫明要運行什麼',
    'pan-members-done': '兩個都做完：各寫用時和結果',
    'pan-ended': '兩行都是做完的',
    'pan-turns': '回退點：說了什麼是亮的字，時間和行數是淡的',
    'pan-turn-bright': '「第 1 輪」和正文一樣亮',
    'pan-keys-browser': '小窗頭上四個鍵：側邊打開、放大、後台掛起、關閉；瀏覽器還沒有網頁',
    'pan-keys-files': '四個鍵：文件',
    'pan-suspended': '開終端，再開沒有網頁的瀏覽器，兩個都掛到後台',
    'pan-both-wait': '最右側終端和瀏覽器各一格，沒有窗口擋著對話',
    'pan-one-line': '右側有細列時打開大窗：和輸入框一條線', 'pan-same-sides': '左右兩邊都對齊',
    'pan-side-by-side': '地方夠：對話和輸入框站到小窗旁邊', 'pan-clear': '小窗沒有蓋住對話、輸入框，三樣的邊距照著變量', 'pan-in-line': '沒有差一點點沒對上的', 'pan-foot': '小窗高到頁底，和輸入框的底對齊', 'pan-side-notice': '頁頂的提示：在對話那一欄的上方', 'pan-notice-over': '不蓋住小窗，和輸入框同一條中線', 'pan-side-left': '小窗拖到左邊：對話到右邊', 'pan-side-wide': '1920 寬：本來就不重疊，對話一點不動', 'pan-unmoved-wide': '對話和沒有小窗時在同一處', 'pan-side-narrow': '920 寬：和原來一樣浮在上面', 'pan-over': '對話沒有挪動，小窗在它上面', 'pan-side-en': '淺色、英文，1000 寬',
    'pan-under': '大窗關掉：會話原來的小窗還在', 'pan-under-back': '設置開過又關，回來的是改動', 'pan-under-gone': '再按一次 Esc，都關了',
    'pan-back': '點終端那一格：小窗回來',
    'pan-back-small': '是小窗，那一格讓開，瀏覽器的還在',
    'pan-swapped': '再點瀏覽器那一格：換成瀏覽器，終端回到最右側',
    'pan-swapped-both': '一個窗口，另一個在最右側',
    'pan-beside-small': '終端在側邊開著，瀏覽器照樣能打開',
    'pan-two-open': '側邊和小窗同時在',
    'pan-closed': '關閉：瀏覽器不留在最右側',
    'pan-nothing-moves': '最右側的細欄出來又收走、讀數變寬又變窄', 'pan-strip-came': '細欄出來過，又收走了', 'pan-middle-stays': '輸入框直接到它該在的地方，不多挪一個像素', 'pan-end-stays': '工具行右端一直貼著右邊',
    'pan-menus-keys': '開著一個菜單，直接按另一個', 'pan-menu-has-keys': '鍵盤跟到新打開的那個菜單',
    'pan-closed-gone': '沒有瀏覽器那一格',
    'pan-aim': '拖到窗口右邊：亮出要停靠的位置',
    'pan-not-yet': '還沒到右邊時不亮',
    'pan-aimed': '貼著右邊，寬度就是停靠後的寬度', 'pan-aim-read': '提示的字有自己的實底，不落在壁紙或小窗的字上',
    'pan-dropped': '鬆手就停靠在右側',
    'pan-dropped-there': '停靠了，小窗和亮起的位置都不在了',
    'pan-all-worded': '瀏覽器、成員、文件頭上的鍵都在，沒有擠出去',
    'pan-others-stay': '回退點、用量和預算、記憶、任務不能掛起；做完的成員和改動也不能',
    'pan-four': '四個都在，都能點',
    'pan-docked': '終端停靠在右側，和對話並排',
    'pan-beside': '不蓋住對話',
    'pan-folded': '折疊成一條：圖標、狀態、名字和個數',
    'pan-strip': '40 寬，每個終端一格',
    'pan-both': '終端和瀏覽器都停靠在右側：展開的是瀏覽器，最右邊那一列都在',
    'pan-one-open': '展開的只有一個',
    'pan-marks': '每頁瀏覽器、每個終端，各一格',
    'pan-many': '文件和成員也停靠過去',
    'pan-marks-all': '兩頁瀏覽器、每個終端、文件、成員，一格不少',
    'pan-strip-fits': '每一格都看得見，沒有伸出去',
    'pan-all-folded': '全部收起：只剩最右邊那一列',
    'pan-names': '高度夠時每格都寫著名字',
    'pan-to-page': '點第一個終端，再點 1 號頁：展開的就是那一個',
    'pan-went-terminal': '點了哪個終端，前面的就是哪個',
    'pan-went-page': '點了 1 號頁，前面的是 1 號頁',
    'pan-tight': '窗口矮：只留圖標和號碼',
    'pan-numbers': '沒有豎排的名字',
    'pan-taken': '成員、文件、瀏覽器各放回小窗：右側還有終端',
    'pan-left': '只剩終端，每個一格',
    'pan-undocked': '另一個小窗開著時，停靠的變回小窗', 'pan-less': '系統要求減少動態：直接換過去',
    'pan-moves': '有移動的動畫（不是直接跳過去）',
    'pan-clean': '終端連畫兩次，字的筆畫不變粗',
    'pan-wall-changes': '背景上的小窗：改動',
    'pan-wall-turns': '背景上的小窗：回退點',
    'pan-wall-members': '背景上的小窗：成員',
    'pan-wall-terminal': '背景上的小窗：終端',
    'pan-wall-browser': '背景上的小窗：瀏覽器',
    'pan-wall-files': '背景上的小窗：文件',
    'pan-wall-budget': '背景上的小窗：用量和預算',
    'pan-wall-full': '背景上鋪滿的終端',
    'pan-wall-docked': '背景上停靠的終端',
    'pan-wall-light': '背景上的終端，淺色主題',
    'pan-seen': '下面沒有字的小窗和頁面一樣透，裡面沒有一塊是實的',
    'pan-wall-members-full': '背景上鋪滿的成員', 'pan-list-clear': '右邊的單子和窗口一樣透', 'pan-wall-members-narrow': '窄到有一欄從單子下面過', 'pan-list-solid': '這時它是實的',
    'pan-light': '淺色主題',
    'pan-narrow': '480 寬，英文界面：成員',
    'pan-narrow-turns': '480 寬，英文界面：回退點',
    'pan-fits': '沒有伸出窗口',
    'pan-english': '英文界面',
  },
  async run({ step }) {
    const before = getPrefs();
    await actions.newSession(bridge.selftestProject);
    const session = getState().active;
    const fits = (): boolean => {
      const panel = document.querySelector('.panel')?.getBoundingClientRect();
      return panel !== undefined && panel.left >= 0 && panel.right <= window.innerWidth && [...document.querySelectorAll('.panel .btn, .panel .sub, .panel .mb-end, .panel .mbs-shared > *')].every((one) => one.getBoundingClientRect().right <= panel.right + 1);
    };
    const unworded: string[] = [];
    const show = async (tool: Tool): Promise<void> => {
      if (getState().panels[getState().active]?.tool !== tool) click(`.tools [data-tool="${tool}"]`);
      await until(() => present('.panel .panel-body'), 4000);
      await pause(500);
    };

    const at = (): number => Math.round(document.querySelector('.capsule')!.getBoundingClientRect().left);
    const stood = at();
    await actions.send('split the work');
    await until(running, 10_000);
    // Members at work are at the right by themselves, without anything opening over the conversation.
    const came = await until(() => marks().includes('members'), 10_000);
    await pause(300);
    await step('pan-auto', [['pan-by-itself', () => came && !present('.side-dock') && !present('.panel')], ['pan-unmoved', () => at() === stood]]);
    await show('members');
    const away = !marks().includes('members');
    const waits = await until(() => /git status/.test(words('.panel li[data-member] :is(.lately, .mb-said)')), 10_000);
    await step('pan-members', [
      ['pan-counts', () => document.querySelectorAll('.panel .mb:not([data-over])').length === 2 && /权限 .+用量 /.test(words('.mbs-shared').replaceAll('\n', ' '))],
      ['pan-waits', () => waits],
      ['pan-one-place', () => away],
    ]);
    await until(() => (approveAll(), !running()), 60_000);
    await until(() => document.querySelectorAll('.panel li[data-member] .dot.ok').length === 2, 8000);
    await step('pan-members-done', [['pan-ended', () => document.querySelectorAll('.panel .mb[data-over]').length === 2 && document.querySelectorAll('.panel .mb').length === 2]]);
    await show('turns');
    await step('pan-turns', [['pan-gone', () => !present('.side-strip')], ['pan-turn-bright', () => getComputedStyle(document.querySelector('.turn-row:not(.none) .asked') ?? document.querySelector('.turns-now b')!).color === getComputedStyle(document.querySelector('.panel')!).color]]);

    await under(step);
    await beside(step);

    // Taken by its title to the right edge: where it goes is shown, and let go there it docks; let go short of it, it does not.
    await sizeTo(1180, 860);
    for (const tool of ['browser', 'members', 'files'] as const) {
      toggleSmallWindow(tool);
      await until(() => present(`.panel.is-${tool}`), 4000);
      await pause(300);
      if (!(keysOf() === (tool === 'members' ? 'dock,full,close' : 'dock,full,suspend,close') && heads())) unworded.push(tool);
      if (tool !== 'members') await step(`pan-keys-${tool}`, [['pan-four', () => keysOf() === 'dock,full,suspend,close']]);
    }
    const stays: string[] = [];
    for (const tool of ['turns', 'budget', 'memory', 'tasks', 'changes'] as const) {
      toggleSmallWindow(tool);
      await until(() => present(`.panel.is-${tool}`), 4000);
      if (!present('.panel [data-act="suspend"]') && present('.panel [data-act="dock"]') === (tool === 'changes')) stays.push(tool);
    }
    toggleSmallWindow('files');
    await until(() => present('.panel.is-files'), 4000);
    await pause(300);
    const mouse = (type: string, x: number, y: number, held?: 'held'): Promise<unknown> => bridge.call('browser.selftest-mouse', type, Math.round(x), Math.round(y), held);
    // Taken by its title once it is there to be taken: while one window takes another's place, what is pressed reaches neither.
    let [x, y] = [0, 0];
    await until(() => {
      const title = document.querySelector('.panel.is-files .panel-title');
      const box = title?.getBoundingClientRect();
      if (title === null || box === undefined) return false;
      [x, y] = [box.left + 8, box.top + box.height / 2];
      return document.elementFromPoint(x, y) === title;
    }, 8000);
    await mouse('mouseMove', x, y);
    await mouse('mouseDown', x, y);
    await until(() => present('.panel.dragging'), 3000);
    for (const part of [0.3, 0.6, 0.85]) await mouse('mouseMove', x + (innerWidth - x) * part, y + 40, 'held');
    await pause(200);
    const short = !present('.dock-aim') && present('.panel.dragging');
    await mouse('mouseMove', innerWidth - 6, y + 60, 'held');
    await until(() => present('.dock-aim'), 2000);
    await pause(200);
    const aim = document.querySelector('.dock-aim')?.getBoundingClientRect();
    const paper = getComputedStyle(document.querySelector('.dock-aim > span')!).backgroundColor;
    await step('pan-aim', [['pan-not-yet', () => short], ['pan-aimed', () => aim !== undefined && Math.abs(aim.right - innerWidth) < 1 && aim.width === 440 && aim.height > 600], ['pan-aim-read', () => /^rgb\(/.test(paper)]]);
    await mouse('mouseUp', innerWidth - 6, y + 60);
    await until(() => present('.side-dock .panel-body'), 3000);
    await pause(400);
    await step('pan-dropped', [['pan-dropped-there', () => present('.side-dock') && !present('.panel') && !present('.dock-aim')], ['pan-all-worded', () => unworded.length === 0], ['pan-others-stay', () => stays.length === 5]]);
    click('.side-dock [data-act="undock"]');
    await until(() => present('.panel.is-files') && !present('.side-dock'), 3000);

    // The person's own case: a terminal, then a browser with no page yet; both into the background, back again, closed.
    await show('terminal');
    await until(() => (TermView.current?.text().trim() ?? '') !== '', 15_000);
    await show('browser');
    click('.panel [data-act="suspend"]');
    await until(() => !present('.panel') && marks().includes('browser'), 3000);
    await pause(300);
    await step('pan-suspended', [['pan-both-wait', () => marks().join() === ['browser', ...shells()].join() && !present('.panel') && !present('.side-dock')]]);
    // One about the whole app is as wide as the input under it, with the strip there or not.
    toggleSmallWindow('usage');
    await until(() => present('.panel.is-usage'), 3000);
    await pause(300);
    const sides = (selector: string): readonly number[] => ((at) => [at?.left ?? 0, at?.right ?? 0].map(Math.round))(document.querySelector(selector)?.getBoundingClientRect());
    await step('pan-one-line', [['pan-same-sides', () => present('.side-strip') && sides('.panel.wide').join() === sides('.capsule').join()]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    click('.side-strip [data-tool="terminal"]');
    await until(() => present('.panel.is-terminal'), 3000);
    await pause(300);
    await step('pan-back', [['pan-back-small', () => present('.panel.is-terminal') && !present('.side-dock') && marks().join() === 'browser']]);
    click('.side-strip [data-tool="browser"]');
    await until(() => present('.panel.is-browser'), 3000);
    await pause(300);
    await step('pan-swapped', [['pan-swapped-both', () => present('.panel.is-browser') && document.querySelectorAll('.panel').length === 1 && marks().join() === shells().join()]]);
    await show('terminal');
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock .terminal'), 4000);
    toggleSmallWindow('browser');
    await until(() => present('.panel.is-browser'), 3000);
    await pause(300);
    await step('pan-beside-small', [['pan-two-open', () => present('.panel.is-browser') && present('.side-dock .terminal')]]);
    click('.panel [data-act="close"]');
    await until(() => !present('.panel'), 3000);
    await pause(300);
    await step('pan-closed', [['pan-closed-gone', () => !marks().includes('browser') && present('.side-dock .terminal')]]);
    click('.side-dock [data-act="undock"]');
    await until(() => present('.panel .terminal') && !present('.side-dock'), 3000);

    // The strip comes with the one thing that waits in it, and goes with it. There is room for it on both sides: what is in the middle goes to where it will stand without the window, and back, and never past either.
    await pause(400);
    const centre = middleOf('.capsule');
    const strips = [present('.side-strip')];
    const comes = await stands(() => middleOf('.capsule'), () => click('.panel [data-act="suspend"]'), 700);
    strips.push(present('.side-strip'));
    const leaves = await stands(() => middleOf('.capsule'), () => click('.side-strip button'), 700);
    strips.push(present('.side-strip'));
    await until(() => present('.panel .terminal'), 3000);
    const other = comes.at(-1)!;
    const aside = Math.max(...[...comes, ...leaves].map((at) => Math.max(Math.min(centre, other) - at, at - Math.max(centre, other))), Math.abs(leaves.at(-1)! - centre));
    // What stands at the end of the tools keeps its right edge there as the readings get wider.
    const ends = (): number => [...document.querySelectorAll('.tools > .gap ~ .tool')].at(-1)?.getBoundingClientRect().right ?? NaN;
    const edge = ends();
    const grown = await stands(ends, () => setPrefs({ readings: 'all' }));
    const shrunk = await stands(ends, () => setPrefs({ readings: 'few' }));
    const thrown = Math.max(...[...grown, ...shrunk].map((at) => Math.abs(at - edge)));
    await step('pan-nothing-moves', [
      ['pan-strip-came', () => strips.join() === 'false,true,false'],
      ['pan-middle-stays', () => aside < 1 || (console.warn(`panels: the middle went ${aside.toFixed(1)} px too far as the strip came or went`), false)],
      ['pan-end-stays', () => thrown < 1 || (console.warn(`panels: the end of the tools went ${thrown.toFixed(1)} px aside`), false)],
    ]);
    // From one menu of the input straight to the other: that one has the keys.
    const kept: boolean[] = [];
    for (const [pick, pop] of [['.pick.mode', '.pop.mode'], ['.pick.model', '.pop.model'], ['.pick.mode', '.pop.mode']] as const) {
      click(`.capsule ${pick}`);
      await until(() => present(`.capsule ${pop}`), 3000);
      await pause(30);
      kept.push(document.activeElement?.closest('.pop:not([data-parting])')?.matches(pop) === true);
    }
    press('Escape');
    await until(() => !present('.capsule .pop'), 3000);
    await step('pan-menus-keys', [['pan-menu-has-keys', () => kept.every(Boolean) || (console.warn(`panels: the keys went along: ${kept.join()}`), false)]]);

    // Docked, folded, and others beside it.
    await show('terminal');
    await until(() => (TermView.current?.text().trim() ?? '') !== '', 15_000);
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock .terminal'), 4000);
    await step('pan-docked', [['pan-beside', () => (document.querySelector('.page-main')?.getBoundingClientRect().right ?? 1) <= (document.querySelector('.side-dock')?.getBoundingClientRect().left ?? 0) + 1]]);
    click('.side-dock [data-act="suspend"]');
    await until(() => present('.side-strip') && !present('.side-dock'), 3000);
    await step('pan-folded', [['pan-strip', () => document.querySelector<HTMLElement>('.side-strip')?.offsetWidth === 40 && shells().length > 0 && marks().join() === shells().join()]]);

    // As many at the right as the person puts there: each page and each terminal has a mark, and so has any other window.
    const project = getState().sessions[session]?.project ?? '';
    const had = shells().length;
    await terminals.open(session, project);
    await until(() => shells().length > had && marks().length === shells().length, 5000);
    const site = `http://127.0.0.1:${String(await bridge.call('browser.selftest-site')).split(' ')[0] ?? ''}`;
    await visit(session, site);
    await visit(session, `${site}/second`);
    await show('browser');
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock .bstage canvas.there'), 10_000);
    await step('pan-both', [['pan-one-open', () => document.querySelectorAll('.side-dock').length === 1 && present('.side-dock .browser')], ['pan-marks', () => web().length === 2 && marks().join() === [...web(), ...shells()].join()]]);
    for (const tool of ['files', 'members'] as const) {
      toggleSmallWindow(tool);
      await until(() => present(`.panel.is-${tool}`), 4000);
      click('.panel [data-act="dock"]');
      await until(() => !present('.panel'), 4000);
      await pause(300);
    }
    await step('pan-many', [['pan-marks-all', () => marks().join() === [...web(), ...shells(), 'files', 'members'].join()], ['pan-strip-fits', stripFits]]);
    click('.side-strip [data-tool="members"]');
    await until(() => !present('.side-dock'), 3000);
    await pause(300);
    await step('pan-all-folded', [['pan-marks-all', () => marks().join() === [...web(), ...shells(), 'files'].join()], ['pan-names', () => marks().length > 6 || document.querySelectorAll('.side-strip span').length === marks().length], ['pan-strip-fits', stripFits]]);
    const wanted = shells()[0]!;
    click(`.side-strip [data-tool="terminal"][data-n="${wanted.split(' ')[1]!}"]`);
    // Its tabs come when the service has said which there are.
    const first = await until(() => on() === wanted && document.querySelector<HTMLElement>('.side-dock .terminal .ttab.on')?.dataset['n'] === wanted.split(' ')[1], 5000);
    click('.side-strip [data-tool="browser"][data-n="1"]');
    await until(() => document.querySelector<HTMLElement>('.side-dock .browser .ttab.on')?.dataset['page'] === '1' && on() === 'browser 1', 8000);
    await pause(400);
    await step('pan-to-page', [['pan-went-terminal', () => first], ['pan-went-page', () => on() === 'browser 1' && document.querySelector<HTMLElement>('.side-dock .ttab.on')?.dataset['page'] === '1']]);
    // More than there is height for with their names: icons and numbers.
    await sizeTo(1180, 560);
    await pause(400);
    await step('pan-tight', [['pan-numbers', () => present('.side-strip.tight') && !present('.side-strip span')], ['pan-strip-fits', stripFits]]);
    await sizeTo(1180, 860);
    // Each back to a small window, so it opens as one from here on; the terminals' last.
    for (const tool of ['members', 'files', 'browser'] as const) {
      // The members, at rest, have no mark: from the second row.
      if (getState().docks[getState().active]?.open !== tool) toggleSmallWindow(tool);
      await until(() => getState().docks[getState().active]?.open === tool, 3000);
      await pause(300);
      click('.side-dock [data-act="undock"]');
      await until(() => present(`.panel.is-${tool}`), 3000);
      await pause(300);
    }
    await step('pan-taken', [['pan-left', () => marks().join() === shells().join() && !present('.side-dock')]]);
    click('.side-strip button');
    await until(() => present('.side-dock [data-act="undock"]'), 3000);
    // The browser's small window is open beside it: the docked one takes its place, moving, as it does when alone.
    // A system that asks for less movement gets none.
    const less = reducedMotion();
    click('.side-dock:not([inert]) [data-act="undock"]');
    const moved = document.querySelector('.stage > .panel.is-terminal')?.getAnimations().length ?? 0;
    await until(() => present('.panel .terminal') && !present('.side-dock'), 8000);
    await step('pan-undocked', [less ? ['pan-less', () => moved === 0] : ['pan-moves', () => moved > 0], ['pan-clean', () => twice()]]);

    // Over a picture: each of them, floating, docked and over the whole page.
    const tools: readonly Tool[] = ['changes', 'turns', 'members', 'terminal', 'browser', 'files', 'budget'];
    await hang(painted('arc'));
    for (const tool of tools) {
      await show(tool);
      await pause(300);
      await step(`pan-wall-${tool}`, [['pan-seen', () => clear() && noPatch()]]);
    }
    // Over the whole page: the list beside the members' columns is solid while a column goes under it.
    await show('members');
    click('.panel [data-act="full"]');
    await until(() => present('.mcs .mc-over'), 4000);
    await pause(600);
    const list = (): string => getComputedStyle(document.querySelector('.mc-over')!).backgroundColor;
    const wider = (): boolean => { const box = document.querySelector('.mcs'); return box !== null && box.scrollWidth - box.clientWidth - box.scrollLeft > 1; };
    await step('pan-wall-members-full', [['pan-list-clear', () => !wider() && noPatch()]]);
    await sizeTo(900);
    await until(wider, 3000);
    await pause(400);
    await step('pan-wall-members-narrow', [['pan-list-solid', () => wider() && !/, 0\)$/.test(list())]]);
    await sizeTo();
    click('.panel [data-act="full"]');
    await pause(400);
    await show('terminal');
    click('.panel [data-act="full"]');
    await pause(600);
    await step('pan-wall-full', [['pan-seen', () => clear() && noPatch()]]);
    click('.panel [data-act="full"]');
    await pause(400);
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock .terminal'), 4000);
    await step('pan-wall-docked', [['pan-seen', () => clear() && noPatch()]]);
    click('.side-dock [data-act="undock"]');
    await until(() => present('.panel') && !present('.side-dock'), 3000);
    await hang(await daylight());
    await step('pan-wall-light', [['pan-seen', () => clear() && noPatch()]]);
    setPrefs({ theme: 'light' });
    await until(() => !wallState.get().shown, 4000);

    // One small window at a time, one menu at a time, and nothing left of those closed: all of them opened one after another.
    const every: readonly Tool[] = ['changes', 'turns', 'members', 'browser', 'terminal', 'files', 'budget', 'sessions', 'memory', 'skills', 'tasks', 'usage', 'settings', 'projects'];
    let windows = 0;
    let menus = 0;
    const openAll = async (): Promise<void> => {
      for (const tool of every) {
        if (getState().panels[getState().active]?.tool !== tool) toggleSmallWindow(tool);
        await until(() => present(`.panel.is-${tool}`), 4000);
        await pause(120);
        windows = Math.max(windows, document.querySelectorAll('.panel').length + document.querySelectorAll('.side-dock').length);
      }
      for (const pick of document.querySelectorAll<HTMLElement>('.dock .pick:not(.context)')) {
        pick.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
        pick.click();
        await pause(120);
        // The last one's picture may still be going (`leaving.ts`): it is no menu.
        menus = Math.max(menus, document.querySelectorAll('.dock .pop:not([data-parting])').length);
      }
      document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      // The last of them is about the whole app: under it is the session's own.
      for (let at = 0; at < 2 && present('.panel'); at += 1) {
        press('Escape');
        await pause(200);
      }
      await until(() => !present('.panel') && !present('.dock .pop'), 3000);
      await pause(600);
    };
    // Once before it is counted: what is fetched the first time (colours, engines, lists) is kept on purpose.
    await openAll();
    const begun = await counters(true);
    for (let round = 0; round < 3; round += 1) await openAll();
    const after = await counters(true);
    await keepNumbers('windows opened and closed', { before: begun, after });
    await step('pan-one-at-a-time', [
      ['pan-one-window', () => windows === 1],
      ['pan-one-menu', () => menus === 1],
      ['pan-none-parting', () => document.querySelector('[data-parting]') === null],
      ['pan-nothing-left', () => (after.Nodes ?? 1e9) <= (begun.Nodes ?? 0) * 1.05 + 50 && (after.JSEventListeners ?? 1e9) <= (begun.JSEventListeners ?? 0) * 1.05 + 20 && (after.JSHeapUsedSize ?? 1e12) <= (begun.JSHeapUsedSize ?? 0) + 4e6],
    ]);

    // The light look, a narrow window, the other language.
    await show('members');
    await step('pan-light', [['pan-counts', () => document.querySelectorAll('.panel .mb').length === 2]]);
    setPrefs({ theme: 'dark', language: 'en' });
    await sizeTo(480, 760);
    await pause(400);
    await step('pan-narrow', [['pan-fits', fits], ['pan-english', () => /Permission/.test(words('.mbs-shared'))]]);
    await show('turns');
    await step('pan-narrow-turns', [['pan-fits', fits]]);
    setPrefs({ language: before.language, theme: before.theme });
    await sizeTo();
    press('Escape');
    await until(() => !present('.panel'), 3000);
  },
};
