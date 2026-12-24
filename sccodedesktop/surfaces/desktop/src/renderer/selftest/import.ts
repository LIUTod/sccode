import { openFind } from '../findbar.tsx';
import { setPrefs } from '../prefs.ts';
import { goTo, openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState } from '../store.ts';
import { pause, present, press, setField, sizeTo, until, type AreaWalk } from './kit.ts';
import { keepNumbers, watchFrames } from './smooth.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const sources = (): HTMLElement[] => all('.import-from button');

export const walk: AreaWalk = {
  titles: {
    'import-sources': '導入：來源一排，scream-code 在最前，各有標記和數目',
    'import-first': 'scream-code 在最前',
    'import-counts': '每個來源都讀到了數目',
    'import-chosen': '選了另一個來源的會話',
    'import-one': '選了一個',
    'import-light': '淺色主題',
    'import-in': '導入以後：開了一個標籤',
    'import-session': '會話最上面一行寫著導入的對話和標題，沒有打開', 'import-tier': '權限是新會話的默認權限', 'import-quiet': '沒有報錯',
    'import-read': '原處打開：誰說了什麼、用了什麼工具', 'import-said': '人和 Agent 的話都在，工具收成一行', 'import-ends': '末尾寫著到這裡為止，可收起', 'import-at-top': '停在開頭，沒有跳到末尾',
    'import-read-light': '淺色主題，640 寬', 'import-fits': '沒有東西被切掉',
    'import-folded': '收起以後和原來一樣', 'import-as-before': '只有一行，消息都不在了',
    'import-long': '很長的一段（約 270 萬字）：打開、滾動', 'import-long-first': '第一屏在 300 毫秒內出現', 'import-long-smooth': '讀完全部的過程中沒有超過 50 毫秒的停頓', 'import-long-few': '只畫看得見的',
    'import-long-end': '一直到末尾：讀完了，查找也找得到', 'import-long-all': '最後一句在', 'import-long-found': '找得到中間的一句',
    'import-again': '回到導入：標著已導入',
    'import-marked': '列表裡標著已導入，不能再選',
  },
  async run({ step }) {
    const session = getState().active;
    openSettings();
    goTo('import');
    await until(() => sources().length > 0 && sources().every((one) => one.querySelector('.num') !== null), 15_000);
    await step('import-sources', [
      ['import-first', () => sources()[0]?.dataset['source'] === 'scream-code'],
      ['import-counts', () => sources().every((one) => Number(one.querySelector('.num')?.textContent) > 0)],
    ]);
    const other = sources()[1];
    // The public repository names no other agent: nothing more to walk.
    if (other !== undefined) {
      other.click();
      await until(() => all('[data-import="sessions"] .imp').length === 1, 5000);
      all('[data-import="sessions"] .imp')[0]?.click();
      await pause(150);
      await step('import-chosen', [['import-one', () => all('[data-import="sessions"] .imp[aria-checked="true"]').length === 1]]);
      setPrefs({ theme: 'light' });
      await pause(400);
      await step('import-light');
      setPrefs({ theme: 'dark' });
      const tabs = getState().tabs.length;
      document.querySelector<HTMLElement>('[data-act="import-sessions"]')?.click();
      await until(() => getState().tabs.length === tabs + 1, 8000);
      const brought = getState().tabs.at(-1)!;
      await pause(500);
      await step('import-in', [['import-session', () => getState().active === brought && /购物车总价取整/.test(text('.brought-head')) && !present('.msg.person')], ['import-tier', () => getState().sessions[brought]?.mode === getState().defaults.mode], ['import-quiet', () => !document.body.innerText.includes('未能')]]);
      document.querySelector<HTMLElement>('.brought-head')?.click();
      await until(() => text('[data-entry="i:end"]').includes('以上为导入的对话'), 3000);
      document.querySelector<HTMLElement>('.msg.work .brought-tool')?.click();
      await step('import-read', [
        ['import-said', () => /满减和优惠券/.test(text('.msg.person .bubble')) && /先取整再打折/.test(text('.msg.agent')) && present('.brought-output')],
        ['import-ends', () => text('[data-entry="i:end"] button') === '收起'],
        ['import-at-top', () => (document.querySelector('.brought-head')?.getBoundingClientRect().top ?? 0) >= (document.querySelector('.chat')?.getBoundingClientRect().top ?? 1)],
      ]);
      setPrefs({ theme: 'light' });
      await sizeTo(640, 860);
      await step('import-read-light', [['import-fits', () => all('.col .msg').every((one) => one.getBoundingClientRect().right <= window.innerWidth)]]);
      setPrefs({ theme: 'dark' });
      await sizeTo();
      document.querySelector<HTMLElement>('[data-entry="i:end"] button')?.click();
      await until(() => !present('[data-entry="i:end"]'), 2000);
      await step('import-folded', [['import-as-before', () => present('.brought-head') && !present('.msg.person') && !present('.to-latest')]]);
      actions.activate(BENCH);
      if (!present('.import-from')) {
        openSettings();
        goTo('import');
      }
      await until(() => all('[data-import="sessions"] .imp .dot.ok').length === 1, 5000);
      await step('import-again', [['import-marked', () => all('[data-import="sessions"] .imp .dot.ok').length === 1 && all('[data-import="sessions"] .imp[role="checkbox"]').length === 0]]);
      actions.close(brought);
    }
    // One as long as they get, brought in earlier: opened in place, read to its end, gone through.
    const long = getState().summaries.find((one) => one.from !== undefined && 'imported' in one.from && one.from.title === '迁移到新的支付接口');
    if (long !== undefined) {
      await actions.open(long.id);
      await until(() => present('.brought-head'), 5000);
      await pause(600);
      const frames = watchFrames();
      const began = performance.now();
      document.querySelector<HTMLElement>('.brought-head')?.click();
      await until(() => present('.msg.person'), 5000);
      const first = performance.now() - began;
      const chat = document.querySelector<HTMLElement>('.chat')!;
      for (let n = 0; n < 90; n += 1) {
        chat.scrollTop += 220;
        await new Promise((done) => requestAnimationFrame(done));
      }
      await until(() => !text('[data-entry="i:end"]').includes('正在读取') && chat.scrollHeight > 1_000_000, 20_000);
      const whole = performance.now() - began;
      const seen = frames();
      await keepNumbers('import', { first: Math.round(first), whole: Math.round(whole), ...seen });
      await step('import-long', [['import-long-first', () => first < 300], ['import-long-smooth', () => seen.long.max < 50], ['import-long-few', () => all('.col .msg').length < 80]]);
      chat.scrollTop = chat.scrollHeight;
      await until(() => text('[data-entry="i:end"]').includes('以上为导入的对话'), 5000);
      const last = /第 2400 处/.test(text('.col'));
      openFind(long.id);
      await until(() => present('.findbar input'), 2000);
      setField('.findbar input', 'pay-1234');
      await until(() => /pay-1234/.test(text('.col')), 4000);
      await pause(300);
      await step('import-long-end', [['import-long-all', () => last], ['import-long-found', () => /pay-1234/.test(text('.col')) && text('.findbar').includes('1/1')]]);
      press('Escape');
      actions.close(long.id);
    }
    actions.activate(session);
  },
};
