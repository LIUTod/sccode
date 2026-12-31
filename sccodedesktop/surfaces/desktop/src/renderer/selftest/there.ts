/**
 * One area of the self-test: a project that lies on a server, from the choice of its folder to what is taken back. The
 * server is made up (`surfaces/service/scripts/servers.ts`): a folder of this computer behind a program that stands for
 * ssh and connects to nothing.
 */

import { bridge } from '../bridge.ts';
import { deed, pages } from '../pages.ts';
import { closeSmallWindow } from '../panels.tsx';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { lookAtUndo, setView } from '../review.ts';
import { serverActions, servers } from '../servers.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { hang, painted } from './hang.ts';
import { pause, present, press, running, setField, sizeTo, until, type AreaWalk } from './kit.ts';

const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => find(selector)?.textContent ?? '';
const click = (selector: string): void => find(selector)?.click();
const row = (name: string): HTMLElement | null => find(`.fc-row[data-folder="${name}"]`);
const path = (): string => find<HTMLInputElement>('.fc-path input')?.value ?? '';
/** Nothing in the chooser goes over its edge, and it is within the window. */
const fits = (): boolean => {
  const edge = find('.far-choose')?.getBoundingClientRect();
  if (edge === undefined || edge.left < 0 || edge.top < 0 || edge.right > window.innerWidth || edge.bottom > window.innerHeight) return false;
  return all('.far-choose :is(input, button, b, small, p, span)').every((its) => ((at) => at.width === 0 || (at.left >= edge.left && at.right <= edge.right + 1))(its.getBoundingClientRect()));
};
const menuItem = async (id: string): Promise<void> => {
  await until(() => present(`[role="menu"] [data-item="${id}"]`), 3000);
  click(`[role="menu"] [data-item="${id}"]`);
};
const chooser = async (): Promise<boolean> => {
  click('.titlebar [data-tool="projects"]');
  await menuItem('open-there');
  return until(() => present('.far-choose'), 3000);
};
const into = async (name: string): Promise<boolean> => {
  row(name)?.click();
  return until(() => path().endsWith(`/${name}`), 5000);
};
const said = async (words: string): Promise<boolean> => {
  await actions.send(words);
  await until(running, 10_000);
  return until(() => questionsIn(getState(), getState().active).length > 0 || !running(), 30_000);
};

export const walk: AreaWalk = {
  titles: {
    'there-none': '工作台的「服务器上的文件夹」：還沒有服務器', 'none-add': '可以添加服務器', 'choose-fits': '內容不超出窗口',
    'there-home': '接入後打開：帳戶的主目錄，左邊是服務器和常用位置', 'home-listed': '列著文件夾，倉庫有標記', 'home-focus': '焦點在路徑框',
    'there-missing': '輸入不存在的路徑：寫明原因，原來的文件夾還在', 'missing-said': '寫著文件夾不存在',
    'there-new': '新建文件夾：建好後就在其中', 'new-inside': '路徑是新的文件夾', 'new-back': '回到上一級時停在它上面',
    'there-inside': '倉庫中的子文件夾：寫明在哪個倉庫中', 'inside-said': '寫著所在的倉庫',
    'there-wall': '壁紙', 'there-light': '淺色、英文', 'there-narrow': '480 寬',
    'there-session': '選定後開了新會話，標題欄寫著項目在哪台服務器', 'session-there': '項目在 web-3 上', 'session-named': '標題欄有服務器的名字',
    'there-worked': '讀、改、新建、運行命令：在服務器上，沒有詢問', 'there-unasked': '沒有請求批准',
    'there-page': '回答裡的 localhost 鏈接：在會話的瀏覽器中打開服務器上的頁面', 'page-listed': '打開了一頁，地址是 localhost:3000', 'page-shown': '標題是服務器上那一頁的',
    'there-files': '「文件」：服務器上的文件夾', 'files-listed': '列著新建的文件',
    'there-changes': '「改动」：未提交的兩個文件', 'changes-listed': '兩個文件都列著',
    'there-old': '服務器的 git 太舊：列著未提交的文件，不能提交', 'changes-old': '寫著原因和重试', 'old-again': 'git 更新後，按重试可以提交',
    'there-asked': '影響整台服務器的命令：先詢問', 'asked-first': '寫明在 web-3 上運行命令',
    'there-undone': '回退之後：服務器上的文件回到原樣', 'undone-back': '文件是原來的內容，新建的不在了', 'undone-count': '標題欄不再寫未提交',
    'there-away': '連不上：「文件」寫明原因，可以重試', 'away-said': '寫著原因和重試', 'away-named': '輸入框下的服務器也寫著原因', 'there-away-menu': '點開它', 'away-mends': '第一項是重新連接', 'away-stays': '項目所在的那台不能斷開，沒有這一項', 'away-back': '恢復後按重試就列出來',
    'there-chosen': '再改一次：在「改动」中選好要提交的文件', 'chosen-ready': '可以提交全部', 'chosen-one-line': '內容不超出邊緣',
    'there-committed': '在服務器上提交', 'committed-said': '寫著提交說明，可以推送 1 個',
    'there-pushed': '從服務器推送到它的遠端', 'pushed-level': '與遠端一致',
    'there-branches': '標題欄的分支：在服務器上新建', 'branches-listed': '列著服務器上的分支', 'branches-new': '可以新建',
    'there-branched': '切換之後：標題欄寫著新的分支', 'branched-said': '分支是 fix/page-size',
    'there-projects': '項目窗：在列表中，路徑前是服務器的名字', 'projects-named': '寫著 web-3',
  },
  async run({ step }) {
    // No project lies on a server of Windows yet, and none can be made up there.
    if (bridge.platform === 'win32') return;
    const was = [window.innerWidth, window.innerHeight] as const;
    // One of its own: another area's may be at work, and what is said in that waits.
    await actions.newSession(bridge.selftestProject);
    const before = getState().active;
    const world = (changed: object): Promise<unknown> => actions.send(`servers: ${JSON.stringify(changed)}`, [], before);
    await sizeTo(1280, 860);

    // ---------- its folder is chosen
    for (const { name } of servers.get().list) serverActions.act(name, 'remove');
    await until(() => servers.get().list.length === 0, 8000);
    actions.activate(BENCH);
    await until(() => present('[data-act="open-there"]'), 5000);
    click('[data-act="open-there"]');
    await until(() => present('.fc-none'), 3000);
    await step('there-none', [['none-add', () => present('.fc-none [data-act="add-server"]')], ['choose-fits', fits]]);
    press('Escape');
    await until(() => !present('.far-choose'), 3000);
    await serverActions.add('deploy@web-3.shop.test');
    await until(() => servers.get().list.length === 1 && servers.get().list[0]!.state === 'ok', 12_000);
    actions.activate(before);
    await until(() => present('.titlebar [data-tool="projects"]'), 5000);
    await chooser();
    await until(() => row('shop') !== null, 12_000);
    const home = path();
    await step('there-home', [['home-listed', () => row('blog') !== null && row('shop')?.querySelector('small svg') !== null && row('blog')?.querySelector('small') === null], ['home-focus', () => document.activeElement === find('.fc-path input')], ['choose-fits', fits]]);
    setField('.fc-path input', `${home}/shoop`);
    await pause(60);
    find<HTMLFormElement>('.fc-path')?.requestSubmit();
    await until(() => present('.fc-not'), 5000);
    await step('there-missing', [['missing-said', () => text('.fc-not').startsWith('文件夹不存在') && row('shop') !== null], ['choose-fits', fits]]);
    click('.fc-path [data-act="new-folder"]');
    await until(() => present('.fc-new input'), 2000);
    setField('.fc-new input', 'drafts');
    await pause(60);
    find<HTMLFormElement>('.fc-new')?.requestSubmit();
    const made = await until(() => path() === `${home}/drafts`, 5000);
    await step('there-new', [['new-inside', () => made && !present('.fc-not') && !present('.fc-new')]]);
    click('.fc-path [data-act="up"]');
    await until(() => row('drafts') !== null, 5000);
    const stands = row('drafts')?.tabIndex === 0;
    await into('shop');
    await into('src');
    await step('there-inside', [['new-back', () => stands], ['inside-said', () => text('.fc-taken small') === `位于 Git 仓库 ${home}/shop 中`], ['choose-fits', fits]]);
    click('.fc-path [data-act="up"]');
    await until(() => row('src') !== null, 5000);
    await hang(painted('dusk'));
    await step('there-wall', [['choose-fits', fits]]);
    setPrefs({ theme: 'light', language: 'en', back: NO_BACKING });
    await pause(400);
    await step('there-light', [['choose-fits', fits]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    press('Escape');
    await sizeTo(480, 720);
    await chooser();
    await until(() => row('shop') !== null, 8000);
    await step('there-narrow', [['choose-fits', fits]]);
    press('Escape');
    await sizeTo(1280, 860);
    await chooser();
    await until(() => row('shop') !== null, 8000);
    await into('shop');
    click('.fc-foot [data-act="take"]');
    await until(() => getState().active !== before && !present('.far-choose') && getState().sessions[getState().active] !== undefined, 10_000);
    const mine = getState().active;
    const project = getState().sessions[mine]?.project ?? '';
    await until(() => text('.titlebar .where').includes('main'), 8000);
    await step('there-session', [['session-there', () => /[\\/]far[\\/]web-3\./.test(project)], ['session-named', () => text('.titlebar .where').includes('web-3')]]);

    // ---------- worked in
    await actions.choose('mode', 'ask');
    await said('订单列表每页改为 20 条');
    const unasked = questionsIn(getState(), mine).length === 0;
    await step('there-worked', [['there-unasked', () => unasked]]);
    const link = (): HTMLElement | undefined => all('.main a.outward').find((its) => (its.textContent ?? '').includes('localhost:3000'));
    await until(() => link() !== undefined, 8000);
    link()?.click();
    await until(() => (pages.get().views[mine]?.pages ?? []).some(({ title }) => title === '订单'), 20_000);
    await step('there-page', [['page-listed', () => present('.panel.is-browser') && (pages.get().views[mine]?.pages ?? []).some(({ url }) => url === 'http://localhost:3000/')], ['page-shown', () => text('.panel .ttabs').includes('订单')]]);
    for (const { page } of pages.get().views[mine]?.pages ?? []) await deed(mine, { what: 'close', page });
    actions.showTool(mine, 'files');
    await until(() => all('.fs-tree .tree-row').length > 2, 8000);
    all('.fs-tree .tree-row').find((its) => its.querySelector('.nm')?.textContent === 'src')?.click();
    await until(() => text('.fs-tree').includes('limits.js'), 8000);
    await step('there-files', [['files-listed', () => text('.fs-tree').includes('limits.js')]]);
    actions.showTool(mine, 'changes');
    await until(() => text('.panel').includes('orders.js') && text('.panel').includes('limits.js'), 8000);
    await step('there-changes', [['changes-listed', () => text('.panel').includes('orders.js') && text('.panel').includes('limits.js')]]);
    setView(mine, { scope: 'head' });
    await until(() => present('.git-part [data-act="again"]'), 8000);
    await step('there-old', [['changes-old', () => /git 版本为 1\.8\.3\.1/.test(text('.git-part')) && !present('.panel [data-act="commit"]')]]);
    closeSmallWindow();
    await world({ 'web-3.shop.test': { system: 'Debian 12', at: '203.0.113.33', own: '10.0.4.33' } });
    actions.showTool(mine, 'changes');
    await until(() => present('.git-part [data-act="again"]'), 8000);
    click('.git-part [data-act="again"]');
    const again = await until(() => present('.panel [data-act="commit"]'), 10_000);
    closeSmallWindow();
    await said('重启 nginx');
    await step('there-asked', [['old-again', () => again], ['asked-first', () => questionsIn(getState(), mine).length === 1 && text('.capsule .ask').includes('web-3')]]);
    for (const { question } of questionsIn(getState(), mine)) actions.answer(question, false);
    await until(() => !running(), 10_000);

    // ---------- out of reach, and back
    actions.showTool(mine, 'files');
    await until(() => present('.fs-tree'), 3000);
    await world({ 'web-3.shop.test': { down: 'ssh: connect to host web-3.shop.test port 22: Operation timed out' } });
    await until(() => servers.get().list[0]!.state !== 'ok', 15_000);
    await pause(400);
    window.dispatchEvent(new Event('focus'));
    await until(() => present('.fs-unread'), 12_000);
    await step('there-away', [['away-said', () => /超时|无法连接/.test(text('.fs-unread')) && present('.fs-unread [data-act="again"]')], ['away-named', () => /^web-3.*(超时|无法连接|没有响应)/.test(text('.pick.server'))]]);
    click('.pick.server');
    await until(() => present('.menu [data-item="retry"]'), 2000);
    await step('there-away-menu', [['away-mends', () => all('.menu [data-item]')[0]?.dataset['item'] === 'retry'], ['away-stays', () => !present('.menu [data-item^="leave:"]')]]);
    press('Escape');
    await until(() => !present('.menu'), 2000);
    await world({ 'web-3.shop.test': { system: 'Debian 12', at: '203.0.113.33', own: '10.0.4.33' } });
    await until(() => servers.get().list[0]!.state === 'ok', 15_000);
    click('.fs-unread [data-act="again"]');
    const listed = await until(() => all('.fs-tree .tree-row').length > 2, 8000);
    closeSmallWindow();

    // ---------- taken back
    lookAtUndo(mine, 0);
    await until(() => present('.undo-preview .btn.primary, .undo-preview .btn.danger'), 8000);
    await pause(700);
    click('.undo-preview .btn.primary, .undo-preview .btn.danger');
    await until(() => (getState().sessions[mine]?.lines ?? []).some(({ kind }) => kind === 'undo'), 12_000);
    actions.showTool(mine, 'changes');
    await until(() => /没有未提交|暂无文件改动/.test(text('.panel')), 8000);
    // How many are not committed is asked of the server once the undoing is there.
    const from = performance.now();
    await until(() => !text('.titlebar .where').includes('未提交'), 8000);
    console.warn(`there-undone: the title said so after ${String(Math.round(performance.now() - from))} ms`);
    await step('there-undone', [['away-back', () => listed], ['undone-back', () => !text('.panel').includes('limits.js')], ['undone-count', () => !text('.titlebar .where').includes('未提交')]]);
    closeSmallWindow();

    // ---------- committed, pushed, on another branch: all of it there
    await said('订单列表每页改为 20 条');
    setView(mine, { scope: 'head' });
    actions.showTool(mine, 'changes');
    const box = '.panel [data-act="commit"]';
    await until(() => present(box) && text('.panel').includes('limits.js'), 12_000);
    setField('.commit-words textarea', '订单列表每页 20 条');
    await until(() => find<HTMLButtonElement>(box)?.disabled === false, 5000);
    await step('there-chosen', [['chosen-ready', () => text(box) === '提交全部'], ['chosen-one-line', () => all('.panel-body, .git-part, .commit-words').every((its) => its.scrollWidth <= its.clientWidth + 1)]]);
    click(box);
    await until(() => find<HTMLButtonElement>('.panel [data-act="push"]')?.disabled === false, 20_000);
    await step('there-committed', [['committed-said', () => text('.panel').includes('订单列表每页 20 条') && text('.panel [data-act="push"]').includes('1')]]);
    click('.panel [data-act="push"]');
    await until(() => text('.panel').includes('与远端一致'), 20_000);
    await step('there-pushed', [['pushed-level', () => text('.panel').includes('与远端一致') && !present('.git-ended.failed')]]);
    closeSmallWindow();
    click('.where [data-act="branches"]');
    await until(() => present('.branch-menu [data-value="main"]'), 10_000);
    const listing = present('.branch-menu [data-value="main"][aria-selected="true"]');
    setField('.branch-menu input', 'fix/page-size');
    await until(() => present('.branch-menu .choice.new'), 3000);
    await step('there-branches', [['branches-listed', () => listing], ['branches-new', () => text('.branch-menu .choice.new').includes('fix/page-size')]]);
    click('.branch-menu .choice.new');
    // The menu stands within the title's own: its words are not the title's.
    const branch = '.where [data-act="branches"]';
    await until(() => !present('.branch-menu') && text(branch).includes('fix/page-size'), 15_000);
    await step('there-branched', [['branched-said', () => !present('.branch-menu') && text(branch).includes('fix/page-size')]]);

    actions.showTool(mine, 'projects');
    await until(() => present('.panel .projects'), 5000);
    await step('there-projects', [['projects-named', () => text('.panel .projects').includes('web-3')]]);
    closeSmallWindow();
    for (const { name } of servers.get().list) serverActions.act(name, 'remove');
    await sizeTo(...was);
    actions.activate(before);
  },
};
