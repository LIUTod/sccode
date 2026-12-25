/** The directory of a session (`spine.tsx`): four hundred turns beside a conversation that stays where it stood. */

import { bridge } from '../bridge.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { actions, getState, modelIn } from '../store.ts';
import { aligned } from './aligned.ts';
import { chat, pause, present, press, running, sizeTo, until, type AreaWalk } from './kit.ts';
import { keepNumbers } from './smooth.ts';

/** The sessions made for this walk (`selftest-seed/spine.mjs`): of four hundred turns, of six, of three, and of six after one taken back, with a note of the program's between them. */
const LONG = '20261103T010000Z-0410';
const SHORT = '20261103T020000Z-0411';
const THREE = '20261103T030000Z-0412';
const AFTER = '20261103T040000Z-0413';
const TURNS = 400;

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const box = (selector: string): DOMRect => document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
const row = (n: number): HTMLElement | null => document.querySelector(`.spine [data-turn="${String(n)}"]`);
const current = (): string => all('.spine [aria-current]').map((one) => one.dataset['turn']).join();
const middle = (one: DOMRect): number => (one.left + one.right) / 2;
const same = (a: number, b: number): boolean => Math.abs(a - b) <= 0.6;
/** Where the conversation's words and the input stand, and how wide they are. */
const stands = (): string => ['.chat .msg', '.dock .capsule'].map((one) => `${String(box(one).left)} ${String(box(one).width)}`).join();
/** The same with the directory taken away. */
const without = (): string => {
  const its = document.querySelector<HTMLElement>('.spine');
  if (its === null) return '';
  its.style.display = 'none';
  const place = stands();
  its.style.display = '';
  return place;
};
/** The mouse as the system gives it. */
const mouse = (kind: 'mouseMove' | 'mouseDown' | 'mouseUp' | 'wheel', x: number, y: number, more?: number): Promise<unknown> => bridge.call('browser.selftest-mouse', kind, x, y, more);
/** A real turn of the wheel at a place, `by` down: which of the two went, the conversation or the list. */
const wheel = async (x: number, y: number, by: number): Promise<string> => {
  const list = document.querySelector('.spine-list');
  const was = [chat()?.scrollTop ?? 0, list?.scrollTop ?? 0] as const;
  const went = (): string => [Math.abs((chat()?.scrollTop ?? 0) - was[0]) > 20 ? 'talk' : '', Math.abs((list?.scrollTop ?? 0) - was[1]) > 20 ? 'list' : ''].join('');
  await mouse('mouseMove', x, y);
  await pause(100);
  await mouse('wheel', x, y, -by);
  await until(() => went() !== '', 3000);
  // The other has had its chance to go too.
  await pause(300);
  return went();
};
/** Out of the way: a list the pointer is over is not brought to the turn being read. */
const aside = (): Promise<unknown> => mouse('mouseMove', window.innerWidth - 40, 300);
/** A real press at a place, as often as `times`: what took it, and what it selected. */
const pressAt = async (x: number, y: number, times: number): Promise<{ readonly took: string; readonly chosen: string }> => {
  let took = '';
  const heard = ({ target }: MouseEvent): void => void (took = (target as Element).closest('.spine') !== null ? 'spine' : (target as Element).closest('.chat') !== null ? 'talk' : 'other');
  window.addEventListener('mousedown', heard, true);
  document.getSelection()?.removeAllRanges();
  for (let n = 1; n <= times; n += 1) for (const kind of ['mouseDown', 'mouseUp'] as const) await mouse(kind, x, y, n);
  await pause(150);
  window.removeEventListener('mousedown', heard, true);
  const chosen = document.getSelection();
  const said = chosen !== null && chat()?.contains(chosen.anchorNode) === true ? chosen.toString() : '';
  chosen?.removeAllRanges();
  return { took, chosen: said };
};
/** How often what `selector` finds is drawn until told to stop, a frame at a time: each drawing gives it other properties. `marks`: the turn marked as read at each. */
const drawings = (selector: string): (() => { readonly drawn: number; readonly frames: number; readonly marks: readonly (string | undefined)[] }) => {
  let [drawn, frames, on] = [0, 0, true];
  const marks: (string | undefined)[] = [];
  let had: unknown;
  const look = (): void => {
    const one = document.querySelector(selector);
    const now = one === null ? undefined : (one as unknown as Record<string, unknown>)[Object.keys(one).find((name) => name.startsWith('__reactProps')) ?? ''];
    if (now !== had) {
      drawn += 1;
      marks.push(current());
    }
    had = now;
    frames += 1;
    if (on) requestAnimationFrame(look);
  };
  look();
  drawn = 0;
  return () => ((on = false), { drawn, frames, marks });
};
const moves = (): number => document.querySelector('.spine')?.getAnimations({ subtree: true }).filter((one) => one.playState === 'running').length ?? 1;

export const walk: AreaWalk = {
  titles: {
    'spine-wide': '寬窗口：每一輪一行字，正在讀的是最後一輪', 'spine-words': '有字，也有格子', 'spine-drawn': '四百輪只畫看得見的', 'spine-last': '最後一輪是深色的', 'spine-still': '對話和輸入框的位置不因目錄而動', 'spine-column': '格子和工具的圖標、字和工具的名字各在一條豎線上', 'spine-in-line': '沒有差一點對齊的', 'spine-rest': '停著時沒有任何動畫在跑', 'spine-clear': '目錄不碰到對話',
    'spine-gone-to': '按一輪就到那一輪', 'spine-there': '那一輪是深色的，對話到了那裡', 'spine-first': 'Home 到第一輪', 'spine-second': '往下一輪，焦點跟著', 'spine-read': '滾動對話，深色的那一格跟著走',
    'spine-program': '程序開始的那一輪', 'spine-program-words': '用窗口的話寫，不是寫給模型的英文', 'spine-failed': '失敗的一輪是紅的', 'spine-tip': '指著一輪：整句話和事實', 'spine-tip-said': '說了哪句話、用時、步數、改了幾個文件',
    'spine-english': '英文、淺色', 'spine-english-said': '目錄的名字是英文', 'spine-wall': '墊著壁紙：目錄自己沒有底', 'spine-no-ground': '沒有底色', 'spine-narrow': '1000 寬：只有格子', 'spine-squares': '有格子，沒有字', 'spine-beside': '蓋在對話上的窗口開著', 'spine-docked': '窗口停靠在右邊', 'spine-none': '更窄：沒有目錄', 'spine-three': '只有三輪的會話',
    'spine-room': '六輪的會話：目錄下面和旁邊的空處是對話的', 'spine-room-narrow': '同上，1000 寬', 'spine-wheel-under': '在目錄下面的空處滾，對話動', 'spine-wheel-between': '在目錄和對話之間滾，對話動', 'spine-wheel-short': '目錄全在眼前時，在一行上滾，對話動', 'spine-press': '在空處按下，對話收到', 'spine-select': '在空處按一下、連按三下，選到什麼和沒有目錄時一樣',
    ...Object.fromEntries([['tr', 1920], ['tr', 1440], ['tr', 1180], ['tl', 1440], ['tl', 2000]].map(([side, width]) => [`spine-window-${String(side)}-${String(width)}`, `會話自己的小窗在${side === 'tr' ? '右' : '左'}邊，${String(width)} 寬`])), 'spine-form': '該有字、只有格子還是都沒有，按空出來的寬',
    'spine-slow': '電腦慢，到了那裡、行高還沒量時卡了 0.6 秒', 'spine-slow-there': '深色的是點的那一輪，不是旁邊的', 'spine-back': '去過別的一輪、回到末尾，換一個標籤頁再回來，三次', 'spine-stayed': '還在末尾，深色的是最後一輪', 'spine-again': '同一個搜索結果再按兩次，第二次從別的標籤頁', 'spine-asked-again': '兩次都去了第 3 輪',
    'spine-above': '第一輪上面還有一行（撤回了更早的一輪），滾到頂', 'spine-before': '最上面那一行說的是撤回，不屬於哪一輪', 'spine-from-first': '第一輪是深色的，Tab 也停在它',
    'spine-noted': '程序記了一筆的那一輪，對話裡沒有它的行：目錄裡也沒有', 'spine-each': '按 ↓ 從第一輪走到最後一輪，不停在半路',
    'spine-strip': '右邊的窗口收成一條', 'spine-all': '對話左邊空著的都是它的，不多不少',
    'spine-opened': '剛打開，各行還在量高度時往上滾一小格', 'spine-lets-go': '每一次都不再被拉回末尾',
    'spine-wheel': '四百輪的目錄自己滾', 'spine-wheel-list': '在一行上滾，目錄動，對話不動', 'spine-wheel-end': '目錄到底了，再滾是對話動', 'spine-drawings': '寫長回答和走二十步時，目錄只在一輪開始和結束時重畫', 'spine-many-frames': '回答寫了兩百幀以上，二十步記了四十行以上', 'spine-few-drawings': '目錄只重畫幾回，不是每幀、每行都畫', 'spine-gone': '目錄不在', 'spine-quick': '四百輪的目錄跟得上滾動', 'spine-quick-ms': '換一次正在讀的輪，中間值不到 8 毫秒',
  },
  async run({ step }) {
    await sizeTo(1440, 900);
    await actions.open(LONG);
    await until(() => row(TURNS) !== null, 15_000);
    await pause(400);
    await step('spine-wide', [
      ['spine-words', () => box('.spine-row > span').width > 100],
      ['spine-drawn', () => all('.spine-row').length > 20 && all('.spine-row').length < 100],
      ['spine-last', () => current() === String(TURNS)],
      ['spine-still', () => stands() === without()],
      ['spine-column', () => same(middle(row(TURNS)!.querySelector('i')!.getBoundingClientRect()), middle(box('.tools button svg'))) && same(row(TURNS)!.querySelector('span')!.getBoundingClientRect().left, box('.tools button .label, .tools button span').left)],
      ['spine-in-line', () => aligned('.spine')],
      ['spine-clear', () => box('.spine').right <= box('.chat .msg').left],
      ['spine-rest', () => moves() === 0],
    ]);

    row(393)?.click();
    await until(() => current() === '393', 3000);
    await pause(500);
    await step('spine-gone-to', [['spine-there', () => current() === '393' && (chat()?.scrollTop ?? 0) + (chat()?.clientHeight ?? 0) < (chat()?.scrollHeight ?? 0) - 200]]);
    row(382)?.click();
    await until(() => current() === '382', 3000);
    await pause(500);
    await step('spine-failed', [['spine-failed', () => row(382)?.classList.contains('bad') === true]]);
    row(382)?.focus();
    press('Home');
    await until(() => current() === '1', 5000);
    await pause(400);
    press('ArrowDown');
    await until(() => current() === '2', 3000);
    await pause(400);
    await step('spine-first', [['spine-second', () => current() === '2' && document.activeElement === row(2)]]);
    chat()?.scrollTo(0, (chat()?.scrollHeight ?? 0) / 2);
    await pause(600);
    await step('spine-read', [['spine-there', () => Number(current()) > 100 && Number(current()) < 300 && box('.spine [aria-current]').top > 100 && box('.spine [aria-current]').bottom < window.innerHeight]]);

    // How long the window is busy with one place further on, with four hundred turns in the list.
    const spent: number[] = [];
    for (let n = 0; n < 40; n += 1) {
      const from = performance.now();
      chat()?.scrollBy(0, 400);
      chat()?.dispatchEvent(new Event('scroll'));
      spent.push(performance.now() - from);
      await new Promise((done) => requestAnimationFrame(done));
    }
    const half = spent.sort((a, b) => a - b)[20] ?? 99;
    await step('spine-quick', [['spine-quick-ms', () => half < 8]]);

    await actions.openAt(LONG, 360);
    await until(() => row(360) !== null, 5000);
    await pause(500);
    row(360)?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await pause(700);
    await step('spine-program', [
      ['spine-program-words', () => row(360)?.textContent === '程序重启后继续第 359 轮'],
      ['spine-tip-said', () => document.querySelector('.spine-tip')?.textContent?.includes('程序重启后继续第 359 轮') === true],
    ]);
    row(361)?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, relatedTarget: row(360) }));
    await pause(700);
    await step('spine-tip', [['spine-tip-said', () => /步/.test(document.querySelector('.spine-tip')?.textContent ?? '') && /修改了 \d 个文件/.test(document.querySelector('.spine-tip')?.textContent ?? '')]]);
    row(361)?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));

    setPrefs({ language: 'en', theme: 'light' });
    await pause(500);
    await step('spine-english', [['spine-english-said', () => document.querySelector('.spine-list')?.getAttribute('aria-label') === 'Turns of this session' && row(360)?.textContent?.includes('359') === true && !/程序/.test(row(360)?.textContent ?? '')], ['spine-in-line', () => aligned('.spine')]]);
    setPrefs({ language: 'zh', backLight: { ...NO_BACKING, kind: 'drawn', id: 'dusk' } });
    await pause(700);
    await step('spine-wall', [['spine-no-ground', () => getComputedStyle(document.querySelector('.spine')!).backgroundColor === 'rgba(0, 0, 0, 0)']]);
    setPrefs({ theme: 'dark', backLight: NO_BACKING });

    // A window over the conversation takes the room; one docked beside it leaves less, and the directory goes by what is left.
    const clear = (): boolean => !present('.spine-list') || (box('.spine').right <= box('.chat .msg').left && box('.spine').right <= (present('.panel') ? box('.panel').left : Infinity));
    /** All that is free beside the conversation is its. */
    const allOfIt = (): boolean => same(box('.spine').right, Math.min(344, box('.chat .col').left - box('.page-main').left - 24) + box('.page-main').left);
    document.querySelector<HTMLButtonElement>('.tools [data-tool="files"]')?.click();
    await until(() => present('.panel'), 5000);
    await pause(400);
    await step('spine-beside', [['spine-clear', clear], ['spine-still', () => stands() === without()]]);
    document.querySelector<HTMLButtonElement>('.panel [data-act="dock"]')?.click();
    await until(() => present('.side-dock'), 5000);
    await pause(400);
    await step('spine-docked', [['spine-clear', clear], ['spine-still', () => stands() === without()]]);
    // Put away, it leaves a strip, and the conversation stands a little to the right.
    document.querySelector<HTMLButtonElement>('.side-dock [data-act="suspend"]')?.click();
    await until(() => present('.side-strip') && !present('.side-dock'), 3000);
    await pause(400);
    await step('spine-strip', [['spine-clear', clear], ['spine-all', allOfIt], ['spine-words', () => box('.spine-row > span').width > 100]]);
    document.querySelector<HTMLButtonElement>('.side-strip [data-tool="files"]')?.click();
    await until(() => present('.side-dock'), 3000);
    document.querySelector<HTMLButtonElement>('.side-dock [data-act="undock"]')?.click();
    await until(() => present('.panel'), 5000);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // One of the session's own, with the conversation beside it: the directory goes by what that leaves, on either side.
    const corner = getState().corner;
    toggleSmallWindow('changes');
    await until(() => present('.panel.is-changes'), 4000);
    const shows = (): string => (!present('.spine-list') ? 'none' : box('.spine-row > span').width > 0 ? 'words' : 'squares');
    const apart = (): boolean => !present('.spine-list') || box('.spine-row').right <= box('.panel').left || box('.spine-row').left >= box('.panel').right;
    for (const [side, width, what] of [['tr', 1920, 'words'], ['tr', 1440, 'squares'], ['tr', 1180, 'none'], ['tl', 1440, 'none'], ['tl', 2000, 'squares']] as const) {
      actions.setCorner(side);
      await sizeTo(width, 900);
      await pause(500);
      await step(`spine-window-${side}-${String(width)}`, [['spine-clear', () => apart() && (!present('.spine-list') || box('.spine').right <= box('.chat .msg').left)], ['spine-form', () => shows() === what], ['spine-still', () => stands() === without()]]);
    }
    actions.setCorner(corner);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    await sizeTo(1000, 860);
    await pause(300);
    await step('spine-narrow', [
      ['spine-squares', () => all('.spine-row').length > 20 && box('.spine-row > i').width === 8 && box('.spine-row > span').width === 0],
      ['spine-still', () => stands() === without()],
      ['spine-clear', () => box('.spine').right <= box('.chat .msg').left],
      ['spine-column', () => same(middle(box('.spine-row:not(.bad) > i')), middle(box('.tools button svg')))],
    ]);
    row(355)?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));
    await pause(300);
    await step('spine-narrow-tip', [['spine-tip', () => present('.spine-tip') && box('.spine-tip').left > box('.spine-row').right]]);
    row(355)?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
    setPrefs({ theme: 'light' });
    await pause(300);
    await step('spine-narrow-light', []);
    setPrefs({ theme: 'dark' });
    await sizeTo(760, 860);
    await step('spine-none', [['spine-gone', () => !present('.spine-list')]]);
    await sizeTo();
    actions.close(getState().active);

    // A short one: the room beside the rows is the conversation's, for the wheel, a press and a selection; so is the
    // wheel over a row, where the list is all in view.
    for (const [name, width] of [['spine-room', 1440], ['spine-room-narrow', 1000]] as const) {
      await sizeTo(width, 900);
      await actions.open(SHORT);
      await until(() => row(6) !== null, 5000);
      await pause(400);
      const last = box('.spine [data-turn="6"]');
      const edge = box('.chat .msg').left;
      const under = await wheel(last.left + 6, last.bottom + 200, -300);
      const between = await wheel((box('.spine').right + edge) / 2, last.top, -300);
      const over = await wheel(last.left + 6, last.top + 6, -300);
      const at = [last.left + 6, last.bottom + 200] as const;
      const pressed = [await pressAt(...at, 1), await pressAt(...at, 3)];
      const its = document.querySelector<HTMLElement>('.spine')!;
      its.style.display = 'none';
      const bare = [await pressAt(...at, 1), await pressAt(...at, 3)];
      its.style.display = '';
      await step(name, [['spine-wheel-under', () => under === 'talk'], ['spine-wheel-between', () => between === 'talk'], ['spine-wheel-short', () => over === 'talk'], ['spine-press', () => pressed.every((one) => one.took === 'talk')], ['spine-select', () => JSON.stringify(pressed) === JSON.stringify(bare)]]);
      actions.close(SHORT);
    }
    // Turned up by a small notch while rows are still becoming as tall as they are, as when a session was just opened: what
    // the browser moves first is less than a pixel, and the view was put at its end again with the next row.
    await sizeTo(1000, 900);
    await actions.open(SHORT);
    await until(() => row(6) !== null, 5000);
    await pause(400);
    const NOTCHES = 12;
    let letGo = 0;
    for (let n = 0; n < NOTCHES; n += 1) {
      const last = [...document.querySelectorAll<HTMLElement>('.chat [data-entry]')].at(-1)!;
      window.addEventListener('wheel', () => {
        const grow = (by: number): void => {
          last.style.paddingBottom = `${String(by)}px`;
          if (by < 12) requestAnimationFrame(() => grow(by + 1));
        };
        grow(1);
      }, { capture: true, once: true });
      const view = box('.chat');
      await mouse('mouseMove', view.left + view.width / 2, view.top + 160);
      await pause(40 + n * 7);
      await mouse('wheel', view.left + view.width / 2, view.top + 160, 12);
      if (await until(() => present('.to-latest'), 600)) letGo += 1;
      last.style.paddingBottom = '';
      document.querySelector<HTMLElement>('.to-latest')?.click();
      await until(() => !present('.to-latest'), 2000);
      await pause(300);
    }
    if (letGo < NOTCHES) console.warn(`spine: the wheel let go of the end ${String(letGo)} times of ${String(NOTCHES)}`);
    await step('spine-opened', [['spine-lets-go', () => letGo === NOTCHES]]);
    actions.close(SHORT);

    // A long one scrolls under the wheel itself, and passes it on where it has come to its end.
    await sizeTo(1440, 900);
    await aside();
    await actions.open(LONG);
    await until(() => row(TURNS) !== null, 15_000);
    await pause(400);
    await actions.openAt(LONG, 200);
    await until(() => current() === '200', 5000);
    await pause(600);
    const at = box('.spine [data-turn="200"]');
    const within = await wheel(at.left + 60, at.top + 6, 300);
    document.querySelector('.spine-list')?.scrollTo(0, 1e6);
    await pause(400);
    const past = await wheel(at.left + 60, at.top + 6, 300);
    await keepNumbers('spine-wheel', { within, past });
    await step('spine-wheel', [['spine-wheel-list', () => within === 'list'], ['spine-wheel-end', () => past === 'talk']]);
    await aside();

    // Gone to once: back at the end, it is still there when another tab was in front meanwhile, and goes on following.
    // Asked for again, the same turn is gone to again, also from another tab.
    const elsewhere = getState().tabs.find((id) => id !== LONG)!;
    const ended = (): boolean => !present('.to-latest') && current() === String(TURNS);
    const toEnd = async (): Promise<boolean> => {
      document.querySelector<HTMLButtonElement>('.to-latest')?.click();
      return until(ended, 5000);
    };
    // From three places: the rows drawn on the way there and back are others each time, and so are those not measured yet.
    const [went, stayed]: [string[], string[]] = [[], []];
    for (const [from, share] of [[200, 0.5], [390, 0.97], [3, 0]] as const) {
      const list = document.querySelector('.spine-list');
      list?.scrollTo(0, share * list.scrollHeight);
      await until(() => row(from) !== null, 3000);
      row(from)?.click();
      const there = await until(() => current() === String(from), 3000);
      const at = `${current()}${present('.to-latest') ? '' : ' at the end'}`;
      went.push(there ? ((await toEnd()) ? 'there and back' : `not back: ${current()}`) : `${String(from)}: at ${at}`);
      actions.activate(elsewhere);
      await until(() => row(TURNS) === null, 3000);
      actions.activate(LONG);
      await until(() => row(TURNS) !== null, 5000);
      await pause(700);
      stayed.push(ended() ? 'end' : `${current()}${present('.to-latest') ? ' away' : ''}`);
    }
    await keepNumbers('spine-back', { went, stayed });
    await step('spine-back', [['spine-there', () => went.every((one) => one === 'there and back')], ['spine-stayed', () => stayed.every((one) => one === 'end')]]);
    // Where the computer is slow: held up for longer than a view takes to settle, as it is there and the rows drawn for the turn, seen for the first time, are not measured yet.
    const slow: string[] = [];
    for (const [from, share] of [[290, 0.725], [70, 0.175]] as const) {
      await toEnd();
      const list = document.querySelector('.spine-list');
      list?.scrollTo(0, share * list.scrollHeight);
      await until(() => row(from) !== null, 3000);
      const heldUp = (): void => {
        for (const end = performance.now() + 600; performance.now() < end; );
      };
      await pause(200);
      chat()?.addEventListener('scroll', heldUp, { capture: true, once: true });
      row(from)?.click();
      await pause(2000);
      chat()?.removeEventListener('scroll', heldUp, true);
      slow.push(current());
    }
    await keepNumbers('spine-slow', { slow });
    await step('spine-slow', [['spine-slow-there', () => slow.join() === '290,70']]);
    const asked: boolean[] = [];
    for (const from of [LONG, elsewhere]) {
      await toEnd();
      actions.activate(from);
      await pause(300);
      await actions.openAt(LONG, 3, ['处理']);
      asked.push(await until(() => current() === '3' && present('.to-latest'), 5000));
    }
    await step('spine-again', [['spine-asked-again', () => asked.join() === 'true,true']]);
    await toEnd();

    // While an answer is written, frame after frame, and while steps are taken, line after line of the record, the
    // directory is drawn as a turn begins and ends; and where the page is slow to follow, as the mark goes back a turn and returns.
    if (modelIn(getState(), LONG).gone) await actions.choose('model', getState().settings?.default ?? '');
    const over = async (words: string): Promise<{ readonly drawn: number; readonly frames: number; readonly marks: readonly (string | undefined)[]; readonly lines: number }> => {
      const lines = getState().sessions[LONG]!.lines.length;
      const counted = drawings('.spine-list');
      await actions.send(words);
      await until(running, 5000);
      await until(() => !running(), 60_000);
      await pause(300);
      return { ...counted(), lines: getState().sessions[LONG]!.lines.length - lines };
    };
    const [answer, steps] = [await over('流畅度：长回答'), await over('流畅度：并行')];
    await keepNumbers('spine', { answer, steps });
    await step('spine-drawings', [['spine-many-frames', () => answer.frames > 200 && steps.lines > 40], ['spine-few-drawings', () => answer.drawn <= 12 && steps.drawn <= 6]]);
    actions.close(LONG);

    // Above the first turn stands a line of none: the first is the one read there, and the keys begin with it.
    await actions.open(AFTER);
    await until(() => row(8) !== null, 5000);
    await pause(400);
    chat()?.scrollTo(0, 0);
    await until(() => current() === '2', 2000);
    await step('spine-above', [['spine-before', () => chat()?.scrollTop === 0 && /已撤销/.test(document.querySelector('.chat .col > *')?.textContent ?? '')], ['spine-from-first', () => current() === '2' && all('.spine-row').filter((one) => one.tabIndex === 0).map((one) => one.dataset['turn']).join() === '2']]);
    // The arrows go from one turn to the next that the conversation has rows of.
    const passed: string[] = [];
    row(2)?.focus();
    for (let n = 0; n < 5; n += 1) {
      const before = current();
      press('ArrowDown');
      await until(() => current() !== before, 1500);
      await pause(600);
      passed.push(current());
    }
    await step('spine-noted', [['spine-each', () => all('.spine-row').map((one) => one.dataset['turn']).join() === '2,3,4,6,7,8' && passed.join() === '3,4,6,7,8']]);
    actions.close(AFTER);

    // Three turns are all a turn of the wheel away: nothing beside them.
    await actions.open(THREE);
    await until(() => document.querySelectorAll('.chat .msg.person').length > 0, 5000);
    await pause(400);
    await step('spine-three', [['spine-gone', () => !present('.spine')]]);
    actions.close(THREE);
    await sizeTo();
  },
};
