/** The self-test's part of the row of tabs from the keyboard and the middle button: closed and opened again, back to the last used (`selftest-seed/sessions.mjs`). */

import { projectOf } from '../belongs.ts';
import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { keep } from '../sessionacts.ts';
import { openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState } from '../store.ts';
import { box, pause, present, setField, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const mac = bridge.platform === 'darwin';
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const heard = (type: 'keydown' | 'keyup', key: string, held: KeyboardEventInit = {}): boolean => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...held }));
const reopen = (): void => void heard('keydown', 'T', { shiftKey: true, metaKey: mac, ctrlKey: !mac });
const controlTab = (shiftKey = false): void => void heard('keydown', 'Tab', { ctrlKey: true, shiftKey });
const letGo = (): void => void heard('keyup', 'Control');
const tabOf = (id: string): HTMLElement | null => document.querySelector(`.tab[data-session="${CSS.escape(id)}"]`);
const middle = (tab: HTMLElement | null): void => {
  tab?.dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true }));
  tab?.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
};

export const walk: AreaWalk = {
  titles: {
    'tabs-closed': '關掉三個標籤：命令鍵、中鍵、標籤的叉',
    'tabs-shut': '三個都不在，會話還在',
    'tabs-again': '連按三次重開：都回來了',
    'tabs-stood': '每個都在原來的位置，最後重開的在前面',
    'tabs-words': '輸入框裡沒發出去的字也還在',
    'tabs-menu': '標籤的菜單：關閉、關閉其他、關閉右側、重新打開，帶快捷鍵',
    'tabs-menu-items': '四項，快捷鍵照這個系統寫',
    'tabs-others': '關閉其他，再從「+」的菜單一個個打開',
    'tabs-ways': '「+」旁邊的箭頭：在哪個項目新建、打開文件夾、導入', 'tabs-ways-listed': '第一項是當前項目，下面是其他項目，再是打開文件夾和導入', 'tabs-ways-import': '選了另一個項目，再選導入', 'tabs-ways-there': '在那個項目裡開了會話；導入打開會話窗口的導入頁',
    'tabs-new-here': '「+」和 ⌘T：在前面這個會話的項目裡新建', 'tabs-new-latest': '工作台上是最近做過的項目', 'tabs-new-front': '會話在前面時是它的項目，按鈕和快捷鍵一樣',
    'tabs-one-left': '只剩一個',
    'tabs-order': '全部回來，順序和原來一樣',
    'tabs-tap': '輕按一下 ⌃Tab：回到上一個，再按一下又回來，不出現列表',
    'tabs-back-forth': '兩個之間來回',
    'tabs-held': '按住 ⌃Tab：最近用過的標籤，最近的在上',
    'tabs-listed': '列表按上次使用排，選中的是上一個',
    'tabs-stays': '還沒鬆開，頁面沒有切換',
    'tabs-held-light': '淺色、窄窗口',
    'tabs-held-in': '列表整個在窗口裡',
    'tabs-escaped': 'Esc：列表收起，什麼也沒換',
    'tabs-let-go': '鬆開：到選中的那個，焦點在輸入框',
    'tabs-chosen': '到了選中的那個',
    'tabs-from-bench': '在工作台上：回到上次用的那個',
    'tabs-bench': '從工作台回來',
    'tabs-alike': '三個同名的標籤：旁邊是各自的第一句話',
    'tabs-alike-words': '第一句話不同就寫第一句話，不寫時間',
    'tabs-rename': '標籤的菜單：重命名，就在標籤裡改', 'tabs-own-items': '關閉之後是重命名、歸檔、刪除', 'tabs-rename-in': '輸入框在那個標籤裡，有焦點',
    'tabs-archived': '從標籤歸檔：標籤跟著收走，有「撤銷」', 'tabs-renamed': '回車後標籤換了名，焦點在標籤上', 'tabs-away': '會話在「已归档」，標籤沒了',
    'tabs-archive-undone': '按「撤銷」', 'tabs-back-too': '會話和標籤都回來',
    'rail-tips': '左邊的圖標：旁邊是名稱和快捷鍵',
    'rail-named': '每個都有名稱給讀屏，提示裡也有',
    'rail-keys': '工作台、會話、設置寫著快捷鍵，也告訴讀屏',
    'tabs-keys-listed': '設置 → 關於：快捷鍵裡有這兩條',
    'tabs-keys-shown': '兩條都在，照這個系統寫',
  },
  async run({ step }) {
    // Four of the sessions there are, and nothing else: the row as this walk knows it.
    const before = getState().active;
    actions.close(...getState().tabs);
    const ids = getState().summaries.filter((one) => one.archived === undefined).slice(0, 4).map((one) => one.id);
    for (const id of ids) await actions.open(id);
    const [a, b, c, d] = ids as [string, string, string, string];
    await actions.open(b);
    typeIn('还没有发出的一句话');
    await pause(100);

    // Closed three ways; then as many back as were closed.
    heard('keydown', 'w', { metaKey: mac, ctrlKey: !mac });
    middle(tabOf(d));
    tabOf(a)?.querySelector<HTMLElement>('.x')?.click();
    await pause(100);
    await step('tabs-closed', [['tabs-shut', () => getState().tabs.join() === c && ids.every((id) => getState().summaries.some((one) => one.id === id))]]);
    reopen();
    reopen();
    reopen();
    await until(() => getState().tabs.length === 4 && getState().active === b, 8000);
    await step('tabs-again', [['tabs-stood', () => getState().tabs.join() === ids.join() && getState().active === b], ['tabs-words', () => box()?.value === '还没有发出的一句话']]);
    typeIn('');

    const menuOf = async (on: Element | null): Promise<void> => {
      const at = on?.getBoundingClientRect();
      on?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: (at?.left ?? 0) + 30, clientY: (at?.bottom ?? 0) - 6 }));
      await until(() => present('.floating.menu'), 3000);
      await pause(200);
    };
    const items = (): string[] => all('.floating.menu [role="menuitem"]').map((one) => one.dataset['item'] ?? '');
    middle(tabOf(d));
    await menuOf(tabOf(b));
    await step('tabs-menu', [['tabs-menu-items', () => items().filter((id) => !['rename', 'archive', 'delete'].includes(id)).join() === 'close,close-others,close-after,reopen' && all('.menu-key').slice(0, 2).map((one) => one.textContent).join() === (mac ? '⌘W,⌘⇧T' : 'Ctrl+W,Ctrl+Shift+T')]]);
    document.querySelector<HTMLElement>('[data-item="close-others"]')?.click();
    await until(() => getState().tabs.length === 1, 3000);
    const left = getState().tabs.join() === b;
    for (let more = 0; more < 3; more += 1) {
      await menuOf(document.querySelector('.tab-add'));
      document.querySelector<HTMLElement>('[data-item="reopen"]')?.click();
      await until(() => getState().tabs.length === more + 2, 5000);
    }
    await step('tabs-others', [['tabs-one-left', () => left], ['tabs-order', () => getState().tabs.join() === ids.join()]]);

    // Beside the button for a new session: in which project, or from another app.
    document.querySelector<HTMLElement>('.tab-add.more')?.click();
    await until(() => present('.floating.menu'), 3000);
    await pause(200);
    const [ways, elsewhere] = [items(), document.querySelector<HTMLElement>('.floating.menu [data-item^="new:"]')?.dataset['item']?.slice(4)];
    await step('tabs-ways', [['tabs-ways-listed', () => ways[0] === 'new' && ways.includes('open-folder') && ways.includes('import') && elsewhere !== undefined && !ways.includes('new:')]]);
    document.querySelector<HTMLElement>('.floating.menu [data-item^="new:"]')?.click();
    await until(() => getState().tabs.length === 5, 5000);
    const there = getState().sessions[getState().active]?.project;
    actions.close(getState().active);
    document.querySelector<HTMLElement>('.tab-add.more')?.click();
    await until(() => present('[data-item="import"]'), 3000);
    document.querySelector<HTMLElement>('[data-item="import"]')?.click();
    await until(() => present('.is-sessions .bring'), 3000);
    await step('tabs-ways-import', [['tabs-ways-there', () => there === elsewhere && present('.is-sessions .bring')]]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    // Begun without saying where: in the project of the session in front, by the button and by its key; on the workbench, in the one worked in last.
    const begunIn = async (from: string, begin: () => void): Promise<string | undefined> => {
      await actions.newSession(elsewhere);
      actions.close(getState().active);
      actions.activate(from);
      begin();
      await until(() => getState().tabs.length === 5, 5000);
      const { active, sessions } = getState();
      const made = sessions[active] === undefined ? undefined : projectOf(sessions[active]);
      actions.close(active);
      return made;
    };
    const plus = (): void => document.querySelector<HTMLElement>('.tab-add:not(.more)')?.click();
    // One of another project than that: which sessions these four are depends on what was walked before.
    const mine = ids.find((id) => projectOf(getState().sessions[id] ?? { project: '' }) !== elsewhere) ?? b;
    const here = projectOf(getState().sessions[mine] ?? { project: '' });
    const madeIn = [await begunIn(BENCH, plus), await begunIn(mine, plus), await begunIn(mine, () => void heard('keydown', 't', { metaKey: mac, ctrlKey: !mac }))];
    await step('tabs-new-here', [['tabs-new-latest', () => madeIn[0] === elsewhere], ['tabs-new-front', () => here !== elsewhere && madeIn[1] === here && madeIn[2] === here]]);

    // Used in this order: c, a, d. Tapped, back and forth; held, the list.
    for (const id of [c, a, d]) await actions.open(id);
    controlTab();
    letGo();
    const back = getState().active === a;
    controlTab();
    letGo();
    await step('tabs-tap', [['tabs-back-forth', () => back && getState().active === d && !present('.switching')]]);
    controlTab();
    await until(() => present('.switching'), 2000);
    await step('tabs-held', [
      ['tabs-listed', () => all('.switch-row').map((one) => one.dataset['switch']).join() === [d, a, c, b].join() && document.querySelector<HTMLElement>('.switch-row[aria-selected="true"]')?.dataset['switch'] === a],
      ['tabs-stays', () => getState().active === d],
    ]);
    setPrefs({ theme: 'light' });
    await sizeTo(480);
    await step('tabs-held-light', [['tabs-held-in', () => ((at) => at !== undefined && at.left >= 0 && at.right <= window.innerWidth && at.bottom <= window.innerHeight)(document.querySelector('.switching')?.getBoundingClientRect())]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    heard('keydown', 'Escape', { ctrlKey: true });
    letGo();
    await pause(100);
    const stayed = !present('.switching') && getState().active === d;
    controlTab();
    controlTab();
    controlTab();
    controlTab(true);
    letGo();
    await pause(300);
    await step('tabs-let-go', [['tabs-escaped', () => stayed], ['tabs-chosen', () => getState().active === c && document.activeElement === box()]]);
    actions.activate(BENCH);
    await pause(200);
    controlTab();
    letGo();
    await step('tabs-from-bench', [['tabs-bench', () => getState().active === c]]);

    // Three of one project, each called by its first words, then named the same by hand: those words tell them apart.
    const folder = (path: string): string => path.split(/[\\/]/).at(-1) ?? '';
    // Two projects of other areas may be in folders of one name: the three are of one of them, not of both.
    const begun = getState().summaries.filter((one) => one.archived === undefined && one.titleBy === undefined && one.title !== '' && folder(one.project) === folder(bridge.selftestProject ?? ''));
    const ofOne = (project: string): typeof begun => [...new Map(begun.filter((one) => one.project === project).map((one) => [one.title.slice(0, 14), one])).values()].slice(0, 3);
    const alike = begun.map((one) => ofOne(one.project)).find((its) => its.length === 3) ?? [];
    for (const one of alike) await actions.open(one.id);
    for (const one of alike) await keep(one.id, { title: '接口限流' });
    await until(() => all('.tab .name').filter((one) => one.textContent === '接口限流').length === 3, 5000);
    await step('tabs-alike', [['tabs-alike-words', () => alike.length === 3 && alike.every((one) => { const beside = tabOf(one.id)?.querySelector('.beside')?.textContent ?? ''; return beside !== '' && one.title.startsWith(beside.replace(/…$/, '')); })]]);
    for (const one of alike) await keep(one.id, { title: '' });

    // To its session, from its tab: named anew in its place; put away, the tab goes with it, and both come back.
    const its = alike[0]!.id;
    await menuOf(tabOf(its));
    const own = items().slice(-3).join();
    document.querySelector<HTMLElement>('[data-item="rename"]')?.click();
    await until(() => present('.tab .rename'), 3000);
    const inTab = document.activeElement?.closest('.tab') === tabOf(its);
    setField('.tab .rename', '限流的写法');
    await step('tabs-rename', [['tabs-own-items', () => own === 'rename,archive,delete'], ['tabs-rename-in', () => inTab]]);
    document.querySelector('.tab .rename')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const named = await until(() => tabOf(its)?.querySelector('.name')?.textContent === '限流的写法' && document.activeElement === tabOf(its), 3000);
    await menuOf(tabOf(its));
    document.querySelector<HTMLElement>('[data-item="archive"]')?.click();
    const away = await until(() => tabOf(its) == null && getState().summaries.some((one) => one.id === its && one.archived !== undefined), 3000);
    await step('tabs-archived', [['tabs-renamed', () => named], ['tabs-away', () => away && document.querySelector('.notices .banner')?.textContent?.includes('撤销') === true]]);
    document.querySelector<HTMLElement>('.notices .banner .link')?.click();
    await step('tabs-archive-undone', [['tabs-back-too', () => tabOf(its) != null && getState().summaries.some((one) => one.id === its && one.archived === undefined)]]);
    await keep(its, { title: '' });
    actions.close(...alike.map((one) => one.id).filter((id) => !ids.includes(id)));

    // The rail: each button says its name, and its key where it has one. A window out of sight has no focus and no pointer over it: the names are shown for the picture.
    const rail = (id: string): HTMLElement | null => document.querySelector(`.rail [data-rail="${id}"]`);
    const tips = all('.rail .tip');
    for (const tip of tips) tip.style.opacity = '1';
    await pause(300);
    const shown = (id: string): string => rail(id)?.querySelector('.tip')?.textContent ?? '';
    await step('rail-tips', [
      ['rail-named', () => all('.rail [data-rail]').length === 7 && all('.rail [data-rail]').every((one) => (one.getAttribute('aria-label') ?? '') !== '' && (one.querySelector('.name')?.textContent ?? '') !== '' && (one.querySelector<HTMLElement>('.name')?.scrollWidth ?? 99) <= 56)],
      ['rail-keys', () => shown('bench') === (mac ? '⌘1' : 'Ctrl+1') && shown('sessions') === (mac ? '⌘K' : 'Ctrl+K') && shown('settings') === (mac ? '⌘,' : 'Ctrl+,') && rail('sessions')?.getAttribute('aria-keyshortcuts') === (mac ? 'Meta+K' : 'Control+K')],
    ]);

    for (const tip of tips) tip.style.removeProperty('opacity');

    openSettings('keys');
    await until(() => present('.set-keys'), 5000);
    document.querySelector('.set-keys')?.scrollIntoView({ block: 'center' });
    const caps = (): string[] => all('.set-keys kbd').map((one) => one.textContent ?? '');
    await step('tabs-keys-listed', [['tabs-keys-shown', () => (mac ? ['⌘⇧T', '⌃Tab', '⌃⇧Tab'] : ['Ctrl+Shift+T', 'Ctrl+Tab', 'Ctrl+Shift+Tab']).every((one) => caps().includes(one))]]);
    actions.closePanel();
    if (getState().summaries.some((one) => one.id === before)) await actions.open(before);
    else await actions.newSession(bridge.selftestProject);
  },
};
