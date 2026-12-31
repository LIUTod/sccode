/**
 * The self-test's part of what lies over words while there is a wallpaper: menus, lists, tips, cards, a dialog and the
 * small window over the conversation show the picture where it is in the window, under the same sheet, as light as the
 * input, and what is under them is not seen through; each by the window's own points. They open, are dragged and stand
 * over what is scrolled with no more frames lost than on a plain colour.
 */

import { bridge } from '../bridge.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { openFind } from '../findbar.tsx';
import { changeConnections } from '../settings/models.tsx';
import { openSettings } from '../settings/nav.ts';
import { READABLE } from '../settings/legible.ts';
import { actions, BENCH, getState } from '../store.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { groundOff, leastContrast, NOT_THESE, withPaper } from './contrast.ts';
import { watchFrames, type Frames } from './frames.ts';
import { daylight, hang, painted } from './hang.ts';
import { approveAll, atEnd, chat, pause, present, press, running, sizeTo, until, type AreaWalk } from './kit.ts';
import { keepNumbers } from './smooth.ts';

const LONG = '20261103T010000Z-0410';
const one = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const over = (element: Element | null | undefined): void => ['pointerover', 'pointermove'].forEach((kind) => element?.dispatchEvent(new PointerEvent(kind, { bubbles: true, pointerType: 'mouse' })));
const out = (element: Element | null | undefined): void => void element?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
/** How much may differ: a line drawn along the edge, no more. */
const LITTLE = 0.01;

/** So often at most it is measured before the picture is said to cost frames. */
const TRIES = 5;
/**
 * Frames missed over the picture are held against those over a plain colour. A computer without a graphics card misses
 * some in both, by chance, and more in one or the other: what the picture costs comes each time it is measured.
 */
async function smooth(): Promise<() => boolean> {
  for (let at = 1; ; at += 1) {
    const missed = await measured(at);
    const holds = missed.seen <= missed.plain + 3;
    if (!holds) console.warn(`overs: ${String(missed.seen)} frames missed over the picture, ${String(missed.plain)} over a plain colour; measured ${String(at)} of ${String(TRIES)} times`);
    if (holds || at === TRIES) return () => holds;
  }
}
/** The picture as a ground, and a plain colour in its place: the same is done over each, a few times in turn, the other one first the next time, and what every frame took is kept. */
async function measured(time: number): Promise<{ readonly seen: number; readonly plain: number }> {
  const plain = document.createElement('style');
  plain.textContent = ':root[data-wall] { --mat-over: var(--mat-float) !important; --mat-pop: var(--mat-float) !important; --mat-small: var(--mat-sheet) !important; --in-place: initial !important; }';
  const missed = { seen: 0, plain: 0 };
  const kept: Record<string, Frames[]> = {};
  const during = async (name: string, frames: number, each: (at: number) => void): Promise<void> => {
    const taken = watchFrames();
    for (let at = 0; at < frames; at += 1) {
      each(at);
      await new Promise((done) => requestAnimationFrame(done));
    }
    const its = taken();
    (kept[name] ??= []).push(its);
    missed[name.startsWith('seen') ? 'seen' : 'plain'] += its.gap.missed;
  };
  const back = getPrefs().back;
  // As it was made, from shapes; and as a copy with its treatment in it.
  for (const blur of [0, 12]) {
    setPrefs({ back: { ...back, blur } });
    await pause(1200);
    for (const which of time % 2 === 1 ? (['seen', 'plain', 'seen', 'plain'] as const) : (['plain', 'seen', 'plain', 'seen'] as const)) {
      if (which === 'plain') document.head.append(plain);
      else plain.remove();
      const pick = one('.capsule .pick.mode');
      await pause(300);
      await during(`${which} menu ${String(blur)}`, 120, (at) => void (at % 15 === 0 && pick?.click()));
      pick?.click();
      await until(() => present('.pop.mode'), 1000);
      await during(`${which} scrolled ${String(blur)}`, 90, (at) => void chat()?.scrollBy({ top: at < 45 ? 40 : -40, behavior: 'instant' }));
      pick?.click();
      toggleSmallWindow('changes');
      await until(() => present('.stage > .panel'), 2000);
      await pause(300);
      const panel = one('.stage > .panel')!;
      panel.classList.add('dragging');
      await during(`${which} dragged ${String(blur)}`, 90, (at) => void Object.assign(panel.style, { left: `${String(80 + at * 3)}px`, top: `${String(60 + at)}px`, right: 'auto', bottom: 'auto' }));
      panel.classList.remove('dragging');
      panel.removeAttribute('style');
      closeSmallWindow();
      await pause(200);
    }
  }
  plain.remove();
  setPrefs({ back });
  await keepNumbers(time === 1 ? 'overs' : `overs-${String(time)}`, Object.fromEntries(Object.entries(kept).map(([name, all]) => [name, all.map(({ frames, work, gap, long }) => [frames, work.p50, work.p95, work.max, gap.missed, gap.max, long.count].join('/')).join(' ')])));
  return missed;
}

export const walk: AreaWalk = {
  titles: {
    'overs-same': '透出的圖和窗口是同一張、同一個位置、同一層遮罩，下面的字看不見', 'overs-words': '上面的字不低於 4.5 : 1', 'overs-smooth': '掉的幀不比實色的多',
    'overs-two': '每個模型兩行', 'overs-two-name': '第一行是模型自己的名字，不帶服務的前綴，比第二行大', 'overs-two-lines': '兩行各佔一行，不換行', 'overs-two-about': '第二行是接入點地址和它的參數', 'overs-two-key': '輸入框下是同一個名字；有兩個同名時帶著服務', 'overs-two-set': '設置裡的模型也是這兩行',
    'overs-every': '這一頁點了會打開東西的每個按鈕，打開的都和窗口是同一張圖', 'overs-page-session': '會話頁', 'overs-page-new': '新會話頁', 'overs-page-bench': '工作台', 'overs-page-sessions': '會話窗口', 'overs-page-tasks': '任務窗口', 'overs-page-skills': '技能窗口', 'overs-page-changes': '改動窗口', 'overs-page-models': '設置：模型', 'overs-page-general': '設置：通用',
    'overs-mode': '權限的菜單', 'overs-model': '模型的菜單', 'overs-add': '加號的單子', 'overs-find': '查找', 'overs-table': '表格的菜單', 'overs-latest': '回到最新', 'overs-notice': '頁頂的提示', 'overs-selected': '選中文字的條', 'overs-tab': '標籤的卡片', 'overs-used': '用量格的提示', 'overs-spine': '輪次的提示', 'overs-panel': '浮在對話上的小窗', 'overs-drag': '拖着它', 'overs-usage': '用量窗口裡的提示', 'overs-narrow': '窄窗口的全局菜單', 'overs-frames': '開關菜單、滾對話、拖小窗時的每一幀',
    'overs-light-mode': '亮圖：權限的菜單', 'overs-light-model': '亮圖：模型的菜單', 'overs-light-add': '亮圖：加號的單子', 'overs-light-panel': '亮圖：浮在對話上的小窗',
  },
  async run({ step, failed }) {
    const hung = async (which: 'dark' | 'light'): Promise<void> => {
      if (!(await hang(which === 'dark' ? painted('dusk') : await daylight()))) failed('overs-mode', 'overs-same');
      await withPaper();
    };
    /** Opened, looked at, judged; `opened` waits for it. */
    const look = async (name: string, selector: string, open: () => void): Promise<void> => {
      open();
      await until(() => present(selector), 4000);
      await pause(450);
      const off = await groundOff(selector);
      const { least, of } = await leastContrast(selector, NOT_THESE);
      if (off > LITTLE) console.warn(`${name}: ${(off * 100).toFixed(1)} % of its ground is not the wallpaper's`);
      if (least < READABLE - 0.02) console.warn(`${name}: words hard to read: ${least.toFixed(2)} ${of}`);
      await step(name, [['overs-same', () => off <= LITTLE], ['overs-words', () => least >= READABLE - 0.02]]);
    };
    const shut = async (selector: string): Promise<void> => {
      press('Escape');
      await until(() => !present(selector), 2000);
    };
    /** Every button in sight that says it opens something, one of each kind, pressed in turn: whatever comes is looked at. `least`: so many there are at the least; `open`: opens the window they are in, and again when it was closed. */
    const every = async (page: string, least: number, open?: () => void): Promise<void> => {
      const within = open === undefined ? '' : '.stage > .panel ';
      const POPS = ':popover-open, .pop, .fn';
      const nameOf = (button: HTMLElement): string => `${button.getAttribute('aria-label') ?? button.textContent ?? ''} ${button.className}`;
      const pressed = new Set<string>();
      const next = (): HTMLElement | undefined => all(`${within}[aria-haspopup]:not([disabled], [aria-disabled="true"])`).find((button) => !pressed.has(nameOf(button)) && button.checkVisibility({ visibilityProperty: true }) && ((at) => at.width > 0 && at.bottom > 0 && at.top < innerHeight)(button.getBoundingClientRect()));
      const said: string[] = [];
      let wrong = 0;
      for (;;) {
        if (open !== undefined && !present(within)) {
          open();
          await until(() => present(within), 3000);
          await pause(900);
        }
        const button = next();
        if (button === undefined) break;
        pressed.add(nameOf(button));
        const before = new Set(all(POPS));
        button.click();
        const come = (): HTMLElement | undefined => all(POPS).find((one) => !before.has(one) && one.getClientRects().length > 0);
        if (!(await until(() => come() !== undefined, 3000))) continue;
        await pause(260);
        const pop = come();
        if (pop === undefined) continue;
        pop.dataset['swept'] = '';
        const off = await groundOff('[data-swept]');
        delete pop.dataset['swept'];
        said.push(`${nameOf(button)} → ${pop.className} ${(off * 100).toFixed(1)} %`);
        if (off > LITTLE) wrong += 1;
        press('Escape');
        if (!(await until(() => !pop.isConnected || pop.getClientRects().length === 0, 700))) button.click();
        await pause(120);
      }
      console.warn(`measured overs ${page}: ${said.join('; ')}`);
      await step(`overs-page-${page}`, [['overs-every', () => wrong === 0 && said.length >= least]]);
    };
    const menus = async (which: string): Promise<void> => {
      for (const [name, pick, shown] of [['mode', '.pick.mode', '.pop.mode'], ['model', '.pick.model', '.pop.model'], ['add', '.round.add', '.fn']] as const) {
        await look(`${which}-${name}`, shown, () => one(`.capsule ${pick}`)?.click());
        if (present(shown)) one(`.capsule ${pick}`)?.click();
        await until(() => !present(shown), 2000);
      }
    };

    await sizeTo(1000, 860);
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    const reading = getState().active;
    await actions.choose('mode', 'trust');
    for (const words of ['回答：文档', '回答：文档']) {
      await actions.send(words);
      await until(running, 5000);
      await until(() => (approveAll(), !running()), 60_000);
    }
    await until(atEnd, 3000);
    await hung('dark');
    await menus('overs');

    // As an earlier version and a file of settings name them: the service before the model.
    const [FAR, ALIKE, LONGEST] = ['custom-models.example.com-v1/flash-4.1-reasoner-1214', 'custom-other.example.com-v1/flash-4.1-reasoner-1214', 'models.example.com/mixture-of-experts-preview-1214'];
    const facts = { protocol: 'openai', window: 262_144, pictures: true, thinks: true } as const;
    const usual = getState().settings?.default ?? '';
    for (const [name, host] of [[FAR, 'models'], [ALIKE, 'other'], [LONGEST, 'models']] as const) await changeConnections({ put: name, settings: { ...facts, model: name.slice(name.indexOf('/') + 1), baseUrl: `https://${host}.example.com/v1` }, key: 'sk-made-up', add: true });
    await changeConnections({ default: usual });
    await actions.choose('model', FAR, reading);
    await until(() => (one('.capsule .pick.model .name')?.textContent ?? '').includes('1214'), 3000);
    one('.capsule .pick.model')?.click();
    await until(() => present('.pop.model'), 3000);
    await pause(400);
    const rowOf = (at: number): HTMLElement | undefined => all('.pop.model .menu-list .menu-row').at(at);
    const oneLine = (element: Element | null | undefined): boolean => element != null && element.getBoundingClientRect().height < 24;
    await step('overs-two', [
      ['overs-two-name', () => rowOf(-3)?.querySelector('.model-name')?.textContent === 'flash-4.1-reasoner-1214' && Number.parseFloat(getComputedStyle(rowOf(-3)!.querySelector('.model-name')!).fontSize) > Number.parseFloat(getComputedStyle(rowOf(-3)!.querySelector('small')!).fontSize)],
      ['overs-two-lines', () => all('.pop.model .menu-list .menu-row').every((row) => oneLine(row.querySelector('.model-name')) && oneLine(row.querySelector('small')))],
      ['overs-two-about', () => rowOf(-3)?.querySelector('small')?.textContent?.startsWith('models.example.com · 上下文 26.2 万') === true],
      ['overs-two-key', () => one('.capsule .pick.model .name')?.textContent === 'flash-4.1-reasoner-1214 · models.example.com'],
    ]);
    one('.capsule .pick.model')?.click();
    await until(() => !present('.pop.model'), 2000);
    openSettings('models', 'connections');
    await until(() => present(`[data-connection="${FAR}"]`), 4000);
    one(`[data-connection="${FAR}"]`)?.scrollIntoView({ block: 'center' });
    await pause(500);
    await step('overs-two-set', [['overs-two-set', () => one(`[data-connection="${FAR}"] .conn-name`)?.textContent === 'flash-4.1-reasoner-1214' && [FAR, LONGEST].every((name) => oneLine(one(`[data-connection="${name}"] .conn-name`)))]]);
    closeSmallWindow();
    await until(() => !present('.is-settings'), 3000);
    await actions.choose('model', usual, reading);
    for (const name of [FAR, ALIKE, LONGEST]) await changeConnections({ remove: name });

    await every('session', 5);

    openFind(reading, '回');
    await look('overs-find', '.findbar', () => undefined);
    await shut('.findbar');
    const said = all('.md').at(-1);
    await look('overs-selected', '.selbar.over-words', () => {
      if (said !== undefined) document.getSelection()?.selectAllChildren(said);
      document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    });
    document.getSelection()?.removeAllRanges();
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    const table = one('.md .table-box');
    if (table !== null) {
      table.scrollIntoView({ block: 'center' });
      await look('overs-table', '.table-menu', () => table.querySelector<HTMLElement>('.table-copy')?.click());
      await shut('.table-menu');
    }
    await look('overs-latest', '.to-latest', () => chat()?.scrollTo({ top: 0, behavior: 'instant' }));
    // Above the conversation, over its words.
    actions.done('连接已恢复，之前的内容都在');
    await look('overs-notice', '.notices .banner', () => undefined);
    const told = getState().message;
    if (told !== undefined) actions.unsay(told);
    const tab = all('.tabs [data-session]').at(-1);
    await look('overs-tab', '.tab-card', () => over(tab));
    out(tab);
    await until(() => !present('.tab-card'), 2000);
    await look('overs-used', '.rail-used .use-tip', () => over(all('.rail-used i').at(-2)));
    out(all('.rail-used i').at(-2));
    one('.rail-used')?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));

    // A small window over the conversation, where it opened and while it is dragged.
    await sizeTo(800);
    await look('overs-panel', '.stage > .panel', () => toggleSmallWindow('turns'));
    const [panel, head] = [one('.stage > .panel'), one('.stage > .panel > .panel-head')];
    if (panel !== null && head !== null) {
      const at = head.getBoundingClientRect();
      const go = (kind: string, x: number, y: number): void => void head.dispatchEvent(new PointerEvent(kind, { bubbles: true, pointerId: 1, button: 0, clientX: x, clientY: y }));
      const { setPointerCapture } = head;
      head.setPointerCapture = () => undefined;
      await look('overs-drag', '.stage > .panel', () => (go('pointerdown', at.left + 40, at.top + 12), go('pointermove', at.left - 60, at.top + 90)));
      go('pointerup', at.left - 60, at.top + 90);
      head.setPointerCapture = setPointerCapture;
      await pause(300);
    }
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    await sizeTo(520, 820);
    await look('overs-narrow', '.rail-pop', () => one('.rail-menu .rail-btn')?.click());
    await shut('.rail-pop');

    await sizeTo(1280);
    toggleSmallWindow('usage');
    await until(() => present('.use-bars > span'), 5000);
    await look('overs-usage', '.use-at .use-tip', () => {
      for (let n = 0; n < 2; n += 1) one('.use-bars')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true }));
    });
    closeSmallWindow();
    await actions.openAt(LONG, 360);
    await until(() => present('.spine-row'), 15_000);
    await pause(500);
    await look('overs-spine', '.spine-tip', () => over(all('.spine-row').find((row) => row.getBoundingClientRect().top > innerHeight / 2)));

    await sizeTo(1000);
    await actions.open(reading);
    await until(() => getState().active === reading && present('.capsule .pick.mode'), 5000);
    await step('overs-frames', [['overs-smooth', await smooth()]]);

    await sizeTo(1280, 860);
    for (const [page, tool, least] of [['sessions', 'sessions', 1], ['tasks', 'tasks', 1], ['skills', 'skills', 0], ['changes', 'changes', 0]] as const) {
      await every(page, least, () => toggleSmallWindow(tool));
      closeSmallWindow();
      await until(() => !present('.panel'), 3000);
    }
    for (const page of ['models', 'general'] as const) {
      await every(page, 1, () => openSettings(page));
    }
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    actions.activate(BENCH);
    await pause(900);
    await every('bench', 1);
    await actions.newSession(bridge.selftestProject);
    await pause(700);
    await every('new', 4);
    await actions.open(reading);

    await sizeTo(800);
    await until(() => getState().active === reading && present('.capsule .pick.mode'), 5000);
    await hung('light');
    await menus('overs-light');
    await look('overs-light-panel', '.stage > .panel', () => toggleSmallWindow('turns'));
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    await sizeTo();
  },
};
