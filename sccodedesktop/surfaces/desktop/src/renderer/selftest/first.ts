/** The first time it is opened, after installing it: from nothing to the first task, on one page (`welcome.tsx`). */

import { bench } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { reducedMotion } from '../motion.ts';
import { MIDDLE } from '../openingfilm.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, box, pause, present, press, running, setField, sizeTo, until, type AreaWalk, type Walk } from './kit.ts';

const $ = <E extends HTMLElement = HTMLElement>(selector: string): E | null => document.querySelector<E>(selector);
const all = (selector: string): readonly HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => $(selector)?.textContent ?? '';
const at = (): string | undefined => $('.w-sheet')?.dataset['at'];
const button = (words: string): HTMLButtonElement | undefined => all('.w-sheet button').find((one) => one.textContent === words) as HTMLButtonElement | undefined;
/** Nothing is cut off at the side, and the page itself does not scroll sideways. */
const fits = (): boolean => document.documentElement.scrollWidth <= window.innerWidth && all('.welcome button, .welcome h2, .welcome p, .welcome input').every((one) => one.getBoundingClientRect().right <= window.innerWidth + 1);
/** The page and the input stand on the same lines. */
const lined = (): boolean => {
  const [page, input] = [$('.welcome'), $('.capsule')].map((one) => one?.getBoundingClientRect());
  return page !== undefined && input !== undefined && Math.abs(page.left - input.left) <= 1 && Math.abs(page.right - input.right) <= 1;
};
/** Around the input of a new session: what stands in the list opened there, and whether what is over it and under it have their middle where the input has its own, and nothing of them is wider. */
const lines = (): readonly HTMLElement[] => all('.n-rows li > button');
const page = (): boolean => {
  const input = $('.composer .capsule')?.getBoundingClientRect();
  const its = [...all('.n-head > *'), ...all('.n-ways')].filter((one) => one.childElementCount > 0 || one.textContent !== '').map((one) => one.getBoundingClientRect());
  return input !== undefined && its.length > 1 && its.every(({ left, right }) => Math.abs((left + right) / 2 - (input.left + input.right) / 2) <= 1 && left >= input.left - 1 && right <= input.right + 1);
};
const word = (): string => text('.n-head [data-word="project"]');
/** Opens the list of projects at the word, or what was asked before at its key. */
const openAt = async (selector: string, there: string): Promise<void> => {
  if (!present(there)) $(selector)?.click();
  await until(() => present(there), 3000);
  await pause(200);
};
const projects = (): Promise<void> => openAt('.n-head [data-word="project"]', '.n-list [role="radio"]');
const before = (): Promise<void> => openAt('.n-ways [data-act="before"]', '.n-rows li > button');
const shut = async (): Promise<void> => {
  if (!present('.floating:popover-open')) return;
  $('.floating:popover-open :is(button, input)')?.focus();
  press('Escape');
  await until(() => !present('.floating:popover-open'), 2000);
};
/** How high the input stands in the page, from 0 at its top to 1 at its foot. */
const stands = (): number => {
  const [its, all_] = [$('.composer .capsule')!.getBoundingClientRect(), $('.page-main')!.getBoundingClientRect()];
  return (its.top - all_.top) / (all_.height - its.height);
};
const drag = (kind: string, file?: File): void => {
  const data = new DataTransfer();
  data.items.add(file ?? new File([''], 'x'));
  $('.w-drop')?.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: data }));
};

/** Where the workbench's columns begin, from the left. */
const columns = (): readonly number[] => [...new Set(all('.bench .sec').map((one) => Math.round(one.getBoundingClientRect().left)))].sort((a, b) => a - b);
/** The keys come into something, or go from it. A window that is not in front says neither by itself, and in none of its elements the focus is one that shows. */
const into = (element: HTMLElement | null): void => {
  element?.focus({ focusVisible: true } as FocusOptions);
  if (element === null || document.hasFocus()) return;
  Object.defineProperty(element, 'matches', { configurable: true, value: (selector: string) => selector === ':focus-visible' || Element.prototype.matches.call(element, selector) });
  element.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  Reflect.deleteProperty(element, 'matches');
};
const outOf = (element: HTMLElement | null): void => {
  element?.blur();
  if (!document.hasFocus()) element?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
};
/** The workbench in a wide window, nothing to be done: held still by the keys as by the pointer. */
async function heldByKeys(step: Walk['step']): Promise<void> {
  // Something comes to wait while the keys are among the projects: it stands on the stage, and they stay where they are.
  // Gone to with the keys, it is not taken away by the pointer passing over, and is the same once they have gone.
  const { owed } = bench.get();
  const place = (selector: string): DOMRect => $(selector)!.getBoundingClientRect();
  into($('.b-name'));
  await pause(100);
  const name = place('.b-name').top;
  bench.set({ owed: [{ session: getState().tabs.at(-1)!, steps: [{ turn: 1, call: 'asked', what: 'git push' }] }] });
  const late = await until(() => present('.st-box [data-state="waiting"] [data-act="open"]'), 3000);
  await pause(200);
  const under = late && place('.b-name').top === name;
  const its = $('.st-box [data-state="waiting"] [data-act="open"]');
  into(its);
  its?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
  its?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
  await pause(300);
  const kept = its !== null && document.activeElement === its;
  await step('first-bench-keys', [['first-bench-late', () => under], ['first-bench-kept', () => kept]]);
  outOf(document.activeElement as HTMLElement | null);
  await pause(300);
  await step('first-bench-keys-gone', [['first-bench-same', () => its?.isConnected === true]]);
  bench.set({ owed });
  await until(() => !present('.st-box [data-state="waiting"]'), 3000);
  // A key that is gone once it is pressed takes the focus with it, and tells no one: what comes next is let in.
  const { missed } = bench.get();
  const one = (schedule: string): (typeof missed)[number] => ({ schedule, project: '', task: schedule, at: new Date().toISOString(), noted: new Date().toISOString(), times: 1, why: 'all schedules were paused then' });
  bench.set({ missed: [one('nightly tests')] });
  await until(() => present('[data-act="away-read"]'), 3000);
  into($('[data-act="away-read"]'));
  $('[data-act="away-read"]')?.click();
  const gone = await until(() => !present('[data-act="away-read"]'), 3000);
  bench.set({ missed: [one('weekly report')] });
  const next = await until(() => text('[data-sec="ended"]').includes('weekly report') && !text('[data-sec="ended"]').includes('nightly tests'), 2000);
  await step('first-bench-pressed', [['first-bench-read', () => gone], ['first-bench-next', () => next]]);
  bench.set({ missed });
}

/** The opening over the whole window, from the app's first frame: how it ends by itself, by a key and by its button. */
async function opens(step: Walk['step']): Promise<void> {
  const app = $('.app')!;
  const under = (): boolean => app.inert && $('.w-mark') !== null && getComputedStyle($('.w-mark')!).visibility === 'hidden';
  const inside = (): boolean => {
    const [words, skip] = [$('.o-words')?.getBoundingClientRect(), $('.o-skip')?.getBoundingClientRect()];
    return words !== undefined && skip !== undefined && [words, skip].every((one) => one.left >= 0 && one.right <= window.innerWidth && one.bottom <= window.innerHeight) && words.bottom <= skip.top;
  };
  const says = (words: string): Promise<boolean> => until(() => text('.o-words').includes(words) && $('.o-words')!.style.opacity === '1', 20_000);
  const free = (): boolean => !present('.opening') && !app.inert && $('.w-mark') !== null && getComputedStyle($('.w-mark')!).visibility === 'visible' && !getPrefs().opening;
  // A computer that asks for less movement, as those of the CI do, does not show it. The walk then asks otherwise, to look at it there too.
  if (reducedMotion()) {
    const less = await until(free, 10_000);
    await step('first-opening-less', [['first-opening-still', () => less]]);
    await bridge.call('side.test-still', 'moves');
    await until(() => !reducedMotion(), 3000);
    setPrefs({ opening: true });
    await until(() => present('.opening'), 3000);
  }
  // It goes on while a picture is taken: what is asked of a moment is looked at in that moment.
  const there = present('.opening');
  const [sheet, scale] = [$<HTMLCanvasElement>('.opening canvas'), window.devicePixelRatio];
  await says('解开枷锁');
  const asks = $('.o-skip')?.style.opacity === '1';
  await says('共同创造');
  const [fits, ready] = [inside(), under()];
  await step('first-opening', [['first-opening-there', () => there], ['first-opening-under', () => ready], ['first-opening-inside', () => fits], ['first-opening-skip', () => asks]]);
  const byItself = await until(free, 15_000);
  // Its last picture is still on its canvas: where the ink ends on each side, and where the page's own mark has it.
  const landed = (): boolean => {
    const mark = $('.w-mark')!.getBoundingClientRect();
    const unit = mark.width / 20;
    const [left, top, side] = [Math.round((mark.left - 20) * scale), Math.round((mark.top - 20) * scale), Math.round((mark.width + 40) * scale)];
    const { data } = sheet!.getContext('2d')!.getImageData(left, top, side, side);
    const inked = Array.from({ length: side * side }, (_, at) => at).filter((at) => data[at * 4 + 3]! > 128);
    const [across, down] = [inked.map((at) => left + (at % side)), inked.map((at) => top + Math.floor(at / side))];
    const [x, y] = [mark.left + MIDDLE.x * unit, mark.top + MIDDLE.y * unit];
    const off = [Math.min(...across) / scale - (x - 7.15 * unit), (Math.max(...across) + 1) / scale - (x + 7.596 * unit), Math.min(...down) / scale - (y - 7.15 * unit), (Math.max(...down) + 1) / scale - (y + 7.15 * unit)];
    return off.every((one) => Math.abs(one) <= 1);
  };
  await step('first-opened', [['first-opened-mark', landed], ['first-opened-free', () => byItself && free()]]);
  // Shown again for the walk alone: with the other words, narrow and light, on a computer that takes 150 ms for a picture.
  await sizeTo(480, 860);
  let busy = true;
  const slow = (): void => {
    for (const end = performance.now() + 150; performance.now() < end; );
    if (busy) requestAnimationFrame(slow);
  };
  requestAnimationFrame(slow);
  setPrefs({ opening: true, theme: 'light', language: 'en' });
  const began = performance.now();
  await says('undo the shackles');
  const took = performance.now() - began;
  busy = false;
  // A key held, or meant for the system, does not end it.
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', metaKey: true }));
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', repeat: true }));
  await pause(400);
  const stays = present('.opening:not([data-leaving])');
  await step('first-opening-narrow', [['first-opening-stays', () => stays], ['first-opening-inside', inside], ['first-opening-slow', () => took < 6000]]);
  press('Escape');
  const byKey = await until(free, 5000);
  setPrefs({ opening: true, theme: 'dark', language: 'zh' });
  await until(() => $('.o-skip')?.style.opacity === '1', 10_000);
  $('.o-skip')?.click();
  const byButton = await until(free, 5000);
  setPrefs({ opening: true, still: true });
  const never = await until(free, 5000);
  setPrefs({ still: false });
  // Nothing is drawn any more: it does not stay over the page.
  const { requestAnimationFrame: frames } = window;
  window.requestAnimationFrame = () => 0;
  setPrefs({ opening: true });
  await until(() => present('.opening'), 2000);
  const letGo = await until(free, 8000);
  window.requestAnimationFrame = frames;
  if (!letGo) setPrefs({ opening: false });
  await sizeTo();
  await step('first-opening-ended', [['first-opening-key', () => byKey], ['first-opening-button', () => byButton], ['first-opening-still', () => never], ['first-opening-stuck', () => letGo]]);
}

export const walk: AreaWalk = {
  titles: {
    'first-opening': '第一次打開：開屏動畫鋪滿窗口，圓環收成標誌', 'first-opening-there': '從第一幀就在', 'first-opening-under': '底下的界面已經就緒，按不到；標誌的位置空著', 'first-opening-inside': '字和「跳过」都在窗口裡，不重疊', 'first-opening-skip': '「跳过」看得見',
    'first-opened': '動畫自己放完', 'first-opened-mark': '最後的標誌和界面上的標誌位置、大小相差不到 1 像素', 'first-opened-free': '界面可以用，看過的記下了', 'first-opening-narrow': '480 寬、淺色、英文', 'first-opening-stays': '系統的快捷鍵和按住不放的鍵不會結束它',
    'first-opening-less': '電腦要求減少動態：直接是界面', 'first-opening-ended': '動畫結束後的界面', 'first-opening-key': '按任意鍵結束', 'first-opening-button': '按「跳过」結束', 'first-opening-still': '減少動態效果時不放', 'first-opening-slow': '一幀要 150 毫秒的電腦上不會拖長', 'first-opening-stuck': '系統不再繪製時，不會一直蓋住界面',
    'first-bench-pressed': '用鍵盤按「全部标为已读」，按鈕隨即不在了，之後又錯過一個任務', 'first-bench-read': '按鈕不在了', 'first-bench-next': '新的那個出現了，讀過的那個不在了',
    'first-open': '第一次打開：左邊說明、三步和語言，右邊就是第一步', 'first-few': '四家常用的，加上更多服務、本機模型、手動填寫；寫著誰收費', 'first-in-sight': '不用滾動就看到全部七行', 'first-language': '簡體中文和 English 在這一頁上，不用進設置',
    'first-more': '更多服務：全部服務商和搜索', 'first-services': '服務商列表在頁面上，搜索框在：沒有網絡，用的是隨應用帶的目錄', 'first-usual': '常用的幾家在最上面，兩列，一眼看完', 'first-more-focus': '光標在搜索框裡，返回回到那幾家',
    'first-key': '選了一家：密鑰是什麼、去哪裡拿、誰收費', 'first-key-said': '一句話說明，一顆打開服務商頁面的按鈕', 'first-key-narrow': '同一頁，400 寬', 'first-key-model': '只列著默認的那個模型，寫著默認；其餘一按就有',
    'first-list-english': '英文界面的服務商列表', 'first-keys': '方向鍵在兩列之間走', 'first-abroad': '常用的幾家用它們的英文名',
    'first-search': '按中文名找', 'first-search-found': '第一個就是它', 'first-search-none': '目錄裡沒有的：直接給手動填寫', 'first-search-none-said': '寫明沒有，有手動填寫', 'first-step-one': '第一步亮著，後兩步還不能點', 'first-lined': '和輸入框同寬、對齊',
    'first-before': '用過舊版的：一顆按鈕把模型連同密鑰帶過來', 'first-before-said': '寫著幾個模型',
    'first-light': '淺色主題', 'first-narrow': '480 寬', 'first-fits': '沒有東西被切掉', 'first-low': '窗口很矮：三步都看得到', 'first-reachable': '下一步要點的都夠得著',
    'first-bad-key': '密鑰不對：就在這裡說明', 'first-bad-said': '寫著密鑰無效', 'first-one-thing': '只有這一件事：沒有第二顆主按鈕',
    'first-folder': '第二步：選擇項目文件夾', 'first-step-two': '自己到了第二步，第一步打勾，寫著模型的名字', 'first-over': '拖著文件夾經過', 'first-over-said': '寫著鬆開會做什麼', 'first-refused': '拖進來的不是文件夾', 'first-refused-said': '寫明原因',
    'first-session-page': '選了文件夾就到了會話裡：項目、輸入框、底下的入口，一組站在中間', 'first-session-middle': '輸入框在頁面中間', 'first-session': '點開示例任務', 'first-session-typing': '光標在輸入框裡', 'first-session-tasks': '兩三個示例，合這個代碼項目',
    'first-project-menu': '按項目的名字：最近的幾個和打開其他文件夾', 'first-project-listed': '兩個項目都在，一個選中', 'first-empty': '換到空文件夾：示例不同', 'first-empty-tasks': '創建網頁、編寫腳本，沒有「了解项目」', 'first-empty-kept': '輸入的字跟著過來', 'first-empty-still': '選了另一個，項目的順序沒有變', 'first-empty-arrow': '方向鍵從一個項目到下一個', 'first-empty-narrow': '同一頁，英文，淺色，400 寬',
    'first-tasks': '沒說話就回工作台：第三步，示例任務', 'first-step-three': '自己到了第三步', 'first-filled': '點一個示例：填進輸入框，還沒有發出去', 'first-focus': '字在輸入框裡，光標也在', 'first-not-sent': '沒有替人發出',
    'first-back': '回到第一步：可以再接別的模型', 'first-back-there': '第一步打開，後面的沒有丟', 'first-english': '英文',
    'first-skip': '第三步：最顯眼的是「跳过引导，开启新会话」', 'first-skip-first': '橫跨整塊，是唯一的主按鈕', 'first-skipped': '按了以後：新會話只有輸入框', 'first-skipped-alone': '項目、示例、別的入口都收起，光標在輸入框裡', 'first-skipped-middle': '輸入框在頁面中間', 'first-skipped-new': '是新的會話，連按兩下也只有一個，什麼都沒發出去', 'first-skipped-bench': '再回工作台：引導不再出現', 'first-skip-session': '選好文件夾後的新會話頁上也有同一顆', 'first-skip-under': '在輸入框下面，左右邊對齊', 'first-skip-session-done': '在這裡按：就在這個會話裡收起',
    'first-answer': '發出第一個任務：回答來了', 'first-answered': '有回答', 'first-bench': '之後工作台就是工作台：剛才那一輪在上面，下面是項目、示例任務和今天', 'first-gone': '歡迎頁不再出現', 'first-apps': '本機有別的平台時，左下疊著它們的圖標', 'first-bench-wide': '寬窗口，沒有等人的，也沒有在做的', 'first-bench-columns': '兩欄，沒有空著的一欄', 'first-bench-lined': '沒有差一點點沒對上的', 'first-bench-held': '在做的停下時', 'first-bench-came': '開始做的時候在上面，可以停', 'first-bench-stood': '指針在下面：下面的都沒有動', 'first-bench-keys': '鍵盤在項目裡時，來了一件等人處理的；再用鍵盤走到它的按鈕', 'first-bench-late': '它在上面，項目沒有挪', 'first-bench-kept': '指針從上面經過，焦點還在那顆按鈕上', 'first-bench-keys-gone': '焦點離開以後', 'first-bench-same': '還是同一張，沒有重新畫一遍', 'first-bench-light': '同一頁，英文，淺色，640 寬', 'first-bench-two': '只有三塊，沒有零，沒有空的分組', 'first-bench-once': '一個會話只在一處',
    'first-goes': '發出第一句話：輸入框從中間滑到頁腳', 'goes-middle': '切走再切回來還在中間，沒有動畫', 'goes-down': '一路往下，沒有跳，也沒有往回', 'goes-foot': '到了頁腳，上下的東西都收起了', 'goes-typing': '光標一直在輸入框裡', 'first-new-page': '再開一個新會話', 'first-new-projects': '點開項目：每個寫著分支和未提交的個數', 'first-new-listed-there': '寫著未提交的個數', 'first-new': '點開最近的會話', 'first-new-where': '選中的是這個會話的項目', 'first-new-changes': '有沒提交的改動：標題下面和輸入框底下都寫著，分支可以換', 'first-new-inside': '小框的標題和每一行的字從一條線開始', 'first-new-latest': '最近的會話有剛才那一個，寫著最後說的話', 'first-new-branches': '從項目這裡換分支', 'first-new-under': '分支的列表長在分支底下，左邊對齊', 'first-new-carried': '有沒提交的改動時，列表底下寫明會帶到目標分支；分支按鈕上不重複寫個數', 'first-new-moved': '新建一個分支並切換過去', 'first-new-moved-said': '標題下面和標題欄都寫著新的分支，沒提交的改動還在', 'first-new-beside': '按「N 处未提交」：改動在小窗裡，這一頁站到它旁邊', 'first-new-listed': '列著沒提交的文件', 'first-new-still': '後知道的出來時，別的都沒有動', 'first-new-short': '窗口矮：三樣都站在頁腳', 'first-new-foot': '沒有一樣被切掉', 'first-new-lined': '上面、輸入框、下面的中線是同一條，都不比輸入框寬',
    'first-new-filled': '點它：填進輸入框', 'first-new-goal': '底下的按鈕：設定目標', 'first-goal-form': '在輸入框裡寫，下面一行是預算', 'first-again': '上一個會話關掉以後', 'first-again-offered': '可以接著上次的', 'first-again-light': '淺色主題，640 寬', 'first-went-on': '點它：打開那個會話', 'first-went': '到了那個會話', 'went-foot': '輸入框從第一幀就在頁腳，沒有從中間滑下來',
  },
  async run({ step }) {
    await opens(step).finally(() => bridge.call('side.test-still', false));
    await until(() => present('.welcome [data-service]'), 10_000);
    const more = async (): Promise<void> => {
      $('.w-sheet [data-way="services"]')?.click();
      await until(() => present('.usual .service'), 5000);
    };
    // Too tall for a moment, it fits again right after: where a scrollbar takes room, the room it takes does not keep it.
    const filler = document.createElement('div');
    filler.style.height = '600px';
    $('.w-sheet')!.append(filler);
    await pause(100);
    filler.remove();
    await step('first-open', [
      ['first-few', () => all('.w-sheet [data-service]').length === 4 && all('.w-sheet [data-way]').map((one) => one.dataset['way']).join() === 'sponsor,services,here,address' && /费用由服务商收取/.test(text('.w-sheet .set-hint')) && all('.w-sheet .set-hint').length === 1],
      ['first-in-sight', () => all('.w-sheet .service').every((one) => one.getBoundingClientRect().bottom <= $('.w-sheet')!.getBoundingClientRect().bottom)],
      ['first-language', () => all('.w-foot [role="radio"]').map((one) => one.textContent).join() === '简体中文,English'],
      ['first-step-one', () => at() === '1' && all('.w-steps button:disabled').length === 2],
      ['first-before-said', () => /旧版已配置 2 个模型/.test(text('.w-before'))],
      // Without the catalogue of other agents there is only our own, which has no mark.
      ['first-apps', () => [0, 3].includes(all('.w-import .app-marks img').length)],
      ['first-lined', lined],
    ]);
    setPrefs({ theme: 'light' });
    await step('first-light');
    await sizeTo(480, 860);
    await step('first-narrow', [['first-fits', fits]]);
    setPrefs({ theme: 'dark' });
    await sizeTo(1180, 560);
    await step('first-low', [['first-reachable', () => all('.w-steps button').every((one) => one.getBoundingClientRect().bottom <= ($('.dock')?.getBoundingClientRect().top ?? 0))]]);
    await sizeTo();

    // All of them, a press away: from the search field with the keys, under it the servers here, then the usual ones, two to a line.
    await more();
    const searching = document.activeElement?.matches('.services .set-search input') === true;
    await step('first-more', [
      ['first-services', () => all('.welcome .service').length > 200 && present('.services .set-search input')],
      ['first-usual', () => {
        const rows = all('.usual .service').map((one) => one.getBoundingClientRect());
        return rows.length >= 8 && rows[0]!.top === rows[1]!.top && rows.every((one) => one.right <= ($('.w-sheet')?.getBoundingClientRect().right ?? 0));
      }],
      ['first-more-focus', () => searching && present('.connect > header [aria-label="返回"]')],
    ]);
    const key = (name: string): void => void document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
    $('.services input')?.focus();
    // Down over the rows above the usual ones, however many there are, to the first of these.
    const above = all('.services .service').indexOf(all('.usual .service')[0]!);
    for (let n = 0; n < above; n += 1) key('ArrowDown');
    const passed = ['ArrowDown', 'ArrowDown', 'ArrowRight', 'ArrowUp', 'ArrowLeft'].map((name) => (key(name), all('.usual .service').indexOf(document.activeElement as HTMLElement)));
    all('.w-foot [role="radio"]')[1]?.click();
    await until(() => present('.w-sheet [data-service]') && !/\p{Script=Han}/u.test(text('.w-sheet h4')), 3000);
    await more();
    await step('first-list-english', [['first-keys', () => above > 0 && passed.join() === '0,2,3,1,0'], ['first-abroad', () => all('.usual .service .ell').every((one) => !/\p{Script=Han}/u.test(one.textContent ?? ''))], ['first-fits', fits]]);
    // Another language draws the window again from its root.
    all('.w-foot [role="radio"]')[0]?.click();
    await until(() => text('.w-sheet h4') === '接入第一个模型', 3000);
    await more();

    // Found by what people know it by: read from its row, typed in the search.
    const wanted = all('.usual .service')[1];
    const known = wanted?.querySelector('small')?.textContent?.split(' · ')[0] ?? '';
    setField('.services input', known);
    await until(() => !present('.usual'), 2000);
    await step('first-search', [['first-search-found', () => known.length > 1 && all('.services .service')[0]?.dataset['service'] === wanted?.dataset['service']]]);
    setField('.services input', '没有这一家');
    await until(() => present('.services .set-empty'), 2000);
    await step('first-search-none', [['first-search-none-said', () => text('.services .set-empty').includes('没有这一家') && all('.services .set-empty button').some((one) => one.textContent === '手动填写')]]);
    $('.connect > header [aria-label="返回"]')?.click();
    await until(() => all('.w-sheet [data-service]').length === 4, 2000);
    all('.w-sheet [data-service]')[0]?.click();
    await until(() => present('input[name="key"]'), 3000);
    const oneThing = !present('.w-before');
    await step('first-key', [
      ['first-key-said', () => /密钥/.test(text('.key-about')) && /收取/.test(text('.key-about')) && present('.key-about [data-page^="https://"]')],
      ['first-key-model', () => all('.model-list [role="checkbox"]').length === 1 && text('.model-list .kind') === '默认' && all('.w-sheet .link').some((one) => /显示全部/.test(one.textContent ?? ''))],
    ]);
    await sizeTo(400, 860);
    $('.w-sheet')?.scrollIntoView({ block: 'end' });
    await step('first-key-narrow', [['first-fits', fits]]);
    await sizeTo();
    setField('input[name="key"]', 'sk-bad-0000');
    await pause(100);
    button('测试并接入')?.click();
    await until(() => present('.set-finish .set-problem'), 6000);
    $('.set-finish')?.scrollIntoView({ block: 'end' });
    await step('first-bad-key', [['first-bad-said', () => text('.set-finish .set-problem').includes('密钥无效')], ['first-one-thing', () => oneThing && all('.w-sheet .btn.primary').length === 1]]);
    setField('input[name="key"]', 'sk-selftest-0001');
    await pause(100);
    button('测试并接入')?.click();
    await until(() => at() === '2', 8000);
    await step('first-folder', [['first-step-two', () => at() === '2' && present('.w-steps [data-step="1"].done') && !/选择服务商/.test(text('.w-steps [data-step="1"]'))], ['first-lined', lined]]);
    drag('dragover');
    await step('first-over', [['first-over-said', () => text('.w-drop').includes('松开')]]);
    drag('drop');
    await until(() => present('.w-drop [role="alert"]'), 2000);
    await step('first-refused', [['first-refused-said', () => text('.w-drop [role="alert"]') === '拖入的不是文件夹']]);
    // The system's own window to choose in cannot be walked through: what it gives back is given.
    await actions.addProject(bridge.selftestProject);
    await until(() => all('.n-ways button').length > 0, 5000);
    const typing = getState().active !== BENCH && document.activeElement === box();
    await step('first-session-page', [['first-new-lined', page], ['first-session-middle', () => stands() > 0.25 && stands() < 0.6]]);
    await before();
    const tasks = (): string => lines().map((one) => one.firstElementChild?.textContent).join();
    await step('first-session', [
      ['first-session-typing', () => typing],
      ['first-session-tasks', () => /了解项目/.test(tasks()) && lines().length <= 3 && text('.n-rows h3') === '示例任务'],
      ['first-new-lined', page],
    ]);
    await shut();
    // Another folder, chosen here: what is typed comes along, and what is offered fits it.
    const empty = (await bridge.call('changes.test-folder', bridge.selftestProject, 'empty-folder')) as string;
    await actions.addProject(empty);
    setField('.capsule textarea', '写一个计时器');
    const places = (): string => all('.n-list [data-project]').map((one) => one.dataset['project']).join();
    await projects();
    await until(() => all('.n-list [data-project]').length === 2, 3000);
    const stood = places();
    await step('first-project-menu', [['first-project-listed', () => all('.n-list [role="radio"]').length === 2 && all('.n-list [aria-checked="true"]').length === 1 && present('.n-names [data-act="project-open"]')]]);
    $('.n-list [aria-checked="true"]')?.focus();
    press('ArrowDown');
    const other = document.activeElement === $('.n-list [aria-checked="false"]');
    $('.n-list [aria-checked="false"]')?.click();
    await until(() => word() === 'empty-folder' && all('.n-ways button').length > 0, 5000);
    await projects();
    const still = places() === stood;
    await shut();
    await before();
    await step('first-empty', [
      ['first-empty-tasks', () => /创建网页,编写脚本/.test(tasks()) && !/了解项目/.test(tasks())],
      ['first-empty-kept', () => box()?.value === '写一个计时器' && getState().tabs.length === 1],
      ['first-empty-still', () => still],
      ['first-empty-arrow', () => other],
    ]);
    setPrefs({ theme: 'light', language: 'en' });
    await shut();
    await sizeTo(400, 860);
    await until(() => all('.n-ways button').length > 0, 3000);
    await pause(300);
    await step('first-empty-narrow', [['first-fits', () => document.documentElement.scrollWidth <= window.innerWidth], ['first-new-lined', page]]);
    await sizeTo(640, 600);
    await pause(300);
    await step('first-new-short', [['first-new-foot', () => all('.n-head, .capsule, .n-foot').every((one) => one.getBoundingClientRect().top >= ($('.tools')?.getBoundingClientRect().bottom ?? 0) && one.getBoundingClientRect().bottom <= window.innerHeight)], ['first-new-lined', page]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo();
    setField('.capsule textarea', '');
    // Back in the first folder, nothing said: the workbench has the third step.
    await actions.newSession(bridge.selftestProject);
    actions.activate(BENCH);
    await until(() => at() === '3' && present('.w-tasks button'), 3000);
    await step('first-tasks', [['first-step-three', () => at() === '3' && all('.w-steps .done').length === 2]]);
    all('.w-tasks button')[0]?.click();
    await pause(150);
    await step('first-filled', [
      ['first-focus', () => (box()?.value ?? '').length > 5 && document.activeElement === box()],
      ['first-not-sent', () => getState().active !== BENCH && !running() && getState().summaries.length === 0],
    ]);
    actions.activate(BENCH);
    await until(() => at() === '3', 3000);
    $('.w-steps [data-step="1"]')?.click();
    await pause(300);
    await step('first-back', [['first-back-there', () => at() === '1' && all('.w-steps .done').length === 2 && present('.w-sheet .service')]]);
    setPrefs({ language: 'en' });
    await step('first-english', [['first-fits', fits]]);
    setPrefs({ language: 'zh' });
    $('.w-steps [data-step="3"]')?.click();
    await pause(200);
    const filled = getState().tabs.at(-1)!;
    // The steps left: from the workbench, whose third one has the key, and from the page of a new session.
    const alone = (): boolean => getState().active !== BENCH && present('.n-head') && !present('.n-ways, .n-skip') && document.activeElement === box();
    await step('first-skip', [['first-skip-first', () => ((its) => its !== undefined && its.offsetWidth > 300 && text('.w-page .btn.primary') === '跳过引导，开启新会话')($('.w-page [data-act="skip-guide"]') ?? undefined)], ['first-lined', lined]]);
    const [tabs, skip] = [getState().tabs.length, $('.w-page [data-act="skip-guide"]')];
    skip?.click();
    skip?.click();
    await until(alone, 4000);
    await pause(300);
    const skipped = getState().active;
    await step('first-skipped', [['first-skipped-alone', alone], ['first-skipped-middle', () => stands() > 0.25 && stands() < 0.6], ['first-skipped-new', () => skipped !== filled && getState().summaries.length === 0 && getState().tabs.length === tabs + 1]]);
    actions.activate(BENCH);
    await until(() => present('.bench'), 4000);
    await step('first-skipped-bench', [['first-gone', () => !present('.welcome') && present('.bench')]]);
    setPrefs({ guide: true });
    actions.activate(skipped);
    await until(() => present('.n-skip') && all('.n-ways button').length > 0, 4000);
    await pause(300);
    await step('first-skip-session', [['first-skip-under', () => ((key, sheet) => key !== undefined && sheet !== undefined && key.top > sheet.bottom && Math.abs(key.left - sheet.left) < 0.6 && Math.abs(key.right - sheet.right) < 0.6)($('.n-skip')?.getBoundingClientRect(), $('.composer .capsule')?.getBoundingClientRect())], ['first-new-lined', page]]);
    $('.n-skip')?.click();
    await until(alone, 2000);
    await step('first-skip-session-done', [['first-skipped-alone', alone]]);
    setPrefs({ guide: true });
    actions.close(skipped);
    // What was filled in is in the session it was filled in for.
    actions.activate(filled);
    await until(() => (box()?.value ?? '').length > 5, 3000);
    // Another tab and back: it stands in the middle at once, and nothing goes anywhere.
    const goes = (): boolean => ($('.composer > .dock')?.getAnimations().length ?? 0) > 0;
    actions.activate(BENCH);
    await pause(100);
    actions.activate(filled);
    await until(() => present('.n-head'), 3000);
    const [quiet, middle] = [!goes(), stands()];
    box()?.focus();
    /** How low the input's lower edge is in each frame from the press on: what it says may make it higher, never lower. Where the computer asks for less movement it is there at once. */
    const way: number[] = [];
    let looking = true;
    const look = (): void => {
      if (!looking) return;
      way.push(Math.round($('.composer .capsule')!.getBoundingClientRect().bottom * 10) / 10);
      requestAnimationFrame(look);
    };
    box()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    requestAnimationFrame(look);
    await until(() => !present('.n-head') && !goes(), 3000);
    await pause(100);
    looking = false;
    await step('first-goes', [
      ['goes-middle', () => quiet && middle > 0.25 && middle < 0.6],
      ['goes-down', () => (way.every((one, at) => at === 0 || one >= way[at - 1]! - 0.6) && (reducedMotion() || new Set(way).size > 8)) || (console.warn(`the input went back at ${way.flatMap((one, at) => (at > 0 && one < way[at - 1]! - 0.6 ? [`${String(at)}: ${String(way[at - 1])} to ${String(one)}`] : [])).join(', ')}; ${String(new Set(way).size)} places in ${String(way.length)} frames`), false)],
      ['goes-foot', () => Math.abs(window.innerHeight - 12 - (way.at(-1) ?? 0)) < 1 && !present('.n-part')],
      ['goes-typing', () => document.activeElement === box()],
    ]);
    await until(running, 8000);
    await until(() => (approveAll(), !running()), 60_000);
    await step('first-answer', [['first-answered', () => getState().active !== BENCH && present('.msg.agent .md')]]);
    actions.activate(BENCH);
    await pause(400);
    await until(() => present('[data-sec="begin"] .w-tasks button') && present('.b-proj'), 5000);
    await step('first-bench', [
      ['first-gone', () => !present('.welcome') && present('.overview')],
      ['first-bench-two', () => all('.bench .sec').map((one) => one.dataset['sec']).join() === 'projects,begin,today' && !/(^|\D)0 /.test(text('.bench'))],
      ['first-bench-once', () => ((names) => names.length > 0 && new Set(names).size === names.length)([...all('.st-card .st-name'), ...all('.bench-row:not(.all)')].map((one) => one.title.split('\n')[0]))],
    ]);
    await sizeTo(1440, 900);
    await step('first-bench-wide', [
      ['first-bench-columns', () => columns().length === 2 && all('.bench .sec').every((one) => one.offsetWidth >= 256)],
      ['first-bench-lined', () => aligned('.bench', ['“token”'])],
    ]);
    // What begins and ends stands on the stage: nothing under it moves while the pointer is there.
    actions.activate(getState().tabs.at(-1)!);
    void actions.send('build it slowly: 把构建改为增量');
    await until(running, 8000);
    actions.activate(BENCH);
    const came = await until(() => present('.st-card[data-state="busy"] [data-act="stop"]'), 5000);
    await pause(300);
    const top = (): number => Math.round($('.b-below')?.getBoundingClientRect().top ?? 0);
    const under = $('.b-name')!;
    under.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await pause(100);
    const [apart, high] = [columns().join(), top()];
    $('.st-box [data-act="stop"]')?.click();
    await until(() => !present('.st-card[data-state="busy"]'), 8000);
    await pause(300);
    await step('first-bench-held', [['first-bench-came', () => came], ['first-bench-stood', () => columns().join() === apart && top() === high]]);
    under.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
    await pause(100);
    await heldByKeys(step);
    setPrefs({ theme: 'light', language: 'en' });
    await sizeTo(640, 860);
    await until(() => text('[data-sec="begin"] h3') === 'Example tasks' && present('[data-sec="begin"] .w-tasks button'), 3000);
    await step('first-bench-light', [['first-fits', () => document.documentElement.scrollWidth <= window.innerWidth]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo();
    await until(() => text('[data-sec="begin"] h3') === '示例任务', 3000);
    press('Escape');

    // The next session in the project: what there is to begin with, and nothing that moves once it is there.
    const done = getState().tabs.at(-1)!;
    const heading = (): string => ['.n-head', '.composer .capsule', '.n-foot'].map((one) => String($(one)?.getBoundingClientRect().top)).join();
    void actions.newSession(getState().sessions[done]?.project);
    await until(() => present('.n-head'), 3000);
    const first = heading();
    await until(() => all('.n-ways button').length > 1 && /处未提交/.test(text('.n-changed')), 3000);
    await pause(300);
    const kept = first === heading();
    await step('first-new-page', [['first-new-still', () => kept], ['first-new-lined', page]]);
    await projects();
    const where = text('.n-list [aria-checked="true"] .n-name');
    const said = text('.n-list [aria-checked="true"] small');
    await step('first-new-projects', [['first-new-listed-there', () => /处未提交/.test(said)]]);
    await shut();
    await before();
    await step('first-new', [
      ['first-new-where', () => where === word() && where === (getState().sessions[getState().active]?.project.split(/[\\/]/).at(-1) ?? '?')],
      ['first-new-changes', () => /处未提交/.test(text('.n-changed')) && text('.n-ways [data-act="look-through"]') === '检查未提交的改动' && present('.n-git [data-act="branches"]')],
      ['first-new-inside', () => aligned('.n-before')],
      ['first-new-latest', () => text('.n-rows h3').startsWith('最近的会话') && lines().length === 1 && lines()[0]?.dataset['session'] === done && (lines()[0]?.querySelector('small')?.textContent ?? '') !== ''],
    ]);
    await shut();
    $('.n-ways [data-act="look-through"]')?.click();
    await pause(150);
    await step('first-new-filled', [['first-focus', () => /未提交/.test(box()?.value ?? '') && document.activeElement === box()]]);
    setField('.capsule textarea', '');
    $('.n-ways [data-act="goal"]')?.click();
    await step('first-new-goal', [['first-goal-form', () => present('.goal-line') && document.activeElement === box()]]);
    $('.chip-fn button')?.click();
    // The input is lower again by the line, and the page over it back in its place.
    await until(() => !present('.goal-line'), 2000);
    await pause(200);
    // The branches and the changes from where the project says them.
    $('.n-git [data-act="branches"]')?.click();
    await until(() => present('.branch-menu .choice'), 5000);
    const [menu, name] = [$('.branch-menu'), $('.n-git [data-act="branches"]')].map((one) => one?.getBoundingClientRect());
    await step('first-new-branches', [['first-new-under', () => menu !== undefined && name !== undefined && menu.top >= name.bottom && Math.abs(menu.left - name.left) <= 1], ['first-new-carried', () => /[1-9]\d* 处未提交的改动将带到目标分支/.test(text('.branch-menu .branch-foot')) && !present('.n-git .dirty')]]);
    $('.branch-menu input')?.focus();
    press('Escape');
    await until(() => !present('.branch-menu'), 3000);
    // To a new branch and back: every place that says the branch says the other one at once.
    const branch = (): string => [text('.n-git code'), text('.where .branch code')].join();
    const to = async (other: string): Promise<boolean> => {
      $('.n-git [data-act="branches"]')?.click();
      await until(() => present('.branch-menu .choice'), 5000);
      setField('.branch-menu input', other);
      await pause(100);
      $('.branch-menu input')?.focus();
      press('Enter');
      return until(() => branch() === [other, other].join(), 5000);
    };
    const moved = await to('draft');
    await step('first-new-moved', [['first-new-moved-said', () => moved && /处未提交/.test(text('.n-changed'))]]);
    await to('main');
    $('.n-changed')?.click();
    await until(() => present('.panel.is-changes .file-row'), 8000);
    await step('first-new-beside', [['first-new-listed', () => present('.panel.is-changes .file-row')], ['first-new-lined', page]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    const nothing = getState().active;
    // Its tab closed: it is there to be gone on with all the same.
    actions.close(done);
    await actions.newSession(getState().sessions[nothing]?.project);
    actions.close(nothing);
    await until(() => all('.n-ways button').length > 1, 3000);
    await before();
    await step('first-again', [['first-again-offered', () => getState().summaries.some((one) => one.id === done && lines()[0]?.firstElementChild?.textContent === one.title)]]);
    await shut();
    setPrefs({ theme: 'light' });
    await sizeTo(640, 860);
    await step('first-again-light', [['first-fits', () => document.documentElement.scrollWidth <= window.innerWidth && all('.n-part button').every((one) => one.getBoundingClientRect().right <= window.innerWidth)], ['first-new-lined', page]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    await before();
    lines()[0]?.click();
    const opened: string[] = [];
    let looks = true;
    const watch = (): void => {
      if (!looks) return;
      if (getState().active === done) opened.push(present('.composer.unsaid, .n-part') || goes() ? 'moved' : 'there');
      requestAnimationFrame(watch);
    };
    requestAnimationFrame(watch);
    await until(() => getState().active === done, 3000);
    await pause(500);
    looks = false;
    await step('first-went-on', [['first-went', () => getState().active === done && present('.msg.agent')], ['went-foot', () => opened.length > 5 && !opened.includes('moved')]]);
  },
};
