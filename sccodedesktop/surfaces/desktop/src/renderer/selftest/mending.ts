/**
 * What is given to the agent from the window of skills and MCP servers, from the press to what came of it: on the page
 * it was given on, with nothing coming to the front (`extend.ts`). The programs that mend a server are the seed's.
 */

import { extending, removeService, saveService, showPart } from '../extending.ts';
import { mendings } from '../mending.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { daylight, hang, painted } from './hang.ts';
import { pause, present, setField, sizeTo, until, type Walk } from './kit.ts';

export const MENDING_TITLES = {
  'hand-missing': '找不到程序：按鈕下面寫明在本頁處理、改設置之前先問', 'missing-said': '那句話在按鈕下面',
  'hand-works': '處理中：步驟和用時在這一頁', 'works-here': '前面的會話沒換，沒有多出標籤，連點只開一個', 'works-auto': '第一句話之前就是「自动」',
  'hand-asks': '等批准：改前改後和兩個按鈕在這一頁', 'asks-change': '寫著原來的命令和要改成的命令',
  'hand-refused': '拒絕之後重新測試，仍不可用，寫明原因', 'refused-said': '寫著未獲批准，可以再交一次',
  'hand-done': '批准之後處理好了', 'done-order': '依次是處理中、等批准、處理中、重新測試、已處理，中間不閃',
  'hand-question': '缺少密鑰：要人回答，選項在這一頁', 'question-here': '兩個選項，頭上不再有「打开会话」', 'head-still': '頭上少了按鈕，字的位置不動',
  'hand-key-done': '回答並批准之後處理好了', 'server-done': '寫著已處理，服務可以用了',
  'hand-bench': '關掉窗口去工作台：沒有標籤的會話照樣在，等批准的列在上面', 'bench-has': '會話列表和工作台都有它',
  'hand-back': '連不上地址：關掉窗口再回來，還在等批准', 'back-asks': '換到別的服務再回來也一樣',
  'hand-elsewhere': '在別處批准之後，這一頁跟著變成已處理',
  'hand-behind': '這一輪完了，安裝還在後台：寫明後台還有一條命令，結束後自動繼續', 'hand-behind-said': '這一頁和列表裡是同一句；沒說處理結束，也不能再交一次',
  'hand-behind-over': '安裝結束後自己接着做完：寫明 sccode 最後說了什麼', 'hand-over-said': '原因和「仍不可用」在一起，可以再交一次',
  'hand-in-vain': '處理後還是壞的：寫明 sccode 說了什麼', 'vain-said': '原因和「仍不可用」在一起',
  'hand-opened': '打開會話之後它有自己的標籤，和別的會話一樣', 'opened-tab': '多了一個標籤，在前面',
  'hand-skill': '技能：問人它的用途，在技能這一頁', 'skill-asks': '頭上寫著需要回答，列表裡也是',
  'hand-skill-done': '技能修好了', 'skill-done': '寫著已處理，技能可以用了',
  'hand-light': '淺色：等批准', 'hand-backed-light': '淺色壁紙：等批准', 'hand-backed': '深色壁紙：等批准', 'hand-narrow': '480 寬：等批准', 'hand-narrow-vain': '480 寬：處理後還是壞的', 'hand-fits': '這一塊在，內容不超出窗口的寬',
  'extend-new': '由 sccode 編寫：在輸入框下面，寫著人說的那句', 'new-said': '前面的會話沒換，輸入框空了',
  'extend-new-done': '寫好了：新的技能在列表裡，也在這裡', 'new-listed': '點一下就到那個技能',
  'extend-new-service': '由 sccode 接入：接入之前先問，在輸入框下面', 'service-asks': '兩個按鈕在這一頁',
  'extend-new-service-done': '接入並測試通過', 'service-listed': '服務在列表裡，寫著可用',
} as const;

const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const click = (selector: string): void => find(selector)?.click();
const text = (selector: string): string => find(selector)?.textContent ?? '';
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
/** The one that is shown at the right, and how what was given to the agent goes on there. */
const SHOWN = '.ext-main > .ext-one:not([hidden])';
const HAND = `${SHOWN} .ext-hand`;
const status = (): string => text(`${HAND} [role="status"]`);
const line = (name: string): string => text(`.ext-list [data-service="${name}"] small, .ext-list [data-skill="${name}"] small`);
const open = async (kind: 'service' | 'skill', name: string): Promise<void> => {
  click(`.ext-list [data-${kind}="${name}"]`);
  await until(() => present(`${SHOWN}[data-of="${name}"]`), 5000);
};
/** The session the agent was last given something in. */
const session = (): string => Object.values(mendings.get().all).at(-1)?.session ?? '';
const asks = (): boolean => getState().questions.some((one) => one.session === session());
/** A yes or a no, once it has been there long enough for a press to be for it. */
const say = async (which: 'yes' | 'no'): Promise<boolean> => {
  const there = await until(() => present(`${HAND} [data-act="${which}"]`), 10_000);
  await pause(700);
  click(`${HAND} [data-act="${which}"]`);
  return there && until(() => !asks(), 5000);
};
/** How far down in it the words of its head stand. */
const headAt = (): number => (find(`${HAND} [role="status"]`)?.getBoundingClientRect().top ?? 0) - (find(HAND)?.getBoundingClientRect().top ?? 0);
const over = (): Promise<boolean> => until(() => Object.values(mendings.get().all).at(-1)?.is === 'ended', 30_000);
const fits = (): boolean => present(`${SHOWN} .ext-why`) && all('.ext-side, .ext-list, .ext-main, .ext-head, .ext-page, .ext-why').filter((one) => one.checkVisibility()).every((one) => one.scrollWidth <= one.clientWidth + 1);
/** Which tabs there are, and the one in front. */
const front = (): string => JSON.stringify([getState().tabs, getState().active]);
/** It is in 自动, and was in nothing else before: by its record, which has every change of it. */
const inAuto = async (id: string): Promise<boolean> => {
  const answer = await actions.ask({ kind: 'open', session: id });
  void actions.ask({ kind: 'close', session: id });
  return 'lines' in answer && answer.mode === 'ask' && answer.lines.every((one) => one.kind !== 'set' || one.what !== 'permission' || one.to === 'ask');
};
/** The window again, on the session that was in front: it may stand open there still. */
const back = async (to: string): Promise<void> => {
  await actions.open(to);
  if (!present('.ext')) actions.togglePanel('skills');
  await until(() => present('.ext-list [data-service], .ext-list [data-skill]'), 8000);
};
/** Where the workbench has a session that waits for the person: on its stage, or in the list of what waits. */
const onBench = (id: string): boolean => [`.st-card[data-node="${id}"]`, `.st-box[data-of="${id}"]`, `.b-ask[data-of="${id}"]`].some((one) => present(`${one} [data-act="yes"]`));
const remove = async (name: string): Promise<void> => {
  const one = extending.get().services?.services.find((service) => service.name === name && service.project !== true);
  if (one !== undefined) await removeService(one);
};
/** One more server, which does not work. */
const broken = async (name: string, service: Parameters<typeof saveService>[1], add = true): Promise<void> => {
  await saveService(name, service, add);
  await until(() => present(`.ext-list [data-service="${name}"]`), 5000);
  await open('service', name);
  await until(() => present(`${SHOWN} [data-act="hand-over"]`), 20_000);
};

/** Servers: each of the troubles there are, mended with the person's yes; and refused, left, and in vain. */
export async function serversMended({ step }: Walk): Promise<void> {
  const before = front();
  const here = getState().active;
  const board = { command: 'board-mcp', args: ['--stdio'], env: {} };
  await broken('board', board);
  await step('hand-missing', [['missing-said', () => text(`${SHOWN} .ext-why p.quiet`) === '在本页处理，权限为「自动」；修改服务设置前请求批准']]);

  // Every word its head says on the way, as it comes.
  const said: string[] = [];
  const hears = new MutationObserver(() => void (status() !== '' && said.at(-1) !== status() && said.push(status())));
  hears.observe(document.body, { subtree: true, childList: true, characterData: true });
  click(`${SHOWN} [data-act="hand-over"]`);
  click(`${SHOWN} [data-act="hand-over"]`);
  await until(() => present(`${HAND} .lately li[data-state]`), 8000);
  const its = session();
  const one = getState().summaries.filter((summary) => summary.title?.includes('board') === true).length === 1;
  const auto = await inAuto(its);
  await step('hand-works', [['works-here', () => one && front() === before && status() !== '' && !present(`${SHOWN} .ext-why:not(.ext-hand)`)], ['works-auto', () => auto]]);
  await until(() => present(`${HAND} [data-act="yes"]`), 10_000);
  const at = headAt();
  await step('hand-asks', [['asks-change', () => text(HAND).includes('board-mcp') && text(HAND).includes('board-server') && line('board') === 'sccode 等待批准或回答' && front() === before], ['hand-fits', fits]]);
  await say('no');
  await over();
  await step('hand-refused', [['refused-said', () => text(`${SHOWN} .ext-why .ext-said`) === 'sccode 处理后仍不可用：修改未获批准，设置保持原样。' && present(`${SHOWN} [data-act="hand-over"]`) && present(`${SHOWN} .ext-why [data-act="session"]`)]]);
  said.length = 0;
  click(`${SHOWN} [data-act="hand-over"]`);
  await say('yes');
  await over();
  hears.disconnect();
  const order = said.join(' · ');
  if (order !== 'sccode 正在处理 · sccode 需要你批准 · sccode 正在处理 · 正在重新测试 · sccode 已处理') console.warn(`what its head said: ${order}`);
  await step('hand-done', [['done-order', () => order === 'sccode 正在处理 · sccode 需要你批准 · sccode 正在处理 · 正在重新测试 · sccode 已处理' && line('board').startsWith('可用') && front() === before]]);
  click(`${HAND} [data-act="put-away"]`);

  await broken('mail', { command: 'mail-server', args: [], env: { MAIL_TOKEN: '${MAIL_TOKEN}' } });
  click(`${SHOWN} [data-act="hand-over"]`);
  await until(() => present(`${HAND} [data-act="option"]`), 10_000);
  await step('hand-question', [['question-here', () => all(`${HAND} [data-act="option"]`).length === 2 && !present(`${HAND} [data-act="session"]`) && status() === 'sccode 需要你回答'], ['head-still', () => headAt() === at], ['hand-fits', fits]]);
  await pause(700);
  click(`${HAND} [data-act="option"]`);
  await say('yes');
  await over();
  await step('hand-key-done', [['server-done', () => status() === 'sccode 已处理' && line('mail').startsWith('可用')]]);

  // Left while it is at work; seen where all that waits is seen; and come back to.
  await broken('search', { url: 'http://127.0.0.1:9/mcp', headers: {} });
  click(`${SHOWN} [data-act="hand-over"]`);
  await until(() => status() !== '', 5000);
  actions.togglePanel('skills');
  actions.activate(BENCH);
  await until(asks, 15_000);
  await until(() => onBench(session()), 5000);
  await step('hand-bench', [['bench-has', () => onBench(session()) && getState().summaries.some((summary) => summary.id === session()) && !getState().tabs.includes(session())]]);
  await back(here);
  await open('service', 'mail');
  await open('service', 'search');
  await step('hand-back', [['back-asks', () => status() === 'sccode 需要你批准' && present(`${HAND} [data-act="yes"]`) && front() === before]]);
  const waits = getState().questions.find((question) => question.session === session());
  if (waits !== undefined) actions.giveAnswer(waits.question, true);
  await over();
  await step('hand-elsewhere', [['server-done', () => status() === 'sccode 已处理' && line('search').startsWith('可用')]]);

  // A turn that is over, with a command at work whose end begins the next.
  await broken('archive', { command: 'archive-mcp', args: [], env: {} });
  click(`${SHOWN} [data-act="hand-over"]`);
  const behind = '后台还有 1 条命令，结束后自动继续';
  await until(() => status() === behind, 15_000);
  await step('hand-behind', [['hand-behind-said', () => status() === behind && line('archive') === behind && text(`${SHOWN} .ext-head p`) === behind && !present(`${SHOWN} [data-act="hand-over"]`)], ['hand-fits', fits]]);
  await over();
  await step('hand-behind-over', [['hand-over-said', () => text(`${SHOWN} .ext-why .ext-said`).startsWith('sccode 处理后仍不可用：程序已安装') && present(`${SHOWN} [data-act="hand-over"]`)]]);

  await open('service', 'files-sync');
  if (!present(`${SHOWN} [data-act="hand-over"]`)) click(`${SHOWN} [data-act="test"]`);
  await until(() => present(`${SHOWN} [data-act="hand-over"]`), 20_000);
  click(`${SHOWN} [data-act="hand-over"]`);
  await over();
  await step('hand-in-vain', [['vain-said', () => text(`${SHOWN} .ext-why .ext-said`).startsWith('sccode 处理后仍不可用：本机未安装 files-sync')]]);
  const last = session();
  click(`${SHOWN} .ext-why [data-act="session"]`);
  await until(() => getState().active === last, 8000);
  await step('hand-opened', [['opened-tab', () => getState().tabs.includes(last) && getState().active === last && !present('.panel')]]);
  actions.close(last);
  await back(here);

  // As it waits, in every look there is; and once it was in vain, where there is little room.
  await broken('board', board, false);
  click(`${SHOWN} [data-act="hand-over"]`);
  await until(() => present(`${HAND} [data-act="yes"]`), 15_000);
  setPrefs({ theme: 'light' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 5000);
  await step('hand-light', [['hand-fits', fits]]);
  await hang(await daylight());
  await step('hand-backed-light', [['hand-fits', fits]]);
  await hang(painted('dusk'));
  await step('hand-backed', [['hand-fits', fits]]);
  setPrefs({ theme: 'dark' });
  await until(() => matchMedia('(prefers-color-scheme: dark)').matches, 5000);
  await sizeTo(480);
  await step('hand-narrow', [['hand-fits', fits]]);
  await say('no');
  await over();
  await step('hand-narrow-vain', [['hand-fits', fits]]);
  await sizeTo();
  for (const name of ['board', 'mail', 'search', 'archive']) await remove(name);
}

/** A skill, which says of itself what only the person knows. */
export async function skillMended({ step }: Walk): Promise<void> {
  showPart('skills');
  await open('skill', 'page-compare');
  await until(() => present(`${SHOWN} .ext-why [data-act="hand-over"]`), 5000);
  click(`${SHOWN} .ext-why [data-act="hand-over"]`);
  await until(() => present(`${HAND} [data-act="option"]`), 10_000);
  await step('hand-skill', [['skill-asks', () => status() === 'sccode 需要你回答' && line('page-compare') === 'sccode 等待批准或回答'], ['hand-fits', fits]]);
  await pause(700);
  click(`${HAND} [data-act="option"]`);
  await over();
  await step('hand-skill-done', [['skill-done', () => status() === 'sccode 已处理' && line('page-compare').startsWith('对比两次页面截图')]]);
}

/** What is asked for in the two inputs: a skill, and where the seed's programs are, a server. */
export async function askedInInputs({ step }: Walk, programs: boolean): Promise<void> {
  const before = front();
  showPart('skills');
  click('.panel-head [data-act="add"]');
  await until(() => present(`${SHOWN} [name="want"]`), 3000);
  setField(`${SHOWN} [name="want"]`, '整理会议纪要');
  await pause(100);
  click(`${SHOWN} [data-act="go-want"]`);
  click(`${SHOWN} [data-act="go-want"]`);
  await until(() => status() !== '' && extending.get().want.skills === '', 8000);
  await step('extend-new', [['new-said', () => front() === before && text(`${HAND} .ext-asked`) === '整理会议纪要' && find<HTMLInputElement>(`${SHOWN} [name="want"]`)?.value === ''], ['hand-fits', fits]]);
  await over();
  await until(() => present(`${HAND} [data-added]`), 5000);
  await step('extend-new-done', [['new-listed', () => status() === 'sccode 已处理' && present(`${HAND} [data-added="meeting-minutes"]`) && present('.ext-list [data-skill="meeting-minutes"]')]]);
  click(`${HAND} [data-added="meeting-minutes"]`);
  await until(() => present(`${SHOWN}[data-of="meeting-minutes"]`), 5000);
  if (!programs) return;
  showPart('services');
  click('.panel-head [data-act="add"]');
  await until(() => find('.ext-add [name="want"]')?.checkVisibility() === true, 3000);
  setField('.ext-add [name="want"]', '笔记服务 notes');
  await pause(100);
  click('.ext-add [data-act="go-want"]');
  await until(() => present(`${HAND} [data-act="yes"]`), 15_000);
  await step('extend-new-service', [['service-asks', () => front() === before && status() === 'sccode 需要你批准' && text(HAND).includes('notes-server')], ['hand-fits', fits]]);
  await say('yes');
  await over();
  await until(() => present(`${HAND} [data-added]`), 5000);
  await step('extend-new-service-done', [['service-listed', () => status() === 'sccode 已处理' && text(`${HAND} [data-added="notes"]`).includes('可用') && line('notes').startsWith('可用')]]);
  await remove('notes');
}
