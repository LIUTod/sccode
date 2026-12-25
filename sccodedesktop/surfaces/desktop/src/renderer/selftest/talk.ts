/** The conversation's walk: the thinking row, a link and its arrow on one line, a key waiting at the row's end, what was approved and how a turn ended in the middle, a new session from an earlier message. */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { approveAll, box, keyIn, pause, present, running, setField, show, sizeTo, typeIn, until, type AreaWalk, type Walk } from './kit.ts';

const all = <E extends HTMLElement>(selector: string): readonly E[] => [...document.querySelectorAll<E>(selector)];
const centre = (element: Element | undefined): number => {
  const at = element?.getBoundingClientRect();
  return at === undefined ? Number.NaN : at.left + at.width / 2;
};
const ground = (selector: string): string => (document.querySelector(selector) === null ? '' : getComputedStyle(document.querySelector(selector)!).backgroundColor);
const ended = async (): Promise<void> => {
  await until(running, 5000);
  await until(() => (approveAll(), !running()), 60_000);
  await pause(1200);
};

/** A picture made here, as a file dragged in would come: `noisy` makes it heavy. */
export async function drawnFile(name: string, width: number, height: number, from: string, to: string): Promise<File> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  const ground = context.createLinearGradient(0, 0, width, height);
  ground.addColorStop(0, from);
  ground.addColorStop(1, to);
  context.fillStyle = ground;
  context.fillRect(0, 0, width, height);
  return new File([await canvas.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' });
}
/** Files over the window, and let go there, as a person drags them in. */
export function drag(kind: 'dragover' | 'drop' | 'dragleave', files: readonly File[] = [], at: Element = document.querySelector('.chat')!): void {
  const carried = new DataTransfer();
  for (const file of files) carried.items.add(file);
  at.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: carried }));
}

/** What goes with the words and how the input stands at its sizes. */
/** A goal where the person is asked each time: the form says what comes of that, and offers 自动 for this goal alone. */
async function goalAlone({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  const mode = (): string | undefined => getState().sessions[getState().active]?.mode;
  actions.setPop('goal');
  await until(() => present('.goal-auto'), 3000);
  await step('talk-goal-form', [['talk-goal-asks', () => /默认/.test(document.querySelector('.goal-auto small')?.textContent ?? '') && document.querySelector('.goal-auto .switch')?.getAttribute('aria-checked') === 'false']]);
  // Another language draws the window anew, and a form with it: looked at before it is filled in.
  await sizeTo(480);
  setPrefs({ theme: 'light', language: 'en' });
  await pause(300);
  await step('talk-goal-english', [['talk-goal-fits', () => { const at = document.querySelector('.pop.goal')?.getBoundingClientRect(); return at !== undefined && at.left >= 0 && at.right <= innerWidth && at.top >= 0; }]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
  await until(() => present('.goal-auto .switch'), 3000);
  document.querySelector<HTMLButtonElement>('.goal-auto .switch')?.click();
  setField('.pop.goal textarea', 'look around');
  setField('.pop.goal .goal-budget input', '1');
  await until(() => document.querySelector<HTMLButtonElement>('.pop.goal .btn.primary')?.disabled === false, 2000);
  await step('talk-goal-auto', [['talk-goal-on', () => document.querySelector('.goal-auto .switch')?.getAttribute('aria-checked') === 'true']]);
  document.querySelector<HTMLButtonElement>('.pop.goal .btn.primary')?.click();
  await until(running, 5000);
  const during = mode();
  const asked = await until(() => getState().questions.some((question) => question.session === getState().active && question.kind === 'key') || !running(), 20_000) && running();
  await until(() => !running() && mode() === 'careful', 20_000);
  await pause(300);
  await step('talk-goal-over', [['talk-goal-ran-auto', () => during === 'ask' && !asked], ['talk-goal-back', () => mode() === 'careful' && /默认/.test(document.querySelector('.pick.mode')?.textContent ?? '')]]);
  void actions.goalState('ended');
}

async function input({ step }: Walk): Promise<void> {
  document.querySelector<HTMLButtonElement>('.capsule .round.add')?.click();
  await until(() => present('.fn.short .fn-item'), 3000);
  await step('talk-plus', [
    ['talk-plus-wide', () => Math.round(document.querySelector('.fn.short')?.getBoundingClientRect().width ?? 0) === 340],
    ['talk-plus-mention', () => /引用文件或会话/.test(all('.fn.short .fn-item')[1]?.textContent ?? '')],
  ]);
  document.querySelector<HTMLButtonElement>('.capsule .round.add')?.click();
  await until(() => !present('.fn.short'), 3000);
  const files = [await drawnFile('报错截图.png', 640, 420, '#3a4a66', '#1d2433'), await drawnFile('设计稿.png', 2600, 1800, '#e8e2d6', '#b9c4d6'), new File(['x'.repeat(86_000)], 'server.log', { type: 'text/plain' }), new File(['x'.repeat(1_200_000)], '接口说明.pdf', { type: 'application/pdf' })];
  // A drag goes on saying it is there, as the system does while the pointer is over the window.
  const over = setInterval(() => drag('dragover', files), 100);
  await until(() => present('.drop-veil'), 2000);
  await step('talk-drop', [['talk-drop-whole', () => { const veil = document.querySelector('.drop-veil')?.getBoundingClientRect(); return veil !== undefined && veil.width === innerWidth && veil.height === innerHeight; }], ['talk-drop-read', () => /^rgb\(/.test(getComputedStyle(document.querySelector('.drop-box')!).backgroundColor)]]);
  clearInterval(over);
  drag('drop', files);
  await until(() => all('.with-rail [role="listitem"]').length === 4, 5000);
  typeIn('看看截图里的报错，对照日志找原因');
  await step('talk-attached', [
    ['talk-drop-gone', () => !present('.drop-veil')],
    ['talk-attached-four', () => all('.with-picture').length === 2 && all('.with-file').length === 2],
    ['talk-attached-sizes', () => all('.with-file small').map((one) => one.textContent).join(',') === '86 KB,1.2 MB'],
    ['talk-attached-large', () => (document.querySelector('.shrink-note')?.textContent ?? '').startsWith('设计稿.png')],
  ]);
  await sizeTo(480);
  await step('talk-attached-narrow', [['talk-fits', () => fits()]]);
  await sizeTo();
  document.querySelector<HTMLButtonElement>('.with-picture .off')?.click();
  await until(() => all('.with-picture').length === 1, 2000);
  keyIn('Enter');
  await until(() => [...document.querySelectorAll<HTMLImageElement>('.msg.person .picture')].some((one) => one.naturalWidth > 0), 10_000);
  await step('talk-attached-sent', [
    ['talk-rail-gone', () => !present('.with-rail') && box()?.value === ''],
    ['talk-sent-sizes', () => all('.chip.sent small').map((one) => one.textContent).join(',') === '86 KB,1.2 MB'],
    ['talk-sent-smaller', () => [...document.querySelectorAll<HTMLImageElement>('.msg.person .picture')].some((one) => one.naturalWidth === 2000 && one.naturalHeight === 1385)],
  ]);
  await ended();

  // Let go over one session, with another in front before they are read.
  const here = getState().active;
  drag('drop', [await drawnFile('迟到的截图.png', 1800, 1400, '#3a4a66', '#1d2433'), new File(['x'.repeat(400_000)], 'late.log', { type: 'text/plain' })]);
  actions.activate(BENCH);
  await pause(1000);
  const elsewhere = present('.with-rail');
  actions.activate(here);
  await until(() => all('.with-rail [role="listitem"]').length === 2, 3000);
  await step('talk-dropped-late', [
    ['talk-late-not-there', () => !elsewhere],
    ['talk-late-here', () => all('.with-rail [role="listitem"]').length === 2],
  ]);
  while (present('.with-rail .off')) {
    document.querySelector<HTMLButtonElement>('.with-rail .off')?.click();
    await pause(100);
  }

  // The keys reach the input by Tab: it says so. The pointer does not leave a ring.
  document.querySelector<HTMLButtonElement>('.round.add')?.focus();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  box()?.focus();
  // Off screen the window never has the focus, and the page is told of none.
  if (!document.hasFocus()) box()?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  await step('talk-focus-keys', [['talk-ring', () => present('.capsule[data-keys]')]]);
  box()?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await until(() => !present('.capsule[data-keys]'), 2000);

  const lines = ['把列表接口改成分页：', '1. 默认每页 20 条，上限 100', '2. 返回里加 total 和 hasMore', '3. 旧的调用不带参数时行为不变', '4. 补上测试，覆盖越界和空结果'];
  typeIn(lines.join('\n'));
  await until(() => present('.expand'), 2000);
  await step('talk-lines', [['talk-expand', () => present('.expand')], ['talk-ring-gone', () => !present('.capsule[data-keys]')]]);
  typeIn(Array.from({ length: 14 }, (_, at) => `${String(at + 1)}. 一行说明`).join('\n'));
  await step('talk-lines-many', [['talk-eight-lines', () => box()?.clientHeight === 216 && (box()?.scrollHeight ?? 0) > 216]]);
  document.querySelector<HTMLButtonElement>('.expand')?.click();
  await until(() => present('.text-view textarea'), 2000);
  await step('talk-large', [['talk-large-open', () => document.activeElement === document.querySelector('.text-view textarea')]]);
  document.querySelector<HTMLButtonElement>('.text-view footer .btn.quiet')?.click();
  await until(() => !present('.text-view'), 2000);
  typeIn('');

  // Narrower and narrower: the number alone, the shield alone, the level without its word; + and send stay.
  const shown = (selector: string): boolean => present(selector);
  await sizeTo(570);
  await step('talk-560', [['talk-mode-said', () => all('.pick.mode > span').every((one) => one.getClientRects().length > 0)], ['talk-fits', () => fits()]]);
  await sizeTo(480);
  await step('talk-460', [['talk-mode-shield', () => !shown('.pick.mode > span') && shown('.pick.mode svg')], ['talk-add-send', () => shown('.round.add') && shown('.round.go')], ['talk-fits', () => fits()]]);
  await sizeTo();
}
const fits = (): boolean => document.documentElement.scrollWidth <= innerWidth && all('.capsule *').every((one) => one.closest('.sr-only, .hint') !== null || one.getClientRects().length === 0 || one.getBoundingClientRect().right <= innerWidth);

export const walk: AreaWalk = {
  titles: {
    'talk-goal-english': '目標表單：英文、淺色、480 寬', 'talk-goal-fits': '整張在窗口裡',
    'talk-goal-form': '目標表單：會話是「默认」時，一句後果和一個開關', 'talk-goal-asks': '說明在，開關關著', 'talk-goal-auto': '開關打開：說明換成「自动」的範圍', 'talk-goal-on': '開關開著',
    'talk-goal-over': '目標停止後，權限恢復為「默认」', 'talk-goal-ran-auto': '在做的時候是「自动」，沒有請求批准', 'talk-goal-back': '輸入框下寫著「默认」',
    'talk-plus': '「+」的菜單', 'talk-plus-wide': '寬 340', 'talk-plus-mention': '第二項是引用文件或會話',
    'talk-drop': '拖着文件經過窗口：整窗蓋一層', 'talk-drop-whole': '蓋住整個窗口', 'talk-drop-read': '提示有自己的實底，底下的字不透上來', 'talk-drop-gone': '鬆開後那一層沒了',
    'talk-attached': '附件：圖片 56 方的縮略圖，文件是寫明類型和大小的卡片，大圖寫明會縮小', 'talk-attached-four': '兩張圖、兩張卡', 'talk-attached-sizes': '類型和大小', 'talk-attached-large': '寫明哪一張較大',
    'talk-attached-narrow': '附件：480 寬', 'talk-fits': '沒有東西出界', 'talk-attached-sent': '發出去：圖片在氣泡裡，發的是縮小過的', 'talk-rail-gone': '附件條和字都空了', 'talk-sent-smaller': '長邊 2000', 'talk-sent-sizes': '文件寫名字和大小',
    'talk-dropped-late': '文件拖進一個會話，還沒讀完就換到工作台，再回來', 'talk-late-not-there': '工作台的輸入框裡沒有', 'talk-late-here': '兩個都在原來的會話裡',
    'talk-focus-keys': '用鍵盤走到輸入框：外面一圈強調色', 'talk-ring': '有一圈', 'talk-ring-gone': '鼠標點進去沒有',
    'talk-lines': '多行：右上角可以展開', 'talk-expand': '展開的按鈕', 'talk-lines-many': '十四行：最高八行，在裡面滾', 'talk-eight-lines': '停在八行高', 'talk-large': '展開成大的編輯框', 'talk-large-open': '焦點在裡面',
    'talk-560': '卡寬 560：權限的名字和檔位都在', 'talk-mode-said': '權限兩個詞都在', 'talk-460': '卡寬小於 460：權限只留盾牌', 'talk-mode-shield': '只有盾牌和箭頭', 'talk-add-send': '加號和發送還在',
    'talk-waiting': '等批准的一步：橙點和「待批准」在行的右端', 'talk-wait-right': '在行的右端', 'talk-wait-still': '橙點不動',
    'talk-thinking': '步驟之後思考：寫在工作行裡，右邊是秒數', 'talk-thinking-row': '同一行，不另起一行', 'talk-thinking-time': '秒數在右端', 'talk-stop-said': '空的輸入框寫明連按兩次 Esc 停止，沒有被截掉', 'talk-stop-large': '停止鍵的方塊 12 見方，在正中', 'talk-thought': '回答前的思考：和工作行同一種底', 'talk-thought-row': '和工作行同底同高',
    'talk-link': '外鏈：箭頭跟着字，句號跟着箭頭', 'talk-link-line': '箭頭不單獨佔一行', 'talk-bubble': '氣泡四角一樣圓',
    'talk-end': '一輪的收尾', 'talk-end-left': '和正文左對齊', 'talk-end-took': '寫著用時', 'talk-receipt': '本會話批准的回執', 'talk-receipt-centre': '回執在正中', 'talk-receipt-code': '命令有底色',
    'talk-rewrite-left': '改寫：撤銷還沒完成就去了別的標籤', 'talk-rewrite-others': '別的標籤的輸入框沒有多出文字', 'talk-rewrite-own': '文字在它自己的輸入框裡',
    'talk-acts': '說過的話下面：四個操作，都帶圖標', 'talk-acts-four': '复制、改写、从这里另开、回到这一轮之前',
    'talk-forked': '从这里另开：新標籤帶着此前的對話，這條內容在輸入框', 'talk-fork-tab': '多了一個標籤', 'talk-forked-twice': '同一條再另开一次：兩個同名的標籤', 'talk-fork-times': '寫着時間', 'talk-fork-apart': '時間沒有被截掉', 'talk-fork-named': '標籤是原會話的名字，寫着另開',  'talk-fork-words': '內容在輸入框裡', 'talk-fork-carries': '帶着此前的對話，不帶這一條',
  },
  async run(walk) {
    const { step } = walk;
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    await actions.send('look around');
    await ended();
    await actions.send('self-test: every kind of answer');
    await until(() => getState().questions.some((question) => question.session === getState().active && question.kind === 'key'), 10_000);
    const row = (): DOMRect | undefined => document.querySelector('.stretch-line:has(.step-wait)')?.getBoundingClientRect();
    await step('talk-waiting', [
      ['talk-wait-right', () => (row()?.right ?? 0) - (document.querySelector('.step-wait')?.getBoundingClientRect().right ?? -99) < 16],
      ['talk-wait-still', () => present('.step-wait .dot') && getComputedStyle(document.querySelector('.step-wait .dot')!, '::after').display === 'none'],
    ]);
    // A yes that is kept leaves a line of its own.
    for (const question of getState().questions) if (question.session === getState().active && question.kind === 'key') actions.answer(question.question, true, 'session');
    await until(() => /\d/.test([...document.querySelectorAll('.turn-line[data-as="thinking"] .step-time')].at(-1)?.textContent ?? ''), 10_000);
    // Looked at as it is seen: on a slow computer the thinking is over by the time its picture is taken.
    const inRow = present('.turn-line[data-as="thinking"] .object') && !present('.thought');
    const atEnd = (document.querySelector('.turn-line')?.getBoundingClientRect().right ?? 0) - ([...document.querySelectorAll('.turn-line .step-time')].at(-1)?.getBoundingClientRect().right ?? -99) < 16;
    const hint = document.querySelector<HTMLElement>('.capsule .hint');
    const stopSaid = hint !== null && hint.getClientRects().length > 0 && [...hint.querySelectorAll('kbd')].at(-1)?.textContent === 'Esc' && hint.scrollWidth <= hint.clientWidth;
    const stop = document.querySelector('.round.stop');
    // It comes in growing; a hidden window may not have drawn that yet.
    for (const one of stop?.getAnimations({ subtree: true }) ?? []) if (one.effect?.getComputedTiming().endTime !== Infinity) one.finish();
    const [round, square] = [stop?.getBoundingClientRect(), stop?.querySelector('svg rect')?.getBoundingClientRect()];
    const stopMiddle = round !== undefined && square !== undefined && Math.abs(round.left + round.width / 2 - square.left - square.width / 2) < 0.6 && Math.abs(round.top + round.height / 2 - square.top - square.height / 2) < 0.6 && square.width >= 11 && square.width <= 13;
    await step('talk-thinking', [['talk-thinking-row', () => inRow], ['talk-thinking-time', () => atEnd], ['talk-stop-said', () => stopSaid], ['talk-stop-large', () => stopMiddle]]);
    await ended();
    show('.thought');
    await step('talk-thought', [['talk-thought-row', () => ground('.thought') !== '' && ground('.thought') === ground('.msg.work') && document.querySelector('.thought-head')?.clientHeight === document.querySelector('.stretch-line')?.clientHeight]]);
    show('.msg.agent a.outward');
    await step('talk-link', [
      ['talk-link-line', () => all('.msg.agent a.outward').every((link) => getComputedStyle(link).display === 'inline' && ([...link.getClientRects()].at(-1)?.width ?? 0) > 18)],
      ['talk-bubble', () => new Set(['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].map((corner) => (document.querySelector('.bubble') === null ? corner : getComputedStyle(document.querySelector('.bubble')!)[corner as 'borderTopLeftRadius']))).size === 1],
    ]);
    const col = (): number => centre(document.querySelector('.col') ?? undefined);
    const last = (): HTMLElement | undefined => all('.msg.ended .foot-line').at(-1);
    last()?.scrollIntoView({ block: 'center' });
    await step('talk-end', [
      ['talk-end-left', () => Math.abs((last()?.firstElementChild?.getBoundingClientRect().left ?? 0) - (document.querySelector('.msg.agent .md')?.getBoundingClientRect().left ?? -9)) < 1.5],
      ['talk-end-took', () => /^用时 \d+ (?:秒|分)/.test(last()?.textContent ?? '')],
    ]);
    show('.msg.receipt');
    await step('talk-receipt', [
      ['talk-receipt-centre', () => { const parts = [...(document.querySelector('.msg.receipt')?.children ?? [])].map((one) => one.getBoundingClientRect()); return parts.length > 0 && Math.abs((parts[0]!.left + parts.at(-1)!.right) / 2 - col()) < 1.5; }],
      ['talk-receipt-code', () => ground('.msg.receipt code') !== 'rgba(0, 0, 0, 0)'],
    ]);
    const said = all('.msg.person').at(-1);
    said?.scrollIntoView({ block: 'center' });
    said?.querySelector<HTMLButtonElement>('.acts button')?.focus();
    await step('talk-acts', [['talk-acts-four', () => (said?.querySelectorAll('.acts > button').length ?? 0) === 4 && [...(said?.querySelectorAll('.acts > button') ?? [])].every((button) => button.querySelector('svg') !== null)]]);
    const tabs = getState().tabs.length;
    const from = getState().active;
    const named = document.querySelector('.tab.on .name')?.textContent ?? '';
    said?.querySelector<HTMLButtonElement>('[data-act="fork"]')?.click();
    await until(() => getState().tabs.length === tabs + 1 && (box()?.value ?? '') !== '', 5000);
    await step('talk-forked', [
      ['talk-fork-tab', () => getState().tabs.length === tabs + 1],
      ['talk-fork-named', () => named !== '' && document.querySelector('.tab.on .name')?.textContent === named && /^另开(?: |$)/.test(document.querySelector('.tab.on .beside')?.textContent ?? '')],
      ['talk-fork-words', () => box()?.value === 'self-test: every kind of answer'],
      ['talk-fork-carries', () => all('.msg.person').some((one) => one.textContent?.includes('look around') === true) && !all('.msg.person').some((one) => one.textContent?.includes('every kind') === true)],
    ]);
    // Another of the same message: two of one name and one kind, told apart by the time, which is read whole.
    const { active } = getState();
    await actions.open(from);
    await until(() => getState().active === from, 3000);
    const again = all('.msg.person').find((one) => one.textContent?.includes('every kind') === true);
    again?.querySelector<HTMLButtonElement>('[data-act="fork"]')?.click();
    await until(() => getState().tabs.length === tabs + 2 && (box()?.value ?? '') !== '', 5000);
    // As narrow as tabs get, with many open.
    const list = document.querySelector<HTMLElement>('.tab-list')!;
    list.style.maxWidth = '320px';
    document.querySelector('.tab.on')?.scrollIntoView({ inline: 'nearest' });
    await pause(300);
    await step('talk-forked-twice', [
      ['talk-fork-times', () => /^另开 \d\d:\d\d(?::\d\d| · \d+)?$/.test(document.querySelector('.tab.on .beside')?.textContent ?? '')],
      ['talk-fork-apart', () => { const mark = document.querySelector('.tab.on .beside'); return mark !== null && mark.scrollWidth <= mark.clientWidth; }],
    ]);
    list.style.maxWidth = '';
    await actions.open(active);
    await until(() => getState().active === active, 3000);
    typeIn('');
    await pause(100);
    // Words taken back while another tab is gone to: they are its own session's.
    actions.activate(from);
    await pause(300);
    all('.msg.person').find((one) => one.textContent?.includes('every kind') === true)?.querySelector<HTMLButtonElement>('.acts button[aria-haspopup="dialog"]')?.click();
    await until(() => document.querySelector<HTMLButtonElement>('.rewrite .btn.primary')?.disabled === false, 8000);
    document.querySelector<HTMLButtonElement>('.rewrite .btn.primary')?.click();
    actions.activate(active);
    const undone = await until(() => getState().sessions[from]?.lines.some((line) => line.kind === 'undo') === true, 8000);
    await pause(500);
    const others = box()?.value;
    actions.activate(from);
    await pause(300);
    await step('talk-rewrite-left', [
      ['talk-rewrite-others', () => undone && others === ''],
      ['talk-rewrite-own', () => box()?.value === 'self-test: every kind of answer'],
    ]);
    typeIn('');
    await actions.open(active);
    await until(() => getState().active === active, 3000);
    typeIn('');
    await input(walk);
    await goalAlone(walk);
  },
};
