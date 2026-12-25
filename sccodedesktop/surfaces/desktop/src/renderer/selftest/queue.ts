/**
 * The self-test's part of what is said while a turn works: it stands over the input until the model reads it, says what
 * it waits for, and can be taken back into the input, with all that went with it, or be read at once.
 */

import { bridge } from '../bridge.ts';
import { reducedMotion } from '../motion.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, box, keyIn, pause, present, running, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';
import { drag, drawnFile } from './talk.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const rows = (): HTMLElement[] => all('.queue-row');
const row = (words: string): HTMLElement | undefined => rows().find((one) => one.textContent?.includes(words) === true);
const act = (one: HTMLElement | undefined, what: string): HTMLButtonElement | null => one?.querySelector<HTMLButtonElement>(`[data-act="${what}"]`) ?? null;
const stateOf = (one: HTMLElement | undefined): string => one?.querySelector('.queue-state')?.textContent ?? '';
const said = (words: string): number => all('.chat .msg.person').filter((one) => one.textContent?.includes(words) === true).length;
const afterTurn = (): void => void box()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
/** The answer of the turn at work is being written; the one before it may still be on its way onto the page. */
const writes = (): boolean => (getState().sessions[getState().active]?.running === true) && [...document.querySelectorAll('.msg.agent .md.streaming')].some((one) => one.textContent?.includes('第 1 处调用') === true);
/** Whether a menu open from the input is what is seen and pressed wherever it and the strip meet. */
const over = (menu: string): boolean => {
  const [one, strip] = [menu, '.queue'].map((what) => document.querySelector(what)!.getBoundingClientRect());
  const [left, right, top, bottom] = [Math.max(one!.left, strip!.left), Math.min(one!.right, strip!.right), Math.max(one!.top, strip!.top), Math.min(one!.bottom, strip!.bottom)];
  const shares = [0.1, 0.5, 0.9];
  return right - left > 40 && bottom - top > 20 && shares.every((x) => shares.every((y) => document.elementFromPoint(left + (right - left) * x, top + (bottom - top) * y)?.closest(menu) != null));
};
const spoken = (): number => getState().sessions[getState().active]?.spoken.length ?? 0;
/** Whether what waits for the turn's end or a step's is seen to: in view, not cut off by the row. */
const stateSeen = (one: HTMLElement | undefined): boolean => {
  const [state, line] = [one?.querySelector('.queue-state')?.getBoundingClientRect(), one?.getBoundingClientRect()];
  return state !== undefined && line !== undefined && state.top < line.bottom - 1;
};
/** The two keys of every row, whole, inside the strip and in one column. */
const keysThere = (): boolean => {
  const strip = document.querySelector('.queue')?.getBoundingClientRect();
  const boxes = rows().flatMap((one) => ['now', 'back'].map((what) => act(one, what)?.getBoundingClientRect()));
  return strip !== undefined && boxes.length > 0 && boxes.every((one) => one !== undefined && one.width > 24 && one.left >= strip.left && one.right <= strip.right) && new Set(boxes.map((one, at) => `${String(at % 2)} ${String(Math.round(one!.right))}`)).size === 2;
};
/** One piece with the input: its ground meets the input's, and stands on it. */
const onInput = (): boolean => {
  const [strip, input] = ['.queue', '.capsule'].map((one) => document.querySelector(one)?.getBoundingClientRect());
  return strip !== undefined && input !== undefined && Math.abs(strip.bottom - input.top) < 0.6 && strip.left - input.left === input.right - strip.right;
};

/** Looks at every frame until told to stop. */
function everyFrame<T>(look: () => T): () => T[] {
  const seen: T[] = [];
  let on = true;
  const next = (): void => {
    if (!on) return;
    seen.push(look());
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
  return () => ((on = false), seen);
}

const JOINS = '先看登录的重试';
const ANSWERS = '只列出前三处';
const LATER = '改完后更新 README 里的超时说明';

export const walk: AreaWalk = {
  titles: {
    'queue-one': '工作中說的一句：在輸入框頂上一行，寫明等什麼',
    'queue-one-row': '一行，沒有標題行',
    'queue-rises': '從輸入框裡升上來，不回彈',
    'queue-at-once': '要求減少動態效果時：直接在它的位置上，不移動',
    'queue-not-said': '對話裡還沒有這句話',
    'queue-step': '寫明當前步驟結束後加入',
    'queue-keys': '每一行都有「立即插入」和「撤回」，在同一列',
    'queue-on-input': '和輸入框接在一起，左右一樣寬窄',
    'queue-aligned': '輸入框和這一條裡的字、鍵都對齊',
    'queue-several': '再加兩句給本輪之後：帶圖和文件',
    'queue-order': '先被讀到的在上，標題行有數目',
    'queue-after': '寫明本輪結束後發送',
    'queue-with': '帶的圖是縮略圖，文件寫名字',
    'queue-wallpaper': '有壁紙，深色',
    'queue-wallpaper-light': '有壁紙，淺色',
    'queue-light': '淺色',
    'queue-narrow': '380 寬',
    'queue-narrow-keys': '鍵還在，狀態的字讓出位置',
    'queue-english': '380 寬，英文',
    'queue-english-wide': '英文',
    ...Object.fromEntries(([['dark', '深色'], ['light', '淺色'], ['narrow', '380 寬']] as const).flatMap(([look, how]) => ([['slash', '/ 菜單'], ['model', '模型菜單'], ['mode', '權限菜單']] as const).map(([name, what]) => [`queue-under-${name}-${look}`, `排著消息時打開${what}：${how}`]))),
    'queue-under-all': '和這一條重疊的地方全是菜單',
    'queue-folded': '收起：只剩一行',
    'queue-off': '鍵盤走到這一行：刪除顯出來，別的不動',
    'queue-off-still': '位置沒有變',
    'queue-back': '撤回：連圖和文件回到輸入框',
    'queue-back-words': '接在寫著的字後面，另起一段',
    'queue-back-files': '圖和文件都在',
    'queue-back-gone': '那一行沒有了，別的還在',
    'queue-dropped': '刪除：輸入框裡的字沒有變',
    'queue-now': '立即插入：馬上變成等待的樣子',
    'queue-now-once': '不能按第二次',
    'queue-now-stays': '回答因此斷開以後也不能再撤回或刪除',
    'queue-read': '模型讀到之後',
    'queue-read-once': '每一幀不是在這裡就是在對話裡，只有一份',
    'queue-read-gone': '這一條沒有了',
    'queue-answer': '回答寫到一半時說的',
    'queue-waits-answer': '寫明當前回答結束後加入',
    'queue-unsent': '停止以後：寫明未自動發送，鍵是發送',
    'queue-member': '成員的會話裡說的話，一樣可以撤回',
    'queue-member-row': '在輸入框頂上，兩個鍵都在，對齊',
    'queue-member-back': '回到輸入框，或已經被讀到',
    'queue-member-after': '⌘Enter 留到它這一輪之後',
    'queue-sent': '發送以後在對話裡，開始新的一輪',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await until(() => present('.capsule textarea') && !running(), 5000);
    await actions.choose('mode', 'trust');
    await pause(300);

    typeIn('side: slow command');
    keyIn('Enter');
    await until(() => present('.turn-line') && running(), 8000);
    await pause(1200);
    typeIn(JOINS);
    const rising = everyFrame(() => {
      const ground = document.querySelector('.queue-ground');
      return { at: performance.now(), top: ground?.getBoundingClientRect().top, moves: (ground?.getAnimations().length ?? 0) > 0 };
    });
    keyIn('Enter');
    await until(() => row(JOINS) !== undefined, 3000);
    await pause(400);
    const looks = rising();
    const first = looks.findIndex(({ top }) => top !== undefined);
    const tops = looks.slice(Math.max(first, 0)).flatMap(({ top }) => (top === undefined ? [] : [top]));
    // Where the first look at it came so late that most of the way was gone, only that it was on its way and never came back is seen.
    const late = first < 1 ? 0 : looks[first]!.at - looks[first - 1]!.at;
    const [slow, far] = [late > 40 && looks[first]!.moves, (tops[0] ?? 0) - (tops.at(-1) ?? 0)];
    if (far <= 8 && !reducedMotion()) console.warn(`queue: seen to rise ${far.toFixed(1)} px in ${String(tops.length)} looks, the first of them after ${late.toFixed(0)} ms, ${slow ? 'on its way' : 'at rest'}`);
    await step('queue-one', [
      // Where the computer asks for less movement it is in its place from the first look on.
      reducedMotion() ? ['queue-at-once', () => tops.length > 2 && tops.every((top) => Math.abs(top - tops[0]!) < 0.5)] : ['queue-rises', () => tops.length > 2 && tops.every((top, at) => at === 0 || top <= tops[at - 1]! + 0.5) && (far > 8 || slow)],
      ['queue-one-row', () => rows().length === 1 && !present('.queue-head')],
      ['queue-not-said', () => said(JOINS) === 0],
      ['queue-step', () => stateOf(row(JOINS)) === '当前步骤结束后加入' && stateSeen(row(JOINS))],
      ['queue-keys', keysThere],
      ['queue-on-input', onInput],
      ['queue-aligned', () => aligned('.dock')],
    ]);
    // The command is let go of for it: read by itself.
    await until(() => said(JOINS) === 1, 15_000);
    await until(() => (approveAll(), !running()), 40_000);

    typeIn('side: slow answer, slow to end');
    keyIn('Enter');
    await until(writes, 8000);
    typeIn(ANSWERS);
    keyIn('Enter');
    await until(() => row(ANSWERS) !== undefined, 3000);
    await step('queue-answer', [['queue-waits-answer', () => stateOf(row(ANSWERS)) === '当前回答结束后加入'], ['queue-not-said', () => said(ANSWERS) === 0]]);

    drag('drop', [await drawnFile('报错.png', 900, 600, '#3d6fd6', '#101a30'), new File(['x'.repeat(2048)], '超时统计.csv', { type: 'text/csv' })]);
    await until(() => all('.with-rail [role="listitem"]').length === 2, 5000);
    typeIn(LATER);
    afterTurn();
    await until(() => row(LATER) !== undefined, 5000);
    typeIn('再把重试次数改成 1');
    afterTurn();
    await until(() => rows().length === 3, 5000);
    await until(() => (row(LATER)?.querySelector<HTMLImageElement>('.queue-picture img')?.naturalWidth ?? 0) > 0, 5000);
    await step('queue-several', [
      ['queue-order', () => rows()[0] === row(ANSWERS) && rows()[1] === row(LATER) && document.querySelector('.queue-head')?.textContent?.includes('3 条排队消息') === true],
      ['queue-after', () => stateOf(row(LATER)) === '本轮结束后发送'],
      ['queue-with', () => row(LATER)?.querySelector('.queue-picture img') !== null && row(LATER)?.querySelector('.queue-name')?.textContent === '超时统计.csv'],
      ['queue-keys', keysThere],
      ['queue-on-input', onInput],
      ['queue-aligned', () => aligned('.dock')],
    ]);
    const { backDark, backLight } = getPrefs();
    const arc = { ...backDark, kind: 'drawn', id: 'arc' } as const;
    setPrefs({ backDark: arc, backLight: arc });
    await pause(700);
    await step('queue-wallpaper', [['queue-keys', keysThere], ['queue-on-input', onInput]]);
    setPrefs({ theme: 'light' });
    await pause(400);
    await step('queue-wallpaper-light', [['queue-on-input', onInput]]);
    setPrefs({ backDark, backLight });
    await pause(400);
    await step('queue-light', [['queue-aligned', () => aligned('.dock')]]);
    setPrefs({ language: 'en' });
    await pause(300);
    await step('queue-english-wide', [['queue-keys', keysThere], ['queue-aligned', () => aligned('.dock')]]);
    await sizeTo(380);
    await step('queue-english', [['queue-narrow-keys', () => keysThere() && rows().every((one) => !stateSeen(one))], ['queue-aligned', () => aligned('.dock')]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await pause(300);
    await step('queue-narrow', [['queue-narrow-keys', keysThere], ['queue-aligned', () => aligned('.dock')]]);
    await sizeTo();
    document.querySelector<HTMLButtonElement>('.queue-fold')?.click();
    await pause(250);
    await step('queue-folded', [['queue-one-row', () => rows().length === 0 && present('.queue-head')], ['queue-on-input', onInput], ['queue-aligned', () => aligned('.dock')]]);
    document.querySelector<HTMLButtonElement>('.queue-fold')?.click();
    await until(() => rows().length === 3, 2000);

    // What opens from the input lies over the strip, all across where the two meet.
    for (const [look, width, theme] of [['dark', 1000, 'dark'], ['light', 1000, 'light'], ['narrow', 380, 'dark']] as const) {
      setPrefs({ theme });
      await sizeTo(width);
      for (const [name, menu] of [['slash', '.fn'], ['model', '.pop.model'], ['mode', '.pop.mode']] as const) {
        const pick = (): void => (name === 'slash' ? typeIn(present(menu) ? '' : '/') : document.querySelector<HTMLButtonElement>(`.capsule .pick.${name}`)?.click());
        pick();
        await until(() => present(menu), 3000);
        await pause(300);
        await step(`queue-under-${name}-${look}`, [['queue-under-all', () => rows().length === 3 && over(menu)]]);
        pick();
        await until(() => !present(menu), 3000);
      }
    }
    setPrefs({ theme: 'dark' });
    await sizeTo();

    const places = (): string => rows().map((one) => [...one.children].map((its) => String(Math.round(its.getBoundingClientRect().left))).join(' ')).join('|');
    const before = places();
    act(row(LATER), 'drop')?.focus();
    await step('queue-off', [['queue-off-still', () => places() === before && getComputedStyle(act(row(LATER), 'drop')!).opacity === '1' && getComputedStyle(act(row(ANSWERS), 'drop')!).opacity === '0']]);

    typeIn('先不要提交');
    act(row(LATER), 'back')?.click();
    await until(() => row(LATER) === undefined && all('.with-rail [role="listitem"]').length === 2, 5000);
    await step('queue-back', [
      ['queue-back-words', () => box()?.value === `先不要提交\n\n${LATER}`],
      ['queue-back-files', () => all('.with-picture').length === 1 && all('.with-file').length === 1],
      ['queue-back-gone', () => rows().length === 2],
    ]);
    act(row('重试次数'), 'drop')?.click();
    await until(() => rows().length === 1, 3000);
    await step('queue-dropped', [['queue-back-gone', () => rows().length === 1 && row(ANSWERS) !== undefined], ['queue-back-words', () => box()?.value === `先不要提交\n\n${LATER}`]]);
    for (const off of all('.with-rail .off')) off.click();
    typeIn('');

    const frames = everyFrame(() => (row(ANSWERS) === undefined ? 0 : 1) + said(ANSWERS));
    act(row(ANSWERS), 'now')?.click();
    await pause(0);
    const pressed = act(row(ANSWERS), 'now')?.disabled === true && present('.queue-row .spin');
    await step('queue-now', [
      ['queue-now-once', () => pressed],
      ['queue-now-stays', () => stateOf(row(ANSWERS)) === '正在加入' && ['now', 'back', 'drop'].every((what) => act(row(ANSWERS), what)?.disabled === true)],
      ['queue-aligned', () => aligned('.dock')],
    ]);
    await until(() => said(ANSWERS) === 1, 25_000);
    await pause(400);
    const seen = frames();
    await step('queue-read', [['queue-read-once', () => seen.length > 0 && seen.every((count) => count === 1)], ['queue-read-gone', () => !present('.queue') && spoken() === 0]]);
    await until(() => (approveAll(), !running()), 40_000);

    typeIn('side: slow answer');
    keyIn('Enter');
    await until(writes, 8000);
    typeIn(LATER);
    afterTurn();
    await until(() => stateOf(rows()[0]) === '本轮结束后发送', 3000);
    actions.stop();
    await until(() => !running(), 10_000);
    await until(() => stateOf(rows()[0]) === '未自动发送', 3000);
    await step('queue-unsent', [['queue-keys', () => act(rows()[0], 'now')?.textContent === '发送'], ['queue-aligned', () => aligned('.dock')]]);
    act(rows()[0], 'now')?.click();
    await until(() => said(LATER) === 1 && !present('.queue'), 8000);
    await step('queue-sent', [['queue-read-gone', () => !present('.queue') && said(LATER) === 1]]);
    await until(() => (approveAll(), !running()), 40_000);

    // A member at work: the same, in its own session.
    const lead = getState().active;
    await actions.send('并行：四件事');
    const itsIn = (): string | undefined => getState().members[lead]?.members.find((one) => one.name === '接口' && one.working)?.session;
    await until(() => itsIn() !== undefined, 10_000);
    const member = itsIn();
    if (member !== undefined) await actions.open(member);
    await until(() => getState().active === member && present('.capsule textarea'), 5000);
    typeIn('先看刷新的请求');
    keyIn('Enter');
    const there = await until(() => row('刷新的请求') !== undefined, 3000);
    const aline = there && keysThere() && aligned('.dock');
    act(row('刷新的请求'), 'back')?.click();
    const back = await until(() => box()?.value === '先看刷新的请求' || said('刷新的请求') === 1, 5000);
    typeIn('再核对登录的请求');
    afterTurn();
    const kept = await until(() => stateOf(row('登录的请求')) === '本轮结束后发送' || said('登录的请求') === 1, 3000);
    await step('queue-member', [['queue-member-row', () => aline], ['queue-member-back', () => back], ['queue-member-after', () => kept]]);
    act(row('登录的请求'), 'drop')?.click();
    actions.activate(lead);
    await until(() => (approveAll(), !running()), 60_000);
  },
};
