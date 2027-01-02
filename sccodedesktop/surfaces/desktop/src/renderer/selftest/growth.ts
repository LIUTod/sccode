import { bridge } from '../bridge.ts';
import { showPart } from '../extending.ts';
import { growth } from '../growth.ts';
import { showMemory } from '../panels.tsx';
import { setPrefs } from '../prefs.ts';
import { openSettings } from '../settings/nav.ts';
import { actions, BENCH, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, pause, present, press, running, setField, until, sizeTo, type AreaWalk } from './kit.ts';
import { plain } from './sight.ts';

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
/** The words of every plain list of the workbench begin where those of its heading do, or the marks before them do; its rows end together and are of one height. */
const linedUp = (): boolean =>
  [...document.querySelectorAll('.bench .sec')].every((section) => {
    const title = section.querySelector('h3')!;
    const heading = title.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(title).paddingLeft);
    const rows = [...section.querySelectorAll('.rows > li')];
    const words = [...rows.map((row) => row.querySelector('.dot') ?? row.querySelector('.grow')!), ...section.querySelectorAll('.g-task, .w-name')].map((one) => one.getBoundingClientRect().left);
    // One with buttons of its own is higher.
    const boxes = rows.filter((row) => !row.classList.contains('g-stopped')).map((row) => row.getBoundingClientRect());
    return words.every((left) => Math.abs(left - heading) < 1) && new Set(boxes.map((one) => Math.round(one.right))).size <= 1 && new Set(boxes.map((one) => Math.round(one.height))).size <= 1;
  });

/** On how many lines the words of it stand. */
const linesIn = (one: Element | null): number => {
  const range = document.createRange();
  if (one !== null) range.selectNodeContents(one);
  return new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size;
};

/**
 * Three weeks of a made-up life are there when the window opens (`selftest-seed/growth.mjs`): a trial kept, one taken
 * back, a skill set aside, a habit. What it looks at under way is begun here, by asking the agent as a person would: the
 * turns of other areas' walks count in any trial that stands before, and could end it.
 */
export const walk: AreaWalk = {
  titles: {
    'growth-bench': '工作台：驗證中的行為準則，和一條從習慣提議的定時任務',
    'growth-only-decisions': '試用中不要人決定，不在工作台上；要決定的建議在',
    'growth-bench-skills': '最近停用或退回的技能各一行，寫著原因；九天前的不再列出',
    'growth-rows': '工作台每個列表的字從標題的左邊起，點在字前面，行尾對齊、行高一樣',
    'growth-offer': '提議寫著人自己的話、哪幾天、多久一次、每次的預算',
    'growth-offer-declined': '點「不需要」：原地說明不再建議，需要時在哪裡新建',
    'offer-answers': '「忽略」和「设为定时任务」在一行上，行尾對齊',
    'offer-link': '「定时任务」不折成兩行',
    'growth-declined': '那一條沒了，另一條還在',
    'growth-code': '反引號裡的字畫成代碼，不顯示反引號',
    'growth-offer-taken': '點「设为定时任务」：原地確認，任務真的在',
    'growth-scheduled': '宿主裡多了一個定時任務',
    'growth-next': '「接下来」裡有了它',
    'growth-ways': '記憶 · 長期要求：驗證中的一條一塊，兩排點就是進度；在用的逐行；下一次更新',
    'ways-aligned': '一列字從一條線開始，右邊對齊，一行的字同一基線',
    'ways-plain': '一眼看得過來：部分、主按鈕、圖標按鈕、能按的不超過數',
    'growth-ways-lines': '寫著新加的一行和它憑的原話',
    'growth-ways-sofar': '兩排點：試用一排三十格、此前一排，紅點和數字一樣多；數字和方法收在下面', 'growth-ways-numbers': '試用前和試用中兩行數字',
    'growth-ways-details': '比較方法和數據：展開',
    'growth-ways-1440': '1440 寬', 'growth-ways-380': '380 寬，淺色',
    'growth-ways-whole': '記憶 · 長期要求的下半：在用的各行、下一次更新',
    'growth-ways-text': '每行都在，註釋不在；試用後保留的一行寫著是什麼時候、前後的占比',
    'growth-ways-coming': '下一次更新：幾條裡有了幾條，開關在旁邊',
    'growth-way-writing': '在原處改一行：輸入框裡是那一行的字，下面先說存了試用就結束',
    'way-writing': '光標在字上，寫著保存後試用結束',
    'way-trial': '試用中的那一行只在上面那一塊，不再在下面列一次',
    'growth-way-asked': '試用中刪除一行：先問，寫明試用會結束',
    'way-asked': 'Esc 放棄剛才的編輯，窗口還在，文件沒動；問的時候試用還在',
    'growth-way-out': '刪除一行：留在原處，可以撤銷',
    'way-out': '文件裡沒有那一行了，焦點在「撤销」',
    'growth-way-ended': '試用結束了：「上次验证」寫著是哪一條、到第幾輪、為什麼',
    'way-ended': '上面那一塊沒了，下面有一行說結束的原因；試用中的那一行還在用',
    'growth-way-changed': 'Enter 存下：下面寫著原來是什麼，可以撤銷；沒有試用時不提試用',
    'way-changed': '文件裡是新的字，別的行沒動',
    'growth-way-back': '撤銷後和原來一字不差；添加的一行在最後',
    'way-back': '兩次撤銷後文件一字不差',
    'way-added': '添加的一行在文件的最後',
    'growth-skills': '技能：每個一行，寫著試用中、已自動停用、已恢復到之前的版本',
    'growth-skills-states': '三種狀態都在，停用的開關是關的',
    'skills-aligned': '一列字從一條線開始，右邊對齊，一行的字同一基線',
    'growth-skills-harm': '點開停用的一個：三輪和各自的報錯，帶「恢复使用」和「移除」',
    'growth-skills-turns': '三輪各有報錯，寫著停用的原因，可以交給 sccode 修復',
    'growth-skills-open': '點開改壞的一個：原因、報錯、各個版本',
    'growth-skills-versions': '三個版本排成一條線，最後的是使用中，出錯的標紅',
    'growth-skills-former': '寫著恢復到第幾版，可以恢復使用出錯的那一版',
    'growth-skills-version': '點線上的一版：下面是它的時間、誰寫的、人的原話',
    'growth-skills-chosen': '選中的只有一個，有原話，可以恢復此版本',
    'growth-skills-all': '恢復兩次之後：全部五個版本豎著排',
    'growth-skills-put': '每恢復一次多一個版本，期間內容一直在，焦點留在線上，線上先列四個，點開是全部',
    'growth-skills-same': '與當前相同的一版不能再恢復',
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
    'growth-line-kept': '有「验证后保留」和前後的比例',
    'growth-line-back': '有「验证后未保留，已改回」，淡下去',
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
    'growth-stopped-step': '時間線上有「自动更新已停止」一步',
    'growth-stopped': '長期要求：寫明停下了，是哪兩次',
    'growth-stopped-said': '寫著已停止，列出兩次',
    'growth-stopped-bench': '工作台：停下的原因和「重新开启」',
    'growth-stopped-row': '那一節在，帶著按鈕',
    'growth-drafting': '重新開啟：程序照同樣的筆記再起草一次',
    'growth-again': '起草好的進入試用',
    'growth-again-trial': '新的一次試用在進行，來自假模型的回答',
    'growth-paused': '在這裡關掉自動改進',
    'growth-paused-said': '這一行寫著已關閉，設置裡同一個開關也關了；從設置裡關，這裡也跟著',
    'growth-ways-light': '行为准则，淺色',
    'growth-light': '變更記錄，淺色，被恢復的一步點開',
    'growth-light-on': '換成了淺色',
    'growth-narrow': '窗口 480 寬：工作台上的建議',
    'growth-narrow-line': '窗口 480 寬：變更記錄',
    'growth-narrow-sides': '380 寬時，每排點都在自己的名字下面，說明在最後',
    'growth-narrow-fits': '沒有橫向溢出',
    'growth-english': '英文：變更記錄',
    'growth-english-line': '每步都有英文',
    'growth-english-ways': '英文：行为准则',
    'growth-said-opens': '點原話：打開那個會話，停在說那句話的地方',
    'growth-said-there': '那句原話在變更記錄裡',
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
      [
        'offer-answers',
        () =>
          [...document.querySelectorAll('.g-offer .g-row')].every((row) => {
            const [no, yes] = [...row.querySelectorAll('button')].map((one) => one.getBoundingClientRect());
            return Math.abs(no!.top - yes!.top) < 1 && Math.abs(yes!.right - row.getBoundingClientRect().right) < 1;
          }),
      ],
      ['growth-code', () => present('.g-offer code.told') && !text('.bench').includes('`')],
    ]);
    // The older one declined: said where it stood, and not offered again.
    [...document.querySelectorAll<HTMLElement>('.g-offer')].find((one) => (one.textContent ?? '').includes('更新依赖并跑测试'))?.querySelector<HTMLButtonElement>('.btn.plain')?.click();
    await until(() => text('.g-offer.taken').includes('不再建议此任务'), 5000);
    const left = await actions.ask({ kind: 'growth' });
    await step('growth-offer-declined', [['offer-link', () => linesIn(document.querySelector('.g-offer.taken button')) === 1], ['growth-declined', () => text('.g-offer.taken').includes('不再建议此任务') && 'growth' in left && left.growth.offers.length === 1]]);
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
    const dots = (at: number, which: string): number => document.querySelectorAll('.g-trial .g-turns')[at]?.querySelectorAll(which).length ?? 0;
    const bad = (at: number): number => Number(/(\d+) 次/.exec(document.querySelectorAll('.g-sides > .r')[at]?.textContent ?? '')?.[1] ?? -1);
    await until(() => present('.g-trial .g-turns'), 5000);
    await step('growth-ways', [
      ['growth-ways-lines', () => text('.g-trial .g-what').includes('先说结论，再说依据。') && text('.g-trial').includes('「以后先说结论，再说依据」')],
      ['growth-ways-sofar', () => /验证开始后的 \d+ 轮中，撤销、停止或纠正 \d+ 次/.test(document.querySelector('.g-sides')?.getAttribute('aria-label') ?? '') && dots(0, '*') === 30 && bad(0) > 0 && dots(0, 'button') >= bad(0) && dots(1, 'button') >= bad(1) && document.querySelector<HTMLDetailsElement>('.g-how')?.open === false],
      ['growth-ways-numbers', () => document.querySelectorAll('.g-trial .g-numbers tbody tr').length === 2],
      ['ways-aligned', () => aligned('.panel')],
      ['ways-plain', () => plain('memory, ways')],
    ]);
    const how = document.querySelector<HTMLDetailsElement>('.g-trial .g-how');
    if (how !== null) how.open = true;
    await step('growth-ways-details', [['ways-aligned', () => aligned('.panel')]]);
    if (how !== null) how.open = false;
    const body = document.querySelector('.sectioned-page');
    body?.scrollTo({ top: body.scrollHeight });
    await step('growth-ways-whole', [
      ['growth-ways-text', () => text('.way-list').includes('修改 3 个以上文件前') && !text('.way-list').includes('<!--') && /起保留\s*撤销、停止、纠正：每 30 轮 3 次 → 1 次/.test(text('.way-list'))],
      ['growth-ways-coming', () => /纠正和决定满 \d+ 条后更新，现有 \d+ 条/.test(text('.g-next')) && document.querySelector('.g-next .switch')?.getAttribute('aria-checked') === 'true'],
      ['ways-aligned', () => aligned('.panel')],
    ]);
    await sizeTo(1440, 860);
    await step('growth-ways-1440', [['ways-aligned', () => aligned('.panel')]]);
    setPrefs({ theme: 'light' });
    await sizeTo(380);
    // Down the page: a side's name, its marks, the other's, and what they mean.
    const down = [...document.querySelectorAll('.g-sides > :not(.r)')].map((one) => one.getBoundingClientRect().top);
    await step('growth-ways-380', [['growth-narrow-fits', fits], ['growth-narrow-sides', () => down.length === 5 && down.every((top, at) => at === 0 || top > down[at - 1]!)], ['ways-aligned', () => aligned('.panel')]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();

    press('Escape');
    await until(() => !present('.panel'), 3000);

    // The skills it wrote, in their window: set aside, back as it was, on trial, with every version, and those removed.
    const row = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`.ext-list [data-skill="${name}"]`);
    const said = (name: string): string => row(name)?.querySelector('small')?.textContent ?? '';
    const shown = (): HTMLElement | null => document.querySelector<HTMLElement>('.ext-main > .ext-one:not([hidden])');
    const pick = async (name: string): Promise<void> => {
      row(name)?.click();
      await until(() => shown()?.dataset['of'] === name, 5000);
    };
    const switched = (): string | null | undefined => shown()?.querySelector('.switch')?.getAttribute('aria-checked');
    actions.togglePanel('skills');
    showPart('skills');
    await until(() => row('price-table') !== null, 8000);
    await step('growth-skills', [
      ['growth-skills-states', () => said('rename-photos').startsWith('已自动停用：脚本连续 3 轮出错') && said('price-table').startsWith('已恢复到之前的版本') && said('week-report').startsWith('验证中') && row('rename-photos')?.classList.contains('off') === true],
    ]);
    await pick('rename-photos');
    await until(() => shown()?.querySelector('[data-act="again"]') != null, 5000);
    for (const one of shown()?.querySelectorAll('details') ?? []) one.open = true;
    await step('growth-skills-harm', [['growth-skills-turns', () => shown()?.querySelectorAll('.g-against li code').length === 3 && switched() === 'false' && shown()?.querySelector('.ext-why.ask b')?.textContent === '脚本连续 3 轮出错，已自动停用' && shown()?.querySelector('[data-act="hand-over"]') != null], ['skills-aligned', () => aligned('.panel')]]);
    await pick('price-table');
    await until(() => (shown()?.querySelectorAll('.ext-versions li').length ?? 0) > 0, 5000);
    await step('growth-skills-open', [
      ['growth-skills-versions', () => shown()?.querySelectorAll('.ext-versions li').length === 3 && (shown()?.querySelector('.ext-versions li:last-child')?.textContent ?? '').startsWith('第 3 版使用中') && shown()?.querySelector('.ext-versions li.bad b')?.textContent === '第 2 版出错'],
      ['growth-skills-former', () => shown()?.querySelector('.ext-why b')?.textContent === '脚本连续 3 轮出错，已恢复到第 1 版' && shown()?.querySelector('[data-act="again"]')?.textContent === '恢复使用第 2 版'],
      ['skills-aligned', () => aligned('.panel')],
    ]);
    // The one that is chosen on the line is told below it: whose, when, what was asked for; that one can be had again.
    shown()?.querySelector<HTMLElement>('.ext-versions li.bad button')?.click();
    await until(() => (shown()?.querySelector('.ext-version')?.textContent ?? '').startsWith('第 2 版'), 3000);
    await step('growth-skills-version', [['growth-skills-chosen', () => shown()?.querySelector('.ext-version .g-said') != null && shown()?.querySelector('.ext-version [data-act="version"]') != null && shown()?.querySelectorAll('.ext-versions [aria-pressed="true"]').length === 1]]);
    shown()?.querySelector<HTMLElement>('.ext-versions li:first-child button')?.click();
    await until(() => (shown()?.querySelector('.ext-version')?.textContent ?? '').startsWith('第 1 版'), 3000);
    const same = (shown()?.querySelector('.ext-version')?.textContent ?? '').includes('与当前版本相同') && shown()?.querySelector('.ext-version [data-act="version"]') === null;
    setPrefs({ theme: 'light' });
    await sizeTo(400);
    await step('growth-skills-light', [['growth-narrow-fits', fits], ['growth-skills-same', () => same], ['skills-aligned', () => aligned('.panel')]]);
    setPrefs({ theme: 'dark', language: 'en' });
    await until(() => (shown()?.textContent ?? '').includes('Added by the agent') && present('.ext-versions'), 5000);
    await step('growth-skills-english', [['growth-narrow-fits', fits], ['skills-aligned', () => aligned('.panel')]]);
    setPrefs({ language: 'zh' });
    await sizeTo();
    await until(() => (shown()?.textContent ?? '').includes('Agent 添加'), 5000);
    document.querySelector<HTMLElement>('.ext-list [data-pick="gone"]')?.click();
    await until(() => present('.ext-gone'), 3000);
    const gone = (): HTMLElement | null => document.querySelector<HTMLElement>('.ext-gone [data-gone="spell-check"]');
    await step('growth-skills-gone', [['growth-skills-removed', () => (gone()?.textContent ?? '').includes('由 Agent 移除') && gone()?.querySelector('.btn') !== null]]);
    gone()?.querySelector<HTMLButtonElement>('.btn')?.click();
    await until(() => row('spell-check') !== null, 8000);
    await pick('spell-check');
    const spelled = switched() === 'true';
    await pick('rename-photos');
    shown()?.querySelector<HTMLButtonElement>('.switch')?.click();
    await until(() => !said('rename-photos').startsWith('已自动停用') && !present('.ext-list [data-skill="rename-photos"].off'), 8000);
    await step('growth-skills-back', [['growth-skills-again', () => gone() === null && spelled && switched() === 'true']]);
    // One put back, twice over: each time that is one more version, and past four all of them are asked for.
    await pick('price-table');
    const onLine = (): readonly HTMLElement[] => [...(shown()?.querySelectorAll<HTMLElement>('.ext-versions li button') ?? [])];
    const versions = (): number => onLine().length;
    await until(() => versions() === 3, 5000);
    const putBack = async (n: number): Promise<boolean> => {
      const last = shown()?.querySelector('.ext-versions li:last-child b')?.textContent;
      onLine()[n]?.click();
      await until(() => shown()?.querySelector('.ext-version [data-act="version"]') != null, 3000);
      const button = shown()?.querySelector<HTMLElement>('.ext-version [data-act="version"]');
      button?.focus();
      button?.click();
      // The line and the instructions stand there all the while.
      let stood = true;
      const seen = new MutationObserver(() => (stood &&= present('.ext-versions') && present('.ext-paper')));
      seen.observe(document.querySelector('.ext')!, { childList: true, subtree: true });
      const changed = await until(() => ![undefined, last].includes(shown()?.querySelector('.ext-versions li:last-child b')?.textContent), 8000);
      seen.disconnect();
      return changed && stood;
    };
    const back = await putBack(1);
    const inLine = document.activeElement?.closest('.ext-versions li') != null;
    const andAgain = (await putBack(0)) && versions() === 4;
    shown()?.querySelector<HTMLElement>('[data-act="all"]')?.click();
    await until(() => versions() === 5, 3000);
    await step('growth-skills-all', [['growth-skills-put', () => back && inLine && andAgain && present('.ext-versions ol.all') && shown()?.querySelector('.ext-versions li:last-child b')?.textContent === '第 5 版使用中']]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // The line of steps.
    // As it is told anew: until then the list last looked at stands there, as far back as that one was opened.
    const line = async (): Promise<void> => {
      const last = growth.get().steps;
      showMemory('grown');
      // It stands folded under the tree; open by itself where the host knows no tree.
      await until(() => present('.ev-page') && !present('.ev-page > .late'), 8000);
      click('.ev-record .part-more > button[aria-expanded="false"]');
      await until(() => growth.get().steps !== last && steps().length > 0 && steps().length === growth.get().steps?.length, 8000);
    };
    /** Further back until it is there, however much was changed since. */
    const backTo = async (there: () => boolean, older = '更早的记录'): Promise<void> => {
      for (let most = 10; most > 0 && !there() && buttonIn('.panel', older) !== undefined; most -= 1) {
        const shown = steps().length;
        buttonIn('.panel', older)?.click();
        await until(() => steps().length > shown, 5000);
      }
    };
    await line();
    await backTo(() => false);
    await step('growth-line', [
      ['growth-line-kinds', () => ['seed', 'skill', 'note', 'tidy', 'aside', 'schedule', 'began'].every((kind) => stepOf(kind) !== undefined)],
      ['growth-line-kept', () => stepOf('seed', '验证后保留 · 撤销、停止、纠正：每 30 轮 3 次 → 1 次') !== undefined],
      ['growth-line-back', () => stepOf('seed', '验证后未保留，已改回')?.classList.contains('back') === true],
      ['growth-code', () => stepOf('note', 'GET /orders')?.querySelector('code.told') != null && !text('.g-line').includes('`')],
      ['growth-line-began', () => steps().at(-1)?.dataset['kind'] === 'began'],
    ]);
    await open(stepOf('seed', '验证后未保留，已改回'));
    await step('growth-step', [
      ['growth-step-open', () => present('.g-detail .g-numbers') && document.querySelectorAll('.g-detail .g-against li').length === 6],
      ['growth-step-same', () => text('.g-detail .g-against').includes('写出改动的文件撤销再检查一遍撤销、停止（与上一轮算同一次）')],
      ['growth-step-why', () => /验证到第 10 轮，撤销、停止或纠正已达 5 次.*提前改回/.test(text('.g-detail'))],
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
      buttonIn('.g-step', '立即改回')?.click();
      await until(() => buttonIn('.g-step', '立即改回') === undefined, 8000);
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
    await until(() => buttonIn('.g-step', '立即改回') !== undefined, 8000);
    await end();
    await until(() => stepOf('stopped') !== undefined, 8000);
    await step('growth-stopped-line', [['growth-stopped-step', () => stepOf('stopped') !== undefined]]);
    await ways();
    await until(() => present('.g-drafting[data-state="stopped"]'), 8000);
    document.querySelector('.g-drafting')?.scrollIntoView({ block: 'center' });
    await step('growth-stopped', [['growth-stopped-said', () => text('.g-drafting').includes('最近 2 次更新均未保留') && document.querySelectorAll('.g-backs li').length === 2]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    document.querySelector('[data-growth]')?.scrollIntoView({ block: 'center' });
    await step('growth-stopped-bench', [['growth-stopped-row', () => buttonIn('[data-growth="stopped"]', '重新开启') !== undefined], ['growth-rows', linedUp]]);

    // Set going again: the host drafts by itself on its next beat, and what it drafted goes on trial.
    await ways();
    buttonIn('.g-drafting', '重新开启')?.click();
    await until(() => text('.g-drafting').includes('正在更新'), 45_000);
    await step('growth-drafting', []);
    const again = await until(() => text('.g-trial .g-what').includes('回答的第一句是结论'), 45_000);
    await step('growth-again', [['growth-again-trial', () => again]]);
    // Its switch is here and in the settings: one and the same.
    const improving = (): string | null | undefined => document.querySelector('.panel .g-next .switch')?.getAttribute('aria-checked');
    const inSettings = async (press: boolean): Promise<string | null | undefined> => {
      openSettings('memory', 'grow');
      await until(() => present('.is-settings [data-row="grow"] .switch'), 5000);
      await pause(200);
      const was = document.querySelector('.is-settings [data-row="grow"] .switch')?.getAttribute('aria-checked');
      if (press) {
        click('.is-settings [data-row="grow"] .switch');
        await until(() => document.querySelector('.is-settings [data-row="grow"] .switch')?.getAttribute('aria-checked') !== was, 5000);
      }
      return was;
    };
    click('.panel .g-next .switch');
    await until(() => improving() === 'false' && text('.g-next').includes('已关闭'), 5000);
    const [here, there] = [improving(), await inSettings(true)];
    await ways();
    const on = await until(() => improving() === 'true' && !text('.g-next').includes('已关闭'), 5000);
    click('.panel .g-next .switch');
    await until(() => improving() === 'false' && text('.g-next').includes('已关闭'), 5000);
    document.querySelector('.g-next')?.scrollIntoView({ block: 'center' });
    await step('growth-paused', [['growth-paused-said', () => here === 'false' && there === 'false' && on && text('.g-next').includes('已关闭')], ['ways-aligned', () => aligned('.panel')]]);

    // Light, then narrow.
    setPrefs({ theme: 'light' });
    await until(() => matchMedia('(prefers-color-scheme: light)').matches, 5000);
    await step('growth-ways-light', [['growth-light-on', () => matchMedia('(prefers-color-scheme: light)').matches]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await line();
    await open(stepOf('seed', '验证后未保留，已改回'));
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
    await backTo(() => text('.g-line').includes('kept after its trial'), 'Earlier entries');
    await step('growth-english', [['growth-english-line', () => text('.g-line').includes('kept after its trial')]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    if (getState().panels[getState().active]?.tool !== 'memory') actions.togglePanel('memory');
    await until(() => present('.panel [data-section="ways"]'), 5000);
    document.querySelector<HTMLElement>('.panel [data-section="ways"]')?.click();
    await until(() => present('.g-ways'), 5000);
    document.querySelector('.sectioned-page')?.scrollTo({ top: 0 });
    await step('growth-english-ways', [['growth-narrow-fits', fits], ['ways-aligned', () => aligned('.panel')]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    setPrefs({ language: 'zh' });

    // One line of it, changed where it stands, taken out, put back, and one added: the file each time as it is told. A
    // trial runs: that it ends by this is said before, and after.
    await ways();
    await until(() => present('.g-trial'), 5000);
    const seed = async (): Promise<string> => {
      const answer = await actions.ask({ kind: 'growth' });
      return 'growth' in answer ? answer.growth.seed.text : '';
    };
    const wayOf = (words: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>('.way')].find((one) => (one.textContent ?? '').includes(words));
    const enter = (): void => void document.querySelector('.panel .mem-edit textarea')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const actOf = (words: string, act: string): void => wayOf(words)?.querySelector<HTMLElement>(`[data-act="${act}"]`)?.click();
    const whole = await seed();
    const [above, listed] = [text('.g-trial .g-what'), text('.way-list')];
    actOf('修改 3 个以上文件前', 'edit');
    await until(() => present('.way .mem-edit textarea'), 3000);
    await step('growth-way-writing', [
      ['way-writing', () => document.activeElement?.matches('.way .mem-edit textarea') === true && (document.activeElement as HTMLTextAreaElement).value.startsWith('修改 3 个以上文件前') && text('.way .mem-foot').includes('保存后验证结束')],
      ['way-trial', () => above.includes('回答的第一句是结论') && !listed.includes('回答的第一句是结论')],
      ['ways-aligned', () => aligned('.panel')],
    ]);
    press('Escape');
    await until(() => !present('.way .mem-edit'), 3000);
    const kept = present('.panel') && (await seed()) === whole;
    actOf('修改 3 个以上文件前', 'out');
    await until(() => present('.confirm'), 3000);
    await step('growth-way-asked', [['way-asked', () => kept && text('.confirm').includes('删除后验证结束') && present('.g-trial')]]);
    click('.confirm [data-act="yes"]');
    await until(() => present('.way.gone'), 5000);
    const without = await seed();
    await step('growth-way-out', [['way-out', () => !without.includes('修改 3 个以上文件前') && (document.activeElement as HTMLElement | null)?.dataset['act'] === 'back' && text('.way.gone').includes('修改 3 个以上文件前')], ['ways-aligned', () => aligned('.panel')]]);
    document.querySelector('.panel [data-ended]')?.scrollIntoView({ block: 'center' });
    await step('growth-way-ended', [['way-ended', () => !present('.g-trial') && /上次验证.*回答的第一句是结论.*验证到第 \d+ 轮时手动修改/.test(text('[data-ended="person"]')) && without.includes('回答的第一句是结论')], ['ways-aligned', () => aligned('.panel')]]);
    actOf('修改 3 个以上文件前', 'back');
    await until(() => !present('.way.gone'), 5000);
    const once = await seed();
    actOf('修改 3 个以上文件前', 'edit');
    await until(() => present('.way .mem-edit textarea'), 3000);
    const silent = text('.way .mem-foot').includes('验证');
    setField('.way .mem-edit textarea', '修改 5 个以上文件前，先列出文件');
    enter();
    await until(() => wayOf('修改 5 个以上文件前')?.querySelector('[data-act="back"]') != null, 5000);
    const changed = await seed();
    await step('growth-way-changed', [
      ['way-changed', () => !silent && changed.includes('- 修改 5 个以上文件前，先列出文件') && changed.split('\n').length === whole.split('\n').length && text('.way-was').includes('原为「修改 3 个以上文件前')],
      ['ways-aligned', () => aligned('.panel')],
    ]);
    actOf('修改 5 个以上文件前', 'back');
    await until(() => wayOf('修改 3 个以上文件前')?.querySelector('[data-act="edit"]') != null && !present('.way-was'), 5000);
    const twice = await seed();
    click('.panel [data-act="add"]');
    await until(() => present('.panel .mem-edit textarea'), 3000);
    setField('.panel .mem-edit textarea', '改接口前先看调用方');
    enter();
    await until(() => wayOf('改接口前先看调用方') !== undefined && !present('.panel .mem-edit'), 5000);
    const longer = await seed();
    await step('growth-way-back', [
      ['way-back', () => once === whole && twice === whole],
      ['way-added', () => longer.trimEnd().endsWith('\n- 改接口前先看调用方')],
    ]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // The person's words open where they were said.
    await line();
    const saidIn = (): HTMLButtonElement | null | undefined => stepOf('note', '回答时先说结论')?.querySelector<HTMLButtonElement>('.g-said');
    await backTo(() => saidIn() != null);
    const found = saidIn() != null;
    if (!found) console.warn(`growth: the words to press are in none of the ${String(steps().length)} changes, the last of which is: ${steps().at(-1)?.textContent ?? 'none'}`);
    saidIn()?.click();
    const opened = found && (await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined, 8000));
    press('Escape');
    await step('growth-said-opens', [['growth-said-there', () => found], ['growth-session-open', () => opened]]);
    await actions.newSession(getState().projects[0] ?? '');
  },
};
