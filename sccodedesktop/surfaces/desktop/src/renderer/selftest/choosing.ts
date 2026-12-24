/** The self-test's part of choosing several sessions in their list: one, a range, all; archived, deleted, taken back, exported (`selftest-seed/sessions.mjs`). */

import { bridge } from '../bridge.ts';
import { historyOf } from '../historyrows.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { pause, present, setField, sizeTo, until, type AreaWalk } from './kit.ts';

/** What the list holds by itself: the runs of a task folded into one row are not in it, and not chosen with it. */
const alone = (): number => historyOf({ summaries: getState().summaries, deleted: [], waiting: [], tabs: [], by: 'time', filter: 'all', open: {}, now: new Date() }).filter((item) => item.kind === 'session').length;
const FIELD = '.is-sessions .ses-find input';
const mac = bridge.platform === 'darwin';
const all = <T extends HTMLElement = HTMLElement>(selector: string): T[] => [...document.querySelectorAll<T>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const rows = (): HTMLElement[] => all('.hist-row.can');
const boxOf = (at: number): HTMLElement | null => rows()[at]?.querySelector<HTMLElement>('.pick-box') ?? null;
const titles = (): string[] => all('.hist-row.picked .title .ell').map((one) => one.textContent ?? '');
const said = (): string => document.querySelector('.chosen-bar .said')?.textContent ?? '';
const key = (name: string, held: KeyboardEventInit = {}): void => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...held }));
const pressed = (on: Element | null | undefined, held: MouseEventInit = {}): void => void on?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, ...held }));
const listed = (): number => getState().summaries.filter((one) => one.archived === undefined).length;

export const walk: AreaWalk = {
  titles: {
    'choosing-one': '行首的方框選一個：下面出現一條，每行都有方框',
    'choosing-bar': '「已选 1 个」，三個動作',
    'choosing-range': '按住 Shift 選到第五個；再按一行是選，不是打開',
    'choosing-five': '選了連續的五個，窗口還在',
    'choosing-again': '拉回來：放開多出來的',
    'choosing-light': '淺色、窄窗口',
    'choosing-in': '下面那條整個在窗口裡，字沒有切掉',
    'choosing-menu': '在選中的一行上右鍵：三項，說的是全部選中的',
    'choosing-menu-all': '導出、歸檔、刪除，帶個數',
    'choosing-archived': '歸檔：說歸檔了幾個，有「撤銷」',
    'choosing-put-away': '都在「已归档」裡',
    'choosing-archive-undone': '撤銷：都回來了，置頂的仍置頂',
    'choosing-back': '和原來一樣',
    'choosing-keys': '鍵盤：空格選，Shift+↓ 連著選，⌘A 全選（折疊着的定時任務不算），Esc 取消，窗口不關',
    'choosing-by-keys': '三步都對',
    'choosing-confirm': '刪除幾個前問一次，停在「取消」',
    'choosing-asked': '寫明幾個',
    'choosing-deleted': '刪除之後：說刪了幾個，有「撤銷」',
    'choosing-gone': '列表裡沒有了',
    'choosing-delete-undone': '撤銷：都回來了',
    'choosing-all-back': '個數和原來一樣',
    'choosing-exported': '導出到一個文件夾：說導出了幾個、在哪裡',
    'choosing-files': '說了個數和地方，選中的還選著',
    'choosing-narrowed': '一搜索，不在列表裡的就放開',
    'choosing-let-go': '選中的只剩列表裡看得到的',
  },
  async run({ step }) {
    const active = getState().active;
    actions.activate(BENCH);
    if (!present('.is-sessions')) click('.rail [data-tool="sessions"]');
    await until(() => present(FIELD), 5000);
    all('.ses-show [role="radio"]')[0]?.click();
    all('.ses-by [role="radio"]')[0]?.click();
    setField(FIELD, '');
    await until(() => rows().length > 6, 5000);
    await pause(300);
    const [whole, before] = [getState().summaries.length, listed()];
    const pinned = getState().summaries.filter((one) => one.pinned !== undefined).length;

    pressed(boxOf(0));
    await pause(200);
    await step('choosing-one', [['choosing-bar', () => said() === '已选 1 个' && all('.chosen-bar .btn').length === 3 && getState().active === BENCH]]);
    pressed(boxOf(4), { shiftKey: true });
    pressed(rows()[5]?.querySelector('.title'));
    await pause(100);
    const six = said();
    key('Escape');
    await pause(100);
    pressed(boxOf(0));
    pressed(boxOf(4), { shiftKey: true });
    await step('choosing-range', [['choosing-five', () => six === '已选 6 个' && said() === '已选 5 个' && titles().length === 5 && present('.is-sessions')]]);
    pressed(boxOf(2), { shiftKey: true });
    setPrefs({ theme: 'light' });
    await sizeTo(480);
    await step('choosing-light', [
      ['choosing-again', () => said() === '已选 3 个'],
      ['choosing-in', () => ((bar) => bar !== null && bar.getBoundingClientRect().bottom <= window.innerHeight && bar.scrollWidth <= bar.clientWidth && (bar.querySelector('.said')?.scrollWidth ?? 0) <= (bar.querySelector('.said')?.clientWidth ?? 0))(document.querySelector('.chosen-bar'))],
    ]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    const at = rows()[1]!.getBoundingClientRect();
    rows()[1]!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.left + 160, clientY: at.top + 18 }));
    await until(() => present('.floating.menu'));
    await step('choosing-menu', [['choosing-menu-all', () => all('.menu-item').length === 3 && all('.menu-item').every((one) => one.textContent?.includes('3') === true)]]);
    click('[data-item="archive"]');
    await until(() => listed() === before - 3, 8000);
    await step('choosing-archived', [['choosing-put-away', () => listed() === before - 3 && !present('.chosen-bar') && document.querySelector('.notices .banner')?.textContent?.includes('已归档 3 个会话') === true]]);
    click('.notices .banner .link');
    await until(() => listed() === before, 8000);
    await step('choosing-archive-undone', [['choosing-back', () => listed() === before && getState().summaries.filter((one) => one.pinned !== undefined).length === pinned]]);

    // The runs of a task under their one row, as they are at first: another area may have opened them.
    const list = document.querySelector<HTMLElement>('.is-sessions .ses-list');
    for (let down = 0; list !== null && down < list.scrollHeight; down += 200) {
      list.scrollTop = down;
      await pause(40);
      for (const one of all('.hist-row .title[aria-expanded="true"]')) one.click();
    }
    if (list !== null) list.scrollTop = 0;
    await pause(200);
    rows()[1]?.querySelector<HTMLElement>('.title')?.focus();
    key(' ');
    await pause(80);
    const one = said();
    // The row of a task over its runs is gone past: it is no session, and none is chosen by it.
    const further = async (to: string): Promise<void> => {
      for (let press = 0; press < 6 && said() !== to; press += 1) {
        key('ArrowDown', { shiftKey: true });
        await pause(120);
      }
    };
    await further('已选 3 个');
    const three = said();
    key('a', mac ? { metaKey: true } : { ctrlKey: true });
    await pause(120);
    const every = said();
    key('Escape');
    await pause(120);
    const none = !present('.chosen-bar') && present('.is-sessions');
    key(' ');
    await further('已选 2 个');
    if (one !== '已选 1 个' || three !== '已选 3 个' || !none || said() !== '已选 2 个') console.warn(`choosing by keys: ${JSON.stringify([one, three, every, alone(), none, said()])}`);
    await step('choosing-keys', [['choosing-by-keys', () => one === '已选 1 个' && three === '已选 3 个' && every === `已选 ${String(alone())} 个` && none && said() === '已选 2 个']]);
    // Two that are not at work, wherever the areas before left some: one at work stays, and that is said instead.
    key('Escape');
    await pause(120);
    // Nor one that another was begun from: that one goes first.
    const from = new Set(getState().summaries.map((one) => (one.from !== undefined && 'session' in one.from ? one.from.session : undefined)));
    const still = (row: HTMLElement | undefined): boolean => row !== undefined && row.querySelector('.stand') === null && !from.has(row.querySelector<HTMLElement>('[data-row]')?.dataset['row']);
    const first = rows().findIndex((row, n) => n > 0 && still(row) && still(rows()[n + 1]));
    pressed(boxOf(first));
    pressed(boxOf(first + 1), { shiftKey: true });
    await pause(120);
    click('[data-act="several-delete"]');
    await until(() => present('.floating.confirm'));
    await step('choosing-confirm', [['choosing-asked', () => /2/.test(document.querySelector('.floating.confirm')?.textContent ?? '') && document.activeElement?.getAttribute('data-act') === 'no']]);
    click('.floating.confirm [data-act="yes"]');
    await until(() => getState().summaries.length === whole - 2, 8000);
    await step('choosing-deleted', [['choosing-gone', () => getState().summaries.length === whole - 2 && document.querySelector('.notices .banner')?.textContent?.includes('已删除 2 个会话') === true]]);
    click('.notices .banner .link');
    await until(() => getState().summaries.length === whole, 8000);
    await step('choosing-delete-undone', [['choosing-all-back', () => getState().summaries.length === whole]]);

    pressed(boxOf(0));
    pressed(boxOf(3), { shiftKey: true });
    await pause(100);
    click('[data-act="several-export"]');
    await until(() => /已导出 4 个/.test(document.querySelector('.notices .banner')?.textContent ?? ''), 10_000);
    await step('choosing-exported', [['choosing-files', () => /已导出 4 个会话到.*exports-/.test(document.querySelector('.notices .banner')?.textContent ?? '') && said() === '已选 4 个']]);
    setField(FIELD, titles()[0] ?? '');
    await until(() => said() !== '已选 4 个', 3000);
    await step('choosing-narrowed', [['choosing-let-go', () => /已选 [123] 个/.test(said()) && titles().length === Number(/\d+/.exec(said())?.[0])]]);
    setField(FIELD, '');
    key('Escape');
    await pause(100);
    actions.closePanel();
    if (active !== BENCH) actions.activate(active);
  },
};
