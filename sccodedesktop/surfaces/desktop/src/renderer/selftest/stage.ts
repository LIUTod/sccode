/** One area of the self-test: the workbench's stage, with several sessions at work at once. */

import { bridge } from '../bridge.ts';
import { reducedMotion } from '../motion.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { staged } from '../staged.ts';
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
    return [...one.querySelectorAll<HTMLElement>('header, .st-steps, .b-acts, .st-acts, footer, .st-name, .btn, .st-n, .st-track, .st-files > li, .st-list > li')].every((part) => {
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
/** All the lines have the same columns, those of the hours over them; seen in one place of the page, also when one is open. */
const columns = (): boolean => {
  const seen = '.st-in[data-all] .st-card:not([hidden]) > .st-row';
  const lines = { names: boxes(`${seen} > .st-name`).map((one) => one.left), cells: boxes(`${seen} .st-track`).map((one) => one.left), ends: boxes(`${seen} .st-track`).map((one) => one.right), feet: boxes(`${seen} > footer`).map((one) => one.right), hours: [...boxes('.st-hours > span'), ...boxes(`${seen} .st-track`)].map((one) => one.width) };
  const off = Object.entries(lines).filter(([, at]) => !same(at));
  for (const [name, at] of off) console.warn(`not in one column, ${name}: ${at.join(', ')}`);
  return off.length === 0;
};
const opened = (): string[] => all('.st-card[data-open]').map((one) => one.dataset['node'] ?? '');
const openLine = async (session: string): Promise<boolean> => {
  if (!opened().includes(session)) click(`${card(session)} .st-name`);
  return until(() => opened().join() === session && present(`${card(session)} > .st-open`), 2000);
};
/** What the cells of a line say when they are pointed at. */
const cellsSay = (session: string): string[] =>
  all(`${card(session)} .st-moves > i`).map((one) => {
    one.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    return one.title;
  });
/** Of all the turns the page has of it, the steps the record says are done; and those told by the cells. */
/** The colour of a name of the sheets, as the page has it. */
const inkIn = (name: string): string => {
  const probe = document.body.appendChild(document.createElement('i'));
  probe.style.color = `var(${name}, var(--wait))`;
  const { color } = getComputedStyle(probe);
  probe.remove();
  return color;
};
const doneIn = (session: string): number => getState().sessions[session]?.lines.filter((line, _, all) => line.kind === 'result' && all.some((call) => call.kind === 'call' && call.id === line.call && call.tool !== 'todo' && call.parent === undefined)).length ?? 0;
const toldIn = (session: string): number => cellsSay(session).reduce((sum, said) => sum + (said.startsWith('思考') ? 0 : 1) + Number(/(\d+) 步(?!失败)/.exec(said)?.[1] ?? 0), 0);
/** Every file a step names is told by all of its name. */
const filesWhole = (): boolean => all('.st-path > :last-child').length > 0 && all('.st-path > :last-child').every((one) => one.scrollWidth <= one.clientWidth);

export const walk: AreaWalk = {
  titles: {
    ...saying.titles,
    'stage-head': '頂部的框：此刻最該看的一件', 'head-asks': '有等批准的，寫著等得最久的那個會話和等了多久', 'head-places': '項目數在左邊標題下面', 'stage-goes': '按頂部的框', 'head-goes': '按框：到那張卡片，焦點在它上面', 'head-stays': '還在全部會話，沒有打開它',
    'cards-ends': '開着的那一行：做完的步驟右邊有結果，正在做的數秒',
    'stage-head-steps': '沒有等批准的：寫最新開始的一步', 'head-named': '寫著的那個會話，只有它的線亮著', 'head-calm': '幾步連著開始，每句至少停 1.6 秒', 'head-moves': '一步一步跟著換',
    'stage-few': '1000 寬、英文，再有一個等批准', 'few-files': '每個文件名都寫得完整', 'asks-whole': '命令和後果整個看得見，不用滾動',
    'stage-longer': '格子排滿一分鐘，換到更長的時段', 'longer-seen': '走查的這段時間裡換過', 'longer-first': '最早那一輪的開頭一直看得見',
    'stage-head-over': '全部結束', 'head-over': '寫「全部结束」和最長的用時，沒有可去的卡片',
    'stage-all': '工作台：幾個會話同時在做，一行一個', 'all-there': '在做的、等批准的、後台命令、目標、有成員的都在，一個不少', 'all-order': '先開始的在前', 'all-count': '左邊的數字和行對得上', 'all-heads': '每行：名字、項目和時間、最近的一步',
    'all-goal': '目標：輪次和累計 token', 'all-behind': '只有後台命令的：寫着在運行多久，沒有零', 'all-asks': '等批准的自己開着，就在那一行回答，命令看得完整', 'all-one': '只開着一行', 'all-inside': '沒有一個字伸出那一行', 'all-lines': '線畫到了每一行', 'lines-back': '繪圖中斷時畫布不顯示，恢復後線重新畫上', 'all-whole': '名字和鍵沒有被別的蓋住', 'all-in-line': '沒有差一點點沒對上的', 'all-fonts': '換成別的系統的字體高度，也沒有', 'all-measured': '只給讀屏的字不算在內',
    'stage-cells': '每行的格子：什麼時候做了什麼', 'cells-hours': '上面的時刻和格子同一個寬，至少兩個刻度', 'cells-now': '在做的那一格是藍的，到現在為止；等批准的是黃的空心格', 'cells-moves': '自己往左走，不用重新畫', 'cells-told': '指着一格，寫着做了什麼、多久、幾點到幾點', 'cells-record': '格子說的步數和會話記錄裡做完的對得上', 'cells-from': '第一格在這一輪開始的時刻',
    'stage-open': '按一行：展開看它在做什麼', 'open-one': '只有它開着', 'open-steps': '最近的幾步，連着清單和文件', 'open-keys': '打開會話、詳情都在，在步驟和清單下面', 'open-same': '別的行沒有變寬變窄，欄位沒有動', 'stage-shut': '再按一次：收起', 'shut-none': '沒有一行開着，自己不再打開',
    'stage-look': '按「详情」：看它裡面', 'look-its': '裡面是那個會話', 'look-others': '其他的在上面，等批准的標出來', 'look-back': '按「全部会话」回到全部', 'look-stays': '別的會話開始了新一步，看着的不變', 'stage-keys': '用鍵盤進出一個會話', 'keys-in': '進去以後焦點在裡面，不落在空處', 'keys-back': '回來以後焦點在原來那一行', 'stage-archived': '還在做的時候歸檔', 'archived-there': '做完之前一直在台上',
    'stage-over': '一個做完了', 'over-stays': '它還在原來的位置，寫着做成了什麼', 'over-others': '其他的沒有動位置',
    'stage-light': '淺色、英文', 'light-asked': '要批准的命令和它的後果整個看得見', 'light-keys': '「发送指令」不壓着別的字', 'stage-1000': '1000 寬', 'rows-columns': '名字、格子、進度、token 各在一條線', 'stage-520': '520 寬：一個會話兩行，不寫時刻', 'stage-wide': '1440 寬',
    'stage-answer': '在那一行裡批准或拒絕', 'answer-under': '鍵自己挪到指針下面時按到的，不算', 'answer-there': '按了之後那個會話不再等', 'stage-still': '減少動態：沒有東西自己動，數字照樣更新', 'still-counts': '數字還在變', 'still-cells': '格子不自己走，隔幾秒重新畫',
    'stage-choice': '等回答的', 'choice-words': '每個選項的字都看得完整', 'choice-lists': '下面的列表：每行的字和標題同一條左邊，開關和標題右邊的鍵同一條右邊',
    'stage-within': '看其中一個', 'within-in': '進去了', 'within-keys': '「全部会话」和其他會話的鍵同一條上邊',
    'stage-crews': '三個會話各有十個成員，再加兩個', 'crews-cards': '一個會話還是一行，列出成員在做的，還沒輪到的寫排隊', 'crews-told': '寫著一共幾個成員，看得完整', 'crews-rows': '收着的每行最多寫一個成員', 'stage-crews-within': '按其中一個', 'crews-ten': '十個成員都列著',
    'stage-goes-on': '標籤已經關掉的會話，在工作台上繼續', 'goes-on-works': '它又在運行', 'goes-on-no-tab': '沒有多出標籤，還在工作台',
    'stage-rest': '都不動時打開工作台：最近結束的一批', 'rest-last': '最多五個，最近結束的在前', 'rest-open': '沒看過的那個自己開着，沒有就是最近的，寫着做成了什麼', 'rest-cells': '格子還在，不動', 'rest-to': '底部寫的話給開着的那一個', 'stage-rest-light': '淺色、英文', 'stage-rest-wide': '1440 寬',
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
    await openLine(asks);
    await pause(900);
    const places = (): string[] => all('.st-nodes > .st-card').map((one) => one.dataset['node'] ?? '');
    const linesBack = await comesBack('.st-in > canvas');
    const lines = await lit();
    await step('stage-all', [
      ['all-there', () => mine.every((one) => present(card(one)))],
      ['all-order', () => places().indexOf(steps) < places().indexOf(crew) && places().indexOf(crew) < places().indexOf(asks)],
      ['all-count', () => words('.st-what > b').replace(/\D/g, '') === String(places().length)],
      ['all-heads', () => mine.every((one) => named(one) !== '' && /\d/.test(words(`${card(one)} .st-name small`))) && all(`${card(steps)} .st-steps li`).length === 1],
      ['all-goal', () => /1\/40/.test(words(`${card(goal)} footer`)) && present(`${card(goal)} .st-n`)],
      ['all-behind', () => /后台命令/.test(words(`${card(behind)} footer`)) && !present(`${card(behind)} .st-n`) && !present(`${card(behind)} [data-act="stop"]`)],
      ['all-asks', () => present(`${card(asks)} .b-acts .btn`) && words(card(asks)).includes('--no-git-checks')],
      ['all-one', () => opened().join() === asks],
      ['rows-columns', columns],
      ['all-inside', inside],
      ['all-lines', () => lines],
      ['lines-back', () => linesBack],
      ['all-whole', () => whole('.b-above') && clearOfSystem('.st-top')],
      ['all-in-line', () => aligned('.b-above')],
    ]);

    // Of those that wait, also from other areas, the one asked first.
    const longest = getState().questions.toSorted((a, b) => a.question - b.question).find((one) => places().includes(one.session))!.session;
    const asksFirst = await until(() => headIs() === 'waiting' && headSays().startsWith('待批准') && headSays().endsWith(named(longest)) && /\d/.test(words('.st-took')), 4000);
    await step('stage-head', [
      ['head-asks', () => asksFirst],
      ['head-places', () => /^[1-9]\d* 个项目$/.test(words('.st-sifts > span')) && !words('.st-lead').includes('个项目')],
    ]);

    // ---------- the cells
    /** For as long as the walk goes on: how far the first cell was from where the lines begin, at the least, and how often they became longer. */
    const sight = { least: Infinity, longer: 0, low: Infinity, wide: 0 };
    const looks = window.setInterval(() => {
      const [cell, track] = [`${card(steps)} .st-moves > i`, `${card(steps)} .st-track`].map((one) => document.querySelector(one)?.getBoundingClientRect());
      if (cell === undefined || track === undefined || track.width === 0) return;
      const at = cell.left - track.left;
      const longer = track.width === sight.wide && at > sight.low + track.width / 4;
      if (longer) sight.longer += 1;
      Object.assign(sight, { least: Math.min(sight.least, at), low: longer || track.width !== sight.wide ? at : Math.min(sight.low, at), wide: track.width });
    }, 50);
    const turnOf = (session: string): number => Date.parse(getState().sessions[session]?.lines.findLast((line) => line.kind === 'turn-start')?.at ?? '');
    /** Its last cell ends where the lines do, or beyond, where it is cut off. */
    const upToNow = (session: string, ink: string): boolean => {
      const last = all(`${card(session)} .st-moves > i`).at(-1);
      return last !== undefined && last.dataset['now'] !== undefined && last.dataset['ink'] !== undefined && (ink === '--wait-fill' ? getComputedStyle(last).boxShadow.startsWith(inkIn(ink)) && getComputedStyle(last).backgroundColor === 'rgba(0, 0, 0, 0)' : getComputedStyle(last).backgroundColor === inkIn(ink)) && last.getBoundingClientRect().right >= boxes(`${card(session)} .st-track`)[0]!.right - 1;
    };
    const lies = (): number => document.querySelector(`${card(steps)} .st-moves > i`)!.getBoundingClientRect().left;
    // Where the computer asks for less movement they are drawn anew instead, every five seconds.
    const walks = async (): Promise<number> => ((from) => pause(reducedMotion() ? 6500 : 1500).then(() => from - lies()))(lies());
    // They became longer in just that time: once more.
    const walked = await walks().then((by) => (by < 0 ? walks() : by));
    const wide = boxes(`${card(steps)} .st-track`)[0]!;
    // The cells are told a moment after the record: between two steps they are the same.
    const agree = await until(() => doneIn(steps) > 0 && toldIn(steps) === doneIn(steps), 6000);
    /** The hours over the cells say where the first of them belongs. */
    const began = ((): boolean => {
      const marks = all('.st-hours time').map((one) => one.getBoundingClientRect());
      const minutes = all('.st-hours time').map((one) => Number(one.textContent?.split(':')[0]) * 60 + Number(one.textContent?.split(':')[1]));
      if (marks.length < 2) return false;
      const middle = (at: number): number => (marks[at]!.left + marks[at]!.right) / 2;
      const each = (middle(1) - middle(0)) / ((minutes[1]! - minutes[0]! + 24 * 60) % (24 * 60));
      const at = new Date(turnOf(steps));
      // The hours may go over midnight.
      const day = 24 * 60;
      const since = (((at.getHours() * 60 + at.getMinutes() - minutes[0]! + day / 2) % day) + day) % day - day / 2;
      const due = Math.max(wide.left, middle(0) + (since + (at.getSeconds() + at.getMilliseconds() / 1000) / 60) * each);
      return Math.abs(lies() - due) < 3;
    })();
    await step('stage-cells', [
      ['cells-hours', () => all('.st-hours time').length >= 2 && columns()],
      ['cells-now', () => upToNow(steps, '--accent') && upToNow(asks, '--wait-fill')],
      // Drawn anew every five seconds they have gone ten at the most; a minute is as wide as the track, or less.
      ['cells-moves', () => walked > 0 && walked < (reducedMotion() ? wide.width / 5 : 30)],
      ['cells-told', () => cellsSay(steps).every((said) => said.split('\n').length === 3 && /\d+:\d\d/.test(said)) && cellsSay(asks).at(-1)!.startsWith('待批准')],
      ['cells-record', () => agree],
      ['cells-from', () => began],
    ]);

    // ---------- a line is opened
    const cardWas = boxes(card(crew))[0]!;
    // Pressed on its step, which is no key: it opens all the same.
    click(`${card(steps)} .st-steps li`);
    const one = await until(() => opened().join() === steps, 2000);
    const counts = await until(() => /^\d+ 行$/m.test(all(`${card(steps)} .st-open .st-got:not([data-now])`).map((its) => its.textContent).join('\n')), 6000);
    await pause(400);
    await step('stage-open', [
      ['open-one', () => one && opened().join() === steps],
      ['open-steps', () => all(`${card(steps)} .st-open .st-steps li`).length >= 3 && all(`${card(steps)} .st-list > li`).length >= 3 && present(`${card(steps)} .st-list > [data-state="doing"]`)],
      ['cards-ends', () => counts],
      ['open-keys', () => present(`${card(steps)} [data-act="open"]`) && present(`${card(steps)} [data-act="look"]`) && boxes(`${card(steps)} .st-acts`)[0]!.top >= Math.max(...boxes(`${card(steps)} .st-open > :is(.st-steps, .st-beside)`).map((its) => its.bottom))],
      ['open-same', () => ((now) => now.width === cardWas.width && now.height === cardWas.height)(boxes(card(crew))[0]!) && columns()],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
    ]);
    click(`${card(steps)} .st-name`);
    await pause(700);
    await step('stage-shut', [['shut-none', () => opened().length === 0]]);

    const title = named(steps);
    await openLine(steps);
    click(`${card(steps)} [data-act="look"]`);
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
    await openLine(asks);
    await pause(300);
    await step('stage-light', [['look-back', () => back], ['all-inside', inside], ['light-asked', () => all('.st-asked').length > 0 && all('.st-asked').every((one) => one.scrollHeight <= one.clientHeight + 1)], ['light-keys', saying.keysApart], ['all-in-line', () => aligned('.b-above')]]);
    setPrefs({ theme: 'dark', language: 'zh' });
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
      ['over-stays', () => places().at(-1) === short && words(`${card(short!)} :is(.st-said, .st-came)`).includes('三处说明已核对')],
      ['over-others', () => before.every((one, n) => places()[n] === one)],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
    ]);

    await pause(500);
    await openLine(asks);
    // A line that makes room brings its key under a pointer that stands still: a press at that moment was meant for another.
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
    await step('stage-still', [['still-counts', () => goes], ['still-cells', () => all('.st-moves > i').length > 0 && all('.st-moves').every((one) => one.getAnimations().length === 0)], ['all-inside', inside]]);
    setPrefs({ still: false });

    // Nothing waits any more, here or from other areas: the head goes on with the steps.
    for (const one of new Set(getState().questions.map((its) => its.session))) await actions.stop(one);
    await actions.stop(crew);
    await until(() => headIs() === 'busy', 6000);
    const heard: { readonly at: number; readonly says: string; readonly named: string; readonly right: boolean }[] = [];
    // Nine seconds, on a slow computer longer: until it has gone on twice.
    for (const from = performance.now(); performance.now() < from + (heard.length < 3 ? 20_000 : 9000); await pause(30)) {
      const says = headSays();
      const [one, ...others] = litOnes();
      if (says !== heard.at(-1)?.says) heard.push({ at: performance.now(), says, named: one ?? '', right: one !== undefined && others.length === 0 && says.startsWith(named(one)) });
    }
    if (heard.length < 3) console.warn(`the head said: ${heard.map((one) => `${String(Math.round(one.at - heard[0]!.at))} ${one.says}`).join(' | ')}`);
    await step('stage-head-steps', [
      ['head-moves', () => heard.length >= 3],
      ['head-calm', () => heard.slice(2).every((one, n) => one.at - heard[n + 1]!.at > 1500)],
      ['head-named', () => heard.every((one) => one.right)],
    ]);

    // Narrower, in English, and one more asks for leave.
    setPrefs({ language: 'en' });
    await sizeTo(1000, 860);
    const leave = await begin('stage: asks 发布预览版', 'ask');
    actions.activate(BENCH);
    await until(() => present(card(leave)) && present(card(steps)), 8000);
    await openLine(leave);
    await pause(500);
    const asked = all(`${card(leave)} :is(.st-asked, .st-asked .cmd)`);
    const whole_ = asked.length === 2 && asked.every((its) => its.scrollHeight <= its.clientHeight + 1);
    await openLine(steps);
    await until(() => /docs\/build/.test(words(`${card(steps)} .st-open .st-steps`)), 8000);
    await step('stage-few', [['asks-whole', () => whole_], ['few-files', filesWhole], ['rows-columns', columns], ['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    setPrefs({ language: 'zh' });
    await sizeTo(1440, 900);

    // One of another area may have gone on for longer: the lines are as long as that one needs.
    const first = places().find((one) => getState().sessions[one]?.running === true) === steps;
    const longer = !first || (await until(() => sight.longer > 0, 60_000));
    window.clearInterval(looks);
    await pause(400);
    // Six pixels are half a second where a minute is all there is: the window may be busy for as long.
    if (!longer || sight.least <= -6) console.warn(`the cells: longer ${String(sight.longer)} times, the first of them ${sight.least.toFixed(1)} px from where the lines begin at the least`);
    await step('stage-longer', [['longer-seen', () => longer], ['longer-first', () => sight.least > -6]]);

    // All of them end, what goes on of other areas too, and a goal that waits for the person.
    for (const one of getState().summaries.filter((its) => its.goal !== undefined)) await actions.goalState('ended', one.id);
    for (const one of getState().summaries.filter((its) => its.running === true)) await actions.stop(one.id);
    const jobs = await actions.ask({ kind: 'jobs' });
    if ('jobs' in jobs) for (const job of jobs.jobs.filter((its) => its.ended === undefined)) await stopJob(job);
    const allOver = await until(() => headIs() === 'over' && headSays() === '全部结束', 10_000);
    await pause(700);
    await step('stage-head-over', [
      ['head-over', () => allOver && /^\d+ (?:秒|分)/.test(words('.st-took')) && present('.st-lead > button[aria-disabled="true"]') && litOnes().length === 0],
      ['rows-columns', columns],
      ['all-in-line', () => aligned('.b-above')],
    ]);
    const again = await begin('stage: steps 再核对一遍', 'trust');

    // One with answers to choose from.
    const which = await begin('stage: which 导出订单', 'ask');
    await until(() => getState().questions.some((one) => one.session === which), 8000);
    actions.activate(BENCH);
    await until(() => present(card(which)), 8000);
    await openLine(which);
    await until(() => present(`${card(which)} [data-act="option"]`), 8000);
    await pause(900);
    const besideFonts = await inOtherFonts(() => aligned('.b-above'));
    await step('stage-choice', [
      ['choice-lists', lists],
      ['choice-words', () => all(`${card(which)} .st-keys .ell`).length === 3 && all(`${card(which)} .st-keys .ell`).every((one) => one.scrollWidth <= one.clientWidth)],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
      ['all-fonts', () => besideFonts],
      ['all-measured', onlySeen],
    ]);
    // Looked into: its heading beside the key back, and the others at the end of that row.
    click(`${card(which)} [data-act="look"]`);
    const within = await until(() => present('.b-back'), 3000);
    await pause(400);
    const withinFonts = await inOtherFonts(() => aligned('.b-above'));
    await step('stage-within', [
      ['within-in', () => within],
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
    await pause(300);

    // Nothing goes on and nothing stood there: what ended last, the latest first.
    await until(() => getState().summaries.every((one) => one.running !== true), 10_000);
    for (const one of new Set(getState().questions.map((its) => its.session))) await actions.stop(one);
    staged.set({ stood: [], into: undefined, open: undefined });
    actions.activate(BENCH);
    await until(() => present('.st-in[data-all] .st-open'), 6000);
    await pause(700);
    const endOf = (session: string): string => getState().summaries.find((one) => one.id === session)?.last?.at ?? '';
    const lined = places().every((one, n) => n === 0 || endOf(places()[n - 1]!) >= endOf(one));
    const least = places().every((one) => getState().summaries.every((its) => places().includes(its.id) || its.archived !== undefined || (its.last?.at ?? '') <= endOf(one)));
    // One of another area may wait for the person: it stands there instead, and nothing of this is seen.
    const resting = headIs() === 'over';
    // By its name: one that was stopped has a dot of the same look in front of it.
    const firstUnread = places().find((one) => present(`${card(one)} .st-name .dot.unread`));
    await step('stage-rest', [
      ['rest-last', () => !resting || (places().length >= 2 && places().length <= 5 && lined && least)],
      ['rest-open', () => !resting || (opened().join() === (firstUnread ?? places()[0]) && present('.st-open :is(.st-came, .st-files, [data-act="look"])'))],
      ['rest-cells', () => all('.st-moves > i').length > 0 && all('.st-moves').every((one) => one.getAnimations().length === 0) && all('.st-hours time').length >= 1],
      ['rest-to', () => staged.get().on === opened()[0]],
      ['rows-columns', columns],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
    ]);
    setPrefs({ theme: 'light', language: 'en' });
    await pause(400);
    await step('stage-rest-light', [['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    setPrefs({ theme: 'dark', language: 'zh' });

    // Each with ten members at work: still a line each, and the ten of them one press away.
    await sizeTo(1440, 900);
    await pause(400);
    await step('stage-rest-wide', [['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    const crews: string[] = [];
    for (const what of ['升级依赖', '核对文案', '整理测试']) crews.push(await begin(`stage: crew ${what}`, 'trust'));
    actions.activate(BENCH);
    // As many are at work as this computer has room for: those of the first come first, and the others say that they wait.
    const goesOnIn = (one: string): boolean => all(`${card(one)} .st-steps li`).length > 0 || /^(10 个成员排队中|等待 10 个成员)$/.test(words(`${card(one)} .st-word`));
    const tens = await until(() => crews.every((one) => /10 个成员/.test(words(`${card(one)} .st-far`)) && goesOnIn(one)) && all('.st-card .st-steps li').length >= 1, 20_000);
    await pause(900);
    /** What is seen of the foot is whole. */
    const told10 = (one: string): boolean => {
      const line = document.querySelector<HTMLElement>(`${card(one)} .st-far`)!;
      return line.textContent?.endsWith('10 个成员') === true && line.scrollWidth <= line.clientWidth;
    };
    const more = [await begin('stage: steps 核对三处配置说明', 'trust'), await begin('stage: steps 整理发布说明', 'trust')];
    actions.activate(BENCH);
    await until(() => more.every((one) => present(`${card(one)} .st-steps li`)), 8000);
    await pause(900);
    await step('stage-crews', [
      ['crews-cards', () => tens && crews.every((one) => all(card(one)).length === 1 && goesOnIn(one))],
      ['crews-told', () => crews.every(told10)],
      ['crews-rows', () => crews.every((one) => all(`${card(one)} .st-says .st-steps li`).length <= 1)],
      ['rows-columns', columns],
      ['all-inside', inside],
      ['all-in-line', () => aligned('.b-above')],
    ]);
    await openLine(crews[0]!);
    click(`${card(crews[0]!)} [data-act="look"]`);
    const ten = await until(() => present('.b-back') && all('.st-nodes > .st-card[data-kind="member"]').length === 10, 6000);
    await pause(700);
    await step('stage-crews-within', [['crews-ten', () => ten], ['all-inside', inside], ['all-in-line', () => aligned('.b-above')]]);
    click('.b-back');
    await sizeTo(...was);
    for (const one of [...crews, ...more]) await actions.stop(one);
    await until(() => [...crews, ...more].every((one) => getState().summaries.find((its) => its.id === one)?.running !== true), 10_000);
  },
};
