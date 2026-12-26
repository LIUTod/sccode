import { openFind } from '../findbar.tsx';
import { setPrefs } from '../prefs.ts';
import { closeSmallWindow } from '../panels.tsx';
import { openSessions } from '../sessionsview.ts';
import { actions, getState } from '../store.ts';
import { limit } from './card.ts';
import { pause, present, press, setField, sizeTo, until, type AreaWalk } from './kit.ts';
import { keepNumbers, watchFrames } from './smooth.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const apps = (): HTMLElement[] => all('.bring-app');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();

export const walk: AreaWalk = {
  titles: {
    'import-sources': '會話窗口裡的導入：本機的應用各一行，scream-code 在最前，寫著各有多少',
    'import-first': 'scream-code 在最前',
    'import-counts': '每個應用都讀到了數目',
    'import-beside': '左邊的分類還在，沒有一個是當前的',
    'import-chosen': '另一個平台：會話選了全部，MCP 服務和技能也列著',
    'import-all': '勾上了，按鈕寫著 3 項', 'import-kinds': '服務 2 個；技能就在原處用著，寫著已存在',
    'import-services': '它的 MCP 服務：寫著命令、主機和變量名，不顯示密鑰', 'import-no-key': '寫著含密鑰，密鑰本身不在頁面上',
    'import-light': '淺色主題，480 寬',
    'import-narrow': '沒有東西超出窗口',
    'import-done': '導入以後：寫著帶進來多少',
    'import-came': '會話 1 個、服務 2 個，會話能打開',
    'import-skill': '再一個平台，只選技能：複製過來了', 'import-skill-came': '技能 1 個，別的沒有帶',
    'import-marks': '標題旁邊的按鈕疊著平台的圖標',
    'import-in': '打開導入的會話',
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
    openSessions({ page: {} });
    await until(() => apps().length > 0 && apps().every((one) => /个会话/.test(one.textContent ?? '')), 15_000);
    await step('import-sources', [
      ['import-first', () => apps()[0]?.dataset['source'] === 'scream-code'],
      ['import-counts', () => apps().every((one) => /[1-9]\d* 个会话/.test(one.textContent ?? ''))],
      ['import-marks', () => all('.is-sessions .panel-head .app-marks img').length === Math.min(3, apps().length - 1) || apps().length === 1],
      ['import-beside', () => all('.place[data-place]').length >= 5 && !present('.place[aria-current]')],
    ]);
    const other = apps()[1];
    // Without the catalogue of other agents there is nothing more to walk.
    if (other !== undefined) {
      const source = other.dataset['source'];
      other.click();
      await until(() => present('.bring-kind[data-kind="sessions"]'), 5000);
      click('.bring-kind[data-kind="sessions"] .segmented button:last-of-type');
      await until(() => /3/.test(text('[data-act="bring"]')), 5000);
      await step('import-chosen', [['import-all', () => document.querySelector('.bring-kind[data-kind="sessions"] [role="checkbox"]')?.getAttribute('aria-checked') === 'true' && /3/.test(text('[data-act="bring"]'))], ['import-kinds', () => /2 \/ 2/.test(text('.bring-kind[data-kind="services"]')) && text('.bring-kind[data-kind="skills"]').includes('已存在')]]);
      click('.bring-kind[data-kind="services"] [data-act="one-by-one"]');
      await until(() => all('.bring-list .imp').length === 3, 3000);
      await step('import-services', [['import-no-key', () => /npx · TRACKER_TOKEN · 含密钥/.test(text('.bring-list')) && /docs\.example/.test(text('.bring-list')) && !document.body.innerHTML.includes('not-to-be-shown')]]);
      click('[data-act="chosen"]');
      await until(() => present('.bring-kind[data-kind="sessions"]'), 2000);
      setPrefs({ theme: 'light' });
      await sizeTo(480, 860);
      await step('import-light', [['import-narrow', () => all('.bring *').every((one) => one.getBoundingClientRect().right <= window.innerWidth + 0.5)]]);
      setPrefs({ theme: 'dark' });
      await sizeTo();
      const tabs = getState().tabs;
      click('[data-act="bring"]');
      await until(() => present('[data-act="open"]'), 8000);
      await step('import-done', [['import-came', () => text('.bring .part-head').includes('已导入 3 项') && ['sessions', 'services', 'skills'].map((kind) => text(`[data-act="view-${kind}"] .st`)).join() === '1,2,']]);
      click('[data-act="open"]');
      await until(() => getState().tabs.length === tabs.length + 1, 8000);
      // It stands beside the others of its project, not at the end.
      const brought = getState().tabs.find((one) => !tabs.includes(one))!;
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
      openSessions({ page: { ...(source === undefined ? {} : { source }), kind: 'sessions' } });
      await until(() => present('.bring-list .dot.ok'), 5000);
      await step('import-again', [['import-marked', () => all('.bring-list .dot.ok').length === 1 && all('.bring-list [role="checkbox"]').length === 0]]);
      openSessions({ page: { source: 'rollout' } });
      await until(() => present('.bring-kind[data-kind="skills"]') && present('.bring-kind[data-kind="sessions"]'), 5000);
      click('.bring-kind[data-kind="services"] [role="checkbox"]');
      click('.bring-kind[data-kind="sessions"] .segmented button:last-of-type');
      await until(() => /2/.test(text('[data-act="bring"]')), 2000);
      click('.bring-kind[data-kind="sessions"] [role="checkbox"]');
      await until(() => /1/.test(text('[data-act="bring"]')), 2000);
      click('[data-act="bring"]');
      await until(() => present('[data-act="done"]'), 8000);
      await step('import-skill', [['import-skill-came', () => text('.bring .part-head').includes('已导入 1 项') && text('[data-act="view-skills"] .st') === '1']]);
      closeSmallWindow();
      actions.close(brought);
      // Away again: what comes after counts its own.
      for (const name of ['tracker-2', 'docs-2']) await actions.ask({ kind: 'service-remove', name });
      const skills = await actions.ask({ kind: 'skills' });
      for (const one of 'skillList' in skills ? skills.skillList : []) if (one.name === 'release-notes-rollout') await actions.ask({ kind: 'skill-remove', path: one.path });
    } else closeSmallWindow();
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
      await step('import-long', [['import-long-first', () => first < 300], limit('import-long-smooth', `最長的一段 ${String(Math.round(seen.long.max))} 毫秒`, () => seen.long.max < 50), ['import-long-few', () => all('.col .msg').length < 80]]);
      chat.scrollTop = chat.scrollHeight;
      await until(() => text('[data-entry="i:end"]').includes('以上为导入的对话'), 5000);
      const last = /第 2400 处/.test(text('.col'));
      openFind(long.id);
      await until(() => present('.findbar input'), 2000);
      setField('.findbar input', 'pay-1234');
      const asked = performance.now();
      await until(() => /pay-1234/.test(text('.col')) && text('.findbar').includes('1/1'), 15_000);
      await keepNumbers('import-found', { ms: Math.round(performance.now() - asked) });
      await pause(300);
      await step('import-long-end', [['import-long-all', () => last], ['import-long-found', () => /pay-1234/.test(text('.col')) && text('.findbar').includes('1/1')]]);
      press('Escape');
      actions.close(long.id);
    }
    actions.activate(session);
  },
};
