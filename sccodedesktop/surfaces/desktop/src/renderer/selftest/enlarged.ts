/**
 * A window that has the page to itself (`enlarged.tsx`), at the size many screens have: how much of it it gets; made
 * large and small to and fro with a full-screen program in the terminal, whose frame stays whole; the agent at work,
 * its line at the foot; the input over it, and a yes the agent waits for; Escape one step back at a time.
 */

import { bridge } from '../bridge.ts';
import { pages, type BrowserView } from '../pages.ts';
import { setPrefs } from '../prefs.ts';
import { actions, getState, questionsIn } from '../store.ts';
import { TermView } from '../termview.ts';
import { daylight, hang } from './hang.ts';
import { approveAll, keyIn, pause, present, press, running, sizeTo, typeIn, until, type AreaWalk, type Walk } from './kit.ts';

const click = (selector: string): void => {
  const element = document.querySelector<HTMLElement>(selector);
  element?.focus();
  element?.click();
};
const key = async (code: string, ...held: string[]): Promise<void> => {
  await bridge.call('terminal.selftest-key', code, held);
  await pause(15);
};
const type = async (text: string): Promise<void> => {
  for (const letter of text) await key(letter);
};
const words = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const box = (selector: string): DOMRect => document.querySelector(selector)?.getBoundingClientRect() ?? new DOMRect();
const same = (one: DOMRect, other: DOMRect): boolean => [one.left - other.left, one.top - other.top, one.width - other.width, one.height - other.height].every((off) => Math.abs(off) < 1);
const large = (): boolean => present('.stage.full > .panel');
const toggle = (): void => click('.panel [data-act="full"]');
const PANEL = '.stage > .panel';
const PICTURE = '.panel .bstage canvas';

const seen = (selector: string): boolean => getComputedStyle(document.querySelector(selector)!).visibility === 'visible';
/** The input, or what waits in it, stands over the window, clear of the line at its foot, and can be pressed. */
const overFoot = (): boolean => {
  const at = box('.composer .capsule');
  return seen('.composer .capsule') && at.bottom <= box('.line-foot').top && at.bottom > box('.line-foot').top - 24 && document.elementFromPoint(at.left + at.width / 2, at.bottom - 20)?.closest('.capsule') != null;
};
/** The line of the turn under way is in the foot, which is as high as without it. */
const lined = (): boolean => present('.line-foot .turn-line') && box('.line-foot').height === 40;

/** The window has the page to itself: 8 round it, the tools and the input out of sight, its tabs beside its name, the line at its foot. */
const fills = (asked = false): boolean => {
  const [page, panel] = [box('.page-main'), box(PANEL)];
  const off = [panel.left - page.left, panel.top - page.top, page.right - panel.right, page.bottom - panel.bottom];
  const unseen = !seen('.tools') && seen('.composer .capsule') === asked;
  const [name, tab, foot] = [box('.panel .panel-title'), box('.panel .ttab.on'), box('.panel .line-foot')];
  const beside = Math.abs(name.top + name.height / 2 - tab.top - tab.height / 2) < 1 && tab.left > name.right;
  const ok = off.every((one) => Math.abs(one - 8) < 1) && unseen && beside && Math.abs(foot.height - 40) < 0.5;
  if (!ok) console.warn(`enlarged: ${off.map(Math.round).join(' ')} round it; ${unseen ? '' : 'the tools or the input are seen; '}${beside ? '' : 'its tabs are elsewhere; '}its foot ${String(foot.height)} high`);
  return ok;
};
/** Nothing of its rows is over the window's edge or over another part of the same row. */
const apart = (): boolean =>
  ['.panel .panel-head', '.panel .line-foot'].every((row) => {
    const parts = [...(document.querySelector(row)?.children ?? [])].map((one) => one.getBoundingClientRect()).filter((one) => one.width > 0);
    const its = box(row);
    const bad = parts.findIndex((one, at) => one.right > its.right + 1 || one.left < its.left - 1 || (at > 0 && one.left < parts[at - 1]!.right - 1));
    if (bad >= 0) console.warn(`enlarged: part ${String(bad + 1)} of ${row} is over its edge or over the one before it`);
    return bad < 0;
  });

// ---------- the terminal

/** Whether the program's frame stands whole on the screen, and says the size the screen has: by the cells, since some letters take two. */
function framed(): boolean {
  const term = TermView.current?.term;
  if (term === undefined) return false;
  const { cols, rows, buffer } = term;
  const { active } = buffer;
  const cell = (row: number, col: number): string => active.getLine(active.baseY + row)?.getCell(col)?.getChars() ?? '';
  const says = active.getLine(active.baseY + 1)?.translateToString(true) ?? '';
  return (
    active.type === 'alternate' &&
    says.includes(` ${String(cols)} x ${String(rows)},`) &&
    Array.from({ length: rows }, (_, row) => row).every((row) => {
      const [first, last] = row === 0 ? ['┌', '┐'] : row === rows - 1 ? ['└', '┘'] : ['│', '│'];
      return cell(row, 0) === first && cell(row, cols - 1) === last;
    })
  );
}
const changed = (): number => Number(/changed (\d+)/.exec(TermView.current?.text() ?? '')?.[1] ?? Number.NaN);
const shape = (): string => `${String(TermView.current?.term.cols ?? 0)} x ${String(TermView.current?.term.rows ?? 0)}`;

async function terminal({ step, failed }: Walk): Promise<void> {
  click('.tools [data-tool="terminal"]');
  const ready = await until(() => TermView.current !== undefined && TermView.current.text().trim() !== '' && document.activeElement?.closest('.tbox') != null, 15_000);
  if (!ready) return failed('en-terminal', 'en-frame');
  const own = document.querySelector<HTMLElement>('.ttab.on')?.dataset['n'] ?? '';
  await type('node tools/frame.mjs');
  await key('Enter');
  await until(framed, 8000);
  await pause(400);
  const [before, was, from] = [shape(), box(PANEL), changed()];
  toggle();
  await until(() => shape() !== before && framed(), 3000);
  await pause(300);
  const [now, once] = [shape(), changed() - from];
  console.warn(`enlarged: terminal at ${String(innerWidth)} x ${String(innerHeight)}: ${before} small, ${now} large`);
  await step('en-terminal', [
    ['en-fills', () => fills()],
    ['en-apart', apart],
    ['en-frame', framed],
    // The rows on it, 18 high each, have most of the window's height.
    ['en-tall', () => (TermView.current?.term.element?.clientHeight ?? 0) > innerHeight * 0.75],
    ['en-told-once', () => once === 1 || (console.warn(`enlarged: the program was told ${String(once)} sizes`), false)],
  ]);

  // To and fro, slowly and as fast as one can press; what it is at the end is what the last press said.
  let whole = true;
  for (let n = 0; n < 4; n += 1) {
    const last = shape();
    toggle();
    whole = (await until(() => shape() !== last && framed(), 3000)) && whole;
  }
  for (const wait of [0, 20, 60, 0, 90, 30, 0]) {
    toggle();
    await pause(wait);
  }
  const small = await until(() => !large() && shape() === before && framed(), 3000);
  await pause(600);
  await step('en-to-and-fro', [
    ['en-frame', () => whole && small && framed()],
    ['en-as-before', () => shape() === before && same(box(PANEL), was)],
  ]);

  // Escape is the program's while the keys are in it; out of it, one step back.
  toggle();
  await until(() => shape() === now && framed(), 3000);
  TermView.current?.focus();
  await key('Escape');
  await pause(200);
  const program = large() && framed();
  await key('`', 'control');
  const out = document.activeElement?.closest('.tbox') == null;
  await key('Escape');
  await until(() => !large(), 2000);
  await until(() => shape() === before && framed(), 3000);
  await step('en-terminal-escape', [
    ['en-program-key', () => program],
    ['en-shrinks', () => out && present('.stage:not(.full) > .panel.is-terminal') && same(box(PANEL), was) && framed()],
  ]);

  // The input over it, asked for; the words said, it is gone again. The agent's line is at the foot, and what it waits for comes over the window by itself.
  toggle();
  await until(() => shape() === now && framed(), 3000);
  click('.line-foot [data-act="say"]');
  await until(() => seen('.composer .capsule'), 1000);
  await pause(300);
  const typed = document.activeElement?.matches('.capsule textarea') === true;
  await step('en-input', [['en-over-foot', overFoot], ['en-keys-in', () => typed], ['en-frame', () => framed() && shape() === now]]);
  typeIn('在终端中运行 review-bot，读取结果');
  keyIn('Enter');
  const away = await until(() => !seen('.composer .capsule'), 2000);
  await until(() => questionsIn(getState(), getState().active).length > 0, 15_000);
  await pause(500);
  const asks = overFoot() && present('.capsule .ask');
  await step('en-asks', [['en-input-gone', () => away], ['en-card', () => asks], ['en-line', lined], ['en-fills', () => fills(true)], ['en-same-size', () => shape() === now]]);
  const yes = window.setInterval(approveAll, 30);
  await until(() => words('.line-foot .telsewhere').includes('Agent') && lined(), 15_000);
  await pause(300);
  await step('en-at-work', [['en-fills', () => fills()], ['en-line', lined], ['en-apart', apart], ['en-elsewhere', () => /Agent 正在.*号终端/.test(words('.line-foot .telsewhere'))], ['en-same-size', () => shape() === now]]);
  await until(() => !running(), 30_000);
  window.clearInterval(yes);
  await pause(300);
  await step('en-rest', [['en-fills', () => fills()], ['en-apart', apart], ['en-line-gone', () => !present('.line-foot .turn-line')], ['en-same-size', () => shape() === now]]);

  // Words kept for after the turn go out while the next are being written: the input stays under the hands.
  const mode = getState().sessions[getState().active]!.mode;
  await actions.choose('mode', 'trust');
  void actions.send('side: long work');
  await until(running, 8000);
  click('.line-foot [data-act="say"]');
  await until(() => seen('.composer .capsule'), 1000);
  typeIn('改完后更新 README');
  document.querySelector('.capsule textarea')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
  await until(() => present('.queue-row [data-act="now"]:not(:disabled)'), 3000);
  const open = seen('.composer .capsule');
  document.querySelector<HTMLElement>('.capsule textarea')?.focus();
  await type('abc');
  document.querySelector<HTMLElement>('.queue-row [data-act="now"]')?.click();
  const went = await until(() => !present('.queue-row') && getState().sessions[getState().active]!.lines.some((one) => one.kind === 'said' && JSON.stringify(one).includes('README')), 15_000);
  await type('def');
  const written = document.querySelector<HTMLTextAreaElement>('.capsule textarea')?.value;
  if (!went || written !== 'abcdef') console.warn(`enlarged: gone out ${String(went)}, open before ${String(open)}, written ${String(written)}`);
  await step('en-writes-on', [['en-over-foot', () => open && overFoot()], ['en-keys-in', () => document.activeElement?.matches('.capsule textarea') === true], ['en-all-written', () => went && written === 'abcdef']]);
  typeIn('');
  await key('Escape');
  await actions.stop();
  await until(() => !running(), 8000);
  await actions.choose('mode', mode);

  // Words chosen on the screen go to the input, which is seen then.
  click(`.ttab[data-n="${own}"] [role="tab"]`);
  await until(framed, 3000);
  TermView.current?.term.select(0, 1, 20);
  await until(() => present('.sel-pop'), 2000);
  click('.sel-pop button');
  await until(() => seen('.composer .capsule') && present('.capsule .with-file'), 3000);
  await pause(300);
  const given = present('.capsule .with-file') && large();
  await key('Escape');
  await pause(100);
  await step('en-words-over', [['en-given', () => given], ['en-escape-input', () => large() && !seen('.composer .capsule')]]);
  toggle();
  await until(() => !large(), 2000);
  click('.capsule .with-file .off');

  setPrefs({ theme: 'light', language: 'en' });
  await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
  toggle();
  await until(large, 2000);
  await sizeTo(480, 720);
  await until(framed, 3000);
  await pause(300);
  await step('en-terminal-narrow', [['en-fills', () => fills()], ['en-apart', apart], ['en-frame', framed]]);
  await hang(await daylight(), { language: 'zh' });
  await sizeTo(1440, 900);
  await until(framed, 4000);
  await pause(400);
  await step('en-wall', [['en-fills', () => fills()], ['en-apart', apart]]);
  setPrefs({ theme: 'dark' });
  toggle();
  await until(() => !large(), 2000);
  TermView.current?.focus();
  await type('q');
  actions.closePanel();
  await until(() => !present('.panel'), 3000);
}

// ---------- the browser

const view = (): BrowserView | undefined => pages.get().views[getState().active];
/** How large the page is shown, as a share of its own size. */
const share = (): number => box(PICTURE).width / (view()?.pages.find((page) => page.page === view()?.front)?.size.width ?? Infinity);

async function browser({ step }: Walk): Promise<void> {
  let allowed = true;
  const yes = window.setInterval(() => allowed && approveAll(), 30);
  try {
    void actions.send('在浏览器中打开预订页面');
    await until(running, 5000);
    await until(() => !running(), 30_000);
    click('.tools [data-tool="browser"]');
    await until(() => present(`${PICTURE}.there`), 8000);
    await pause(400);
    const [before, was] = [share(), box(PANEL)];
    toggle();
    await until(() => share() > before, 3000);
    await pause(500);
    console.warn(`enlarged: a page of the agent's at ${String(innerWidth)} x ${String(innerHeight)}: ${(before * 100).toFixed(0)}% small, ${(share() * 100).toFixed(0)}% large`);
    const at = box(PICTURE);
    const middle = (): boolean => Math.abs(at.left - box('.bstage').left - (box('.bstage').right - at.right)) < 2;
    await step('en-browser', [
      ['en-fills', () => fills()],
      ['en-apart', apart],
      ['en-nearly-whole', () => share() >= 0.9],
      ['en-middle', middle],
      ['en-said', () => words('.line-foot').includes('点击画面或「接手」后转为手动操作，Agent 暂停')],
      // Its tabs are in the window's head then, out of the browser: their icons keep the size they have there.
      ['en-tab-icon', () => { const icons = [...document.querySelectorAll('.ttab img')].map((one) => one.getBoundingClientRect()); return icons.length > 0 && icons.every(({ width, height }) => width === 14 && height === 14); }],
    ]);

    // At work: the line of its turn is the foot's, and the picture stays where it is, in every frame.
    let still = true;
    let watching = true;
    const watch = (): void => {
      still = still && same(box(PICTURE), at);
      if (watching) requestAnimationFrame(watch);
    };
    watch();
    void actions.send('在预订页面点击「清空」，然后点击「确认预订」');
    await until(() => lined() && /点击/.test(words('.line-foot .turn-line')), 15_000);
    await pause(300);
    await step('en-page-work', [
      ['en-line', lined],
      ['en-apart', apart],
      ['en-picture-stays', () => still],
    ]);
    // Its steps over the picture, which gives them no room; Escape puts them away first, and then makes the window small.
    click('.line-foot [data-act="steps"]');
    await until(() => present('.bsteps.deck'), 1000);
    await pause(400);
    const deck = box('.bsteps.deck');
    await step('en-steps', [
      ['en-steps-over', () => deck.width === 300 && deck.bottom < box('.line-foot').top && deck.right < box(PANEL).right],
      ['en-steps-said', () => document.querySelectorAll('.bsteps.deck li').length === view()?.steps.length && words('.line-foot [data-act="steps"]') === `步骤 ${String(view()?.steps.length)}`],
      ['en-picture-stays', () => still],
    ]);
    await until(() => !running(), 30_000);
    await pause(300);
    watching = false;
    press('Escape');
    const away = await until(() => !present('.bsteps.deck'), 1000);
    const stays = away && large();
    press('Escape');
    await until(() => !large(), 1000);
    await pause(400);
    await step('en-browser-escape', [
      ['en-steps-away', () => stays],
      ['en-shrinks', () => present('.stage:not(.full) > .panel.is-browser') && same(box(PANEL), was)],
    ]);

    // It waits for a yes: the card comes over the window by itself, and goes with the answer.
    toggle();
    await until(large, 1000);
    allowed = false;
    void actions.send('在预订页面点击「清空」');
    await until(() => questionsIn(getState(), getState().active).length > 0, 15_000);
    await pause(500);
    await step('en-page-asks', [
      ['en-card', () => overFoot() && present('.capsule .ask')],
      ['en-picture-stays', () => same(box(PICTURE), at)],
    ]);
    allowed = true;
    await until(() => !running(), 30_000);
    const gone = await until(() => !seen('.composer .capsule'), 2000);

    // The person takes the pages, and gives them back.
    click('.line-foot [data-act="take"]');
    await until(() => view()?.held !== undefined, 3000);
    await pause(300);
    await step('en-taken', [
      ['en-card-gone', () => gone],
      ['en-held', () => words('.line-foot').includes('已暂停 Agent 的操作') && present('.line-foot [data-act="give-back"]') && present('.bstage.held')],
      ['en-picture-stays', () => same(box(PICTURE), at)],
    ]);
    click('.line-foot [data-act="give-back"]');
    await until(() => view()?.held === undefined, 3000);

    setPrefs({ theme: 'light', language: 'en' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 3000);
    const acted = view()?.act?.n ?? 0;
    const done = (acts: number): Promise<boolean> => until(() => (view()?.act?.n ?? 0) >= acted + acts && view()?.act?.now === false, 15_000);
    void actions.send('在预订页面点击「清空」，然后点击「确认预订」');
    // Each act waits for a yes, and the input is over the window until it has it: looked at once the act is done.
    await done(1);
    await until(lined, 15_000);
    await pause(300);
    await step('en-page-light', [['en-fills', () => fills()], ['en-apart', apart]]);
    await sizeTo(480, 720);
    await until(() => document.querySelector('.line-foot .turn-words') !== null, 5000);
    /** What the line says has room: a word of it, not a letter. */
    const said = document.querySelector('.line-foot .turn-words')?.getBoundingClientRect().width ?? 0;
    await done(2);
    await step('en-page-narrow', [['en-fills', () => fills()], ['en-apart', apart], ['en-says', () => said >= 80 || (console.warn(`enlarged: ${String(Math.round(said))} for the words at 480`), false)]]);
    await until(() => !running(), 30_000);
    await sizeTo(1440, 900);
    await hang(await daylight(), { language: 'zh' });
    await step('en-page-wall', [['en-fills', () => fills()], ['en-apart', apart]]);

    // An empty browser, for a page of the person's own.
    click('.panel [data-act="new"]');
    await until(() => present('.panel .bstart input'), 2000);
    await pause(300);
    await step('en-page-empty', [['en-fills', () => fills()], ['en-apart', apart]]);

    // The steps are open over a page, and an empty one is asked for: they are put away with the page, and Escape is the window's at once.
    click('.panel .ttab[data-page] button[role="tab"]');
    await until(() => present('.line-foot [data-act="steps"]'), 2000);
    click('.line-foot [data-act="steps"]');
    const open = await until(() => present('.bsteps.deck'), 1000);
    click('.panel [data-act="new"]');
    await until(() => present('.panel .bstart input'), 2000);
    await pause(300);
    press('Escape');
    const small = await until(() => !large(), 1000);
    if (!open || !small) console.warn(`enlarged: steps open ${String(open)}, small after one Escape ${String(small)}`);
    await step('en-empty-escape', [['en-one-escape', () => open && small]]);
  } finally {
    window.clearInterval(yes);
    setPrefs({ theme: 'dark', language: 'zh' });
  }
}

export const walk: AreaWalk = {
  titles: {
    'en-terminal': '終端放大（1440×900），裡面是一個畫滿整屏的程序',
    'en-to-and-fro': '來回放大縮小，慢的四次、連按七次之後',
    'en-terminal-escape': '光標出了終端再按 Esc',
    'en-input': '按「发送指令」',
    'en-asks': '說完以後，Agent 需要批准',
    'en-at-work': 'Agent 在另一個終端裡操作',
    'en-rest': '一輪結束',
    'en-writes-on': '留到本輪之後的一句發出去時，正在寫下一句',
    'en-words-over': '選中終端裡的字，加到對話；再按 Esc',
    'en-terminal-narrow': '終端放大，480 寬，淺色，英文',
    'en-wall': '有壁紙',
    'en-browser': '瀏覽器放大：Agent 的網頁',
    'en-page-work': 'Agent 在這一頁操作',
    'en-steps': '按「步骤」',
    'en-browser-escape': '按兩次 Esc',
    'en-page-asks': '在網頁上操作需要批准',
    'en-taken': '批准後接手',
    'en-page-light': '瀏覽器，淺色，英文，Agent 在操作',
    'en-page-narrow': '同上，480 寬',
    'en-says': '底下那一行的字有地方寫',
    'en-page-wall': '瀏覽器，有壁紙',
    'en-page-empty': '放大時打開新頁面',
    'en-empty-escape': '步驟開著時打開新頁面，按一次 Esc',
    'en-one-escape': '一次就縮回小窗',
    'en-fills': '佔滿標籤下面整頁，四邊留 8；標籤和標題一行；底下一行 40 高',
    'en-apart': '頭上和底下那兩行沒有伸出去、沒有疊著',
    'en-frame': '程序畫的框四邊完整，寫的尺寸和畫面一致',
    'en-tall': '畫面佔窗口高度四分之三以上',
    'en-told-once': '放大一次，程序只收到一次新尺寸',
    'en-as-before': '列數、行數、小窗的位置和大小都和開始時一樣',
    'en-program-key': '光標在終端裡時 Esc 歸程序，窗口不變',
    'en-shrinks': '回到原來那個小窗，位置和大小不變',
    'en-over-foot': '輸入框蓋在窗口上，在底下那一行上面，按得到',
    'en-keys-in': '光標在輸入框裡',
    'en-input-gone': '說完，輸入框收起',
    'en-all-written': '打的字一個沒少',
    'en-card': '批准的卡片自己出來，在底下那一行上面，按得到',
    'en-line': '底下那一行就是這一輪的狀態條，高度不變',
    'en-line-gone': '狀態條收起',
    'en-nearly-whole': '網頁顯示到原大小的 90% 以上',
    'en-middle': '網頁在正中',
    'en-said': '底下寫明怎樣接手',
    'en-picture-stays': '畫面的位置和大小一點沒動',
    'en-steps-over': '步驟蓋在畫面右邊，不佔寬度',
    'en-steps-said': '每一步都在，按鈕上寫著步數',
    'en-steps-away': '第一次收起步驟，窗口還是放大的',
    'en-card-gone': '批准後卡片收起',
    'en-held': '寫明已暫停 Agent 的操作，可以交還',
    'en-same-size': '終端的行數列數沒變',
    'en-elsewhere': '底下寫明 Agent 在幾號終端',
    'en-given': '輸入框出來，裡面有選中的字，窗口還是放大的',
    'en-escape-input': 'Esc 只收起輸入框',
  },
  async run(walk) {
    await actions.newSession(bridge.selftestProject);
    setPrefs({ theme: 'dark' });
    await sizeTo(1440, 900);
    try {
      await terminal(walk);
      await browser(walk);
    } finally {
      actions.closePanel();
      setPrefs({ theme: 'system' });
      await sizeTo();
    }
  },
};
