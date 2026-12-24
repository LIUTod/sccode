import { bridge } from '../bridge.ts';
import { showPart } from '../extending.ts';
import { showMemory } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { approveAll, pause, present, press, running, until, sizeTo, type AreaWalk } from './kit.ts';

const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const buttonIn = (within: string, name: string): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find((button) => button.textContent === name);
const steps = (): HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.g-step')];
const stepOf = (kind: string, words = ''): HTMLElement | undefined => steps().find((step) => step.dataset['kind'] === kind && (step.textContent ?? '').includes(words));
const open = async (step: HTMLElement | undefined): Promise<void> => {
  step?.querySelector<HTMLButtonElement>('button.g-title')?.click();
  await until(() => step?.querySelector('.g-detail') != null, 3000);
  step?.scrollIntoView({ block: 'nearest' });
};
/** The words of every list of the workbench begin where its heading does, with their marks before them, and its rows end together and are of one height. */
const linedUp = (): boolean =>
  [...document.querySelectorAll('.bench .sec')].every((section) => {
    const heading = section.querySelector('h3')!.getBoundingClientRect().left;
    const rows = [...section.querySelectorAll('.rows > li')];
    const words = [...section.querySelectorAll('.rows > li .grow, .g-task, .w-name')].map((one) => one.getBoundingClientRect().left);
    const marks = rows.flatMap((row) => [...row.querySelectorAll('.dot')].map((one) => one.getBoundingClientRect().right));
    const boxes = rows.map((row) => row.getBoundingClientRect());
    return words.every((left) => Math.abs(left - heading) < 1) && marks.every((right) => right < heading) && new Set(boxes.map((one) => Math.round(one.right))).size <= 1 && new Set(boxes.map((one) => Math.round(one.height))).size <= 1;
  });

/**
 * Three weeks of a made-up life are there when the window opens (`selftest-seed/growth.mjs`): a trial kept, one taken
 * back, a skill set aside, a habit. What it looks at under way is begun here, by asking the agent as a person would: the
 * turns of other areas' walks count in any trial that stands before, and could end it.
 */
export const walk: AreaWalk = {
  titles: {
    'growth-bench': '工作台：試用中的工作方式，和一條從習慣提議的定時任務',
    'growth-only-decisions': '試用中不要人決定，不在工作台上；要決定的建議在',
    'growth-bench-skills': '最近停用或退回的技能各一行，寫著原因；九天前的不再列出',
    'growth-rows': '工作台每個列表的字從標題的左邊起，點在字前面，行尾對齊、行高一樣',
    'growth-offer': '提議寫著人自己的話、哪幾天、多久一次、每次的預算',
    'growth-offer-declined': '點「不需要」：原地說明不再建議，需要時在哪裡新建',
    'growth-declined': '那一條沒了，另一條還在',
    'growth-code': '反引號裡的字畫成代碼，不顯示反引號',
    'growth-offer-taken': '點「设为定时任务」：原地確認，任務真的在',
    'growth-scheduled': '宿主裡多了一個定時任務',
    'growth-next': '「接下来」裡有了它',
    'growth-ways': '記憶 · 工作方式：試用中的改動、進度、兩邊的數字、當前全文',
    'growth-ways-lines': '寫著新加的一行和它憑的原話',
    'growth-ways-sofar': '先用一句話說到目前為止的結果，數字和方法收在下面', 'growth-ways-numbers': '試用前和試用中兩行數字',
    'growth-ways-whole': '記憶 · 工作方式的下半：停用的技能、當前全文、文件位置',
    'growth-ways-text': '全文在，註釋不在',
    'growth-skills': '技能：每個一行，寫著試用中、已自動停用、已恢復到之前的版本',
    'growth-skills-states': '三種狀態都在，停用的開關是關的',
    'growth-skills-harm': '點開停用的一個：三輪和各自的報錯，帶「恢复使用」和「移除」',
    'growth-skills-turns': '三輪各有報錯，兩個按鈕都在',
    'growth-skills-open': '點開改壞的一個：原因、報錯、各個版本',
    'growth-skills-versions': '三個版本，最新的是現在用的',
    'growth-skills-gone': '已移除的技能：點開，寫著誰在什麼時候移除',
    'growth-skills-removed': '被移除的一個在，帶「恢复」',
    'growth-skills-back': '恢復被移除的和被停用的',
    'growth-skills-again': '兩個都回到列表，都在用',
    'growth-skills-light': '技能，淺色，400 寬',
    'growth-skills-english': '技能，英文，400 寬',
    'growth-former': '點開退回之前版本的技能：每輪的報錯',
    'growth-former-open': '三輪各有報錯',
    'growth-skill': '點開新增的技能：改了什麼，一行行',
    'growth-skill-diff': '寫著加進去的行',
    'growth-aside': '點開停用的技能：兩邊的數字和計入的輪次',
    'growth-aside-open': '五輪都列著',
    'growth-line': '變更記錄：一條時間線，每步是什麼、起頭的原話、試用怎樣',
    'growth-line-kinds': '試用、技能、筆記、整理、開始使用都在',
    'growth-line-kept': '有「试用后保留」和前後的比例',
    'growth-line-back': '有「试用后已恢复原样」，淡下去',
    'growth-line-began': '最早的一步是「开始使用」',
    'growth-step': '點開被恢復的一步：改了什麼、兩邊的數字、計入的是哪幾輪、花了多少',
    'growth-step-open': '點開了，數字表和計入的輪次都在',
    'growth-step-why': '一句話說明怎樣結束、為什麼',
    'growth-step-same': '一次撤回涉及的兩輪都列著，寫明計為 1 次',
    'growth-full': '鋪滿：同一條時間線，居中，每行不過 720',
    'growth-full-width': '不超過 720 寬',
    'growth-note-undone': '撤銷一條筆記：留在原位，淡下去，可恢復',
    'growth-note-back': '那一步標著「已撤销」',
    'growth-note-restored': '恢復：那條筆記回來了',
    'growth-note-again': '那一步不再標著「已撤销」',
    'growth-stopped-line': '手動結束試用：連著兩次被恢復，自動起草停下',
    'growth-stopped-step': '時間線上有「自动起草已停止」一步',
    'growth-stopped': '工作方式：寫明停下了，是哪兩次',
    'growth-stopped-said': '寫著已停止，列出兩次',
    'growth-stopped-bench': '工作台：停下的原因和「重新开启」',
    'growth-stopped-row': '那一節在，帶著按鈕',
    'growth-drafting': '重新開啟：程序照同樣的筆記再起草一次',
    'growth-again': '起草好的進入試用',
    'growth-again-trial': '新的一次試用在進行，來自假模型的回答',
    'growth-paused': '從這一行進設置，關掉自動改進',
    'growth-paused-said': '這一行寫著已關閉',
    'growth-ways-light': '工作方式，淺色',
    'growth-light': '變更記錄，淺色，被恢復的一步點開',
    'growth-light-on': '換成了淺色',
    'growth-narrow': '窗口 480 寬：工作台上的建議',
    'growth-narrow-line': '窗口 480 寬：變更記錄',
    'growth-narrow-fits': '沒有橫向溢出',
    'growth-english': '英文：變更記錄',
    'growth-english-line': '每步都有英文',
    'growth-english-ways': '英文：工作方式',
    'growth-said-opens': '點原話：打開那個會話，停在說那句話的地方',
    'growth-session-open': '會話打開了',
  },
  async run({ step, failed }) {
    const fits = (): boolean => [...document.querySelectorAll('.sectioned-page, .overview')].every((one) => one.scrollWidth <= one.clientWidth + 1);
    /** One turn in the session in front, to its end; `stop`: the person stops it. */
    const say = async (words: string, stop = false): Promise<void> => {
      await actions.send(words);
      await until(running, 5000);
      if (stop) {
        await pause(500);
        actions.stop();
      }
      await until(() => {
        approveAll();
        return !running();
      }, 20_000);
    };
    // Asked to work another way: the agent changes its seed, on trial. Three turns under it, one of them stopped.
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    const talk = getState().active;
    await say('以后先说结论，再说依据');
    await say('导出接口的超时是多少');
    await say('逐个说明缓存的失效策略', true);
    await say('列表接口有没有分页');

    // The workbench: what is on trial, and the habit found in what was asked.
    click('.rail [data-rail="bench"], .rail .rail-btn.home');
    await until(() => getState().active === BENCH, 5000);
    if (!(await until(() => present('.g-offer'), 40_000))) failed('growth-bench', 'growth-offer');
    document.querySelector('[data-growth]')?.scrollIntoView({ block: 'center' });
    await step('growth-bench', [
      ['growth-only-decisions', () => [...document.querySelectorAll<HTMLElement>('[data-growth]')].every((one) => ['offers', 'skills'].includes(one.dataset['growth'] ?? ''))],
      ['growth-bench-skills', () => ['rename-photos', 'price-table'].every((name) => text(`[data-growth] [data-aside="${name}"]`).includes('脚本连续 3 轮出错')) && !present('[data-growth] [data-aside="release-notes"]')],
      ['growth-rows', linedUp],
      ['growth-offer', () => text('.g-offer').includes('汇总上周合并的改动') && text('.g-offer').includes('09:00') && text('.g-offer').includes('token')],
      ['growth-code', () => present('.g-offer code.told') && !text('.bench').includes('`')],
    ]);
    // The older one declined: said where it stood, and not offered again.
    [...document.querySelectorAll<HTMLElement>('.g-offer')].find((one) => (one.textContent ?? '').includes('更新依赖并跑测试'))?.querySelector<HTMLButtonElement>('.btn.plain')?.click();
    await until(() => text('.g-offer.taken').includes('不再建议此任务'), 5000);
    const left = await actions.ask({ kind: 'growth' });
    await step('growth-offer-declined', [['growth-declined', () => text('.g-offer.taken').includes('不再建议此任务') && 'growth' in left && left.growth.offers.length === 1]]);
    buttonIn('.g-offer', '设为定时任务')?.click();
    await until(() => text('.g-offer.taken').includes('已设为定时任务'), 5000);
    const tasks = await actions.ask({ kind: 'schedules' });
    await until(() => text('[data-sec="next"]').includes('汇总上周合并的改动'), 5000);
    await step('growth-offer-taken', [['growth-scheduled', () => present('.g-offer.taken') && 'schedules' in tasks && tasks.schedules.some((task) => task.task.startsWith('汇总上周合并的改动'))], ['growth-next', () => text('[data-sec="next"]').includes('汇总上周合并的改动')]]);

    // The way of working, in the memory window.
    const ways = async (): Promise<void> => {
      if (getState().panels[getState().active]?.tool !== 'memory') actions.togglePanel('memory');
      await until(() => present('.panel [data-section="ways"]'), 5000);
      document.querySelector<HTMLElement>('.panel [data-section="ways"]')?.click();
      await until(() => present('.g-ways'), 5000);
    };
    await ways();
    await step('growth-ways', [
      ['growth-ways-lines', () => text('.g-well .g-lines').includes('先说结论，再说依据。') && text('.g-well').includes('「以后先说结论，再说依据」')],
      ['growth-ways-sofar', () => /试用开始后的 \d+ 轮中有 \d+ 轮被/.test(text('.g-sofar')) && document.querySelector<HTMLDetailsElement>('.g-how')?.open === false],
      ['growth-ways-numbers', () => document.querySelectorAll('.g-well .g-numbers tbody tr').length === 2],
    ]);
    const body = document.querySelector('.sectioned-page');
    body?.scrollTo({ top: body.scrollHeight });
    await step('growth-ways-whole', [
      ['growth-ways-text', () => text('.g-text').includes('修改 3 个以上文件前') && !text('.g-text').includes('<!--')],
    ]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // The skills it wrote, in their window: set aside, back as it was, on trial, with every version, and those removed.
    const row = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`.ext-list [data-skill="${name}"]`);
    const said = (name: string): string => row(name)?.querySelector('.ext-row .why')?.textContent ?? '';
    actions.togglePanel('skills');
    showPart('skills');
    await until(() => row('price-table') !== null, 8000);
    await step('growth-skills', [
      ['growth-skills-states', () => said('rename-photos').startsWith('已自动停用：脚本连续 3 轮出错') && said('price-table').startsWith('已恢复到之前的版本') && said('week-report').startsWith('试用中') && row('rename-photos')?.querySelector('.switch')?.getAttribute('aria-checked') === 'false'],
    ]);
    row('rename-photos')?.querySelector<HTMLButtonElement>('.ext-row')?.click();
    await until(() => row('rename-photos')?.querySelector('[data-act="again"]') != null, 5000);
    for (const one of row('rename-photos')?.querySelectorAll('details') ?? []) one.open = true;
    await step('growth-skills-harm', [['growth-skills-turns', () => row('rename-photos')?.querySelectorAll('.g-against li code').length === 3 && row('rename-photos')?.querySelector('[data-act="remove"]') != null]]);
    row('price-table')?.querySelector<HTMLButtonElement>('.ext-row')?.click();
    await until(() => (row('price-table')?.querySelectorAll('.ext-versions li').length ?? 0) > 0, 5000);
    row('price-table')?.scrollIntoView({ block: 'start' });
    await step('growth-skills-open', [
      ['growth-skills-versions', () => row('price-table')?.querySelectorAll('.ext-versions li').length === 3 && (row('price-table')?.querySelector('.ext-versions li')?.textContent ?? '').includes('当前')],
    ]);
    setPrefs({ theme: 'light' });
    await sizeTo(400);
    row('price-table')?.scrollIntoView({ block: 'start' });
    await step('growth-skills-light', [['growth-narrow-fits', fits]]);
    setPrefs({ theme: 'dark', language: 'en' });
    await until(() => (row('price-table')?.textContent ?? '').includes('Added by the agent'), 5000);
    if (!present('.ext-versions')) row('price-table')?.querySelector<HTMLButtonElement>('.ext-row')?.click();
    await until(() => present('.ext-versions'), 5000);
    row('price-table')?.scrollIntoView({ block: 'start' });
    await step('growth-skills-english', [['growth-narrow-fits', fits]]);
    setPrefs({ language: 'zh' });
    await sizeTo();
    await until(() => (row('price-table')?.textContent ?? '').includes('Agent 添加'), 5000);
    if (present('.ext-versions')) row('price-table')?.querySelector<HTMLButtonElement>('.ext-row')?.click();
    await until(() => !present('.ext-versions'), 3000);
    [...document.querySelectorAll<HTMLButtonElement>('.ext .part-more > button')].find((one) => (one.textContent ?? '').includes('已移除'))?.click();
    await until(() => present('.ext-gone'), 3000);
    document.querySelector('.ext-gone')?.scrollIntoView({ block: 'end' });
    const gone = (): HTMLElement | null => document.querySelector<HTMLElement>('.ext-gone [data-gone="spell-check"]');
    await step('growth-skills-gone', [['growth-skills-removed', () => (gone()?.textContent ?? '').includes('由 Agent 移除') && gone()?.querySelector('.btn') !== null]]);
    gone()?.querySelector<HTMLButtonElement>('.btn')?.click();
    await until(() => row('spell-check') !== null, 8000);
    row('rename-photos')?.querySelector<HTMLButtonElement>('.switch')?.click();
    await until(() => !said('rename-photos').startsWith('已自动停用') && !present('.ext-list [data-skill="rename-photos"].off'), 8000);
    await step('growth-skills-back', [['growth-skills-again', () => gone() === null && ['spell-check', 'rename-photos'].every((name) => row(name)?.querySelector('.switch')?.getAttribute('aria-checked') === 'true')]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // The line of steps.
    const line = async (): Promise<void> => {
      showMemory('grown');
      await until(() => present('.g-step'), 8000);
    };
    await line();
    // To its beginning, however much was changed since.
    for (let most = 10; most > 0 && buttonIn('.panel', '更早的变更') !== undefined; most -= 1) {
      const there = steps().length;
      buttonIn('.panel', '更早的变更')?.click();
      await until(() => steps().length > there, 5000);
    }
    await step('growth-line', [
      ['growth-line-kinds', () => ['seed', 'skill', 'note', 'tidy', 'aside', 'schedule', 'began'].every((kind) => stepOf(kind) !== undefined)],
      ['growth-line-kept', () => stepOf('seed', '试用后保留 · 撤销、停止、更正占比 10% → 3%') !== undefined],
      ['growth-line-back', () => stepOf('seed', '试用后已恢复原样')?.classList.contains('back') === true],
      ['growth-code', () => stepOf('note', 'GET /orders')?.querySelector('code.told') != null && !text('.g-line').includes('`')],
      ['growth-line-began', () => steps().at(-1)?.dataset['kind'] === 'began'],
    ]);
    await open(stepOf('seed', '试用后已恢复原样'));
    await step('growth-step', [
      ['growth-step-open', () => present('.g-detail .g-numbers') && document.querySelectorAll('.g-detail .g-against li').length === 6],
      ['growth-step-same', () => text('.g-detail .g-against').includes('写出改动的文件撤销再检查一遍撤销、停止（与上一轮计为 1 次）')],
      ['growth-step-why', () => /试用到第 10 轮，已撤销、停止或更正 5 次.*提前恢复原样/.test(text('.g-detail'))],
    ]);
    await open(stepOf('skill', 'release-notes'));
    await step('growth-skill', [['growth-skill-diff', () => text('.g-detail .diff').includes('按新增、修复、变更分组')]]);
    await open(stepOf('aside', 'release-notes'));
    await step('growth-aside', [['growth-aside-open', () => document.querySelectorAll('.g-detail .g-against li').length === 5]]);
    await open(stepOf('aside', 'price-table'));
    await step('growth-former', [['growth-former-open', () => text('.g-step.open').includes('技能 price-table 已恢复到之前的版本') && document.querySelectorAll('.g-detail .g-against code').length === 3]]);
    actions.toggleFull();
    await pause(400);
    for (const one of document.querySelectorAll('.sectioned-page')) one.scrollTo({ top: 0 });
    await step('growth-full', [['growth-full-width', () => (document.querySelector('.g-line')?.getBoundingClientRect().width ?? 999) <= 720]]);
    actions.toggleFull();

    // A note taken back, and restored.
    const fact = (): HTMLElement | undefined => stepOf('note', '使用 pnpm，不使用 npm');
    fact()?.scrollIntoView({ block: 'center' });
    fact()?.querySelector<HTMLButtonElement>('.g-end .btn')?.click();
    await until(() => fact()?.classList.contains('back') === true, 8000);
    await step('growth-note-undone', [['growth-note-back', () => (fact()?.textContent ?? '').includes('已撤销')]]);
    fact()?.querySelector<HTMLButtonElement>('.g-end .btn')?.click();
    await until(() => fact()?.classList.contains('back') === false, 8000);
    await step('growth-note-restored', [['growth-note-again', () => fact() !== undefined && !(fact()!.textContent ?? '').includes('已撤销')]]);

    // Ended by the person; then what they ask for next, saying the same twice, is ended too: two in a row, and drafting stops.
    const end = async (): Promise<void> => {
      document.querySelector('.sectioned-page')?.scrollTo({ top: 0 });
      buttonIn('.g-step', '立即恢复原样')?.click();
      await until(() => buttonIn('.g-step', '立即恢复原样') === undefined, 8000);
    };
    await end();
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await actions.open(talk);
    await say('依据要写明文件和行号');
    await say('依据里还是没有行号');
    actions.activate(BENCH);
    await until(() => getState().active === BENCH, 5000);
    await line();
    await until(() => buttonIn('.g-step', '立即恢复原样') !== undefined, 8000);
    await end();
    await until(() => stepOf('stopped') !== undefined, 8000);
    await step('growth-stopped-line', [['growth-stopped-step', () => stepOf('stopped') !== undefined]]);
    await ways();
    await until(() => present('.g-drafting[data-state="stopped"]'), 8000);
    document.querySelector('.g-drafting')?.scrollIntoView({ block: 'center' });
    await step('growth-stopped', [['growth-stopped-said', () => text('.g-drafting').includes('连续 2 次') && document.querySelectorAll('.g-backs li').length === 2]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    document.querySelector('[data-growth]')?.scrollIntoView({ block: 'center' });
    await step('growth-stopped-bench', [['growth-stopped-row', () => buttonIn('[data-growth="stopped"]', '重新开启') !== undefined], ['growth-rows', linedUp]]);

    // Set going again: the host drafts by itself on its next beat, and what it drafted goes on trial.
    await ways();
    buttonIn('.g-drafting', '重新开启')?.click();
    await until(() => text('.g-drafting').includes('正在起草'), 45_000);
    await step('growth-drafting', []);
    const again = await until(() => text('.g-well .g-lines').includes('回答的第一句是结论'), 45_000);
    await step('growth-again', [['growth-again-trial', () => again]]);
    // Its switch is in the settings: the row leads there, and says what was chosen.
    const improving = (): HTMLElement | null => document.querySelector<HTMLElement>('.panel .part-way[data-act="grow"]');
    improving()?.click();
    await until(() => present('.is-settings [data-row="grow"] .switch'), 5000);
    document.querySelector<HTMLButtonElement>('.is-settings [data-row="grow"] .switch')?.click();
    await until(() => document.querySelector('.is-settings [data-row="grow"] .switch')?.getAttribute('aria-checked') === 'false', 5000);
    press('Escape');
    await until(() => !present('.is-settings'), 3000);
    await ways();
    improving()?.scrollIntoView({ block: 'center' });
    await step('growth-paused', [['growth-paused-said', () => improving()?.textContent?.includes('已关闭') === true]]);

    // Light, then narrow.
    setPrefs({ theme: 'light' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 5000);
    await step('growth-ways-light', [['growth-light-on', () => matchMedia('(prefers-color-scheme: light)').matches]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await line();
    await open(stepOf('seed', '试用后已恢复原样'));
    await step('growth-light', []);
    await sizeTo(480);
    await step('growth-narrow-line', [['growth-narrow-fits', fits]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    document.querySelector('[data-growth]')?.scrollIntoView({ block: 'center' });
    await step('growth-narrow', [['growth-narrow-fits', fits]]);
    await sizeTo();
    setPrefs({ theme: 'dark', language: 'en' });

    // In English, where words are longer.
    await line();
    await step('growth-english', [['growth-english-line', () => text('.g-line').includes('kept after its trial')]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    if (getState().panels[getState().active]?.tool !== 'memory') actions.togglePanel('memory');
    await until(() => present('.panel [data-section="ways"]'), 5000);
    document.querySelector<HTMLElement>('.panel [data-section="ways"]')?.click();
    await until(() => present('.g-ways'), 5000);
    await step('growth-english-ways', [['growth-narrow-fits', fits]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    setPrefs({ language: 'zh' });

    // The person's words open where they were said.
    await line();
    stepOf('note', '回答时先说结论')?.querySelector<HTMLButtonElement>('.g-said')?.click();
    const opened = await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined, 8000);
    press('Escape');
    await step('growth-said-opens', [['growth-session-open', () => opened]]);
    await actions.newSession(getState().projects[0] ?? '');
  },
};
