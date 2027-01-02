/**
 * The self-test's part of what grew here: the tree with few branches, a year's, and hundreds; what stands behind one, cut
 * and put back; the page of learning in each of its states; the line under an answer; a way found, on the workbench.
 * First as the host itself answers, over the three weeks of `selftest-seed/growth.mjs`; then as made up (`evolvemade.ts`).
 */

import { bridge } from '../bridge.ts';
import { evolve, grove } from '../evolve.ts';
import { place } from '../notes.ts';
import { closeSmallWindow, showMemory } from '../panels.tsx';
import { getPrefs, setPrefs } from '../prefs.ts';
import { READABLE } from '../settings/legible.ts';
import { actions, BENCH, getState } from '../store.ts';
import { transcriptOf } from '../steady.ts';
import { aligned } from './aligned.ts';
import { leastContrast, withPaper } from './contrast.ts';
import { few, found, learns, made, madeUp, many } from './evolvemade.ts';
import { daylight, hang, painted } from './hang.ts';
import { approveAll, pause, present, press, running, setField, sizeTo, until, type AreaWalk } from './kit.ts';
import { fits } from './sight.ts';
import { drawn, keepNumbers, watchFrames } from './smooth.ts';
import { noPatch } from './wall.ts';

const one = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => one(selector)?.textContent ?? '';
const click = (selector: string): void => one(selector)?.click();
const tip = (id: string): HTMLElement | null => one(`.ev-tip[data-limb="${id}"]`);
const within = (box: HTMLElement | null, name: string): HTMLButtonElement | undefined => [...(box?.querySelectorAll('button') ?? [])].find((button) => button.textContent === name);
const inSight = (element: Element | null): boolean => {
  const [box, page] = [element?.getBoundingClientRect(), one('.sectioned-page')?.getBoundingClientRect()];
  return box !== undefined && page !== undefined && box.top >= page.top - 1 && box.bottom <= page.bottom + 1;
};

/** The branches stand on their trunk: each row's in one column, the names at both sides of it, none over another. */
function standing(): boolean {
  const middle = new Set(all('.ev-row > svg').map((svg) => ((box) => Math.round(box.left + box.width / 2))(svg.getBoundingClientRect())));
  const rows = all('.ev-row').map((row) => row.getBoundingClientRect());
  return middle.size === 1 && rows.every((row, at) => at === 0 || row.top >= rows[at - 1]!.bottom - 1) && all('.ev-tip').every((each) => each.scrollWidth <= each.clientWidth + 1);
}

export const walk: AreaWalk = {
  titles: {
    'evolve-host': '進化清單，由宿主自己的筆記、準則、技能和任務長成', 'host-kinds': '四類都在，技能帶使用次數', 'host-open': '點開一條，宿主答出它的來源', 'host-cut': '裁剪後這條技能不再使用，恢復後照常使用',
    'evolve-tree': '進化清單：一棵樹，左邊是記住的，右邊是學會的，從開始使用的那天長到今天', 'tree-stands': '樹幹成一條線，名字在兩邊，不互相遮擋', 'tree-said': '四個篩選各寫著條數，樹根寫著日期，十六條以內不出現搜索',
    'evolve-open': '點開「运行测试」：來源、重做的任務前後對照、使用次數', 'open-from': '來源寫著原話、哪個會話、第幾輪、哪天', 'open-proof': '每個重做的任務一行，前後的步數', 'tree-aligned': '一列字從一條線開始，一行的字同一基線',
    'evolve-cut': '裁剪：留在原處，淡下去，可以恢復', 'cut-there': '寫著手動裁剪和日期，鍵變成「恢复」', 'cut-back': '恢復後和原來一樣',
    'evolve-keys': '鍵盤：上下方向鍵走到下一個名字，Home 和 End 到兩頭，屏幕朗讀聽得到名字、狀態和是否展開', 'keys-go': '焦點跟著，每個名字都說得出來',
    'evolve-source': '點來源：打開那個會話', 'source-there': '那個會話在前面',
    'evolve-many': '五十五條：按項目分大枝，最近 7 天的單獨一枝', 'many-boughs': '合著的大枝各一行，寫著條數和各類幾條', 'many-search': '超過十六條出現搜索',
    'evolve-bough': '點開一枝：先五行，其餘收著', 'bough-five': '五行和「显示其余 n 条」', 'evolve-bough-whole': '全部展開', 'bough-whole': '這一枝的每一條都在',
    'evolve-found': '搜索：兩邊排滿，只留符合的', 'found-only': '每一條都符合', 'evolve-found-none': '沒有符合的：說明並可清除條件', 'none-back': '清除後大枝都回來',
    'evolve-cuts': '只看已裁剪的', 'cuts-only': '每一條都是裁剪掉的',
    'evolve-hundreds': '六百條全部列出，滾到底', 'hundreds-part': '打開時只畫看得到的一段', 'hundreds-smooth': '打開和滾動時沒有超過 50 毫秒的幀',
    'evolve-learning': '自行學習：三個開關、每日上限、待學習的內容、最近的學習、Agent 筆記的整理', 'learning-all': '三個開關依次是記錄、學習、上網，上網是關的', 'learning-lists': '留意三項、學習三次，各帶按鈕', 'learning-notes': '立即整理、上次整理、筆記文件都在這一頁',
    'evolve-learning-dropped': '移除一項留意', 'dropped-one': '只少了那一項',
    'evolve-learning-now': '立即學習：說明正在學習，可以打開會話，可以停止', 'now-said': '頁名旁是「停止」，左邊寫著正在學習',
    'evolve-learning-waits': '停止後，說明為什麼不開始', 'waits-said': '寫著電池',
    'evolve-learning-off': '關掉自行學習：什麼照常，什麼停下', 'off-said': '四行說明；上網的開關也不能用', 'evolve-off-tree': '關掉後進化清單照常，底下一行說明空閒時不再學習',
    'evolve-line': '回答下面：使用了哪個技能，第幾次；新增了什麼', 'line-two': '兩行，各帶「查看」', 'line-none': '沒有用到時什麼都不顯示', 'evolve-line-open': '點「查看」：樹打開在那一條', 'line-opens': '那一條展開著，在看得到的地方，焦點在它上',
    'evolve-offer': '工作台的「建议」：找到的做法，前後對照、來源、忽略和採用', 'offer-there': '在同一個「建议」下，寫著現在和採用後', 'evolve-offer-taken': '採用：原地確認，可以查看', 'offer-taken': '進化清單裡多了這一條，正在驗證',
    'evolve-empty': '第一天：只有樹根，說明會長出什麼', 'empty-said': '沒有篩選，沒有搜索', 'evolve-failed': '讀不到時說明，變化記錄照常打開', 'failed-record': '每次修改的記錄還在，可以撤銷',
    'evolve-light': '淺色', 'evolve-light-many': '淺色：大枝', 'evolve-light-learning': '淺色：自行學習', 'evolve-wall': '壁紙（深）上：同一張圖，沒有色塊', 'evolve-wall-learning': '壁紙（深）上：自行學習', 'evolve-wall-day': '壁紙（亮）上', 'evolve-wall-line': '壁紙（亮）上：回答下面的一行',
    'wall-one': '沒有卡片，沒有實色的塊', 'wall-readable': '字不低於 4.5 : 1',
    'evolve-narrow': '480 寬', 'evolve-narrow-open': '480 寬：點開一條', 'evolve-narrow-learning': '480 寬：自行學習', 'evolve-least': '365 寬、英文', 'narrow-fits': '沒有東西超出窗口',
    'evolve-english': '英文', 'evolve-english-many': '英文：大枝和長的名字', 'evolve-english-learning': '英文：自行學習', 'evolve-windows': 'Windows 的樣子', 'evolve-still': '減少動態效果：直接出現', 'still-none': '樹上沒有動畫',
  },
  async run({ step, failed }) {
    const tree = async (limb?: string): Promise<void> => {
      if (limb !== undefined) grove.set({ wanted: limb });
      showMemory('grown');
      await until(() => present('.ev-page'), 5000);
      await until(() => evolve.get().tree !== undefined && !present('.ev-page > .late'), 5000);
      await pause(500);
    };
    /** Read anew: what was made up is another than before. */
    const anew = async (): Promise<void> => {
      closeSmallWindow();
      await until(() => !present('.panel'), 3000);
      evolve.set({ tree: undefined, details: {}, learning: undefined, last: {}, busy: undefined });
      grove.set({ sift: 'all', query: '', open: [], whole: [], at: undefined, on: undefined, wanted: undefined });
    };
    const learning = async (): Promise<void> => {
      showMemory('keep');
      await until(() => present('.ev-learn'), 5000);
      await until(() => evolve.get().learning !== undefined, 5000);
      one('.sectioned-page')?.scrollTo({ top: 0 });
      await pause(300);
    };
    const sift = async (nth: number): Promise<void> => {
      all('.ev-sift [role="radio"]')[nth]?.click();
      await pause(300);
    };
    const look = (what: string): readonly [string, () => boolean] => [what, () => aligned('.panel', ['搜索进化清单'])];
    const readable = async (selector: string): Promise<readonly [string, () => boolean]> => {
      const { least, of } = await leastContrast(selector);
      if (least < READABLE - 0.02) console.warn(`evolve: words hard to read: ${least.toFixed(2)} ${of}`);
      return ['wall-readable', () => least >= READABLE - 0.02];
    };

    // A session with an answer in it: what is said under one stands there, and the sources lead to it.
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    const talk = getState().active;
    await actions.send('给优惠券加上有效期');
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 20_000);
    const turnOf = (id: string): number => transcriptOf(getState().sessions[id]?.lines ?? []).turns.at(-1)?.n ?? 0;

    // As the host itself answers.
    await tree();
    const limbs = evolve.get().tree?.limbs ?? [];
    const kinds = (['note', 'rule', 'skill', 'schedule'] as const).filter((kind) => limbs.some((limb) => limb.kind === kind));
    if (kinds.length < 4) console.warn(`evolve: of the host only ${kinds.join(', ')}`);
    const skill = limbs.find((limb) => limb.kind === 'skill' && limb.state !== 'cut');
    await step('evolve-host', [['host-kinds', () => kinds.length >= 3 && limbs.some((limb) => limb.uses !== undefined)], ['tree-stands', standing]]);
    if (skill === undefined) failed('evolve-host', 'host-open');
    else {
      await tree(skill.id);
      await until(() => present('.ev-detail dl'), 5000);
      const from = present('.ev-detail .ev-from');
      const stateNow = (): string | undefined => evolve.get().tree?.limbs.find((limb) => limb.id === skill.id)?.state;
      click('.ev-detail [data-act="cut-limb"]');
      const cut = await until(() => stateNow() === 'cut' && present('.ev-detail [data-act="back-limb"]:not([disabled])'), 8000);
      click('.ev-detail [data-act="back-limb"]');
      const back = await until(() => stateNow() === skill.state && present('.ev-detail [data-act="cut-limb"]:not([disabled])'), 8000);
      await step('evolve-host-open', [['host-open', () => from], ['host-cut', () => cut && back]]);
    }

    const restore = madeUp();
    try {
      // Seven weeks: eleven branches.
      few(bridge.selftestProject, talk);
      learns(bridge.selftestProject, talk);
      await anew();
      await tree();
      await step('evolve-tree', [
        ['tree-stands', standing],
        ['tree-said', () => all('.ev-sift [role="radio"]').map((each) => /\d+$/.exec(each.textContent ?? '')?.[0]).join() === '11,7,1,3' && /开始使用$/.test(text('.ev-root')) && !present('.ev-find')],
        look('tree-aligned'),
      ]);
      tip('tests')?.click();
      await until(() => present('.ev-detail dl'), 3000);
      // Where the two do not fit on one row, the session, its turn and the day go under the words as one piece: no date is broken in its middle.
      const whole = ((): boolean => {
        const one = document.querySelector<HTMLElement>('.ev-from');
        const where = one?.querySelector('small');
        if (one == null || where == null) return false;
        one.style.width = '420px';
        const words = document.createRange();
        words.selectNodeContents(where);
        const rows = [...words.getClientRects()];
        const said = new Set(rows.map(({ top }) => Math.round(top))).size === 1 && Math.abs(rows[0]!.left - one.getBoundingClientRect().left) < 1;
        one.style.width = '';
        return said;
      })();
      await step('evolve-open', [
        ['open-from-whole', () => whole],
        ['open-from', () => all('.ev-from').length === 2 && /修复购物车合计 · 第 1 轮 · /.test(all('.ev-from')[1]?.textContent ?? '')],
        ['open-proof', () => all('.ev-runs tbody tr').map((row) => [...row.querySelectorAll('td')].map((cell) => cell.textContent).join(' → ')).join() === '8 步 → 4 步,9 步，测试未通过 → 4 步,3 步 → 3 步'],
        look('tree-aligned'),
        ['tree-stands', standing],
      ]);
      click('.ev-detail [data-act="cut-limb"]');
      await until(() => tip('tests')?.dataset['state'] === 'cut' && present('.ev-detail [data-act="back-limb"]:not([disabled])'), 3000);
      await step('evolve-cut', [['cut-there', () => text('.ev-detail').includes('手动裁剪 · ') && text('[data-act="back-limb"]') === '恢复'], look('tree-aligned')]);
      click('.ev-detail [data-act="back-limb"]');
      const back = await until(() => tip('tests')?.dataset['state'] === 'on', 3000);
      // By the keys alone.
      tip('tests')?.focus();
      const went: (string | undefined)[] = [];
      const at = (): string | undefined => (document.activeElement as HTMLElement | null)?.dataset['limb'];
      for (const key of ['ArrowDown', 'ArrowDown', 'ArrowUp', 'End', 'Home']) {
        press(key);
        went.push(at());
      }
      const order = all('.ev-tip').map((each) => each.dataset['limb']);
      await step('evolve-keys', [
        ['cut-back', () => back],
        ['keys-go', () => went.join() === [order[order.indexOf('tests') + 1], order[order.indexOf('tests') + 2], order[order.indexOf('tests') + 1], order.at(-1), order[0]].join() && all('.ev-tip').every((each) => (each.textContent ?? '') !== '' && each.hasAttribute('aria-expanded'))],
      ]);
      actions.activate(BENCH);
      await tree('tests');
      await until(() => present('.ev-from'), 3000);
      all('button.ev-from')[0]?.click();
      await until(() => getState().active === talk, 5000);
      await step('evolve-source', [['source-there', () => getState().active === talk]]);

      // As it looks elsewhere: light, narrow, English, another system's window, over a wallpaper, with less movement.
      const { theme, back: backing, language } = getPrefs();
      setPrefs({ theme: 'light' });
      await tree('tests');
      await step('evolve-light', [['tree-stands', standing], look('tree-aligned')]);
      await learning();
      await step('evolve-light-learning', [look('tree-aligned')]);
      await sizeTo(480);
      await step('evolve-narrow-learning', [['narrow-fits', fits]]);
      await tree('tests');
      await step('evolve-narrow-open', [['narrow-fits', fits], ['tree-stands', standing]]);
      setPrefs({ theme: 'dark' });
      tip('tests')?.click();
      one('.sectioned-page')?.scrollTo({ top: 0 });
      await step('evolve-narrow', [['narrow-fits', fits], ['tree-stands', standing]]);
      await sizeTo();
      setPrefs({ language: 'en' });
      await tree('tests');
      await step('evolve-english', [['narrow-fits', fits], ['tree-stands', standing], look('tree-aligned')]);
      await learning();
      await step('evolve-english-learning', [['narrow-fits', fits], look('tree-aligned')]);
      // The least width there is, in the language with the longest words.
      await sizeTo(365);
      await tree('tests');
      await step('evolve-least', [['narrow-fits', fits], ['tree-stands', standing]]);
      await sizeTo();
      setPrefs({ language });
      const platform = document.documentElement.dataset['platform'] ?? '';
      document.documentElement.dataset['platform'] = 'win32';
      await tree('tests');
      await step('evolve-windows', [['narrow-fits', fits], ['tree-stands', standing]]);
      document.documentElement.dataset['platform'] = platform;
      if (!(await hang(painted('dusk')))) failed('evolve-wall', 'wall-one');
      await withPaper();
      await tree('tests');
      await step('evolve-wall', [['wall-one', () => noPatch(all('.ev-page'))], await readable('.ev-page')]);
      await learning();
      await step('evolve-wall-learning', [['wall-one', () => noPatch(all('.ev-learn'))], await readable('.ev-learn')]);
      if (!(await hang(await daylight()))) failed('evolve-wall-day', 'wall-one');
      await withPaper();
      await tree('tests');
      await step('evolve-wall-day', [['wall-one', () => noPatch(all('.ev-page'))], await readable('.ev-page')]);

      // Under an answer, over that wallpaper, then plain; and nothing where nothing was used.
      made.last[talk] = { turn: turnOf(talk), used: ['tests'], made: ['weekly'] };
      closeSmallWindow();
      actions.activate(BENCH);
      await pause(300);
      actions.activate(talk);
      await until(() => all('.msg.note[data-limb]').length === 2, 5000);
      await step('evolve-wall-line', [await readable('.msg.note[data-limb]')]);
      setPrefs({ theme, back: backing });
      await pause(400);
      const lines = all('.msg.note[data-limb]').map((each) => each.textContent);
      await step('evolve-line', [['line-two', () => lines.join('|') === '使用了技能「运行测试」用过 3 次查看|新增定时任务「每周五整理更新说明」查看']]);
      within(one('.msg.note[data-limb="tests"]'), '查看')?.click();
      await until(() => present('.ev-detail dl') && at() === 'tests', 5000);
      await step('evolve-line-open', [['line-opens', () => tip('tests')?.getAttribute('aria-expanded') === 'true' && inSight(tip('tests')) && at() === 'tests']]);
      closeSmallWindow();
      made.last = {};
      evolve.set({ last: {} });
      actions.activate(BENCH);
      await pause(300);
      actions.activate(talk);
      await pause(700);
      const bare = !present('.msg.note[data-limb]');

      // A way found: among the suggestions of the workbench; taken up, a branch of the tree.
      made.tree = { ...made.tree!, found: [found(bridge.selftestProject, talk)] };
      actions.activate(BENCH);
      closeSmallWindow();
      await until(() => !present('.panel'), 3000);
      await until(() => present('[data-found]'), 5000);
      one('[data-found]')?.scrollIntoView({ block: 'center' });
      await step('evolve-offer', [
        ['line-none', () => bare],
        ['offer-there', () => all('.bench h3').filter((each) => each.textContent === '建议').length === 1 && all('.ev-sum dt').map((each) => each.textContent).join() === '现在,采用后,来源' && all('.ev-pages button').length === 3],
        ['tree-aligned', () => aligned('.bench')],
      ]);
      click('[data-found] [data-act="take"]');
      await until(() => text('.g-offer.taken').includes('已采用'), 5000);
      await step('evolve-offer-taken', [['offer-taken', () => !present('[data-found]') && made.tree?.limbs[0]?.state === 'trying' && within(one('.g-offer.taken'), '查看') !== undefined]]);

      // A year: fifty-five, on boughs.
      many(bridge.selftestProject, 55);
      await anew();
      await tree();
      await step('evolve-many', [
        ['many-boughs', () => all('.ev-bough').length === 5 && all('.ev-bough').every((each) => each.getAttribute('aria-expanded') === 'false') && all('.ev-bough b > i').reduce((sum, each) => sum + Number(each.textContent), 0) >= 55],
        ['many-search', () => present('.ev-find')],
        ['tree-stands', standing],
        look('tree-aligned'),
      ]);
      const its = `[data-bough="${CSS.escape(bridge.selftestProject)}"]`;
      click(its);
      await until(() => present('.ev-more'), 3000);
      const five = all('.ev-tip[data-limb]').length;
      await step('evolve-bough', [['bough-five', () => all('.ev-row').filter((row) => row.querySelector('.ev-tip[data-limb]') !== null).length === 5 && /显示其余 \d+ 条/.test(text('.ev-more'))], ['tree-stands', standing]]);
      const has = Number(text(`${its} b > i`));
      click('.ev-more');
      await until(() => all('.ev-tip[data-limb]').length > five, 3000);
      await step('evolve-bough-whole', [['bough-whole', () => all('.ev-tip[data-limb]').length === has], ['tree-stands', standing]]);
      setField('.ev-find .search, .ev-find input', '发布');
      await until(() => !present('.ev-bough'), 3000);
      await step('evolve-found', [['found-only', () => all('.ev-tip').length > 1 && all('.ev-tip').every((each) => (each.textContent ?? '').includes('发布'))], ['tree-stands', standing]]);
      setField('.ev-find .search, .ev-find input', '没有这个词');
      await until(() => present('.ev-page .page-none'), 3000);
      await step('evolve-found-none', [['narrow-fits', fits]]);
      click('.ev-page .page-none button');
      const boughs = await until(() => all('.ev-bough').length === 5, 3000);
      await sift(3);
      await step('evolve-cuts', [['none-back', () => boughs], ['cuts-only', () => all('.ev-tip[data-limb]').length > 0 && all('.ev-tip[data-limb]').every((each) => each.dataset['state'] === 'cut')], ['tree-stands', standing]]);
      await sift(0);
      setPrefs({ theme: 'light' });
      await step('evolve-light-many', [['tree-stands', standing]]);
      setPrefs({ theme, language: 'en' });
      grove.set({ whole: [bridge.selftestProject] });
      await pause(400);
      await step('evolve-english-many', [['tree-stands', standing], ['narrow-fits', fits]]);
      setPrefs({ language });

      // Hundreds, every one of them listed: opened, then scrolled to the end and back.
      many(bridge.selftestProject, 600);
      await anew();
      const opening = watchFrames();
      showMemory('grown');
      await until(() => present('.ev-bough'), 5000);
      setField('.ev-find .search, .ev-find input', 'e');
      await pause(300);
      setField('.ev-find .search, .ev-find input', '');
      await pause(200);
      grove.set({ open: [bridge.selftestProject], whole: [bridge.selftestProject] });
      await until(() => all('.ev-tip[data-limb]').length > 5, 3000);
      await drawn();
      const first = all('.ev-row').length;
      const opened = opening();
      const page = one('.sectioned-page');
      const scrolling = watchFrames();
      for (let n = 0; n < 240; n += 1) {
        page?.scrollBy({ top: n < 200 ? 70 : -200, behavior: 'instant' });
        await new Promise((done) => requestAnimationFrame(done));
      }
      const scrolled = scrolling();
      page?.scrollTo({ top: page.scrollHeight });
      await pause(300);
      await keepNumbers('evolve-hundreds', { first, rows: all('.ev-row').length, opened, scrolled });
      console.info(`evolve: 600 branches, ${String(first)} rows drawn at first, ${String(all('.ev-row').length)} at the end; opening ${JSON.stringify(opened)}; scrolling ${JSON.stringify(scrolled)}`);
      await step('evolve-hundreds', [['hundreds-part', () => first < 60 && all('.ev-row').length > first], ['hundreds-smooth', () => scrolled.work.over50 === 0 && opened.work.over50 <= 1], ['tree-stands', standing]]);

      // The page of learning, in each of its states.
      few(bridge.selftestProject, talk);
      await anew();
      await learning();
      const switches = (): string => all('.mem-upkeep .switch').map((each) => `${each.closest<HTMLElement>('[data-act]')?.dataset['act'] ?? ''} ${each.getAttribute('aria-checked') ?? ''}`).join();
      await step('evolve-learning', [
        ['learning-all', () => switches() === 'keep true,learn true,web false'],
        ['learning-lists', () => all('[data-list="watch"] > li').length === 3 && all('[data-list="runs"] > li').length === 3 && all('.ev-list > li').every((row) => row.querySelector('button') !== null)],
        ['learning-notes', () => ['tidy', 'lookBack', 'files'].every((act) => present(`.ev-learn [data-act="${act}"]`))],
        look('tree-aligned'),
      ]);
      within(all('[data-list="watch"] > li')[1] ?? null, '移除')?.click();
      await until(() => all('[data-list="watch"] > li').length === 2, 3000);
      await step('evolve-learning-dropped', [['dropped-one', () => !text('[data-list="watch"]').includes('首次失败')]]);
      click('[data-act="learn-now"]');
      await until(() => present('[data-act="learn-stop"]:not([disabled])'), 3000);
      await step('evolve-learning-now', [['now-said', () => text('.ev-now').includes('正在学习') && all('.sections-low').some((each) => each.textContent === '正在学习')], look('tree-aligned')]);
      click('[data-act="learn-stop"]');
      await until(() => present('[data-act="learn-now"]:not([disabled])'), 3000);
      made.learning = { ...made.learning!, waits: 'battery', spent: 1_000_000 };
      await anew();
      await learning();
      await step('evolve-learning-waits', [['waits-said', () => text('.ev-now').includes('正在使用电池')], look('tree-aligned')]);
      click('.mem-upkeep [data-act="learn"] .switch');
      await until(() => present('.ev-off'), 3000);
      await step('evolve-learning-off', [['off-said', () => all('.ev-off > li').length === 4 && one('[data-act="web"] .switch')?.hasAttribute('disabled') === true && !present('[data-act="learn-now"]')], look('tree-aligned')]);
      await tree();
      await step('evolve-off-tree', [['tree-stands', standing], ['narrow-fits', fits]]);

      // Less movement: it is there at once.
      await bridge.call('side.test-still', true);
      await until(() => document.documentElement.hasAttribute('data-still'), 3000);
      await anew();
      showMemory('grown');
      await until(() => present('.ev-tip'), 5000);
      const moving = document.getAnimations().filter((each) => (each.effect as KeyframeEffect | null)?.target?.closest('.ev-page') != null).length;
      await step('evolve-still', [['still-none', () => moving === 0], ['tree-stands', standing]]);
      await bridge.call('side.test-still', false);

      // The first day; and a host that cannot say.
      made.tree = { limbs: [], found: [], began: new Date().toISOString() };
      await anew();
      await tree();
      await step('evolve-empty', [['empty-said', () => text('.ev-none').startsWith('暂无条目') && !present('.ev-sift')]]);
      made.tree = undefined;
      await anew();
      await tree();
      await until(() => present('.ev-record .g-line'), 5000);
      await step('evolve-failed', [['failed-record', () => text('.ev-unread') === '无法读取：sccode 更新后可用' && present('.ev-record .g-line')]]);
    } finally {
      restore();
      await bridge.call('side.test-still', false);
    }
    await anew();
    place.set({ part: 'notes' });
    actions.activate(talk);
    await pause(300);
  },
};
