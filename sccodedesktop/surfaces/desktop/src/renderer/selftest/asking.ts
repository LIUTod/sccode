/**
 * The model's questions, answered: one by one press; four of one step gone back and forth in, changed and sent
 * together; several answers to one; by the keyboard alone; left for another tab and found again; beside words for the
 * agent; and a member's. What was asked and answered is read in the conversation afterwards.
 */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { approveAll, armed, box, keyIn, pause, present, running, setField, sizeTo, typeIn, until, whole, type AreaWalk, type Walk } from './kit.ts';

const all = <E extends HTMLElement>(selector: string): readonly E[] => [...document.querySelectorAll<E>(selector)];
const one = <E extends HTMLElement = HTMLElement>(selector: string): E | null => document.querySelector<E>(selector);
const text = (selector: string): string => one(selector)?.textContent ?? '';
const texts = (selector: string): readonly string[] => all(selector).map((each) => each.textContent ?? '');
const CARD = '.capsule .ask.asking';
const place = (): string => text(`${CARD} .row .pager .rest`);
const lines = (): readonly string[] => texts(`${CARD} .q-line .a`);
const marked = (): readonly string[] => texts(`${CARD} .opt[aria-checked="true"] .t`);
const main = (): HTMLButtonElement | null => one<HTMLButtonElement>(`${CARD} .btn.primary`);
const option = (words: string): HTMLButtonElement | undefined => all<HTMLButtonElement>(`${CARD} .opt`).find((each) => each.textContent?.includes(words));
/** A key as the keyboard gives it, wherever the focus is. */
const key = async (name: string, ...held: string[]): Promise<void> => {
  await bridge.call('terminal.selftest-key', name, held);
  await pause(120);
};
const say = (words: string): void => (typeIn(words), keyIn('Enter'));
const ended = (): Promise<boolean> => until(() => !running(), 20_000);
/** Nothing sticks out, and the card's head is not under the rows above it. */
const fits = (): boolean => {
  const fold = one(`${CARD} .q-fold`)?.getBoundingClientRect();
  const over = fold === undefined ? null : document.elementFromPoint(fold.left + fold.width / 2, fold.top + fold.height / 2);
  return document.documentElement.scrollWidth <= innerWidth && whole('.capsule') && over?.closest('.q-fold') !== null && over !== null;
};

async function opened(): Promise<string> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await pause(200);
  return getState().active;
}

/** Answered, approved, refused and stopped from the workbench, each where it stands. */
async function fromBench({ step }: Walk): Promise<void> {
  const asks = await opened();
  say('提问：两个');
  await until(() => present(`${CARD} .opt`), 10_000);
  const holds = await opened();
  await actions.send('步骤：逐项');
  await until(() => getState().questions.some((each) => each.session === holds && each.kind === 'key'), 10_000);
  actions.activate(BENCH);
  await pause(400);
  const row = (session: string): HTMLElement | undefined => all(`.st-card[data-node="${session}"]`)[0];
  /** Its line is opened: the one that is asked and its answers stand there. */
  const openLine = async (session: string): Promise<void> => {
    if (row(session)?.dataset['open'] === undefined) row(session)?.querySelector<HTMLElement>('.st-name')?.click();
    await until(() => row(session)?.querySelector(':scope > .st-open .st-keys') !== null, 2000);
  };
  const press = async (session: string, act: string): Promise<void> => {
    await openLine(session);
    // A key that has just come under a pointer that stands still is not pressed.
    await pause(600);
    row(session)?.querySelector<HTMLButtonElement>(`[data-act="${act}"]`)?.click();
  };
  /** The question a card is about is another, or none any more. */
  const askedOf = (session: string): string => getState().questions.filter((each) => each.session === session).map((each) => String(each.question)).join();
  const places = (): string => all('.st-nodes > .st-card').map((each) => each.dataset['node']).join();
  await openLine(holds);
  const key = (row(holds)?.querySelector('.key-said')?.textContent ?? '') !== '' && row(holds)?.querySelector('[data-act="yes"]') !== null;
  await openLine(asks);
  await pause(300);
  await step('bench-asks', [
    ['bench-asks-options', () => (row(asks)?.querySelectorAll('[data-act="option"]').length ?? 0) >= 2 && row(asks)?.textContent?.includes('其他回答') === true],
    ['bench-asks-key', () => key],
    ['bench-asks-fits', () => all('.st-card').every((each) => each.scrollWidth <= each.clientWidth)],
    ['bench-asks-no-input', () => getComputedStyle(one('.composer')!).visibility === 'hidden'],
  ]);
  // Two presses at once are one: what is answered makes room, and the next must not be answered with it.
  const stood = places();
  const [first, second] = [askedOf(asks), askedOf(holds)];
  // A pointer that has not moved: what was answered made room, the other line opened, and its key came under it.
  const at = { bubbles: true, detail: 1, clientX: 400, clientY: 300 };
  row(asks)?.querySelector('[data-act="option"]')?.dispatchEvent(new MouseEvent('click', at));
  const focus = document.activeElement?.closest('.st-card') === row(asks) && document.activeElement?.matches('.st-name') === true;
  await openLine(holds);
  row(holds)?.querySelector('[data-act="yes"]')?.dispatchEvent(new MouseEvent('click', { ...at, detail: 2 }));
  await until(() => askedOf(asks) !== first, 3000);
  const once = askedOf(holds) === second;
  await press(holds, 'yes');
  await until(() => askedOf(holds) !== second, 3000);
  await pause(300);
  await step('bench-answered', [
    ['bench-answered-said', () => askedOf(asks) !== first && askedOf(holds) !== second],
    ['bench-answered-once', () => once],
    ['bench-answered-stays', () => places() === stood],
    ['bench-answered-focus', () => focus],
  ]);
  await until(() => getState().questions.some((each) => each.session === asks) && getState().questions.some((each) => each.session === holds), 10_000);
  const third = askedOf(holds);
  await press(holds, 'no');
  await until(() => askedOf(holds) !== third, 5000);
  // The second question takes words of its own: they are written in its session, where its card is open.
  await press(asks, 'open');
  await until(() => getState().active === asks && present(CARD), 5000);
  await step('bench-answer-there', [['bench-there', () => getState().active === asks && present(`${CARD} .q-own textarea`)]]);
  typeIn('0.4.0');
  main()?.click();
  await ended();
  await actions.open(holds);
  await until(() => (approveAll(), !running()), 30_000);

  const works = await opened();
  await actions.choose('mode', 'trust');
  await actions.send('build it slowly: 把构建改为增量');
  await until(running, 5000);
  actions.activate(BENCH);
  const stop = (): HTMLButtonElement | null => one<HTMLButtonElement>(`.st-card[data-node="${works}"] [data-act="stop"], .st-box[data-of="${works}"] [data-act="stop"]`);
  await until(() => stop() !== null, 5000);
  await pause(300);
  await step('bench-works', [['bench-works-stop', () => stop() !== null && stop()?.disabled === false]]);
  stop()?.click();
  const stopped = await until(() => getState().summaries.find((each) => each.id === works)?.last?.state === 'stopped', 8000);
  await until(() => stop() === null, 3000);
  await step('bench-stopped', [['bench-stopped-there', () => stopped && one(`.st-card[data-node="${works}"][data-slim], .st-box[data-of="${works}"]`) !== null]]);
}

async function alone({ step }: Walk): Promise<void> {
  await opened();
  say('提问：两个');
  await until(() => present(`${CARD} .opt`), 10_000);
  await step('asking-one', [
    ['asking-one-place', () => !present('.capsule .words') && !present('.capsule .controls') && !present(`${CARD} .row`)],
    ['asking-one-focus', () => document.activeElement === box() && box()?.closest('.q-own') !== null],
  ]);
  option('仅包含用户可见')?.click();
  await until(() => text(`${CARD} .q-text`).includes('0.4.0'), 10_000);
  typeIn('用 0.4.0，\n下周再发 1.0');
  await step('asking-own-words', [['asking-own-send', () => main()?.disabled === false], ['asking-own-kept', () => texts('.asked-card .asked-a')[0] === '仅包含用户可见的改动']]);
  main()?.click();
  const back = await until(() => document.activeElement === one('.capsule .words textarea'), 3000);
  await ended();
  await step('asking-one-over', [['asking-back-in-input', () => back], ['asking-one-said', () => texts('.asked-card .asked-a').join('|').includes('用 0.4.0，\n下周再发 1.0')]]);
}

async function together({ step }: Walk): Promise<void> {
  const its = await opened();
  say('提问：四个');
  await until(() => all(`${CARD} .q-line`).length === 3, 10_000);
  await step('asking-four', [
    ['asking-four-place', () => place() === '1 / 4' && lines().join() === '未回答,未回答,未回答'],
    ['asking-four-next', () => main()?.textContent?.startsWith('下一题') === true],
    ['asking-one-focus', () => document.activeElement === box() && box()?.closest('.q-own') !== null],
  ]);
  option('SQLite')?.click();
  const went = await until(() => place() === '2 / 4', 2000);
  option('macOS')?.click();
  option('Linux')?.click();
  typeIn('Linux 只要 x64');
  await step('asking-four-several', [
    ['asking-went-on', () => went && lines()[0] === 'SQLite'],
    ['asking-stays', () => place() === '2 / 4' && marked().join() === 'macOS,Linux'],
  ]);
  // To another tab and back: the place, the marks and the words are there.
  const home = getState().active;
  actions.activate(BENCH);
  await pause(500);
  const row = texts('.bench .st-card').find((each) => each.includes('4 个问题')) ?? '';
  await step('asking-bench', [['asking-bench-one', () => row.includes('4 个问题：数据保存在哪里？')]]);
  actions.activate(home);
  await pause(300);
  await step('asking-back', [['asking-kept', () => place() === '2 / 4' && marked().join() === 'macOS,Linux' && box()?.value === 'Linux 只要 x64'], ['asking-one-focus', () => document.activeElement === box()]]);
  main()?.click();
  await until(() => place() === '3 / 4', 2000);
  one<HTMLButtonElement>(`${CARD} [data-act="skip"]`)?.click();
  await until(() => place() === '4 / 4', 2000);
  const held = main()?.disabled === true;
  typeIn('账本');
  await pause(200);
  await step('asking-four-ready', [
    ['asking-held', () => held],
    ['asking-lines', () => lines().join('|') === 'SQLite|macOS、Linux · Linux 只要 x64|已跳过'],
    ['asking-send', () => main()?.textContent?.startsWith('发送回答') === true && main()?.disabled === false],
    ['asking-not-sent', () => getState().questions.filter((each) => each.session === its).length === 4],
  ]);
  // Back to the first by its line, and changed: it stays there.
  all<HTMLButtonElement>(`${CARD} .q-line`)[0]?.click();
  await until(() => place() === '1 / 4', 2000);
  const was = marked().join();
  option('PostgreSQL')?.click();
  await pause(500);
  await step('asking-changed', [['asking-was', () => was === 'SQLite'], ['asking-change-stays', () => place() === '1 / 4' && marked().join() === 'PostgreSQL']]);
  main()?.click();
  await until(() => !present(CARD), 3000);
  await ended();
  await step('asking-said', [
    ['asking-one-card', () => all('.asked-card').length === 1 && all('.asked-list > li').length === 4],
    ['asking-said-all', () => texts('.asked-list > li').map((each) => each.replace(/^.*[？。]/s, '')).join('|') === 'PostgreSQL|macOSLinux补充：Linux 只要 x64|已跳过|账本'],
  ]);
  one<HTMLButtonElement>('.asked-more')?.click();
  await pause(300);
  await step('asking-said-options', [['asking-options-marked', () => texts('.asked-opts > li.on').join() === 'PostgreSQL,macOS,Linux' && all('.asked-opts > li').length === 8]]);
}

async function several({ step }: Walk): Promise<void> {
  await opened();
  say('提问：多选');
  await until(() => all(`${CARD} .opt`).length === 4, 10_000);
  const held = main()?.disabled === true;
  option('导出为 CSV')?.click();
  option('深色外观')?.click();
  option('修复 5 处')?.click();
  option('深色外观')?.click();
  await step('asking-several', [['asking-several-held', () => held], ['asking-several-marks', () => all(`${CARD} [role="checkbox"]`).length === 4 && marked().join() === '导出为 CSV,修复 5 处错误'], ['asking-send', () => main()?.textContent?.startsWith('发送回答') === true && main()?.disabled === false]]);
  await sizeTo(400, 640);
  setPrefs({ theme: 'light', language: 'en' });
  await pause(500);
  await step('asking-several-narrow', [['asking-fits', fits]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
  await armed();
  main()?.click();
  await ended();
  await step('asking-several-said', [['asking-several-lines', () => texts('.asked-card .asked-a > li').join() === '导出为 CSV,修复 5 处错误']]);
}

/** Nothing but keys, as the system gives them. */
async function keys({ step }: Walk): Promise<void> {
  await opened();
  say('提问：四个');
  await until(() => all(`${CARD} .q-line`).length === 3, 10_000);
  await key('2');
  const second = place() === '2 / 4';
  await key('1');
  await key('3');
  await key('3');
  await key('2');
  const chosen = marked().join();
  await key('Up');
  await key('Up');
  const onOption = document.activeElement?.textContent?.includes('Windows') === true;
  await key('Space');
  await step('asking-keys', [['asking-keys-on', () => second], ['asking-keys-chosen', () => chosen === 'macOS,Windows'], ['asking-keys-option', () => onOption && marked().join() === 'macOS']]);
  await key('Left');
  const before = place() === '1 / 4' && marked().join() === 'SQLite';
  await key('Right');
  await key('Enter');
  const third = place() === '3 / 4';
  await key('Escape');
  const fourth = place() === '4 / 4';
  // Every key of a word is the word's, digits and arrows as well.
  await key('a');
  await key('2');
  await key('Left');
  const typed = place() === '4 / 4' && box()?.value === 'a2';
  await step('asking-keys-end', [['asking-keys-back', () => before], ['asking-keys-enter', () => third], ['asking-keys-skip', () => fourth && lines()[2] === '已跳过'], ['asking-keys-words', () => typed]]);
  await key('Enter');
  const sent = await until(() => !present(CARD), 3000);
  await ended();
  await step('asking-keys-sent', [['asking-keys-gone', () => sent && document.activeElement === one('.capsule .words textarea')], ['asking-keys-said', () => texts('.asked-list .asked-a').join('|') === 'SQLite|macOS|已跳过|a2']]);
}

/** Folded, the input is for the agent; and words being written as it comes up are not taken for its answer. */
async function beside({ step }: Walk): Promise<void> {
  await opened();
  await actions.send('提问：四个');
  typeIn('顺便把说明也改了');
  await until(() => all(`${CARD} .q-line`).length === 3, 10_000);
  await step('asking-beside', [
    ['asking-beside-input', () => present('.capsule .words') && present('.capsule .controls') && box()?.value === '顺便把说明也改了' && document.activeElement === box()],
    ['asking-beside-said', () => text(`${CARD} .rule`).includes('不作为回答')],
  ]);
  typeIn('');
  one<HTMLButtonElement>(`${CARD} .q-fold`)?.click();
  await until(() => present('.capsule .ask-fold'), 2000);
  await step('asking-folded', [['asking-folded-line', () => text('.capsule .ask-fold').includes('4 个问题') && present('.capsule .controls')]]);
  one<HTMLButtonElement>('.asked-go')?.click();
  const open = await until(() => present(CARD), 2000);
  await pause(200);
  const focus = document.activeElement === box();
  await sizeTo(400, 640);
  setPrefs({ theme: 'light' });
  await pause(500);
  await step('asking-narrow', [['asking-from-talk', () => open && focus], ['asking-fits', fits]]);
  setPrefs({ language: 'en' });
  // Something for the agent beside it, in a low window as well.
  one<HTMLButtonElement>(`${CARD} .q-fold`)?.click();
  await until(() => present('.capsule .ask-fold'), 2000);
  typeIn('And the notes');
  one<HTMLButtonElement>('.capsule .ask-fold')?.click();
  await until(() => present(CARD), 2000);
  await step('asking-narrow-english', [['asking-fits', fits], ['asking-foot-line', () => new Set(all(`${CARD} .row .btn`).map((each) => each.getBoundingClientRect().top)).size === 1]]);
  setPrefs({ language: 'zh' });
  await sizeTo(1000, 480);
  await step('asking-low', [['asking-fits', fits]]);
  setPrefs({ theme: 'dark' });
  await sizeTo();
  setField('.capsule .words textarea', '');
  const emptied = one('.capsule .words textarea');
  emptied?.blur();
  // The page of a window that is not in front (the walk may be drawn off screen) is told of no focus: it is told here.
  if (!document.hasFocus()) emptied?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
  await until(() => !present('.capsule .words'), 2000);
  // A press that goes on by itself in a moment, and the key that goes on before it does.
  option('SQLite')?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }));
  const inCard = Boolean(box()?.closest('.q-own'));
  keyIn('Enter');
  await pause(0);
  const byKey = inCard && place() === '2 / 4';
  await pause(400);
  const once = byKey && place() === '2 / 4';
  // Stopped with something written: the words are the person's still.
  typeIn('先别动数据库');
  actions.stop();
  await ended();
  await until(() => !present(CARD), 3000);
  await step('asking-stopped', [['asking-once', () => once], ['asking-words-back', () => one<HTMLTextAreaElement>('.capsule .words textarea')?.value === '先别动数据库'], ['asking-stopped-said', () => texts('.asked-list .asked-a').join() === '未回答,未回答,未回答,未回答']]);
  typeIn('');
}

async function ofMember({ step }: Walk): Promise<void> {
  await opened();
  say('提问：成员发问');
  await until(() => present(`${CARD} .of-member`), 20_000);
  await step('asking-member', [['asking-member-named', () => text(`${CARD} .of-member`) === '成员 · 接口' && place() === '1 / 2'], ['asking-member-row', () => text('.step-wait') === '待回答']]);
  await key('1');
  await key('2');
  await key('Enter');
  await until(() => !present(CARD), 3000);
  await ended();
  await pause(500);
}

export const walk: AreaWalk = {
  titles: {
    'asking-one': '一個問題：按一下就回答；輸入框讓出位置', 'asking-one-place': '沒有第二個輸入框，沒有「发送回答」', 'asking-one-focus': '焦點在卡片的字區',
    'asking-own-words': '自己寫的回答', 'asking-own-send': '有字後可以按「发送」', 'asking-own-kept': '上一問和回答留在對話裡',
    'asking-one-over': '回答完', 'asking-back-in-input': '焦點回到輸入框', 'asking-one-said': '寫的話在對話裡',
    'asking-four': '一步四個問題：一張卡', 'asking-four-place': '第 1 / 4 個，其餘三行「未回答」', 'asking-four-next': '主按鈕是「下一题」',
    'asking-four-several': '第二題可多選，另加說明', 'asking-went-on': '選了第一題，自動到第二題，第一行寫著所選', 'asking-stays': '多選不跳題，兩個勾',
    'bench-asks': '工作台：一個問題和一個批准，就在那張卡裡處理', 'bench-asks-options': '選項是按鈕，另有「其他回答」', 'bench-asks-key': '寫著要做的事本身和「批准」「拒绝」', 'bench-asks-fits': '沒有一張超出', 'bench-asks-no-input': '工作台沒有輸入框',
    'bench-answered': '按了選項和批准', 'bench-answered-said': '兩件都送到了', 'bench-answered-once': '緊接着的第二下不算數：讓出位置的時候不會連着批准下一個', 'bench-answered-stays': '卡片的次序沒有變', 'bench-answered-focus': '焦點留在那張卡',
    'bench-answer-there': '第二題要自己寫：打開它的會話', 'bench-there': '卡片開著，可以寫', 'bench-works': '進行中：有停止', 'bench-works-stop': '停止可以按', 'bench-stopped': '按了停止', 'bench-stopped-there': '這一輪停了，它的卡還在原處',
    'asking-bench': '工作台「待处理」', 'asking-bench-one': '四個問題一行', 'asking-back': '切到別的標籤再回來', 'asking-kept': '位置、所選和寫的字都在',
    'asking-four-ready': '全部答完或跳過', 'asking-held': '還有一題沒答時不能發送', 'asking-lines': '每行寫著答了什麼', 'asking-send': '主按鈕變成「发送回答」', 'asking-not-sent': '還沒有發出去',
    'asking-changed': '回到第一題改選', 'asking-was': '看得到原來選的', 'asking-change-stays': '改了仍停在這一題',
    'asking-said': '發送後：對話裡一張卡', 'asking-one-card': '四問一張卡', 'asking-said-all': '每題的回答都在', 'asking-said-options': '展開選項', 'asking-options-marked': '選過的有記號',
    'asking-several': '單獨一題多選', 'asking-several-held': '沒選時不能發送', 'asking-several-marks': '方框，再按取消', 'asking-several-narrow': '多選：400 寬、淺色、英文', 'asking-fits': '沒有東西出界', 'asking-several-said': '多選的回答', 'asking-several-lines': '一行一個',
    'asking-keys': '只用鍵盤：數字、上下、空格', 'asking-keys-on': '數字選中並到下一題', 'asking-keys-chosen': '數字在多選裡是開關', 'asking-keys-option': '↑ 到選項，空格取消',
    'asking-keys-end': '左右、Enter、Esc', 'asking-keys-back': '← 回上一題，看得到所選', 'asking-keys-enter': 'Enter 到下一題', 'asking-keys-skip': 'Esc 跳過此題', 'asking-keys-words': '寫字時數字和方向鍵是字的',
    'asking-keys-sent': 'Enter 發送', 'asking-keys-gone': '焦點回到輸入框', 'asking-keys-said': '回答在對話裡',
    'asking-beside': '正在寫字時來了問題', 'asking-beside-input': '輸入框和字都在，焦點不變', 'asking-beside-said': '寫明那些字不作為回答',
    'asking-folded': '收起', 'asking-folded-line': '一行，輸入框可用', 'asking-narrow': '四個問題：400 寬、淺色', 'asking-from-talk': '從對話裡的「待回答」回到卡片', 'asking-narrow-english': '400 寬、英文，下面有給 Agent 的話', 'asking-foot-line': '兩個按鈕在一行', 'asking-low': '矮窗口：卡片裡面滾動',
    'asking-stopped': '沒答完就停止', 'asking-once': '點選後馬上按 Enter，只走一題', 'asking-words-back': '寫了的字回到輸入框', 'asking-stopped-said': '四個都寫「未回答」',
    'asking-member': '成員的兩個問題', 'asking-member-named': '寫著是哪個成員，1 / 2', 'asking-member-row': '對話裡那一行寫「待回答」，不是「待批准」',
  },
  async run(walk) {
    await fromBench(walk);
    await alone(walk);
    await together(walk);
    await several(walk);
    await keys(walk);
    await beside(walk);
    await ofMember(walk);
  },
};
