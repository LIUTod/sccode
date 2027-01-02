/** A part of the stage's area (`stage.ts`): from one session to sixteen on it, and words written to each on its own card. */

import { bench } from '../bench.ts';
import { waitingRows } from '../benchrows.ts';
import { bridge } from '../bridge.ts';
import { draftOf } from '../inputs.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { staged } from '../staged.ts';
import { stopJob } from '../work.ts';
import { aligned } from './aligned.ts';
import { painted, hang } from './hang.ts';
import { box, pause, press, present, sizeTo, until, whole, type AreaWalk } from './kit.ts';
import { drag, drawnFile } from './talk.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((one) => one.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const card = (session: string): string => `.st-in[data-all] .st-card[data-node="${session}"]`;
const key = (session: string): string => `[data-act="write"][data-of="${session}"]`;
const field = (): HTMLTextAreaElement | null => document.querySelector<HTMLTextAreaElement>('.st-say .words textarea');
const write = (text: string): void => {
  const its = field();
  if (its === null) return;
  its.focus();
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(its, text);
  its.setSelectionRange(text.length, text.length);
  its.dispatchEvent(new Event('input', { bubbles: true }));
};
const times = (session: string, text: string): number => getState().sessions[session]?.lines.filter((line) => line.kind === 'said' && line.who === 'person' && (line.text ?? JSON.stringify(line.parts)).includes(text)).length ?? 0;
const boxOf = (selector: string): DOMRect => document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
const rows = (): string[] => all('.st-say .fn-item').map((one) => one.querySelector('b, .t > span')?.textContent ?? '');
/**
 * The pointer in the window's corner. Where the computer's own rests on what is under the stage, that keeps its place
 * while the stage grows and shrinks (`useStays`), and moves once the pointer is gone from it.
 */
const aside = async (): Promise<void> => {
  await bridge.call('browser.selftest-mouse', 'mouseMove', 2, 2);
  await pause(50);
};
const sizeAside = async (width: number, height: number): Promise<void> => {
  await sizeTo(width, height);
  await aside();
};
/** The open list is all in the window, wide enough for its words, and nothing lies over it. */
const listSeen = (): boolean => {
  const at = boxOf('.st-say > .fn');
  const over = [[at.left + 12, at.top + 12], [at.right - 12, at.top + 12], [at.left + 12, at.bottom - 12], [at.right - 12, at.bottom - 12], [(at.left + at.right) / 2, (at.top + at.bottom) / 2], [(at.left + at.right) / 2, at.bottom - 60]].every(([x, y]) => document.elementFromPoint(x!, y!)?.closest('.st-say > .fn') != null);
  return at.width >= 320 && at.left >= 0 && at.right <= window.innerWidth && at.top >= 40 && at.bottom <= window.innerHeight && over;
};
/** The hints under the list are on one line, each whole. */
const hintsLine = (): boolean => {
  const its = all('.st-say .fn-foot > :not(.fn-whom)').map((one) => [one, one.getBoundingClientRect()] as const);
  const foot = boxOf('.st-say .fn-foot');
  return its.length >= 3 && its.every(([one, at]) => at.height < 26 && one.scrollWidth <= one.clientWidth + 1 && at.right <= foot.right - 12);
};
/** The words are as high as their lines are. */
const saysAll = (): boolean => field() !== null && field()!.scrollHeight <= field()!.clientHeight;
/** All of the input stands in its line, and its keys in it. */
const sayInside = (): boolean => {
  const its = boxOf('.st-say');
  const on = boxOf('.st-card[data-write]');
  return (
    its.width > 0 &&
    [...all('.st-say > :not(.fn), .st-say-keys > *')].every((one) => {
      const at = one.getBoundingClientRect();
      return at.width === 0 || (at.left >= its.left - 0.5 && at.right <= its.right + 0.5 && at.top >= its.top - 0.5 && at.bottom <= its.bottom + 0.5);
    }) &&
    its.left >= on.left && its.right <= on.right && its.top >= on.top && its.bottom <= on.bottom
  );
};
/** The keys of all the lines have a place of their own, over no words. */
export const keysApart = (): boolean =>
  all('.st-tools > [data-act="write"]').every((one) => {
    const sign = one.getBoundingClientRect();
    return [...one.closest('.st-row')!.querySelectorAll('.st-n, .st-far, .st-got, .st-told > *, .st-says > .ell, .st-name b, .st-name small, em')].every((part) => {
      const at = part.getBoundingClientRect();
      const clear = at.width === 0 || at.right <= sign.left + 0.5 || at.left >= sign.right - 0.5 || at.bottom <= sign.top + 0.5 || at.top >= sign.bottom - 0.5;
      if (!clear) console.warn(`under the key: “${part.textContent ?? ''}” ${String(Math.round(at.right))} from ${String(Math.round(sign.left))}`);
      return clear;
    });
  });
/** Opened by a press, or by itself. */
const openLine = async (session: string): Promise<void> => {
  if (!present(`${card(session)}[data-open]`)) click(`${card(session)} .st-name`);
  await until(() => present(`${card(session)} > .st-open`), 2000);
};
/** All that goes on in one of them. */
const lookInto = async (session: string): Promise<void> => {
  await openLine(session);
  click(`${card(session)} [data-act="look"]`);
  await until(() => present(`.st-box[data-of="${session}"]`), 3000);
  await pause(500);
};

export const titles: AreaWalk['titles'] = {
  'stage-1': '一個會話：一行，自己開着', 'only-open': '開着，上面寫它的名字和項目', 'stage-1-in': '按「详情」：它那一頁', 'stage-3': '三個會話', 'stage-4': '四個會話，一個已結束', 'stage-6': '六個會話', 'stage-16': '十六個會話',
  'one-key': '「停止」旁邊有「发送指令」', 'one-say': '一個會話：按「发送指令」', 'one-inside': '在圖下面那一行寫，都在框裡', 'one-slash': '一個會話：/', 'one-slash-low': '頁面往下滾了一點，再打 /', 'page-stays': '頁面沒有動', 'one-sent': '發出去', 'one-said': '那句話寫在會話名字下面，那一行回來', 'one-over': '圖片拖到上面', 'over-marked': '那個會話標出來，沒有整個窗口的提示', 'one-drop': '放開', 'drop-in': '圖片在它的輸入裡', 'one-520': '一個會話：520 寬、淺色、英文', 'one-more': '寫着的時候又多一個會話', 'more-stays': '輸入還開着，字和圖都在', 'say-drop': '圖片放到一張卡片上', 'one-ends': '一個會話結束', 'never-empty': '換內容的時候沒有一幀是空的或變淡的',
  'say-keys': '每一行都有「发送指令」，不壓着別的字',
  'say-card': '按「发送指令」：在那一行裡寫', 'say-focus': '光標已經在裡面', 'say-high': '那一行不變高，下面的東西沒有動', 'say-hint': '空着時寫着會怎樣加入', 'say-inside': '輸入和它的鍵都在那一行裡', 'say-lines': '窗口變窄後，寫的字每一行都看得見',
  'say-plus': '卡片裡的加號', 'plus-rows': '圖片或文件、引用文件、目標、全部功能', 'list-seen': '單子整張在窗口裡，沒有被蓋住',
  'say-slash': '卡片裡的 /', 'slash-ten': '列出能不進會話就做的',
  'say-slash-en': '英文', 'hints-line': '底下的提示各在一行，沒有斷開',
  'say-draft': '收起：字留着', 'draft-key': '那個鍵標出有草稿，焦點在它上面', 'draft-there': '會話的輸入框裡是同一份',
  'say-both': '底部的輸入也開着', 'both-own': '各寫各的，焦點在剛打開的那個',
  'say-sent': '連按兩次回車', 'sent-once': '只發出一次', 'sent-note': '卡片上寫着這句話，還沒讀到時寫「下一步前发送」', 'sent-here': '還在工作台，沒有多出標籤，輸入收起',
  'say-waits': '等批准的也能寫', 'waits-hint': '寫着批准後加入', 'waits-keys': '批准的鍵還在', 'waits-heard': '發出去以後寫着「批准后发送」，批准後讀到',
  'say-over': '給已結束的會話', 'over-goes': '它又開始運行',
  'say-row': '帶圖和文件', 'row-with': '圖和文件都在輸入裡', 'say-light': '淺色、英文', 'say-1000': '1000 寬', 'say-520': '520 寬', 'stage-wall': '有壁紙',
  'dense-low': '收着的每行 40 高', 'dense-all': '十六行自己一屏放得下（開着的那一行，多出的不算）', 'say-dense': '在密的一行裡寫', 'stage-16-light': '淺色、英文', 'stage-16-1000': '1000 寬', 'stage-16-520': '520 寬', 'say-dense-520': '在密的一行裡寫着，窗口變到 520 寬',
  'say-sift': '寫着的時候只看另一類', 'sift-stays': '寫着的那一行留着，字也在', 'stage-sift': '按上面的計數：只看那一類', 'sift-only': '只有已結束的，數目對', 'sift-keys': '收起寫字的那張不在其中，焦點到下一張看得見的', 'sift-head': '按頂部的框', 'sift-back': '全部回來，焦點在等批准的那張', 'sift-none': '那一類沒有了', 'sift-frees': '自己回到全部', 'sift-gone': '只看運行中的，焦點所在的那張結束了', 'sift-on': '焦點到下一張看得見的，沒有落空',
  'say-goal': '目標：預算在下面一行', 'goal-line': '預算那一行在輸入裡',
};

export const walk: AreaWalk['run'] = async ({ step }) => {
  const was = [window.innerWidth, window.innerHeight] as const;
  /** One begun behind the page in front; answered once it stands on the stage. */
  const begin = async (text: string, mode: 'trust' | 'ask' = 'trust'): Promise<string> => {
    const session = (await actions.newSession(bridge.selftestProject, undefined, true))!;
    await actions.choose('mode', mode, session);
    await actions.send(text, [], session);
    await until(() => getState().sessions[session]?.running === true || getState().questions.some((one) => one.session === session), 8000);
    if (getState().active === BENCH) await until(() => present(card(session)), 3000);
    return session;
  };
  const tabs = (): string => getState().tabs.join();
  const jobsOn = async () => {
    const all = await actions.ask({ kind: 'jobs' });
    return 'jobs' in all ? all.jobs.filter((its) => its.ended === undefined) : [];
  };
  // What another area left at work, or waiting, would stand among them: the one is stopped, the other put away until the end.
  const goingOn = (): readonly string[] => [...new Set([...getState().summaries.filter((its) => its.running === true).map((its) => its.id), ...getState().questions.map((its) => its.session)])];
  for (const its of goingOn()) await actions.stop(its);
  for (const its of await jobsOn()) await stopJob(its);
  await until(() => goingOn().length === 0, 8000);
  const waited = [...new Set(waitingRows({ questions: [], summaries: getState().summaries, owed: bench.get().owed }).map((its) => its.session))];
  for (const its of waited) await actions.ask({ kind: 'keep-session', session: its, archived: true });
  await sizeAside(1440, 900);
  const alone = await begin('stage: steps 核对发布清单');
  // Nor does what was on the stage before: opened again, it begins with what goes on.
  // Begun right before, too: it stands there before it is told of that, within a second. Where that took longer, those
  // that ended last keep their places beside it: a computer that was too slow has another go.
  for (let n = 0, only = false; !only && n < 8; n += 1) {
    actions.activate(alone);
    await until(() => !present('.bench'), 2000);
    staged.set({ stood: [], into: undefined, open: undefined });
    const { doing } = bench.get();
    bench.set({ doing: {} });
    actions.activate(BENCH);
    await until(() => present('.bench'), 2000);
    await pause(100);
    bench.set((now) => ({ doing: { ...doing, ...now.doing } }));
    await until(() => present(card(alone)), 3000);
    only = all('.st-card').length === 1;
  }
  closeSmallWindow();
  await until(() => present(`${card(alone)} > .st-open .st-steps li`), 8000);
  await pause(600);
  await step('stage-1', [['only-open', () => all('.st-card').length === 1 && words('.st-what > b') === words(`${card(alone)} .st-name b`) && words('.st-what > small') !== ''], ['say-keys', () => present(`${card(alone)} ${key(alone)}`) && keysApart()], ['all-in-line', () => aligned('.b-above')]]);
  await lookInto(alone);
  await until(() => present('.st-in:not([data-all]) .st-steps li'), 8000);
  await aside();
  const under = boxOf('.b-below').top;
  await step('stage-1-in', [['one-key', () => present(`.st-foot > .st-acts > ${key(alone)}`) && words(key(alone)) === '发送指令'], ['all-in-line', () => aligned('.b-above')]]);
  // ---------- alone
  const footSeen = (): boolean => getComputedStyle(document.querySelector('.st-foot')!).visibility === 'visible';
  /** All of the input stands on the stage, in the place of its foot. */
  const inStage = (): boolean => {
    const [its, on] = [boxOf('.st-say'), boxOf('.st-box')];
    return its.width > 0 && !footSeen() && its.left >= on.left && its.right <= on.right && its.bottom <= on.bottom && all('.st-say-keys > *').every((part) => part.getBoundingClientRect().right <= its.right);
  };
  click(key(alone));
  await until(() => field() !== null, 2000);
  await pause(400);
  await step('one-say', [['say-focus', () => document.activeElement === field()], ['say-high', () => boxOf('.b-below').top === under], ['one-inside', inStage], ['say-hint', () => field()?.placeholder === '补充说明，下一步前发送'], ['all-in-line', () => aligned('.b-above')]]);
  write('/');
  await until(() => rows().length > 3, 3000);
  await pause(250);
  await step('one-slash', [['list-seen', listSeen], ['hints-line', hintsLine]]);
  // The page a little down: the list opens where there is room, and the page stays where it was.
  write('');
  await until(() => rows().length === 0, 2000);
  const page = document.querySelector<HTMLElement>('.overview')!;
  const wasAt = page.scrollTop;
  await sizeAside(1440, 760);
  page.scrollTop = 160;
  await pause(100);
  const stoodAt = page.scrollTop;
  const lies = boxOf('.st-say').top;
  write('/');
  await until(() => rows().length > 3, 3000);
  await pause(250);
  await step('one-slash-low', [['page-stays', () => stoodAt > 100 && page.scrollTop === stoodAt && boxOf('.st-say').top === lies], ['list-seen', listSeen]]);
  await sizeAside(1440, 900);
  page.scrollTop = wasAt;
  await pause(100);
  write('先看第二处');
  press('Escape');
  await until(() => field() === null, 2000);
  const back = present(`${key(alone)}[data-left]`) && document.activeElement?.matches(key(alone)) === true;
  click(key(alone));
  await until(() => field() !== null, 2000);
  const kept = field()?.value === '先看第二处';
  press('Enter');
  if (field() !== null) press('Enter');
  const said = await until(() => words('.st-what > .st-told q') === '先看第二处', 5000);
  await step('one-sent', [['draft-key', () => back && kept], ['one-said', () => said && field() === null && footSeen() && getState().active === BENCH], ['say-high', () => boxOf('.b-below').top === under]]);
  await until(() => times(alone, '先看第二处') > 0, 12_000);
  const once = times(alone, '先看第二处') === 1;
  // Its turn ends about now, and with it the instruments above are one line: over before what is below them is measured.
  await until(() => getState().sessions[alone]?.running !== true, 30_000);
  await pause(600);
  // ---------- a picture let go over it
  const shot = await drawnFile('配置页.png', 900, 600, '#3d6fd6', '#101a30');
  const held = window.setInterval(() => drag('dragover', [shot], document.querySelector('.st-box .st-lead')!), 100);
  await until(() => present('.st-box[data-to]'), 1000);
  await step('one-over', [['sent-once', () => once], ['over-marked', () => present('.st-box[data-to]') && !present('.drop-veil')]]);
  window.clearInterval(held);
  const justNow = boxOf('.b-below').top;
  drag('drop', [shot], document.querySelector('.st-box .st-lead')!);
  await until(() => all('.st-say .with-rail > *').length === 1, 4000);
  await pause(300);
  await step('one-drop', [['drop-in', () => all('.st-say .with-rail > *').length === 1 && !present('.st-box[data-to]') && getState().active === BENCH], ['one-inside', inStage], ['say-high', () => boxOf('.b-below').top === justNow]]);
  write('按这张图核对');
  // Another begins while it is written: the input stays, here and among all of them.
  const asked = await begin('stage: steps 核对图标');
  await pause(600);
  const stays = field()?.value === '按这张图核对' && present(`.st-box[data-of="${alone}"] .st-say`);
  if (present('.b-back')) click('.b-back');
  await until(() => present('.st-in[data-all]'), 3000);
  await pause(600);
  await step('one-more', [['more-stays', () => stays && document.activeElement === field() && present(`${card(alone)} .st-say`) && field()?.value === '按这张图核对' && all('.st-say .with-rail > *').length === 1]]);
  click('.st-say .with-rail .off');
  write('');
  press('Escape');
  await until(() => field() === null, 2000);
  drag('dragover', [shot], document.querySelector(`${card(alone)} .st-name`)!);
  await pause(150);
  const marked1 = present(`${card(alone)}[data-to]`) && all('.st-card[data-to]').length === 1 && !present('.drop-veil');
  drag('drop', [shot], document.querySelector(`${card(alone)} .st-name`)!);
  await until(() => all(`${card(alone)} .st-say .with-rail > *`).length === 1, 4000);
  await pause(400);
  await step('say-drop', [['over-marked', () => marked1], ['drop-in', () => all(`${card(alone)} .st-say .with-rail > *`).length === 1], ['say-inside', sayInside]]);
  click('.st-say .with-rail .off');
  press('Escape');
  await until(() => field() === null, 2000);
  // What a line says changes at its end: in each frame there is something to read.
  await openLine(alone);
  const seen: { readonly over: boolean; readonly shows: number }[] = [];
  let looks = true;
  const each = (): void => {
    const [line, says] = [document.querySelector<HTMLElement>(card(asked)), document.querySelector<HTMLElement>(`${card(asked)} .st-says`)];
    seen.push({ over: line?.dataset['slim'] !== undefined, shows: says === null || says.textContent === '' ? 0 : Number(getComputedStyle(says).opacity) });
    if (looks) requestAnimationFrame(each);
  };
  requestAnimationFrame(each);
  await actions.stop(asked);
  await until(() => present(`${card(asked)}[data-slim]`), 5000);
  await pause(500);
  looks = false;
  const ended = seen.filter((its) => its.over).length;
  await step('one-ends', [['never-empty', () => ended > 3 && ended < seen.length && seen.every((its) => its.shows === 1)]]);
  // The one that is over, alone and narrow.
  await actions.stop(alone);
  await actions.ask({ kind: 'keep-session', session: alone, archived: true });
  await until(() => all('.st-card').length === 1 && present(card(asked)), 5000);
  // In another language the page is drawn anew, and one that is over is looked into no more.
  setPrefs({ theme: 'light', language: 'en' });
  await pause(400);
  await lookInto(asked);
  await sizeAside(520, 900);
  await pause(400);
  // In the page, which may scroll to the field.
  const lower = (): number => Math.round(boxOf('.b-below').top - boxOf('.b-above').top);
  const narrow = lower();
  click(key(asked));
  await until(() => field() !== null, 2000);
  drag('drop', [shot], document.querySelector('.st-box .st-lead')!);
  await until(() => all('.st-say .with-rail > *').length === 1, 4000);
  write('按这张图核对，告警一起处理，结果写在发布说明里');
  await pause(400);
  await step('one-520', [['one-inside', inStage], ['say-high', () => lower() === narrow], ['say-lines', saysAll], ['all-whole', () => whole('.b-above')]]);
  click('.st-say .with-rail .off');
  write('');
  press('Escape');
  await until(() => field() === null, 2000);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeAside(1440, 900);
  await actions.ask({ kind: 'keep-session', session: asked, archived: true });
  await until(() => !present(`.st-box[data-of="${asked}"]`), 5000);
  const one = await begin('stage: steps 核对三处配置说明');

  const two = await begin('stage: steps 整理发布说明');
  const asks = await begin('stage: asks 发布桌面端的预览版', 'ask');
  await until(() => [one, two, asks].every((its) => present(card(its))) && present(`${card(asks)} .b-acts`), 8000);
  // Whatever waits opens by itself; what is measured here are lines as high as they are.
  await openLine(asks);
  await pause(900);
  await step('stage-3', [['say-keys', keysApart], ['all-in-line', () => aligned('.b-above')]]);

  // ---------- in their lines
  // From the top: a line out of sight is brought into view as it is written in.
  document.querySelector('.st-box')!.scrollIntoView({ block: 'center' });
  await pause(300);
  const [high, below] = [boxOf(card(one)).height, boxOf('.b-below').top];
  click(key(one));
  await until(() => field() !== null, 2000);
  await pause(700);
  await step('say-card', [
    ['say-focus', () => document.activeElement === field()],
    ['say-high', () => boxOf(card(one)).height === high && boxOf('.b-below').top === below],
    ['say-hint', () => field()?.placeholder === '补充说明，下一步前发送'],
    ['say-inside', sayInside],
    ['all-in-line', () => aligned('.b-above')],
  ]);
  click('.st-say .round.add');
  await until(() => rows().length > 0, 2000);
  await pause(250);
  await step('say-plus', [['plus-rows', () => ['图片或文件…', '引用文件或会话', '目标', '全部功能'].every((its) => rows().includes(its)) && !rows().includes('单独问')], ['list-seen', listSeen]]);
  press('Escape');
  await pause(100);
  write('/');
  await until(() => rows().length > 3, 3000);
  await pause(250);
  await step('say-slash', [['slash-ten', () => ['停止', '目标', '压缩上下文', '运行命令', '记住…', '定时…', '写项目说明', '模型', '思考强度', '权限'].every((its) => rows().includes(its)) && !rows().includes('设置')], ['list-seen', listSeen], ['hints-line', hintsLine]]);
  // In another language the page is drawn anew: the input is opened again, with its draft.
  const speaks = async (language: 'zh' | 'en'): Promise<void> => {
    setPrefs({ language });
    await pause(300);
    if (field() === null) click(key(one));
    await until(() => field() !== null, 2000);
    write('');
  };
  await speaks('en');
  write('/');
  await until(() => rows().includes('Stop'), 2000);
  await pause(250);
  await step('say-slash-en', [['list-seen', listSeen], ['hints-line', hintsLine]]);
  await speaks('zh');
  write('先核对 README');
  press('Escape');
  await until(() => field() === null, 2000);
  await pause(300);
  const marked = present(`${key(one)}[data-left]`) && document.activeElement?.matches(key(one)) === true;
  actions.activate(one);
  await until(() => box() !== null && box()!.offsetParent !== null, 3000);
  await pause(200);
  const same = box()?.value === '先核对 README';
  actions.activate(BENCH);
  await until(() => present(key(one)), 4000);
  await pause(500);
  await step('say-draft', [['draft-key', () => marked && present(`${key(one)}[data-left]`)], ['draft-there', () => same]]);

  click(key(one));
  await until(() => field() !== null, 2000);
  click('.bar-call');
  await until(() => present('.bar textarea'), 2000);
  await pause(500);
  const bar = document.querySelector<HTMLTextAreaElement>('.bar textarea');
  await step('say-both', [['both-own', () => document.activeElement === bar && bar?.value === '' && field()?.value === '先核对 README']]);
  press('Escape');
  press('Escape');
  field()?.focus();
  const [had, before] = [tabs(), times(one, '先核对 README')];
  press('Enter');
  if (field() !== null) press('Enter');
  // They may be read before the card says them.
  const noted = await until(() => times(one, '先核对 README') === before + 1 || (words(`${card(one)} .st-told q`) === '先核对 README' && words(`${card(one)} .st-told small`) === '下一步前发送'), 5000);
  await step('say-sent', [['sent-note', () => noted], ['sent-here', () => field() === null && getState().active === BENCH && tabs() === had && draftOf(one).text === '']]);
  const heard = await until(() => times(one, '先核对 README') === before + 1 && !present(`${card(one)} .st-told small`), 12_000);
  await pause(400);

  // ---------- one that waits
  const waiting = boxOf('.b-below').top;
  click(key(asks));
  await until(() => field() !== null, 2000);
  await pause(500);
  const hint = field()?.placeholder;
  await step('say-waits', [['sent-once', () => heard && times(one, '先核对 README') === before + 1], ['waits-hint', () => hint === '补充说明，批准后发送'], ['waits-keys', () => all(`${card(asks)} .b-acts .btn`).length >= 2], ['say-high', () => boxOf('.b-below').top === waiting], ['say-inside', sayInside], ['all-in-line', () => aligned('.b-above')]]);
  write('发布后把版本号记下来');
  press('Enter');
  const after = await until(() => words(`${card(asks)} .st-told small`) === '批准后发送', 3000);
  const short = await begin('stage: short 核对说明');
  await until(() => present(`${card(short)}[data-slim]`), 12_000);
  await pause(900);
  await step('stage-4', [['say-keys', keysApart], ['all-in-line', () => aligned('.b-above')]]);
  await pause(500);
  click(`${card(asks)} .b-acts .btn`);
  const read = await until(() => times(asks, '发布后把版本号记下来') === 1, 8000);

  // The line that waited is folded by now.
  await until(() => !present(`${card(asks)}[data-state="waiting"]`), 4000);
  await pause(500);
  const folded = boxOf('.b-below').top;
  click(key(short));
  await until(() => field() !== null, 2000);
  await pause(700);
  await step('say-over', [['waits-heard', () => after && read], ['say-high', () => boxOf('.b-below').top === folded], ['say-inside', sayInside], ['all-in-line', () => aligned('.b-above')]]);
  write('/goal ');
  press('Enter');
  await until(() => present('.st-say .goal-line'), 2000);
  write('把三处说明写进 README');
  await pause(300);
  await step('say-goal', [['goal-line', () => present('.st-say .goal-line') && sayInside()], ['all-in-line', () => aligned('.b-above')]]);
  write('');
  press('Backspace');
  await until(() => !present('.st-say .goal-line'), 2000);
  write('stage: steps 再核对一遍');
  press('Enter');
  const goes = await until(() => present(`${card(short)}:not([data-slim])`), 8000);

  // ---------- more of them
  const more = [await begin('stage: steps 压缩首页图片'), await begin('stage: behind 每分钟同步一次文档')];
  await until(() => more.every((its) => present(card(its))), 8000);
  await openLine(more[0]!);
  await pause(900);
  await step('stage-6', [['over-goes', () => goes], ['say-keys', keysApart], ['all-in-line', () => aligned('.b-above')]]);
  click(key(two));
  await until(() => field() !== null, 2000);
  await pause(500);
  await step('say-row-empty', [['say-focus', () => document.activeElement === field()], ['say-high', () => boxOf(card(two)).height === 56], ['say-inside', sayInside], ['all-in-line', () => aligned('.b-above')]]);
  const data = new DataTransfer();
  data.items.add(await drawnFile('首页截图.png', 900, 600, '#3d6fd6', '#101a30'));
  data.items.add(new File(['x'.repeat(48_000)], 'build.log', { type: 'text/plain' }));
  field()!.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: data }));
  await until(() => all('.st-say .with-rail > *').length === 2, 4000);
  write('按这张截图核对首页，日志里的两处告警一起处理');
  await pause(300);
  await step('say-row', [['row-with', () => all('.st-say .with-rail > *').length === 2], ['say-inside', sayInside], ['all-in-line', () => aligned('.b-above')]]);
  setPrefs({ theme: 'light', language: 'en' });
  await pause(500);
  if (field() === null) click(key(two));
  await until(() => field() !== null, 2000);
  await pause(300);
  await step('say-light', [['draft-there', () => field()?.value.startsWith('按这张截图') === true], ['say-inside', sayInside], ['all-in-line', () => aligned('.b-above')]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await pause(300);
  for (const [name, width] of [['say-1000', 1000], ['say-520', 520]] as const) {
    await sizeAside(width, 860);
    await pause(400);
    if (field() === null) click(key(two));
    await until(() => field() !== null, 2000);
    field()!.scrollIntoView({ block: 'center' });
    await pause(300);
    await step(name, [['say-keys', keysApart], ['say-inside', sayInside], ['say-lines', saysAll], ['all-in-line', () => aligned('.b-above')]]);
  }
  await sizeAside(1440, 900);
  if (field() === null) click(key(two));
  await until(() => field() !== null, 2000);
  press('Enter');
  await until(() => field() === null, 2000);
  await hang(painted('dusk'));
  await until(() => present(`${card(two)} .st-with`), 5000);
  await pause(500);
  await step('stage-wall', [['say-keys', keysApart]]);
  setPrefs({ theme: 'dark' });
  await begin('stage: asks 发布命令行的预览版', 'ask');
  for (const [n, its] of ['核对接口超时', '整理依赖清单', '改写安装说明', '补上错误码', '合并两份配置', '核对翻译', '清理旧的脚本', '更新截图', '核对发布清单', '统计告警'].entries()) if (all('.st-nodes > .st-card').length < 16) await begin(`stage: ${n % 3 === 2 ? 'short' : 'steps'} ${its}`);
  while (all('.st-nodes > .st-card').length < 16) {
    await begin('stage: steps 核对更多说明');
    await pause(300);
  }
  await pause(1200);
  const lines = (): HTMLElement[] => all('.st-nodes > .st-card:not([hidden])');
  const low = (): boolean => lines().filter((its) => its.dataset['open'] === undefined).every((its) => its.offsetHeight === 40);
  document.querySelector('.gg-box')?.scrollIntoView({ block: 'end', behavior: 'instant' });
  await pause(300);
  await step('stage-16', [['dense-low', low], ['dense-all', () => lines().length === 16 && lines().at(-1)!.getBoundingClientRect().bottom - lines()[0]!.getBoundingClientRect().top - lines().reduce((more, its) => more + Math.max(0, its.offsetHeight - 40), 0) <= window.innerHeight - document.querySelector('.tabs')!.getBoundingClientRect().bottom], ['say-keys', keysApart], ['all-in-line', () => aligned('.st-nodes')], ['all-whole', () => whole('.b-above')]]);
  click(key(more[0]!));
  await until(() => field() !== null, 2000);
  write('图片压缩后核对首页的加载时间');
  await pause(400);
  await step('say-dense', [['say-high', low], ['say-inside', sayInside], ['say-focus', () => document.activeElement === field()]]);
  // Of a kind the one written on is not: it stays, with those of that kind.
  click('.st-sifts [data-kind="over"]');
  await pause(300);
  await step('say-sift', [['sift-stays', () => lines().some((its) => its.dataset['node'] === more[0]) && lines().every((its) => its.dataset['node'] === more[0] || its.dataset['state'] === 'over') && field()?.value === '图片压缩后核对首页的加载时间']]);
  write('');
  press('Escape');
  await until(() => field() === null, 2000);
  const over = lines().length;
  /** The keys are on a card that is seen, not on this one. */
  const keysOn = (not: string): boolean => {
    const at = document.activeElement?.closest<HTMLElement>('.st-card');
    return at != null && at.dataset['node'] !== not && present(card(at.dataset['node']!));
  };
  const keysThere = keysOn(more[0]!);
  await step('stage-sift', [['sift-keys', () => keysThere], ['sift-only', () => over > 0 && lines().every((its) => its.dataset['state'] === 'over') && document.querySelector('.st-sifts [data-kind="over"]')?.getAttribute('aria-pressed') === 'true' && words('.st-sifts [data-kind="over"]').endsWith(` ${String(over)}`)], ['all-in-line', () => aligned('.b-above')]]);
  click('.st-lead > button');
  await pause(300);
  await step('sift-head', [['sift-back', () => lines().length === 16 && (document.activeElement?.closest<HTMLElement>('.st-card')?.dataset['state'] ?? '') === 'waiting' && !present('.st-sifts [aria-pressed="true"]')]]);
  // The last of its kind goes: all of them stand there again.
  click('.st-sifts [data-kind="waiting"]');
  await pause(200);
  const single = lines().length === 1;
  await openLine(document.querySelector<HTMLElement>('.st-card[data-state="waiting"]')!.dataset['node']!);
  click('.st-card[data-state="waiting"] .b-acts .btn');
  await step('sift-none', [['sift-frees', () => single && lines().length > 1]]);
  click('.st-sifts [data-kind="busy"]');
  await pause(300);
  // The first of all is not among those looked at.
  const [ends, next] = lines().map((its) => its.dataset['node']!) as [string, string];
  document.querySelector<HTMLElement>(`${card(ends)} .st-name`)?.focus();
  await actions.stop(ends);
  const out = await until(() => !present(card(ends)), 8000);
  await pause(300);
  await step('sift-gone', [['sift-on', () => out && document.activeElement !== null && document.activeElement === document.querySelector(`${card(next)} .st-name`)]]);
  click('.st-sifts [aria-pressed="true"]');
  await pause(200);
  setPrefs({ theme: 'light', language: 'en' });
  await pause(500);
  await step('stage-16-light', [['dense-low', low], ['say-keys', keysApart]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  for (const [name, width] of [['stage-16-1000', 1000], ['stage-16-520', 520]] as const) {
    await sizeAside(width, 860);
    await pause(400);
    await step(name, [['say-keys', keysApart], ['all-whole', () => whole('.b-above')]]);
  }
  // Written in a line of one row, which becomes one of two as the window is made narrow.
  await sizeAside(1000, 860);
  const thin = lines().find((its) => its.dataset['state'] === 'busy')!.dataset['node']!;
  click(key(thin));
  await until(() => field() !== null, 2000);
  write('按这张截图核对首页，日志里的两处告警一起处理');
  await pause(300);
  await sizeAside(520, 860);
  field()?.scrollIntoView({ block: 'center' });
  await pause(400);
  await step('say-dense-520', [['say-lines', saysAll], ['say-inside', sayInside]]);
  write('');
  press('Escape');
  for (const its of getState().summaries.filter((all) => all.running === true)) await actions.stop(its.id);
  for (const its of getState().questions) await actions.stop(its.session);
  for (const its of await jobsOn()) if (its.session === more[1]) await stopJob(its);
  for (const its of waited) await actions.ask({ kind: 'keep-session', session: its, archived: false });
  await sizeTo(...was);
  actions.activate(one);
  await pause(300);
};
