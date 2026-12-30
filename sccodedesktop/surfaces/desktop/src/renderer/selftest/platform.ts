import { bench } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { frame, setFrame } from '../frame.ts';
import { setPrefs } from '../prefs.ts';
import { atWork } from '../standing.ts';
import { actions, BENCH, getState } from '../store.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { openSettings } from '../settings/nav.ts';
import { terms } from '../terminals.ts';
import { updates } from '../settings/updates.tsx';
import { smallPage } from '../small.tsx';
import { aligned } from './aligned.ts';
import { pause, present, until, whole, type AreaWalk, type Walk } from './kit.ts';
import { hang, painted } from './hang.ts';
import { slowed } from './smooth.ts';
import { noPatch } from './wall.ts';

interface Tray {
  readonly tip: string;
  readonly counted: boolean;
  readonly lines: readonly string[];
}
/** What the icon says and its menu lists; with what the small window shows where the menu is all there is. */
const tray = async (): Promise<Tray> => (await bridge.call('platform.tray', true)) as Tray;
const WAYS = '打开 sccode|新建会话|设置|-|退出 sccode';
const session = async (words: string): Promise<string> => {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH);
  await actions.send(words);
  return getState().active;
};
/** A key where the focus is, as a keyboard gives it: the page hears it on the way there first. */
const press = (key: string): void => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
/** On the page, a system other than this one: its room for the buttons, its ground. */
const as = (platform: string): void => void (document.documentElement.dataset['platform'] = platform);

/** The small window's page: what is in it, and what is done there. */
const its = (selector: string): HTMLElement | null => smallPage()?.document.querySelector<HTMLElement>(selector) ?? null;
const every = (selector: string): readonly HTMLElement[] => [...(smallPage()?.document.querySelectorAll<HTMLElement>(selector) ?? [])];
const heads = (): string => every('.s-in h3').map((one) => one.textContent).join('|');
/** Its picture, beside those of the app's window; and how large it is. */
const picture = async (name: string): Promise<{ readonly x: number; readonly y: number; readonly width: number; readonly height: number }> => {
  await pause(250);
  return (await bridge.call('platform.small-shot', name)) as { x: number; y: number; width: number; height: number };
};
/** An icon in a menu bar at the top, and one in a taskbar at the bottom of the screen the walk is on. */
const above = { x: 700, y: 4, width: 30, height: 22 };
const below = { x: 700, y: 10_000, width: 24, height: 24 };
const opens = async (at: typeof above): Promise<boolean> => {
  await bridge.call('platform.small-open', at);
  const drawn = await until(() => its('.s-win') !== null, 3000);
  await pause(200);
  return drawn;
};
/** Everything in it is within it, and it is as high as what it holds. */
const fits = (): boolean => {
  const [page, box] = [smallPage(), its('.s-win')?.getBoundingClientRect()];
  if (page === null || box === undefined) return false;
  const out = every('.s-win :is(button, input, p, h3, .cmd)').filter((one) => one.getClientRects().length > 0 && (one.getBoundingClientRect().right > page.innerWidth || one.getBoundingClientRect().left < 0));
  return out.length === 0 && Math.abs(box.height - page.innerHeight) <= 1 && page.document.documentElement.scrollWidth <= page.innerWidth;
};
const write = (text: string): void => {
  const field = its('.s-begin > input') as HTMLInputElement | null;
  if (field === null) return;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field) as object, 'value')?.set?.call(field, text);
  field.dispatchEvent(new (smallPage() as Window & typeof globalThis).Event('input', { bubbles: true }));
};
const key = (name: string, on = smallPage()?.document.activeElement ?? null): void => void on?.dispatchEvent(new (smallPage() as Window & typeof globalThis).KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));

/** The small window beside the icon, with what waits, what runs and what comes next in it; then with nothing. */
async function small({ step }: Walk, command: string, question: string, long: string): Promise<void> {
  const front = getState().active;
  const row = (id: string): HTMLElement | null => its(`li[data-of="${id}"]`);
  const act = (id: string, what: string): void => row(id)?.querySelector<HTMLElement>(`[data-act="${what}"]`)?.click();
  const opened = await opens(above);
  const at = await picture('dark');
  await step('small-open', [
    ['small-groups', () => opened && heads() === '待处理2|进行中|接下来'],
    ['small-command', () => row(command)?.querySelector('.cmd')?.textContent === 'npm install --save-dev vitest' && row(command)?.querySelector('[data-act="yes"]')?.textContent === '批准' && row(command)?.querySelector('[data-act="no"]') !== null],
    ['small-once', () => every('.b-ask button').every((one) => !/始终|本会话|总是/.test(one.textContent ?? ''))],
    ['small-options', () => row(question)?.querySelectorAll('[data-act="option"]').length === 2 && row(question)?.textContent?.includes('其他回答') === true],
    ['small-running', () => / 秒|分/.test(row(long)?.querySelector('.time')?.textContent ?? '') && row(long)?.querySelector('[data-act="stop"]') !== null],
    ['small-input', () => smallPage()?.document.activeElement === its('.s-begin > input') && its('.s-begin .choose') !== null && its('.s-foot')?.textContent?.includes('退出') === true],
    ['small-fits', () => fits() && at.width === 344 && at.y > 0],
    ['small-alone', () => (smallPage() as unknown as { sccode?: unknown }).sccode === undefined && smallPage()?.document.scripts.length === 0],
    ['small-behind', () => getState().active === front],
  ]);
  // With more than it may be high for: what waits and runs scrolls, and the rest stays where it is.
  const more = Array.from({ length: 8 }, () => row(command)!.cloneNode(true) as HTMLElement);
  its('.b-sheet')!.append(...more);
  await until(() => (smallPage()?.innerHeight ?? 0) > at.height, 2000);
  const tall = await picture('tall');
  const scrolls = (its('.s-in')?.scrollHeight ?? 0) > (its('.s-in')?.clientHeight ?? 0);
  const within = fits() && (its('.s-foot')?.getBoundingClientRect().bottom ?? Infinity) <= tall.height;
  for (const one of more) one.remove();
  await step('small-tall', [['small-scrolls', () => scrolls && within && tall.height <= 640]]);
  setPrefs({ theme: 'light' });
  await picture('light');
  setPrefs({ language: 'en' });
  await pause(200);
  const english = heads();
  await picture('light-en');
  setPrefs({ theme: 'dark' });
  await picture('dark-en');
  await step('small-looks', [['small-english', () => english.split('|').length === 3 && !/[\u4e00-\u9fff]/.test(english)], ['small-fits', fits]]);
  setPrefs({ language: 'zh' });
  // The wallpaper is every window's: here too, with the words of the app's own window; gone with it.
  await hang(painted('dusk'));
  await picture('wall');
  const worn = its('.s-win')!;
  const hung = getComputedStyle(worn).backgroundImage.includes('url(') && noPatch([...worn.children]) && smallPage()?.document.documentElement.hasAttribute('data-wall') === true && getComputedStyle(worn).color === getComputedStyle(document.body).color;
  setPrefs({ theme: 'dark' });
  const off = await until(() => smallPage()?.document.documentElement.hasAttribute('data-wall') === false && getComputedStyle(worn).backgroundImage === 'none', 4000);
  await step('small-wall', [['small-wall-hung', () => hung], ['small-wall-off', () => off]]);
  // Its keys were just drawn anew: a press within half a second of that is not one for them.
  await pause(700);

  // Answered where they stand: each says so and stays while the pointer is in the window.
  its('.s-win')?.dispatchEvent(new (smallPage() as Window & typeof globalThis).PointerEvent('pointerover', { bubbles: true }));
  act(command, 'no');
  act(question, 'option');
  act(long, 'stop');
  const said = (id: string): string => row(id)?.querySelector('.b-said')?.textContent ?? '';
  await until(() => said(command) !== '' && said(question) !== '', 3000);
  await picture('answered');
  const ended = await until(() => !getState().questions.some((one) => one.session === command || one.session === question) && getState().sessions[long]?.running === false, 15_000);
  await step('small-answered', [
    ['small-said', () => said(command) === '已拒绝' && said(question).startsWith('已回答：')],
    ['small-done', () => ended],
    ['small-behind', () => getState().active === front],
  ]);
  its('.s-win')?.dispatchEvent(new (smallPage() as Window & typeof globalThis).PointerEvent('pointerout', { bubbles: true }));
  await until(() => heads() === '接下来' && fits(), 5000);

  // The projects open in the window, which makes room for them; the line stays where it is.
  const was = its('.s-begin > input')?.getBoundingClientRect().top;
  its('.s-begin .choose')?.click();
  await until(() => its('.choices') !== null, 2000);
  await until(fits, 2000);
  const listed = every('.choice').length;
  await picture('projects');
  const stood = its('.s-begin > input')?.getBoundingClientRect().top === was;
  await step('small-projects', [['small-projects-there', () => listed > 1 && stood && fits()]]);
  key('Escape');
  const shut = await until(() => its('.choices') === null, 2000);

  // A task begun from here: a session behind the one in front, seen in the window, where its command is approved.
  write('整理发布说明');
  its('.s-begin .go')?.click();
  const before = getState().tabs;
  await until(() => getState().tabs.length > before.length, 5000);
  const made = getState().tabs.find((id) => !before.includes(id)) ?? '';
  const seen = await until(() => row(made) !== null, 8000);
  const emptied = (its('.s-begin > input') as HTMLInputElement).value === '';
  await picture('begun');
  const asks = await until(() => row(made)?.querySelector('[data-act="yes"]') !== undefined && row(made)?.querySelector('[data-act="yes"]') !== null, 8000);
  await pause(600);
  act(made, 'yes');
  const ran = asks && (await until(() => getState().sessions[made]?.running === false, 15_000));
  await step('small-begun', [
    ['small-list-shut', () => shut && smallPage() !== null],
    ['small-begun-seen', () => seen && emptied],
    ['small-approved', () => ran],
    ['small-behind', () => getState().active === front && !before.includes(made)],
  ]);
  // What was written and not sent is there again.
  write('没有发送的内容');
  key('Escape');
  const closed = await until(() => smallPage() === null, 3000);
  await opens(below);
  await picture('taskbar');
  await step('small-closed', [
    ['small-escape', () => closed],
    ['small-kept', () => (its('.s-begin > input') as HTMLInputElement | null)?.value === '没有发送的内容'],
    ['small-up', () => its('.s-win.up') !== null && fits()],
  ]);
  write('');

  // Only what is asked for; and with nothing to show, words that say so.
  setPrefs({ trayCount: false, trayNext: false, trayAsk: false, trayUsed: false });
  await until(() => its('.s-none') !== null, 3000);
  const bare = await picture('empty');
  const counted = ((await bridge.call('platform.tray')) as Tray).counted;
  setPrefs({ theme: 'light' });
  await picture('empty-light');
  setPrefs({ theme: 'dark' });
  await step('small-empty', [
    ['small-nothing', () => its('.s-none')?.textContent === '没有进行中的会话' && every('.s-in h3').length === 0],
    ['small-off', () => its('.s-begin') === null && its('.s-foot')?.textContent === '退出' && !counted && bare.height < 160],
  ]);
  setPrefs({ trayCount: true, trayNext: true, trayAsk: true, trayUsed: true });
  // Its way to the settings: the app's window shows them, and it is gone.
  its('[data-act="settings"]')?.click();
  await until(() => smallPage() === null && present('.is-settings'), 3000);
  await step('small-settings', [['small-gone', () => smallPage() === null && present('.is-settings')]]);
  press('Escape');
  await until(() => !present('.is-settings'), 3000);
}

export const walk: AreaWalk = {
  titles: {
    'small-open': '點圖標：小窗，從上到下是待處理、進行中、接下來、輸入框、用量和退出（圖在 small-*.png）',
    'small-groups': '待處理 2、進行中、接下來，依次排列', 'small-command': '等批准的寫明命令，有批准和拒絕', 'small-once': '沒有長期許可的按鈕', 'small-options': '等回答的，每個選項一個按鈕，另有「其他回答」',
    'small-running': '運行中的有用時和停止', 'small-input': '焦點在輸入框，旁邊選項目，最下面是退出', 'small-fits': '內容不超出小窗，小窗和內容一樣高', 'small-alone': '小窗沒有通到主進程的橋，也沒有自己的腳本', 'small-behind': '主窗口停在原來的會話',
    'small-wall': '主題選「壁紙」（圖：small-wall.png）', 'small-wall-hung': '小窗透出同一張圖，裡面沒有一塊是實的', 'small-wall-off': '換回深色，小窗的壁紙也收起',
    'small-tall': '內容比小窗的上限高（圖：small-tall.png）', 'small-scrolls': '待處理和進行中在裡面滾動，輸入框和退出留在原處，高度不超過上限',
    'small-looks': '小窗：淺色、英文', 'small-english': '三組的標題都是英文',
    'small-answered': '在小窗裡拒絕、回答、停止', 'small-said': '每一行寫明已拒絕、已回答，留在原處', 'small-done': '拒絕和回答都送到了，運行的停了',
    'small-projects': '選項目：列表在小窗裡展開', 'small-projects-there': '小窗跟著變高，輸入框不動',
    'small-begun': '從小窗開始一個任務', 'small-list-shut': 'Esc 先收起項目列表，小窗還在', 'small-begun-seen': '新會話出現在小窗裡，輸入框清空', 'small-approved': '它要運行的命令在小窗裡批准，運行到結束',
    'small-closed': 'Esc 收起；從下方的任務欄再打開', 'small-escape': '小窗收起了', 'small-kept': '沒有發送的內容還在', 'small-up': '往上長，不超出',
    'small-empty': '沒有要顯示的', 'small-nothing': '寫明沒有進行中的會話', 'small-off': '關掉的幾項都不出現，圖標不顯示數字',
    'small-settings': '小窗的設置按鈕', 'small-gone': '小窗收起，主窗口打開設置',
    'platform-tray': '三個會話：一個等批准，一個等回答，一個在運行；菜單就是全部的地方（Linux）按會話列出',
    'tray-tip': '圖標的提示寫著 2 項待處理',
    'tray-lines': '菜單：兩項待處理各一行（會話、狀態），再是運行中的會話、接下來、打開、新建、設置、退出',
    'tray-short': '有小窗的系統，右鍵菜單只有打開、新建、設置、退出',
    'platform-press': '點菜單裡等批准的那一行：打開那個會話',
    'press-opens': '那個會話在前面，批准卡在輸入框裡',
    'platform-down': '後台服務停了，又回來',
    'down-still': '停著的時候，托盤不列運行中的會話',
    'down-again': '回來以後，運行中的會話還在',
    'platform-quit-reached': '按鈕都點得到，不被系統的按鈕壓住',
    'platform-quit': '有運行中和待處理時退出：先說明每一項會怎樣',
    'quit-lines': '運行中、待處理各一行，寫明退出後怎樣；有定時任務時再一行',
    'quit-at-once': '一出現，按鍵就歸它（電腦慢時也是）',
    'quit-focus': '焦點在「退出」上',
    'quit-tab': 'Tab 只在這個小窗的按鈕之間走',
    'platform-quit-closed': 'Esc：取消退出',
    'quit-closed': '小窗關了',
    'quit-kept': '待批准的沒有被 Esc 拒絕',
    'platform-quit-light': '退出前的說明：淺色',
    'platform-quit-narrow': '退出前的說明：最窄的窗口',
    'quit-fits': '不超出窗口的寬',
    'platform-quit-en': '退出前的說明：英文',
    'platform-narrow-title': '380 寬，Windows：字標後面是項目', 'narrow-title-line': '項目和字標：沒有差一點點沒對上的', 'narrow-title-in': '不碰到系統的三個按鈕，和字標在一條線上', 'platform-narrow-menu': '點開是項目的菜單', 'narrow-menu-in': '整個在窗口裡', 'platform-narrow-branches': '從菜單切換分支', 'narrow-branches-in': '分支列表長在項目底下，沒有超出窗口',
    'platform-windows-bar': '按鈕在右的標題欄：右邊留給系統的按鈕',
    'bar-room': '項目按鈕和系統的按鈕不重疊',
    'platform-system-bar': '系統畫標題欄：字標在會話行最左，項目和 Git 狀態在最右',
    'system-bar-row': '字標、標籤、項目在同一行，不重疊',
    'platform-system-bar-full': '系統畫標題欄，二十四個標籤：標籤先收窄、再在自己的範圍裡滾動',
    'platform-system-bar-small': '系統畫標題欄，二十四個標籤，700 寬的窗口：標籤收過以後，項目名再收',
    'platform-contrast': '強制顏色：狀態是形狀，選中是粗線',
    'contrast-on': '頁面在強制顏色下',
    'platform-contrast-settings': '強制顏色：設置裡的分段、滑塊、開關',
    'platform-contrast-models': '強制顏色：設置裡接模型，勾選框和輸入框有邊',
    'contrast-ticks': '勾了和沒勾的都有邊框',
    'platform-contrast-quit': '強制顏色：退出前的說明',
    'platform-settled': '都處理完：托盤沒有要列的',
    'tray-empty': '提示只寫名字，菜單只剩打開、新建、設置、退出',
    'window-rows': '設置：菜單欄圖標的開關',
    'platform-settings': '設置裡的托盤一項', 'tray-row': '圖標的開關，下面是小窗各部分的開關（Linux 只有數字和接下來）', 'tray-none': '這個桌面不顯示托盤圖標：寫明，沒有開關',
    'platform-about': '還沒有發版地址時，關於裡沒有更新',
    'updates-hidden': '沒有發布地址時，設置裡不出現更新',
    'platform-updates-ready': '更新：已下載，重啟後生效，更新內容展開',
    'channel-none': '沒有預覽版時不出現更新通道', 'updates-ready': '寫明版本和「立即重啟」',
    'platform-updates-fetching': '更新：下載中，淺色，480 寬的窗口',
    'updates-fits': '不超出小窗的寬',
    'platform-updates-failed': '更新：新版本沒有啟動，已恢復；英文',
    'platform-updates-off': '更新：關了自動下載，找到新版本，等人點下載',
    'platform-rail-none': '沒有新版本：左邊沒有「更新」', 'rail-none': '左邊沒有「更新」按鈕',
    'platform-rail-new': '有新版本：左邊「设置」上面多一個「更新」', 'rail-new': '看得見，寫着「更新」', 'rail-still': '「设置」沒有動，隔 6 像素',
    'platform-card': '按下去：旁邊的小卡', 'card-says': '新版本和當前版本', 'card-keys': '立即更新、暂不更新、不再提醒，光標在第一個', 'card-notes': '更新說明是一條鏈接，不寫在卡裡', 'card-fits': '整張在窗口裡，按鈕一行', 'card-beside': '從左欄的邊起 8 像素',
    'platform-card-waits': '要等任務結束', 'card-waits': '說明在等什麼，可以取消，按鈕外有圈在轉',
    'platform-card-fetching': '正在下載，淺色', 'card-fetching': '進度和大小',
    'platform-card-failed': '沒下成', 'card-failed': '原因和「重试」',
    'platform-card-english': '小卡，英文', 'platform-card-shut': 'Esc 關上', 'card-shut': '光標回到按鈕',
    'platform-rail-later': '按了「暂不更新」', 'rail-as-before': '左欄和沒有新版本時一樣', 'rail-stop': '左欄仍有一個 Tab 停留的按鈕',
    'platform-menu-new': '480 寬：收起的菜單裡', 'menu-new': '菜單裡有「更新」，按鈕上有點或待處理的個數',
    'platform-card-narrow': '480 寬的小卡，不能自動更新的安裝方式', 'card-by-hand': '「打开下载页」和原因',
  },
  async run(walk) {
    const { step } = walk;
    const asks = (id: string): boolean => getState().questions.some((question) => question.session === id);
    // What other areas left waiting or at work is ended first: the tray counts every session.
    const settle = async (): Promise<void> => {
      const busy = (): string[] => getState().tabs.filter((id) => getState().sessions[id]?.running === true);
      for (const question of getState().questions) actions.giveAnswer(question.question, question.kind === 'key' ? false : null);
      for (const id of busy()) {
        actions.activate(id);
        actions.stop();
      }
      await until(() => getState().questions.length === 0 && busy().length === 0, 15_000);
    };
    await settle();
    await until(() => atWork(bench.get().doing).running === 0, 15_000);
    // What cannot be stopped from here (a schedule's run) is counted with the three.
    const others = atWork(bench.get().doing).running;
    const running = String(others + 3);
    const key = await session('platform: command');
    const answer = await session('platform: question');
    const long = await session('platform: long');
    await until(() => asks(key) && asks(answer), 15_000);
    let now: Tray = { tip: '', counted: false, lines: [] };
    await until(() => getState().sessions[long]?.running === true, 5000);
    await pause(300);
    now = await tray();
    const line = now.lines.indexOf('platform: command · 待批准');
    const short = ((await bridge.call('platform.tray')) as Tray).lines.join('|');
    await step('platform-tray', [
      ['tray-tip', () => now.tip === 'sccode · 2 项待处理'],
      // In the order they came to wait, which is either.
      ['tray-lines', () => [0, 1].includes(line) && now.lines.slice(0, 2).includes('platform: question · 待回答') && now.lines.slice(2, 3 + others).includes('platform: long') && now.lines.slice(3 + others).join('|').startsWith('-|接下来：') && now.lines.join('|').endsWith(`-|${WAYS}`)],
      ['tray-short', () => bridge.platform === 'linux' || short === WAYS],
    ]);
    await bridge.call('platform.press', line, true);
    await until(() => getState().active === key, 3000);
    await step('platform-press', [['press-opens', () => getState().active === key && present('.capsule.wait .ask')]]);

    // The service is away: nothing is at work that quitting would end.
    window.postMessage({ sccodeHost: { running: false } }, '*');
    await until(() => getState().hostDown, 3000);
    await pause(300);
    now = await tray();
    const down = now.lines;
    window.postMessage({ sccodeHost: { running: true } }, '*');
    await until(() => !getState().hostDown, 3000);
    await pause(300);
    now = await tray();
    await step('platform-down', [
      ['down-still', () => !down.includes('platform: long')],
      ['down-again', () => now.lines.includes('platform: long')],
    ]);

    // The word before quitting: with this page's own keys, and what is under it left as it is.
    const inside = (): boolean => document.querySelector('.quit')?.contains(document.activeElement) === true;
    const quits = async (): Promise<boolean> => {
      await bridge.call('platform.ask');
      return until(() => present('.modal .quit'), 3000);
    };
    // On a slow computer something else may come between its being drawn and what is done after that: a key pressed then too.
    let atOnce = false;
    const comes = new MutationObserver(() => {
      if (document.querySelector('.quit') === null) return;
      comes.disconnect();
      atOnce = inside();
    });
    comes.observe(document.body, { childList: true, subtree: true });
    await slowed(20);
    const shown = await quits();
    await slowed(1);
    comes.disconnect();
    const focused = document.activeElement;
    let kept = true;
    for (let at = 0; at < 4; at += 1) {
      press('Tab');
      kept &&= inside();
    }
    (focused as HTMLElement | null)?.focus();
    // A program at work in a terminal, which another area may have left, has its line between the two, with how many there are.
    const inTerminals = terms.get().all.filter((one) => one.busy && one.exited === undefined).length;
    const quitting = [`运行中 ${running} 个会话`, ...(inTerminals === 0 ? [] : [`终端中运行的程序 ${String(inTerminals)} 个`]), '待处理 2 项'].join('|');
    await step('platform-quit', [
      ['platform-quit-reached', () => whole('.modal')],
      ['quit-lines', () => shown && [...document.querySelectorAll('.quit .list strong')].map((one) => one.textContent).join('|').startsWith(quitting)],
      ['quit-at-once', () => atOnce],
      ['quit-focus', () => focused?.textContent === '退出'],
      ['quit-tab', () => kept],
    ]);
    press('Escape');
    await until(() => !present('.quit'), 3000);
    await step('platform-quit-closed', [
      ['quit-closed', () => !present('.quit')],
      ['quit-kept', () => asks(key) && asks(answer)],
    ]);
    setPrefs({ theme: 'light' });
    await quits();
    await step('platform-quit-light');
    await bridge.call('platform.size', 380, 620);
    await step('platform-quit-narrow', [['quit-fits', () => document.querySelector('.quit')!.getBoundingClientRect().right <= window.innerWidth]]);
    await bridge.call('platform.size', 1000, 860);
    press('Escape');
    setPrefs({ theme: 'dark', language: 'en' });
    await pause(300);
    await quits();
    await step('platform-quit-en');
    press('Escape');
    setPrefs({ language: 'zh' });
    await pause(300);

    // The bars of the other systems, drawn here: the room they keep, not the system's own buttons.
    const platform = document.documentElement.dataset['platform'] ?? '';
    as('win32');
    await step('platform-windows-bar', [['bar-room', () => document.querySelector('.where')!.getBoundingClientRect().right <= window.innerWidth - 150]]);
    // As narrow as it gets, beside those buttons: the project after the word mark, and its branches from its menu.
    const { active: front } = getState();
    await bridge.call('platform.size', 380, 620);
    await until(() => Math.abs(window.innerWidth - 380) < 3, 3000);
    const at = (selector: string): DOMRect => document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
    const project = '.titlebar .where > [data-tool="projects"]';
    await step('platform-narrow-title', [['narrow-title-line', () => aligned('.titlebar')], ['narrow-title-in', () => at(project).width > 60 && at(project).left >= at('.brand').right && at(project).right <= window.innerWidth - 150 && Math.abs(at(project).top + at(project).bottom - at('.brand').top - at('.brand').bottom) <= 1]]);
    document.querySelector<HTMLElement>(project)?.click();
    await until(() => present('.floating.menu'), 3000);
    await step('platform-narrow-menu', [['narrow-menu-in', () => at('.floating.menu').left >= 0 && at('.floating.menu').right <= window.innerWidth && at('.floating.menu').bottom <= window.innerHeight]]);
    document.querySelector<HTMLElement>('.floating.menu [data-item="branches"]')?.click();
    await until(() => present('.branch-menu .choice'), 5000);
    await step('platform-narrow-branches', [['narrow-branches-in', () => getState().active === front && at('.branch-menu').top >= at(project).bottom && at('.branch-menu').left >= 0 && at('.branch-menu').right <= window.innerWidth]]);
    press('Escape');
    await until(() => !present('.branch-menu'), 3000);
    await bridge.call('platform.size', 1000, 860);
    await until(() => Math.abs(window.innerWidth - 1000) < 3, 3000);
    as('linux');
    const { bar } = frame.get();
    setFrame({ bar: 'system' });
    await until(() => present('.tabs .where'), 3000);
    // The row in order, nothing over anything else: the tabs give way first, then the project's name.
    const inRow = (): boolean => {
      const [brand, list, where] = ['.brand', '.tab-list', '.where'].map((selector) => document.querySelector(selector)!.getBoundingClientRect());
      return brand!.right + 8 <= list!.left && list!.width >= 200 && list!.right <= where!.left && where!.right <= window.innerWidth && Math.abs((brand!.top + brand!.bottom) / 2 - (where!.top + where!.bottom) / 2) < 4;
    };
    await step('platform-system-bar', [['system-bar-row', inRow]]);
    const more: string[] = [];
    while (getState().tabs.length < 24) {
      await actions.newSession(bridge.selftestProject);
      more.push(getState().active);
    }
    await step('platform-system-bar-full', [['system-bar-row', inRow]]);
    await bridge.call('platform.size', 700, 620);
    await until(() => Math.abs(window.innerWidth - 700) < 3, 3000);
    await step('platform-system-bar-small', [['system-bar-row', inRow]]);
    await bridge.call('platform.size', 1000, 860);
    for (const id of more) actions.close(id);
    setFrame({ bar });
    as(platform);

    // Forced colours: the states and what is chosen, then controls, then the word before quitting.
    await bridge.call('platform.contrast', true);
    actions.activate(long);
    toggleSmallWindow('changes');
    await step('platform-contrast', [['contrast-on', () => matchMedia('(forced-colors: active)').matches]]);
    toggleSmallWindow('settings');
    await step('platform-contrast-settings');
    openSettings('connect');
    await until(() => present('[data-service]'), 6000);
    // The made-up list of services is gone once the settings' walk has cleared what can be made again: then it is the program's own.
    (document.querySelector<HTMLElement>('[data-service="example-cloud"]') ?? document.querySelector<HTMLElement>('[data-service]'))?.click();
    await until(() => present('.model-list'), 3000);
    await step('platform-contrast-models', [['contrast-ticks', () => ['true', 'false'].every((on) => present(`.set-tick[data-on="${on}"]`) && getComputedStyle(document.querySelector(`.set-tick[data-on="${on}"]`)!).borderTopStyle === 'solid')]]);
    press('Escape');
    await quits();
    await step('platform-contrast-quit');
    press('Escape');
    await bridge.call('platform.contrast', false);

    await small(walk, key, answer, long);

    // All of it settled: the icon has nothing to say.
    await settle();
    await pause(300);
    now = await tray();
    await step('platform-settled', [['tray-empty', () => now.tip === 'sccode' && !now.lines.some((one) => one.startsWith('platform:')) && now.lines.join('|').endsWith(WAYS)]]);
    openSettings('general');
    await until(() => present('[data-row="tray"]'), 3000);
    document.querySelector('[data-row="tray"]')?.scrollIntoView({ block: 'center' });
    // Not every desktop of Linux shows such icons: there the row says so and has no switch.
    const none = bridge.platform === 'linux' && (await bridge.call('platform.trays')) === false;
    await step('platform-settings', [none ? ['tray-none', () => !present('[data-row="tray"] .switch') && document.querySelector('[data-row="tray"]')?.textContent?.includes('不显示托盘图标') === true] : ['tray-row', () => present('[data-row="tray"] .switch') && ['trayCount', 'trayNext'].every((id) => present(`[data-row="${id}"] .switch`)) && ['trayWork', 'trayAsk', 'trayUsed'].every((id) => present(`[data-row="${id}"] .switch`) === (bridge.platform !== 'linux'))]]);
    openSettings('about');
    await until(() => present('[data-row="version"]'), 3000);
    await step('platform-about', [['updates-hidden', () => !present('[data-row="update"]')]]);

    // Updates: no release is reached here, so each state is given as the main process would.
    const base = { current: '0.1.0', auto: true, channel: 'stable', previews: false, checkedAt: new Date().toISOString(), byHand: false, remind: true, held: false, quiet: false, version: '0.2.0', notes: { zh: '- 终端面板支持分屏\n- 修复长会话滚动时的停顿', en: '- The terminal panel can be split\n- Fixed pauses when scrolling long sessions' } } as const;
    const shows = async (): Promise<void> => {
      await until(() => present('.update'), 3000);
      document.querySelector('.update')?.scrollIntoView({ block: 'end' });
      await pause(250);
    };
    updates.set({ state: { ...base, phase: 'ready' } });
    await shows();
    document.querySelector<HTMLElement>('.update .notes')?.click();
    await shows();
    await step('platform-updates-ready', [['updates-ready', () => document.querySelector('.update .line')?.textContent === '有新版本 0.2.0，重启后生效立即重启' && present('.update .prose li')], ['channel-none', () => present('[data-row="autoUpdate"]') && !present('[data-row="channel"]')]]);
    setPrefs({ theme: 'light' });
    await bridge.call('platform.size', 480, 620);
    updates.set({ state: { ...base, phase: 'fetching', got: 47_300_000, size: 108_900_000 } });
    await shows();
    await step('platform-updates-fetching', [
      [
        'updates-fits',
        () => {
          const box = document.querySelector('.update')!;
          return box.scrollWidth <= box.clientWidth && box.getBoundingClientRect().right <= window.innerWidth;
        },
      ],
    ]);
    await bridge.call('platform.size', 1000, 860);
    updates.set({ state: { ...base, auto: false, phase: 'found' } });
    await shows();
    await step('platform-updates-off');
    setPrefs({ theme: 'dark', language: 'en' });
    updates.set({ state: { ...base, phase: 'failed', trouble: 'install' } });
    await shows();
    await step('platform-updates-failed');
    setPrefs({ language: 'zh' });
    press('Escape');

    // The button in the rail: not there before there is something to do, then its card says what can be done.
    updates.set({ state: { ...base, phase: 'latest' } });
    await pause(400);
    const rail = (name: string): HTMLElement | undefined => document.querySelector<HTMLElement>(`.rail [data-rail="${name}"]`) ?? undefined;
    const seen = (name: string): boolean => rail(name)?.checkVisibility({ visibilityProperty: true }) === true;
    const card = (): HTMLElement | undefined => document.querySelector<HTMLElement>('.up-card') ?? undefined;
    const keys = (): string => [...(card()?.querySelectorAll('.up-keys .btn') ?? [])].map((one) => one.textContent).join('|');
    const said = (): string => card()?.querySelector('p')?.textContent ?? '';
    const fits = (): boolean => ((at) => at !== undefined && at.left >= 8 && at.right <= innerWidth - 8 && at.top >= 8 && at.bottom <= innerHeight - 8 && card()!.scrollWidth <= card()!.clientWidth)(card()?.getBoundingClientRect());
    const oneRow = (): boolean => new Set([...(card()?.querySelectorAll('.up-keys .btn') ?? [])].map((one) => Math.round(one.getBoundingClientRect().top))).size === 1;
    const gap = (): number => (rail('settings')?.getBoundingClientRect().top ?? 0) - Math.max(...[...document.querySelectorAll('.rail .rail-btn')].filter((one) => one !== rail('settings') && one !== rail('update')).map((one) => one.getBoundingClientRect().bottom));
    const before = { at: rail('settings')?.getBoundingClientRect().top, gap: gap() };
    await step('platform-rail-none', [['rail-none', () => !seen('update')]]);
    updates.set({ state: { ...base, phase: 'ready' } });
    await pause(400);
    await step('platform-rail-new', [
      ['rail-new', () => seen('update') && rail('update')?.textContent === '更新'],
      ['rail-still', () => rail('settings')?.getBoundingClientRect().top === before.at && Math.abs((rail('models')?.getBoundingClientRect().top ?? 0) - (rail('update')?.getBoundingClientRect().bottom ?? 0) - 6) < 0.6],
    ]);
    rail('update')?.click();
    await until(() => card() !== undefined, 2000);
    await pause(250);
    await step('platform-card', [
      ['card-says', () => card()?.querySelector('h2')?.textContent === '有新版本 0.2.0' && card()?.querySelector('small')?.textContent === '当前 0.1.0'],
      ['card-keys', () => keys() === '立即更新|暂不更新|不再提醒' && document.activeElement?.textContent === '立即更新'],
      ['card-notes', () => card()?.querySelector('[data-act="update-notes"]')?.textContent === '查看详细更新说明' && card()?.querySelector('.prose') === null],
      ['card-fits', () => fits() && oneRow()],
      ['card-beside', () => (card()?.getBoundingClientRect().left ?? 0) === 72],
    ]);
    updates.set({ state: { ...base, phase: 'waiting' } });
    await pause(250);
    await step('platform-card-waits', [['card-waits', () => keys() === '取消更新' && said().includes('自动更新并重新打开窗口') && present('.up-ring.up-waits')]]);
    updates.set({ state: { ...base, auto: false, phase: 'fetching', got: 47_300_000, size: 108_900_000 } });
    setPrefs({ theme: 'light' });
    await pause(400);
    await step('platform-card-fetching', [['card-fetching', () => keys() === '' && card()?.querySelector('.num')?.textContent === '47.3 / 108.9 MB' && fits()]]);
    updates.set({ state: { ...base, auto: false, phase: 'failed', trouble: 'network' } });
    await pause(250);
    await step('platform-card-failed', [['card-failed', () => keys() === '重试' && seen('update') && said() === '无法连接更新服务器检查网络连接后重试。' && fits()]]);
    await pause(250);
    // Another language draws the page anew: the card is opened again.
    setPrefs({ language: 'en' });
    updates.set({ state: { ...base, phase: 'ready' } });
    await until(() => seen('update') && rail('update')?.textContent === 'Update', 2000);
    rail('update')?.focus();
    rail('update')?.click();
    await until(() => card() !== undefined, 2000);
    await pause(250);
    await step('platform-card-english', [['card-fits', () => fits() && oneRow()]]);
    press('Escape');
    await pause(250);
    await step('platform-card-shut', [['card-shut', () => card() === undefined && document.activeElement === rail('update')]]);
    // Put off, or no reminders wanted: the button goes, and the rail is as it was.
    setPrefs({ language: 'zh', theme: 'dark' });
    await until(() => rail('update')?.textContent === '更新', 2000);
    rail('update')?.click();
    await until(() => card() !== undefined, 2000);
    card()?.querySelector<HTMLElement>('[data-act="update-later"]')?.click();
    updates.set({ state: { ...base, phase: 'ready', held: true, quiet: true } });
    await pause(400);
    await step('platform-rail-later', [['rail-none', () => !seen('update') && card() === undefined], ['rail-as-before', () => rail('settings')?.getBoundingClientRect().top === before.at && Math.abs(gap() - before.gap) < 0.6], ['rail-stop', () => document.querySelectorAll('.rail button[tabindex="0"]').length === 1 && document.querySelector('.rail button[tabindex="0"]')?.checkVisibility({ visibilityProperty: true }) === true]]);
    updates.set({ state: { ...base, byHand: true, phase: 'found' } });
    // Narrower than the rail: in the menu that holds the same.
    await bridge.call('platform.size', 480, 620);
    await until(() => document.querySelector('.rail-menu')?.checkVisibility() === true, 2000);
    await pause(300);
    document.querySelector<HTMLElement>('.rail-menu .rail-btn')?.click();
    await until(() => present('.rail-pop'), 2000);
    await pause(250);
    await step('platform-menu-new', [['menu-new', () => document.querySelector('.rail-pop .new')?.textContent === '更新' && present('.rail-menu .rail-btn :is(.dot, .count)')]]);
    document.querySelector<HTMLElement>('.rail-pop .new')?.click();
    await until(() => card() !== undefined, 2000);
    await pause(250);
    await step('platform-card-narrow', [['card-by-hand', () => keys() === '打开下载页|暂不更新|不再提醒' && said().startsWith('当前安装方式不能自动更新')], ['card-fits', () => fits() && oneRow()]]);
    press('Escape');
    await bridge.call('platform.size', 1000, 860);
    updates.set({ state: undefined });
    await pause(300);
  },
};
