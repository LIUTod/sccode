/** How a session reaches its model: pictures a model does not take, another that stands in for one that fails. */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { changeConnections } from '../settings/models.tsx';
import { openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState } from '../store.ts';
import { approveAll, keyIn, pause, present, press, running, show, sizeTo, typeIn, until, type AreaWalk, type Walk } from './kit.ts';
import { drag, drawnFile } from './talk.ts';

const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const within = (inner: string, outer: string): boolean => {
  const [a, b] = [inner, outer].map((one) => document.querySelector(one)?.getBoundingClientRect());
  return a !== undefined && b !== undefined && a.left >= b.left && a.right <= b.right + 0.5;
};
const ended = async (): Promise<void> => {
  await until(running, 5000);
  await until(() => (approveAll(), !running()), 60_000);
  await pause(600);
};

/** A connection of this walk's own: by now the areas before it may have removed or changed those there were. */
const OWN = 'calls-own';
const own = { protocol: 'openai', model: 'large-2026', window: 128_000, baseUrl: 'http://calls.test/v1' };
const session = async (): Promise<void> => {
  const id = await actions.newSession(bridge.selftestProject);
  await until(() => getState().active === id && id !== undefined && getState().active !== BENCH && getState().sessions[id] !== undefined);
  await actions.choose('model', OWN, id ?? '');
};

async function pictures({ step }: Walk): Promise<void> {
  openSettings('models');
  await until(() => present(`[data-connection="${OWN}"]`), 5000);
  click(`[data-connection="${OWN}"] .conn-name`);
  await until(() => present('.conn-more .turned .switch'), 3000);
  show('.conn-more .turned');
  await step('calls-pictures-on', [['calls-switch-on', () => document.querySelector('.turned .switch')?.getAttribute('aria-checked') === 'true'], ['calls-switch-fits', () => within('.turned .switch', '.conn-more')]]);
  click('.conn-more .turned .switch');
  await until(() => getState().settings?.models[OWN]?.sees === false, 3000);
  await step('calls-pictures-off', [['calls-switch-off', () => document.querySelector('.turned .switch')?.getAttribute('aria-checked') === 'false' && text('.turned small').startsWith('图片不发送')]]);
  press('Escape');
  await until(() => !present('.panel'), 3000);

  const files = [await drawnFile('报错截图.png', 640, 420, '#3a4a66', '#1d2433'), await drawnFile('设计稿.png', 1200, 800, '#e8e2d6', '#b9c4d6')];
  drag('dragover', files);
  drag('drop', files);
  await until(() => document.querySelectorAll('.with-picture').length === 2, 5000);
  typeIn('look around：看看截图里的报错');
  await step('calls-picture-waiting', [['calls-said-before', () => text('.shrink-note').startsWith('当前模型不支持读取图片')]]);
  keyIn('Enter');
  await ended();
  show('.msg.note');
  await step('calls-picture-unseen', [['calls-said-after', () => [...document.querySelectorAll('.msg.note')].filter((one) => one.textContent === '当前模型不支持读取图片，2 张图片未发送').length === 1], ['calls-picture-kept', () => document.querySelectorAll('.msg.person .picture').length === 2]]);
  setPrefs({ theme: 'light', language: 'en' });
  await sizeTo(480);
  await step('calls-picture-light', [['calls-english', () => [...document.querySelectorAll('.msg.note')].some((one) => one.textContent === 'This model does not support images; 2 images were not sent')]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
}

/** The model in use is overloaded: another, named for that, goes on with the turn; one whose window is too small does not. */
async function standsIn({ step }: Walk): Promise<void> {
  await changeConnections({ put: 'spare', settings: { protocol: 'openai', model: 'small-2026', baseUrl: 'http://spare.test/v1', window: 128_000 }, add: true });
  await changeConnections({ put: OWN, settings: { ...own, baseUrl: 'http://down.test/v1' } });
  openSettings('models');
  await until(() => present('[data-row="fallbackModel"] .choose'), 5000);
  show('[data-row="fallbackModel"]');
  click('[data-row="fallbackModel"] .choose');
  await until(() => [...document.querySelectorAll('[role="option"]')].length > 1, 3000);
  [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((one) => one.textContent?.includes('spare') === true)?.click();
  await until(() => getState().settings?.fallback === 'spare', 3000);
  await step('calls-fallback-row', [['calls-fallback-named', () => text('[data-row="fallbackModel"] .choose').includes('spare')], ['calls-fallback-tag', () => text('[data-connection="spare"] .conn-title').includes('备用')]]);
  press('Escape');
  await until(() => !present('.panel'), 3000);
  await session();
  await actions.send('look around');
  await ended();
  const notes = (words: string): number => [...document.querySelectorAll('.msg.note')].filter((one) => one.textContent === words).length;
  await step('calls-fallback-went-on', [['calls-fallback-said', () => notes('large-2026 无法使用（模型服务繁忙），本轮由备用模型 small-2026 继续') === 1], ['calls-fallback-done', () => present('.msg.ended .foot') && !present('.failure')]]);
  await changeConnections({ put: 'spare', settings: { protocol: 'openai', model: 'small-2026', baseUrl: 'http://spare.test/v1', window: 2000 } });
  await actions.send('look around');
  await ended();
  setPrefs({ theme: 'light' });
  await step('calls-fallback-small', [['calls-fallback-why-not', () => [...document.querySelectorAll('.msg.note')].some((one) => /^备用模型 small-2026 的上下文为 2000，当前对话约 \d/.test(one.textContent ?? ''))], ['calls-fallback-failed', () => present('.failure') && [...document.querySelectorAll('.msg')].at(-1)?.querySelector('.failure') !== null]]);
  setPrefs({ theme: 'dark' });
  await changeConnections({ remove: 'spare' });
}

export const walk: AreaWalk = {
  titles: {
    'calls-fallback-row': '備用模型：和後台模型同一種行', 'calls-fallback-named': '選中了', 'calls-fallback-tag': '連接上有標記',
    'calls-fallback-went-on': '當前模型一直繁忙：備用模型接著做完，對話裡寫明', 'calls-fallback-said': '只說一次', 'calls-fallback-done': '這一輪正常結束',
    'calls-fallback-small': '備用模型的上下文太小：不用它，寫明原因（淺色）', 'calls-fallback-why-not': '寫明兩個大小', 'calls-fallback-failed': '失敗的卡片在它後面',
    'calls-pictures-on': '連接的設置：發送圖片，開著', 'calls-switch-on': '開關開著', 'calls-switch-fits': '在框裡',
    'calls-pictures-off': '關掉：說明換成不發送', 'calls-switch-off': '開關關著，說明跟着換',
    'calls-picture-waiting': '附了圖片，模型不收圖：發送前寫明', 'calls-said-before': '輸入框裡一行說明',
    'calls-picture-unseen': '發出去後，對話裡寫明有幾張沒有發給模型', 'calls-said-after': '只說一次', 'calls-picture-kept': '圖片還在氣泡裡',
    'calls-picture-light': '英文、淺色、480 寬', 'calls-english': '英文的說法',
  },
  async run(walk) {
    await changeConnections({ put: OWN, settings: own, add: true });
    await session();
    await pictures(walk);
    await standsIn(walk);
    await changeConnections({ remove: OWN });
  },
};
