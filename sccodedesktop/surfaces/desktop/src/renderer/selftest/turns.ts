/** The self-test's walk through turning back: the turns as one line, its end moved with the keys, by dragging and by a row's key. */

import { bridge } from '../bridge.ts';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { wallState } from '../settings/wall.ts';
import { actions, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, pause, present, running, sizeTo, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();

/** Lines each turn writes: two runs of words only, one turn that stands out. */
const TURNS: readonly (readonly [lines: number, asked: string])[] = [
  [12, '看一下刷新令牌的请求为什么会一直等待'], [0, '这个项目怎么运行？'], [0, '超时一般设多少合适'], [0, '重试会不会放大上游的压力'], [0, '先说一下打算怎么改'],
  [40, '给刷新令牌加 5 秒超时，超时后重试一次'], [6, '超时时间放进配置里'], [140, '补上测试，超时、重试和失败都要有'], [0, '跑一遍测试'],
  [600, '把请求的公共部分抽到一个模块，其他接口也改过来，注意不要改动对外的类型'], [18, '日志里写明是第几次重试'], [0, '还有哪里用到了旧的写法'], [0, '文档要不要改'], [0, '好，先不改文档'],
  [9, '错误信息改成中文'], [75, '加一个限制同时请求数的开关'], [0, '默认是开还是关？'], [3, '默认关'],
];
const cutAt = (): number => Number(document.querySelector('.turns-knob')?.getAttribute('aria-valuenow'));
const key = (name: string): void => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
const whole = (selector: string): boolean => {
  const [one, box] = [document.querySelector(selector)?.getBoundingClientRect(), document.querySelector('.turns-list')?.getBoundingClientRect()];
  return one !== undefined && box !== undefined && one.top >= box.top - 0.5 && one.bottom <= box.bottom + 0.5;
};
const turnOf = (row: HTMLElement): string => row.querySelector('.n')?.textContent ?? '';
/** Every file that would change is in view under the line, without scrolling. */
const inUndo = (): boolean => ((box) => box !== null && box.scrollHeight <= box.clientHeight + 1)(document.querySelector('.undo-goes'));
const settled = (): Promise<boolean> => until(() => present('.undo-preview:not(.waiting)'), 8000);
/** Nothing in the window is wider than its place. */
const fits = (): boolean => all('.panel .turns, .panel .turns-list, .panel .undo-goes, .panel .undo-files').every((one) => one.scrollWidth <= one.clientWidth + 1);
const onLine = ['level-lines', (): boolean => aligned('.panel')] as const;

export const walk: AreaWalk = {
  titles: {
    'turns-line': '十八輪一條線，打開時在末端：改得多的粗，沒改文件的幾輪合成一段', 'level-lines': '名字、數字、鍵都在線上', 'line-pieces': '兩段合起來的，各寫第幾到第幾輪', 'line-weights': '改了六百行的那兩輪最粗，沒改的是細線', 'line-open': '末端在眼前，寫「现在」', 'line-still': '沒有動畫在跑',
    'turns-keys': '按三次 ↑：下面三輪變淡，底下列出每個文件會怎樣', 'keys-at': '走了三步，光標還在末端上', 'keys-goes': '三輪是要走的', 'keys-sums': '寫明還原、刪除幾個', 'keys-nothing': '什麼都還沒做',
    'turns-esc': 'Esc：回到現在，窗口還開着', 'esc-back': '沒有要走的，也沒有清單',
    'turns-dragged': '把末端拖到第六輪前面', 'dragged-at': '停在那裡，第六輪起都要走',
    'turns-keys-stay': '新的一輪開始時，按鍵留在人用的地方', 'stay-writing': '在輸入框裡打字，焦點不被末端拿走', 'stay-nowhere': '點過別處，末端也不拿回來', 'stay-knob': '正在末端上的，跟着末端走',
    'turns-held': '按着末端時關掉窗口再鬆手：下次打開還在末端', 'held-none': '沒有要走的，也沒有清單',
    'turns-opened': '按下合起來的一段：逐輪顯示', 'opened-rows': '四輪各一行',
    'turns-key': '按一輪行尾的「回到这一轮之前」', 'key-at': '末端到了那一輪前面', 'key-seen': '末端和清單同時看得見',
    'turns-done': '撤銷之後：走掉的一段掛在旁邊，可以恢復', 'done-aside': '寫明是哪幾輪',
    'turns-back': '恢復：先列出，再做；十八輪都回來了', 'back-all': '十八輪都在',
    'turns-en': '英文、淺色', 'turns-en-key': '英文：走掉九輪會怎樣', 'turns-narrow': '400 寬', 'turns-full': '鋪滿：同一頁，只是寬', 'turns-wall': '背景上',
    'line-fits': '沒有一處超出',
  },
  async run({ step }) {
    await sizeTo(1000, 860);
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'trust');
    for (const [lines, asked] of TURNS) {
      await actions.send(`${asked}\nself-test turn: ${String(lines)}`);
      await until(running, 5000);
      await until(() => (approveAll(), !running()), 20_000);
    }
    const count = TURNS.length;
    await until(() => getState().sessions[getState().active]?.lines.some((line) => line.kind === 'snapshot' && line.edge === 'end' && line.turn === count) === true, 20_000);
    click('.tools [data-tool="turns"]');
    await until(() => present('.turns-knob') && all('.turn-row .turns-sum').length > 5, 8000);
    await pause(400);
    await step('turns-line', [
      ['line-pieces', () => all('.turn-row.still').map((one) => /\d+–\d+/.exec(one.textContent ?? '')?.[0]).join() === '2–5,12–14'],
      ['line-weights', () => all('.turn-row').filter((one) => one.querySelector('.weight[data-weight="4"]') !== null).map((one) => turnOf(one)).join() === '10,16' && all('.turn-row.none .weight').every((one) => one.dataset['weight'] === '0')],
      ['line-open', () => whole('.turns-now') && words('.turns-now b') === '现在' && cutAt() === count],
      ['line-still', () => document.querySelector('.turns')!.getAnimations({ subtree: true }).every((one) => one.playState !== 'running')],
      onLine,
    ]);

    document.querySelector<HTMLElement>('.turns-knob')?.focus();
    for (let at = 0; at < 3; at += 1) {
      key('ArrowUp');
      await pause(60);
    }
    await settled();
    await pause(200);
    const before = getState().sessions[getState().active]!.lines.length;
    await step('turns-keys', [
      ['keys-at', () => cutAt() === count - 3 && document.activeElement?.matches('.turns-knob') === true],
      ['keys-goes', () => all('.turn-row.goes').length === 3 && words('.turns-now b') === '回到这里'],
      ['keys-sums', () => /个文件/.test(words('.undo-sums')) && /还原 \d|删除 \d/.test(words('.undo-sums')) && words('.undo-preview .btn.primary').includes('第 16–18 轮')],
      ['keys-nothing', () => getState().sessions[getState().active]!.lines.length === before],
      onLine,
    ]);
    key('Escape');
    await until(() => !present('.undo-preview'), 3000);
    await step('turns-esc', [['esc-back', () => cutAt() === count && !present('.turn-row.goes') && present('.panel')]]);

    // Taken by its end and drawn up to between two turns.
    const knob = document.querySelector<HTMLElement>('.turns-knob')!;
    const at = knob.getBoundingClientRect();
    const sixth = (): DOMRect => document.querySelector('[data-from="5"]')!.getBoundingClientRect();
    const drawn = (name: string, y: number): void => void window.dispatchEvent(new PointerEvent(name, { clientX: at.left + 5, clientY: y, bubbles: true }));
    knob.dispatchEvent(new PointerEvent('pointerdown', { clientX: at.left + 5, clientY: at.top + 5, button: 0, bubbles: true, cancelable: true }));
    for (let part = 1; part <= 10; part += 1) {
      drawn('pointermove', at.top + ((sixth().top + 4 - at.top) * part) / 10);
      await pause(30);
    }
    drawn('pointerup', sixth().top + 4);
    await settled();
    await pause(200);
    await step('turns-dragged', [['dragged-at', () => cutAt() === 5 && words('.undo-preview .btn.primary').includes('第 6–18 轮')], ['key-seen', () => whole('.turns-now')], onLine]);

    click('.turn-row.still .grow');
    await until(() => all('.turn-row.still').length === 1, 3000);
    await step('turns-opened', [['opened-rows', () => [2, 3, 4, 5].every((n) => all('.turn-row .n').some((one) => one.textContent === String(n)))], onLine]);
    document.querySelector<HTMLElement>('.undo-preview .btn.quiet:not(.small[aria-pressed])')?.click();
    await until(() => !present('.undo-preview'), 3000);

    // Held while its window closes: let go of afterwards, it asks for nothing.
    const held = document.querySelector<HTMLElement>('.turns-knob')!;
    const from = held.getBoundingClientRect();
    held.dispatchEvent(new PointerEvent('pointerdown', { clientX: from.left + 5, clientY: from.top + 5, button: 0, bubbles: true, cancelable: true }));
    drawn('pointermove', from.top - 200);
    await until(() => cutAt() < count, 1000);
    click('.panel [data-act="close"]');
    await until(() => !present('.turns'), 3000);
    drawn('pointerup', from.top - 200);
    await pause(300);
    click('.tools [data-tool="turns"]');
    await until(() => present('.turns-knob'), 3000);
    await pause(400);
    await step('turns-held', [['held-none', () => cutAt() === count && !present('.undo-preview') && !present('.turn-row.goes')]]);
    click('.turn-row.still .grow');

    const row = (n: number): HTMLElement | undefined => all('.turn-row').find((one) => one.querySelector('.n')?.textContent === String(n));
    const back = async (): Promise<void> => {
      row(10)?.querySelector<HTMLElement>('[data-act="before-turn"]')?.click();
      await settled();
      await pause(200);
    };
    const seen = (): boolean => whole('.turns-now') && all('.undo-files li').length === 4 && inUndo();
    await back();
    await step('turns-key', [['key-at', () => cutAt() === 9 && document.activeElement?.matches('.turns-knob') === true], ['key-seen', seen], onLine]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => words('.panel-title') === 'Checkpoints', 5000);
    await step('turns-en', [['line-fits', fits], onLine]);
    await back();
    await step('turns-en-key', [['line-fits', fits], ['key-seen', seen], onLine]);
    setPrefs({ language: 'zh' });
    await until(() => words('.panel-title') === '回退点', 5000);
    await sizeTo(400, 820);
    await back();
    await step('turns-narrow', [['line-fits', fits], ['key-seen', seen], onLine]);
    setPrefs({ theme: 'dark', backDark: { ...NO_BACKING, kind: 'drawn', id: 'dusk' } });
    await sizeTo(1440, 900);
    await until(() => wallState.get().shown, 5000);
    await pause(300);
    await step('turns-wall', [['line-fits', fits], onLine]);
    setPrefs({ backDark: NO_BACKING });
    click('.panel [data-act="full"]');
    await until(() => present('.stage.full .turns'), 3000);
    await pause(400);
    await step('turns-full', [['line-fits', fits], onLine]);
    click('.panel [data-act="full"]');
    await sizeTo(1000, 860);

    if (!present('.undo-preview')) await back();
    click('.undo-preview .btn.primary');
    await until(() => present('.turns-aside'), 15_000);
    await pause(300);
    await step('turns-done', [['done-aside', () => words('.turns-aside').includes('第 10–18 轮') && cutAt() === 9 && !present('.undo-preview')], onLine]);
    click('.turns-aside [data-act="bring-back"]');
    await settled();
    const listed = words('.undo-preview .btn.primary').includes('恢复第 10–18 轮') && present('.undo-files li');
    click('.undo-preview .btn.primary');
    await until(() => cutAt() === count, 15_000);
    await step('turns-back', [['back-all', () => listed && cutAt() === count && !present('.turns-aside')]]);
    // The end of the line had the keys, then the person went to the conversation and writes: a turn that begins leaves them there.
    const visited = (): void => {
      const end = document.querySelector<HTMLElement>('.turns-knob');
      end?.focus();
      end?.blur();
      // A window that is not in front tells its elements nothing of it.
      if (!document.hasFocus()) end?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
    };
    const goes = async (turns: number): Promise<void> => {
      await actions.send('self-test turn: 0');
      await until(() => cutAt() === turns, 20_000);
      await until(() => !running(), 20_000);
      await pause(200);
    };
    visited();
    const writes = document.querySelector<HTMLElement>('.capsule textarea');
    writes?.focus();
    await goes(count + 1);
    const wrote = document.activeElement === writes;
    writes?.blur();
    visited();
    await goes(count + 2);
    const nowhere = document.activeElement?.matches('.turns-knob') !== true;
    document.querySelector<HTMLElement>('.turns-knob')?.focus();
    await goes(count + 3);
    await step('turns-keys-stay', [['stay-writing', () => wrote], ['stay-nowhere', () => nowhere], ['stay-knob', () => document.activeElement?.matches('.turns-knob') === true]]);
    click('.panel [data-act="close"]');
  },
};
