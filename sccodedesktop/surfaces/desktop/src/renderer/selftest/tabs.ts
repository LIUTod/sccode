/** The self-test's part of the row of tabs from the keyboard and the middle button: closed and opened again, back to the last used (`selftest-seed/sessions.mjs`). */

import { projectOf } from '../belongs.ts';
import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { keep } from '../sessionacts.ts';
import { openSessions } from '../sessionsview.ts';
import { openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState } from '../store.ts';
import { aligned, inOtherFonts } from './aligned.ts';
import { approveAll, box, pause, present, running, setField, sizeTo, stands, typeIn, until, type AreaWalk, type Walk } from './kit.ts';

const mac = bridge.platform === 'darwin';
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const heard = (type: 'keydown' | 'keyup', key: string, held: KeyboardEventInit = {}): boolean => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent(type, { key, bubbles: true, cancelable: true, ...held }));
const reopen = (): void => void heard('keydown', 'T', { shiftKey: true, metaKey: mac, ctrlKey: !mac });
const controlTab = (shiftKey = false): void => void heard('keydown', 'Tab', { ctrlKey: true, shiftKey });
const letGo = (): void => void heard('keyup', 'Control');
const tabOf = (id: string): HTMLElement | null => document.querySelector(`.tab[data-session="${CSS.escape(id)}"]`);
const middle = (tab: HTMLElement | null): void => {
  tab?.dispatchEvent(new MouseEvent('mousedown', { button: 1, bubbles: true, cancelable: true }));
  tab?.dispatchEvent(new MouseEvent('auxclick', { button: 1, bubbles: true, cancelable: true }));
};

/** The row turned as a wheel does it, so far to the right. */
const turnRow = (by: number): void => void document.querySelector('.tab-list')?.dispatchEvent(new WheelEvent('wheel', { deltaY: by, bubbles: true, cancelable: true }));
/** Nothing of what tells a tab from others of its name is cut, and the name is seen before it. */
const besideWhole = (tab: HTMLElement | null): boolean => {
  const beside = tab?.querySelector('.beside');
  return beside != null && beside.scrollWidth <= beside.clientWidth && (tab?.querySelector('.name')?.clientWidth ?? 0) >= 46;
};
/** All of a tab is in the part of the row that is seen. */
const wholly = (id: string): boolean => {
  const [tab, list] = [tabOf(id)?.getBoundingClientRect(), document.querySelector('.tab-list')?.getBoundingClientRect()];
  return tab !== undefined && list !== undefined && tab.left >= list.left - 0.5 && tab.right <= list.right + 0.5;
};
/** The row as it is read: the sessions, and whatever else should stand there. */
const row = (): string => all('.tab-list > :not(.lens)').map((one) => one.dataset['session'] ?? `[${one.textContent}]`).join(' ');

/** The title bar, the tabs and the tools; a number in a pill of its own stands at the middle of the pill, not on the line of the words before it. */
const inLine = (): boolean => {
  const pills = all('.tools .badge').flatMap(({ textContent }) => [`baseline: “${textContent ?? ''}”`, `from “${textContent ?? ''}”`]);
  return ['.titlebar', '.tabs', '.tools'].map((part) => aligned(part, pills)).every(Boolean);
};

/** With the mouse itself, as a person does it. */
const mouse = (kind: 'mouseMove' | 'mouseDown' | 'mouseUp', x: number, y: number): Promise<unknown> => bridge.call('browser.selftest-mouse', kind, x, y);
/** To and fro between two sessions, one press each, anywhere on the tab, let go on it or beside it: the first press counts every time, and the words go into the input at once. */
async function pressed(step: Walk['step'], one: string, other: string): Promise<void> {
  const [missed, late]: [number[], number[]] = [[], []];
  let [typed, wanted] = [true, ''];
  // The press itself comes right after its pointer's: the session is in front by then.
  const goes = (): void => void (getState().active !== wanted && late.push(late.length));
  window.addEventListener('mousedown', goes, true);
  for (let n = 0; n < 24; n += 1) {
    const id = n % 2 === 0 ? one : other;
    const at = tabOf(id)!.getBoundingClientRect();
    const [x, y] = [at.left + 6 + ((n * 37) % (at.width - 50)), at.top + 1 + ((n * 11) % (at.height - 2))];
    await mouse('mouseMove', x, y);
    wanted = id;
    await mouse('mouseDown', x, y);
    await mouse('mouseUp', x, n % 4 < 2 ? y : y + 60);
    await pause(30);
    if (getState().active !== id) missed.push(n);
    typed &&= document.activeElement === box();
  }
  if (missed.length > 0) console.warn(`tabs: of 24 presses these did not switch: ${missed.join(' ')}`);
  window.removeEventListener('mousedown', goes, true);
  await step('tabs-pressed', [['tabs-once', () => missed.length === 0], ['tabs-at-once', () => late.length === 0], ['tabs-types', () => typed]]);
}
/** The folder of the session in front is in the title bar, and goes with it; what is done with it is in its menu, and its tabs are closed together from a tab's. */
async function folder(step: Walk['step'], id: string, other: string): Promise<void> {
  const said = (): string => document.querySelector('.where [data-tool="projects"] > span')?.getAttribute('title')?.split('\n')[0] ?? '';
  const escape = async (): Promise<void> => {
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await until(() => !present('.floating.menu'), 1500);
  };
  const [before, tabs] = [getState().active, getState().tabs];
  const wrong: string[] = [];
  for (const one of tabs) {
    actions.activate(one);
    await pause(60);
    if (said() !== projectOf(getState().sessions[one]!)) wrong.push(`${one}: ${said()}`);
  }
  for (const one of wrong) console.warn(`tabs: the title bar says another project: ${one}`);
  document.querySelector<HTMLElement>('.where [data-tool="projects"]')!.click();
  const opened = await until(() => present('.floating.menu'), 1500);
  const items = all('.floating.menu [role="menuitem"]').map((one) => one.dataset['item'] ?? '');
  // Where the window is dragged by a press never reaches the page.
  const reached = [...all('.tab-list'), ...all('.tab-list > .tab')].every((one) => getComputedStyle(one).getPropertyValue('-webkit-app-region') === 'no-drag');
  await step('tabs-folder', [['tabs-folder-follows', () => wrong.length === 0 && new Set(tabs.map((one) => projectOf(getState().sessions[one]!))).size === 2], ['tabs-folder-opens', () => opened && ['new', 'sessions', 'folder'].every((one) => items.includes(one))], ['tabs-reached', () => reached], ['tabs-in-line', inLine]]);
  await escape();
  const box = tabOf(id)!.getBoundingClientRect();
  tabOf(id)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: box.left + 20, clientY: box.top + 20 }));
  const item = (): HTMLElement | null => document.querySelector('.floating.menu [data-item="close-project"]');
  await until(() => item() !== null, 1500);
  const counted = item()?.textContent?.includes('2') === true;
  let left: string | undefined;
  await step('tabs-folder-closes', [['tabs-folder-its', () => {
    if (left === undefined) {
      item()?.click();
      left = [...new Set(getState().tabs.map((one) => projectOf(getState().sessions[one]!)))].join('|');
    }
    return counted && getState().tabs.length === 2 && left === other;
  }]]);
  for (const _ of [1, 2]) {
    const count = getState().tabs.length;
    reopen();
    await until(() => getState().tabs.length === count + 1, 3000);
  }
  actions.activate(before);
}

/** Each button at the top that opens something: one press opens it, the next closes it; and with it open, a press beside them closes it too. */
async function top(step: Walk['step']): Promise<void> {
  const press = async (x: number, y: number): Promise<void> => {
    for (const kind of ['mouseMove', 'mouseDown', 'mouseUp'] as const) await mouse(kind, x, y);
  };
  const open = (): boolean => document.querySelector('[popover="auto"]:popover-open') !== null;
  const moves = (): boolean => all('.titlebar, .tabs').some((one) => getComputedStyle(one).getPropertyValue('-webkit-app-region') === 'drag');
  const [wrong, seen]: [string[], string[]] = [[], []];
  for (const one of all('.titlebar button, .tab-add.more').filter((each) => each.checkVisibility() && each.getClientRects().length > 0)) {
    const box = one.getBoundingClientRect();
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
    const name = one.dataset['tool'] ?? one.dataset['act'] ?? one.className;
    seen.push(name);
    await press(x, y);
    if (!(await until(open, 1500))) wrong.push(`${name}: not opened by one press`);
    if (moves()) wrong.push(`${name}: the bar still moves the window over what is open`);
    await press(x, y);
    await pause(250);
    if (open()) wrong.push(`${name}: not closed by the next press`);
    await press(x, y);
    await until(open, 1500);
    await press(document.querySelector('.brand')!.getBoundingClientRect().right + 12, 20);
    await pause(250);
    if (open()) wrong.push(`${name}: not closed by a press on the bar`);
  }
  // From one that is open straight to the next: still one press each.
  const its = [...all('.tab-add.more'), ...all('.titlebar [data-tool="projects"]'), ...all('.tab-add.more')];
  for (const [n, one] of its.entries()) {
    const box = one.getBoundingClientRect();
    await press(box.left + box.width / 2, box.top + box.height / 2);
    await pause(250);
    if (one.getAttribute('aria-expanded') !== 'true' || !open()) wrong.push(`${one.className}: not opened while another was open (${String(n)})`);
  }
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  await pause(250);
  for (const one of wrong) console.warn(`top: ${one}`);
  await step('tabs-top', [['tabs-top-once', () => wrong.length === 0 && ['projects', 'new-ways'].every((one) => seen.includes(one))], ['tabs-top-moves', moves]]);
}

/** The sessions' rows share one menu: from that of one row straight to the next row's, by its button and by a right press, one press each. */
async function rows(step: Walk['step']): Promise<void> {
  await sizeTo(1100, 1000);
  openSessions();
  await until(() => all('.hist-row').length > 3, 5000);
  await pause(400);
  const wrong: string[] = [];
  const its = all('.hist-row').filter((one) => one.querySelector('.more') !== null);
  const spot = (row: HTMLElement, right: boolean): readonly [number, number] => {
    const [box, at] = [row.getBoundingClientRect(), row.querySelector('.more')!.getBoundingClientRect()];
    return [right ? box.left + 60 : at.left + at.width / 2, at.top + at.height / 2];
  };
  /** Nothing lies over where it is pressed: not the menu that is open. */
  const bare = (row: HTMLElement, right: boolean): boolean => row.contains(document.elementFromPoint(...spot(row, right)));
  let pairs = 0;
  const menu = (): HTMLElement | null => document.querySelector<HTMLElement>('.floating.menu:popover-open');
  const press = async (row: HTMLElement, right: boolean): Promise<void> => {
    const [x, y] = spot(row, right);
    await mouse('mouseMove', x, y);
    for (const kind of ['mouseDown', 'mouseUp'] as const) await bridge.call('browser.selftest-mouse', kind, x, y, 1, right);
    await pause(300);
  };
  const heardOf: string[] = [];
  const note = (event: Event): void => void heardOf.push(`${event.type}${event instanceof ToggleEvent ? `:${event.newState}` : ''}@${(event.target as Element).className.toString().slice(0, 14)}`);
  for (const kind of ['pointerdown', 'pointerup', 'contextmenu', 'click', 'toggle']) window.addEventListener(kind, note, true);
  for (const right of [false, true])
    for (const from of its.filter((one) => bare(one, right)).slice(0, 6)) {
      await press(from, right);
      const to = its.find((one) => one !== from && bare(one, right));
      if (to === undefined) {
        document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
        await until(() => menu() === null, 1500);
        continue;
      }
      pairs += 1;
      const first = menu()?.getAttribute('aria-label') ?? 'none';
      heardOf.length = 0;
      await press(to, right);
      const now = menu();
      if (now === null || !to.textContent!.includes(now.getAttribute('aria-label')!)) wrong.push(`${right ? 'right' : 'button'}: ${first} then ${now?.getAttribute('aria-label') ?? 'none'} for ${to.textContent!.slice(0, 10)}: ${heardOf.join(' ')}`);
      document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      if (!(await until(() => menu() === null, 1500))) wrong.push('Escape did not close it');
      await pause(100);
    }
  for (const kind of ['pointerdown', 'pointerup', 'contextmenu', 'click', 'toggle']) window.removeEventListener(kind, note, true);
  for (const one of wrong) console.warn(`rows: ${one}`);
  await step('tabs-rows', [['tabs-rows-once', () => pairs >= 4 && wrong.length === 0]]);
  closeSmallWindow();
  await sizeTo();
}

/** Two closed one after the other with the mouse resting on the cross: what its card says does not take the press, and no card comes up over the tab that slides under a pointer that has not moved. */
async function crossed(step: Walk['step'], plus: () => void): Promise<void> {
  const before = getState().tabs;
  for (const more of [1, 2]) {
    plus();
    await until(() => getState().tabs.length === before.length + more, 5000);
  }
  const cross = (): readonly [number, number] => {
    const at = tabOf(getState().active)!.querySelector('.x')!.getBoundingClientRect();
    return [at.left + at.width / 2, at.top + at.height / 2];
  };
  const press = async (): Promise<void> => {
    await mouse('mouseDown', ...cross());
    await mouse('mouseUp', ...cross());
  };
  // Only in a page that is in front does the browser say what came to lie under a pointer that rests.
  await bridge.call('work.focused', true);
  // The row has slid to where the new one stands: a card closes as it goes.
  await pause(600);
  const [x, y] = cross();
  await mouse('mouseMove', x - 12, y);
  await mouse('mouseMove', x, y);
  const rests = await until(() => present('.tab-card'), 3000);
  await step('tabs-cross', [['tabs-card-there', () => rests]]);
  await press();
  const one = await until(() => getState().tabs.length === before.length + 1, 3000);
  const moves = (): boolean => getComputedStyle(document.querySelector('.tabs')!).getPropertyValue('app-region') === 'drag';
  const held = !moves();
  await pause(900);
  const quiet = !present('.tab-card');
  await mouse('mouseMove', ...cross());
  const again = await until(() => present('.tab-card'), 3000);
  await press();
  const two = await until(() => getState().tabs.length === before.length, 3000);
  await mouse('mouseMove', innerWidth / 2, innerHeight / 2);
  const free = await until(moves, 1000);
  await bridge.call('work.focused', false);
  await step('tabs-crossed', [['tabs-cross-closes', () => one && two], ['tabs-cross-held', () => held && free], ['tabs-card-quiet', () => quiet], ['tabs-card-again', () => again]]);
}

/** Tabs of one project stand together, with nothing but sessions in the row; and one that waits, out of sight, is one press away. */
async function together(step: Walk['step'], plus: () => void): Promise<void> {
  // None that waits: the one that does is begun here.
  const kept = getState().summaries.filter((one) => one.archived === undefined && one.titleBy !== 'schedule' && !getState().questions.some((its) => its.session === one.id));
  const of = (project: string): string[] => kept.filter((one) => projectOf(one) === project).map((one) => one.id);
  const [web, api] = [...new Set(kept.map(projectOf))].filter((project) => of(project).length > 5) as [string, string];
  const [w, a] = [of(web), of(api)];
  actions.close(...getState().tabs);
  for (const id of [w[0]!, a[0]!]) await actions.open(id);
  // Where it stands, not where it is seen on its way there.
  const first = tabOf(a[0]!)!.offsetLeft;
  await actions.open(w[1]!);
  const grew = tabOf(a[0]!)!.offsetLeft > first;
  await actions.open(a[1]!);
  const placed = [w[0], w[1], a[0], a[1]].join(' ');
  await step('tabs-together', [['tabs-by-project', () => grew && row() === placed], ['tabs-in-line', inLine]]);
  await pressed(step, w[0]!, a[0]!);
  await crossed(step, plus);
  await folder(step, a[0]!, web);
  await top(step);
  await rows(step);
  await actions.open(a[1]!);
  // The keys go by what is seen; a new one comes to the end of its own, and none of the others goes anywhere.
  heard('keydown', '4', { metaKey: mac, ctrlKey: !mac });
  const third = getState().active === a[0]!;
  tabOf(a[0]!)?.focus();
  heard('keydown', 'ArrowLeft');
  const back = getState().active === w[1]!;
  plus();
  await until(() => getState().tabs.length === 5, 5000);
  const made = getState().active;
  const joined = getState().tabs.join(' ') === [w[0], w[1], made, a[0], a[1]].join(' ');
  heard('keydown', 'w', { metaKey: mac, ctrlKey: !mac });
  middle(tabOf(w[0]!));
  reopen();
  await until(() => getState().tabs.length === 4 && getState().active === w[0], 5000);
  await step('tabs-together-keys', [['tabs-keys-seen', () => third && back], ['tabs-joins', () => joined], ['tabs-same-place', () => row() === placed]]);
  setPrefs({ theme: 'light', language: 'en' });
  await sizeTo(1000);
  await step('tabs-together-en', [['tabs-by-project', () => row() === placed], ['tabs-in-line', inLine]]);
  // Two of one name, told apart by smaller words beside it; in the fonts of other systems too.
  const twins: string[] = [];
  while (twins.length < 2) {
    plus();
    await until(() => getState().tabs.length === 5 + twins.length, 5000);
    twins.push(getState().active);
  }
  await until(() => all('.tab .beside').length > 1 && present('.where .dirty'), 5000);
  // Nothing of what tells them apart is cut, and the name is seen beside it.
  const besides = (): boolean => twins.every((id) => besideWhole(tabOf(id)));
  let clear = besides();
  const level = await inOtherFonts(() => ((clear = besides() && clear), inLine()));
  await step('tabs-fonts', [['tabs-twins', () => all('.tab .beside').length > 1 && present('.where .dirty')], ['tabs-beside-whole', () => clear], ['tabs-in-line', () => inLine() && level]]);
  actions.close(...twins);
  setPrefs({ theme: 'dark', language: 'zh' });
  actions.close(a[0]!, a[1]!);

  // One waits for the person at the left end of a row that goes on past it, then at the right end.
  await actions.newSession(web);
  await actions.send('self-test: every kind of answer');
  await until(() => getState().questions.some((one) => one.session === getState().active), 20_000);
  const waits = getState().active;
  await sizeTo(800);
  for (const id of a.slice(0, 5)) await actions.open(id);
  const mark = (): HTMLElement | null => document.querySelector('.tab-waits');
  await until(() => mark() !== null, 3000);
  const plusAt = (): number => Math.round(document.querySelector('.tab-add')?.getBoundingClientRect().left ?? 0);
  const stood = plusAt();
  await step('tabs-waits-left', [['tabs-waits-there', () => mark()?.dataset['waits'] === waits && mark()?.classList.contains('before') === true && mark()?.querySelector('.dot.waiting') !== null && (mark()?.getAttribute('aria-label') ?? '').includes(tabOf(waits)?.querySelector('.name')?.textContent ?? '-')]]);
  mark()?.click();
  const went = await until(() => getState().active === waits && mark() === null, 3000);
  const steady = plusAt() === stood;
  // At the other end, turned to and away from by hand: the row says where it is as it moves.
  for (const id of w.slice(2, 6)) await actions.open(id);
  actions.close(waits);
  await actions.open(waits);
  actions.activate(w[0]!);
  turnRow(-1e5);
  const gone = await until(() => mark()?.classList.contains('after') === true, 3000);
  await step('tabs-waits-right', [['tabs-waits-went', () => went && steady], ['tabs-waits-after', () => gone && mark()?.dataset['waits'] === waits]]);
  turnRow((tabOf(waits)?.offsetLeft ?? 0) - 160);
  const seen = await until(() => mark() === null, 3000);
  await step('tabs-waits-seen', [['tabs-waits-in-sight', () => seen && getState().active === w[0]]]);
  // The mark at the end takes room from the row: the tab in front is whole all the same, one after the other as fast as they come, and in a narrower row.
  for (const id of getState().tabs) {
    actions.activate(id);
    await pause(40);
  }
  const last = getState().tabs.at(-1)!;
  const marked = await until(() => mark() !== null && wholly(last), 3000);
  await sizeTo(660, 860);
  await pause(500);
  await step('tabs-front-whole', [['tabs-front-in-sight', () => marked && mark() !== null && wholly(last)]]);
  // From the workbench, the tabs at the right gone: the row does not stand open where they were.
  actions.activate(BENCH);
  actions.close(...getState().tabs.filter((id) => id !== waits && id !== w[0]));
  await pause(500);
  await step('tabs-row-closed', [['tabs-row-there', () => wholly(getState().tabs[0]!) && wholly(waits) && mark() === null]]);
  actions.activate(waits);
  await until(() => (approveAll(), !running()), 60_000);
  await sizeTo();
}

export const walk: AreaWalk = {
  titles: {
    'tabs-together': '兩個項目各開兩個標籤：同一個項目的站在一起', 'tabs-by-project': '這一行只有會話，沒有文件夾名', 'tabs-in-line': '標題欄、標籤、工具行：沒有差一點點沒對上的',
    'tabs-pressed': '用鼠標在兩個會話之間來回點 24 次，每次只按一下', 'tabs-once': '每一下都切過去，鬆開時滑出標籤也算', 'tabs-at-once': '按下就切，不等鬆開', 'tabs-types': '切過去就能打字',
    'tabs-cross': '鼠標停在標籤的叉上，它的卡片打開着', 'tabs-card-there': '卡片出來了', 'tabs-crossed': '接着用鼠標按叉，關掉一個，再關一個', 'tabs-cross-closes': '每次一下就關', 'tabs-cross-held': '剛關掉時，原地再按一下不算按標題欄；鼠標移開，標題欄照樣拖動窗口', 'tabs-card-quiet': '關掉以後鼠標沒動，滑到下面來的標籤不彈卡片', 'tabs-card-again': '鼠標動了，卡片照常打開',
    'tabs-rows': '會話窗口：從一行的菜單直接點另一行的', 'tabs-rows-once': '點「更多」和右鍵都一樣，每次一下就換過去',
    'tabs-top': '標題欄和標籤行的每個按鈕：用鼠標按一下打開，再按一下收起，按旁邊也收起', 'tabs-top-once': '沒有哪一個要按兩下', 'tabs-top-moves': '都收起後，標題欄照樣拖動窗口',
    'tabs-folder': '文件夾在標題欄，跟著前面的會話換；它的菜單', 'tabs-folder-follows': '換到哪個會話，就寫哪個項目', 'tabs-folder-opens': '新建、查看它的會話、打開文件夾都在', 'tabs-reached': '這一行沒有哪一塊是拖動窗口的', 'tabs-folder-closes': '標籤的菜單', 'tabs-folder-its': '「關閉此項目的標籤」寫著個數，按了只關它的',
    'tabs-twin-moves': '同名的標籤開始運行，前面多出一個點', 'tabs-twin-one': '名字和旁邊的小字一起挪', 'tabs-twin-mark': '那個點確實是這時候來的',
    'tabs-alike-slides': '還在滑過去的時候改了名', 'tabs-wider-seen': '標籤變寬了，還是整個看得見',
    'tabs-fonts': '兩個同名的標籤；再換成別的系統的字體高度量一遍', 'tabs-twins': '名字旁邊寫著時間，標題欄寫著沒提交的改動', 'tabs-beside-whole': '時間沒有被切掉，名字也看得見', 'tabs-together-keys': '⌘1–9 和左右鍵照看得見的順序；新的一個到自己那一組的末尾', 'tabs-keys-seen': '⌘4 是第三個標籤，左鍵到它左邊那個', 'tabs-joins': '新會話在自己項目那一組的末尾，別的不動', 'tabs-same-place': '關掉再打開，還在原來的位置', 'tabs-together-en': '淺色、英文，1000 寬',
    'tabs-waits-left': '等我處理的標籤翻到看不見的地方：行末出現它的點和箭頭', 'tabs-waits-there': '是那個會話，箭頭朝著它在的一邊，讀屏有它的名字', 'tabs-waits-right': '在另一頭看不見時，箭頭朝另一邊', 'tabs-waits-went': '按一下就到了那個標籤，「+」沒有挪位置', 'tabs-waits-after': '是同一個會話，箭頭朝右', 'tabs-front-whole': '行末有記號，窗口再變窄：在前面的標籤還是完整的', 'tabs-front-in-sight': '一個接一個很快地換過去，最後一個整個看得見', 'tabs-row-closed': '在工作台上，右邊的標籤都關掉了', 'tabs-row-there': '剩下的兩個整個看得見，行末的記號收起', 'tabs-waits-seen': '翻到它看得見的地方', 'tabs-waits-in-sight': '行末的收起，在前面的標籤沒有換',
    'tabs-closed': '關掉三個標籤：命令鍵、中鍵、標籤的叉',
    'tabs-shut': '三個都不在，會話還在',
    'tabs-again': '連按三次重開：都回來了',
    'tabs-stood': '每個都在原來的位置，最後重開的在前面',
    'tabs-words': '輸入框裡沒發出去的字也還在',
    'tabs-menu': '標籤的菜單：關閉、關閉其他、關閉右側、重新打開，帶快捷鍵',
    'tabs-menu-items': '四項，快捷鍵照這個系統寫',
    'tabs-others': '關閉其他，再從「+」的菜單一個個打開',
    'tabs-ways': '「+」旁邊的箭頭：在哪個項目新建、打開文件夾、導入', 'tabs-ways-listed': '第一項是當前項目，下面是其他項目，再是打開文件夾和導入', 'tabs-ways-import': '選了另一個項目，再選導入', 'tabs-ways-there': '在那個項目裡開了會話；導入打開會話窗口的導入頁',
    'tabs-new-here': '「+」和 ⌘T：在前面這個會話的項目裡新建', 'tabs-new-latest': '工作台上是最近做過的項目', 'tabs-new-front': '會話在前面時是它的項目，按鈕和快捷鍵一樣',
    'tabs-one-left': '只剩一個',
    'tabs-order': '全部回來，順序和原來一樣',
    'tabs-tap': '輕按一下 ⌃Tab：回到上一個，再按一下又回來，不出現列表',
    'tabs-back-forth': '兩個之間來回',
    'tabs-held': '按住 ⌃Tab：最近用過的標籤，最近的在上',
    'tabs-listed': '列表按上次使用排，選中的是上一個',
    'tabs-stays': '還沒鬆開，頁面沒有切換',
    'tabs-held-light': '淺色、窄窗口',
    'tabs-held-in': '列表整個在窗口裡',
    'tabs-escaped': 'Esc：列表收起，什麼也沒換',
    'tabs-let-go': '鬆開：到選中的那個，焦點在輸入框',
    'tabs-chosen': '到了選中的那個',
    'tabs-from-bench': '在工作台上：回到上次用的那個',
    'tabs-bench': '從工作台回來',
    'tabs-alike': '三個同名的標籤：旁邊是各自的第一句話',
    'tabs-alike-words': '第一句話不同就寫第一句話，不寫時間', 'tabs-alike-whole': '那幾個字沒有被切掉，在前面的標籤整個看得見',
    'tabs-rename': '標籤的菜單：重命名，就在標籤裡改', 'tabs-own-items': '關閉之後是重命名、歸檔、刪除', 'tabs-rename-in': '輸入框在那個標籤裡，有焦點',
    'tabs-archived': '從標籤歸檔：標籤跟著收走，有「撤銷」', 'tabs-renamed': '回車後標籤換了名，焦點在標籤上', 'tabs-away': '會話在「已归档」，標籤沒了',
    'tabs-archive-undone': '按「撤銷」', 'tabs-back-too': '會話和標籤都回來',
    'rail-tips': '左邊的圖標：旁邊是名稱和快捷鍵',
    'rail-named': '每個都有名稱給讀屏，提示裡也有', 'rail-ssh': '服務器那一個寫 SSH，中英文一樣',
    'rail-keys': '工作台、會話、設置寫著快捷鍵，也告訴讀屏',
    'tabs-keys-listed': '設置 → 關於：快捷鍵裡有這兩條',
    'tabs-keys-shown': '兩條都在，照這個系統寫',
  },
  async run({ step }) {
    // Four of the sessions there are, and nothing else: the row as this walk knows it.
    const before = getState().active;
    actions.close(...getState().tabs);
    for (const { id } of getState().summaries.filter((one) => one.archived === undefined).slice(0, 4)) await actions.open(id);
    const ids = getState().tabs;
    const [a, b, c, d] = ids as [string, string, string, string];
    await actions.open(b);
    typeIn('还没有发出的一句话');
    await pause(100);

    // Closed three ways; then as many back as were closed.
    heard('keydown', 'w', { metaKey: mac, ctrlKey: !mac });
    middle(tabOf(d));
    tabOf(a)?.querySelector<HTMLElement>('.x')?.click();
    await pause(100);
    await step('tabs-closed', [['tabs-shut', () => getState().tabs.join() === c && ids.every((id) => getState().summaries.some((one) => one.id === id))]]);
    reopen();
    reopen();
    reopen();
    await until(() => getState().tabs.length === 4 && getState().active === b, 8000);
    await step('tabs-again', [['tabs-stood', () => getState().tabs.join() === ids.join() && getState().active === b], ['tabs-words', () => box()?.value === '还没有发出的一句话']]);
    typeIn('');

    const menuOf = async (on: Element | null): Promise<void> => {
      const at = on?.getBoundingClientRect();
      on?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: (at?.left ?? 0) + 30, clientY: (at?.bottom ?? 0) - 6 }));
      await until(() => present('.floating.menu'), 3000);
      await pause(200);
    };
    const items = (): string[] => all('.floating.menu [role="menuitem"]').map((one) => one.dataset['item'] ?? '');
    middle(tabOf(d));
    await menuOf(tabOf(b));
    await step('tabs-menu', [['tabs-menu-items', () => items().filter((id) => !['rename', 'archive', 'delete', 'close-project'].includes(id)).join() === 'close,close-others,close-after,reopen' && ['close', 'reopen'].map((id) => document.querySelector(`.floating.menu [data-item="${id}"] .menu-key`)?.textContent).join() === (mac ? '⌘W,⌘⇧T' : 'Ctrl+W,Ctrl+Shift+T')]]);
    document.querySelector<HTMLElement>('[data-item="close-others"]')?.click();
    await until(() => getState().tabs.length === 1, 3000);
    const left = getState().tabs.join() === b;
    for (let more = 0; more < 3; more += 1) {
      await menuOf(document.querySelector('.tab-add'));
      document.querySelector<HTMLElement>('[data-item="reopen"]')?.click();
      await until(() => getState().tabs.length === more + 2, 5000);
    }
    await step('tabs-others', [['tabs-one-left', () => left], ['tabs-order', () => getState().tabs.join() === ids.join()]]);

    // Beside the button for a new session: in which project, or from another app.
    document.querySelector<HTMLElement>('.tab-add.more')?.click();
    await until(() => present('.floating.menu'), 3000);
    await pause(200);
    const [ways, elsewhere] = [items(), document.querySelector<HTMLElement>('.floating.menu [data-item^="new:"]')?.dataset['item']?.slice(4)];
    await step('tabs-ways', [['tabs-ways-listed', () => ways[0] === 'new' && ways.includes('open-folder') && ways.includes('import') && elsewhere !== undefined && !ways.includes('new:')]]);
    document.querySelector<HTMLElement>('.floating.menu [data-item^="new:"]')?.click();
    await until(() => getState().tabs.length === 5, 5000);
    const there = getState().sessions[getState().active]?.project;
    actions.close(getState().active);
    document.querySelector<HTMLElement>('.tab-add.more')?.click();
    await until(() => present('.floating:not([data-parting]) [data-item="import"]'), 3000);
    document.querySelector<HTMLElement>('.floating:not([data-parting]) [data-item="import"]')?.click();
    await until(() => present('.is-sessions .bring'), 3000);
    await step('tabs-ways-import', [['tabs-ways-there', () => there === elsewhere && present('.is-sessions .bring')]]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    // Begun without saying where: in the project of the session in front, by the button and by its key; on the workbench, in the one worked in last.
    const begunIn = async (from: string, begin: () => void): Promise<string | undefined> => {
      await actions.newSession(elsewhere);
      actions.close(getState().active);
      actions.activate(from);
      begin();
      await until(() => getState().tabs.length === 5, 5000);
      const { active, sessions } = getState();
      const made = sessions[active] === undefined ? undefined : projectOf(sessions[active]);
      actions.close(active);
      return made;
    };
    const plus = (): void => document.querySelector<HTMLElement>('.tab-add:not(.more)')?.click();
    // One of another project than that: which sessions these four are depends on what was walked before.
    const mine = ids.find((id) => projectOf(getState().sessions[id] ?? { project: '' }) !== elsewhere) ?? b;
    const here = projectOf(getState().sessions[mine] ?? { project: '' });
    const madeIn = [await begunIn(BENCH, plus), await begunIn(mine, plus), await begunIn(mine, () => void heard('keydown', 't', { metaKey: mac, ctrlKey: !mac }))];
    await step('tabs-new-here', [['tabs-new-latest', () => madeIn[0] === elsewhere], ['tabs-new-front', () => here !== elsewhere && madeIn[1] === here && madeIn[2] === here]]);

    await together(step, plus);
    actions.close(...getState().tabs);
    for (const id of ids) await actions.open(id);

    // Used in this order: c, a, d. Tapped, back and forth; held, the list.
    for (const id of [c, a, d]) await actions.open(id);
    controlTab();
    letGo();
    const back = getState().active === a;
    controlTab();
    letGo();
    await step('tabs-tap', [['tabs-back-forth', () => back && getState().active === d && !present('.switching')]]);
    controlTab();
    await until(() => present('.switching'), 2000);
    await step('tabs-held', [
      ['tabs-listed', () => all('.switch-row').map((one) => one.dataset['switch']).join() === [d, a, c, b].join() && document.querySelector<HTMLElement>('.switch-row[aria-selected="true"]')?.dataset['switch'] === a],
      ['tabs-stays', () => getState().active === d],
    ]);
    setPrefs({ theme: 'light' });
    await sizeTo(480);
    await step('tabs-held-light', [['tabs-held-in', () => ((at) => at !== undefined && at.left >= 0 && at.right <= window.innerWidth && at.bottom <= window.innerHeight)(document.querySelector('.switching')?.getBoundingClientRect())]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    heard('keydown', 'Escape', { ctrlKey: true });
    letGo();
    await pause(100);
    const stayed = !present('.switching') && getState().active === d;
    controlTab();
    controlTab();
    controlTab();
    controlTab(true);
    letGo();
    await pause(300);
    await step('tabs-let-go', [['tabs-escaped', () => stayed], ['tabs-chosen', () => getState().active === c && document.activeElement === box()]]);
    actions.activate(BENCH);
    await pause(200);
    controlTab();
    letGo();
    await step('tabs-from-bench', [['tabs-bench', () => getState().active === c]]);

    // Three of one project, each called by its first words, then named the same by hand: those words tell them apart.
    const folder = (path: string): string => path.split(/[\\/]/).at(-1) ?? '';
    // Two projects of other areas may be in folders of one name: the three are of one of them, not of both.
    const begun = getState().summaries.filter((one) => one.archived === undefined && one.titleBy === undefined && one.title !== '' && folder(one.project) === folder(bridge.selftestProject ?? ''));
    const ofOne = (project: string): typeof begun => [...new Map(begun.filter((one) => one.project === project).map((one) => [one.title.slice(0, 14), one])).values()].slice(0, 3);
    const alike = begun.map((one) => ofOne(one.project)).find((its) => its.length === 3) ?? [];
    for (const one of alike) await actions.open(one.id);
    for (const one of alike) await keep(one.id, { title: '接口限流' });
    await until(() => all('.tab .name').filter((one) => one.textContent === '接口限流').length === 3, 5000);
    await step('tabs-alike', [['tabs-alike-words', () => alike.length === 3 && alike.every((one) => { const beside = tabOf(one.id)?.querySelector('.beside')?.textContent ?? ''; return beside !== '' && one.title.startsWith(beside.replace(/…$/, '')); })], ['tabs-alike-whole', () => alike.every((one) => besideWhole(tabOf(one.id))) && wholly(getState().active)]]);
    // Called so while the row still slides to it: it gets wider on the way, and is in sight all the same.
    for (const { id } of [alike[2]!, alike[1]!]) await keep(id, { title: '' });
    actions.activate(alike[0]!.id);
    await pause(900);
    actions.activate(alike[2]!.id);
    for (const { id } of [alike[2]!, alike[1]!]) await keep(id, { title: '接口限流' });
    await until(() => tabOf(alike[2]!.id)?.querySelector('.beside') != null, 3000);
    await pause(900);
    const sighted = wholly(alike[2]!.id);
    await step('tabs-alike-slides', [['tabs-wider-seen', () => sighted]]);
    // A mark before the name comes: the name goes along with the words beside it, as one.
    const inTwin = (what: string): number => tabOf(alike[2]!.id)?.querySelector(what)?.getBoundingClientRect().left ?? NaN;
    const marked = (): boolean => tabOf(alike[2]!.id)?.querySelector(':scope > .dot') != null;
    const plain = !marked();
    const apart = await stands(() => inTwin('.twin-words > .name') - inTwin('.twin-words'), () => void actions.send('load: answer 2 600'), 1200);
    const spread = Math.max(...apart.map(Math.abs));
    const came = plain && marked();
    await actions.stop();
    await until(() => !running(), 5000);
    await step('tabs-twin-moves', [['tabs-twin-mark', () => came], ['tabs-twin-one', () => spread < 1 || (console.warn(`tabs: the name went ${spread.toFixed(1)} px from its words`), false)]]);
    for (const one of alike) await keep(one.id, { title: '' });

    // To its session, from its tab: named anew in its place; put away, the tab goes with it, and both come back.
    const its = alike[0]!.id;
    await menuOf(tabOf(its));
    const own = items().slice(-3).join();
    document.querySelector<HTMLElement>('[data-item="rename"]')?.click();
    await until(() => present('.tab .rename'), 3000);
    const inTab = document.activeElement?.closest('.tab') === tabOf(its);
    setField('.tab .rename', '限流的写法');
    await step('tabs-rename', [['tabs-own-items', () => own === 'rename,archive,delete'], ['tabs-rename-in', () => inTab]]);
    document.querySelector('.tab .rename')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const named = await until(() => tabOf(its)?.querySelector('.name')?.textContent === '限流的写法' && document.activeElement === tabOf(its), 3000);
    await menuOf(tabOf(its));
    document.querySelector<HTMLElement>('[data-item="archive"]')?.click();
    const away = await until(() => tabOf(its) == null && getState().summaries.some((one) => one.id === its && one.archived !== undefined), 3000);
    await step('tabs-archived', [['tabs-renamed', () => named], ['tabs-away', () => away && document.querySelector('.notices .banner')?.textContent?.includes('撤销') === true]]);
    document.querySelector<HTMLElement>('.notices .banner .link')?.click();
    await step('tabs-archive-undone', [['tabs-back-too', () => tabOf(its) != null && getState().summaries.some((one) => one.id === its && one.archived === undefined)]]);
    await keep(its, { title: '' });
    actions.close(...alike.map((one) => one.id).filter((id) => !ids.includes(id)));

    // The rail: each button says its name, and its key where it has one. A window out of sight has no focus and no pointer over it: the names are shown for the picture.
    const rail = (id: string): HTMLElement | null => document.querySelector(`.rail [data-rail="${id}"]`);
    const tips = all('.rail .tip');
    for (const tip of tips) tip.style.opacity = '1';
    await pause(300);
    const shown = (id: string): string => rail(id)?.querySelector('.tip')?.textContent ?? '';
    await step('rail-tips', [
      ['rail-named', () => all('.rail [data-rail]').length === 9 && all('.rail [data-rail]').every((one) => (one.getAttribute('aria-label') ?? '') !== '' && (one.querySelector('.name')?.textContent ?? '') !== '' && (one.querySelector<HTMLElement>('.name')?.scrollWidth ?? 99) <= 56)],
      ['rail-ssh', () => rail('servers')?.querySelector('.name')?.textContent === 'SSH' && rail('servers')?.getAttribute('aria-label') === 'SSH'],
      ['rail-keys', () => shown('bench') === (mac ? '⌘1' : 'Ctrl+1') && shown('sessions') === (mac ? '⌘K' : 'Ctrl+K') && shown('settings') === (mac ? '⌘,' : 'Ctrl+,') && rail('sessions')?.getAttribute('aria-keyshortcuts') === (mac ? 'Meta+K' : 'Control+K')],
    ]);

    for (const tip of tips) tip.style.removeProperty('opacity');

    openSettings('keys');
    await until(() => present('.set-keys'), 5000);
    document.querySelector('.set-keys')?.scrollIntoView({ block: 'center' });
    const caps = (): string[] => all('.set-keys kbd').map((one) => one.textContent ?? '');
    await step('tabs-keys-listed', [['tabs-keys-shown', () => (mac ? ['⌘⇧T', '⌃Tab', '⌃⇧Tab'] : ['Ctrl+Shift+T', 'Ctrl+Tab', 'Ctrl+Shift+Tab']).every((one) => caps().includes(one))]]);
    actions.closePanel();
    if (getState().summaries.some((one) => one.id === before)) await actions.open(before);
    else await actions.newSession(bridge.selftestProject);
  },
};
