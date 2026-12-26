/**
 * The self-test's part of what a key press means while something waits for the person: Escape answers the card that is
 * shown, a key held down is one press, a tab's number is not an answer, and the keys of an input method are its own.
 */

import { bridge } from '../bridge.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { approveAll, armed, box, pause, present, running, typeIn, until, type AreaWalk } from './kit.ts';

const waiting = (): readonly number[] => questionsIn(getState(), getState().active).map((one) => one.question);
/** A key in the input as the keyboard gives it, held until it has come as often as `times`. */
const pressed = async (key: string, times = 1, held: KeyboardEventInit = {}): Promise<void> => {
  for (let at = 0; at < times; at += 1) {
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, repeat: at > 0, ...held }));
    await pause(40);
  }
};
const ended = (): Promise<boolean> => until(() => (approveAll(), !running()), 30_000);

export const walk: AreaWalk = {
  titles: {
    'pressed-paged': '三項待批准，攤開第二項按 Esc',
    'pressed-paged-second': '拒絕的是第二項，第一項和第三項還在等',
    'pressed-held': '按住 Enter：只批准了一張',
    'pressed-held-one': '下一張還在等',
    'pressed-twice': '三項待批准，快速連按兩次 Enter',
    'pressed-twice-one': '只批准了第一項，後兩項還在等',
    'pressed-twice-no': '再快速連按兩次 Esc',
    'pressed-twice-no-one': '只拒絕了第二項，最後一項還在等',
    'pressed-twice-then': '隔一會兒按一次 Enter',
    'pressed-twice-last': '最後一項也有了回答',
    'pressed-composing': '輸入法組字時按 Esc',
    'pressed-composing-shown': '組字的字母在輸入框裡',
    'pressed-composing-kept': '兩張卡片都還在等',
    'pressed-number': '有選項的提問，按標籤的快捷鍵 2',
    'pressed-number-tab': '到了第二個標籤',
    'pressed-number-kept': '提問沒有被回答',
    'pressed-escape-held': '小窗開著，按住 Esc',
    'pressed-escape-once': '只關了小窗，這一輪還在進行',
    'pressed-back': '從小窗的關閉鍵關上：打字的位置回到輸入框',
    'pressed-back-in-box': '焦點在輸入框裡',
    'pressed-escape-two': '小窗開著，按兩下 Esc',
    'pressed-escape-layers': '第一下關了小窗，第二下停了這一輪',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);

    await actions.send('side: check');
    await until(() => waiting().length === 3 && present('.capsule .ask .cmd'), 10_000);
    const [first, second, third] = waiting();
    box()?.focus();
    document.querySelector<HTMLButtonElement>('.capsule .wait-one:nth-child(2) .wait-line')?.click();
    await until(() => present('.capsule .wait-one.on:nth-child(2)'), 2000);
    box()?.focus();
    await armed();
    await pressed('Escape');
    await until(() => waiting().length < 3, 3000);
    await step('pressed-paged', [['pressed-paged-second', () => second !== undefined && waiting().join() === [first, third].join()]]);

    // Letters are being put together: Escape drops them.
    box()?.focus();
    await bridge.call('changes.test-compose', 'bu yao', undefined);
    await pause(150);
    const composing = box()?.value === 'bu yao';
    await bridge.call('terminal.selftest-key', 'Escape', []);
    await pause(200);
    await step('pressed-composing', [['pressed-composing-shown', () => composing], ['pressed-composing-kept', () => waiting().length === 2]]);
    await bridge.call('changes.test-compose', '', undefined);
    typeIn('');
    await pause(100);

    await pressed('Enter', 4);
    await until(() => waiting().length < 2, 3000);
    await pause(300);
    await step('pressed-held', [['pressed-held-one', () => waiting().length === 1]]);
    await ended();

    // Two presses, each let go: the second comes before the card under the first one has been read.
    const twice = async (key: string): Promise<void> => (await pressed(key), await pause(80), await pressed(key), await pause(300));
    await actions.send('side: check');
    await until(() => waiting().length === 3 && present('.capsule .ask .cmd'), 10_000);
    const [, under, last] = waiting();
    box()?.focus();
    await armed();
    await twice('Enter');
    await step('pressed-twice', [['pressed-twice-one', () => waiting().join() === [under, last].join()]]);
    await armed();
    await twice('Escape');
    await step('pressed-twice-no', [['pressed-twice-no-one', () => waiting().join() === String(last)]]);
    await armed();
    await pressed('Enter');
    await until(() => waiting().length === 0, 3000);
    await step('pressed-twice-then', [['pressed-twice-last', () => waiting().length === 0]]);
    await ended();

    await actions.send('提问：两个');
    await until(() => present('.capsule.answer .ask'), 10_000);
    const its = getState().active;
    const asked = waiting();
    box()?.focus();
    await pressed('2', 1, bridge.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true });
    await pause(300);
    await step('pressed-number', [['pressed-number-tab', () => getState().active === getState().tabs[0]], ['pressed-number-kept', () => getState().questions.some((one) => one.question === asked[0])]]);
    actions.activate(its);
    for (const question of waiting()) actions.giveAnswer(question, null);
    await until(() => waiting().length === 1 && waiting()[0] !== asked[0], 5000);
    for (const question of waiting()) actions.giveAnswer(question, null);
    await until(() => !running(), 20_000);

    await actions.send('side: long work');
    await until(running, 5000);
    document.querySelector<HTMLButtonElement>('.tools [data-tool="files"]')?.click();
    await until(() => present('.panel'), 3000);
    await pressed('Escape', 6);
    await until(() => !present('.panel'), 3000);
    await pause(400);
    await step('pressed-escape-held', [['pressed-escape-once', () => running() && !present('.panel')]]);

    // Closed by its own button, which goes with it: the next words need no press into the input first.
    const files = document.querySelector<HTMLButtonElement>('.tools [data-tool="files"]');
    files?.click();
    await until(() => present('.panel'), 3000);
    const close = document.querySelector<HTMLButtonElement>('.panel-head [data-act="close"]');
    close?.focus();
    close?.click();
    await until(() => document.activeElement === box(), 2000);
    await step('pressed-back', [['pressed-back-in-box', () => close !== null && !present('.panel') && document.activeElement === box()]]);

    // The window over it first, then the turn: two presses, no third.
    await pause(700);
    files?.click();
    await until(() => present('.panel'), 3000);
    await pressed('Escape');
    // Asked of the store: what closes is drawn for a moment more.
    const closedFirst = getState().panels[getState().active] === undefined && running();
    await pause(120);
    await pressed('Escape');
    const stopped = await until(() => !running(), 5000);
    await step('pressed-escape-two', [['pressed-escape-layers', () => closedFirst && stopped]]);
    if (!stopped) actions.stop();
    await until(() => !running(), 10_000);
  },
};
