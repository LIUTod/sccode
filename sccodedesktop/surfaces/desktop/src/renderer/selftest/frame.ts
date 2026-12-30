/** The frame's and the input's walk: the workbench on the input's axis, the tools' order, the readings, the two menus, naming files with @, a narrow window. */

import { bench } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { restore } from '../sessionacts.ts';
import { changeConnections } from '../settings/models.tsx';
import { actions, BENCH, getState, modelIn } from '../store.ts';
import { counters, keepNumbers, spentBetween } from './smooth.ts';
import { aligned } from './aligned.ts';
import { approveAll, box, keyIn, pause, present, press, running, sizeTo, typeIn, until, whole as reached, type AreaWalk } from './kit.ts';
import { plain } from './sight.ts';

const words = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const all = <E extends HTMLElement>(selector: string): readonly E[] => [...document.querySelectorAll<E>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const edges = (selector: string): string => {
  const at = document.querySelector(selector)?.getBoundingClientRect();
  return at === undefined ? '' : `${String(Math.round(at.left))}–${String(Math.round(at.right))}`;
};
/** What a part of the page does in so many ms: how often it was changed but for the instruments, which read the computer every two seconds; how often those were; and what the whole renderer spent. */
async function costOf(selector: string, ms: number): Promise<{ readonly changes: number; readonly instruments: number; readonly layouts: number; readonly script: number }> {
  let changes = 0;
  let instruments = 0;
  const seen = new MutationObserver((records) => {
    const others = records.filter(({ target }) => (target instanceof Element ? target : target.parentElement)?.closest('.gg-box') == null).length;
    changes += others;
    if (others < records.length) instruments += 1;
  });
  seen.observe(document.querySelector(selector)!, { subtree: true, childList: true, characterData: true, attributes: true });
  const before = await counters();
  await pause(ms);
  const { layouts = 0, script = 0 } = spentBetween(before, await counters());
  seen.disconnect();
  return { changes, instruments, layouts, script };
}
/** Nothing reaches out of the window sideways. */
const fits = (selector: string): boolean => all(selector).every((one) => one.getBoundingClientRect().right <= window.innerWidth + 0.5 && one.getBoundingClientRect().left >= -0.5);

export const walk: AreaWalk = {
  titles: {
    'frame-bench': '工作台：項目和它的會話，沒有工具行，底部一行', 'frame-bench-axis': '台子和下面的盒子左右邊在一條線上', 'frame-bench-row': '沒有工具行', 'frame-bench-lined': '沒有差一點點沒對上的', 'frame-bench-wide': '寬窗口', 'frame-bench-columns': '三欄，沒有空著的一欄', 'frame-bench-input': '會話的輸入框收著，只留底部那一行的位置', 'frame-bench-project': '第一個項目展開著，寫著分支，有「新会话」',
    'frame-session': '新會話：六個工具，占位字寫明 / 和 @', 'frame-tools': '改动、回退、成员、浏览器、终端、文件，順序照圖紙', 'frame-hint-keys': '兩個鍵帽', 'frame-input-edge': '輸入框的邊畫在它的底上面，沒有被蓋住', 'frame-gutter': '標籤和工具從同一條線開始',
    'frame-mode': '權限：三行，每行一句後果', 'frame-mode-rows': '三行，選中的一行有勾', 'frame-mode-line': '每句一行寫完', 'frame-mode-word': '按鈕寫「权限 默认」', 'frame-mode-left': '和輸入框左邊對齊',
    'frame-model': '模型：提供方、思考強度、從目錄添加', 'frame-model-rows': '每個模型寫著提供方', 'frame-model-right': '和輸入框右邊對齊', 'frame-model-add': '最後一行是從目錄添加模型',
    'frame-at': '打 @：文件、會話、筆記', 'frame-at-files': '列出項目裡的文件', 'frame-at-narrow': '接著打字：按名字篩選', 'frame-at-narrowed': '第一個就是要找的文件',
    'frame-at-put': '放進去：在字裡是一個標記', 'frame-at-mark': '標記正好在路徑下面', 'frame-at-back': '退格把整個標記一起刪掉', 'frame-at-gone': '標記和路徑都沒有了',
    'frame-at-sent': '發出去：氣泡裡也看得出引用', 'frame-at-said': '氣泡裡有標記',
    'budget-plain': '每塊有名字，一眼看得完', 'budget-in': '沒有超出窗口',
    'frame-usage': '上下文和預算：液面、五類、響應、預算都在眼前', 'usage-kinds': '五類，每類一行', 'usage-whole': '各類加起來是全部', 'usage-mark': '標出 80%', 'usage-width': '小窗寬 480，對話旁邊不夠寬時讓給對話', 'frame-usage-all': '讀數選「詳細」', 'usage-all': '首字延遲、速度、緩存在液面前面',
    'frame-balance': '換到會報餘額的服務：緩存後面多一格餘額', 'balance-cny': '人民幣寫 ¥，沒有錢的美元一筆不寫', 'frame-balance-zh': '寬窗口，中文', 'frame-balance-en': '寬窗口，英文', 'frame-balance-zh-budget': '再加上預算，中文', 'frame-balance-en-budget': '再加上預算，英文', 'balance-fits': '844 到 1304 寬都沒有超出工具行', 'frame-balance-other': '換到另一家', 'balance-dropped': '上一家的數先撤下', 'balance-usd': '美元寫 $', 'frame-balance-none': '換回不報餘額的服務', 'balance-none': '這一格沒有了',
    'frame-name-least': '60 個字的模型名字，480 寬', 'name-end': '從中間縮短，結尾完整，指著它有全名', 'frame-name-whole': '同一個名字，1200 寬', 'name-whole': '名字完整，別的字也都在', 'name-fits': '480 到 1200 寬，中文和英文，都沒有超出輸入框，別的字先讓', 'frame-name-short': '換回短的名字', 'name-words': '「权限」「思考」都回來',
    'frame-readings': '一輪之後：工具行右端是上下文的液面和百分比', 'frame-context': '只有液面和百分比，輸入框旁不再寫一次', 'frame-never-faint': '回退點、瀏覽器、終端、文件不變淡',
    'frame-notices': '頁頂的提示：完成的一閃而過，沒做成的留著', 'notice-done': '完成：綠點加一句', 'notice-failed': '沒做成：哪件事、為什麼，詳情是原話', 'notice-whole': '程序自己的原因已說全，沒有英文的詳情', 'frame-missed': '錯過的定時任務合成一條', 'notice-closed': '錯誤關掉後不再出現', 'missed-one': '一條裡三項，各有原因',
    'frame-bench-rest': '別的會話在寫、以及什麼都沒發生時的工作台', 'bench-rest-behind': '別的會話出字時，工作台只有它的時間在走', 'bench-rest-still': '閒著兩秒：沒有改動，沒有排版，腳本不到 40 毫秒', 'frame-narrow': '520 寬：按鈕欄收成一顆，六個工具圖標在上字在下', 'frame-narrow-fits': '工具都在窗口裡', 'frame-narrow-rail': '按鈕欄收起', 'frame-narrow-row': '那一顆和標籤、「+」在一條中線上', 'frame-least': '400 寬：六個工具和上下文的液面都在', 'frame-least-english': '同樣寬，英文，淺色',
    'frame-narrow-menu': '點開是全局菜單', 'frame-narrow-rows': '八項，模型和設置前有一條線', 'frame-narrow-shut': '菜單收起之後', 'frame-narrow-closed': 'Esc 收起菜單',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    actions.activate(BENCH);
    await until(() => present('.bench') && all('.b-proj').some((one) => (one.textContent ?? '').includes('main')), 5000);
    await step('frame-bench', [
      ['frame-bench-axis', () => edges('.st-box') !== '' && edges('.st-box') === edges('.b-below') && edges('.st-box') === edges('.b-box')],
      ['frame-bench-row', () => !present('.tools')],
      ['frame-bench-input', () => getComputedStyle(document.querySelector('.composer')!).visibility === 'hidden' && getComputedStyle(document.querySelector('.overview')!).paddingBottom === '88px' && document.querySelector('.bench-bar') !== null],
      ['frame-bench-project', () => all('.b-name')[0]?.getAttribute('aria-expanded') === 'true' && present('.b-proj [data-act="new"]') && all('.b-proj').some((one) => (one.textContent ?? '').includes('main'))],
      ['frame-bench-lined', () => aligned('.bench', ['“token”'])],
    ]);
    await sizeTo(1440, 900);
    await step('frame-bench-wide', [['frame-bench-columns', () => ((its) => new Set(its.map((one) => Math.round(one.left))).size === 3 && its.every((one) => one.width >= 256))(all('.bench .sec').map((one) => one.getBoundingClientRect()))], ['frame-bench-lined', () => aligned('.bench', ['“token”'])]]);
    await sizeTo(...was);

    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    const start = (selector: string): number => Math.round(document.querySelector(selector)?.getBoundingClientRect().left ?? -1);
    await step('frame-session', [
      ['frame-tools', () => all('.tools .tool:not(.meters, .jobs)').map((one) => one.dataset['tool']).join() === 'changes,turns,members,browser,terminal,files'],
      ['frame-hint-keys', () => all('.capsule .hint kbd').map((one) => one.textContent).join('') === '/@'],
      ['frame-input-edge', () => getComputedStyle(document.querySelector('.capsule')!, '::before').boxShadow.includes('inset') && !getComputedStyle(document.querySelector('.capsule')!).boxShadow.includes('inset')],
      ['frame-gutter', () => (document.querySelector('.tab-list')?.scrollLeft ?? 0) > 0 || start('.tab-list .tab') === start('.tools .tool')],
    ]);

    click('.pick.mode');
    await until(() => present('.pop.mode'), 3000);
    await step('frame-mode', [
      ['frame-mode-rows', () => all('.pop.mode .menu-row').length === 3 && all('.pop.mode .menu-row small').every((one) => one.textContent !== '') && all('.pop.mode [aria-checked="true"] svg').length === 2],
      ['frame-mode-line', () => all('.pop.mode .menu-row small').every((one) => one.getClientRects().length === 1 && one.offsetHeight < 24)],
      ['frame-mode-word', () => words('.pick.mode') === '权限默认'],
      ['frame-mode-left', () => start('.pop.mode') === start('.capsule')],
    ]);
    click('.pick.mode');
    click('.pick.model');
    await until(() => present('.pop.model'), 3000);
    await step('frame-model', [
      ['frame-model-rows', () => all('.pop.model .menu-list .where-from').length >= 1 && all('.pop.model .menu-list .where-from').every((one) => one.textContent !== '')],
      ['frame-model-right', () => Math.abs((document.querySelector('.pop.model')?.getBoundingClientRect().right ?? 0) - (document.querySelector('.capsule')?.getBoundingClientRect().right ?? 9)) < 1],
      ['frame-model-add', () => present('.pop.model > .menu-row:last-child')],
    ]);
    click('.pick.model');
    await until(() => !present('.pop'), 3000);

    typeIn('@');
    await until(() => all('.fn.mention .fn-item').length > 2, 5000);
    await step('frame-at', [['frame-at-files', () => all('.fn.mention .fn-item').length > 2 && words('.fn.mention .fn-group').includes('project')]]);
    typeIn('对照 @read');
    await until(() => words('.fn.mention .fn-item.on').toLowerCase().includes('readme'), 3000);
    await step('frame-at-narrow', [['frame-at-narrowed', () => words('.fn.mention .fn-item.on small') === 'README.md']]);
    keyIn('Enter');
    await until(() => present('.mention-marks mark'), 3000);
    await step('frame-at-put', [['frame-at-mark', () => box()?.value === '对照 @README.md ' && words('.mention-marks mark') === '@README.md']]);
    const input = box();
    input?.setSelectionRange(13, 13);
    keyIn('Backspace');
    await step('frame-at-back', [['frame-at-gone', () => box()?.value === '对照  ' && !present('.mention-marks')]]);
    typeIn('对照 @read');
    await until(() => present('.fn.mention .fn-item.on'), 3000);
    keyIn('Enter');
    await until(() => present('.mention-marks mark'), 3000);
    keyIn('Enter');
    await until(running, 5000);
    const answered = until(() => !running(), 30_000);
    while (running()) {
      approveAll();
      await pause(200);
    }
    await answered;
    document.querySelector('.msg.person')?.scrollIntoView({ block: 'start' });
    await step('frame-at-sent', [['frame-at-said', () => words('.bubble .mentioned') === '@README.md']]);
    await step('frame-readings', [
      ['frame-context', () => /^\d+%$/.test(words('.tool.meters')) && present('.tool.meters .level-dot') && !present('.pick.context')],
      ['frame-never-faint', () => all('.tools .tool.idle').every((one) => ['changes', 'members'].includes(one.dataset['tool'] ?? ''))],
    ]);
    document.querySelector<HTMLButtonElement>('.tool.meters')?.click();
    await until(() => present('.ctx-kinds li:nth-child(5)'), 5000);
    await step('frame-usage', [
      ['budget-plain', () => plain('budget')],
      ['budget-in', () => reached('.panel')],
      ['usage-kinds', () => all('.ctx-kinds li').length === 5],
      ['usage-whole', () => Math.abs(all('.ctx-kind').reduce((sum, one) => sum + Number.parseFloat(one.dataset['share'] ?? ''), 0) - 100) <= 3],
      ['usage-mark', () => words('.level-said').includes('80%')],
      ['usage-width', () => Math.abs((document.querySelector<HTMLElement>('.panel')?.offsetWidth ?? 0) - Math.min(480, (document.querySelector<HTMLElement>('.stage')?.offsetWidth ?? 0) - 520)) <= 1],
    ]);
    [...document.querySelectorAll<HTMLElement>('.of-readings [role="radio"]')][1]?.click();
    await until(() => present('.tool.meters .m'), 2000);
    await step('frame-usage-all', [['usage-all', () => all('.tool.meters .m').length === 3 && present('.tool.meters .level-dot')]]);
    const here = getState().active;
    const usual = modelIn(getState(), here).name;
    const left = (): string => words('.tool.meters [data-m="balance"] b');
    for (const [name, baseUrl] of [['left-cny', 'https://api.deepseek.com/v1'], ['left-usd', 'https://todapi.work/v1']] as const) await changeConnections({ put: name, settings: { protocol: 'openai', model: 'large-2026', baseUrl, window: 128_000 }, key: 'sk-made-up', add: true });
    await actions.choose('model', 'left-cny', here);
    await until(() => left() !== '', 5000);
    await step('frame-balance', [
      ['balance-cny', () => left() === '¥110.00'],
    ]);
    const over: string[] = [];
    for (const budget of [undefined, 200_000]) {
      await actions.ask({ kind: 'budget', session: here, tokens: budget ?? null });
      for (const language of ['zh', 'en'] as const) {
        setPrefs({ language });
        for (const width of [844, 900, 962, 1000, 1062, 1084, 1140, 1164, 1204, 1304]) {
          await sizeTo(width);
          const row = document.querySelector('.tools')!;
          const room = row.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(row).paddingRight);
          const past = Math.round((document.querySelector('.tool.meters')?.getBoundingClientRect().right ?? Infinity) - room);
          if (past > 0) over.push(`${language} ${String(width)}${budget === undefined ? '' : ' with a budget'}: ${String(past)}`);
        }
        await step(`frame-balance-${language}${budget === undefined ? '' : '-budget'}`, [['balance-fits', () => over.length === 0]]);
      }
    }
    await actions.ask({ kind: 'budget', session: here, tokens: null });
    if (over.length > 0) console.warn(`the readings reach past their row: ${over.join(', ')}`);
    setPrefs({ language: 'zh' });
    await sizeTo(...was);
    await actions.choose('model', 'left-usd', here);
    const mixed = left() === '¥110.00';
    await until(() => left() !== '', 5000);
    await step('frame-balance-other', [['balance-dropped', () => !mixed], ['balance-usd', () => left() === '$12.34']]);
    await actions.choose('model', usual, here);
    await until(() => left() === '', 5000);
    await step('frame-balance-none', [['balance-none', () => !present('.tool.meters [data-m="balance"]') && all('.tool.meters .m').length === 3]]);
    // A name as long as one may be: whole while there is room, the words around it giving way first; then its end stays.
    const LONG = 'reasoner-large-context-instruct-2026-0528-thinking · Example';
    const one = (selector: string): HTMLElement | null => document.querySelector<HTMLElement>(`.pick.model ${selector}`);
    const shown = (selector: string): boolean => (one(selector)?.getClientRects().length ?? 0) > 0;
    const row = (): HTMLElement => document.querySelector<HTMLElement>('.controls')!;
    const apart: string[] = [];
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await changeConnections({ put: LONG, settings: { protocol: 'openai', model: 'vendor/reasoner', baseUrl: 'https://gateway.example.com/v1', window: 128_000 }, key: 'sk-made-up', add: true });
    await actions.choose('model', LONG, here);
    typeIn('x');
    for (const language of ['en', 'zh'] as const) {
      setPrefs({ language });
      for (const width of [480, 560, 640, 720, 800, 900, 1200]) {
        await sizeTo(width);
        const past = row().lastElementChild!.getBoundingClientRect().right - row().getBoundingClientRect().right;
        const cut = one('.head')!.scrollWidth > one('.head')!.clientWidth;
        // Shortened only with every other word gone; and nothing open between what is left of it and its end.
        const open = one('.tail')!.getBoundingClientRect().left - one('.head')!.getBoundingClientRect().right;
        if (past > 0.5 || open > 0.5 || (cut && (row().dataset['room'] !== '5' || shown('.dim') || shown('.whose') || one('.tail')!.scrollWidth > one('.tail')!.clientWidth))) apart.push(`${language} ${String(width)}: step ${row().dataset['room'] ?? '0'}, ${String(Math.round(past))} past`);
        if (language === 'zh' && width === 480) await step('frame-name-least', [['name-end', () => cut && words('.pick.model .tail') === '-thinking' && document.querySelector<HTMLElement>('.pick.model')!.title.includes(LONG)]]);
      }
    }
    if (apart.length > 0) console.warn(`the row under the input: ${apart.join('; ')}`);
    await step('frame-name-whole', [['name-whole', () => row().dataset['room'] === undefined && shown('.dim') && shown('.whose') && words('.pick.model .name') === LONG], ['name-fits', () => apart.length === 0]]);
    typeIn('');
    await actions.choose('model', usual, here);
    await sizeTo(...was);
    await step('frame-name-short', [['name-words', () => words('.pick.mode') === '权限默认' && shown('.dim') && row().dataset['room'] === undefined]]);
    for (const name of ['left-cny', 'left-usd', LONG]) await changeConnections({ remove: name });
    document.querySelector<HTMLButtonElement>('.tool.meters')?.click();
    await until(() => present('.of-readings'), 5000);
    [...document.querySelectorAll<HTMLElement>('.of-readings [role="radio"]')][0]?.click();
    await until(() => !present('.tool.meters .m'), 2000);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // A result goes by itself; what could not be done stays, with its cause; runs that were missed are one notice.
    actions.done('已复制路径');
    await until(() => present('.banner .dot.ok'), 2000);
    void restore('20200101T000000Z-0000');
    await until(() => present('.banner.card .dot.bad'), 5000);
    const whole = words('.banner-head .what') === '未能恢复会话：该会话已彻底删除' && !present('.banner-fold');
    click('.banner-head .icon:last-child');
    actions.fail('未能导出', "EACCES: permission denied, open '/tmp/export.md'");
    await until(() => present('.banner-fold'), 5000);
    click('.banner-fold');
    await until(() => present('.banner-raw'), 2000);
    await step('frame-notices', [
      ['notice-done', () => present('.banner:not(.card) .dot.ok')],
      ['notice-failed', () => words('.banner-head .what') === '未能导出：没有访问权限' && words('.banner-raw').includes('EACCES')],
      ['notice-whole', () => whole],
    ]);
    click('.banner-head .icon');
    const hours = (n: number): string => new Date(Date.now() - n * 3_600_000).toISOString();
    bench.set({ told: false, missed: [
      { schedule: 'a', project: '/tmp/docs', task: '夜间测试', at: hours(80), noted: hours(66), why: 'sccode was not running then', times: 1 },
      { schedule: 'b', project: '/tmp/docs', task: '周报草稿', at: hours(30), noted: hours(16), why: 'sccode was not running then', times: 1 },
      { schedule: 'c', project: '/tmp/docs', task: '同步文档', at: hours(14), noted: hours(0), why: 'the project /tmp/docs is not there', times: 1 },
    ] });
    await until(() => present('.banner-fold.only'), 3000);
    click('.banner-fold.only');
    await until(() => all('.banner-body .rows li').length === 3, 2000);
    await step('frame-missed', [
      ['notice-closed', () => !present('.banner .dot.bad')],
      ['missed-one', () => all('.banner.card').length === 1 && words('.banner-body').includes('项目文件夹 docs 不存在') && words('.banner-body').split('sccode 未运行，已超过 14 小时').length === 3],
    ]);
    click('.banner-head .icon');
    bench.set({ missed: [] });

    // The workbench while an answer is written in a session behind it, then while nothing happens: neither draws it again.
    await actions.newSession(bridge.selftestProject);
    await actions.send('load: answer 8 330');
    await until(running, 5000);
    const behind = getState().active;
    actions.activate(BENCH);
    await until(() => present(`.st-card[data-node="${behind}"][data-state="busy"], .st-box[data-of="${behind}"][data-state="running"]`), 8000);
    await pause(1500);
    const writing = await costOf('.bench', 2000);
    const wrote = getState().sessions[behind]?.running === true;
    actions.activate(behind);
    actions.stop();
    await until(() => !running(), 8000);
    actions.activate(BENCH);
    await pause(3500);
    const resting = await costOf('.bench', 2000);
    void keepNumbers('bench', { writing, resting });
    await step('frame-bench-rest', [
      // The whole page is laid out, so each time has its cause: a change, the instruments coming round, or the counting itself.
      ['bench-rest-behind', () => wrote && writing.changes <= 3 && writing.instruments <= 2 && writing.layouts <= writing.changes + writing.instruments + 1],
      ['bench-rest-still', () => resting.changes === 0 && resting.layouts <= 2 && resting.script <= 40],
    ]);
    actions.activate(behind);

    await sizeTo(520, 820);
    await step('frame-narrow', [
      ['frame-narrow-fits', () => all('.tools .tool').length >= 6 && fits('.tools .tool:not(.meters)')],
      ['frame-narrow-rail', () => !present('.rail') && present('.rail-menu .rail-btn')],
      ['frame-narrow-row', () => new Set(['.rail-menu .rail-btn > svg', '.tab.on', '.tab-add'].map((one) => document.querySelector(one)?.getBoundingClientRect()).map((its) => (its === undefined ? undefined : Math.round(its.top + its.bottom)))).size === 1],
    ]);
    await sizeTo(400, 820);
    await step('frame-least', [['frame-narrow-fits', () => all('.tools .tool').length >= 7 && fits('.tools .tool') && document.documentElement.scrollWidth <= window.innerWidth]]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => words('.tools [data-tool="turns"]').includes('Checkpoints'), 3000);
    await step('frame-least-english', [['frame-narrow-fits', () => fits('.tools .tool') && document.documentElement.scrollWidth <= window.innerWidth]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    await until(() => words('.tools [data-tool="turns"]').includes('回退'), 3000);
    await sizeTo(520, 820);
    click('.rail-menu .rail-btn');
    await until(() => present('.rail-pop'), 3000);
    await step('frame-narrow-menu', [['frame-narrow-rows', () => all('.rail-pop [role="menuitem"]').length === 8 && all('.rail-pop [role="menuitem"]').at(-2)?.previousElementSibling?.className === 'rail-sep']]);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => !present('.rail-pop'), 2000);
    await step('frame-narrow-shut', [['frame-narrow-closed', () => !present('.rail-pop')]]);
    await sizeTo(was[0], was[1]);
  },
};
