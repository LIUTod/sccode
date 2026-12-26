/** The folders area's walk: one added beside the project, worked in and taken back with the project, and taken away again. */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import type { FileView } from '../projectfiles.ts';
import { lookAtUndo, openTool, setView } from '../review.ts';
import { actions, getState, questionsIn } from '../store.ts';
import { box, pause, present, press, running, sizeTo, slashPick, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const now = () => getState().sessions[getState().active]!;
const read = (project: string, path: string): Promise<string | undefined> => (bridge.call('changes.read', project, path) as Promise<FileView>).then((view) => view.text, () => undefined);
const title = '.titlebar [data-tool="projects"]';
/** Nothing in the small window is wider than it. */
const fits = (): boolean =>
  all('.panel .folders-beside, .panel .folders-beside :not(bdi)').every((element) => {
    const { left, right } = element.getBoundingClientRect();
    return left >= 0 && right <= window.innerWidth;
  });
/** The messages at the top keep to the page, and beside a window open there. */
const messageFits = (): boolean => {
  const panel = window.innerWidth > 860 ? document.querySelector('.panel')?.getBoundingClientRect().left : undefined;
  return all('.notices .banner').every((element) => {
    const { left, right } = element.getBoundingClientRect();
    return left >= 0 && right <= (panel ?? window.innerWidth);
  });
};
const list = async (): Promise<void> => {
  if (!present('.panel .folders-beside')) actions.showTool(getState().active, 'projects');
  await until(() => present('.panel .folders-beside'), 5000);
};
const closed = async (): Promise<void> => {
  press('Escape');
  await until(() => !present('.panel'), 3000);
};
const said = async (text: string, asking = false): Promise<boolean> => {
  await actions.send(text);
  await until(running, 10_000);
  return until(() => (asking && questionsIn(getState(), getState().active).length > 0) || !running(), 30_000);
};

/** Everything in the line of the card with the file is within the card. */
const cardFits = (): boolean => {
  const card = document.querySelector('.capsule .ask')?.getBoundingClientRect();
  const parts = [...document.querySelectorAll('.capsule .ask .file-head > *, .capsule .ask .file-head .base')];
  return card !== undefined && parts.length > 2 && parts.every((one) => ((at) => at.width > 0 && at.left >= card.left && at.right <= card.right)(one.getBoundingClientRect()));
};

export const walk: AreaWalk = {
  titles: {
    'folders-none': '項目窗：「本会话的其他文件夹」是空的，有「添加文件夹」',
    'none-add': '有添加的按鈕',
    'folders-added': '添加之後：列出名稱和路徑，標題列寫「web +1」',
    'added-listed': '列出 api',
    'added-title': '標題列寫 +1，提示裡有完整路徑',
    'added-again': '再添加一次：不重複，寫明已添加',
    'again-said': '寫明已添加',
    'folders-worked': '代理在兩個文件夾裡都寫了，沒有詢問',
    'worked-both': '兩邊的文件都改了',
    'worked-unasked': '一次都沒有詢問',
    'folders-changes': '修改窗：兩個文件夾的改動都在',
    'changes-both': '項目裡一個，旁邊兩個',
    'folders-undo': '撤銷：三個文件都列出來',
    'undo-three': '列出三個文件',
    'folders-undone': '撤銷之後：兩邊都還原了',
    'undone-both': '兩邊都是原來的內容',
    'folders-menu': '標題列的選單：添加文件夹、移除 api',
    'menu-both': '兩項都在',
    'folders-light': '淺色、窄窗口（480）：項目窗裡的文件夾',
    fits: '沒有超出窗口',
    'message-fits': '頁頂的提示連同關閉的按鈕都在窗口裡，不蓋住打開的窗',
    'folders-new': '同一項目的新會話沿用，新會話頁寫明',
    'new-said': '寫明同時使用 api',
    'folders-away': '移除之後：清單空了，標題列沒有 +1',
    'away-gone': '兩處都沒有了',
    'folders-asked': '再往那裡寫：要問',
    'asked-shown': '有待批准的卡片（文件夾在系統的臨時目錄裡時，不按「可寫」放行）',
    'asked-fits': '路徑再長，這一行都在卡片裡，看得到文件名、「新文件」和行數',
    'folders-command': '輸入框 /add-dir：添加文件夹',
    'command-added': '添加了',
  },
  async run({ step }) {
    const front = `${bridge.selftestProject}/../beside/web`;
    await sizeTo();
    await actions.newSession(front);
    await until(() => present('.new-page'), 5000);
    const { id, project } = now();
    await list();
    await step('folders-none', [['none-add', () => present('.folders-beside [data-act="folder-add"]') && !present('.folders-beside li')]]);
    click('.folders-beside [data-act="folder-add"]');
    await until(() => present('.folders-beside li'), 5000);
    const api = now().folders?.[0]?.path ?? '';
    await step('folders-added', [
      ['added-listed', () => words('.folders-beside li b') === 'api' && api.endsWith('api')],
      ['added-title', () => words(title) === 'web+1' && document.querySelector(`${title} span`)?.getAttribute('title')?.includes(api) === true],
      ['fits', fits],
    ]);
    click('.folders-beside [data-act="folder-add"]');
    await until(() => words('body').includes('此文件夹已添加'), 5000);
    await step('added-again', [['again-said', () => words('body').includes('此文件夹已添加') && all('.folders-beside li').length === 1]]);
    await closed();

    // ---- worked in with no question
    await actions.choose('mode', 'ask');
    let asked = false;
    const watch = setInterval(() => (asked ||= questionsIn(getState(), id).length > 0), 50);
    await said('self-test folders: both');
    clearInterval(watch);
    const [page, orders, changes] = [await read(project, 'src/orders.ts'), await read(api, 'src/orders.ts'), await read(api, 'CHANGES.txt')];
    await step('folders-worked', [
      ['worked-both', () => page?.includes('page=1') === true && orders?.includes('size: 20') === true && changes?.includes('paged') === true],
      ['worked-unasked', () => !asked],
    ]);
    setView(id, { scope: 'session' });
    openTool('changes');
    await until(() => all('.review .file-row').length === 3, 10_000);
    await step('folders-changes', [['message-fits', messageFits], ['changes-both', () => all('.review .file-row').length === 3 && words('.review .file-row').includes('api/CHANGES.txt')]]);
    await closed();

    // ---- taken back in both
    lookAtUndo(id, 0);
    await until(() => present('.undo-preview .btn.primary:not(:disabled)'), 8000);
    await step('folders-undo', [['undo-three', () => ['src/orders.ts', 'api/src/orders.ts', 'CHANGES.txt'].every((name) => words('.undo-preview .undo-files').includes(name)) && !present('.undo-preview .kept')]]);
    click('.undo-preview .btn.primary');
    await until(() => now().lines.some((line) => line.kind === 'undo'), 10_000);
    await closed();
    const [pageNow, ordersNow, changesNow] = [await read(project, 'src/orders.ts'), await read(api, 'src/orders.ts'), await read(api, 'CHANGES.txt')];
    await step('folders-undone', [['undone-both', () => pageNow?.includes('page=1') === false && ordersNow === 'export const orders = () => list();\n' && changesNow === 'start\n']]);

    // ---- in the title's menu, light and narrow, in the next session
    document.querySelector(title)?.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    await until(() => present('.floating.menu'), 3000);
    await step('folders-menu', [['menu-both', () => present('.floating.menu [data-item="folder-add"]') && words('.floating.menu [data-item^="folder-remove:"]').includes('移除 api')]]);
    press('Escape');
    await until(() => !present('.floating.menu'), 3000);
    setPrefs({ theme: 'light' });
    await sizeTo(480, 800);
    await list();
    await step('folders-light', [
      ['fits', fits],
      ['message-fits', () => messageFits() && all('.notices .banner button').length > 0],
    ]);
    actions.closeProblem();
    await closed();
    await actions.newSession(project);
    await until(() => present('.new-page .w-folders'), 5000);
    await step('folders-new', [['new-said', () => words('.w-folders').includes('api')]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();

    // ---- taken away: asked about again
    await list();
    click('.folders-beside [data-act="folder-remove"]');
    await until(() => !present('.folders-beside li'), 5000);
    await step('folders-away', [['away-gone', () => !present('.folders-beside li') && words(title) === 'web']]);
    await closed();
    await actions.choose('mode', 'ask');
    await said('self-test folders: again', true);
    const last = questionsIn(getState(), now().id)[0];
    await pause(200);
    await step('folders-asked', [['asked-shown', () => last !== undefined || now().lines.some((line) => line.kind === 'gate' && line.allow && line.rule !== 'writable')], ['asked-fits', () => last === undefined || cardFits()]]);
    if (last !== undefined) actions.giveAnswer(last.question, false);
    await until(() => !running(), 20_000);

    await slashPick('add-dir');
    await until(() => (now().folders?.length ?? 0) === 1, 5000);
    await step('folders-command', [['command-added', () => now().folders?.[0]?.path === api && box()?.value === '']]);
  },
};
