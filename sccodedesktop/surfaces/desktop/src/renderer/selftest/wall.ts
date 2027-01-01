/**
 * The self-test's part of the wallpaper: one sheet lies over the picture, from edge to edge, and every page and the frame
 * stand on it without a ground of their own; what stands on a page (the input, the boxes of the workbench, a window with
 * no words under it) is a little lighter; what lies over words hides them, with the same picture for its ground (`overs.ts`); over a dark picture and a light one, wide and
 * narrow, every word is read by the window's own points; the picture alone says whether the words are light, and a
 * change from one dark picture to another shows no other between; and without a wallpaper nothing of it is there.
 */

import { bench as going } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { isDark } from '../dress.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { getPrefs, NO_BACKING, setPrefs, type Backing } from '../prefs.ts';
import { READABLE } from '../settings/legible.ts';
import { openSettings } from '../settings/nav.ts';
import { wallState } from '../settings/wall.ts';
import { actions, BENCH, getState, setSettings } from '../store.ts';
import { leastContrast, NOT_THESE, withPaper } from './contrast.ts';
import { daylight, painted, hang } from './hang.ts';
import { approveAll, armed, atEnd, chat, keyIn, pause, present, press, running, setField, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const rect = (selector: string): DOMRect => document.querySelector<HTMLElement>(selector)?.getBoundingClientRect() ?? new DOMRect();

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
/** Nothing under it is seen: it has the picture itself for its ground. */
export const hides = (selector: string, pseudo?: string): boolean => ((its) => its.backgroundImage.includes('url(') && its.backgroundAttachment.includes('fixed') && covers(its.backgroundColor) === 1)(getComputedStyle(document.querySelector(selector) ?? document.body, pseudo));
/** With the paper they need, every word in sight can be read where it stands, by the window's own points (`contrast.ts`). */
const words = async (rests = 5000): Promise<readonly [string, () => boolean]> => {
  await withPaper();
  // What is still coming in is not read yet: on a slow computer that takes longer than any wait set beforehand.
  const read = async (): ReturnType<typeof leastContrast> => {
    await until(() => document.getAnimations().every((one) => one.playState !== 'running' || one.effect?.getTiming().iterations === Infinity), rests);
    return await leastContrast('body', NOT_THESE);
  };
  let { least, of } = await read();
  // A figure of a session at work may have begun to roll while it was read: what is hard to read at rest still is the second time.
  if (least < READABLE - 0.02) ({ least, of } = await read());
  if (least < READABLE - 0.02) console.warn(`words hard to read: ${least.toFixed(2)} ${of}`);
  return ['wall-words', () => least >= READABLE - 0.02];
};
/** Grounds of its own in what the picture shows through, as large as a line of words: a patch where the rest is clear. */
export function patches(within: Iterable<Element> = document.querySelectorAll('.page')): string[] {
  const found: string[] = [];
  const through = (element: Element): void => {
    if (element.matches('[popover], .tscreen, .bstage, .btn.primary, .thumb, .mini-wall, .level-box > i, img, svg, canvas, video') || !element.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return;
    const [box, its, before] = [element.getBoundingClientRect(), getComputedStyle(element), getComputedStyle(element, '::before')];
    // What lies over words shows the same picture, and hides them: no patch.
    const seen = its.backgroundImage.includes('url(') && its.backgroundAttachment.includes('fixed');
    const solid = (covers(its.backgroundColor) > 0.98 && !seen) || (before.content !== 'none' && before.position === 'absolute' && Number(before.opacity) > 0 && covers(before.backgroundColor) > 0.98);
    if (solid && box.width >= 120 && box.height >= 20) return void found.push(`${element.tagName.toLowerCase()}.${[...element.classList].join('.')} ${String(Math.round(box.width))}×${String(Math.round(box.height))}`);
    if (!solid) for (const child of element.children) through(child);
  };
  for (const element of within) through(element);
  return found;
}
export const noPatch = (within?: Iterable<Element>): boolean => {
  const found = patches(within);
  if (found.length > 0) console.warn(`solid patches over the picture: ${found.slice(0, 12).join('; ')}`);
  return found.length === 0;
};
/** How far down the ground of what stays in place goes: past its own foot, to the edge of the page. */
const reaches = (selector: string): number => rect(selector).bottom - Math.min(0, parseFloat(getComputedStyle(document.querySelector(selector)!, '::before').bottom));
const close = (a: number, b: number, by = 1): boolean => Math.abs(a - b) <= by;
/** Nothing of its own under it: what is seen there is the sheet over the picture. */
const clear = (selector: string): boolean => {
  const [its, before] = [getComputedStyle(document.querySelector(selector)!), getComputedStyle(document.querySelector(selector)!, '::before')];
  return covers(its.backgroundColor) === 0 && its.backgroundImage === 'none' && (before.content === 'none' || covers(before.backgroundColor) === 0);
};
/** One sheet over all of the picture, as strong as it was worked out to be, and all of the window on it: no part has a paper of its own, so none can show a seam. */
const whole = (): boolean => {
  const sheet = document.querySelector('.wall > i')!;
  const [box, asked] = [sheet.getBoundingClientRect(), wallState.get().covers?.window ?? -1];
  const drawn = covers(/rgba?\([^)]*\)/.exec(getComputedStyle(sheet).backgroundImage)?.[0] ?? '');
  const parts = ['.app', '.main', '.titlebar', '.rail', '.tabs', '.page', '.page-main', '.side-dock', '.side-strip'].filter((one) => document.querySelector(one)?.checkVisibility() === true);
  const seams = parts.filter((one) => !clear(one));
  if (seams.length > 0) console.warn(`papers of their own: ${seams.join(' ')}`);
  return asked >= 0 && asked < 0.95 && close(drawn, asked, 0.005) && box.left <= 0 && box.top <= 0 && box.right >= innerWidth && box.bottom >= innerHeight && parts.length >= 6 && seams.length === 0;
};
/** The words are light, or dark, in all that says so: the styles, what the settings keep for the next start, the system's frame. */
const worn = async (light: boolean): Promise<boolean> => {
  await pause(200);
  const { ground } = (await bridge.call('platform.theme')) as { ground: string };
  const { theme, lightWords, brightPicture } = getPrefs();
  return isDark() === light && lightWords === (light && theme === 'wall') && brightPicture === (!light && theme === 'wall') && resolved('var(--fg)') === (light ? 'rgb(237, 239, 244)' : 'rgb(18, 21, 28)') && ground.toLowerCase() === (light ? '#1c1e25' : '#f1f3f7');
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
    'wall-veil-before': '舊版留下的、比滑塊更強的遮罩', 'wall-veil-end': '圓鈕停在最右端，數字寫實際的強度',
    'wall-talk': '壁紙上的會話：整頁一層底，壁紙從邊到邊都透出來', 'wall-talk-light': '淺色', 'wall-talk-narrow': '寬 640', 'wall-words': '看得見的每個字，和它筆畫旁邊的底不低於 4.5 : 1',
    'wall-whole': '整張圖上只有一張紙，頂部、側邊、頁面、右側的欄都沒有自己的底', 'wall-input': '輸入框沒有自己的底，只亮一點',
    'wall-new': '新會話的頁面', 'wall-new-light': '淺色', 'wall-new-list': '淺色，項目的單子打開着', 'wall-word-still': '項目的名字按開了還是白的，寬窄和位置不變', 'wall-list-plain': '單子裡的字沒有陰影', 'wall-list-said': '指着項目的名字說它在哪裡，指着「打开其他文件夹」不說', 'wall-new-folders': '會話另外用着一個文件夾', 'wall-folders-there': '輸入框下面寫着它', 'wall-new-bare': '頁面沒有底，壁紙整張露出來', 'wall-new-window': '新會話上打開會話窗口：窗口有底', 'wall-window-paper': '窗口的底和頁面平時的一樣', 'wall-beside': '小窗在對話旁邊：下面沒有字，跟著透', 'wall-clear': '窗口沒有自己的底，只亮一點', 'wall-over': '寬 800，小窗壓在字上', 'wall-solid': '壓在字上的擋得住下面的字', 'wall-window': '會話窗口', 'wall-window-light': '淺色',
    'wall-file': '改動窗口放大，看一個文件', 'wall-no-patch': '窗口裡沒有一塊是實的', 'wall-file-under': '往下滾', 'wall-under-solid': '有字從下面過時，留在原處的那一條擋得住它', 'wall-under-whole': '它一直蓋到頁面的邊', 'wall-connect': '接入模型的表單', 'wall-connect-under': '窗口矮，表單在鍵的下面滾',
    'wall-docked': '停靠到右側', 'wall-queue': '排隊的話從輸入框上沿長出來', 'wall-queue-same': '它和輸入框一樣亮', 'wall-turns': '長會話，左邊是輪次', 'wall-bench': '工作台', 'wall-bench-light': '淺色', 'wall-boxes': '每塊和底部的輸入條都只亮一點',
    'wall-bench-waits': '工作台上等批准的危險命令', 'wall-one-layer': '展開的那一行在深色裡不再多鋪一層底，紅底不超過 7%', 'wall-bench-waits-light': '淺色',
    'wall-bar': '工作台底部的輸入寫了六行', 'wall-bar-light': '淺色', 'wall-bar-line': '一行時頁面讓出的和收起時一樣', 'wall-bar-room': '頁面的字在它的上沿之前淡完', 'wall-bar-list': '從它打開的單子擋得住下面的字',
    'wall-alone': '單個會話的台子，電腦上沒有 git', 'wall-alone-light': '淺色', 'wall-alone-there': '返回鍵和沒有 git 的那一行都在',
    'wall-loading': '工作台還在載入', 'wall-loading-there': '寫着載入中', 'wall-first': '沒有可用的模型：首次打開的頁面', 'wall-first-light': '淺色', 'wall-first-narrow': '寬 640', 'wall-first-low': '高 680：字最多、最矮的時候',
    'wall-broken': '一頁畫不出來', 'wall-broken-light': '淺色', 'wall-broken-there': '寫明了，能重新顯示',
    'wall-worn': '自己的一張暗圖，遮罩 0%', 'wall-worn-all': '樣式、存下的設置、系統的窗口框是同一種', 'wall-worn-much': '沒有東西蓋在圖上', 'wall-mode-dark': '從亮的圖換回暗的圖', 'wall-mode-none': '沒有選壁紙：跟隨系統，寫明', 'wall-mode-follows': '界面跟着圖，和系統無關', 'wall-mode-faint': '遮罩多強都不換深淺：由圖決定', 'wall-mode-plain': '選純主題：沒有壁紙，下面的設置點不了', 'wall-mode-closed': '三個純主題都是：窗口跟着變，壁紙設置關着，寫明在哪開', 'wall-mode-again': '選回「壁紙」', 'wall-mode-back': '壁紙和它的設置原樣回來', 'wall-mode-said': '寫明跟隨系統', 'wall-all': '遮罩 0%：圖是原樣', 'wall-all-bare': '圖上什麼都沒有', 'wall-worn-small': '小窗口裡也是淺色的字', 'wall-worn-talk': '回到會話',
    'wall-veil-100': '暗圖，遮罩 100%', 'wall-veil-50': '暗圖，遮罩 50%', 'wall-veil-0': '暗圖，遮罩 0%', 'wall-light-100': '亮圖，遮罩 100%', 'wall-light-50': '亮圖，遮罩 50%', 'wall-light-0': '亮圖，遮罩 0%',
    'wall-worn-turned': '從一張暗圖換到另一張', 'wall-worn-still': '中間沒有一格是深色的字', 'wall-shadow-1': '文字陰影一層', 'wall-shadow-2': '兩層', 'wall-shadow-3': '三層', 'wall-shadow-4': '四層', 'wall-shadow-talk': '四層：對話', 'wall-shadow-bench': '四層：工作台', 'wall-shadow': '關掉陰影', 'wall-shadow-all': '默認沒有陰影；選幾層就是幾層；關掉就沒有',
    'wall-none': '沒有壁紙：和原來一樣', 'wall-none-solid': '輸入框是實的，頁面有自己的底，對話沒有另外的底', 'wall-shown': '壁紙出來了',
  },
  async run({ step, failed }) {
    /** A dark picture, or a light one. */
    const over = async (which: 'dark' | 'light', id = 'dusk'): Promise<void> => void ((await hang(which === 'dark' ? painted(id) : await daylight())) || failed('wall-talk', 'wall-shown'));
    const talk = [
      ['wall-whole', whole],
      ['wall-input', () => close(paperOf('.capsule', '::before'), covers(resolved('var(--lift)')), 0.005)],
    ] as const;

    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    const reading = getState().active;
    await over('dark');
    await until(() => present('.n-head') && present('.n-ways button'), 4000);
    await step('wall-new', [await words(), ...talk]);
    await over('light');
    await step('wall-new-light', [await words(), ...talk]);
    // With another folder beside the project, which is said under the input.
    const beside = `${bridge.selftestProject}/../beside/api`;
    await actions.ask({ kind: 'folders', session: reading, add: beside });
    await until(() => present('.w-folders'), 5000);
    await step('wall-new-folders', [await words(), ['wall-folders-there', () => present('.w-folders')]]);
    for (const { path } of getState().sessions[reading]?.folders ?? []) await actions.ask({ kind: 'folders', session: reading, remove: path });
    await until(() => !present('.w-folders'), 5000);
    const word = '.n-head [data-word="project"]';
    const [before, side] = [rect(word).width, rect(word).left];
    click(word);
    await until(() => present('.n-list [role="radio"]'), 3000);
    await pause(300);
    await step('wall-new-list', [['wall-word-still', () => rect(word).width === before && rect(word).left === side && getComputedStyle(document.querySelector(word)!).color === resolved('var(--fg)')], ['wall-list-plain', () => getComputedStyle(document.querySelector('.n-list [role="radio"]')!).textShadow === 'none'], ['wall-list-said', () => (document.querySelector('.n-names [data-act="project-open"]')?.closest('[title]')?.getAttribute('title') ?? '') === '' && document.querySelector(word)?.closest('[title]')?.getAttribute('title') !== undefined]]);
    document.querySelector<HTMLElement>('.n-list :is(button, input)')?.focus();
    press('Escape');
    await until(() => !present('.n-list [role="radio"]'), 3000);
    await over('dark');
    toggleSmallWindow('sessions');
    await until(() => present('.panel.wide'), 3000);
    await pause(400);
    await step('wall-new-window', [await words(), ['wall-clear', () => lifted('.panel')], ['wall-whole', whole]]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    await actions.choose('mode', 'trust');
    await actions.send('回答：文档');
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 60_000);
    await until(atEnd, 3000);
    await step('wall-talk', [await words(), ...talk]);
    chat()?.scrollTo({ top: 260, behavior: 'instant' });
    await pause(300);
    await over('light');
    await step('wall-talk-light', [await words(), ...talk]);
    await sizeTo(640);
    await step('wall-talk-narrow', [await words(), ...talk]);
    await sizeTo();
    await over('dark');

    await sizeTo(1280);
    toggleSmallWindow('turns');
    await until(() => present('.panel'), 3000);
    await step('wall-beside', [await words(), ['wall-clear', () => lifted('.panel')], ...talk]);
    await sizeTo(800);
    await step('wall-over', [await words(), ['wall-solid', () => hides('.panel')]]);
    await sizeTo(1280);
    closeSmallWindow();

    // What stays in a window while the rest is scrolled has a ground only while something goes under it.
    toggleSmallWindow('changes');
    await until(() => present('.panel'), 3000);
    [...document.querySelectorAll<HTMLElement>('.panel .segmented button')].find((one) => one.textContent?.includes('未提交') === true)?.click();
    await until(() => present('.review .file-row'), 5000);
    // The longest there is, whatever areas were walked before: it has to be scrolled.
    const added = (row: HTMLElement): number => Number(/\+(\d+)/.exec(row.querySelector('.n-add')?.textContent ?? '')?.[1] ?? 0);
    [...document.querySelectorAll<HTMLElement>('.review .file-row')].toSorted((a, b) => added(b) - added(a))[0]?.click();
    await until(() => present('.diff-under .dr'), 5000);
    click('.panel [data-act="full"]');
    await until(() => present('.diff-col .dr'), 5000);
    await sizeTo(1280, 560);
    await pause(400);
    await step('wall-file', [await words(), ['wall-no-patch', noPatch]]);
    document.querySelector('.diff-col')?.scrollTo({ top: 120, behavior: 'instant' });
    await pause(300);
    await step('wall-file-under', [await words(), ['wall-under-solid', () => hides('.diff-col > .file-head', '::before') && document.querySelector('.diff-col')!.scrollTop > 40]]);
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
    await step('wall-connect', [await words(), ['wall-no-patch', () => under() || noPatch()]]);
    await sizeTo(1280, 560);
    await pause(400);
    await step('wall-connect-under', [await words(), ['wall-under-solid', () => under() && hides('.set-finish', '::before')], ['wall-under-whole', () => reaches('.set-finish') >= rect('.sectioned-page').bottom - 1]]);
    await sizeTo(1280);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    toggleSmallWindow('files');
    await until(() => present('.panel'), 3000);
    click('.panel [data-act="dock"]');
    await until(() => present('.side-dock') && !present('.panel'), 3000);
    await pause(400);
    await step('wall-docked', [await words(), ...talk]);
    click('.side-dock [data-act="undock"]');
    await until(() => present('.panel'), 3000);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    // Over the input: what waits to be sent, and a question on the side.
    typeIn('side: slow command');
    keyIn('Enter');
    // Words sent before the first question to the model go with it; they wait once its command runs.
    await until(() => running() && /sleep 20/.test(document.querySelector('.turn-line')?.textContent ?? ''), 8000);
    typeIn('改完以后再跑一次测试');
    keyIn('Enter');
    await until(() => present('.queue-ground'), 3000);
    await pause(500);
    await step('wall-queue', [await words(500), ['wall-queue-same', () => lifted('.queue-ground')], ...talk]);
    await until(() => !running(), 60_000);

    await sizeTo(1440, 900);
    await actions.open(LONG);
    await until(() => present('.spine-row'), 15_000);
    await pause(400);
    await step('wall-turns', [await words(), ...talk]);
    await sizeTo(1280);

    actions.activate(BENCH);
    await until(() => present('.bench'), 4000);
    const bench = [['wall-whole', whole], ['wall-boxes', () => lifted('.st-box, .b-box, .bar-call')]] as const;
    await step('wall-bench', [await words(), ...bench]);
    await over('light');
    await step('wall-bench-light', [await words(), ...bench]);
    toggleSmallWindow('sessions');
    await until(() => present('.panel.wide'), 3000);
    await pause(400);
    const wide = [['wall-clear', () => lifted('.panel')], ['wall-whole', whole]] as const;
    await step('wall-window-light', [await words(), ...wide]);
    await over('dark');
    await step('wall-window', [await words(), ...wide]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    await over('light');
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
    const [opened, list] = [stands(), hides('.bar .fn')];
    setField('.bar textarea', ['核对三处配置说明', '把两次重试的间隔改为 200 毫秒', '补一条测试', '跑完整套测试', '不要改动别的页面', '完成后写一句提交说明'].join('\n'));
    await until(() => barHeight() > 120, 2000);
    await pause(400);
    const written = [['wall-bar-line', () => resting === 56 && opened === rested], ['wall-bar-room', () => barHeight() > 120 && close(gone(), barHeight())], ['wall-bar-list', () => list]] as const;
    await step('wall-bar-light', [await words(), ...written]);
    await over('dark');
    await step('wall-bar', [await words(), ...written]);
    setField('.bar textarea', '');
    press('Escape');
    await until(() => present('.bar-call') && gone() === resting, 3000);
    await sizeTo(1280);
    // One layer less where a light one would lie on a light one: `themes.test.ts` has the contrast.
    await over('dark', 'mist');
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
    await step('wall-bench-waits', [await words(), ['wall-one-layer', () => paperOf(`${waits}[data-open]`) === 0 && close(paperOf(`${waits}[data-open] .warn`), 0.07, 0.005)]]);
    await over('light');
    await step('wall-bench-waits-light', [await words()]);

    // What stands on the page itself, around the boxes.
    const git = withoutGit();
    actions.activate(reading);
    await until(() => !present('.bench'), 3000);
    actions.activate(BENCH);
    await until(() => present(`${waits}[data-open] [data-act="look"]`) && present('.bench-lacks'), 8000);
    click(`${waits}[data-open] [data-act="look"]`);
    await until(() => present('.b-back'), 3000);
    const alone = [['wall-alone-there', () => present('.b-back') && present('.bench-lacks')]] as const;
    await step('wall-alone-light', [await words(), ...alone]);
    await over('dark');
    document.querySelector('.bench-lacks')!.scrollIntoView({ block: 'center', behavior: 'instant' });
    await pause(300);
    await step('wall-alone', [await words(), ...alone]);
    click('.b-back');
    git();
    going.set({ known: false });
    await until(() => present('.slow'), 3000);
    await pause(900);
    await step('wall-loading', [await words(), ['wall-loading-there', () => present('.slow')]]);
    going.set({ known: true });
    await until(() => present('.bench'), 3000);

    // The model was taken away since: the page of the first run is there again, and the wallpaper stays.
    const had = getState().settings!;
    setSettings({ ...had, problem: 'say which model services to use' });
    await until(() => present('.welcome'), 4000);
    await pause(500);
    const first = [['wall-whole', whole]] as const;
    await step('wall-first', [await words(), ...first]);
    await over('light');
    await step('wall-first-light', [await words(), ...first]);
    // The least height that has the mark and all of the words.
    await sizeTo(1000, 680);
    await step('wall-first-low', [await words(), ...first]);
    await sizeTo(640);
    await step('wall-first-narrow', [await words()]);
    await sizeTo(1280);
    setSettings(had);
    await until(() => present('.bench'), 4000);

    // Read by the workbench alone: the frame around it goes on.
    const { together } = going.get();
    going.set({ together: undefined as never });
    await until(() => present('.failure'), 3000);
    const broken = [['wall-broken-there', () => present('.failure .btn')]] as const;
    await step('wall-broken-light', [await words(), ...broken]);
    await over('dark');
    await step('wall-broken', [await words(), ...broken]);
    going.set({ together });
    click('.failure .btn');
    await until(() => present('.bench'), 4000);
    actions.activate(reading);
    await until(() => present('.capsule.danger .ask .warn'), 4000);
    await armed();
    keyIn('Escape');
    await until(() => !running(), 20_000);

    // The person's own, at 0 %: nothing lies over it, and the words are light by the picture alone.
    await actions.open(reading);
    openSettings('look');
    await until(() => present('.wallpapers'), 5000);
    const pictures = getPrefs().pictures.length;
    await bridge.call('settings.choose', 'hills.png');
    await until(() => getPrefs().pictures.length > pictures, 15_000);
    const hills: Backing = { ...NO_BACKING, kind: 'own', id: getPrefs().pictures[0] ?? '', veil: 0 };
    await hang(hills);
    const [bare, dressed] = [wallState.get().covers?.window, await worn(true)];
    await step('wall-worn', [['wall-worn-all', () => dressed], ['wall-worn-much', () => bare === 0], ['wall-worn-small', () => present('.mini-window[data-words="light"]')], await words(), ['wall-whole', whole]]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    await step('wall-worn-talk', [await words(), ...talk]);
    // The words' shadow, off until it is chosen: with each layer more of the picture shows, and the words are read as well.
    openSettings('look');
    await until(() => present('.wallpapers'), 5000);
    const layers = [document.documentElement.getAttribute('data-close') ?? '0'];
    for (const wordShadow of [1, 2, 3, 4]) {
      setPrefs({ wordShadow });
      await until(() => document.documentElement.getAttribute('data-close') === String(wordShadow), 3000);
      await pause(200);
      layers.push(getComputedStyle(document.body).textShadow.split('rgb').length === wordShadow + 1 ? String(wordShadow) : 'other');
      await step(`wall-shadow-${String(wordShadow) as '1'}`, [await words()]);
    }
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    await step('wall-shadow-talk', [await words()]);
    actions.activate(BENCH);
    await until(() => present('.bench'), 3000);
    await pause(300);
    await step('wall-shadow-bench', [await words()]);
    actions.activate(reading);
    setPrefs({ wordShadow: 0 });
    await until(() => !document.documentElement.hasAttribute('data-close'), 3000);
    await step('wall-shadow', [['wall-shadow-all', () => layers.join() === '0,1,2,3,4' && getComputedStyle(document.body).textShadow === 'none']]);
    // From one dark picture to another: the words are light in every frame between.
    const inks = new Set<string>();
    let watching = true;
    const watch = (): void => {
      inks.add(getComputedStyle(document.documentElement).getPropertyValue('--fg').trim());
      if (watching) requestAnimationFrame(watch);
    };
    watch();
    for (const id of ['arc', 'mist', 'dusk']) await hang(painted(id));
    await hang(hills);
    watching = false;
    await step('wall-worn-turned', [['wall-worn-still', () => inks.size === 1]]);
    // How strong the sheet is never turns the words, and 0 % is the picture as it is.
    const steps: string[] = [];
    for (const veil of [1, 0.5, 0]) {
      setPrefs({ back: { ...hills, veil } });
      await until(() => Math.abs((wallState.get().covers?.window ?? -1) - veil * 0.55) < 0.001, 3000);
      await pause(200);
      steps.push(`${String(veil)} ${String(isDark())}`);
      await step(`wall-veil-${String(veil * 100) as '0'}`, [...talk]);
    }
    const nothing = (getComputedStyle(document.querySelector('.wall > i')!).backgroundImage.match(/rgba?\([^)]+\)/g) ?? []).every((colour) => covers(colour) === 0);
    await step('wall-all', [['wall-all-bare', () => nothing && wallState.get().covers?.window === 0], ['wall-mode-faint', () => steps.join() === '1 true,0.5 true,0 true'], ...talk]);

    // Light or dark as the picture is, whatever the system is. With a plain theme there is no wallpaper and nothing of it to press; back again it is as it was.
    const source = async (): Promise<string> => ((await bridge.call('platform.theme')) as { source: string }).source;
    openSettings('look');
    await until(() => present('.wallpapers input[type="file"]'), 5000);
    await pause(200);
    await bridge.call('settings.choose', 'white.png');
    await until(() => getPrefs().pictures[0] !== hills.id, 15_000);
    closeSmallWindow();
    for (const veil of [1, 0.5, 0]) {
      await hang({ ...(await daylight()), veil });
      const bright = [await source(), await worn(false)];
      await step(`wall-light-${String(veil * 100) as '0'}`, [['wall-mode-follows', () => bright.join() === 'light,true' && Math.abs((wallState.get().covers?.window ?? 1) - veil * 0.55) < 0.001], ...talk]);
    }
    await hang(hills);
    // Over a dark picture the system's theme goes on, and the words are light in either.
    const dim = [await source(), await worn(true), wallState.get().covers?.window];
    await step('wall-mode-dark', [['wall-mode-follows', () => dim.join() === 'system,true,0'], ...talk]);

    openSettings('look');
    await until(() => present('.looks-under'), 5000);
    // Kept from an earlier version it can be stronger than the slider goes: the knob stands at its end, and the number says how strong.
    setPrefs({ back: { ...hills, veil: 1.45 } });
    await pause(400);
    const sheet = document.querySelector('[data-row="veil"] .slider')!;
    const [knob, track] = ['.notch-knob', '.slider-track'].map((one) => sheet.querySelector(one)!.getBoundingClientRect()) as [DOMRect, DOMRect];
    await step('wall-veil-before', [['wall-veil-end', () => knob.right <= track.right + 0.5 && sheet.querySelector('[role="slider"]')?.getAttribute('aria-valuenow') === '100' && sheet.textContent?.includes('145%') === true]]);
    setPrefs({ back: hills });
    const themes = (name: string): void => [...document.querySelectorAll<HTMLElement>('[data-row="theme"] [role="radio"]')].find((one) => one.textContent === name)?.click();
    const closedIn: string[] = [];
    for (const [name, value] of [['深色', 'dark'], ['浅色', 'light'], ['跟随系统', 'system']] as const) {
      themes(name);
      await until(() => !wallState.get().shown, 4000);
      await pause(200);
      const closed = document.querySelector('.walls')?.hasAttribute('inert') === true && !present('[data-row="veil"]') && !present('[data-row="blur"]') && document.querySelector('.looks-under')?.textContent === '主题选择「壁纸」后可以设置';
      if ((await source()) === value && closed && document.querySelector('[data-row="theme"] [aria-checked="true"]')?.textContent === name) closedIn.push(value);
    }
    await step('wall-mode-plain', [['wall-mode-closed', () => closedIn.join() === 'dark,light,system']]);
    themes('壁纸');
    await until(() => wallState.get().covers?.dark === true, 6000);
    await pause(300);
    await step('wall-mode-again', [['wall-mode-back', () => getPrefs().back.id === hills.id && getPrefs().back.veil === 0 && document.querySelector('.walls')?.hasAttribute('inert') === false && present('[data-row="veil"]')]]);
    setPrefs({ back: NO_BACKING });
    await until(() => !wallState.get().shown, 5000);
    await pause(300);
    const without = await source();
    await step('wall-mode-none', [['wall-mode-said', () => without === 'system' && document.querySelector('.looks-under')?.textContent === '尚未选择壁纸，当前跟随系统']]);
    // A picture dropped, removed below, needs the theme that has one.
    setPrefs({ theme: 'light' });
    await until(() => !matchMedia('(prefers-color-scheme: dark)').matches, 4000);
    setPrefs({ theme: 'wall' });
    await until(() => present('.wall-x') && document.querySelector('.walls[inert]') === null, 5000);
    click('.wall-x');
    await until(() => getPrefs().pictures.length < pictures + 2, 4000);
    click('.wall-x');
    await until(() => getPrefs().pictures.length === pictures, 4000);
    setPrefs({ theme: 'light' });
    closeSmallWindow();
    await until(() => !document.documentElement.hasAttribute('data-wall'), 4000);
    const undressed = await worn(false);
    await step('wall-none', [['wall-worn-all', () => undressed && !document.documentElement.hasAttribute('data-close')], ['wall-none-solid', () => paperOf('.capsule', '::before') === 1 && paperOf('.page') === 1 && getComputedStyle(document.querySelector('.page-main')!, '::before').content === 'none']]);
    await sizeTo();
    setPrefs({ theme: 'dark' });
  },
};
