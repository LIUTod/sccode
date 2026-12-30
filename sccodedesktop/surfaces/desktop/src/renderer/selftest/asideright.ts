/**
 * The side walk's part of the side question at the right of the conversation (`aside.tsx`, `AsidePane`): moved there
 * from its card while it is being answered, several asked one after another, and each found again; the turn goes on, and
 * what is being written to the conversation stays, all the while.
 */

import { asides, talkOf } from '../asides.ts';
import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { getPrefs, setPrefs } from '../prefs.ts';
import { openSessions } from '../sessionsview.ts';
import { actions, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { box, keyIn, pause, present, press, running, setField, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): readonly HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const PANE = '.side-dock .aside-pane';
const FIELD = `${PANE} .aside-say textarea`;
const field = (): HTMLTextAreaElement | null => document.querySelector(FIELD);
const inField = (): boolean => document.activeElement === field() && field() !== null;
const WORDS = '改完后把日志也看一遍';
const SEARCH = '.is-sessions .ses-find input';
/** Asked in the column's field, as a person would. */
async function ask(words: string): Promise<void> {
  field()?.focus();
  setField(FIELD, words);
  await until(() => field()?.value === words, 2000);
  press('Enter');
}
const asked = (): number => all(`${PANE} .aside-one`).length;
const answered = (count: number): Promise<boolean> => until(() => asked() === count && present(`${PANE} .aside-foot`), 15_000);
const said = (words: string): boolean => text(`${PANE} .aside-body`).includes(words);

export const TITLES = {
  'side-right': '回答途中移到右側：同一個側邊框，問答都在，光標在它自己的輸入框',
  'side-right-moved': '卡片收起，問答在右側', 'side-right-keys': '標題旁寫明不進入對話，右邊四個圖標鍵', 'side-right-field': '光標在右側的輸入框，主輸入框的標記去掉了', 'side-right-line': '字和鍵都在同一條線上',
  'side-right-several': '在右側接着問、再新問一條', 'side-right-two': '列表寫着第 1 個、共 2 個', 'side-right-words': '主輸入框裡寫到一半的字沒有動', 'side-right-turn': '主對話沒有停',
  'side-right-list': '打開列表：問過的每條都在', 'side-right-rows': '兩條，寫着時間和幾問', 'side-right-first': '選前一條：它的兩問兩答都在', 'side-right-back': '換到前一條',
  'side-right-other': '換到另一個會話：那裡沒有這些問答', 'side-right-none': '右側是空的', 'side-right-again': '換回來，都在',
  'side-right-shut': '關閉，再打 /btw：開在右側，問答都在', 'side-right-gone': '關閉以後右側空出', 'side-right-place': '開在右側', 'side-right-esc': '在右側按兩次 Esc：光標回到主輸入框，主對話不停',
  'side-right-quote': '對主對話裡的一段回答「单独问」：引用放進右側的輸入框', 'side-right-found': '從 ⌘K 的搜索裡選「单独问」，也開在右側', 'side-right-quoted': '引用在右側，是一條新的提問',
  'side-right-least': '最窄、英文、淺色：卡片', 'side-right-reach': '每個鍵都在窗口裡',
  'side-right-waits': '後台挂起：右邊條上有它的標記', 'side-right-mark': '標記在', 'side-right-open': '按標記，問答都在',
  'side-right-english': '英文、淺色', 'side-right-fits': '每個字和鍵都放得下',
  'side-right-full': '放大到整頁', 'side-right-whole': '問答和輸入都在', 'side-right-small': '縮小，回到右側',
  'side-right-narrow': '寬 640：放不下兩欄，暫時是卡片', 'side-right-card': '卡片在，移到右側的鍵在', 'side-right-unmarked': '沒有寫東西，主輸入框不加標記',
  'side-right-retry': '停掉一問，再問一問，按停掉那一問下面的「重试」', 'side-right-retried': '重問的是它所在的那一句，並且答了', 'side-right-stopped': '停掉的一問寫着已停止',
  'side-right-card-back': '移回卡片：以後也在這裡打開', 'side-right-kept': '記住的是卡片', 'side-right-card-says': '問答都在卡片上', 'side-right-escaped': 'Esc 關掉卡片，輸入框裡的標記也去掉',
} as const satisfies AreaWalk['titles'];

/** `other`: a session with no side question. */
export async function walkRight(step: Parameters<AreaWalk['run']>[0]['step'], other: string): Promise<void> {
  const session = getState().active;
  await actions.send('side: long work');
  await until(running, 5000);
  typeIn('/btw 刷新的请求现在等多久？');
  keyIn('Enter');
  await until(() => present('.aside .aside-doing'), 8000);
  click('.aside [data-act="dock"]');
  await until(() => present(PANE), 3000);
  const moved = running();
  await until(inField, 2000);
  await step('side-right', [
    ['side-right-moved', () => !present('.aside') && asked() === 1],
    ['side-right-turn', () => moved && running()],
    ['side-right-keys', () => text('.side-dock .aside-note').includes('不进入对话') && ['undock', 'full', 'suspend', 'close'].every((act) => present(`.side-dock .dock-head [data-act="${act}"]`))],
    ['side-right-field', () => inField() && !present('.capsule .chip-fn')],
    ['side-right-line', () => aligned('.side-dock')],
  ]);

  typeIn(WORDS);
  await answered(1);
  await ask('超时改成多少合适？');
  await answered(2);
  click(`${PANE} [data-act="new"]`);
  await until(() => asked() === 0 && inField(), 2000);
  const turn = running();
  await ask('登录接口现在等多久？');
  await answered(1);
  await step('side-right-several', [
    ['side-right-two', () => text(`${PANE} .aside-pick .choose`).includes('1 / 2')],
    ['side-right-words', () => box()?.value === WORDS && !present('.capsule .chip-fn')],
    ['side-right-turn', () => turn],
    ['side-right-line', () => aligned('.side-dock')],
  ]);
  click(`${PANE} .aside-pick .choose`);
  await until(() => all('.aside-pick .choice').length === 2, 2000);
  await step('side-right-list', [['side-right-rows', () => all('.aside-pick .choice small').length >= 2 && all('.aside-pick .choice').some((one) => (one.textContent ?? '').includes('2 问'))]]);
  all('.aside-pick .choice')[1]?.click();
  await until(() => asked() === 2, 3000);
  await step('side-right-first', [['side-right-back', () => said('现在等多久') && said('改成多少合适') && text(`${PANE} .aside-pick .choose`).includes('2 / 2')]]);

  const first = talkOf(session)?.key ?? '';

  // To another session and back.
  actions.activate(other);
  await until(() => getState().active === other, 3000);
  await pause(300);
  await step('side-right-other', [['side-right-none', () => !present(PANE) && !present('.aside')]]);
  actions.activate(session);
  const back = await until(() => asked() === 2, 3000);

  // Escape there is not a stop, however often.
  if (!running()) {
    await actions.send('side: long work');
    await until(running, 5000);
  }
  field()?.focus();
  press('Escape');
  const left = document.activeElement === box();
  field()?.focus();
  press('Escape');
  await pause(300);
  const goesOn = running();
  click('.side-dock [data-act="close"]');
  const gone = await until(() => !present(PANE), 3000);
  typeIn('/btw');
  keyIn('Enter');
  const again = await until(() => asked() === 2, 5000);
  await until(inField, 2000);
  await step('side-right-shut', [['side-right-again', () => back], ['side-right-esc', () => left && goesOn], ['side-right-gone', () => gone], ['side-right-place', () => again && inField() && !present('.aside') && !present('.capsule .chip-fn')]]);

  // The other ways to it: from the search over everything, and with an answer of the conversation to ask about.
  typeIn(WORDS);
  click('.side-dock [data-act="close"]');
  await until(() => !present(PANE), 3000);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true, bubbles: true, cancelable: true }));
  await until(() => present(SEARCH), 3000);
  setField(SEARCH, '单独问');
  const row = (): HTMLElement | undefined => all('.is-sessions .hist-row').find((one) => (one.textContent ?? '').startsWith('单独问'));
  await until(() => row() !== undefined, 5000);
  (row()?.querySelector<HTMLElement>('button') ?? row())?.click();
  const found = (await until(() => asked() === 2, 3000)) && (await until(inField, 2000));
  // What was looked for stands for some minutes: not for the steps after these.
  openSessions();
  await until(() => present(SEARCH), 3000);
  closeSmallWindow();
  await until(() => !present(SEARCH), 3000);
  click('.side-dock [data-act="close"]');
  await until(() => !present(PANE), 3000);
  all('.chat .foot .line-acts button').findLast((one) => one.textContent === '单独问')?.click();
  await until(() => present(`${PANE} .aside-say .quote-in`), 3000);
  await step('side-right-quote', [
    ['side-right-found', () => found],
    ['side-right-quoted', () => present(`${PANE} .aside-say .quote-in`) && asked() === 0 && inField()],
    ['side-right-words', () => box()?.value === WORDS && !present('.capsule :is(.chip-fn, .quote-in)')],
    ['side-right-line', () => aligned('.side-dock')],
  ]);
  click(`${PANE} .quote-in button`);
  typeIn('');
  asides.pick(session, first);
  await until(() => asked() === 2, 3000);

  // Stopped, with another answered under it: the key under the first asks the first.
  click(`${PANE} [data-act="new"]`);
  await until(() => asked() === 0, 2000);
  await ask('重试以后现在等多久？');
  await until(() => document.querySelector<HTMLButtonElement>(`${PANE} .aside-say .round.stop`)?.disabled === false, 3000);
  click(`${PANE} .aside-say .round.stop`);
  const stopped = await until(() => present(`${PANE} .aside-end button`), 3000);
  await ask('超时改成多少合适？');
  await answered(2);
  click(`${PANE} .aside-end button`);
  await until(() => asked() === 3, 3000);
  await answered(3);
  await step('side-right-retry', [
    ['side-right-stopped', () => stopped && all(`${PANE} .aside-end`).length === 1],
    ['side-right-retried', () => all(`${PANE} .aside-q`).map((one) => one.textContent).join('|') === '重试以后现在等多久？|超时改成多少合适？|重试以后现在等多久？' && all(`${PANE} .aside-one`)[2]?.querySelector('.md li') !== null],
    ['side-right-line', () => aligned('.side-dock')],
  ]);
  asides.pick(session, first);
  await until(() => asked() === 2, 3000);

  // Put away while it is being answered: its mark is in the strip, and opens it again.
  await ask('重试以后现在等多久？');
  await until(() => present(`${PANE} .aside-doing`), 3000);
  click('.side-dock [data-act="suspend"]');
  await until(() => !present(PANE) && present('.side-strip [data-tool="aside"]'), 3000);
  await step('side-right-waits', [['side-right-mark', () => present('.side-strip [data-tool="aside"]')]]);
  click('.side-strip [data-tool="aside"]');
  const opened = await answered(3);

  const { language } = getPrefs();
  setPrefs({ language: 'en', theme: 'light' });
  await pause(500);
  setField(FIELD, '');
  await step('side-right-english', [
    ['side-right-open', () => opened],
    ['side-right-fits', () => all('.side-dock :is(button, .aside-note, .panel-title)').every((one) => one.getBoundingClientRect().right <= innerWidth && one.scrollWidth <= one.clientWidth + 1)],
    ['side-right-line', () => aligned('.side-dock')],
  ]);
  setPrefs({ language, theme: 'dark' });
  await pause(300);

  click('.side-dock [data-act="full"]');
  await until(() => present('.panel .aside-pane') && !present(PANE), 3000);
  await step('side-right-full', [['side-right-whole', () => all('.panel .aside-one').length === 3 && present('.panel .aside-say textarea')]]);
  click('.panel [data-act="full"]');
  const small = await until(() => present(PANE) && !present('.panel'), 3000);

  // Without room for two columns it is the card meanwhile, and goes back once put there.
  await sizeTo(640);
  await until(() => present('.aside'), 3000);
  await step('side-right-narrow', [['side-right-small', () => small], ['side-right-card', () => present('.aside [data-act="dock"]') && !present('.side-dock') && getState().docked.includes('aside')], ['side-right-line', () => aligned('.aside')], ['side-right-unmarked', () => !present('.capsule .chip-fn')]]);
  setPrefs({ language: 'en', theme: 'light' });
  await sizeTo(380, 760);
  await step('side-right-least', [['side-right-reach', () => all('.aside button').every((one) => one.getBoundingClientRect().right <= innerWidth && one.getBoundingClientRect().left >= 0)]]);
  setPrefs({ language, theme: 'dark' });
  await pause(300);
  box()?.focus();
  press('Escape');
  const shut = await until(() => !present('.aside') && !present('.capsule .chip-fn'), 2000);
  await sizeTo();
  typeIn('');
  await asides.show(session);
  await until(() => present(PANE), 3000);
  click('.side-dock [data-act="undock"]');
  await until(() => present('.aside') && !present('.side-dock'), 3000);
  await step('side-right-card-back', [['side-right-escaped', () => shut], ['side-right-kept', () => !getState().docked.includes('aside')], ['side-right-card-says', () => all('.aside .aside-one').length === 3]]);
  asides.closeCard(session);
  typeIn('');
  actions.stop();
  await until(() => !running(), 20_000);
}
