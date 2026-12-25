/** The self-test's part of what was allowed for a session: seen in the input's permission menu and in the settings, taken back, put back. */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { openSettings } from '../settings/nav.ts';
import { actions, getState, questionsIn } from '../store.ts';
import { pause, present, running, sizeTo, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const rows = (): string[] => all('.allowed-list li').map((one) => `${one.querySelector('.what .ell')?.textContent ?? ''}${one.classList.contains('off') ? ' (off)' : ''}`);
const asked = (): number => questionsIn(getState(), getState().active).filter((one) => one.kind === 'key').length;

export const walk: AreaWalk = {
  titles: {
    'allowed-menu': '選了「本会话批准」之後，權限菜單裡看得到',
    'allowed-listed': '命令和文件夾各一條',
    'allowed-back': '收回一條：變淡，寫著已收回，可以撤銷；另一條還在',
    'allowed-one-off': '一條收回了，焦點還在原來的按鈕上',
    'allowed-asks': '收回之後，同類的命令再次請求批准',
    'allowed-card': '出現批准卡',
    'allowed-page': '設置 → 權限：哪個會話、什麼時候',
    'allowed-page-rows': '寫著會話的名字，能全部收回',
    'allowed-narrow': '窄窗口，淺色',
    'allowed-in': '沒有超出窗口',
    'keys-write': '「自动」檔：改密鑰文件仍請求批准',
    'keys-write-said': '寫著「修改密钥文件」，規則只給這一個文件',
    'keys-read': '讀密鑰文件請求批准',
    'keys-read-said': '寫著「读取密钥文件」和文件名，規則是讀這個文件',
    'keys-print': '命令會打印密鑰文件：請求批准',
    'keys-print-said': '寫明是會讀取密鑰文件的命令，標出文件',
    'keys-narrow': '同一張卡片：480 寬、淺色、英文',
    'keys-fits': '沒有東西出界',
    'allowed-none': '全部收回：會話裡一條也沒有了',
    'allowed-gone': '再打開菜單，沒有這一段',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'careful');
    // Every card answered "for this session", until the turn is over.
    const through = async (): Promise<void> => {
      await until(running, 5000);
      await until(() => {
        for (const one of questionsIn(getState(), getState().active)) if (one.kind === 'key') actions.answer(one.question, true, 'session');
        return !running();
      }, 40_000);
    };
    await actions.send('步骤：逐项');
    await through();
    click('.pick.mode');
    await until(() => present('.allowed-list'), 5000);
    await step('allowed-menu', [['allowed-listed', () => rows().some((one) => one.includes('printf')) && rows().some((one) => /写入 project\/src/.test(one)) && rows().every((one) => !one.includes('(off)'))]]);
    const at = rows().findIndex((one) => one.includes('printf'));
    const button = all('.allowed-list [data-act="allowed"]')[at];
    button?.focus();
    button?.click();
    await until(() => rows()[at]?.includes('(off)') === true, 3000);
    await step('allowed-back', [['allowed-one-off', () => rows().filter((one) => one.includes('(off)')).length === 1 && document.activeElement === button && button?.textContent === '撤销']]);
    actions.setPop(undefined);
    await actions.send('步骤：逐项');
    await until(() => asked() > 0, 8000);
    await step('allowed-asks', [['allowed-card', () => asked() === 1]]);
    await through();

    openSettings('permissions');
    await until(() => present('.allowed-list.settled'), 5000);
    document.querySelector('.allowed-list.settled')?.scrollIntoView({ block: 'center' });
    await step('allowed-page', [['allowed-page-rows', () => all('.allowed-list.settled li').length >= 2 && present('[data-act="allowed-none"]') && all('.allowed-list.settled small').every((one) => (one.textContent ?? '').length > 5)]]);
    setPrefs({ theme: 'light' });
    await sizeTo(480);
    document.querySelector('.allowed-list.settled')?.scrollIntoView({ block: 'center' });
    await step('allowed-narrow', [['allowed-in', () => all('.allowed-list.settled li').every((one) => one.scrollWidth <= one.clientWidth + 1 && one.getBoundingClientRect().right <= window.innerWidth)]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    click('[data-act="allowed-none"]');
    await until(() => rows().every((one) => one.includes('(off)')), 3000);
    actions.closePanel();
    await pause(300);
    click('.pick.mode');
    await until(() => present('.pop.mode'), 3000);
    await pause(200);
    await step('allowed-none', [['allowed-gone', () => present('.pop.mode') && !present('.allowed-list')]]);
    actions.setPop(undefined);

    // Files that hold keys: asked about where the rest of the project is not.
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'ask');
    const card = (): string => document.querySelector('.capsule .ask')?.textContent ?? '';
    const shown = (what: string): Promise<boolean> => until(() => card().includes(what), 10_000);
    const yes = (): void => {
      for (const one of questionsIn(getState(), getState().active)) if (one.kind === 'key') actions.answer(one.question, true);
    };
    await actions.send('步骤：密钥文件');
    await shown('修改密钥文件');
    await step('keys-write', [['keys-write-said', () => card().includes('修改密钥文件') && /写入文件\.env\.local/.test(card())]]);
    yes();
    await shown('读取密钥文件');
    await step('keys-read', [['keys-read-said', () => document.querySelector('.capsule .ask .cmd')?.textContent === '.env.local' && /允许读取\.env\.local本会话/.test(card())]]);
    yes();
    await shown('运行会读取密钥文件的命令');
    await step('keys-print', [['keys-print-said', () => all('.capsule .ask mark.asked').some((one) => one.textContent === '.env.local')]]);
    setPrefs({ theme: 'light', language: 'en' });
    await sizeTo(480);
    await pause(300);
    await step('keys-narrow', [['keys-fits', () => document.documentElement.scrollWidth <= innerWidth && card().includes('Run a command that reads a secrets file')]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo();
    // The rest of the turn: the second place in that command, and taking the file away.
    await until(() => {
      yes();
      return !running();
    }, 20_000);
  },
};
