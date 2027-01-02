/** Answers as documents, and the view while one comes: what is sent from the input, followed, left and come back to. */

import { bridge } from '../bridge.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { hang, painted } from './hang.ts';
import { atEnd, box, chat, clearOfSystem, keyIn, leftBehind, ownClipboard, pause, present, press, readThrough, running, show, sizeTo, typeIn, until, whole, type AreaWalk, type Walk } from './kit.ts';
import { hides } from './wall.ts';

const all = <E extends HTMLElement>(selector: string): readonly E[] => [...document.querySelectorAll<E>(selector)];
const one = <E extends HTMLElement = HTMLElement>(selector: string): E | null => document.querySelector<E>(selector);
const ended = async (): Promise<void> => {
  await until(running, 5000);
  await until(() => !running(), 60_000);
  await pause(600);
};
/** Typed and sent with Enter, as a person does. */
const say = (text: string): void => (typeIn(text), keyIn('Enter'));
const seen = (element: Element | null): boolean => {
  const [at, view] = [element?.getBoundingClientRect(), chat()?.getBoundingClientRect()];
  return at !== undefined && view !== undefined && at.height > 0 && at.top >= view.top && at.bottom <= view.bottom;
};
const cellsRight = (table: number): string => [...(all('.md .table-box table')[table]?.querySelectorAll('th') ?? [])].map((cell) => (getComputedStyle(cell).textAlign === 'right' ? 'r' : 'l')).join('');

/** Lists whose last words stand further in, and one that ends with code. */
const LISTS = [
  '<ul><li>1<ul><li>2</li></ul></li></ul>',
  '<ol><li><p>1</p><ul><li><p>2</p></li></ul></li></ol>',
  '<ol><li><p>1</p><div class="codeblock"><pre><code>2</code></pre></div></li></ol>',
];
/** How much higher each is while its words still come: the mark after the last of them takes no line of its own. */
const higherWhileComing = (): number[] =>
  LISTS.map((html) => {
    const message = document.createElement('div');
    message.className = 'msg agent';
    message.innerHTML = `<div class="md streaming">${html}</div>`;
    document.querySelector('.msg.agent')?.after(message);
    const coming = message.offsetHeight;
    message.firstElementChild?.classList.remove('streaming');
    const came = message.offsetHeight;
    message.remove();
    return came === 0 ? Number.NaN : coming - came;
  });

async function documents({ step }: Walk): Promise<void> {
  say('回答：文档');
  await ended();
  await until(() => present('.md .diagram-art svg'), 20_000);
  show('.md .note-mark');
  await step('answer-words', [
    ['answer-marks', () => all('.note-mark').map((mark) => mark.textContent).join() === '1,2'],
    ['answer-numbers-right', () => cellsRight(0) === 'lrrl'],
    ['answer-lists-still', () => higherWhileComing().join() === '0,0,0'],
    ['answer-wide-fades', () => all('.md .table-box').map((table) => table.classList.contains('more')).join() === 'false,true'],
  ]);
  one('.note-mark button')?.click();
  await until(() => seen(one('.notes li')), 3000);
  await step('answer-notes', [['answer-note-seen', () => seen(one('.notes li')) && document.activeElement === one('.notes li')], ['answer-notes-two', () => all('.notes li').length === 2]]);
  one('.note-back')?.click();
  await until(() => seen(one('.note-mark')), 3000);
  const back = seen(one('.note-mark'));

  const wide = all('.md .table-box')[1];
  wide?.querySelector<HTMLButtonElement>('.table-copy')?.click();
  await until(() => present('.table-menu'), 2000);
  wide?.scrollIntoView({ block: 'center' });
  await step('answer-table-menu', [['answer-note-back', () => back], ['answer-table-three', () => all('.table-menu button').length === 3]]);
  press('Escape');
  const closed = await until(() => !present('.table-menu'), 2000);
  const scroller = wide?.querySelector<HTMLElement>('.scroll');
  scroller?.scrollTo({ left: 9999 });
  await until(() => wide?.classList.contains('more') === false, 2000);
  one('.details-head')?.click();
  await until(() => present('.details .inner .codeblock'), 2000);
  show('.md .of-diff');
  await step('answer-code', [
    ['answer-menu-closed', () => closed],
    ['answer-fade-gone', () => wide?.classList.contains('more') === false],
    ['answer-diff-named', () => /diff/i.test(one('.codeblock:has(.of-diff) .lang')?.textContent ?? '') && (one('.codeblock:has(.of-diff) .lang')?.textContent ?? '').includes('src/timeout.ts') && all('.codeblock:has(.of-diff) .code-head .icon').length === 1],
    ['answer-details-open', () => (one('.details .inner')?.textContent ?? '').includes('两次请求来自同一客户端')],
  ]);

  show('.md .diagram');
  await step('answer-diagram', [['answer-diagram-drawn', () => present('.md .diagram-art svg')], ['answer-diagram-bad', () => present('.md .diagram .dstate.bad') && present('.md .diagram .line.bad')]]);
  const enlarge = async (): Promise<void> => {
    one<HTMLButtonElement>('.md .diagram .code-head .icon[aria-label="放大"]')?.click();
    await until(() => present('.diagram-view'), 3000);
  };
  await enlarge();
  await step('answer-viewer', [['answer-viewer-reached', () => whole('.diagram-view') && clearOfSystem('.diagram-view-head > span')], ['answer-viewer-fits', () => { const [art, canvas] = [one('.diagram-view-art')?.getBoundingClientRect(), one('.diagram-view-canvas')?.getBoundingClientRect()]; return art !== undefined && canvas !== undefined && art.top >= canvas.top && art.bottom <= canvas.bottom; }]]);
  // Over a wallpaper it shows the same picture, and hides the page.
  const { theme } = getPrefs();
  await hang(painted('dusk'));
  await step('answer-viewer-wall', [['answer-viewer-seen', () => hides('.diagram-view')]]);
  setPrefs({ theme });
  await until(() => !document.documentElement.hasAttribute('data-wall'), 4000);
  const canvas = one('.diagram-view-canvas');
  const middle = canvas?.getBoundingClientRect() ?? new DOMRect();
  const art = (): DOMRect => one('.diagram-view-art')?.getBoundingClientRect() ?? new DOMRect();
  const before = art();
  const at = { clientX: before.left, clientY: before.top };
  for (let n = 0; n < 3; n += 1) canvas?.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: -100, ...at }));
  await pause(100);
  const zoomed = art();
  const pointer = (kind: string, x: number, y: number): void => void canvas?.dispatchEvent(new PointerEvent(kind, { bubbles: true, pointerId: 1, button: 0, clientX: middle.left + x, clientY: middle.top + y }));
  // A pointer made here is none the page can hold on to.
  if (canvas !== null) canvas.setPointerCapture = () => undefined;
  pointer('pointerdown', 200, 200);
  pointer('pointermove', 120, 260);
  pointer('pointerup', 120, 260);
  await pause(100);
  const moved = art();
  await step('answer-viewer-moved', [
    ['answer-wheel-zooms', () => zoomed.width > before.width * 1.5],
    ['answer-wheel-point', () => Math.abs(zoomed.left - before.left) < 1.5 && Math.abs(zoomed.top - before.top) < 1.5],
    ['answer-drag-moves', () => Math.abs(moved.left - zoomed.left + 80) < 1.5 && Math.abs(moved.top - zoomed.top - 60) < 1.5],
  ]);
  one<HTMLButtonElement>('[data-act="export-svg"]')?.click();
  const exported = await until(() => (one('.notices')?.textContent ?? '').includes('已导出到'), 5000);
  const clipboard = ownClipboard();
  // A page that draws without rest has no idle moment, and only in one does its own thread make a file of a canvas.
  const onPage = HTMLCanvasElement.prototype.toBlob;
  HTMLCanvasElement.prototype.toBlob = () => undefined;
  const copies = (): string => one('[data-act="copy-picture"]')?.textContent ?? '';
  const asked = performance.now();
  one<HTMLButtonElement>('[data-act="copy-picture"]')?.click();
  await until(() => copies() !== '复制为图片', 15_000);
  const taken = [copies(), ...clipboard.copied];
  console.warn(`answer: the diagram as a picture: ${copies()} after ${(performance.now() - asked).toFixed(0)} ms`);
  await until(() => copies() === '复制为图片', 3000);
  // Words copied while the picture is still made stay; the large view closed at once, the picture comes all the same.
  one<HTMLButtonElement>('[data-act="copy-picture"]')?.click();
  one<HTMLButtonElement>('.codeblock:has(.of-diff) .code-head .icon')?.click();
  await until(() => copies() === '未能复制', 5000);
  const stayed = clipboard.copied.length === 2 && typeof clipboard.copied[1] === 'string' && copies() === '未能复制';
  one<HTMLButtonElement>('[data-act="copy-picture"]')?.click();
  press('Escape');
  await until(() => !present('.diagram-view') && clipboard.copied.length > 2, 5000);
  const came = clipboard.copied[2] instanceof Blob && !present('.diagram-view');
  await enlarge();
  const anew = copies() === '复制为图片';
  clipboard.takes = false;
  const again = performance.now();
  one<HTMLButtonElement>('[data-act="copy-picture"]')?.click();
  await until(() => copies() === '未能复制', 5000);
  console.warn(`answer: the same, refused: ${copies()} after ${(performance.now() - again).toFixed(0)} ms`);
  HTMLCanvasElement.prototype.toBlob = onPage;
  await step('answer-viewer-copied', [
    ['answer-exported', () => exported],
    ['answer-picture-there', () => taken[0] === '已复制' && taken[1] instanceof Blob && taken[1].type === 'image/png' && taken[1].size > 1000],
    ['answer-picture-refused', () => copies() === '未能复制' && clipboard.copied.length === 3],
    ['answer-picture-last', () => stayed],
    ['answer-picture-closed', () => came && anew],
  ]);
  one<HTMLButtonElement>('.diagram-view-head .text')?.click();
  await step('answer-viewer-source', [['answer-source', () => (one('.diagram-view-source')?.textContent ?? '').startsWith('flowchart TD')]]);
  press('Escape');
  await until(() => !present('.diagram-view'), 2000);
  // A key that is only a sign says it in its place.
  show('.md .of-diff');
  one<HTMLButtonElement>('.codeblock:has(.of-diff) .code-head .icon')?.click();
  await until(() => present('.codeblock:has(.of-diff) .copied.failed'), 3000);
  await step('answer-copy-refused', [['answer-copy-said', () => (one('.codeblock:has(.of-diff) .copied.failed')?.textContent ?? '') === '未能复制']]);
  clipboard.takes = true;
  await until(() => !present('.codeblock:has(.of-diff) .copied'), 6000);
  one<HTMLButtonElement>('.codeblock:has(.of-diff) .code-head .icon')?.click();
  await until(() => present('.codeblock:has(.of-diff) .copied'), 3000);
  await step('answer-copy-taken', [['answer-copy-there', () => (one('.codeblock:has(.of-diff) .copied:not(.failed)')?.textContent ?? '') === '已复制' && String(clipboard.copied.at(-1)).includes('withTimeout')]]);
  clipboard.back();

  await sizeTo(480);
  setPrefs({ theme: 'light', language: 'en' });
  show('.md .table-box');
  await step('answer-narrow', [['answer-fits', () => document.documentElement.scrollWidth <= innerWidth]]);
  show('.md .diagram');
  await step('answer-narrow-diagram', []);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
}

/** How far the columns of the answer's tables went to and fro while its words came: only where they were in sight. */
function columnsMoving(): () => string {
  const seen = new Map<number, readonly number[]>();
  const moved = new Map<number, { px: number; times: number; most: number }>();
  let on = true;
  const look = (): void => {
    if (!on) return;
    [...(all('.msg.agent').at(-1)?.querySelectorAll('.table-box .scroll') ?? [])].forEach((scroll, table) => {
      const [from, wide] = [scroll.getBoundingClientRect().left, scroll.clientWidth];
      const now = [...scroll.querySelectorAll('th')].map((cell) => Math.min(wide, cell.getBoundingClientRect().left - from));
      const by = (seen.get(table) ?? now).reduce((sum, left, n) => sum + Math.abs((now[n] ?? left) - left), 0);
      const so = moved.get(table) ?? { px: 0, times: 0, most: 0 };
      moved.set(table, by > 0.5 ? { px: so.px + by, times: so.times + 1, most: Math.max(so.most, by) } : so);
      seen.set(table, now);
    });
    requestAnimationFrame(look);
  };
  look();
  return () => ((on = false), [...moved.values()].map(({ px, times, most }) => `${px.toFixed(0)} px in ${String(times)}, ${most.toFixed(0)} at most`).join('; '));
}

/** Tables: sentences go on to the next line before the table is wider than the answer; short words and numbers never do. */
async function tables({ step }: Walk): Promise<void> {
  say('回答：表格');
  const moving = columnsMoving();
  await ended();
  console.warn(`answer: columns moved while the tables came: ${moving()}`);
  // Asked for anew each time: in the other language the answer is drawn anew.
  const boxes = (): readonly HTMLElement[] => [...(all('.msg.agent').at(-1)?.querySelectorAll<HTMLElement>('.table-box .scroll') ?? [])];
  const sideways = (): string => boxes().map((scroll) => (scroll.scrollWidth - scroll.clientWidth > 1 ? 'wider' : 'fits')).join();
  const linesOf = (cell: Element): number => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    let [lines, bottom] = [0, -Infinity];
    for (const at of [...range.getClientRects()].filter(({ width }) => width > 0).sort((a, b) => a.top - b.top)) {
      if (at.top >= bottom - 2) lines += 1;
      bottom = Math.max(bottom, at.bottom);
    }
    return lines;
  };
  const cells = (): readonly Element[] => boxes().flatMap((scroll) => [...scroll.querySelectorAll('th, td')]);
  /** Those of short words, numbers and code alone. */
  const short = (): readonly Element[] => cells().filter((cell) => (cell.textContent ?? '').length < 12 || /^[\d\s:,-]+$/.test(cell.textContent ?? ''));
  const said = (): void => console.warn(`answer: tables at ${String(innerWidth)}: ${boxes().map((scroll) => `${String(scroll.scrollWidth)} of ${String(scroll.clientWidth)} (${[...scroll.querySelectorAll('th')].map((cell) => cell.getBoundingClientRect().width.toFixed(1)).join(' ')})`).join('; ')}`);
  const see = (n: number): void => boxes()[n]?.scrollIntoView({ block: 'center' });
  see(0);
  said();
  await step('answer-tables', [
    ['answer-tables-fit', () => sideways() === 'fits,fits,fits,fits'],
    ['answer-short-whole', () => short().length > 40 && short().every((cell) => linesOf(cell) === 1)],
  ]);
  setPrefs({ theme: 'light', language: 'en' });
  see(2);
  await step('answer-tables-light', []);
  await sizeTo(520);
  said();
  see(2);
  await step('answer-tables-narrow', [
    ['answer-short-whole', () => short().length > 40 && short().every((cell) => linesOf(cell) === 1)],
    ['answer-sentence-lines', () => { const long = cells().filter((cell) => (cell.textContent ?? '').length > 20); return long.length > 8 && long.every((cell) => cell.clientWidth >= 156); }],
    ['answer-fits', () => document.documentElement.scrollWidth <= innerWidth],
  ]);
  setPrefs({ theme: 'dark', language: 'zh' });
  see(0);
  await step('answer-tables-narrow-dark', []);
  await sizeTo();
}

/** The menu of a file named in an answer: it keeps to the name as the answer grows and as it is scrolled, and is over once the name is out of sight. */
async function fileMenu({ step }: Walk): Promise<void> {
  say('回答：文件');
  const link = (): HTMLElement | undefined => [...(all('.msg.agent').at(-1)?.querySelectorAll<HTMLElement>('.flink') ?? [])].find((one) => one.textContent === 'src/config.ts:1');
  const menu = (): HTMLElement | null => one('.floating.menu');
  const came = await until(() => link() !== undefined, 10_000);
  const open = async (): Promise<number> => {
    const at = link()?.getBoundingClientRect() ?? new DOMRect();
    link()?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: at.left + 20, clientY: at.bottom - 4 }));
    await until(() => present('.floating.menu'), 3000);
    return apart();
  };
  /** From the top of the name to the top of the menu, where it is laid out: it opens growing. */
  const apart = (): number => (menu()?.offsetTop ?? Number.NaN) - (link()?.getBoundingClientRect().top ?? Number.NaN);
  const linkTop = (): number => link()?.getBoundingClientRect().top ?? Number.NaN;
  // While the answer grows, the view at its end: opened with room under the name, and looked at as each frame is made.
  await until(() => !present('.to-latest') && linkTop() < 480, 10_000);
  const first = await open();
  const from = linkTop();
  const frames: number[] = [];
  let looking = true;
  const look = (): void => {
    if (!looking) return;
    frames.push(apart());
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  await until(() => from - linkTop() > 100 || !present('.floating.menu'), 5000);
  looking = false;
  const [wentUp, stayed, least, most] = [from - linkTop(), present('.floating.menu'), Math.min(...frames), Math.max(...frames)];
  console.warn(`answer: the file's menu while the answer grew: ${came ? '' : 'no link, '}opened ${first.toFixed(0)} px from its name at ${from.toFixed(0)}, which went up ${wentUp.toFixed(0)}; ${least.toFixed(0)} to ${most.toFixed(0)} px in ${String(frames.length)} frames`);
  press('Escape');
  await ended();
  // Scrolled by the person, a little, and then out of sight.
  link()?.scrollIntoView({ block: 'center' });
  await pause(300);
  const [again, before] = [await open(), linkTop()];
  chat()?.scrollBy({ top: 80 });
  await pause(200);
  const [scrolled, by] = [apart(), before - linkTop()];
  console.warn(`answer: the file's menu while it was scrolled: ${again.toFixed(0)} px from its name, the name went ${by.toFixed(0)}, then ${scrolled.toFixed(0)} px`);
  await step('answer-file-menu', [
    ['answer-file-menu-grows', () => came && stayed && frames.length > 2 && wentUp > 40 && most - least <= 2],
    ['answer-file-menu-scrolls', () => Math.abs(by) > 40 && Math.abs(scrolled - again) <= 2 && whole('.floating.menu')],
  ]);
  chat()?.scrollBy({ top: 2000 });
  const gone = await until(() => !present('.floating.menu'), 1500);
  await step('answer-file-menu-gone', [['answer-file-menu-over', () => gone]]);
  press('Escape');
  await until(() => !present('.floating.menu'), 2000);
}

/** A link the window opens nowhere: pressed, it says so, with the address to copy. */
async function links({ step }: Walk): Promise<void> {
  say('回答：链接');
  await ended();
  const [mail, page] = all('.md a.outward, .md a[href^="mailto:"]').slice(-2);
  page?.click();
  await pause(300);
  const quiet = !present('.banner.card');
  mail?.focus();
  mail?.click();
  await until(() => present('.banner.card'), 3000);
  const said = (): string => one('.banner.card')?.textContent ?? '';
  await step('answer-link', [
    ['answer-link-said', () => said().includes('未能打开链接：不是网页地址') && said().includes('mailto:platform@example.com')],
    ['answer-link-quiet', () => quiet],
  ]);
  await sizeTo(380, 760);
  setPrefs({ theme: 'light', language: 'en' });
  actions.closeProblem();
  await pause(300);
  if (present('.to-latest')) one<HTMLButtonElement>('.to-latest')?.click();
  await until(atEnd, 3000);
  all('.md a.outward, .md a[href^="mailto:"]').at(-2)?.click();
  await until(() => present('.banner.card'), 3000);
  await step('answer-link-narrow', [['answer-fits', () => document.documentElement.scrollWidth <= innerWidth && whole('.banner.card') && /^[^\u4e00-\u9fff]+$/.test(said())]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
  actions.closeProblem();
  // What can be done with an answer is there while the pointer is on it, or a key has gone into it: not left behind by a press.
  const link = all('.md a[href^="mailto:"]').at(-1);
  const at = link?.getBoundingClientRect();
  const mouse = (kind: string, x: number, y: number, count?: number): Promise<unknown> => bridge.call('browser.selftest-mouse', kind, x, y, count);
  const [x, y] = [(at?.left ?? 0) + 20, (at?.top ?? 0) + (at?.height ?? 0) / 2];
  const acts = (): number => Number(getComputedStyle(all('.foot .more').at(-1)!).opacity);
  await mouse('mouseMove', x, y);
  const pointed = await until(() => acts() === 1, 2000);
  /** What can be done with it is in the line that says how the turn ended: beside what that says, over none of it, all as tall. */
  const inLine = (): boolean => {
    const foot = all('.foot').at(-1);
    const [said, more] = [foot?.querySelector('.foot-line')?.lastElementChild?.getBoundingClientRect(), foot?.querySelector('.more')?.getBoundingClientRect()];
    // Where it is narrow the time of day is left out: only what is drawn counts.
    const parts = [...(foot?.querySelectorAll('.line-acts button, .more > time, .more > span:not(.line-acts)') ?? [])].filter((one) => one.getClientRects().length > 0).map((one) => one.getBoundingClientRect());
    const middles = parts.map((one) => Math.round(one.top + one.height / 2));
    return more !== undefined && parts.length >= 4 && (said === undefined || said.right <= more.left) && more.right <= innerWidth && Math.max(...middles) - Math.min(...middles) <= 1 && !present('.msg.agent:last-of-type .answer-acts');
  };
  await pause(200);
  await step('answer-acts-in-line', [['answer-acts-one-line', inLine]]);
  await mouse('mouseDown', x, y, 1);
  await mouse('mouseUp', x, y, 1);
  await until(() => document.activeElement === link, 2000);
  const pressed = document.activeElement === link;
  await mouse('mouseMove', innerWidth / 2, innerHeight - 10);
  await until(() => acts() === 0, 1500);
  for (const [name, width, theme, language] of [['answer-acts-narrow', 480, 'dark', 'zh'], ['answer-acts-least', 380, 'light', 'en']] as const) {
    setPrefs({ theme, language });
    await sizeTo(width, 800);
    await pause(300);
    const box = all('.foot').at(-1)!.getBoundingClientRect();
    await mouse('mouseMove', box.left + 10, box.top + 10);
    await until(() => acts() === 1, 1500);
    await pause(200);
    await step(name, [['answer-acts-one-line', inLine]]);
  }
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
  await mouse('mouseMove', innerWidth / 2, innerHeight - 10);
  await until(() => acts() === 0, 1500);
  await step('answer-acts-gone', [['answer-acts-pointed', () => pointed && pressed], ['answer-acts-left', () => acts() === 0]]);
  actions.closeProblem();
}

/** Read further up, what is at the top of the view stays there: at any width, beside a window, and in the other language. */
async function keepsPlace({ step }: Walk): Promise<void> {
  chat()?.scrollBy({ top: -3000 });
  await until(() => present('.to-latest'), 3000);
  await pause(400);
  const { words, moved } = await readThrough('.msg.agent .md > p');
  await step('answer-kept', [['answer-kept-found', () => words !== ''], ['answer-kept-place', () => moved.length === 0]]);
  // Back at the end, the same changes keep the end, whatever was read before them.
  one<HTMLButtonElement>('.to-latest')?.click();
  await until(atEnd, 3000);
  const ends: boolean[] = [];
  const changes = (): void => one<HTMLButtonElement>('.tools [data-tool="changes"]')?.click();
  for (const change of [() => sizeTo(380, 760), () => setPrefs({ language: 'en' }), () => sizeTo(), () => setPrefs({ language: 'zh' }), changes, changes]) {
    await change();
    await pause(500);
    ends.push(atEnd() && !present('.to-latest'));
  }
  await step('answer-end-kept', [['answer-still-end', () => ends.every(Boolean)]]);
}

/** Pictures in an answer: the project's own are shown and open large; what is too large, gone or outside is named. */
async function picturesShown({ step }: Walk): Promise<void> {
  say('回答：图片');
  await ended();
  const drawn = (): readonly HTMLImageElement[] => all<HTMLImageElement>('.md .picture-open.in-words .md-img');
  const names = (): readonly string[] => all('.md .md-img-link.of-file').map((one) => one.textContent ?? '');
  await until(() => drawn().length === 2 && names().length === 3 && names().every((name) => /图片无法显示|MB/.test(name)), 10_000);
  show('.md .picture-open.in-words');
  await step('answer-pictures', [
    ['answer-pictures-two', () => drawn().length === 2 && drawn().every((one) => one.naturalWidth > 0)],
    ['answer-pictures-whole', () => drawn().every((one) => Math.abs(one.clientWidth / one.clientHeight - one.naturalWidth / one.naturalHeight) < 0.02)],
  ]);
  all('.md .md-img-link').at(-1)?.scrollIntoView({ block: 'center' });
  await step('answer-pictures-named', [
    ['answer-picture-big', () => /^recording\.png14 MB打开$/.test(names()[0] ?? '') && present('.md .md-img-link [data-act="open"]')],
    ['answer-picture-none', () => names()[1] === '上一版图片无法显示' && names()[2] === 'elsewhere.png图片无法显示'],
    ['answer-picture-web', () => (all('.md button.md-img-link').at(-1)?.textContent ?? '').includes('example.com')],
  ]);
  const second = all<HTMLButtonElement>('.md .picture-open.in-words')[1];
  second?.focus();
  second?.click();
  await until(() => present('.picture-view img'), 3000);
  const large = one('.picture-view img')?.getBoundingClientRect();
  await step('answer-picture-large', [
    ['answer-picture-larger', () => large !== undefined && large.width > (second?.clientWidth ?? 9999)],
    ['answer-picture-held', () => document.activeElement === one('.picture-view')],
  ]);
  one('.picture-save')?.click();
  await until(() => (one('.picture-save')?.getAttribute('title') ?? '') !== '', 5000);
  await step('answer-picture-saved', [
    ['answer-picture-save', () => /图片 \d{4}-\d\d-\d\d \d\d\.\d\d\.\d\d\.(svg|png)$/.test(one('.picture-save')?.title ?? '')],
    ['answer-viewer-reached', () => whole('.picture-view')],
  ]);
  press('Escape');
  const shut = await until(() => !present('.picture-view'), 2000);
  const back = document.activeElement === second;
  await sizeTo(480);
  setPrefs({ theme: 'light', language: 'en' });
  await pause(600);
  show('.md .picture-open.in-words');
  await step('answer-pictures-narrow', [['answer-picture-back', () => shut && back], ['answer-fits', () => document.documentElement.scrollWidth <= innerWidth && drawn().every((one) => one.getBoundingClientRect().right <= innerWidth)]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
}

/**
 * Watches the view while `during` holds: how often it grew, how often it was then left behind, and
 * whether it ever moved back up. Looked at as the frame is laid out, after the conversation's own observer: a task run
 * later sees words that no frame has shown yet.
 */
async function watch(during: () => boolean): Promise<{ readonly grew: number; readonly lost: number; readonly back: number }> {
  let [grew, lost, back] = [0, 0, 0];
  let before = chat()?.scrollTop ?? 0;
  let tall = chat()?.scrollHeight ?? 0;
  const observer = new ResizeObserver(() => {
    const view = chat();
    if (view === null) return;
    grew += 1;
    if (leftBehind()) lost += 1;
    if (view.scrollTop < before - 1 && view.scrollHeight >= tall) back += 1;
    before = view.scrollTop;
    tall = view.scrollHeight;
  });
  const content = chat()?.firstElementChild;
  if (content instanceof Element) observer.observe(content);
  while (during()) await pause(50);
  observer.disconnect();
  return { grew, lost, back };
}

async function following({ step }: Walk): Promise<void> {
  // Sent from far up: the view goes to the end, and keeps to it while the words come.
  chat()?.scrollTo({ top: 0 });
  await until(() => present('.to-latest'), 3000);
  say('回答：很长');
  await until(running, 5000);
  const went = await until(atEnd, 1500);
  await until(() => (all('.msg.agent .md').at(-1)?.textContent ?? '').includes('第 3 处'), 20_000);
  const until10 = performance.now() + 2500;
  const followed = await watch(() => running() && performance.now() < until10);
  // Not enough growth is a walk that looked too late; any lost is the view left behind.
  console.warn(`answer: followed ${String(followed.grew)} growths, ${String(followed.lost)} left behind, ${String(followed.back)} back`);
  await step('answer-follows', [['answer-sent-end', () => went], ['answer-kept-end', () => followed.grew > 20 && followed.lost === 0], ['answer-never-back', () => followed.back === 0]]);
  // Read further up, slowly: a few pixels at a time, the words still coming. The view stays with the reader.
  for (let n = 0; n < 40; n += 1) {
    chat()?.scrollBy({ top: -6 });
    await new Promise((done) => requestAnimationFrame(done));
  }
  const top = chat()?.scrollTop ?? 0;
  const free = !atEnd();
  const coming = running();
  await pause(900);
  const stayed = Math.abs((chat()?.scrollTop ?? 0) - top) < 2;
  console.warn(`answer: left at ${String(top)}, now ${String(chat()?.scrollTop ?? 0)}; still coming ${String(coming)}`);
  await step('answer-left', [['answer-slow-up', () => free], ['answer-stays', () => coming && stayed], ['answer-latest', () => present('.to-latest')]]);
  // Said again while it is at work, from up there: to the end once more.
  one<HTMLButtonElement>('.to-latest')?.click();
  await until(atEnd, 3000);
  await ended();
  await step('answer-ended', [['answer-at-end', atEnd], ['answer-input-free', () => box()?.value === '']]);
}

/** What waits for the person, in the input: the model's questions, and whose an approval is. */
async function questions({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'careful');
  say('提问：两个');
  await until(() => present('.capsule .ask .opt'), 10_000);
  const head = (): string => one('.capsule .ask .q-head')?.textContent ?? '';
  const right = (selector: string): number => one(selector)?.getBoundingClientRect().right ?? -99;
  await step('answer-question', [
    ['answer-question-skip', () => { const [skip, card] = [one('.capsule .ask [data-act="skip"]')?.getBoundingClientRect(), one('.capsule .ask')?.getBoundingClientRect()]; return skip !== undefined && card !== undefined && right('.capsule .ask') - skip.right < 88 && skip.top - card.top < 16; }],
    ['answer-question-first', () => !head().includes('本轮第')],
    ['answer-question-options', () => all('.capsule .ask .opt').length === 2],
  ]);
  keyIn('1');
  await until(() => head().includes('本轮第 2 个问题'), 10_000);
  await step('answer-question-second', [['answer-question-nth', () => head().includes('本轮第 2 个问题')], ['answer-question-kept', () => (one('.asked-card .asked-a')?.textContent ?? '') === '仅包含用户可见的改动']]);
  say('用 0.4.0');
  await until(() => !running(), 20_000);

  say('提问：成员');
  await until(() => present('.capsule .ask .of-member'), 20_000);
  await step('answer-member-asks', [['answer-member-named', () => one('.capsule .ask .of-member')?.textContent === '成员 · 测试']]);
  keyIn('Escape');
  await until(() => !present('.capsule .ask') && !running(), 20_000);
  await pause(600);
}

/** Asked while the person is away: nothing waits, and the conversation says what became of it. */
async function awayFrom({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  say('提问：两个');
  await until(() => present('.capsule .ask .opt'), 10_000);
  // One is on screen as they leave; the three after it are asked while they are gone.
  await actions.ask({ kind: 'presence', away: true });
  await until(() => !running(), 20_000);
  say('提问：两个');
  await ended();
  await actions.ask({ kind: 'presence', away: false });
  const said = (): readonly string[] => all('.asked-card .asked-a').map((one) => one.textContent ?? '');
  await step('answer-away', [['answer-away-all', () => said().map((words) => words === '当时无人回答，Agent 已继续' ? 'why' : words).join() === 'why,why,无人回答,无人回答,why'], ['answer-away-goes-on', () => !present('.capsule .ask') && (all('.msg.agent .md').at(-1)?.textContent ?? '') !== '']]);
  await sizeTo(480);
  setPrefs({ theme: 'light', language: 'en' });
  await pause(700);
  await step('answer-away-narrow', [['answer-away-english', () => said().length > 0 && said().every((words) => /^(No one available to answer|No one was there to answer)/.test(words))], ['answer-acts-line', () => all('.msg.person .acts').every((one) => one.clientHeight < 30 && one.getBoundingClientRect().left >= 0)], ['answer-fits', () => document.documentElement.scrollWidth <= innerWidth]]);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
}

export const walk: AreaWalk = {
  titles: {
    'answer-question': '提問：選項和「跳过」', 'answer-question-skip': '「跳过 Esc」在右上角，旁邊是停止和收起', 'answer-question-first': '第一個不寫第幾個', 'answer-question-options': '兩個選項',
    'answer-question-second': '同一輪再問一次', 'answer-question-nth': '寫著「本轮第 2 个问题」', 'answer-question-kept': '上一問和回答留在對話裡', 'answer-member-asks': '成員請求批准', 'answer-member-named': '寫著是哪個成員',
    'answer-words': '回答：腳註的號、數字列靠右、寬表右邊漸隱', 'answer-marks': '腳註按出現的次序編號', 'answer-numbers-right': '全是數字的列靠右，時間不算', 'answer-wide-fades': '只有寬表漸隱',
    'answer-notes': '點腳註：到末尾的說明', 'answer-note-seen': '說明在眼前，焦點在上面', 'answer-notes-two': '兩條說明在末尾', 'answer-note-back': '點 ↩ 回到正文',
    'answer-tables': '表格：整句話換行，不橫向滾動；短詞和數字一行', 'answer-tables-fit': '四張都不用橫向滾動', 'answer-short-whole': '短詞、數字和代碼不拆成兩行', 'answer-tables-light': '同一處，淺色、英文', 'answer-tables-narrow': '窗口 520 寬', 'answer-sentence-lines': '整句話的一格不窄於十二個字', 'answer-tables-narrow-dark': '同一處，深色、中文',
    'answer-file-menu': '文件名的菜單：和文件名一起動', 'answer-file-menu-grows': '回答變長時，菜單和文件名的距離不變', 'answer-file-menu-scrolls': '人滾動時，菜單和文件名的距離不變', 'answer-file-menu-gone': '文件名滾出視野', 'answer-file-menu-over': '菜單關上',
    'answer-table-menu': '表格：複製為 Markdown、複製為 CSV、導出 CSV', 'answer-table-three': '三項', 'answer-menu-closed': 'Esc 關掉',
    'answer-code': '代碼塊：語言和文件名；diff 只有複製；折疊的內容打開', 'answer-fade-gone': '滾到頭不再漸隱', 'answer-diff-named': 'diff 寫著文件名，沒有換行按鈕', 'answer-details-open': '折疊的內容跨幾塊也在裡面',
    'answer-diagram': '流程圖：畫出來的和畫不出來的', 'answer-diagram-drawn': '畫出來了', 'answer-diagram-bad': '寫明原因，標出那一行',
    'answer-viewer-wall': '有壁紙時的全屏圖表', 'answer-viewer-seen': '它透出同一張圖，擋得住下面的頁面', 'answer-viewer': '流程圖鋪滿窗口：先適合窗口', 'answer-viewer-reached': '標題和按鈕不被系統的按鈕壓住，點得到', 'answer-viewer-fits': '整張在畫布裡', 'answer-viewer-moved': '滾輪縮放、拖動平移', 'answer-wheel-zooms': '滾輪放大', 'answer-wheel-point': '指著的那一點不動', 'answer-drag-moves': '拖多少走多少',
    'answer-viewer-copied': '複製為圖片：剪貼板收下了一次，拒絕了一次', 'answer-picture-there': '頁面一直忙着也收得下：寫著已複製，那裡是一張圖片', 'answer-picture-refused': '拒絕時寫著未能複製', 'answer-picture-last': '圖片還在做時又複製了文字：剪貼板裡留著文字', 'answer-picture-closed': '按下後馬上關掉大圖：圖片照樣收到，再打開時按鈕是原來的字',
    'answer-copy-refused': '代碼的複製按鈕：剪貼板拒絕', 'answer-copy-said': '按鈕那裡寫著未能複製', 'answer-copy-taken': '代碼的複製按鈕：剪貼板收下', 'answer-copy-there': '寫著已複製，內容在剪貼板裡',
    'answer-exported': '導出 SVG 之後寫著導出到哪裡',
    'answer-link': '點一個不是網頁的鏈接：寫明沒打開', 'answer-link-said': '寫著原因和地址', 'answer-link-quiet': '點網頁的鏈接，什麼都不寫', 'answer-link-narrow': '沒打開的鏈接：380 寬、淺色、英文',
    'answer-still-end': '仍在最新處，沒有「回到最新」', 'answer-acts-in-line': '指著最後的回答：引用、順便問、複製在收尾那一行裡', 'answer-acts-narrow': '同上，480 寬', 'answer-acts-least': '同上，380 寬，淺色，英文', 'answer-acts-one-line': '和用時同一行，沒有蓋住，高低一致，都在窗口裡',
    'answer-acts-gone': '點過回答裡的鏈接，指針移開', 'answer-acts-pointed': '指著時那一條操作在，點到了鏈接', 'answer-acts-left': '那一條操作收起了',
    'answer-kept': '往上翻著讀：改寬度、開關小窗、換語言和主題', 'answer-kept-found': '記下了正在讀的一段', 'answer-kept-place': '那一段的位置沒有動', 'answer-end-kept': '在最新處：改寬度、換語言、開關小窗',
    'answer-viewer-source': '源碼', 'answer-source': '原文', 'answer-narrow': '480 寬、淺色、英文', 'answer-fits': '沒有東西出界', 'answer-narrow-diagram': '480 寬：流程圖',
    'answer-pictures': '回答裡的本地圖片：項目裡的直接顯示', 'answer-pictures-two': '兩張都在（PNG 和 SVG）', 'answer-pictures-whole': '原比例', 'answer-pictures-named': '顯示不了的寫名字', 'answer-picture-big': '太大：名字、大小、「打开」', 'answer-picture-none': '沒有的、在項目外的：「图片无法显示」', 'answer-picture-web': '網上的圖仍是鏈接',
    'answer-picture-large': '點開放大', 'answer-picture-larger': '比原處大', 'answer-picture-held': '焦點在大圖上', 'answer-picture-saved': '大圖：另存為', 'answer-picture-save': '存成一個圖片文件，名字帶時間', 'answer-pictures-narrow': '圖片：480 寬、淺色、英文', 'answer-picture-back': 'Esc 關掉，焦點回到原處',
    'answer-away': '離開時問的問題', 'answer-away-all': '四個都寫「无人可答」，每張卡說一次為什麼', 'answer-away-goes-on': '不等待，接著回答', 'answer-away-narrow': '无人可答：480 寬、淺色、英文', 'answer-away-english': '英文', 'answer-acts-line': '自己的話下面那行操作不折行',
    'answer-follows': '從輸入框發送：回到底部，邊出字邊貼著底', 'answer-sent-end': '發送後到了底部', 'answer-kept-end': '每一幀都在底部', 'answer-never-back': '沒有往回跳',
    'answer-left': '慢慢往上翻：不被拽回去', 'answer-slow-up': '翻上去了', 'answer-stays': '繼續出字時位置不動', 'answer-latest': '有「回到最新」', 'answer-ended': '回到最新，直到回答結束', 'answer-at-end': '在底部', 'answer-input-free': '輸入框是空的',
  },
  async run(walk) {
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    await actions.choose('mode', 'trust');
    await documents(walk);
    await tables(walk);
    await fileMenu(walk);
    await links(walk);
    await picturesShown(walk);
    await following(walk);
    await keepsPlace(walk);
    await questions(walk);
    await awayFrom(walk);
  },
};
