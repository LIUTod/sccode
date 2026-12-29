/** The self-test's walk through the finished files under an answer: listed first, opened by a press, saved elsewhere from their menu. */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { actions } from '../store.ts';
import { approveAll, pause, present, press, running, sizeTo, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const turn = async (which: string): Promise<boolean> => {
  await actions.send(`self-test changes: ${which}`);
  await until(running, 10_000);
  return until(() => (approveAll(), !running()), 60_000);
};
const doc = (name: string): HTMLElement | undefined => all('.cc-doc').find((row) => row.querySelector('.doc-name')?.textContent === name);

export const walk: AreaWalk = {
  titles: {
    'finished-files': '一輪做好了文檔、表格、圖片，又改了一行代碼：做好的排在前面，寫著在哪裡、多大',
    'finished-first': '三個做好的文件在前，代碼在後',
    'finished-outside': '項目之外的也在，寫著它的文件夾',
    'finished-sizes': '每個都有大小',
    'finished-inside': '每一行都在卡片裡',
    'finished-count': '卡頭數的是全部四個',
    'finished-picture': '做好的圖片在卡片之上直接看見，有它自己的大小，不是一行名字',
    'finished-picture-open': '點一下圖片：在窗口上看大圖，按 Esc 關上',
    'picture-large': '大圖打開',
    'finished-open': '點一下：用它自己的程序打開，沒有出錯',
    'opens-quietly': '沒有錯誤提示，「改动」沒有被打開',
    'finished-menu': '更多：打開、在文件夾中顯示、保存副本、複製路徑、查看改動',
    'menu-ways': '項目之外的沒有「查看改动」，其餘都在',
    'finished-saved': '保存副本：說明存到了哪裡',
    'saved-said': '寫著副本的名字',
    'finished-only': '只在項目之外做了一個網頁：也有卡片；上一輪的報告已刪除，那一行照實寫',
    'only-made': '寫「生成了 1 个文件」，沒有撤銷和查看全部',
    'only-gone': '已刪除的文件不能再點',
    'finished-light': '淺色',
    'finished-narrow': '480 寬：名字先留著',
    'narrow-fits': '沒有橫著溢出',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    // As the scripted turn expects it, whatever the walks before made of it.
    await bridge.call('changes.test-write', bridge.selftestProject, 'src/config.ts', 'export const config = {\n  retries: 1,\n};\n');
    await turn('finished');
    await until(() => all('.cc-doc .time').length === 3 && all('.cc-doc .time').every((size) => /B$/.test(size.textContent ?? '')) && present('.cc-row .n-add') && present('.made-pictures img'), 10_000);
    await pause(300);
    await step('finished-files', [
      ['finished-first', () => all('.changes-card .cc-list > li').map((row) => (row.classList.contains('cc-doc') ? 'doc' : 'change')).join() === 'doc,doc,doc,change'],
      ['finished-outside', () => (doc('季度报告 2026.docx')?.querySelector('.doc-in')?.textContent ?? '').endsWith('交付')],
      ['finished-sizes', () => all('.cc-doc .time').every((size) => /B$/.test(size.textContent ?? ''))],
      ['finished-inside', () => all('.cc-list > li').every((row) => row.scrollWidth <= row.clientWidth + 1 && row.getBoundingClientRect().right <= (row.closest('.changes-card')?.getBoundingClientRect().right ?? 0))],
      ['finished-count', () => words('.cc-toggle').includes('4')],
      ['finished-picture', () => {
        const [picture, card] = [document.querySelector<HTMLImageElement>('.made-pictures img'), document.querySelector('.changes-card')];
        return all('.made-pictures img').length === 1 && picture !== null && picture.naturalWidth > 0 && picture.alt === '趋势图.png' && picture.getBoundingClientRect().height > 40 && picture.getBoundingClientRect().bottom <= (card?.getBoundingClientRect().top ?? 0);
      }],
    ]);
    document.querySelector<HTMLElement>('.made-pictures button')?.click();
    await until(() => present('.picture-view img'), 3000);
    await step('finished-picture-open', [['picture-large', () => present('.picture-view img')]]);
    press('Escape');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !present('.picture-view'), 3000);
    doc('季度报告 2026.docx')?.querySelector<HTMLElement>('.cc-row')?.click();
    await pause(300);
    await step('finished-open', [['opens-quietly', () => !words('body').includes('未能打开文件') && !present('.panel')]]);
    doc('季度报告 2026.docx')?.querySelector<HTMLElement>('.icon')?.click();
    await until(() => present('[role="menu"]'), 3000);
    const outside = words('[role="menu"]');
    press('Escape');
    document.querySelector('[role="menu"]')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !present('[role="menu"]'), 3000);
    doc('销售数据.xlsx')?.querySelector<HTMLElement>('.icon')?.click();
    await until(() => present('[role="menu"]'), 3000);
    await step('finished-menu', [['menu-ways', () => !outside.includes('查看改动') && outside.includes('保存副本') && words('[role="menu"]').includes('查看改动')]]);
    all('[role="menu"] [role="menuitem"]').find((one) => one.textContent?.includes('保存副本'))?.click();
    await until(() => words('body').includes('copy-销售数据.xlsx'), 5000);
    await step('finished-saved', [['saved-said', () => words('body').includes('copy-销售数据.xlsx')]]);

    await turn('only a page');
    await until(() => all('.changes-card').length === 2, 10_000);
    window.dispatchEvent(new Event('focus'));
    await until(() => words('.cc-doc .gone').includes('已移动或删除'), 5000);
    const last = (): HTMLElement | undefined => all('.changes-card').at(-1);
    await step('finished-only', [
      ['only-made', () => last()?.querySelector('.cc-toggle')?.textContent?.includes('生成了 1 个文件') === true && last()?.querySelector('.link') === null],
      ['only-gone', () => doc('季度报告 2026.docx')?.querySelector<HTMLButtonElement>('.cc-row')?.disabled === true],
    ]);
    setPrefs({ theme: 'light' });
    await until(() => !words('body').includes('copy-'), 10_000);
    await step('finished-light', []);
    await sizeTo(480, 860);
    await step('finished-narrow', [['narrow-fits', () => all('.chat, .changes-card').every((element) => element.scrollWidth <= element.clientWidth + 1)]]);
    await sizeTo(1000, 860);
    setPrefs({ theme: 'dark' });
  },
};
