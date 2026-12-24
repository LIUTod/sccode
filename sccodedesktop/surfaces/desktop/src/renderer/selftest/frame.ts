/** The frame's and the input's walk: the workbench on the input's axis, the tools' order, the readings, the two menus, naming files with @, a narrow window. */

import { bench } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { restore } from '../sessionacts.ts';
import { actions, BENCH, getState } from '../store.ts';
import { counters, keepNumbers, spentBetween } from './smooth.ts';
import { approveAll, box, keyIn, pause, present, press, running, sizeTo, typeIn, until, whole as reached, type AreaWalk } from './kit.ts';
import { plain } from './sight.ts';

const words = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const all = <E extends HTMLElement>(selector: string): readonly E[] => [...document.querySelectorAll<E>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const edges = (selector: string): string => {
  const at = document.querySelector(selector)?.getBoundingClientRect();
  return at === undefined ? '' : `${String(Math.round(at.left))}–${String(Math.round(at.right))}`;
};
/** What a part of the page does in so many ms: how often it was changed, and what the whole renderer spent. */
async function costOf(selector: string, ms: number): Promise<{ readonly changes: number; readonly layouts: number; readonly script: number }> {
  let changes = 0;
  const seen = new MutationObserver((records) => void (changes += records.length));
  seen.observe(document.querySelector(selector)!, { subtree: true, childList: true, characterData: true, attributes: true });
  const before = await counters();
  await pause(ms);
  const { layouts = 0, script = 0 } = spentBetween(before, await counters());
  seen.disconnect();
  return { changes, layouts, script };
}
/** Nothing reaches out of the window sideways. */
const fits = (selector: string): boolean => all(selector).every((one) => one.getBoundingClientRect().right <= window.innerWidth + 0.5 && one.getBoundingClientRect().left >= -0.5);

export const walk: AreaWalk = {
  titles: {
    'frame-bench': '工作台：和輸入框同寬同軸，沒有工具行', 'frame-bench-axis': '工作台和輸入框的兩邊對齊', 'frame-bench-row': '沒有工具行', 'frame-bench-hint': '占位字寫明在新會話中執行，鍵畫成鍵帽',
    'frame-session': '新會話：六個工具，占位字寫明 / 和 @', 'frame-tools': '改动、回退点、成员、浏览器、终端、文件，順序照圖紙', 'frame-hint-keys': '兩個鍵帽', 'frame-gutter': '標籤和工具從同一條線開始',
    'frame-mode': '權限：三行，每行一句後果', 'frame-mode-rows': '三行，選中的一行有勾', 'frame-mode-line': '每句一行寫完', 'frame-mode-word': '按鈕寫「权限 默认」', 'frame-mode-left': '和輸入框左邊對齊',
    'frame-model': '模型：提供方、思考強度、從目錄添加', 'frame-model-rows': '每個模型寫著提供方', 'frame-model-right': '和輸入框右邊對齊', 'frame-model-add': '最後一行是從目錄添加模型',
    'frame-at': '打 @：文件、會話、筆記', 'frame-at-files': '列出項目裡的文件', 'frame-at-narrow': '接著打字：按名字篩選', 'frame-at-narrowed': '第一個就是要找的文件',
    'frame-at-put': '放進去：在字裡是一個標記', 'frame-at-mark': '標記正好在路徑下面', 'frame-at-back': '退格把整個標記一起刪掉', 'frame-at-gone': '標記和路徑都沒有了',
    'frame-at-sent': '發出去：氣泡裡也看得出引用', 'frame-at-said': '氣泡裡有標記',
    'frame-budget': '上下文和預算：這個會話的上限、上下文、響應', 'budget-plain': '每塊有名字，一眼看得完', 'budget-in': '沒有超出窗口',
    'frame-usage': '展開構成：五類，每類一行', 'usage-kinds': '表頭加五類', 'usage-whole': '各類加起來是全部', 'usage-mark': '標出 80%', 'usage-width': '小窗寬 480', 'frame-usage-all': '讀數選「詳細」', 'usage-all': '首字延遲、速度、緩存在圓環前面',
    'frame-readings': '一輪之後：工具行右端是上下文的圓環和百分比', 'frame-context': '只有圓環和百分比，輸入框旁不再寫一次', 'frame-never-faint': '回退點、瀏覽器、終端、文件不變淡',
    'frame-notices': '頁頂的提示：完成的一閃而過，沒做成的留著', 'notice-done': '完成：綠點加一句', 'notice-failed': '沒做成：哪件事、為什麼，詳情是原話', 'notice-whole': '程序自己的原因已說全，沒有英文的詳情', 'frame-missed': '錯過的定時任務合成一條', 'notice-closed': '錯誤關掉後不再出現', 'missed-one': '一條裡三項，各有原因',
    'frame-bench-rest': '別的會話在寫、以及什麼都沒發生時的工作台', 'bench-rest-behind': '別的會話出字時，工作台一處都沒有重畫', 'bench-rest-still': '閒著兩秒：沒有改動，沒有排版，腳本不到 40 毫秒', 'frame-narrow': '520 寬：按鈕欄收成一顆，六個工具圖標在上字在下', 'frame-narrow-fits': '工具都在窗口裡', 'frame-narrow-rail': '按鈕欄收起', 'frame-least': '400 寬：六個工具和上下文的圓環都在', 'frame-least-english': '同樣寬，英文，淺色',
    'frame-narrow-menu': '點開是全局菜單', 'frame-narrow-rows': '六項，設置前有一條線', 'frame-narrow-shut': '菜單收起之後', 'frame-narrow-closed': 'Esc 收起菜單',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    actions.activate(BENCH);
    await until(() => present('.bench'), 5000);
    await step('frame-bench', [
      ['frame-bench-axis', () => edges('.bench') !== '' && edges('.bench') === edges('.capsule')],
      ['frame-bench-row', () => !present('.tools')],
      ['frame-bench-hint', () => present('.capsule .hint') && all('.capsule .hint kbd').length === 2],
    ]);

    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    const start = (selector: string): number => Math.round(document.querySelector(selector)?.getBoundingClientRect().left ?? -1);
    await step('frame-session', [
      ['frame-tools', () => all('.tools .tool:not(.meters, .jobs)').map((one) => one.dataset['tool']).join() === 'changes,turns,members,browser,terminal,files'],
      ['frame-hint-keys', () => all('.capsule .hint kbd').map((one) => one.textContent).join('') === '/@'],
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
      ['frame-context', () => /^\d+%$/.test(words('.tool.meters')) && present('.tool.meters .share-ring') && !present('.pick.context')],
      ['frame-never-faint', () => all('.tools .tool.idle').every((one) => ['changes', 'members'].includes(one.dataset['tool'] ?? ''))],
    ]);
    document.querySelector<HTMLButtonElement>('.tool.meters')?.click();
    await until(() => present('.budget .part-more > button'), 5000);
    await step('frame-budget', [['budget-plain', () => plain('budget')], ['budget-in', () => reached('.panel')]]);
    document.querySelector<HTMLElement>('.budget .part-more > button')?.click();
    await until(() => present('.ctx-parts li:nth-child(6)'), 5000);
    const share = (at: number): number => Number.parseFloat(all('.ctx-parts .pc')[at]?.textContent ?? '');
    await step('frame-usage', [
      ['usage-kinds', () => all('.ctx-parts li').length === 6],
      ['usage-whole', () => Math.abs([1, 2, 3, 4, 5].reduce((sum, at) => sum + share(at), 0) - 100) <= 3],
      ['usage-mark', () => words('.tick-label').includes('80%')],
      ['usage-width', () => document.querySelector<HTMLElement>('.panel')?.offsetWidth === 480],
    ]);
    [...document.querySelectorAll<HTMLElement>('.readings-which [role="radio"]')][1]?.click();
    await until(() => present('.tool.meters .m'), 2000);
    await step('frame-usage-all', [['usage-all', () => all('.tool.meters .m').length === 3 && present('.tool.meters .share-ring')]]);
    [...document.querySelectorAll<HTMLElement>('.readings-which [role="radio"]')][0]?.click();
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
      { schedule: 'a', project: '/tmp/docs', task: '夜间测试', at: hours(80), why: 'sccode was not running then', times: 1 },
      { schedule: 'b', project: '/tmp/docs', task: '周报草稿', at: hours(30), why: 'sccode was not running then', times: 1 },
      { schedule: 'c', project: '/tmp/docs', task: '同步文档', at: hours(14), why: 'the project /tmp/docs is not there', times: 1 },
    ] });
    await until(() => present('.banner-fold.only'), 3000);
    click('.banner-fold.only');
    await until(() => all('.banner-body .rows li').length === 3, 2000);
    await step('frame-missed', [
      ['notice-closed', () => !present('.banner .dot.bad')],
      ['missed-one', () => all('.banner.card').length === 1 && words('.banner-body').includes('项目文件夹 docs 不存在')],
    ]);
    click('.banner-head .icon');
    bench.set({ missed: [] });

    // The workbench while an answer is written in a session behind it, then while nothing happens: neither draws it again.
    await actions.newSession(bridge.selftestProject);
    await actions.send('load: answer 8 330');
    await until(running, 5000);
    const behind = getState().active;
    actions.activate(BENCH);
    await until(() => present('[data-sec="work"]'), 8000);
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
      ['bench-rest-behind', () => wrote && writing.changes === 0 && writing.layouts <= 2],
      ['bench-rest-still', () => resting.changes === 0 && resting.layouts <= 2 && resting.script <= 40],
    ]);
    actions.activate(behind);

    await sizeTo(520, 820);
    await step('frame-narrow', [
      ['frame-narrow-fits', () => all('.tools .tool').length >= 6 && fits('.tools .tool:not(.meters)')],
      ['frame-narrow-rail', () => !present('.rail') && present('.rail-menu .rail-btn')],
    ]);
    await sizeTo(400, 820);
    await step('frame-least', [['frame-narrow-fits', () => all('.tools .tool').length >= 7 && fits('.tools .tool') && document.documentElement.scrollWidth <= window.innerWidth]]);
    setPrefs({ language: 'en', theme: 'light' });
    await until(() => words('.tools [data-tool="turns"]').includes('Checkpoints'), 3000);
    await step('frame-least-english', [['frame-narrow-fits', () => fits('.tools .tool') && document.documentElement.scrollWidth <= window.innerWidth]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    await until(() => words('.tools [data-tool="turns"]').includes('回退点'), 3000);
    await sizeTo(520, 820);
    click('.rail-menu .rail-btn');
    await until(() => present('.rail-pop'), 3000);
    await step('frame-narrow-menu', [['frame-narrow-rows', () => all('.rail-pop [role="menuitem"]').length === 6 && present('.rail-pop .rail-sep')]]);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => !present('.rail-pop'), 2000);
    await step('frame-narrow-shut', [['frame-narrow-closed', () => !present('.rail-pop')]]);
    await sizeTo(was[0], was[1]);
  },
};
