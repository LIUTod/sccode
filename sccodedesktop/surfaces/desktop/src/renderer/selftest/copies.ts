/** Part of the edit area's walk: a session in a copy of its project, from the choice on a new session's page to the copy taken away and the conversation carried on. */

import { bridge } from '../bridge.ts';
import type { FileView } from '../projectfiles.ts';
import { openFile } from '../projectfiles.ts';
import { openTool, setView } from '../review.ts';
import { actions, getState, type SessionState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, box, pause, present, press, running, setField, sizeTo, typeIn, until, type Walk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const now = (): SessionState => getState().sessions[getState().active]!;
const read = (project: string, path: string): Promise<FileView | undefined> => (bridge.call('changes.read', project, path) as Promise<FileView>).catch(() => undefined);
const write = (project: string, path: string, text: string): Promise<unknown> => bridge.call('changes.test-write', project, path, text);
const turn = async (text: string): Promise<void> => {
  await actions.send(text);
  await until(running, 10_000);
  await until(() => (approveAll(), !running()), 30_000);
};
const boxOpen = async (): Promise<void> => {
  if (!present('.copy-box')) click('.where [data-act="copy"]');
  await until(() => present('.copy-page') && !present('.copy-box .spin'), 8000);
  await pause(200);
};
const inside = (selector: string): boolean =>
  all(selector).every((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return left >= 0 && top >= 0 && right <= window.innerWidth && bottom <= window.innerHeight && element.scrollWidth <= element.clientWidth + 1;
  });

export const titles: Readonly<Record<string, string>> = {
  'copy-choice': '新會話頁：在項目文件夾還是獨立副本裡改，預設是項目文件夾',
  'choice-off': '預設是關的，寫明會怎樣',
  'copy-made': '打開之後：換成副本裡的會話，寫明分支和副本裡沒有什麼',
  'made-place': '標籤頁數量沒變，標題列寫原來的項目名和「副本」',
  'made-lacks': '寫明 Git 忽略的內容和未提交的文件不在內',
  'made-draft': '已經輸入的字還在',
  'made-under': '副本的說明在那排鍵下面，一句一行',
  'copy-works': '在副本裡工作：項目的文件沒動',
  'works-apart': '新文件只在副本裡',
  'works-files': '文件窗能看副本裡的文件',
  'works-changes': '修改窗列出副本裡的改動',
  'works-in-line': '標題欄的「副本」和項目的名字在一條線上',
  'copy-box': '點「副本」：改了哪些文件、能做什麼',
  'box-files': '兩個文件，新增和修改',
  'box-fits': '框在窗口之內，沒有橫向溢出',
  'copy-clash': '項目裡同一處也改了：一個文件都不帶回，寫明是哪個',
  'clash-named': '寫明是 README.md',
  'clash-none': '另一個文件也沒有帶回',
  'copy-brought': '帶回項目：文件在項目裡，沒有提交',
  'brought-both': '兩個文件都在項目裡',
  'brought-said': '寫明帶回了幾個、已帶回項目',
  'copy-branch': '存為分支：名稱和提交說明',
  'copy-branched': '已存為分支，寫明分支名稱',
  'copy-remove': '有沒帶回的改動時，移除前先問',
  'copy-remove-ignored': '改動都在分支上，另有 git 忽略的文件只在副本裡：移除前列出來',
  'ignored-named': '寫明 .env.local，沒有說改動未帶回',
  'copy-gone': '移除之後：會話留作記錄，輸入框上方可以在項目中繼續',
  'gone-line': '有「在项目中继续」',
  'gone-refused': '在這裡再說話：沒有送出，寫明副本已移除',
  'copy-on': '在項目中繼續：對話帶過來了，模型知道副本已移除',
  'on-project': '會話在原來的項目裡',
  'on-told': '模型知道副本已移除',
  'copy-menu': '項目窗：選單裡有「在独立副本中新建会话」',
  'copy-list': '項目窗列出副本',
  'list-one': '列出一個，寫明暫無改動',
  'copy-narrow': '窄窗口、淺色：從項目窗打開同一個框',
  'copy-back': '選擇再關掉：回到項目，沒用過的副本隨之移除',
  'back-clean': '副本沒有了，標題列沒有記號',
};

export async function copied(step: Walk['step'], folder: string): Promise<void> {
  await actions.newSession(folder);
  // By its real path, as the record has it.
  const own = now().project;
  await until(() => present('.copy-choice .segmented'), 8000);
  typeIn('先写下的话');
  await step('copy-choice', [['choice-off', () => document.querySelector('.copy-choice [aria-checked="true"]')?.textContent === '项目文件夹' && (document.querySelector<HTMLElement>('.copy-choice')?.title ?? '').includes('不影响项目文件')]]);
  const tabs = getState().tabs.length;
  click('.copy-choice [aria-checked="false"]');
  await until(() => now().copy !== undefined && present('.copy-choice[data-on="true"]:not([aria-busy="true"])'), 20_000);
  await step('copy-made', [
    ['made-place', () => getState().tabs.length === tabs && words('.where').startsWith('editing') && present('.where [data-act="copy"]')],
    ['made-lacks', () => /git 忽略的内容：.*\.env\.local.*node_modules/.test(words('.copy-choice')) && /不包含创建时项目中未提交的 \d+ 个文件/.test(words('.copy-choice'))],
    ['made-under', () => { const keys = document.querySelector('.n-ways > .btn')!.getBoundingClientRect(); const said = [...document.querySelectorAll('.copy-said p')].map((one) => one.getBoundingClientRect()); return said.length === 3 && said.every((one, at) => one.top >= (at === 0 ? keys.bottom : said[at - 1]!.bottom) - 0.6); }],
    ['made-draft', () => box()?.value === '先写下的话'],
  ]);
  const { project } = now();
  typeIn('');
  await turn('self-test edit: copy');
  const [theirs, ours] = [await read(project, 'edit/limits.ts'), await read(own, 'edit/limits.ts')];
  openFile(now(), 'edit/limits.ts');
  const shown = await until(() => words('.fs-text .txt').includes('retries: 3'), 8000);
  setView(now().id, { scope: 'head' });
  openTool('changes');
  const listed = await until(() => words('.review .file-row').includes('limits.ts') && words('.review .file-row').includes('README.md'), 10_000);
  await step('copy-works', [
    ['works-apart', () => theirs?.text?.includes('retries: 3') === true && ours === undefined],
    ['works-files', () => shown],
    ['works-changes', () => listed],
    ['works-in-line', () => present('.titlebar .copy-mark') && aligned('.titlebar')],
  ]);
  press('Escape');
  await until(() => !present('.panel'), 3000);
  await boxOpen();
  await step('copy-box', [
    ['box-files', () => /README\.md修改/.test(words('.copy-files')) && /edit\/limits\.ts新增/.test(words('.copy-files'))],
    ['box-fits', () => inside('.copy-box')],
  ]);

  // ---- the same place changed in the project
  const readme = (await read(own, 'README.md'))?.text ?? '';
  await write(own, 'README.md', '# 示例（项目中改过）\n');
  click('[data-act="copy-bring"]');
  await until(() => present('.copy-page[role="alert"]'), 10_000);
  const none = await read(own, 'edit/limits.ts');
  await step('copy-clash', [
    ['clash-named', () => words('.copy-files') === 'README.md'],
    ['clash-none', () => none === undefined],
    ['box-fits', () => inside('.copy-box')],
  ]);
  await write(own, 'README.md', readme);
  click('[data-act="back"]');
  await until(() => present('[data-act="copy-bring"]:not(:disabled)'), 5000);
  click('[data-act="copy-bring"]');
  await until(() => words('.copy-page').includes('已带回项目'), 10_000);
  const [limits, noted] = [await read(own, 'edit/limits.ts'), await read(own, 'README.md')];
  await step('copy-brought', [
    ['brought-both', () => limits?.text === theirs?.text && noted?.text?.includes('重试次数见') === true],
    ['brought-said', () => words('body').includes('已带回 2 个文件，尚未提交') && document.querySelector<HTMLButtonElement>('[data-act="copy-bring"]')?.disabled === true],
  ]);

  // ---- more of it, kept as a branch
  await write(project, 'edit/limits.ts', 'export const limits = { retries: 5 };\n');
  press('Escape');
  click('.where [data-act="copy"]');
  await pause(300);
  if (!present('.copy-box')) click('.where [data-act="copy"]');
  await until(() => present('[data-act="copy-bring"]:not(:disabled)'), 8000);
  click('[data-act="copy-remove"]');
  await until(() => present('[data-act="copy-remove-yes"]'), 5000);
  await step('copy-remove', [['box-fits', () => inside('.copy-box')]]);
  click('[data-act="back"]');
  await until(() => present('[data-act="copy-branch"]'), 3000);
  click('[data-act="copy-branch"]');
  await until(() => present('[data-field="branch"]'), 3000);
  setField('[data-field="branch"]', 'limits/重试');
  setField('[data-field="message"]', '重试次数改为 5');
  await step('copy-branch', [['box-fits', () => inside('.copy-box')]]);
  click('[data-act="copy-branch-yes"]');
  await until(() => words('.copy-page').includes('已存为分支') && !present('[data-field="branch"]'), 10_000);
  await step('copy-branched', [['copy-branched', () => words('.copy-head').includes('limits/重试')]]);

  // ---- taken away, and carried on in the project
  await write(project, '.env.local', 'KEY=copy\n');
  click('[data-act="copy-remove"]');
  await until(() => present('[data-act="copy-remove-yes"]'), 10_000);
  await step('copy-remove-ignored', [
    ['ignored-named', () => words('.copy-files[data-only]') === '.env.local' && !words('.copy-page').includes('尚未带回')],
    ['box-fits', () => inside('.copy-box')],
  ]);
  click('[data-act="copy-remove-yes"]');
  await until(() => present('.copy-gone'), 15_000);
  const taken = await actions.send('还在吗');
  await step('copy-gone', [
    ['gone-line', () => words('.copy-gone').includes('在项目中继续')],
    ['gone-refused', () => !taken && getState().problem?.why === '副本已移除，可在项目中继续'],
  ]);
  actions.fail('消息未发送', undefined);
  const was = getState().active;
  click('.copy-gone');
  await until(() => getState().active !== was, 10_000);
  await turn('self-test edit: where');
  await step('copy-on', [
    ['on-project', () => now().project === own && !present('.where [data-act="copy"]') && !present('.copy-gone')],
    ['on-told', () => words('.chat .msg.agent').includes('已知悉副本已移除')],
  ]);

  // ---- from the projects, and back again
  actions.showTool(getState().active, 'projects');
  await until(() => present('.projects [data-project]'), 5000);
  await pause(300);
  const row = all('.projects [data-project]').find((one) => one.dataset['project'] === own);
  row?.querySelector<HTMLElement>('.more')?.click();
  await until(() => present('.menu [data-item="copy"]'), 3000);
  await step('copy-menu', [['copy-menu', () => words('.menu [data-item="copy"]') === '在独立副本中新建会话']]);
  click('.menu [data-item="copy"]');
  await until(() => now().copy !== undefined, 20_000);
  actions.showTool(getState().active, 'projects');
  await until(() => present('.copies li'), 8000);
  await step('copy-list', [['list-one', () => all('.copies li').length === 1 && words('.copies .time').includes('暂无改动')]]);
  const { setPrefs } = await import('../prefs.ts');
  setPrefs({ theme: 'light' });
  await sizeTo(500, 760);
  // Under the projects the areas before have left.
  document.querySelector('.copies .proj-name')?.scrollIntoView({ block: 'center' });
  click('.copies .proj-name');
  await until(() => present('.copy-page'), 5000);
  await step('copy-narrow', [['box-fits', () => inside('.copy-box')]]);
  press('Escape');
  document.querySelector<HTMLElement>('.copy-box')?.hidePopover();
  setPrefs({ theme: 'dark' });
  await sizeTo();
  press('Escape');
  await until(() => !present('.panel') && present('.copy-choice .segmented'), 5000);
  const gone = now().project;
  click('.copy-choice [aria-checked="false"]');
  await until(() => now().copy === undefined && !present('.copy-choice[aria-busy="true"]'), 10_000);
  let left = await read(gone, 'README.md');
  for (let n = 0; n < 50 && left !== undefined; n += 1) {
    await pause(100);
    left = await read(gone, 'README.md');
  }
  await step('copy-back', [['back-clean', () => left === undefined && !present('.where [data-act="copy"]') && now().project === own]]);
}
