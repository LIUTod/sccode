/** One area of the self-test: the workbench's stage, with several sessions at work at once. */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { stopJob } from '../work.ts';
import { aligned, inOtherFonts, onlySeen } from './aligned.ts';
import * as saying from './stagesay.ts';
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

/** What the head of all the sessions says, and of whom. */
const headSays = (): string => words('.st-now .rolls-now');
const headIs = (): string | undefined => document.querySelector<HTMLElement>('.st-lead')?.dataset['state'];
const litOnes = (): string[] => all('.st-card[data-named]').map((one) => one.dataset['node'] ?? '');
/** Side by side: the names, what was said to them, the step each is at and the feet, each on one line in all the cards that have them. */
const level = (): boolean => {
  const beside = '.st-nodes > .st-card';
  // Where they come to rest: a step that has just begun is still on its way there.
  const last = all(`${beside} .st-steps`).map((one) => one.closest('.st-card')!.getBoundingClientRect().top + one.offsetTop + one.offsetHeight);
  const lines = { names: boxes(`${beside} .st-name > b`).map((one) => one.top), told: boxes(`${beside} .st-mid > .st-told`).map((one) => one.top), last, feet: boxes(`${beside} :is(.st-full > footer, .st-of)`).map((one) => one.top), ends: boxes(`${beside} :is(.st-full > footer, .st-of)`).map((one) => one.bottom) };
  const off = Object.entries(lines).filter(([, at]) => at.length > 0 && !same(at));
  for (const [name, at] of off) console.warn(`not on one line, ${name}: ${at.join(', ')}`);
  return off.length === 0 && lines.names.length > 1;
};
/** Every file a step names is told by all of its name. */
const filesWhole = (): boolean => all('.st-path > :last-child').length > 0 && all('.st-path > :last-child').every((one) => one.scrollWidth <= one.clientWidth);

export const walk: AreaWalk = {
  titles: {
    ...saying.titles,
    'stage-head': '頂部的框：此刻最該看的一件', 'head-asks': '有等批准的，寫著等得最久的那個會話和等了多久', 'head-places': '項目數在左邊標題下面', 'stage-goes': '按頂部的框', 'head-goes': '按框：到那張卡片，焦點在它上面', 'head-stays': '還在全部會話，沒有打開它',
    'cards-said': '每個會話寫著人最後說的那句', 'cards-ends': '做完的步驟右邊有結果，正在做的數秒',
    'stage-head-steps': '沒有等批准的：寫最新開始的一步', 'head-named': '寫著的那個會話，只有它的線亮著', 'head-calm': '幾步連著開始，每句至少停 1.6 秒', 'head-moves': '一步一步跟著換',
    'stage-few': '並排，其中一個已結束', 'few-level': '標題、說的話、最下面的一步、底行，各在同一條線', 'few-files': '每個文件名都寫得完整',
    'stage-thin': '並排，卡片窄', 'thin-folders': '先收起文件夾，文件名完整', 'thin-times': '只留正在做的用時',
    'stage-asks': '並排，有一張等批准', 'asks-whole': '命令和後果整個看得見，不用滾動，每張一起長高',
    'stage-head-over': '全部結束', 'head-over': '寫「全部结束」和最長的用時，沒有可去的卡片',
    'stage-all': '工作台：幾個會話同時在做，一個一張卡', 'all-there': '在做的、等批准的、後台命令、目標、有成員的都在，一個不少', 'all-order': '先開始的在前', 'all-count': '左邊的數字和卡對得上', 'all-heads': '每張卡：名字、項目和時間、最近的步驟',
    'all-goal': '目標：輪次和累計 token', 'all-behind': '只有後台命令的：寫着在運行多久，沒有零', 'all-asks': '等批准的就在卡裡回答，命令看得完整', 'all-level': '並排時每張一樣高，標題、步驟、底行都在同一條線', 'all-inside': '沒有一個字伸出卡外', 'all-lines': '線畫到了每一張', 'lines-back': '繪圖中斷時畫布不顯示，恢復後線重新畫上', 'all-whole': '名字和鍵沒有被別的蓋住', 'all-in-line': '沒有差一點點沒對上的', 'all-fonts': '換成別的系統的字體高度，也沒有', 'all-measured': '只給讀屏的字不算在內',
    'stage-look': '按一張卡：看它裡面', 'look-its': '裡面是那個會話', 'look-others': '其他的在上面，等批准的標出來', 'look-back': '按「全部会话」回到全部', 'look-stays': '別的會話開始了新一步，看着的不變', 'stage-keys': '用鍵盤進出一個會話', 'keys-in': '進去以後焦點在裡面，不落在空處', 'keys-back': '回來以後焦點在原來那張卡', 'stage-archived': '還在做的時候歸檔', 'archived-there': '做完之前一直在台上',
    'stage-over': '一個做完了', 'over-stays': '它還在原來的位置，寫着做成了什麼', 'over-others': '其他的沒有動位置',
    'stage-light': '淺色、英文', 'light-asked': '要批准的命令和它的後果整個看得見', 'light-keys': '「发送指令」不壓着別的字', 'stage-1000': '1000 寬：一行一個，列對齊', 'rows-columns': '名字、步驟、進度、token 各在一條線', 'stage-520': '520 寬', 'stage-wide': '1440 寬',
    'stage-answer': '在卡裡批准或拒絕', 'answer-under': '鍵自己挪到指針下面時按到的，不算', 'answer-there': '按了之後那張卡不再等', 'stage-still': '減少動態：沒有東西自己動，數字照樣更新', 'still-counts': '數字還在變',
    'stage-beside': '並排時等回答的卡', 'beside-flat': '這時候是並排的', 'beside-level': '底行都在同一條線，等回答的也是', 'beside-words': '每個選項的字都看得完整', 'beside-lists': '下面的列表：每行的字和標題同一條左邊，開關和標題右邊的鍵同一條右邊',
    'stage-within': '看其中一個', 'within-in': '進去了', 'within-row': '上面那一行和剛才一樣高，標題沒有挪', 'within-keys': '「全部会话」和其他會話的鍵同一條上邊',
    'stage-crews': '三個會話各有十個成員', 'crews-cards': '一個會話還是一張卡，列出成員在做的，還沒輪到的寫排隊', 'crews-told': '寫著一共幾個成員，看得完整', 'stage-crews-rows': '再多兩個會話，改成一行一個', 'crews-rows': '每行最多寫一個成員', 'stage-crews-within': '按其中一個', 'crews-ten': '十個成員都列著',
    'stage-none': '都結束了', 'none-last': '最近的那一個還在，寫着結果', 'stage-goes-on': '標籤已經關掉的會話，在工作台上繼續', 'goes-on-works': '它又在運行', 'goes-on-no-tab': '沒有多出標籤，還在工作台',
  },
  async run(walking) {
    const { step } = walking;
    await saying.walk(walking);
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

    // Of those that wait, also from other areas, the one asked first.
    const longest = getState().questions.toSorted((a, b) => a.question - b.question).find((one) => places().includes(one.session))!.session;
    const asksFirst = await until(() => headIs() === 'waiting' && headSays().startsWith('待批准') && headSays().endsWith(named(longest)) && /\d/.test(words('.st-took')), 4000);
    // The sessions read and run by turns: only a read ends with a number of lines.
    const counted = await until(() => /^\d+ 行$/m.test(all('.st-got:not([data-now])').map((one) => one.textContent).join('\n')), 4000);
    await step('stage-head', [
      ['head-asks', () => asksFirst],
      ['head-places', () => /^[1-9]\d* 个项目$/.test(words('.st-sifts > span')) && !words('.st-lead').includes('个项目')],
      ['cards-said', () => words(`${card(steps)} .st-mid > .st-told`) === 'stage: steps 核对三处配置说明' && words(`${card(asks)} .st-told`).startsWith('stage: asks')],
      ['cards-ends', () => counted],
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
    await step('stage-light', [['look-back', () => back], ['all-inside', inside], ['light-asked', () => all('.st-asked').length > 0 && all('.st-asked').every((one) => one.scrollHeight <= one.clientHeight + 1)], ['light-keys', saying.keysApart], ['all-in-line', () => aligned('.b-above')]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    const columns = (): boolean => {
      const full = '.st-card:not([data-slim]) >';
      return flat() || (same(boxes(`${full} .st-full > header .st-name b`).map((one) => one.left)) && same(boxes(`${full} .st-full > :is(.st-mid, .st-asked)`).map((one) => Math.round(one.left))) && same(boxes(`${full} .st-full > footer`).map((one) => one.right)) && same(boxes('.st-card .st-full > footer .wheel').map((one) => one.right)));
    };
    for (const [name, width, height] of [['stage-1000', 1000, 860], ['stage-520', 520, 800]] as const) {
      await sizeTo(width, height);
      await pause(400);
      if (name === 'stage-520') {
        document.querySelector('.st-nodes')!.lastElementChild!.scrollIntoView({ block: 'end' });
        document.querySelector<HTMLElement>('.st-lead > button')!.focus();
        click('.st-lead > button');
        await pause(100);
        const to = document.querySelector<HTMLElement>(card(longest))!.getBoundingClientRect();
        const [there, on] = [to.top >= 0 && to.top < window.innerHeight, document.activeElement?.closest('.st-card')?.getAttribute('data-node')];
        await step('stage-goes', [['head-goes', () => there && on === longest], ['head-stays', () => present('.st-in[data-all]') && getState().active === BENCH]]);
      }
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

    // Nothing waits any more, here or from other areas: the head goes on with the steps.
    for (const one of new Set(getState().questions.map((its) => its.session))) await actions.stop(one);
    await actions.stop(crew);
    await until(() => headIs() === 'busy', 6000);
    const heard: { readonly at: number; readonly says: string; readonly named: string; readonly right: boolean }[] = [];
    for (const end = performance.now() + 9000; performance.now() < end; await pause(30)) {
      const says = headSays();
      const [one, ...others] = litOnes();
      if (says !== heard.at(-1)?.says) heard.push({ at: performance.now(), says, named: one ?? '', right: one !== undefined && others.length === 0 && says.startsWith(named(one)) });
    }
    await step('stage-head-steps', [
      ['head-moves', () => heard.length >= 3],
      ['head-calm', () => heard.slice(2).every((one, n) => one.at - heard[n + 1]!.at > 1500)],
      ['head-named', () => heard.every((one) => one.right)],
    ]);

    // Fewer of them stand side by side, one of them over.
    actions.activate(steps);
    await pause(200);
    actions.activate(BENCH);
    await until(() => present(card(steps)) && present(card(goal)), 6000);
    const ends = (await actions.newSession(bridge.selftestProject, undefined, true))!;
    await actions.choose('mode', 'trust', ends);
    await actions.send('stage: short 核对说明并写入记录', [], ends);
    await until(() => present(`${card(ends)}[data-slim] .st-said`) && flat(), 12_000);
    await pause(900);
    await until(() => /docs\/build/.test(words(`${card(steps)} .st-steps`)), 6000);
    await step('stage-few', [['beside-flat', flat], ['few-level', level], ['few-files', filesWhole], ['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    const widest = (): number => Math.max(...boxes('.st-card:not([data-slim])').map((one) => one.width));
    for (let width = 1400; width > 700 && flat() && widest() >= 249; width -= 40) await sizeTo(width, 900);
    await pause(700);
    await until(() => /docs\/build/.test(words(`${card(steps)} .st-steps`)), 6000);
    await step('stage-thin', [
      ['beside-flat', flat],
      ['thin-folders', () => filesWhole() && all('.st-path > :first-child:not(:last-child)').every((one) => one.getClientRects().length === 0)],
      ['thin-times', () => all('.st-got:not([data-now])').every((one) => one.getClientRects().length === 0)],
      ['few-level', level],
      ['all-inside', inside],
    ]);
    // One more asks for leave, in more lines than the cards had room for.
    setPrefs({ language: 'en' });
    await sizeTo(1440, 900);
    const leave = await begin('stage: asks 发布预览版', 'ask');
    actions.activate(BENCH);
    await until(() => present(`${card(leave)} [data-act="yes"]`), 8000);
    const asked = (): HTMLElement[] => all(`${card(leave)} :is(.st-asked, .st-asked .cmd)`);
    for (let width = 1400; width > 700 && flat() && (asked()[1]?.scrollHeight ?? 0) < 70; width -= 40) await sizeTo(width, 900);
    await pause(700);
    await step('stage-asks', [
      ['beside-flat', flat],
      ['asks-whole', () => asked().length === 2 && asked()[1]!.scrollHeight >= 70 && asked().every((one) => one.scrollHeight <= one.clientHeight + 1)],
      ['beside-level', () => same(boxes('.st-full > footer').map((one) => one.top)) && same(boxes('.st-card').map((one) => one.height))],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
    ]);
    setPrefs({ language: 'zh' });
    await sizeTo(1440, 900);
    // All of them end, what goes on of other areas too, and a goal that waits for the person.
    for (const one of getState().summaries.filter((its) => its.goal !== undefined)) await actions.goalState('ended', one.id);
    for (const one of getState().summaries.filter((its) => its.running === true)) await actions.stop(one.id);
    const jobs = await actions.ask({ kind: 'jobs' });
    if ('jobs' in jobs) for (const job of jobs.jobs.filter((its) => its.ended === undefined)) await stopJob(job);
    const allOver = await until(() => headIs() === 'over' && headSays() === '全部结束', 10_000);
    await pause(700);
    await step('stage-head-over', [
      ['head-over', () => allOver && /^\d+:\d\d$/.test(words('.st-took')) && present('.st-lead > button[aria-disabled="true"]') && litOnes().length === 0],
      ['few-level', level],
      ['all-in-line', () => aligned('.b-above')],
    ]);
    const again = await begin('stage: steps 再核对一遍', 'trust');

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
    // What went wrong before, elsewhere in the window, may still be told.
    const { problem } = getState();
    click('.st-foot [data-act="go-on"]');
    const goesOn = await until(() => getState().summaries.find((one) => one.id === which)?.running === true, 8000);
    await pause(300);
    await step('stage-goes-on', [['goes-on-works', () => goesOn && getState().problem === problem], ['goes-on-no-tab', () => getState().active === BENCH && getState().tabs.join() === tabs]]);
    click('.b-back');
    await until(() => present('.st-in[data-all]'), 3000);
    await actions.stop(which);
    await actions.stop(again);
    await sizeTo(...was);
    actions.activate(steps);
    await pause(200);
    actions.activate(BENCH);
    await pause(800);
    await step('stage-none', [['none-last', () => present('.st-box')], ['all-in-line', () => aligned('.b-above')]]);

    // Each with ten members at work: still a card each, and the ten of them one press away.
    await sizeTo(1440, 900);
    const crews: string[] = [];
    for (const what of ['升级依赖', '核对文案', '整理测试']) crews.push(await begin(`stage: crew ${what}`, 'trust'));
    actions.activate(BENCH);
    // As many are at work as this computer has room for: those of the first come first, and the others say that they wait.
    const goesOnIn = (one: string): boolean => all(`${card(one)} .st-steps li`).length > 0 || /^(10 个成员排队中|等待 10 个成员)$/.test(words(`${card(one)} .st-word`));
    const tens = await until(() => crews.every((one) => /10 个成员/.test(words(`${card(one)} .st-far`)) && goesOnIn(one)) && all('.st-card .st-steps li').length >= 2, 20_000);
    await pause(900);
    /** What is seen of the foot is whole. */
    const told = (one: string): boolean => {
      const line = document.querySelector(`${card(one)} .st-far`)!;
      const [crew] = line.children as unknown as HTMLElement[];
      return crew?.textContent === '10 个成员' && ([...line.children] as HTMLElement[]).every((its) => its.scrollWidth <= its.clientWidth) && crew.getBoundingClientRect().bottom <= line.getBoundingClientRect().bottom + 1;
    };
    await step('stage-crews', [['crews-cards', () => tens && crews.every((one) => all(card(one)).length === 1 && goesOnIn(one))], ['crews-told', () => crews.every(told)], ['beside-flat', flat], ['few-level', level], ['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    await sizeTo(...was);
    const more = [await begin('stage: steps 核对三处配置说明', 'trust'), await begin('stage: steps 整理发布说明', 'trust')];
    actions.activate(BENCH);
    await until(() => more.every((one) => present(`${card(one)} .st-steps li`)) && !flat(), 8000);
    await pause(900);
    await step('stage-crews-rows', [['crews-rows', () => !flat() && crews.every((one) => goesOnIn(one) && all(`${card(one)} .st-steps li`).length <= 1)], ['crews-told', () => crews.every(told)], ['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    click(`${card(crews[0]!)} [data-act="look"]`);
    const ten = await until(() => present('.b-back') && all('.st-nodes > .st-card[data-kind="member"]').length === 10, 6000);
    await pause(700);
    await step('stage-crews-within', [['crews-ten', () => ten], ['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    click('.b-back');
    for (const one of [...crews, ...more]) await actions.stop(one);
    await until(() => [...crews, ...more].every((one) => getState().summaries.find((its) => its.id === one)?.running !== true), 10_000);
  },
};
