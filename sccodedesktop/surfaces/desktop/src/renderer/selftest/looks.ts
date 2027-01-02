/**
 * The self-test's part of what is only seen: nothing lies over the words of the conversation, a question stands inside
 * the window it is about, tabs of one name can be read apart, and what is seldom needed does not come first. What can be
 * measured is; the pictures are for the rest.
 */

import { bridge } from '../bridge.ts';
import { asides } from '../asides.ts';
import { showPart } from '../extending.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { openTasks } from '../taskview.ts';
import { daylight, painted, hang } from './hang.ts';
import { approveAll, atEnd, chat, keyIn, overNoWords, pause, present, press, running, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const one = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const text = (selector: string): string => all(selector).map((each) => each.textContent ?? '').join('\n');
const click = (selector: string): void => one(selector)?.click();
const rect = (selector: string): DOMRect => one(selector)?.getBoundingClientRect() ?? new DOMRect();
const command = (key: string, target: EventTarget = window): void => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...(bridge.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true }) }));

const inside = (inner: DOMRect, outer: DOMRect): boolean => inner.width > 0 && inner.left >= outer.left && inner.right <= outer.right && inner.top >= outer.top && inner.bottom <= outer.bottom;
const apart = (a: DOMRect, b: DOMRect): boolean => a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
/** Nothing of an element's words is cut. */
const whole = (element: Element | null | undefined): boolean => element != null && element.scrollWidth <= element.clientWidth + 1;
/** The conversation's share of the room between the tools and the page's end, while what is over the input stands there. */
const share = (): number => {
  const page = rect('.page');
  const tools = rect('.tools');
  return (rect('.dock').top - tools.bottom) / (page.bottom - tools.bottom);
};
/** The side question's latest answer is in view. */
const asideAtEnd = (): boolean => ((body) => body !== null && body.scrollTop + body.clientHeight >= body.scrollHeight - 1)(one('.aside-body'));
const theme = async (name: 'dark' | 'light'): Promise<void> => {
  setPrefs({ theme: name });
  await until(() => matchMedia(`(prefers-color-scheme: ${name})`).matches, 5000);
  await pause(250);
};
const done = (): Promise<boolean> => until(() => (approveAll(), !running()), 60_000);

export const walk: AreaWalk = {
  titles: {
    'looks-over': '同一項目裡有會話在運行：那一行在輸入框上方', 'looks-end-clear': '對話的最後一行在它上面',
    'looks-away': '往上翻：「回到最新」和那一行', 'looks-latest-clear': '「回到最新」下面沒有字', 'looks-line-clear': '那一行下面沒有字', 'looks-apart': '兩樣不互相壓著',
    'looks-away-narrow': '寬 640，淺色，英文', 'looks-away-wall': '寬 640，壁紙上',
    'looks-held': '只剩一個停著等人的會話：輸入框上方不再說（標籤的點和工作台的數已經說了）', 'looks-held-quiet': '那一行不在',
    'looks-stack': '順便問、排隊、輸入框一起在：對話還有一半', 'looks-half': '對話佔工具行以下的 45% 以上', 'looks-stack-narrow': '寬 640', 'looks-queue-open': '點開排隊的一行：每條都在', 'looks-queue-rows': '兩條', 'looks-queue-one': '排隊的收成一行', 'looks-aside-end': '順便問停在最新的回答',
    'looks-answers': '同類的有幾項：最常答的一個最重，其餘退後', 'looks-one-primary': '只有一個實心的', 'looks-back': '保存規則的兩個沒有底色', 'looks-answers-narrow': '寬 640，淺色，英文',
    'looks-once': '批准過一次的：記在那一步上，不另起一行', 'looks-once-none': '沒有「仅本次」那一行', 'looks-once-said': '那一步寫著已批准',
    'looks-tabs': '標籤多、有幾個同名', 'looks-tabs-name': '每個名字至少看得見三個字', 'looks-tabs-told': '同名的，看得見的字不同', 'looks-tabs-alone': '這一行裡只有會話', 'looks-tabs-light': '淺色', 'looks-tabs-narrow': '寬 640',
    'looks-confirm-skill': '移除技能的確認', 'looks-confirm-history': '刪除會話的確認', 'looks-confirm-task': '刪除定時任務的確認', 'looks-confirm-in': '整個在小窗裡', 'looks-confirm-order': '先是取消，再是動作', 'looks-confirm-focus': '焦點在取消',
    'looks-notice': '小窗開着時的提示：不蓋住它的標題和按鈕', 'looks-notice-wide': '標題的字和按鈕都露着', 'looks-notice-in': '整個在頁面裡', 'looks-notice-narrow': '寬 640', 'looks-notice-over': '標題的字和按鈕都露着', 'looks-notice-least': '寬 400', 'looks-notice-under': '標題的字和按鈕都露着', 'looks-notice-full': '放大的窗口', 'looks-notice-whole': '標題的字和按鈕都露着',
    'looks-window': '小窗的末尾：還有內容時淡出', 'looks-window-soft': '開頭時末尾是淡的', 'looks-window-hard': '到底時末尾是實的',
    'looks-runs': '定時任務的會話：每個任務一行，寫著最近的結果和次數', 'looks-runs-one': '每個任務只有一行', 'looks-runs-open': '點開：各次運行', 'looks-runs-all': '每次運行都在',
    'looks-memory': '記憶：筆記頁', 'looks-memory-first': '第一條離窗口內容的頂部不到 220', 'looks-memory-english': '英文，寬 640', 'looks-memory-add': '添加筆記', 'looks-memory-line': '輸入框打開，有焦點',
    'looks-bench': '工作台：沒有空的分組，兩欄一樣輕重', 'looks-bench-none': '沒有「暂无…」', 'looks-bench-cards': '建議沒有底色', 'looks-bench-light': '淺色', 'looks-bench-narrow': '寬 640', 'looks-bench-least': '寬 400', 'looks-bench-fits': '沒有東西被切掉', 'looks-bench-wall': '壁紙「黃昏」上', 'looks-bench-wall-light': '壁紙「黃昏」上，淺色', 'looks-bench-english': '英文',
    'looks-row': '自己有待辦，同一項目裡另一個也在運行', 'looks-row-open': '同上，待辦展開', 'looks-one-row': '兩樣在輸入框上同一行，一樣高，不出輸入框的邊',
    'looks-light': '淺色：頁面、標籤行、小窗分得出來', 'looks-settings-english': '英文設置：分區的名字之間有空', 'looks-settings-room': '名字之間至少 12', 'looks-settings-whole': '每個名字都完整', 'looks-rail-names': '左欄每個名字都完整', 'looks-rail-line': '左欄的圖標在一條直線上',
  },
  async run({ step }) {
    await theme('dark');
    // Something to read, longer than the window.
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    const reading = getState().active;
    await actions.choose('mode', 'trust');
    await actions.send('回答：文档');
    await until(running, 5000);
    await done();
    // Another at work in the same project, and one held on the person.
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== reading);
    await actions.choose('mode', 'ask');
    await actions.send('publish it: 发布 0.4.0');
    await until(() => getState().questions.length > 0, 8000);
    const held = getState().active;
    await actions.open(reading);
    await pause(400);
    await step('looks-held', [['looks-held-quiet', () => !present('.alongside')]]);
    let slowly = reading;
    const slow = async (): Promise<void> => {
      await actions.newSession(bridge.selftestProject);
      await until(() => getState().active !== reading);
      slowly = getState().active;
      await actions.choose('mode', 'trust');
      await actions.send('build it slowly: 把构建改为增量');
      await until(running, 5000);
      await actions.open(reading);
      await until(() => /正在此项目中运行|is running/.test(text('.alongside')), 5000);
      await until(atEnd, 3000);
    };
    await slow();
    await step('looks-over', [['looks-end-clear', () => (all('.chat .msg').at(-1)?.getBoundingClientRect().bottom ?? 1e6) <= rect('.alongside').top]]);
    const up = async (): Promise<void> => {
      // The one at work has seconds left, or has ended: another takes its place, so the line is there until the step is over.
      await slow();
      chat()?.scrollTo({ top: 300, behavior: 'instant' });
      await until(() => present('.to-latest'), 3000);
      await pause(250);
    };
    const over = [['looks-latest-clear', () => overNoWords('.to-latest')], ['looks-line-clear', () => overNoWords('.alongside')], ['looks-apart', () => apart(rect('.to-latest'), rect('.alongside'))]] as const;
    await up();
    await step('looks-away', over);
    // In one with steps of its own, another at work: one row over the input, level, and within its edges.
    const its = slowly;
    await slow();
    await actions.open(its);
    await until(() => present('.todo') && present('.alongside'), 8000);
    await pause(400);
    // The list is as the person last left it, open or folded: level either way, and what is under it ends over the input.
    const row = (): boolean => {
      const [todo, whole, other, input] = [rect('.todo-head'), rect('.todo'), rect('.alongside'), rect('.capsule')];
      return Math.abs(todo.top - other.top) <= 1 && Math.abs(todo.bottom - other.bottom) <= 1 && todo.right < other.left && todo.left >= input.left && other.right <= input.right && todo.width > other.width && whole.bottom <= input.top && input.top - whole.bottom <= 16;
    };
    const unfold = async (wanted: boolean): Promise<void> => {
      const head = document.querySelector<HTMLElement>('.todo-head');
      if (head !== null && (head.getAttribute('aria-expanded') === 'true') !== wanted) head.click();
      await pause(400);
    };
    await unfold(false);
    await step('looks-row', [['looks-one-row', row]]);
    await unfold(true);
    await step('looks-row-open', [['looks-one-row', row]]);
    await unfold(false);
    await actions.open(reading);
    await theme('light');
    setPrefs({ language: 'en' });
    await sizeTo(640);
    await up();
    await step('looks-away-narrow', over);
    await theme('dark');
    await hang(painted('dusk'), { language: 'zh' });
    await up();
    await step('looks-away-wall', over);
    setPrefs({ theme: 'dark' });
    await sizeTo();

    // A side question answered at length, two things to be sent after the turn, and the input.
    typeIn('side: long work');
    keyIn('Enter');
    await until(running, 5000);
    typeIn('/btw 刷新的请求现在等多久？');
    keyIn('Enter');
    await until(() => present('.aside .aside-foot'), 15_000);
    typeIn('超时改成多少合适？');
    keyIn('Enter');
    await until(() => all('.aside .aside-one').length === 2 && present('.aside .aside-foot'), 12_000);
    click('.capsule .chip-fn button');
    await until(() => !present('.capsule .chip-fn'), 2000);
    for (const words of ['改完后更新 README 里的超时说明', '再把重试次数改成 1']) {
      typeIn(words);
      command('Enter', one('.capsule textarea') ?? window);
      await pause(500);
    }
    await until(() => present('.queue'), 3000);
    await pause(300);
    await step('looks-stack', [['looks-half', () => share() >= 0.45], ['looks-queue-one', () => present('.queue') && !present('.queue-row')], ['looks-aside-end', asideAtEnd]]);
    click('.queue-head [aria-expanded="false"]');
    await pause(300);
    await step('looks-queue-open', [['looks-queue-rows', () => all('.queue-row').length === 2]]);
    click('.queue-head [aria-expanded="true"]');
    await pause(300);
    await sizeTo(640);
    await step('looks-stack-narrow', [['looks-queue-one', () => present('.queue') && !present('.queue-row')], ['looks-half', () => share() >= 0.45]]);
    await sizeTo();
    asides.closeCard(getState().active);
    actions.stop();
    await until(() => !running(), 20_000);
    click('.queue-head .link');
    for (const row of all('.queue-row')) row.querySelector<HTMLButtonElement>('[data-act="drop"]')?.click();
    await until(() => !present('.queue'), 5000);

    // Several of one kind wait; answered once, that is said once.
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== reading);
    await actions.choose('mode', 'careful');
    await actions.send('side: check');
    await until(() => questionsIn(getState(), getState().active).length === 3 && present('.capsule .ask .cmd'), 10_000);
    const buttons = (): HTMLElement[] => all('.capsule .ask .row .btn');
    const bare = (element: Element | undefined): boolean => element !== undefined && getComputedStyle(element).backgroundColor === 'rgba(0, 0, 0, 0)';
    const answers = [['looks-one-primary', () => buttons().filter((each) => each.classList.contains('primary')).length === 1], ['looks-back', () => buttons().filter((each) => each.classList.contains('keep')).length === 2 && buttons().filter((each) => each.classList.contains('keep')).every(bare)]] as const;
    await step('looks-answers', answers);
    await theme('light');
    setPrefs({ language: 'en' });
    await sizeTo(640);
    await step('looks-answers-narrow', answers);
    setPrefs({ language: 'zh' });
    await sizeTo();
    await theme('dark');
    await done();
    click('.stretch-line');
    await pause(400);
    await step('looks-once', [['looks-once-none', () => !text('.chat').includes('仅本次')], ['looks-once-said', () => text('.msg.work').includes('已批准')]]);

    // Tabs: more than fit, several of one name.
    const opened: string[] = [];
    for (let n = 0; n < 3; n += 1) {
      const before = getState().active;
      await actions.newSession(bridge.selftestProject);
      await until(() => getState().active !== before, 3000);
      opened.push(getState().active);
    }
    for (const { id } of getState().summaries.filter((each) => !getState().tabs.includes(each.id) && (each.titleBy === 'schedule' || each.title !== '')).slice(0, 14)) {
      await actions.open(id);
      opened.push(id);
    }
    await pause(400);
    const tabs = (): HTMLElement[] => all('.tab-list .tab');
    /** What can be read of a tab: its name as far as it shows, and what is beside it when none of what tells it apart is cut. */
    const read = (tab: HTMLElement): string => {
      const beside = tab.querySelector<HTMLElement>('.beside');
      const tells = beside?.querySelector<HTMLElement>('.named > :last-child') ?? beside;
      return `${tab.querySelector('.name')?.textContent ?? ''} | ${beside === null || beside.getClientRects().length === 0 || !whole(beside) || !whole(tells) ? '' : (beside.textContent ?? '')}`;
    };
    const told = [
      ['looks-tabs-name', () => tabs().every((tab) => whole(tab.querySelector('.name')) || (tab.querySelector<HTMLElement>('.name')?.clientWidth ?? 0) >= 44)],
      ['looks-tabs-told', () => {
        const said = tabs().map(read);
        const same = said.filter((words, at) => said.indexOf(words) !== at);
        if (same.length > 0) console.warn(`looks: tabs that read the same: ${same.join('; ')}`);
        return same.length === 0;
      }],
      ['looks-tabs-alone', () => all('.tab-list > :not(.lens, .tab)').length === 0],
    ] as const;
    await step('looks-tabs', told);
    await theme('light');
    await step('looks-tabs-light', told);
    await theme('dark');
    await sizeTo(640);
    await step('looks-tabs-narrow', told);
    await sizeTo();
    for (const id of opened) actions.close(id);
    actions.activate(BENCH);
    await pause(300);

    // A question asked of something in a small window stands in that window.
    const asks = [['looks-confirm-in', () => inside(rect('.floating.confirm'), rect('.panel'))], ['looks-confirm-order', () => all('.floating.confirm .btn').map((each) => each.dataset['act']).join(' ') === 'no yes'], ['looks-confirm-focus', () => (document.activeElement as HTMLElement | null)?.dataset['act'] === 'no']] as const;
    const asked = async (name: string): Promise<void> => {
      await until(() => present('.floating.confirm'), 3000);
      await pause(200);
      await step(name, asks);
      click('.floating.confirm [data-act="no"]');
      await until(() => !present('.floating.confirm'), 2000);
    };
    toggleSmallWindow('skills');
    showPart('skills');
    await until(() => present('.ext-list [data-skill]'), 8000);
    // Only one of the person's own can be removed.
    for (const skill of all('.ext-list [data-skill]')) {
      skill.click();
      await until(() => present(`.ext-one[data-of="${skill.dataset['skill'] ?? ''}"]`), 1500);
      click('.ext-main [data-act="more"]');
      if (await until(() => present('[data-item="remove"]'), 500)) break;
      press('Escape');
      await until(() => !present('[role="menu"]'), 2000);
    }
    click('[data-item="remove"]');
    await asked('looks-confirm-skill');
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);
    openTasks({ page: 'list' });
    await until(() => all('[data-schedule]').length > 0, 5000);
    click('[data-schedule]');
    await until(() => present('.runs .run'), 5000);
    click('.task-acts [data-act="more"]');
    await until(() => present('[role="menu"]'), 2000);
    all('[role="menuitem"]').at(-1)?.click();
    await asked('looks-confirm-task');
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    // The sessions: a task that ran each night is one row; the window's end fades while there is more.
    toggleSmallWindow('sessions');
    await until(() => all('.hist-row').length > 5, 5000);
    click('.place[data-place="all"]');
    await pause(300);
    const body = (): HTMLElement | null => one('.ses-list');
    const soft = (): number => Number.parseFloat(getComputedStyle(body()!).getPropertyValue('--more')) || 0;
    await step('looks-window', [['looks-window-soft', () => soft() > 12]]);
    // What is said at the top meanwhile leaves the window its title and its keys, whatever the width.
    const clear = (): boolean => {
      const title = document.createRange();
      title.selectNodeContents(one('.panel-title')!);
      const said = rect('.notices .banner');
      return said.width > 0 && [title.getBoundingClientRect(), ...all('.panel-head button').map((each) => each.getBoundingClientRect())].every((each) => apart(said, each));
    };
    const words = '已导出 3 个会话';
    actions.done(words, { path: '~/Desktop/sccode 导出' });
    await pause(400);
    await step('looks-notice', [['looks-notice-wide', clear], ['looks-notice-in', () => inside(rect('.notices .banner'), rect('.page'))]]);
    await sizeTo(640, 860);
    actions.done(words);
    await pause(400);
    await step('looks-notice-narrow', [['looks-notice-over', clear]]);
    await sizeTo(400, 860);
    actions.done(words);
    await pause(400);
    await step('looks-notice-least', [['looks-notice-under', clear]]);
    await sizeTo(1000, 860);
    actions.toggleFull();
    actions.done(words);
    await pause(500);
    await step('looks-notice-full', [['looks-notice-whole', clear]]);
    actions.toggleFull();
    await pause(500);
    click('.notices .icon');
    body()?.scrollTo({ top: 1e6, behavior: 'instant' });
    await pause(300);
    const hard = soft() < 1;
    body()?.scrollTo({ top: 0, behavior: 'instant' });
    await pause(200);
    // One is deleted without a question; two are asked about, over the row it was asked from.
    const inSight = all('.hist-row.can').filter((each) => each.getBoundingClientRect().bottom < rect('.ses-list').bottom - 60);
    const last = inSight.at(-1);
    for (const each of inSight.slice(-2)) each.querySelector<HTMLElement>('.pick-box')?.click();
    await pause(200);
    last?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rect('.panel').left + 40, clientY: (last.getBoundingClientRect().top ?? 0) + 18 }));
    await until(() => present('.floating.menu'), 3000);
    click('[data-item="delete"]');
    await asked('looks-confirm-history');
    // From what has the keys, as a real press: sent to the window itself it reaches its listeners in the order they came, and the page's, there first, would close the window before the list lets go of what is chosen.
    (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await pause(200);
    click('.place[data-place="schedule"]');
    await pause(400);
    const nightly = (): HTMLElement[] => all('.ses .title').filter((each) => (each.textContent ?? '').includes('夜间测试'));
    await step('looks-runs', [['looks-window-hard', () => hard], ['looks-runs-one', () => nightly().length === 1]]);
    // Left open by a walk before this one, it is not closed.
    if (nightly()[0]?.getAttribute('aria-expanded') === 'false') nightly()[0]?.click();
    await pause(400);
    await step('looks-runs-open', [['looks-runs-all', () => present('.panel') && all('.hist-row.run').length >= getState().summaries.filter((each) => each.title === '夜间测试').length]]);
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    // Memory: the notes come soon after the window's head.
    toggleSmallWindow('memory');
    await until(() => present('.panel [data-section="project"]'), 5000);
    // It opens where it was left.
    click('.panel [data-section="project"]');
    await until(() => present('.mem-note'), 5000);
    // Under what is said of notes that could not be kept, where the walk has not gone on to say otherwise.
    const noticeTall = (): number => (present('.mem-failing') ? rect('.mem-failing').height + 16 : 0);
    const first = [['looks-memory-first', () => (all('.mem-note').find((each) => each.getClientRects().length > 0)?.getBoundingClientRect().top ?? 1e6) - rect('.panel-body').top - noticeTall() < 220]] as const;
    await step('looks-memory', first);
    click('.panel [data-act="add"]');
    await pause(300);
    await step('looks-memory-add', [['looks-memory-line', () => document.activeElement?.matches('.mem-form textarea') === true]]);
    // Its own Escape: the line goes, the window stays.
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => !present('.mem-form'), 3000);
    setPrefs({ language: 'en' });
    await sizeTo(640);
    await step('looks-memory-english', first);
    setPrefs({ language: 'zh' });
    await sizeTo();
    closeSmallWindow();
    await until(() => !present('.panel'), 3000);

    // The workbench.
    actions.activate(BENCH);
    await until(() => present('.g-offer') || !present('.bench'), 5000);
    const bench = [['looks-bench-none', () => !/暂无|No /.test(all('.bench .sec > p').map((each) => each.textContent ?? '').join('\n'))], ['looks-bench-cards', () => all('.g-offer').every(bare)]] as const;
    await step('looks-bench', bench);
    await theme('light');
    await step('looks-bench-light', bench);
    await sizeTo(640);
    await step('looks-bench-narrow', bench);
    await sizeTo(400);
    await step('looks-bench-least', [['looks-bench-fits', () => document.documentElement.scrollWidth <= window.innerWidth && all('.bench button').every((each) => each.getBoundingClientRect().right <= window.innerWidth)]]);
    await sizeTo();
    await hang(await daylight());
    await step('looks-bench-wall-light');
    await hang(painted('dusk'));
    await step('looks-bench-wall');
    setPrefs({ theme: 'dark', language: 'en' });
    await pause(300);
    await step('looks-bench-english', bench);

    // Settings in English: seven names in a row.
    openSettings('look');
    await until(() => present('.sections'), 4000);
    await pause(300);
    const names = (): Range[] => all('.sections [role="tab"]').map((each) => (((range) => (range.selectNodeContents(each), range))(document.createRange())));
    await step('looks-settings-english', [
      ['looks-settings-room', () => ((boxes) => boxes.slice(1).every((each, n) => each.left - boxes[n]!.right >= 12 || each.top > boxes[n]!.bottom))(names().map((range) => range.getBoundingClientRect()))],
      ['looks-settings-whole', () => all('.sections [role="tab"]').every(whole)],
      ['looks-rail-names', () => all('.rail .rail-btn .name').length > 4 && all('.rail .rail-btn .name').every(whole)],
      ['looks-rail-line', () => new Set(all('.rail .rail-btn .face').map((each) => Math.round(each.getBoundingClientRect().left))).size === 1],
    ]);
    closeSmallWindow();
    setPrefs({ language: 'zh' });

    // Light: the window, the page and what floats over it.
    await theme('light');
    await actions.open(reading);
    toggleSmallWindow('turns');
    await until(() => present('.panel'), 3000);
    await step('looks-light');
    closeSmallWindow();
    await theme('dark');
    await actions.open(held);
    approveAll();
    await done();
  },
};
