/** One area of the self-test: the workbench's stage, with several sessions at work at once. */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { aligned, inOtherFonts, onlySeen } from './aligned.ts';
import { clearOfSystem, comesBack, drawnOn, pause, present, sizeTo, until, whole, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((one) => one.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const card = (session: string): string => `.st-card[data-node="${session}"]`;
const named = (session: string): string => words(`${card(session)} .st-name b`);
const boxes = (selector: string): DOMRect[] => all(selector).map((one) => one.getBoundingClientRect());
/** One and the same, to a tenth of a pixel. */
const same = (numbers: readonly number[]): boolean => numbers.length > 0 && Math.max(...numbers) - Math.min(...numbers) < 0.1;
/** Where the words of something begin and end, its box aside. */
const inkOf = (part: Element): DOMRect => {
  const range = document.createRange();
  range.selectNodeContents(part);
  return range.getBoundingClientRect();
};
/** Under the stage: the rows' words begin where their heading's do, and what stands at their end ends where its key does. */
const lists = (): boolean => {
  const secs = all('.b-below .sec').filter((one) => one.querySelector(':scope > .rows .bench-row') !== null);
  return (
    secs.length >= 2 &&
    secs.every((sec) => {
      const { left } = inkOf(sec.querySelector('h3')!);
      // Not every heading has a key.
      const key = sec.querySelector('h3 .link:last-of-type');
      const end = key === null ? undefined : inkOf(key).right;
      return [...sec.querySelectorAll('.bench-row .grow')].every((one) => Math.abs(inkOf(one).left - left) < 0.6) && [...sec.querySelectorAll('.rows [role="switch"]')].every((one) => end !== undefined && Math.abs(one.getBoundingClientRect().right - end) < 0.6);
    })
  );
};
/** No word of a card stands outside it. */
const inside = (): boolean =>
  all('.st-card').every((one) => {
    const its = one.getBoundingClientRect();
    return [...one.querySelectorAll<HTMLElement>('header, .st-steps, .b-acts, footer, .st-name, .btn, .wheel')].every((part) => {
      const at = part.getBoundingClientRect();
      return at.width === 0 || (at.left >= its.left - 0.5 && at.right <= its.right + 0.5 && at.top >= its.top - 0.5 && at.bottom <= its.bottom + 0.5);
    });
  });
/** The lines are drawn; where the system's drawing process ends now and then, a moment later. */
const lit = (): Promise<boolean> => until(() => drawnOn(document.querySelector<HTMLCanvasElement>('.st-in > canvas')), 3000);

export const walk: AreaWalk = {
  titles: {
    'stage-all': '工作台：幾個會話同時在做，一個一張卡', 'all-there': '在做的、等批准的、後台命令、目標、有成員的都在，一個不少', 'all-order': '先開始的在前', 'all-count': '左邊的數字和卡對得上', 'all-heads': '每張卡：名字、項目和時間、最近的步驟',
    'all-goal': '目標：輪次和累計 token', 'all-behind': '只有後台命令的：寫着在運行多久，沒有零', 'all-asks': '等批准的就在卡裡回答，命令看得完整', 'all-level': '並排時每張一樣高，標題、步驟、底行都在同一條線', 'all-inside': '沒有一個字伸出卡外', 'all-lines': '線畫到了每一張', 'lines-back': '繪圖中斷時畫布不顯示，恢復後線重新畫上', 'all-whole': '名字和鍵沒有被別的蓋住', 'all-in-line': '沒有差一點點沒對上的', 'all-fonts': '換成別的系統的字體高度，也沒有', 'all-measured': '只給讀屏的字不算在內',
    'stage-look': '按一張卡：看它裡面', 'look-its': '裡面是那個會話', 'look-others': '其他的在上面，等批准的標出來', 'look-back': '按「全部会话」回到全部', 'look-stays': '別的會話開始了新一步，看着的不變', 'stage-keys': '用鍵盤進出一個會話', 'keys-in': '進去以後焦點在裡面，不落在空處', 'keys-back': '回來以後焦點在原來那張卡', 'stage-archived': '還在做的時候歸檔', 'archived-there': '做完之前一直在台上',
    'stage-over': '一個做完了', 'over-stays': '它還在原來的位置，寫着做成了什麼', 'over-others': '其他的沒有動位置',
    'stage-light': '淺色、英文', 'stage-1000': '1000 寬：一行一個，列對齊', 'rows-columns': '名字、步驟、進度、token 各在一條線', 'stage-520': '520 寬', 'stage-wide': '1440 寬',
    'stage-answer': '在卡裡批准或拒絕', 'answer-under': '鍵自己挪到指針下面時按到的，不算', 'answer-there': '按了之後那張卡不再等', 'stage-still': '減少動態：沒有東西自己動，數字照樣更新', 'still-counts': '數字還在變',
    'stage-beside': '並排時等回答的卡', 'beside-flat': '這時候是並排的', 'beside-level': '底行都在同一條線，等回答的也是', 'beside-words': '每個選項的字都看得完整', 'beside-lists': '下面的列表：每行的字和標題同一條左邊，開關和標題右邊的鍵同一條右邊',
    'stage-within': '看其中一個', 'within-in': '進去了', 'within-row': '上面那一行和剛才一樣高，標題沒有挪', 'within-keys': '「全部会话」和其他會話的鍵同一條上邊',
    'stage-none': '都結束了', 'none-last': '最近的那一個還在，寫着結果', 'stage-goes-on': '標籤已經關掉的會話，在工作台上繼續', 'goes-on-works': '它又在運行', 'goes-on-no-tab': '沒有多出標籤，還在工作台',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    const begin = async (text: string, mode: 'trust' | 'ask'): Promise<string> => {
      await actions.newSession(bridge.selftestProject);
      await until(() => getState().active !== BENCH);
      const session = getState().active;
      await actions.choose('mode', mode);
      await actions.send(text);
      await until(() => getState().sessions[session]?.running === true || getState().questions.some((one) => one.session === session), 8000);
      return session;
    };
    const steps = await begin('stage: steps 核对三处配置说明', 'trust');
    const behind = await begin('stage: behind 每分钟同步一次文档', 'trust');
    await until(() => getState().sessions[behind]?.running === false, 8000);
    const crew = await begin('并行：四件事', 'trust');
    const asks = await begin('stage: asks 发布桌面端的预览版', 'ask');
    await until(() => getState().questions.some((one) => one.session === asks), 8000);
    await actions.newSession(bridge.selftestProject);
    const goal = getState().active;
    await actions.choose('mode', 'trust');
    await actions.setGoal('舞台目标：把构建告警清零', { turns: 40 });
    await until(() => getState().sessions[goal]?.running === true, 8000);
    const mine = [steps, crew, asks, goal, behind];
    await sizeTo(1440, 900);
    actions.activate(BENCH);
    // One left open by another area lies over the workbench.
    closeSmallWindow();
    await until(() => mine.every((one) => present(card(one))) && present(`${card(steps)} .st-steps li`), 10_000);
    await pause(900);
    const places = (): string[] => all('.st-nodes > .st-card').map((one) => one.dataset['node'] ?? '');
    const flat = (): boolean => document.querySelector<HTMLElement>('.st-in')?.dataset['way'] !== 'down';
    const linesBack = await comesBack('.st-in > canvas');
    const lines = await lit();
    await step('stage-all', [
      ['all-there', () => mine.every((one) => present(card(one)))],
      ['all-order', () => places().indexOf(steps) < places().indexOf(crew) && places().indexOf(crew) < places().indexOf(asks)],
      ['all-count', () => words('.st-what > b').replace(/\D/g, '') === String(places().length)],
      ['all-heads', () => mine.every((one) => named(one) !== '' && /\d/.test(words(`${card(one)} .st-name small`))) && all(`${card(steps)} .st-steps li`).length >= 1],
      ['all-goal', () => /1\/40/.test(words(`${card(goal)} footer`)) && present(`${card(goal)} .wheel`)],
      ['all-behind', () => /后台命令/.test(words(`${card(behind)} footer`)) && !present(`${card(behind)} .wheel`) && !present(`${card(behind)} [data-act="stop"]`)],
      ['all-asks', () => present(`${card(asks)} .b-acts .btn`) && words(card(asks)).includes('--no-git-checks')],
      ['all-level', () => !flat() || (same(boxes('.st-card').map((one) => one.top)) && same(boxes('.st-card').map((one) => one.height)) && same(boxes('.st-card .st-name > b').map((one) => one.top)) && same(boxes('.st-card footer').map((one) => one.top)))],
      ['all-inside', inside],
      ['all-lines', () => lines],
      ['lines-back', () => linesBack],
      ['all-whole', () => whole('.b-above') && clearOfSystem('.b-over')],
      ['all-in-line', () => aligned('.b-above')],
    ]);

    const title = named(steps);
    // Pressed on one of its steps, which is no key: it opens all the same.
    click(`${card(steps)} .st-steps li`);
    const pressed = await until(() => present('.st-in:not([data-all])') && present('.b-back'), 3000);
    await pause(400);
    const its = (): string => words('.st-what');
    const looked = its();
    await step('stage-look', [
      ['look-its', () => pressed && its().includes(title)],
      ['look-others', () => all('.b-others > li[data-of]').length >= 3 && present(`.b-others > [data-of="${asks}"][data-waits]`)],
      ['look-stays', () => present('.st-in:not([data-all])') && its().slice(0, 4) === looked.slice(0, 4)],
      ['all-in-line', () => aligned('.b-above')],
    ]);
    // The keys go where the press led: into the session, and back to the card it was opened from.
    const keysOn = (): Element | null => document.activeElement;
    document.querySelector<HTMLElement>('.b-back')!.focus();
    click('.b-back');
    const back = await until(() => present('.st-in[data-all]'), 3000);
    await pause(300);
    const returned = keysOn()?.closest('.st-card')?.getAttribute('data-node') === steps;
    document.querySelector<HTMLElement>(`${card(steps)} [data-act="look"]`)!.focus();
    click(`${card(steps)} [data-act="look"]`);
    await until(() => present('.b-back'), 3000);
    await pause(200);
    const entered = keysOn() !== document.body && keysOn()?.closest('.b-above') != null;
    await step('stage-keys', [['keys-in', () => entered], ['keys-back', () => returned]]);
    // Archived while it works: it is on the stage until that is over.
    await actions.ask({ kind: 'keep-session', session: steps, archived: true });
    click('.b-back');
    await until(() => present('.st-in[data-all]'), 3000);
    await pause(300);
    const held = present(card(steps));
    await step('stage-archived', [['archived-there', () => held]]);
    await actions.ask({ kind: 'keep-session', session: steps, archived: false });
    await pause(200);

    setPrefs({ theme: 'light', language: 'en' });
    await pause(400);
    await step('stage-light', [['look-back', () => back], ['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    const columns = (): boolean => {
      const full = '.st-card:not([data-slim]) >';
      return flat() || (same(boxes(`${full} .st-full > header .st-name b`).map((one) => one.left)) && same(boxes(`${full} .st-full > :is(.st-steps, .st-asked, .st-word)`).map((one) => Math.round(one.left))) && same(boxes(`${full} .st-full > footer`).map((one) => one.right)) && same(boxes('.st-card .st-full > footer .wheel').map((one) => one.right)));
    };
    for (const [name, width, height] of [['stage-1000', 1000, 860], ['stage-520', 520, 800]] as const) {
      await sizeTo(width, height);
      await pause(400);
      const there = await lit();
      await step(name, [['rows-columns', columns], ['all-inside', inside], ['all-lines', () => there], ['all-whole', () => whole('.b-above')], ['all-in-line', () => aligned('.b-above')]]);
    }
    await sizeTo(1440, 900);

    // One that is short: it comes beside the others, ends there, and keeps its place.
    const before = places();
    const short = await actions.newSession(bridge.selftestProject, undefined, true);
    await actions.choose('mode', 'trust', short!);
    await actions.send('stage: short 核对说明', [], short!);
    await until(() => present(`${card(short!)}[data-slim]`), 12_000);
    await pause(700);
    await step('stage-over', [
      ['over-stays', () => places().at(-1) === short && words(`${card(short!)} .st-said`).includes('三处说明已核对')],
      ['over-others', () => before.every((one, n) => places()[n] === one)],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
    ]);

    await pause(500);
    // A card that makes room brings its key under a pointer that stands still: a press at that moment was meant for another.
    const key = document.querySelector<HTMLElement>(`${card(asks)} .b-acts .btn:not(.primary)`)!;
    const { left, top } = key.getBoundingClientRect();
    const spot = { bubbles: true, clientX: left + 8, clientY: top + 8 };
    document.querySelector('.st-top')!.dispatchEvent(new PointerEvent('pointermove', spot));
    key.dispatchEvent(new PointerEvent('pointerover', spot));
    key.click();
    await pause(300);
    const kept = getState().questions.some((one) => one.session === asks);
    await pause(400);
    click(`${card(asks)} .b-acts .btn:not(.primary)`);
    const answered = await until(() => !present(`${card(asks)} .b-acts`), 6000);
    await step('stage-answer', [['answer-under', () => kept], ['answer-there', () => answered]]);

    setPrefs({ still: true });
    await pause(200);
    const sum = (): string => words('.st-sum .sr') || words('.st-sum');
    const had = sum();
    const goes = await until(() => sum() !== had, 6000);
    await step('stage-still', [['still-counts', () => goes], ['all-inside', inside]]);
    setPrefs({ still: false });

    // One after the other they are stopped; the workbench opened again begins with what goes on.
    // So are those that other areas left waiting.
    const waits = [...new Set(getState().questions.map((one) => one.session))];
    for (const one of [goal, crew, steps, ...waits]) await actions.stop(one);
    await until(() => [goal, crew, steps].every((one) => getState().sessions[one]?.running !== true) && !getState().questions.some((one) => waits.includes(one.session)), 10_000);
    // Few enough to stand beside each other, one of them with answers to choose from.
    const which = await begin('stage: which 导出订单', 'ask');
    await until(() => getState().questions.some((one) => one.session === which), 8000);
    actions.activate(BENCH);
    await until(() => present(`${card(which)} [data-act="option"]`), 8000);
    await pause(900);
    const besideFonts = await inOtherFonts(() => aligned('.b-above'));
    await step('stage-beside', [
      ['beside-flat', flat],
      ['beside-level', () => boxes('.st-full > footer').length >= 2 && same(boxes('.st-full > footer').map((one) => one.top)) && same(boxes('.st-full > footer').map((one) => one.bottom))],
      ['beside-lists', lists],
      ['beside-words', () => all(`${card(which)} .st-keys .ell`).length === 3 && all(`${card(which)} .st-keys .ell`).every((one) => one.scrollWidth <= one.clientWidth)],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
      ['all-fonts', () => besideFonts],
      ['all-measured', onlySeen],
    ]);
    // Looked into: its heading beside the key back, and the others at the end of that row.
    const over = (): number => document.querySelector('.b-over')!.getBoundingClientRect().height;
    const [high, head] = [over(), inkOf(document.querySelector('.b-over > h3')!).top];
    click(`${card(which)} [data-act="look"]`);
    const within = await until(() => present('.b-back'), 3000);
    await pause(400);
    const withinFonts = await inOtherFonts(() => aligned('.b-above'));
    await step('stage-within', [
      ['within-in', () => within],
      ['within-row', () => Math.abs(over() - high) < 0.1 && Math.abs(inkOf(document.querySelector('.b-over > h3')!).top - head) <= 1.1],
      ['within-keys', () => same(boxes('.b-over .b-back, .b-others button').map((one) => one.top))],
      ['all-in-line', () => aligned('.b-above')],
      ['all-fonts', () => withinFonts],
    ]);
    // Stopped, its tab closed and the service done with it, it goes on from here all the same: no tab comes back for it.
    await actions.stop(which);
    actions.close(which);
    for (let left = 50; left > 0 && !('error' in (await actions.ask({ kind: 'goal', session: which }))); left -= 1) await pause(100);
    const tabs = getState().tabs.join();
    await until(() => present('.st-foot [data-act="go-on"]:not(:disabled)'), 8000);
    click('.st-foot [data-act="go-on"]');
    const goesOn = await until(() => getState().summaries.find((one) => one.id === which)?.running === true, 8000);
    await pause(300);
    await step('stage-goes-on', [['goes-on-works', () => goesOn && getState().problem === undefined], ['goes-on-no-tab', () => getState().active === BENCH && getState().tabs.join() === tabs]]);
    click('.b-back');
    await until(() => present('.st-in[data-all]'), 3000);
    await actions.stop(which);
    await sizeTo(...was);
    actions.activate(steps);
    await pause(200);
    actions.activate(BENCH);
    await pause(800);
    await step('stage-none', [['none-last', () => present('.st-box')], ['all-in-line', () => aligned('.b-above')]]);
  },
};
