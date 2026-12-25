/**
 * The self-test's part of a record that cannot be written, as on a drive that is full or gone: the conversation says so
 * and why, the words wait over the input, and both go on from there once it can be written again.
 */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { actions, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { box, keyIn, pause, present, running, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).at(-1)?.textContent ?? '';
const click = (selector: string): void => all(selector).at(-1)?.click();
/** The last thing in the conversation is the card. */
const card = (): string => all('.chat .msg').at(-1)?.querySelector('.failure')?.textContent ?? '';
const saidOnce = (text: string): number => all('.msg.person .said-words').filter((one) => one.textContent === text).length;
const ask = async (text: string): Promise<void> => {
  typeIn(text);
  await pause(60);
  keyIn('Enter');
};
const [FIRST, SLOW, MORE, OTHER, OWN] = ['看一下登录接口的超时', '等待：很慢', '重试次数也核对一下', '日志先不用看', 'node -e "setTimeout(() => console.log(\'done\'), 700)"'];

export const walk: AreaWalk = {
  titles: {
    unsaved: '會話的記錄寫不進去：對話裡一張卡，寫明是什麼、為什麼；沒發出去的話在輸入框上方',
    'unsaved-said': '寫著無法寫入和原因',
    'unsaved-words': '那句話在排隊消息裡，對話裡不重複',
    'unsaved-keys': '有「重试」，輸入框空著',
    'unsaved-aligned': '左緣和文字對齊',
    'unsaved-still': '還寫不進去時重試：話還在，只有一條',
    'unsaved-still-there': '仍是一條，原因還在',
    'unsaved-sent': '能寫了，重試：發出去了',
    'unsaved-gone': '卡片和排隊消息都沒了',
    'unsaved-once': '那句話在對話裡出現一次',
    'unsaved-back': '沒有送到，人已在寫別的：兩句都在輸入框裡',
    'unsaved-back-both': '正在寫的在前，沒送到的在後',
    'unsaved-back-caret': '光標還在正在寫的那裡',
    'unsaved-turn': '一輪正在做時寫不進去：停在那裡，寫明原因',
    'unsaved-over': '不再顯示正在運行',
    'unsaved-one-card': '只有一張卡',
    'unsaved-again': '能寫了，從那裡重試',
    'unsaved-own': '人自己運行的命令做完時寫不進去',
    'unsaved-own-ended': '重試後寫著結果，不開始一輪',
    'unsaved-member': '成員的會話同樣：補充給它的話在它的輸入框上方',
    'unsaved-member-words': '補充的話在排隊消息裡，一條',
    'unsaved-column': '並排的欄裡，記錄末尾寫著寫不進去和原因',
    'unsaved-column-why': '一行，有原因，沒有還在轉的步驟',
    'unsaved-member-sent': '能寫了，在排隊消息裡點「发送」',
    'unsaved-member-once': '那句話在對話裡出現一次，排隊消息沒了',
    'unsaved-english': '英文，窄窗口，淺色',
    'unsaved-in': '沒有超出窗口',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'trust');
    const session = getState().active;
    const shut = (now: boolean): Promise<unknown> => bridge.call('work.shut', session, now);
    const ended = (): Promise<boolean> => until(() => !running(), 30_000);
    const waits = (text: string): boolean => words('.queue-row .queue-words') === text && all('.queue-row').length === 1 && saidOnce(text) === 0;
    await shut(true);
    await ask(FIRST);
    await until(() => card() !== '' && present('.queue-row'), 5000);
    await step('unsaved', [
      ['unsaved-said', () => card().includes('会话记录无法写入') && card().includes('原因：文件或文件夹不存在。')],
      ['unsaved-words', () => waits(FIRST)],
      ['unsaved-keys', () => present('.failure [data-act="retry-turn"]') && !running() && box()?.value === ''],
      ['unsaved-aligned', () => aligned('.failure')],
    ]);
    click('.failure [data-act="retry-turn"]');
    await pause(600);
    await until(() => card() !== '' && !running(), 5000);
    await step('unsaved-still', [['unsaved-still-there', () => card() !== '' && waits(FIRST)]]);
    await sizeTo(380, 760);
    setPrefs({ language: 'en', theme: 'light' });
    await pause(400);
    await step('unsaved-english', [['unsaved-in', () => document.documentElement.scrollWidth <= innerWidth && card().includes('Reason: ')]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    await sizeTo();
    await shut(false);
    click('.failure [data-act="retry-turn"]');
    await until(running, 5000);
    await ended();
    await step('unsaved-sent', [
      ['unsaved-gone', () => !present('.failure') && !present('.queue')],
      ['unsaved-once', () => saidOnce(FIRST) === 1],
    ]);
    // Not taken at all, with other words typed meanwhile and the caret among them.
    const { send } = actions;
    Object.assign(actions, { send: async () => (await pause(300), actions.fail('消息未发送', 'connect ECONNREFUSED'), false) });
    await ask(MORE);
    typeIn(OTHER);
    box()?.setSelectionRange(2, 2);
    await until(() => present('.banner.card'), 3000);
    Object.assign(actions, { send });
    await step('unsaved-back', [
      ['unsaved-back-both', () => box()?.value === `${OTHER}\n${MORE}`],
      ['unsaved-back-caret', () => box()?.selectionStart === 2 && document.activeElement === box()],
    ]);
    actions.closeProblem();
    typeIn('');
    // In the middle of a turn.
    await ask(SLOW);
    await until(() => getState().sessions[session]?.lines.at(-1)?.kind === 'said', 5000);
    await shut(true);
    await ended();
    await until(() => card() !== '', 5000);
    await step('unsaved-turn', [
      ['unsaved-over', () => card().includes('会话记录无法写入') && !present('.turn-line')],
      ['unsaved-one-card', () => all('.failure').length === 1],
    ]);
    await shut(false);
    click('.failure [data-act="retry-turn"]');
    await until(running, 5000);
    await ended();
    await step('unsaved-again', [
      ['unsaved-gone', () => !present('.failure') && !present('.queue')],
      ['unsaved-once', () => saidOnce(SLOW) === 1],
    ]);
    // A command of the person's, over meanwhile.
    await ask(`!${OWN}`);
    await until(() => present('.own-run'), 5000);
    await shut(true);
    await until(() => card() !== '', 8000);
    const turns = (): number => getState().sessions[session]?.lines.filter((line) => line.kind === 'turn-start').length ?? 0;
    const before = turns();
    await shut(false);
    click('.failure [data-act="retry-turn"]');
    await until(() => !present('.failure'), 5000);
    await step('unsaved-own', [['unsaved-own-ended', () => words('.own-run .output code').includes('done') && turns() === before && !running()]]);
    // A member's: what the person adds to the turn it is at.
    await ask('split the work');
    await until(running, 5000);
    await ended();
    const member = getState().members[session]?.members[0]?.session ?? '';
    await actions.open(member);
    await ask(SLOW);
    await until(() => getState().sessions[member]?.lines.at(-1)?.kind === 'said', 5000);
    await ask(MORE);
    await bridge.call('work.shut', member, true);
    await ended();
    await until(() => present('.queue-row'), 5000);
    await step('unsaved-member', [
      ['unsaved-said', () => card().includes('会话记录无法写入') || words('.foot').includes('会话记录无法写入')],
      ['unsaved-member-words', () => waits(MORE)],
    ]);
    // The same seen from its lead's window, side by side.
    await sizeTo(1440, 900);
    await actions.open(session);
    click('.tools [data-tool="members"]');
    await until(() => present('.mb'), 3000);
    click('.panel [data-act="full"]');
    await until(() => present('.mc-note.bad'), 5000);
    await step('unsaved-column', [['unsaved-column-why', () => all('.mc-note.bad').some((one) => one.textContent === '会话记录无法写入：文件或文件夹不存在') && !present('.mc-record .spin')]]);
    click('.panel [data-act="full"]');
    click('.tools [data-tool="members"]');
    await sizeTo();
    await actions.open(member);
    await until(() => present('.queue-row'), 3000);
    await bridge.call('work.shut', member, false);
    click('.queue-row [data-act="now"]');
    await until(running, 5000);
    await ended();
    await step('unsaved-member-sent', [['unsaved-member-once', () => saidOnce(MORE) === 1 && !present('.queue')]]);
  },
};
