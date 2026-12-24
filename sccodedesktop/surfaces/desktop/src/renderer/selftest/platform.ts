import { bench } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { frame, setFrame } from '../frame.ts';
import { setPrefs } from '../prefs.ts';
import { atWork } from '../standing.ts';
import { actions, BENCH, getState } from '../store.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { openSettings } from '../settings/nav.ts';
import { updates } from '../settings/updates.tsx';
import { pause, present, until, whole, type AreaWalk } from './kit.ts';
import { slowed } from './smooth.ts';

interface Tray {
  readonly tip: string;
  readonly lines: readonly string[];
}
const tray = async (): Promise<Tray> => (await bridge.call('platform.tray')) as Tray;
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

export const walk: AreaWalk = {
  titles: {
    'platform-tray': '三個會話：一個等批准，一個等回答，一個在運行；托盤的菜單按會話列出',
    'tray-tip': '圖標的提示寫著 2 項待處理',
    'tray-lines': '菜單：兩項待處理各一行（會話、狀態、內容），再是運行中的數、新會話、打開、退出',
    'platform-press': '點菜單裡等批准的那一行：打開那個會話',
    'press-opens': '那個會話在前面，批准卡在輸入框裡',
    'platform-down': '後台服務停了，又回來',
    'down-still': '停著的時候，托盤不說有運行中的會話',
    'down-again': '回來以後，運行中的數和原來一樣',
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
    'tray-empty': '提示只寫名字，菜單只剩新會話、打開、退出',
    'window-rows': '設置：菜單欄圖標的開關',
    'platform-settings': '設置裡的托盤一項', 'tray-none': '這個桌面不顯示托盤圖標：寫明，沒有開關',
    'platform-about': '還沒有發版地址時，關於裡沒有更新',
    'updates-hidden': '沒有發布地址時，設置裡不出現更新',
    'platform-updates-ready': '更新：已下載，重啟後生效，更新內容展開',
    'channel-none': '沒有預覽版時不出現更新通道', 'updates-ready': '寫明版本和「立即重啟」',
    'platform-updates-fetching': '更新：下載中，淺色，480 寬的窗口',
    'updates-fits': '不超出小窗的寬',
    'platform-updates-failed': '更新：新版本沒有啟動，已恢復；英文',
    'platform-updates-off': '更新：關了自動下載，找到新版本，等人點下載',
  },
  async run({ step }) {
    const asks = (id: string): boolean => getState().questions.some((question) => question.session === id);
    // What other areas left waiting or at work is ended first: the tray counts every session.
    const settle = async (): Promise<void> => {
      const busy = (): string[] => getState().tabs.filter((id) => getState().sessions[id]?.running === true);
      for (const question of getState().questions) actions.answer(question.question, question.kind === 'key' ? false : null);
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
    let now: Tray = { tip: '', lines: [] };
    await until(() => getState().sessions[long]?.running === true, 5000);
    await pause(300);
    now = await tray();
    const line = now.lines.findIndex((one) => one.startsWith('platform: command · 待批准'));
    await step('platform-tray', [
      ['tray-tip', () => now.tip === 'sccode · 2 项待处理'],
      // In the order they came to wait, which is either.
      ['tray-lines', () => now.lines[0] === '2 项待处理' && now.lines[line]!.includes('运行命令 npm install --save-dev vitest') && now.lines.slice(1, 3).some((one) => one.startsWith('platform: question · 待回答')) && now.lines.slice(3).join('|') === `-|运行中 ${running}|-|新会话|打开 sccode|-|退出`],
    ]);
    await bridge.call('platform.press', line);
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
      ['down-still', () => !down.some((one) => one.startsWith('运行中'))],
      ['down-again', () => now.lines.includes(`运行中 ${running}`)],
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
    await step('platform-quit', [
      ['platform-quit-reached', () => whole('.modal')],
      ['quit-lines', () => shown && [...document.querySelectorAll('.quit .list strong')].map((one) => one.textContent).join('|').startsWith(`运行中 ${running} 个会话|待处理 2 项`)],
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
    openSettings('models', 'connect');
    await until(() => present('[data-service="example-cloud"]'), 6000);
    document.querySelector<HTMLElement>('[data-service="example-cloud"]')?.click();
    await until(() => present('.model-list'), 3000);
    await step('platform-contrast-models', [['contrast-ticks', () => ['true', 'false'].every((on) => getComputedStyle(document.querySelector(`.set-tick[data-on="${on}"]`)!).borderTopStyle === 'solid')]]);
    press('Escape');
    await quits();
    await step('platform-contrast-quit');
    press('Escape');
    await bridge.call('platform.contrast', false);

    // All of it settled: the icon has nothing to say.
    await settle();
    await pause(300);
    now = await tray();
    await step('platform-settled', [['tray-empty', () => now.tip === 'sccode' && now.lines.join('|') === '新会话|打开 sccode|-|退出']]);
    openSettings('general');
    await until(() => present('[data-row="tray"]'), 3000);
    document.querySelector('[data-row="tray"]')?.scrollIntoView({ block: 'center' });
    // Not every desktop of Linux shows such icons: there the row says so and has no switch.
    const none = bridge.platform === 'linux' && (await bridge.call('platform.trays')) === false;
    await step('platform-settings', [none ? ['tray-none', () => !present('[data-row="tray"] .switch') && document.querySelector('[data-row="tray"]')?.textContent?.includes('不显示托盘图标') === true] : ['tray-row', () => present('[data-row="tray"] .switch')]]);
    openSettings('about');
    await until(() => present('[data-row="version"]'), 3000);
    await step('platform-about', [['updates-hidden', () => !present('[data-row="update"]')]]);

    // Updates: no release is reached here, so each state is given as the main process would.
    const base = { current: '0.1.0', auto: true, channel: 'stable', previews: false, checkedAt: new Date().toISOString(), byHand: false, version: '0.2.0', notes: { zh: '- 终端面板支持分屏\n- 修复长会话滚动时的停顿', en: '- The terminal panel can be split\n- Fixed pauses when scrolling long sessions' } } as const;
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
    updates.set({ state: undefined });
    setPrefs({ language: 'zh' });
    press('Escape');
  },
};
