/**
 * One area of the self-test: the person's servers, from the first one added to many on the workbench. They are made up
 * (`surfaces/service/scripts/servers.ts`), over a program that stands for ssh and connects to nothing.
 */

import { bridge } from '../bridge.ts';
import { closeSmallWindow } from '../panels.tsx';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { serverActions, servers, type ServerView } from '../servers.ts';
import { bench } from '../bench.ts';
import { actions, BENCH, getState } from '../store.ts';
import { terminals, terms } from '../terminals.ts';
import { aligned } from './aligned.ts';
import { daylight, hang, painted } from './hang.ts';
import { approveAll, box, keyIn, numbered, pause, present, press, setField, sizeTo, typeIn, until, whole, type AreaWalk } from './kit.ts';

const find = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const text = (selector: string): string => find(selector)?.textContent ?? '';
const click = (selector: string): void => find(selector)?.click();
const one = (name: string): ServerView | undefined => servers.get().list.find((its) => its.name === name);
const row = (name: string): string => text(`.ext-list [data-server="${name}"] small`);
const page = (name: string): boolean => present(`.ext-one[data-of="${name}"]`);
const machines = (): string[] => all('.gg-machine').map((its) => its.textContent ?? '');
const own = (name: string): string => text(`.ext-list [data-server="${name}"] .ext-named i`);
/** One of a menu that is open. */
const choose = async (name: string): Promise<void> => {
  const its = (): HTMLElement | undefined => all('[role="menuitem"]').find((item) => (item.textContent ?? '').includes(name));
  await until(() => its() !== undefined, 3000);
  its()?.click();
};
const more = async (name: string): Promise<void> => {
  click('.panel [data-act="more"]');
  await choose(name);
};
/** Nothing in the page goes over its edge. */
const fits = (): boolean => {
  const edge = find('.panel .ext-page')?.getBoundingClientRect();
  const out = edge === undefined ? [] : all('.panel .ext-page :is(p, b, small, span, button, h4, li, input)').filter((its) => its.closest('pre, .sv-mark') === null && ((at) => at.width > 0 && (at.right > edge.right + 0.5 || at.left < edge.left - 0.5))(its.getBoundingClientRect()));
  if (out.length > 0) console.warn(`servers: goes over: ${out.map((its) => `${its.className || its.tagName} “${its.textContent ?? ''}”`).join('; ')}`);
  return out.length === 0 && whole('.panel');
};
const add = async (to: string): Promise<void> => {
  if (!present('.sv-add')) click('.panel-head [data-act="add"]');
  await until(() => present('.sv-add input[name="at"]'), 3000);
  setField('.sv-add input[name="at"]', to);
  await pause(60);
  click('.sv-add [data-act="go-at"]');
};
const open = async (name: string): Promise<void> => {
  if (!present('.panel .ext-list')) actions.togglePanel('servers');
  await until(() => present(`.ext-list [data-server="${name}"]`), 5000);
  click(`.ext-list [data-server="${name}"]`);
  await until(() => page(name), 3000);
};

export const walk: AreaWalk = {
  titles: {
    'servers-none-thin': '工作台，只有本機，365 寬、英文',
    'servers-none': '還沒有服務器：輸入框、本機 SSH 配置裡的兩台', 'none-known': '兩台都列著，有用戶、地址和端口', 'add-focus': '點「添加服务器」以後焦點在輸入框', 'page-fits': '內容不超出窗口的寬',
    'servers-unlisted': '本機 SSH 配置裡的一台按「移除」', 'unlist-goes': '那一行沒了，頂上說已移除',
    'servers-listed': '按頂上的「撤销」', 'unlist-back': '那一行回到原處',
    'servers-wrong': '地址寫錯：原因在輸入框下面', 'wrong-said': '寫著格式，輸入的還在',
    'servers-key-none': '粘貼帶 -i 的命令，那個文件不在', 'key-none-said': '寫著未找到密鑰文件，輸入的還在', 'servers-key': '選好密鑰文件', 'key-shown': '那一行寫著文件的位置，可以移除',
    'servers-print': '首次連接：指紋要人確認', 'print-shown': '連接過程停在指紋，寫著指紋本身', 'print-not-kept': '還沒有加進清單',
    'servers-added': '加進來了：讀數、最近 24 小時、服務和容器、記錄、巡檢', 'added-reads': '三項讀數和網絡都有', 'added-off': '巡檢沒有打開，超過閾值時只通知', 'added-ip': '標題和列表裡寫著連得到的 IP，內網地址在下面',
    'servers-address': '修改地址：用不了的寫明原因，輸入框還在', 'address-said': '寫著此服務器已添加，頂上沒有提示', 'address-kept': '改回原來的，IP 還在', 'key-kept': '寫著添加時選的密鑰文件',
    'servers-paused': '暫停監測', 'paused-said': '列表寫著已暫停監測，繼續後有讀數',
    'servers-projects': '項目：手動添加一個', 'projects-listed': '列在這一頁，列表裡名字後面有項目名', 'projects-removed': '移除後不再列著',
    'servers-port': '端口：把服務器的 3000 轉發到本機', 'port-wrong': '不是端口的數字不接受', 'port-listed': '寫著本機的地址和服務器的端口', 'port-closed': '停止後不再列著',
    'servers-listens': '再點「轉發端口」：服務器上正在監聽的端口', 'listens-named': '每個寫著端口和程序', 'listens-others': '已經轉發的和系統自己的不在其中', 'servers-listens-open': '按其中一個', 'listens-opened': '它轉發到了本機，不再列在下面',
    'servers-password': '要密碼：輸入時不顯示，寫明只在內存', 'password-hidden': '輸入框是密碼框', 'servers-password-again': '密碼不對：說沒有被接受，再問一次', 'again-said': '寫著未被接受',
    'servers-timeout': '連不上：原因、ssh 的原話、重試', 'timeout-said': '寫著超時和重試',
    'servers-bench-one': '工作台：本機和一台，各佔一行', 'bench-one': '兩行', 'bench-in-line': '沒有差一點點沒對上的',
    'servers-bench-three': '工作台：本機和三台，各佔一格', 'bench-three': '四格，標題是名字',
    'servers-over': '內存超過閾值：標題、佔用最多的程序、檢查原因', 'over-said': '寫著 93% 和 shop-worker', 'over-list': '列表裡也寫著',
    'servers-bench-over': '工作台：超過的一項是黃的', 'bench-over': '只有內存那一項',
    'servers-look': '檢查原因：在這一頁進行', 'look-here': '前面的會話沒換，列表裡寫著正在檢查',
    'servers-asks': '查明原因，要改動時請求批准', 'asks-said': '原因在命令上面，命令前是服務器的名字',
    'servers-bench-asks': '工作台：那一台寫著待批准', 'bench-asks': '也列在等批准的裡面',
    'servers-well': '處理好了', 'well-said': '寫著已恢復正常，讀數回到閾值以下，記錄裡有這次檢查',
    'servers-stage': '工作台：會話連著它用的服務器', 'stage-there': '沒展開時，命令前寫著在哪一台', 'stage-branch': '服務器在這個會話的分支裡',
    'servers-session': '會話裡寫 @web-1：接入，命令前有服務器的名字', 'session-joined': '輸入框下面有 web-1', 'session-marks': '三條命令都寫著在 web-1 上',
    'servers-near': '同一項目的新會話：輸入框下可以接入 web-1', 'near-offered': '寫著接入 web-1，沒有自動接入', 'near-kept': '那個項目記住了 web-1', 'near-joined': '按一下就接入，權限旁邊寫著 web-1',
    'servers-terminal': '從服務器的頁打開終端', 'terminal-one': '連按兩下只開一個，名字是 web-1',
    'servers-watched': '通知並檢查：sccode 自己開始檢查', 'watched-said': '寫著正在檢查，沒有第二個檢查的按鈕', 'watched-where': '開在 web-1 的項目裡，不是最後用過的那個', 'watched-noted': '記錄裡有這次檢查',
    'servers-join': '沒有接入的服務器：完全放行也先問', 'join-asked': '標題是接入 db 並運行命令，寫明批准後可以繼續使用', 'servers-joined': '批准之後接入了兩台', 'joined-two': '輸入框下面是兩台',
    'servers-line': '拖動閾值', 'line-kept': '內存的閾值改了，另外兩項沒變',
    'servers-away': '連接中斷：讀數變淡，寫明上次何時讀到', 'away-said': '寫著原因和每 30 秒重試',
    'servers-windows': 'Windows 服務器：讀數、服務和 Linux 的一樣', 'windows-reads': '寫著系統，三項讀數都有',
    'servers-unread': '讀不到狀態的系統：寫明能用什麼', 'unread-said': '寫著系統的名字，會話和終端可用', 'servers-bench-unread': '工作台：讀不到狀態的寫著無讀數', 'bench-unread': '不是空的',
    'servers-many': '十台：每台一行小字，三根柱', 'many-short': '本機在前，十台都在', 'servers-many-narrow': '十台，620 寬',
    'servers-light': '淺色、英文', 'servers-wall': '壁紙', 'servers-day': '淺色的壁紙', 'servers-narrow': '480 寬：只有列表', 'servers-narrow-one': '480 寬：點開的一台佔滿',
    'servers-bench-thin': '工作台，本機和一台，365 寬、英文', 'thin-fits': '沒有橫向溢出',
    'servers-bench-wall': '工作台，壁紙', 'servers-bench-light': '工作台，淺色、英文',
    'servers-removed': '全部移除之後', 'removed-none': '清單空了，工作台只有本機',
  },
  async run({ step }) {
    const was = [window.innerWidth, window.innerHeight] as const;
    // One of its own: another area's may be at work, and what is said in that waits.
    await actions.newSession(bridge.selftestProject);
    const before = getState().active;
    const [web, db] = ['web-1', 'db'] as const;
    const world = (changed: object): Promise<unknown> => actions.send(`servers: ${JSON.stringify(changed)}`, [], before);
    await sizeTo(1280, 860);

    // At the least width, where scroll bars take a part of it: in English this computer alone has the longest names.
    const across = (): boolean => all('.gg-box, .overview, .page-main').every((its) => its.scrollWidth <= its.clientWidth + 1);
    actions.activate(BENCH);
    setPrefs({ language: 'en' });
    await sizeTo(365, 800);
    await until(() => machines().length === 1, 4000);
    await step('servers-none-thin', [['thin-fits', across], ['page-fits', () => whole('.gg-box')]]);
    setPrefs({ language: 'zh' });
    actions.activate(before);
    await sizeTo(1280, 860);
    await until(() => !present('.gg-box') && box() !== null, 5000);

    // ---------- the first one
    typeIn('/servers');
    await until(() => present('.fn-list .on, [role="option"][aria-selected="true"]'), 3000);
    keyIn('Enter');
    await until(() => present('.sv-known li:nth-child(2)'), 8000);
    await step('servers-none', [
      ['none-known', () => all('.sv-known li').map((its) => its.querySelector('small')?.textContent).join() === 'deploy@staging.shop.test,ops@nas.shop.test:2222'],
      ['page-fits', fits],
    ]);
    click('.panel-head [data-act="add"]');
    const focused = await until(() => document.activeElement === find('.sv-add input[name="at"]'), 2000);
    await add('no address');
    await until(() => present('.sv-add .bad'), 3000);
    await step('servers-wrong', [['add-focus', () => focused], ['wrong-said', () => text('.sv-add .bad').includes('用户@地址') && find<HTMLInputElement>('.sv-add input')!.value === 'no address']]);
    await add('ssh -i gone.pem deploy@web-1.shop.test');
    await until(() => text('.sv-add .bad').includes('未找到密钥文件'), 3000);
    await step('servers-key-none', [['key-none-said', () => text('.sv-add .bad').includes('未找到密钥文件') && find<HTMLInputElement>('.sv-add input')!.value.startsWith('ssh -i gone.pem')], ['page-fits', fits]]);
    click('.sv-add [data-act="key"]');
    await until(() => text('.sv-key .path').startsWith('web.pem · '), 3000);
    await step('servers-key', [['key-shown', () => text('.sv-key .path').startsWith('web.pem · ') && !present('.sv-add .bad')], ['page-fits', fits]]);
    click('.sv-key [data-act="key-off"]');
    await until(() => !present('.sv-key .path'), 3000);
    // One of the person's own settings goes at one press, and comes back from the message at the top.
    const known = (): string => all('.sv-known li b').map((its) => its.textContent).join();
    const were = known();
    click('.sv-known li:nth-child(2) [data-act="unlist"]');
    const went = await until(() => known() === 'staging', 4000);
    await step('servers-unlisted', [['unlist-goes', () => went && getState().message?.text === '已移除 nas'], ['page-fits', fits]]);
    [...document.querySelectorAll<HTMLButtonElement>('button')].find((its) => its.textContent === '撤销')?.click();
    const back = await until(() => known() === were, 4000);
    await step('servers-listed', [['unlist-back', () => back && were === 'staging,nas']]);
    click('.sv-known [data-host="staging"]');
    await until(() => present('[data-act="print-yes"]'), 15_000);
    await step('servers-print', [
      ['print-shown', () => /ED25519 {2}SHA256:/.test(text('.ext-why pre'))],
      ['print-not-kept', () => servers.get().list.length === 0],
      ['page-fits', fits],
    ]);
    click('[data-act="print-yes"]');
    await until(() => one('staging') !== undefined && page('staging'), 15_000);
    if (!present('.sv-add')) click('.panel-head [data-act="add"]');
    await until(() => present('.sv-add [data-act="key"]'), 3000);
    click('.sv-add [data-act="key"]');
    await until(() => present('.sv-key .path'), 3000);
    await add('deploy@web-1.shop.test');
    await until(() => page(web) && all('.sv-row').length === 4, 15_000);
    await pause(1800);
    await step('servers-added', [
      ['added-reads', () => all('.sv-row b').every((its) => /^\d+%$/.test(its.textContent ?? '')) && /接收/.test(text('.sv-net'))],
      ['added-off', () => one(web)!.patrol === undefined && !one(web)!.looks],
      ['added-ip', () => text('.ext-title p').includes('203.0.113.12') && row(web) === '203.0.113.12' && text('.ext-page').includes('内网 10.0.4.12')],
      ['page-fits', fits],
    ]);
    // Its address, to one that another has; then as it was.
    await more('修改地址');
    await until(() => present('.ext-page input[name="to"]'), 3000);
    setField('.ext-page input[name="to"]', 'deploy@staging.shop.test');
    await pause(60);
    click('.ext-page [data-act="go-to"]');
    await until(() => present('.ext-page section > .bad'), 5000);
    await step('servers-address', [['key-kept', () => text('.ext-page .sv-key .path').startsWith('web.pem · ')], ['address-said', () => text('.ext-page section > .bad') === '此服务器已添加' && find<HTMLInputElement>('.ext-page input[name="to"]')?.value === 'deploy@staging.shop.test' && getState().message === undefined], ['page-fits', fits]]);
    setField('.ext-page input[name="to"]', 'deploy@web-1.shop.test');
    await pause(60);
    click('.ext-page [data-act="go-to"]');
    const kept = await until(() => !present('.ext-page input[name="to"]') && one(web)?.state === 'ok' && one(web)?.ip === '203.0.113.12', 10_000);
    await more('暂停监测');
    const paused = await until(() => one(web)?.state === 'off' && row(web) === '已暂停监测', 5000);
    await step('servers-paused', [['address-kept', () => kept], ['page-fits', fits]]);
    await more('继续监测');
    const goesOn = await until(() => one(web)?.state === 'ok' && row(web) === '203.0.113.12', 10_000);
    // A project of theirs, put there by hand and taken away.
    click('.ext-page [data-act="project"]');
    await until(() => present('[role="menuitem"]'), 3000);
    find('[role="menuitem"]')?.click();
    await until(() => present('.sv-projects li'), 5000);
    const hand = one(web)?.projects[0] ?? '';
    await step('servers-projects', [['paused-said', () => paused && goesOn], ['projects-listed', () => hand !== '' && text('.sv-projects small') === hand && hand.endsWith(own(web)) && own(web) !== ''], ['page-fits', fits]]);
    click('.sv-projects [data-act="off"]');
    const none = await until(() => !present('.sv-projects') && own(web) === '', 5000);

    // ---------- a port of it on this computer
    find('.ext-page [data-act="port"]')?.scrollIntoView({ block: 'center' });
    click('.ext-page [data-act="port"]');
    await until(() => present('input[name="port"]'), 3000);
    setField('input[name="port"]', '99999');
    await pause(60);
    const wrong = find('input[name="port"]')?.getAttribute('aria-invalid') === 'true';
    click('[data-act="go-port"]');
    setField('input[name="port"]', '3000');
    await pause(60);
    click('[data-act="go-port"]');
    await until(() => present('.ext-page li[data-port="3000"]') && !present('input[name="port"]'), 8000);
    await step('servers-port', [['port-wrong', () => wrong && all('.ext-page li[data-port]').length === 1], ['port-listed', () => text('.ext-page li[data-port="3000"] b') === `localhost:${String(one(web)?.ports?.[0]?.here)}` && text('.ext-page li[data-port="3000"] small') === '服务器端口 3000'], ['page-fits', fits]]);
    // Those its programs take connections at are a press away; the one that stands open here already is not among them.
    click('.ext-page [data-act="port"]');
    await until(() => present('.ext-page [data-listens="80"]'), 8000);
    await step('servers-listens', [['listens-named', () => text('.ext-page [data-listens="80"]').includes('nginx') && present('.ext-page [data-listens="3306"]')], ['listens-others', () => !present('.ext-page [data-listens="3000"]') && !present('.ext-page [data-listens="22"]')], ['page-fits', fits]]);
    click('.ext-page [data-listens="80"]');
    const pressed = await until(() => present('.ext-page li[data-port="80"]') && !present('.ext-page [data-listens="80"]'), 8000);
    await step('servers-listens-open', [['listens-opened', () => pressed]]);
    click('.ext-page [data-act="port"]');
    click('.ext-page li[data-port="80"] [data-act="port-off"]');
    await until(() => !present('.ext-page li[data-port="80"]'), 5000);
    click('.ext-page li[data-port="3000"] [data-act="port-off"]');
    const shut = await until(() => !present('.ext-page li[data-port]') && one(web)?.ports === undefined, 5000);
    await add('deploy@db.shop.test');
    await until(() => present('input[name="secret"]'), 15_000);
    const removed = none;
    setField('input[name="secret"]', 'not this one');
    await step('servers-password', [['projects-removed', () => removed], ['port-closed', () => shut], ['password-hidden', () => find<HTMLInputElement>('input[name="secret"]')!.type === 'password'], ['page-fits', fits]]);
    click('[data-act="go-secret"]');
    const again = await until(() => text('.ext-why p').includes('未被接受'), 8000);
    await step('servers-password-again', [['again-said', () => again]]);
    setField('input[name="secret"]', 'open sesame');
    await pause(60);
    click('[data-act="go-secret"]');
    await until(() => one(db) !== undefined && page(db), 15_000);
    await add('deploy@web-2.shop.test');
    await until(() => present('.sv-add [data-act="retry"]'), 15_000);
    await step('servers-timeout', [['timeout-said', () => text('.sv-add .ext-why b') === '连接超时'], ['page-fits', fits]]);
    click('.sv-add [data-act="ask-no"]');
    // Those that are known again below, by what the person gave before.
    for (const name of ['staging', db]) serverActions.act(name, 'remove');
    await until(() => servers.get().list.length === 1, 5000);

    // ---------- on the workbench
    closeSmallWindow();
    actions.activate(BENCH);
    await until(() => machines().length === 2 && /%/.test(machines()[1] ?? ''), 8000);
    await step('servers-bench-one', [['bench-one', () => present('.gg-machines.in-line') && all('.gg-machine').length === 2], ['bench-in-line', () => aligned('.gg-box')]]);
    await serverActions.add('nas', true);
    await until(() => one('nas') !== undefined, 8000);
    await serverActions.add('staging', true);
    await until(() => one('staging') !== undefined, 8000);
    await until(() => machines().length === 4 && machines().every((its) => /%.*%.*%/.test(its)), 8000);
    await step('servers-bench-three', [['bench-three', () => present('.gg-machines.in-cell') && all('.gg-machine h4').map((its) => its.querySelector('b, button')?.textContent).join() === '本机,web-1,nas,staging'], ['bench-in-line', () => aligned('.gg-box')]]);

    // ---------- one goes over its line, and is looked into
    await world({ 'web-1.shop.test': { system: 'Ubuntu 24.04', at: '203.0.113.12', own: '10.0.4.12', cpu: 0.42, memory: 0.93, disk: 0.58, programs: { 'shop-worker': 9.8e9 }, services: 'Id=shop-worker.service\nActiveState=active\nSubState=running\nNRestarts=3\nActiveEnterTimestampMonotonic=1000000', runs: { 'free -m': 'Mem: 15993 14874\n' } } });
    await until(() => one(web)?.state === 'over', 15_000);
    await step('servers-bench-over', [['bench-over', () => all('.gg-machine [data-over]').length === 1]]);
    await open(web);
    await until(() => present('[data-act="look"]'), 5000);
    await step('servers-over', [
      ['over-said', () => /内存 93%/.test(text('.ext-why b')) && /shop-worker/.test(text('.ext-why p'))],
      ['over-list', () => /内存 93%/.test(row(web))],
      ['page-fits', fits],
    ]);
    const front = getState().active;
    click('[data-act="look"]');
    await until(() => present('.ext-hand') && all('.ext-hand li').length > 0, 12_000);
    await step('servers-look', [['look-here', () => getState().active === front && row(web) === 'sccode 正在检查'], ['page-fits', fits]]);
    await until(() => present('.ext-hand [data-act="yes"]'), 20_000);
    await step('servers-asks', [['asks-said', () => /没有释放内存/.test(text('.ext-hand')) && /web-1/.test(text('.ext-hand .sv-at'))], ['page-fits', fits]]);
    closeSmallWindow();
    actions.activate(BENCH);
    await until(() => machines().some((its) => its.includes('待批准')), 5000);
    await step('servers-bench-asks', [['bench-asks', () => machines().filter((its) => its.includes('待批准')).length === 1]]);
    await open(web);
    await pause(700);
    click('.ext-hand [data-act="yes"]');
    const well = await until(() => one(web)?.state === 'ok' && /已恢复正常/.test(text('.ext-hand')), 20_000);
    await step('servers-well', [['well-said', () => well && one(web)!.notes.some((its) => its.kind === 'check') && one(web)!.notes.some((its) => its.kind === 'back')], ['page-fits', fits]]);

    // ---------- a line of its own
    const mark = find('.sv-row:nth-child(2) .sv-mark');
    mark?.focus();
    for (let n = 0; n < 4; n += 1) mark?.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true, cancelable: true }));
    await until(() => one(web)!.readings[1]!.line < 0.9, 4000);
    await step('servers-line', [['line-kept', () => one(web)!.readings[1]!.line < 0.9 && one(web)!.readings[0]!.line === 0.9 && one(web)!.readings[2]!.line === 0.85]]);
    await world({ 'web-1.shop.test': { down: 'ssh: connect to host web-1.shop.test port 22: Operation timed out' } });
    await until(() => one(web)?.state === 'away' && present('.ext-page [data-act="retry"]'), 15_000);
    await pause(1500);
    await step('servers-away', [['away-said', () => /^连接超时，已持续/.test(text('.ext-why b')) && /每 30 秒/.test(text('.ext-why p'))], ['page-fits', fits]]);
    await world({ 'web-1.shop.test': { system: 'Ubuntu 24.04', at: '203.0.113.12', own: '10.0.4.12', cpu: 0.42, memory: 0.61, disk: 0.58, runs: { 'free -m': '               total        used        free\nMem:           15993       14874         402\n', 'df -h': '/dev/vda1  80G  46G  34G  58% /\n' } } });
    click('.ext-page [data-act="retry"]');
    await until(() => one(web)?.state === 'ok', 10_000);

    // ---------- in a session
    closeSmallWindow();
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().active !== before && box() !== null);
    const mine = getState().active;
    await actions.choose('mode', 'trust');
    await actions.send('@web-1 订单处理变慢了，看看原因。');
    await until(() => getState().sessions[mine]?.running === true, 8000);
    const marked = await until(() => all('.chat .sv-at').length > 0, 12_000);
    // On the workbench while it is at work there, its line pressed: the one that waits for the person is the open one.
    actions.activate(BENCH);
    const line = (): HTMLElement | null => find(`.st-card[data-node="${mine}"] .st-name`);
    const there = await until(() => all('.st-says .sv-at').some((one) => one.textContent === 'web-1'), 4000);
    // Another may be the open one a moment later, when what waits for the person is known.
    const branch = await until(() => (line()?.getAttribute('aria-expanded') === 'false' && line()?.click(), all('.st-open').some((one) => (one.textContent ?? '').includes('web-1'))), 3000);
    await step('servers-stage', [['stage-there', () => there], ['stage-branch', () => branch]]);
    actions.activate(mine);
    await until(() => getState().sessions[mine]?.running === false, 20_000);
    const project = getState().sessions[mine]?.project ?? '';
    await step('servers-session', [['session-joined', () => text('.pick.server').includes('web-1')], ['session-marks', () => marked]]);
    await serverActions.add('deploy@db.shop.test');
    await until(() => servers.get().coming?.asks !== undefined, 10_000);
    serverActions.answer(undefined, 'open sesame');
    await until(() => one(db) !== undefined, 10_000);
    await actions.send('看看数据库服务器的磁盘');
    await until(() => present('.ask'), 12_000);
    await step('servers-join', [['join-asked', () => /接入 db 并运行命令/.test(text('.ask .q-head')) && /可以继续使用该服务器/.test(text('.ask'))]]);
    await pause(700);
    approveAll();
    await until(() => getState().sessions[mine]?.running === false && (getState().sessions[mine]?.servers?.length ?? 0) === 2, 15_000);
    click('.pick.server');
    await step('servers-joined', [['joined-two', () => /web-1 \+1|db \+1/.test(text('.pick.server'))]]);
    press('Escape');
    // The project keeps them: another session of it has them a press away, and none is joined by itself.
    serverActions.unjoin(mine, db);
    serverActions.project(db, project, true);
    await until(() => one(db)!.projects.length === 0 && one(web)!.projects.includes(project), 5000);
    await actions.newSession(project);
    await until(() => getState().active !== mine && present('.pick.server'), 8000);
    const next = getState().active;
    await step('servers-near', [['near-kept', () => one(web)!.projects[0] === project], ['near-offered', () => text('.pick.server') === '接入 web-1' && (getState().sessions[next]?.servers?.length ?? 0) === 0]]);
    click('.pick.server');
    const near = await until(() => text('.pick.server') === 'web-1' && getState().sessions[next]?.servers?.[0] === 'web-1', 5000);
    // A terminal on it, its key pressed twice.
    await open(web);
    find('.panel [data-act="terminal"]')?.click();
    find('.panel [data-act="terminal"]')?.click();
    await until(() => getState().panels[next]?.tool === 'terminal' && present('.ttab'), 10_000);
    await pause(900);
    await step('servers-terminal', [['near-joined', () => near], ['terminal-one', () => all('.ttab .name').filter((its) => (its.textContent ?? '').endsWith('web-1')).length === 1]]);
    closeSmallWindow();

    // ---------- it is looked into by itself
    await open(web);
    all('.ext-page .segmented button').find((its) => its.textContent === '通知并检查')?.click();
    await until(() => one(web)!.looks, 5000);
    await world({ 'web-1.shop.test': { system: 'Ubuntu 24.04', at: '203.0.113.12', own: '10.0.4.12', cpu: 0.42, memory: 0.61, disk: 0.96 } });
    const watched = await until(() => present('.ext-hand[data-is="works"]'), 20_000);
    const alone = !present('.ext-page [data-act="look"]');
    const begun = Object.entries(bench.get().doing).find(([, its]) => its.turn?.by === 'schedule')?.[0];
    await step('servers-watched', [['watched-said', () => watched && alone], ['watched-where', () => begun !== undefined && getState().summaries.find(({ id }) => id === begun)?.project === project], ['page-fits', fits]]);
    await world({ 'web-1.shop.test': { system: 'Ubuntu 24.04', at: '203.0.113.12', own: '10.0.4.12', cpu: 0.42, memory: 0.61, disk: 0.58 } });
    await until(() => one(web)?.state === 'ok', 15_000);
    const noted = one(web)!.notes.some((its) => its.kind === 'check' && 'session' in its && its.session === begun);
    all('.ext-page .segmented button').find((its) => its.textContent === '仅通知')?.click();
    await until(() => !one(web)!.looks, 5000);

    // ---------- other systems
    for (const name of ['win', 'bsd']) {
      await serverActions.add(`ops@${name}.shop.test`);
      await until(() => one(name) !== undefined, 15_000);
    }
    await open('win');
    await until(() => all('.sv-row').length === 4, 15_000);
    await pause(900);
    await step('servers-windows', [['windows-reads', () => text('.ext-page').includes('Windows Server 2022') && all('.sv-row b').every((its) => /^\d+%$/.test(its.textContent ?? ''))], ['page-fits', fits]]);
    await open('bsd');
    await step('servers-unread', [['unread-said', () => /FreeBSD 14\.2.*会话和终端可正常使用/.test(text('.ext-page [data-is="unread"]'))], ['page-fits', fits]]);
    closeSmallWindow();
    actions.activate(BENCH);
    await until(() => machines().some((its) => its.includes('bsd')), 10_000);
    await pause(600);
    await step('servers-bench-unread', [['bench-unread', () => machines().some((its) => its.includes('bsd') && its.includes('无读数'))], ['bench-in-line', () => aligned('.gg-box')]]);
    for (const name of ['win', 'bsd']) serverActions.act(name, 'remove');
    await until(() => one('win') === undefined && one('bsd') === undefined, 8000);

    // ---------- many
    for (let n = 1; n <= 6; n += 1) {
      await serverActions.add(`deploy@job-${String(n)}.shop.test`);
      await until(() => one(`job-${String(n)}`) !== undefined, 8000);
    }
    actions.activate(BENCH);
    await until(() => machines().length === 11 && machines().every((its) => /%/.test(its)), 10_000);
    await pause(900);
    await step('servers-many', [['watched-noted', () => noted], ['many-short', () => present('.gg-machines.in-short') && machines()[0]!.startsWith('本机')], ['bench-in-line', () => aligned('.gg-box')]]);
    await hang(painted('dusk'));
    await step('servers-bench-wall');
    await open(web);
    await step('servers-wall', [['page-fits', fits]]);
    // The key of the head while its page is open: the picture is seen through it as through the rest.
    const through = (): boolean => [...document.querySelectorAll('.btn[aria-pressed="true"]')].some((one) => /rgba\(.+, 0\.\d+\)/.test(getComputedStyle(one).backgroundColor));
    servers.set({ adding: true });
    await pause(500);
    await step('servers-wall-adding', [['pressed-through', through]]);
    await hang(await daylight());
    await step('servers-day-adding', [['pressed-through', through]]);
    servers.set({ adding: false });
    await pause(500);
    await step('servers-day', [['page-fits', fits]]);
    setPrefs({ theme: 'light', language: 'en', back: NO_BACKING });
    await pause(500);
    await step('servers-light', [['page-fits', fits]]);
    closeSmallWindow();
    await step('servers-bench-light', [['bench-in-line', () => aligned('.gg-box')]]);
    setPrefs({ theme: 'dark', language: 'zh' });
    await sizeTo(620, 800);
    await pause(400);
    await step('servers-many-narrow', [['page-fits', () => whole('.gg-box')]]);
    await sizeTo(480, 800);
    servers.set({ open: undefined, adding: false });
    actions.togglePanel('servers');
    await until(() => present('.ext-list [data-server]'), 5000);
    await step('servers-narrow', [['page-fits', fits]]);
    click(`.ext-list [data-server="${web}"]`);
    await until(() => page(web), 3000);
    await step('servers-narrow-one', [['page-fits', fits]]);
    await sizeTo(1280, 860);

    for (const { name } of servers.get().list) if (name !== web) serverActions.act(name, 'remove');
    await until(() => servers.get().list.length === 1, 8000);
    closeSmallWindow();
    actions.activate(BENCH);
    setPrefs({ language: 'en' });
    await sizeTo(365, 800);
    await until(() => machines().length === 2, 4000);
    await step('servers-bench-thin', [['thin-fits', across], ['page-fits', () => whole('.gg-box')]]);
    setPrefs({ language: 'zh' });
    await sizeTo(1280, 860);
    // Nothing of these stays for the areas after this one. Where there is no sandbox, the session begun by itself has asked for
    // what nobody there could allow, and would wait for the person on the workbench.
    for (const its of terms.get().all) {
      if (its.on !== web) continue;
      if (its.project === project) numbered.last = Math.max(numbered.last, its.n);
      terminals.close(its.id);
    }
    if (begun !== undefined) {
      if (getState().summaries.find(({ id }) => id === begun)?.running === true) await actions.stop(begun);
      await actions.ask({ kind: 'keep-session', session: begun, archived: true });
    }
    actions.togglePanel('servers');
    serverActions.act(web, 'remove');
    await until(() => servers.get().list.length === 0, 8000);
    await step('servers-removed', [['removed-none', () => present('.sv-add') && machines().length <= 1]]);
    closeSmallWindow();
    await sizeTo(...was);
    actions.activate(before);
  },
};
