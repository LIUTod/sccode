/** The self-test's part of one area: what it knows: notes, finding earlier sessions, keeping by itself (`selftest-seed/memory.mjs`). */

import { bridge } from '../bridge.ts';
import { notes } from '../notes.ts';
import { showMemory, toggleSmallWindow } from '../panels.tsx';
import { NO_BACKING, setPrefs } from '../prefs.ts';
import { openSettings } from '../settings/nav.ts';
import { wallState } from '../settings/wall.ts';
import { actions, BENCH, getState } from '../store.ts';
import { openSessions } from '../sessionsview.ts';
import { aligned } from './aligned.ts';
import { approveAll, pause, present, press, running, setField, until, sizeTo, type AreaWalk } from './kit.ts';
import { plain } from './sight.ts';

const seen = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)].filter((one) => one.getClientRects().length > 0);
const click = (selector: string): void => seen(selector)[0]?.click();
const text = (selector: string): string => seen(selector).map((one) => one.textContent ?? '').join('\n');
const rows = (): HTMLElement[] => seen('.mem-note');
const rowOf = (words: string): HTMLElement | undefined => rows().find((row) => (row.textContent ?? '').includes(words));
/** A part of the page, by the words its name begins with. */
const part = (name: string): HTMLElement | undefined => seen('.panel .part').find((one) => (one.querySelector('h4')?.textContent ?? '').startsWith(name));
const project = (): HTMLElement | undefined => part('项目');
const openNote = async (words: string): Promise<void> => {
  const head = rowOf(words)?.querySelector<HTMLElement>('.mem-head[aria-expanded="false"]');
  head?.click();
  await pause(120);
};
/** Every part shown whole. */
const all = async (): Promise<void> => {
  for (const one of seen('.panel .show-all')) one.click();
  await pause(120);
};
const key = (selector: string, name: string): void => void seen(selector)[0]?.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true }));
const act = (words: string, what: string): void => rowOf(words)?.querySelector<HTMLElement>(`[data-act="${what}"]`)?.click();

export const walk: AreaWalk = {
  titles: {
    'memory-told': '打開一個會話：上次以後自動記錄了幾條筆記，一行',
    'told-line': '寫著 2 條，沒有點開',
    'memory-told-open': '點開：每條是什麼、關於什麼、來自哪個會話；撤銷了一條',
    'told-undone': '那條筆記不在文件裡了，留在原處，可以恢復',
    'told-back': '恢復後兩條都在文件裡',
    'told-over': '說了話以後，那一行不在了',
    'memory-told-there': '打開一個以前的會話：剛自動記錄的一條，在對話的最後，淺色，640 寬',
    'memory-told-there-dark': '回到那個會話，那一行還在',
    'told-new': '只說新的這一條',
    'told-once': '換一個會話，不再說一遍',
    'memory-found': '新會話：找到講同一件事的會話，一行，點開是哪幾個',
    'found-line': '那一行寫著找到幾個',
    'found-open': '點開列出會話、日期、說過的話',
    'memory-notes': '記憶窗口：三頁在左，筆記分成「項目」「協作」「用戶」，這個項目的在最前，各說明用在哪裡',
    'notes-pages': '左邊是筆記、工作方式、變更記錄，沒有技能',
    'notes-parts': '每一塊有名字、條數、用途，項目在最前；人的原話就在筆記下面，不用點開',
    'notes-there': '最近的在前，手動添加的標出來',
    'notes-first': '第一條筆記離窗口內容的頂部不到 260，說記不成的那一行也算在內',
    'notes-aligned': '一列字從一條線開始，右邊對齊，一行的字同一基線', 'notes-plain': '一眼看得過來',
    'notes-wide': '1440 寬',
    'notes-few': '多的一塊先列前面幾條，下面一行「顯示全部」',
    'memory-open': '點開一條：出處、依據的文件、原話，編輯和刪除',
    'notes-files': '依據的文件變了、刪了，寫在筆記上',
    'notes-from': '出處是會話的名字和輪數；會話刪了就說刪了',
    'memory-adding': '添加筆記：內容、適用範圍、種類',
    'adding-focus': '表單在眼前，光標在內容裡，保存要等有字',
    'memory-added': '手動記一條：在那一塊的最上面，標「手动添加」',
    'note-added': '第一行是剛記的，表單收起，焦點在它上面',
    'memory-twice': '同樣的再記一次：說已有，不記',
    'note-twice': '寫著已有相同的筆記',
    'line-gone': 'Esc 收起表單，焦點回到「添加笔记」，窗口還在',
    'memory-out': '刪除一條：留在原處，可以撤銷',
    'note-gone': '那一行劃掉，焦點在「撤销」',
    'note-back': '撤銷後回到原來的位置',
    'memory-editing': '編輯一條長的：輸入框隨內容變高，原話保留',
    'note-editing': '輸入框打開，寫明原話和出處保留',
    'note-edited': '改了內容，原話還在，標「手动修改」',
    'memory-upkeep': '記錄與整理：自動記錄、查找以前的會話、上次整理、更正重複率、筆記文件、已停用的筆記',
    'upkeep-lines': '各一行，說明現在怎樣；自動做的兩件，開關就在行尾',
    'upkeep-failing': '記不成時，頁頂寫著從什麼時候起、為什麼，旁邊能換模型；記得成就沒有這一行',
    'upkeep-retired': '已停用的筆記點開才列出，不能改',
    'memory-search': '搜索：字標出來，沒有匹配的塊不顯示',
    'search-marks': '只剩有這個字的，字標亮',
    'memory-search-none': '搜不到：說沒有，可以清除條件',
    'search-none': '一句話和一個按鈕',
    'memory-tidied': '整理結果：合併、移動、停用，各是哪幾條',
    'tidied-groups': '三組都在，停用的寫著原因，沒做的寫著幾項',
    'tidied-back': '撤銷本次整理後寫「已撤销」，按鈕沒了',
    'tidied-way': '返回後焦點在「上次整理」',
    'memory-tidying': '立即整理：按鈕等著，做完換成這次的結果',
    'tidying-done': '合併了一條',
    'memory-kept': '靜下來的會話：自動記下的一條，有原話和出處',
    'kept-there': '標「自动记录」，原話是人說的',
    'kept-mended': '記成了一條，頁頂「未能记录」那一行不在了',
    'memory-other': '換看另一個項目的筆記：還沒有筆記的樣子',
    'other-empty': '寫著暫無筆記，那一塊的名字換成那個項目',
    'other-back': '換回來，筆記還在',
    'memory-back': '換回本項目',
    'memory-stays': '管整個應用的窗口沒有「靠右」',
    'docked-fits': '沒有橫向溢出',
    'memory-search-open': '記憶窗口開著，搜索裡選一條手寫的筆記', 'search-stays': '窗口還開著',
    'memory-search-code': '全局搜索找到筆記：反引號裡的字畫成代碼，找的字標出來',
    'search-code': '有代碼樣式和標出的字，不顯示反引號',
    'memory-light': '淺色主題',
    'memory-wall': '有壁紙時',
    'memory-480': '窄窗口（480）',
    'memory-380': '更窄（380）',
    'memory-english': '英文界面',
    'new-in-line': '有點的和沒有點的，字從同一處開始',
    'memory-kind': '只看決定',
    'kind-only': '留下的都是決定，數量少了',
    'memory-empty': '還沒有筆記',
    'empty-said': '說會記什麼；自動記錄關著時只說暂无笔记',
    'memory-drop-ask': '做事時發現兩條筆記過時：自己記的直接停用，人手動加的先問',
    'drop-own': '自己記的那條不用問，已經不在文件裡',
    'drop-asks': '問的是哪一條、是什麼性質',
    'memory-dropped': '批准以後',
    'drop-said': '步驟寫著停用筆記',
    'memory-again': '關了再開',
    'again-there': '還在上次那一頁',
    'memory-new': '再打開時，上次看過以後自動記錄的筆記前有一個點',
    'new-marks': '只有自動記錄的有，手寫的沒有',
    'memory-many': '兩百四十條筆記',
    'many-shown': '先列五條，按一下全部；眼前以外的不排版',
    'memory-keep': '在這裡關掉「自动记录」：設置裡同一個開關也關了',
    'keep-there': '兩處是同一個設定，改一處另一處跟著',
  },
  async run({ step, failed }) {
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH);
    /** The notes in their files, as the host reads them. */
    const inFiles = async (): Promise<string> => {
      const answer = await actions.ask({ kind: 'notes', project: getState().sessions[getState().active]?.project ?? '' });
      return 'notes' in answer ? [...answer.notes.self.entries, ...(answer.notes.project?.entries ?? [])].map((entry) => entry.text).join('\n') : '';
    };
    const autoRow = (): HTMLElement | undefined => seen('.auto-list li').find((row) => (row.textContent ?? '').includes('migrations/'));
    // Told in the first session opened since: the one the window began with, or this one.
    for (const id of getState().tabs.toReversed()) if (!(await until(() => present('.new-page .auto-notes'), 1500))) actions.activate(id);
    await step('memory-told', [['told-line', () => text('.new-page .auto-notes').includes('自动记录了 2 条笔记') && !present('.auto-list')]]);
    click('.auto-notes .link');
    await until(() => autoRow() !== undefined, 2000);
    autoRow()?.querySelector<HTMLElement>('.btn')?.click();
    await until(() => autoRow()?.className === 'gone', 5000);
    const without = await inFiles();
    await step('memory-told-open', [['told-undone', () => !without.includes('migrations/') && text('.auto-list li.gone').includes('恢复') && seen('.auto-list li').length === 2]]);
    autoRow()?.querySelector<HTMLElement>('.btn')?.click();
    await until(() => autoRow()?.className === '', 5000);
    const restored = (await inFiles()).includes('migrations/');
    // About what an earlier session was about: said once, before the answer. A home just made is read through first.
    for (let tries = 0; tries < 60; tries += 1) {
      const answer = await actions.ask({ kind: 'search', query: 'Safari' });
      if ('hits' in answer && answer.hits.length > 0) break;
      await pause(250);
    }
    await actions.send('登录页在 Safari 里又白屏了，脚本还是上次那个目标吗');
    await until(running, 5000);
    await until(() => !running() && present('.chat .link[aria-controls]'), 15_000);
    click('.chat .link[aria-controls]');
    await until(() => present('.found-list'), 3000);
    await step('memory-found', [
      ['found-line', () => /找到 \d+ 个相关会话/.test(text('.chat'))],
      ['told-back', () => restored],
      ['told-over', () => !present('.auto-notes')],
      ['found-open', () => /Safari/.test(text('.found-list')) && seen('.found-row time').length > 0],
    ]);

    click('.rail-btn[data-tool="memory"]');
    await until(() => (project()?.querySelectorAll('.mem-note').length ?? 0) > 3, 5000);
    const top = (): number => (rows()[0]?.getBoundingClientRect().top ?? 1e6) - (document.querySelector('.panel-body')?.getBoundingClientRect().top ?? 0);
    const inProject = (): HTMLElement[] => [...(project()?.querySelectorAll<HTMLElement>('.mem-note') ?? [])];
    await step('memory-notes', [
      ['notes-pages', () => seen('.panel [data-section]').map((one) => one.dataset['section']).join(' ') === 'notes ways grown'],
      ['notes-parts', () => ['用户', '协作', '项目'].every((name) => part(name)?.querySelector('.part-head > p') != null) && seen('.panel .part')[0] === project() && seen('.panel .mem-origin').length === 0 && /「.+」/.test(text('.panel .mem-body > small'))],
      ['notes-first', () => top() < 260],
      ['notes-aligned', () => aligned('.panel')],
      ['notes-plain', () => plain('memory, notes')],
      ['notes-few', () => inProject().length === 5 && /显示全部 \d+ 条/.test(project()?.textContent ?? '')],
      ['notes-there', () => (inProject()[0]?.textContent ?? '').includes('冒烟测试') && (inProject()[0]?.textContent ?? '').includes('手动添加')],
    ]);
    await sizeTo(1440, 860);
    await step('notes-wide', [['notes-aligned', () => aligned('.panel')]]);
    await sizeTo();
    await all();
    const states = text('.mem-note');
    await openNote('默认每页 20 条');
    const said = text('.mem-more');
    await openNote('vitest');
    const rests = text('.mem-more');
    await openNote('由运维提供');
    const gone = text('.mem-more');
    await openNote('默认每页 20 条');
    rowOf('默认每页 20 条')?.scrollIntoView({ block: 'center' });
    await step('memory-open', [
      ['notes-files', () => /依据的文件已变更/.test(states) && /依据的文件已删除/.test(states) && /依据 README\.md/.test(rests)],
      ['notes-from', () => /「给列表加分页」第 2 轮/.test(said) && /默认每页 20 条就行/.test(said) && (/来自已删除的会话/.test(gone) || /排查内存上涨/.test(gone))],
    ]);

    // The window may not be the system's own in front: asked of the page, not of `:focus`.
    const writing = (): boolean => document.activeElement?.matches('.mem-form textarea') === true;
    click('[data-act="add"]');
    await until(writing, 3000);
    await step('memory-adding', [['adding-focus', () => writing() && (seen('.mem-form .btn.primary')[0] as HTMLButtonElement | undefined)?.disabled === true && (document.querySelector('.mem-form')?.getBoundingClientRect().top ?? 1e6) < 400]]);
    const inform = (name: string): void => seen('.mem-form [role="radio"]').find((one) => one.textContent === name)?.click();
    const write = async (words: string): Promise<void> => {
      setField('.mem-form textarea', words);
      inform('项目');
      await pause(60);
      key('.mem-form textarea', 'Enter');
    };
    await write('接口的错误码统一写在 `src/errors.ts`');
    await until(() => !present('.mem-form') && rowOf('错误码') !== undefined, 8000);
    await pause(100);
    await step('memory-added', [['note-added', () => (inProject()[0]?.textContent ?? '').includes('错误码') && (inProject()[0]?.textContent ?? '').includes('手动添加') && inProject()[0]?.contains(document.activeElement) === true]]);
    click('[data-act="add"]');
    await until(() => present('.mem-form textarea'), 3000);
    await write('接口的错误码统一写在 `src/errors.ts`');
    await until(() => present('.mem-form [role="alert"]'), 5000);
    await step('memory-twice', [['note-twice', () => text('.mem-form').includes('已有相同的笔记')]]);
    key('.mem-form textarea', 'Escape');
    await until(() => !present('.mem-form'), 3000);
    await pause(60);
    const back = (document.activeElement as HTMLElement | null)?.dataset['act'] === 'add' && present('.panel');

    await all();
    const before = rows().map((row) => row.dataset['line']);
    if (rowOf('默认每页 20 条')?.querySelector('.mem-more') === null) await openNote('默认每页 20 条');
    act('默认每页 20 条', 'out');
    await until(() => seen('.mem-note.gone').length === 1, 8000);
    seen('.mem-note.gone')[0]?.scrollIntoView({ block: 'center' });
    await step('memory-out', [['note-gone', () => (document.activeElement as HTMLElement | null)?.dataset['act'] === 'back' && seen('.mem-note.gone')[0]?.textContent?.includes('默认每页 20 条') === true]]);
    act('默认每页 20 条', 'back');
    await until(() => seen('.mem-note.gone').length === 0, 8000);
    const after = rows().map((row) => row.dataset['line']);

    await openNote('Safari 15.4');
    act('Safari 15.4', 'edit');
    await until(() => present('.mem-edit textarea'), 3000);
    seen('.mem-edit')[0]?.scrollIntoView({ block: 'center' });
    await step('memory-editing', [
      ['line-gone', () => back],
      ['note-back', () => before.length > 5 && before.join('\n') === after.join('\n')],
      ['note-editing', () => /原文「.+」和出处保留/.test(text('.mem-foot')) && (seen('.mem-edit textarea')[0]?.offsetHeight ?? 0) > 50],
    ]);
    setField('.mem-edit textarea', '浏览器最低支持 Safari 16；构建目标写在 `vite.config.ts` 的 `build.target`');
    key('.mem-edit textarea', 'Enter');
    await until(() => !present('.mem-edit') && rowOf('Safari 16') !== undefined, 8000);
    const edited = rowOf('Safari 16')?.textContent ?? '';

    const upkeep = (): string => part('记录和整理')?.textContent ?? '';
    part('记录和整理')?.querySelector<HTMLElement>('.part-more > button')?.click();
    await pause(200);
    part('记录和整理')?.scrollIntoView({ block: 'end' });
    await step('memory-upkeep', [
      ['note-edited', () => edited.includes('手动修改') && edited.includes('改用旧语法的构建目标')],
      ['upkeep-lines', () => /近 7 天记录 \d+ 条/.test(upkeep()) && /合并 1 条，移动 1 条，停用 1 条/.test(upkeep()) && /\d+%（\d+ \/ \d+）/.test(upkeep()) && [...(part('记录和整理')?.querySelectorAll('.switch') ?? [])].map((one) => `${one.closest('[data-act]')?.getAttribute('data-act') ?? ''} ${one.getAttribute('aria-checked') ?? ''}`).join() === 'keep true,lookBack true'],
      ['notes-aligned', () => aligned('.panel')],
      ['upkeep-failing', () => /从 .+ 起未能记录 · 模型没有回复：连接被拒绝.*更换模型/.test(text('.mem-failing')) === (notes.get().view?.failing !== undefined)],
      ['upkeep-retired', () => part('记录和整理')?.querySelector('.mem-note') != null && part('记录和整理')?.querySelector('[data-act="edit"]') === null],
    ]);

    setField('.mem-find .search', 'pnpm');
    await until(() => present('.mem-note mark'), 3000);
    await step('memory-search', [['search-marks', () => rows().length > 0 && rows().every((row) => row.querySelector('mark') !== null)]]);
    setField('.mem-find .search', '没有这个词');
    await until(() => present('.page-none'), 3000);
    await step('memory-search-none', [['search-none', () => text('.page-none').includes('没有匹配的笔记') && seen('.page-none button').length === 1 && rows().length === 0]]);
    click('.page-none button');
    await until(() => rows().length > 3, 3000);
    const every = rows().length;
    click('.mem-find .choose');
    await until(() => present('[role="option"]'), 2000);
    seen('[role="option"]').find((one) => one.textContent === '决定')?.click();
    await until(() => rows().length > 0 && rows().length < every, 3000);
    await step('memory-kind', [['kind-only', () => rows().length < every && rows().every((row) => /决定 · /.test(row.querySelector('small')?.textContent ?? ''))]]);
    click('.mem-find .choose');
    await until(() => present('[role="option"]'), 2000);
    seen('[role="option"]')[0]?.click();
    await until(() => rows().length === every, 3000);

    click('[data-act="tidied"]');
    await until(() => present('.mem-tidied'), 3000);
    await step('memory-tidied', [['tidied-groups', () => ['合并', '移动', '停用', '1 项未通过检查', '测试环境已换地址'].every((words) => text('.mem-tidied').includes(words))]]);
    click('[data-act="tidy-back"]');
    await until(() => text('.mem-outcome').includes('已撤销'), 8000);
    const undone = text('.mem-outcome').includes('已撤销') && !present('[data-act="tidy-back"]');
    click('.page-name [data-act="back"]');
    await until(() => present('.mem-list'), 3000);
    const way = (document.activeElement as HTMLElement | null)?.dataset['act'] === 'tidied';
    click('[data-act="tidy"]');
    await until(() => upkeep().includes('正在整理'), 2000);
    const waits = seen('[data-act="tidy"]').every((one) => (one as HTMLButtonElement).disabled);
    await until(() => notes.get().busy === undefined, 15_000);
    if (!waits || !upkeep().includes('合并 1 条')) console.warn(`memory: tidying ${waits ? 'waited for' : 'not seen to wait'}, ${String(notes.get().busy)}, then: ${upkeep()}`);
    await step('memory-tidying', [
      ['tidied-back', () => undone],
      ['tidied-way', () => way],
      ['tidying-done', () => waits && upkeep().includes('合并 1 条')],
    ]);

    // The host's beat comes every half minute.
    await until(() => rowOf('导出的文件名带日期') !== undefined, 45_000);
    await openNote('导出的文件名带日期');
    rowOf('导出的文件名带日期')?.scrollIntoView({ block: 'center' });
    await step('memory-kept', [['kept-mended', () => !present('.mem-failing')], ['kept-there', () => (rowOf('导出的文件名带日期')?.textContent ?? '').includes('自动记录') && (rowOf('导出的文件名带日期')?.textContent ?? '').includes('格式一律用 YYYY-MM-DD')]]);

    openSessions({ query: 'vite' });
    const hit = (): HTMLElement | undefined => seen('.hist-row[data-hit^="n:"]').find((one) => one.querySelector('code.told') !== null);
    await until(() => hit() !== undefined, 5000);
    await step('memory-search-code', [['search-code', () => hit()?.querySelector('code.told mark') != null && !(hit()?.textContent ?? '`').includes('`')]]);
    // Written by the person, so there is no conversation to go to: the window of the notes, which is open.
    openSessions({ query: '冒烟测试' });
    const written = (): HTMLElement | undefined => seen('.hist-row[data-hit^="n:"]').find((one) => (one.textContent ?? '').includes('冒烟测试'));
    await until(() => written() !== undefined, 5000);
    const found = written() !== undefined;
    written()?.querySelector<HTMLElement>('.title')?.click();
    await pause(500);
    await step('memory-search-open', [['search-stays', () => found && present('.mem-list')]]);
    // What is looked for stands for a while: nothing of it is left to whoever opens that window next.
    openSessions();
    await until(() => !present('.mem-list'), 3000);
    toggleSmallWindow('memory');
    await until(() => present('.mem-list'), 3000);

    setPrefs({ theme: 'light' });
    await step('memory-light');
    const fits = (): boolean => seen('.panel-body, .sectioned-page, .side-dock').every((one) => one.scrollWidth <= one.clientWidth + 1);
    const dusk = { ...NO_BACKING, kind: 'drawn', id: 'dusk' } as const;
    setPrefs({ backLight: dusk, backDark: dusk });
    await until(() => wallState.get().shown, 4000);
    await pause(300);
    await step('memory-wall', [['notes-aligned', () => aligned('.panel')]]);
    setPrefs({ backLight: NO_BACKING, backDark: NO_BACKING });
    for (const width of [480, 380]) {
      await sizeTo(width);
      await step(`memory-${String(width)}`, [['docked-fits', fits], ['notes-aligned', () => aligned('.panel')]]);
    }
    await sizeTo();
    setPrefs({ theme: 'dark' });
    const choose = async (name: string): Promise<void> => {
      click('[data-act="which"]');
      await until(() => present('[role="menu"]'), 3000);
      seen('[role="menuitem"]').find((one) => one.textContent === name || one.textContent?.startsWith(`${name} · `) === true)?.click();
      await pause(400);
    };
    await choose('docs-site');
    await until(() => project()?.textContent?.includes('暂无笔记') === true, 5000);
    project()?.scrollIntoView({ block: 'center' });
    await step('memory-other', [['other-empty', () => project()?.textContent?.includes('暂无笔记') === true && project()?.textContent?.includes('docs-site') === true]]);
    await choose('project');
    await until(() => inProject().length > 3, 5000);
    const there = inProject().length > 3;
    await step('memory-back', [['docked-fits', fits], ['other-back', () => there], ['memory-stays', () => !present('.panel [data-act="dock"]')]]);
    await sizeTo();
    // Kept while that session was in front: told in the next one opened, at the end of what was said.
    const front = getState().active;
    setPrefs({ theme: 'light' });
    await sizeTo(640, 860);
    await actions.open('mem-pages');
    await until(() => present('.auto-notes'), 3000);
    click('.auto-notes .link');
    await until(() => present('.auto-list'), 2000);
    await step('memory-told-there', [
      ['told-new', () => text('.auto-notes').includes('自动记录了 1 条笔记') && text('.auto-list').includes('YYYY-MM-DD')],
      ['docked-fits', () => document.documentElement.scrollWidth <= window.innerWidth],
    ]);
    await actions.open('mem-memory');
    await until(() => getState().active === 'mem-memory' && present('.msg.person, .msg.user, [data-entry]'), 5000);
    const again = present('.auto-notes');
    await actions.open('mem-pages');
    await until(() => present('.auto-notes'), 3000);
    await sizeTo();
    setPrefs({ theme: 'dark' });
    await step('memory-told-there-dark', [['told-once', () => !again && present('.auto-notes')]]);
    actions.activate(front);
    await until(() => present('.mem-list'), 5000);
    setPrefs({ language: 'en' });
    await pause(300);
    await step('memory-english', [['notes-aligned', () => aligned('.panel')]]);
    setPrefs({ theme: 'system', language: 'zh' });
    await pause(100);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    // As if it was last looked at before that session was read through.
    localStorage.setItem('notesLooked', new Date(Date.now() - 60 * 60_000).toISOString());
    showMemory('notes');
    await until(() => present('.mem-new'), 5000);
    const begins = (words: string): number | undefined => rowOf(words)?.querySelector('.mem-text > :not(.mem-new)')?.getBoundingClientRect().left;
    await step('memory-new', [['new-marks', () => rowOf('导出的文件名带日期')?.querySelector('.mem-new') != null && rowOf('冒烟测试')?.querySelector('.mem-new') === null], ['new-in-line', () => begins('导出的文件名带日期') === begins('冒烟测试')], ['notes-aligned', () => aligned('.panel')]]);

    const { view } = notes.get();
    const few = view?.project?.entries ?? [];
    if (view !== null && view?.project !== undefined && few.length > 0) {
      const entries = Array.from({ length: 240 }, (_, at) => ({ ...few[at % few.length]!, text: `${few[at % few.length]!.text}（${String(at + 1)}）`, line: `- ${String(at)}` }));
      notes.set({ view: { ...view, project: { ...view.project, entries } } });
      await until(() => rows().length > 3 && present('.panel .show-all'), 3000);
      const listed = project()?.querySelectorAll('.mem-note').length;
      project()?.querySelector<HTMLElement>('.show-all')?.click();
      await until(() => project()?.querySelectorAll('.mem-note').length === 240, 5000);
      // Laid out whole they make the wheel slow: those out of sight are passed over.
      const page = document.querySelector('.panel .sectioned-page');
      page?.scrollBy({ top: 3000 });
      await pause(200);
      const drawn = [...(project()?.querySelectorAll('.mem-note') ?? [])].filter((one) => one.firstElementChild?.checkVisibility({ contentVisibilityAuto: true }) === true).length;
      if (listed !== 5 || drawn === 0 || drawn > 80) console.warn(`memory: ${String(listed)} listed; ${String(drawn)} of the notes laid out`);
      await step('memory-many', [['many-shown', () => listed === 5 && drawn > 0 && drawn <= 80], ['docked-fits', fits]]);
      // None at all yet: what will be there is said, unless nothing is noted by itself.
      const { failing: _, ...others } = view;
      const none = { ...others, person: { ...view.person, entries: [] }, self: { ...view.self, entries: [] }, retired: { ...view.retired, entries: [] }, project: { ...view.project, entries: [] } };
      notes.set({ view: { ...none, keep: true } });
      await until(() => rows().length === 0, 3000);
      const kept = /暂无笔记。对话中的偏好、决定和更正会自动记录在此。/.test(text('.panel .part-none'));
      await step('memory-empty', [['empty-said', () => kept], ['notes-aligned', () => aligned('.panel')]]);
      notes.set({ view: { ...none, keep: false } });
      await pause(100);
      if (text('.panel .part-none') !== '暂无笔记。') failed('memory-empty', 'empty-said');
      notes.set({ view });
    }

    // One setting in two places.
    const inWindow = (): string | null | undefined => seen('.panel [data-act="keep"] .switch')[0]?.getAttribute('aria-checked');
    click('.panel [data-act="keep"] .switch');
    await until(() => inWindow() === 'false', 5000);
    const off = inWindow() === 'false';
    openSettings('memory', 'keep');
    const row = (): string | null | undefined => seen('.is-settings [data-row="keep"] .switch')[0]?.getAttribute('aria-checked');
    await until(() => row() === 'false', 5000);
    const too = row() === 'false';
    await step('memory-keep', [['keep-there', () => off && too && !present('.mem-list')]]);
    click('.is-settings [data-row="keep"] .switch');
    await until(() => row() === 'true', 5000);
    showMemory('notes');
    if (!(await until(() => inWindow() === 'true', 5000))) failed('memory-keep', 'keep-there');
    // Closed at one page, it opens at that one again.
    click('.panel [data-section="ways"]');
    await until(() => present('.g-ways'), 5000);
    press('Escape');
    await until(() => !present('.panel'), 3000);
    click('.rail-btn[data-tool="memory"]');
    await until(() => present('.panel .sections'), 3000);
    await pause(200);
    await step('memory-again', [['again-there', () => document.querySelector('.panel [data-section="ways"]')?.getAttribute('aria-selected') === 'true' && present('.g-ways')]]);
    click('.panel [data-section="notes"]');
    await until(() => present('.mem-list'), 3000);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // Notes that no longer hold, seen by the agent at work: its own goes at once; one the person wrote waits for them.
    const held = await inFiles();
    await actions.send('核对一下笔记还对不对');
    const card = '.capsule .ask:not(.asking)';
    await until(() => present(card), 20_000);
    await pause(500);
    const kept = await inFiles();
    const first = held.includes('入口说明见') && !kept.includes('入口说明见') && kept.includes('冒烟测试');
    await step('memory-drop-ask', [
      ['drop-own', () => first],
      ['drop-asks', () => text(card).includes('冒烟测试') && text(card).includes('停用手动添加的笔记或更正')],
      ['docked-fits', () => document.documentElement.scrollWidth <= innerWidth],
    ]);
    approveAll();
    await until(() => !running(), 20_000);
    await pause(400);
    const both = !(await inFiles()).includes('冒烟测试');
    seen('.chat .course-cell').at(-1)?.click();
    await pause(500);
    await step('memory-dropped', [['drop-said', () => both && /停用笔记/.test(text('.chat'))]]);
  },
};
