/**
 * The self-test's part of the wallpaper: the frame and every page are of one strength, from edge to edge, and what stands
 * on a page (the input, the boxes of the workbench, a window with no words under it) lets the picture through with it;
 * what lies over words is solid; a new session shows the picture itself; in both themes, wide and narrow, no other word
 * stands on it bare; and without a wallpaper nothing of it is there.
 */

import { bench as going } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { NO_BACKING, setPrefs, type Backing } from '../prefs.ts';
import { openSettings } from '../settings/nav.ts';
import { wallState } from '../settings/wall.ts';
import { actions, BENCH, getState, setSettings } from '../store.ts';
import { approveAll, armed, atEnd, chat, keyIn, pause, present, press, running, setField, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const rect = (selector: string): DOMRect => document.querySelector<HTMLElement>(selector)?.getBoundingClientRect() ?? new DOMRect();
const back = (id: string): Backing => ({ ...NO_BACKING, kind: 'drawn', id });

const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
/** A session of four hundred turns that the example home has. */
const LONG = '20261103T010000Z-0410';

/** How much a colour covers: 1 where it is solid, 0 where there is none. */
const covers = (colour: string): number => {
  const numbers = /^rgba?\(([^)]+)\)$/.exec(colour)?.[1]?.split(/[\s,/]+/).filter((one) => one !== '') ?? /^color\(srgb ([^)]+)\)$/.exec(colour)?.[1]?.split(/[\s,/]+/).filter((one) => one !== '');
  return numbers === undefined ? 0 : numbers.length > 3 ? Number(numbers[3]) : 1;
};
const paperOf = (selector: string, pseudo?: string): number => {
  const element = document.querySelector(selector);
  return element === null ? -1 : covers(getComputedStyle(element, pseudo).backgroundColor);
};
/** With less than this over the picture, what stands there stands on nothing. */
const SOME = 0.4;

/** The line over the input of a new session is white with a shadow of its own, and stands on the picture. */
const shadowed = (element: Element): boolean => ((its) => element.closest('.n-head') !== null && its.color === 'rgb(255, 255, 255)' && its.textShadow !== 'none')(getComputedStyle(element));

/** The words in sight with no paper between them and the picture, by the element they are in. */
function bareWords(): string[] {
  const found = new Set<string>();
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const parent = node.parentElement;
    if (parent === null || (node.textContent ?? '').trim() === '' || shadowed(parent) || !parent.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const whole = range.getBoundingClientRect();
    const at = { left: Math.max(0, whole.left), top: Math.max(0, whole.top), right: Math.min(innerWidth, whole.right), bottom: Math.min(innerHeight, whole.bottom) };
    // What is scrolled out of its box is not in sight.
    for (let one: Element | null = parent; one !== null; one = one.parentElement) {
      if (getComputedStyle(one).overflowX === 'visible') continue;
      const box = one.getBoundingClientRect();
      Object.assign(at, { left: Math.max(at.left, box.left), top: Math.max(at.top, box.top), right: Math.min(at.right, box.right), bottom: Math.min(at.bottom, box.bottom) });
    }
    if (at.right - at.left < 2 || at.bottom - at.top < 2) continue;
    let on = false;
    // Up to the window's own: what is under that lies under the picture too.
    for (let one: Element | null = parent; one !== null && !on && one !== document.body; one = one.parentElement) {
      const [its, before] = [getComputedStyle(one), getComputedStyle(one, '::before')];
      on = covers(its.backgroundColor) >= SOME || (before.content !== 'none' && before.position === 'absolute' && covers(before.backgroundColor) >= SOME);
    }
    if (!on) found.add(`${parent.tagName.toLowerCase()}.${[...parent.classList].join('.')} in ${parent.closest('[class]:not(span, i, b, small)')?.className ?? ''}: ${(node.textContent ?? '').trim().slice(0, 24)}`);
  }
  return [...found];
}
const onPaper = (): boolean => {
  const bare = bareWords();
  if (bare.length > 0) console.warn(`words on the bare picture: ${bare.slice(0, 12).join('; ')}`);
  return bare.length === 0;
};
/** Grounds of its own in what the picture shows through, as large as a line of words: a patch where the rest is clear. */
export function patches(): string[] {
  const found: string[] = [];
  const through = (element: Element): void => {
    if (element.matches('[popover], .tscreens, .browser, .btn.primary, .thumb, .mini-wall, .level-box > i, img, svg, canvas, video') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const [box, its, before] = [element.getBoundingClientRect(), getComputedStyle(element), getComputedStyle(element, '::before')];
    const solid = covers(its.backgroundColor) > 0.98 || (before.content !== 'none' && before.position === 'absolute' && Number(before.opacity) > 0 && covers(before.backgroundColor) > 0.98);
    if (solid && box.width >= 120 && box.height >= 20) return void found.push(`${element.tagName.toLowerCase()}.${[...element.classList].join('.')} ${String(Math.round(box.width))}×${String(Math.round(box.height))}`);
    if (!solid) for (const child of element.children) through(child);
  };
  for (const element of document.querySelectorAll('.page')) through(element);
  return found;
}
export const noPatch = (): boolean => {
  const found = patches();
  if (found.length > 0) console.warn(`solid patches over the picture: ${found.slice(0, 12).join('; ')}`);
  return found.length === 0;
};
/** How far down the ground of what stays in place goes, with the shadow that lengthens it. */
const reaches = (selector: string): number => rect(selector).bottom + Math.max(0, ...[undefined, '::before'].flatMap((part) => [...getComputedStyle(document.querySelector(selector)!, part).boxShadow.matchAll(/ 0px (\d+)px 0px 0px/g)].map((one) => Number(one[1]))));
const close = (a: number, b: number, by = 1): boolean => Math.abs(a - b) <= by;
const strength = (): number => Number(document.documentElement.style.getPropertyValue('--wall-window'));
/** The frame, the page and what is docked beside it are one: the same share of paper over all of the window. */
const whole = (): boolean => {
  const its = [...['.titlebar', '.rail', '.tabs', '.tools', '.side-dock'].filter((one) => document.querySelector(one)?.checkVisibility() === true).map((one) => paperOf(one)), paperOf('.page-main', '::before')];
  return strength() > 0 && strength() < 0.95 && its.length >= 3 && its.every((one) => close(one, strength(), 0.005));
};
/** From one edge of the page to the other, and from its tools down to its foot. */
const even = (): boolean => {
  const its = getComputedStyle(document.querySelector('.page-main')!, '::before');
  const tools = document.querySelector<HTMLElement>('.tools');
  return [its.left, its.right, its.bottom].every((one) => one === '0px') && close(parseFloat(its.top), tools?.checkVisibility() === true ? tools.offsetHeight : 0);
};
/** It has no paper of its own, only a little light over the page's. */
const lifted = (selector: string): boolean => {
  const lift = covers(resolved('var(--lift)'));
  return all(selector).length > 0 && all(selector).every((one) => ((its) => close(covers(its.backgroundColor), lift, 0.005) || (covers(its.backgroundColor) === 0 && its.backgroundImage.startsWith('linear-gradient')))(getComputedStyle(one)));
};
/** A colour as it is where the page is drawn. */
function resolved(colour: string): string {
  const one = document.body.appendChild(document.createElement('i'));
  one.style.color = colour;
  const its = getComputedStyle(one).color;
  one.remove();
  return its;
}
/** As on a computer without git, until what it gives is called. */
function withoutGit(): () => void {
  const { ask } = actions;
  actions.ask = async (request) => {
    const answer = await ask(request);
    return 'computer' in answer ? { ...answer, computer: { ...answer.computer, git: false } } : answer;
  };
  return () => void (actions.ask = ask);
}
/** Where the words of the workbench have faded out, from the foot of the page; and how high the input there stands. */
const gone = (): number => parseFloat(getComputedStyle(document.querySelector('.overview')!).getPropertyValue('--composer-h'));
const barHeight = (): number => rect('.stage').bottom - rect('.capsule.bar').top;

export const walk: AreaWalk = {
  titles: {
    'wall-talk': '壁紙上的會話：整頁一層底，壁紙從邊到邊都透出來', 'wall-talk-light': '淺色', 'wall-talk-narrow': '寬 640', 'wall-words': '沒有字直接落在壁紙上',
    'wall-whole': '頂部、側邊、頁面、右側的欄是同一個份量', 'wall-even': '頁面的底從邊到邊，從工具行到頁腳', 'wall-input': '輸入框沒有自己的底，只亮一點',
    'wall-new': '新會話的頁面', 'wall-new-light': '淺色', 'wall-new-list': '淺色，項目的單子打開着', 'wall-word-still': '項目的名字按開了還是白的，寬窄和位置不變', 'wall-list-plain': '單子裡的字沒有陰影', 'wall-list-said': '指着項目的名字說它在哪裡，指着「打开其他文件夹」不說', 'wall-new-folders': '會話另外用着一個文件夾', 'wall-folders-there': '輸入框下面寫着它', 'wall-new-bare': '頁面沒有底，壁紙整張露出來', 'wall-new-window': '新會話上打開會話窗口：窗口有底', 'wall-window-paper': '窗口的底和頁面平時的一樣', 'wall-beside': '小窗在對話旁邊：下面沒有字，跟著透', 'wall-clear': '窗口沒有自己的底，只亮一點', 'wall-over': '寬 800，小窗壓在字上', 'wall-solid': '壓在字上的是實的', 'wall-window': '會話窗口', 'wall-window-light': '淺色',
    'wall-file': '改動窗口放大，看一個文件', 'wall-no-patch': '窗口裡沒有一塊是實的', 'wall-file-under': '往下滾', 'wall-under-solid': '有字從下面過時，留在原處的那一條是實的', 'wall-under-whole': '它一直蓋到頁面的邊', 'wall-connect': '接入模型的表單', 'wall-connect-under': '窗口矮，表單在鍵的下面滾',
    'wall-docked': '停靠到右側', 'wall-queue': '排隊的話從輸入框上沿長出來', 'wall-queue-same': '它和輸入框一樣亮', 'wall-turns': '長會話，左邊是輪次', 'wall-bench': '工作台', 'wall-bench-light': '淺色', 'wall-boxes': '每塊和底部的輸入條都只亮一點',
    'wall-bench-waits': '工作台上等批准的危險命令', 'wall-one-layer': '展開的那一行在深色裡不再多鋪一層底，紅底不超過 7%', 'wall-bench-waits-light': '淺色',
    'wall-bar': '工作台底部的輸入寫了六行', 'wall-bar-light': '淺色', 'wall-bar-line': '一行時頁面讓出的和收起時一樣', 'wall-bar-room': '頁面的字在它的上沿之前淡完', 'wall-bar-list': '從它打開的單子是實的',
    'wall-alone': '單個會話的台子，電腦上沒有 git', 'wall-alone-light': '淺色', 'wall-alone-there': '返回鍵和沒有 git 的那一行都在',
    'wall-loading': '工作台還在載入', 'wall-loading-there': '寫着載入中', 'wall-first': '沒有可用的模型：首次打開的頁面', 'wall-first-light': '淺色', 'wall-first-narrow': '寬 640', 'wall-first-low': '高 680：字最多、最矮的時候',
    'wall-broken': '一頁畫不出來', 'wall-broken-light': '淺色', 'wall-broken-there': '寫明了，能重新顯示',
    'wall-none': '沒有壁紙：和原來一樣', 'wall-none-solid': '輸入框是實的，頁面有自己的底，對話沒有另外的底', 'wall-shown': '壁紙出來了',
  },
  async run({ step, failed }) {
    const hang = async (theme: 'dark' | 'light', id = 'dusk'): Promise<void> => {
      setPrefs({ theme, backApart: false, backLight: back(id), backDark: back(id) });
      if (!(await until(() => wallState.get().shown && document.documentElement.hasAttribute('data-wall') && matchMedia(`(prefers-color-scheme: ${theme})`).matches, 6000))) failed('wall-talk', 'wall-shown');
      await pause(300);
    };
    const words = ['wall-words', onPaper] as const;
    const talk = [
      words,
      ['wall-whole', whole],
      ['wall-even', even],
      ['wall-input', () => close(paperOf('.capsule', '::before'), covers(resolved('var(--lift)')), 0.005)],
    ] as const;

    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    const reading = getState().active;
    await hang('dark');
    await until(() => present('.n-head') && present('.n-ways button'), 4000);
    const bare = ['wall-new-bare', () => getComputedStyle(document.querySelector('.page-main')!, '::before').content === 'none' && paperOf('.page') === 0] as const;
    await step('wall-new', [words, bare]);
    await hang('light');
    await step('wall-new-light', [words, bare]);
    // With another folder beside the project, which is said under the input.
    const beside = `${bridge.selftestProject}/../beside/api`;
    await actions.ask({ kind: 'folders', session: reading, add: beside });
    await until(() => present('.w-folders'), 5000);
    await step('wall-new-folders', [words, ['wall-folders-there', () => present('.w-folders')]]);
    for (const { path } of getState().sessions[reading]?.folders ?? []) await actions.ask({ kind: 'folders', session: reading, remove: path });
    await until(() => !present('.w-folders'), 5000);
    const word = '.n-head [data-word="project"]';
    const [before, side] = [rect(word).width, rect(word).left];
    click(word);
    await until(() => present('.n-list [role="radio"]'), 3000);
    await pause(300);
    await step('wall-new-list', [['wall-word-still', () => rect(word).width === before && rect(word).left === side && getComputedStyle(document.querySelector(word)!).color === 'rgb(255, 255, 255)'], ['wall-list-plain', () => getComputedStyle(document.querySelector('.n-list [role="radio"]')!).textShadow === 'none'], ['wall-list-said', () => (document.querySelector('.n-names [data-act="project-open"]')?.closest('[title]')?.getAttribute('title') ?? '') === '' && document.querySelector(word)?.closest('[title]')?.getAttribute('title') !== undefined]]);
    document.querySelector<HTMLElement>('.n-list :is(button, input)')?.focus();
    press('Escape');
    await until(() => !present('.n-list [role="radio"]'), 3000);
    await hang('dark');
    toggleSmallWindow('sessions');
    await until(() => present('.panel.wide'), 3000);
    await pause(400);
    await step('wall-new-window', [words, ['wall-window-paper', () => close(paperOf('.panel'), strength(), 0.005)]]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    await actions.choose('mode', 'trust');
    await actions.send('回答：文档');
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 60_000);
    await until(atEnd, 3000);
    await step('wall-talk', talk);
    chat()?.scrollTo({ top: 260, behavior: 'instant' });
    await pause(300);
    await hang('light');
    await step('wall-talk-light', talk);
    await sizeTo(640);
    await step('wall-talk-narrow', talk);
    await sizeTo();
    await hang('dark');

    await sizeTo(1280);
    toggleSmallWindow('turns');
    await until(() => present('.panel'), 3000);
    await step('wall-beside', [words, ['wall-clear', () => lifted('.panel')], ...talk.slice(1)]);
    await sizeTo(800);
    await step('wall-over', [words, ['wall-solid', () => paperOf('.panel') === 1]]);
    await sizeTo(1280);
    closeSmallWindow();

    // What stays in a window while the rest is scrolled has a ground only while something goes under it.
    toggleSmallWindow('changes');
    await until(() => present('.panel'), 3000);
    [...document.querySelectorAll<HTMLElement>('.panel .segmented button')].find((one) => one.textContent?.includes('未提交') === true)?.click();
    await until(() => present('.review .file-row'), 5000);
    [...document.querySelectorAll<HTMLElement>('.review .file-row')].find((one) => one.textContent?.includes('review.mjs') === true)?.click();
    await until(() => present('.diff-under .dr'), 5000);
    click('.panel [data-act="full"]');
    await until(() => present('.diff-col .dr'), 5000);
    await sizeTo(1280, 560);
    await pause(400);
    await step('wall-file', [words, ['wall-no-patch', noPatch]]);
    document.querySelector('.diff-col')?.scrollTo({ top: 120, behavior: 'instant' });
    await pause(300);
    await step('wall-file-under', [words, ['wall-under-solid', () => paperOf('.diff-col > .file-head', '::before') === 1 && document.querySelector('.diff-col')!.scrollTop > 40]]);
    await sizeTo(1280);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    openSettings('models');
    await until(() => present('[data-act="add-model"]'), 4000);
    click('[data-act="add-model"]');
    await until(() => present('.connect .every .service'), 4000);
    click('.connect .every .service');
    await until(() => present('.set-finish'), 4000);
    await pause(400);
    const under = (): boolean => { const page = document.querySelector('.set-finish')!.closest('.sectioned-page')!; return page.scrollHeight - page.clientHeight - page.scrollTop > 40; };
    await step('wall-connect', [words, ['wall-no-patch', () => under() || noPatch()]]);
    await sizeTo(1280, 560);
    await pause(400);
    await step('wall-connect-under', [words, ['wall-under-solid', () => under() && paperOf('.set-finish', '::before') === 1], ['wall-under-whole', () => reaches('.set-finish') >= rect('.sectioned-page').bottom - 1]]);
    await sizeTo(1280);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    toggleSmallWindow('files');
    await until(() => present('.panel'), 3000);
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock') && !present('.panel'), 3000);
    await pause(400);
    await step('wall-docked', talk);
    click('.side-dock [data-act="undock"]');
    await until(() => present('.panel'), 3000);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    // Over the input: what waits to be sent, and a question on the side.
    typeIn('side: slow command');
    keyIn('Enter');
    await until(() => present('.turn-line') && running(), 8000);
    typeIn('改完以后再跑一次测试');
    keyIn('Enter');
    await until(() => present('.queue-ground'), 3000);
    await pause(500);
    await step('wall-queue', [words, ['wall-queue-same', () => lifted('.queue-ground')], ...talk.slice(1)]);
    await until(() => !running(), 60_000);

    await sizeTo(1440, 900);
    await actions.open(LONG);
    await until(() => present('.spine-row'), 15_000);
    await pause(400);
    await step('wall-turns', talk);
    await sizeTo(1280);

    actions.activate(BENCH);
    await until(() => present('.bench'), 4000);
    const bench = [words, ['wall-whole', whole], ['wall-even', even], ['wall-boxes', () => lifted('.st-box, .b-box, .bar-call')]] as const;
    await step('wall-bench', bench);
    await hang('light');
    await step('wall-bench-light', bench);
    toggleSmallWindow('sessions');
    await until(() => present('.panel.wide'), 3000);
    await pause(400);
    const wide = [words, ['wall-clear', () => lifted('.panel')], ['wall-whole', whole]] as const;
    await step('wall-window-light', wide);
    await hang('dark');
    await step('wall-window', wide);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    await hang('light');
    // Written in at its foot, more than there is in sight above it.
    await sizeTo(1280, 640);
    // Where the page stands, and how much there is of it to scroll.
    const stands = (): string => [gone(), document.querySelector('.overview')!.scrollHeight, ...all('.st-box, .b-box').map((one) => one.getBoundingClientRect().top)].join(' ');
    const [resting, rested] = [gone(), stands()];
    click('.bar-call');
    await until(() => present('.capsule.bar'), 3000);
    // The only one at work stands open, and is chosen: the list is behind its own key then.
    if (!present('.bar .fn')) click('.bar [data-act="who"]');
    await until(() => present('.bar .fn'), 3000);
    await pause(300);
    const [opened, list] = [stands(), paperOf('.bar .fn')];
    setField('.bar textarea', ['核对三处配置说明', '把两次重试的间隔改为 200 毫秒', '补一条测试', '跑完整套测试', '不要改动别的页面', '完成后写一句提交说明'].join('\n'));
    await until(() => barHeight() > 120, 2000);
    await pause(400);
    const written = [['wall-bar-line', () => resting === 56 && opened === rested], ['wall-bar-room', () => barHeight() > 120 && close(gone(), barHeight())], ['wall-bar-list', () => list === 1]] as const;
    await step('wall-bar-light', [words, ...written]);
    await hang('dark');
    await step('wall-bar', [words, ...written]);
    setField('.bar textarea', '');
    press('Escape');
    await until(() => present('.bar-call') && gone() === resting, 3000);
    await sizeTo(1280);
    // One layer less where a light one would lie on a light one: `themes.test.ts` has the contrast.
    await hang('dark', 'mist');
    await actions.open(reading);
    await actions.choose('mode', 'careful');
    await actions.send('side: clean up');
    await until(() => present('.capsule .ask .cmd'), 10_000);
    await armed();
    keyIn('Escape');
    await until(() => present('.capsule.danger .ask .warn'), 10_000);
    actions.activate(BENCH);
    // One left waiting longer by another area is open before it.
    const waits = `.st-card[data-node="${reading}"]`;
    await until(() => present(waits), 6000);
    if (!present(`${waits}[data-open]`)) document.querySelector<HTMLElement>(`${waits} .st-name`)!.click();
    await until(() => present(`${waits}[data-open] .warn`), 6000);
    await pause(500);
    await step('wall-bench-waits', [words, ['wall-one-layer', () => paperOf(`${waits}[data-open]`) === 0 && close(paperOf(`${waits}[data-open] .warn`), 0.07, 0.005)]]);
    await hang('light', 'mist');
    await step('wall-bench-waits-light', [words]);

    // What stands on the page itself, around the boxes.
    const git = withoutGit();
    actions.activate(reading);
    await until(() => !present('.bench'), 3000);
    actions.activate(BENCH);
    await until(() => present(`${waits}[data-open] [data-act="look"]`) && present('.bench-lacks'), 8000);
    click(`${waits}[data-open] [data-act="look"]`);
    await until(() => present('.b-back'), 3000);
    const alone = [words, ['wall-alone-there', () => present('.b-back') && present('.bench-lacks')]] as const;
    await step('wall-alone-light', alone);
    await hang('dark');
    document.querySelector('.bench-lacks')!.scrollIntoView({ block: 'center', behavior: 'instant' });
    await pause(300);
    await step('wall-alone', alone);
    click('.b-back');
    git();
    going.set({ known: false });
    await until(() => present('.slow'), 3000);
    await pause(900);
    await step('wall-loading', [words, ['wall-loading-there', () => present('.slow')]]);
    going.set({ known: true });
    await until(() => present('.bench'), 3000);

    // The model was taken away since: the page of the first run is there again, and the wallpaper stays.
    const had = getState().settings!;
    setSettings({ ...had, problem: 'say which model services to use' });
    await until(() => present('.welcome'), 4000);
    await pause(500);
    const first = [words, ['wall-whole', whole]] as const;
    await step('wall-first', first);
    await hang('light');
    await step('wall-first-light', first);
    // The least height that has the mark and all of the words.
    await sizeTo(1000, 680);
    await step('wall-first-low', first);
    await sizeTo(640);
    await step('wall-first-narrow', [words]);
    await sizeTo(1280);
    setSettings(had);
    await until(() => present('.bench'), 4000);

    // Read by the workbench alone: the frame around it goes on.
    const { together } = going.get();
    going.set({ together: undefined as never });
    await until(() => present('.failure'), 3000);
    const broken = [words, ['wall-broken-there', () => present('.failure .btn')]] as const;
    await step('wall-broken-light', broken);
    await hang('dark');
    await step('wall-broken', broken);
    going.set({ together });
    click('.failure .btn');
    await until(() => present('.bench'), 4000);
    actions.activate(reading);
    await until(() => present('.capsule.danger .ask .warn'), 4000);
    await armed();
    keyIn('Escape');
    await until(() => !running(), 20_000);

    setPrefs({ backLight: NO_BACKING, backDark: NO_BACKING });
    await actions.open(reading);
    await until(() => !document.documentElement.hasAttribute('data-wall'), 4000);
    await step('wall-none', [['wall-none-solid', () => paperOf('.capsule', '::before') === 1 && paperOf('.page') === 1 && getComputedStyle(document.querySelector('.page-main')!, '::before').content === 'none']]);
    await sizeTo();
    setPrefs({ theme: 'dark' });
  },
};
