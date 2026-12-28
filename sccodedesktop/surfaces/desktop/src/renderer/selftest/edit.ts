/** The self-test's walk through changing the project's files: typing, saving, leaving it unsaved, the file changed meanwhile, finding words. */

import { bridge } from '../bridge.ts';
import { readFileDrafts } from '../filedrafts.ts';
import type { FileView } from '../projectfiles.ts';
import { openFile } from '../projectfiles.ts';
import { actions, getState } from '../store.ts';
import { limit } from './card.ts';
import { copied, titles as copyTitles } from './copies.ts';
import { approveAll, pause, present, press, running, setField, sizeTo, until, type AreaWalk } from './kit.ts';

/** The project made for this walk (`selftest-seed/edit.mjs`). */
const OWN = bridge.selftestProject.replace(/[^/\\]+$/, 'editing');
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const project = (): string => getState().sessions[getState().active]?.project ?? '';
const field = (): HTMLTextAreaElement | null => document.querySelector('.fs-field');
/** The words as they are drawn under the field. */
const drawn = (): string => all('.fs-text .txt').map((one) => one.textContent ?? '').join('\n');
const inStep = (): boolean => field() !== null && field()!.value === drawn();
const read = (path: string): Promise<FileView> => bridge.call('changes.read', project(), path) as Promise<FileView>;
const write = (path: string, text: string): Promise<unknown> => bridge.call('changes.test-write', project(), path, text);
const key = async (code: string, held: readonly string[] = []): Promise<void> => {
  await bridge.call('terminal.selftest-key', code, held);
  await pause(40);
};
const COMMAND = bridge.platform === 'darwin' ? 'meta' : 'control';
async function type(text: string): Promise<void> {
  for (const letter of text) await key(letter);
}
/** The window comes to rest where it is: a hand presses what stands still. */
async function atRest(): Promise<void> {
  const place = (): string => JSON.stringify(document.querySelector('.fs-text, .fs-view')?.getBoundingClientRect());
  let before = '';
  await pause(300);
  await until(() => {
    const now = place();
    const still = now === before && document.getAnimations().every((one) => one.playState !== 'running' || one.effect?.getTiming().iterations === Infinity);
    before = now;
    return still;
  }, 5000);
}
/** Twice on the words, as a hand does it: the system chooses the word. */
async function doubleClick(line: number, word: string): Promise<void> {
  const block = document.querySelector('.fs-text .txt')!;
  const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT);
  let before = '';
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = (node.nodeValue ?? '').indexOf(word);
    if (at >= 0 && `${before}${node.nodeValue!.slice(0, at)}`.split('\n').length === line) {
      const range = document.createRange();
      range.setStart(node, at);
      range.setEnd(node, at + word.length);
      const { left, top, width, height } = range.getBoundingClientRect();
      const [x, y] = [left + width / 2, top + height / 2];
      await bridge.call('browser.selftest-mouse', 'mouseMove', x, y);
      for (const n of [1, 2]) {
        await bridge.call('browser.selftest-mouse', 'mouseDown', x, y, n);
        await bridge.call('browser.selftest-mouse', 'mouseUp', x, y, n);
      }
      await until(() => field() !== null, 3000);
      await pause(100);
      return;
    }
    before += node.nodeValue ?? '';
  }
}
const chosen = (): string => field()?.value.slice(field()!.selectionStart, field()!.selectionEnd) ?? '';
const caretTo = (at: number): void => field()?.setSelectionRange(at, at);
const inFront = (): void => void window.dispatchEvent(new Event('focus'));
async function show(path: string): Promise<void> {
  openFile(getState().sessions[getState().active]!, path);
  await until(() => words('.view-head .path-name').includes(path) && (present('.fs-text .txt') || present('.fs-body .empty')), 8000);
  await atRest();
}
const saved = (): Promise<boolean> => until(() => !present('.fs-save'), 5000);

export const walk: AreaWalk = {
  titles: {
    ...copyTitles,
    'edit-begin': '雙擊一個值：開始編輯，那個詞選中着',
    'begin-field': '輸入框和上色的字疊在一起，光標在裡面',
    'begin-word': '選中的是雙擊的那個詞',
    'begin-same': '輸入框和上色的字一樣',
    'edit-typed': '改了值、換行跟着縮進：上色的字一起變，標題和底部說未保存',
    'typed-in-step': '打字之後，輸入框和上色的字一樣',
    'typed-coloured': '改過的行仍有顏色',
    'typed-indent': '回車之後的新行和上一行對齊',
    'typed-unsaved': '標題後寫著未保存',
    'typed-fits': '小窗裡沒有橫向溢出',
    'edit-compose': '輸入法：選字之前拼音也看得見，不誤當成快捷鍵',
    'compose-shown': '正在拼的字在紙上',
    'edit-kept': '窗口關了：右側還有它，記號是未保存',
    'kept-mark': '右側的一顆帶空心點',
    'kept-disk': '磁盤上的文件沒動',
    'edit-back': '再打開：字還在，不在編輯狀態；文件樹裡也有記號',
    'back-text': '改過的字還在',
    'back-tree': '文件樹裡是空心點',
    'edit-undone': '再進入編輯，撤銷能一直退回到保存過的樣子',
    'undone-none': '退到底就沒有未保存的修改',
    'edit-saved': '保存：記號沒了，磁盤上是新的',
    'saved-disk': '磁盤上的字是改過的',
    'saved-stays': '保存後仍在編輯',
    'edit-told': '下一問之前，模型知道人改了哪些行',
    'told-lines': '說了文件和行',
    'edit-clash': '同一個文件在磁盤上變了：說明白，兩邊沒重疊時可以合併',
    'clash-said': '寫明磁盤上已被修改',
    'clash-both': '有「合并两边的修改」',
    'clash-disk': '磁盤上的沒有被覆蓋',
    'edit-merged': '合併：兩邊的改動都在，仍要自己保存',
    'merged-both': '兩邊的字都在',
    'edit-compare': '同一行兩邊都改了：保存被攔下，兩個版本並排給人選',
    'compare-shown': '兩個版本都看得見',
    'compare-no-both': '重疊時不提供合併',
    'compare-disk': '磁盤上的沒有被覆蓋',
    'edit-mine': '選「覆盖磁盘上的版本」：寫的是我的',
    'mine-disk': '磁盤上是我的版本',
    'edit-gone': '改着的文件被刪了：可以重新創建或放棄',
    'gone-said': '寫明已刪除',
    'gone-again': '重新創建後文件回來了',
    'edit-find': '在文件中查找：命中標出來，寫第幾處',
    'find-count': '寫明第幾處、共幾處',
    'find-chosen': '關掉後，那一處在輸入框裡選中着',
    'edit-encoding': 'GBK、Windows 換行的文件：保存後編碼和換行都沒變',
    'encoding-same': '編碼還是 GBK，換行還是 CRLF',
    'edit-line': '在文件末尾按 Enter 再保存，接著打：先是末行沒有換行的文件，再是平常的文件',
    'line-kept': '保存以後新的一行還在，光標還在那一行；磁盤上和原來寫的一樣',
    'line-went': '接著打的字在新的一行',
    'edit-long': '五千行的文件：打字、換行都在一幀之內',
    'long-letter': '打一個字母不超過 16 毫秒',
    'long-line': '中間加一行不超過 16 毫秒',
    'long-in-step': '上色的字跟得上',
    'edit-packed': '一行太長的文件：只能看，寫明原因',
    'packed-said': '寫明為什麼不能編輯',
    'packed-none': '沒有「编辑」',
    'edit-light': '淺色、鋪滿',
    'edit-narrow': '窄窗口裡的衝突',
    'narrow-fits': '沒有橫向溢出',
    'drafts-again': '應用重新打開時，未保存的修改讀得回來',
  },
  async run({ step }) {
    await actions.newSession(OWN);
    await sizeTo();
    await show('edit/server.ts');
    // ---- begin, type
    await doubleClick(6, '5000');
    await step('edit-begin', [
      ['begin-field', () => document.activeElement === field() && field() !== null],
      ['begin-word', () => chosen() === '5000'],
      ['begin-same', inStep],
    ]);
    await type('8000');
    await key('End');
    await key('Enter');
    await type('keep: true,');
    await until(() => all('.fs-text .hljs-literal').some((one) => one.textContent === 'true'), 3000);
    await step('edit-typed', [
      ['typed-in-step', inStep],
      ['typed-coloured', () => all('.fs-text .hljs-number').some((one) => one.textContent === '8000')],
      ['typed-indent', () => field()?.value.includes('  timeoutMs: 8000,\n  keep: true,\n  retries') === true],
      ['typed-unsaved', () => document.querySelector('.view-head .mod.unsaved')?.textContent === '未保存' && present('.fs-save')],
      ['typed-fits', () => all('.fs, .fs-view, .view-head, .fs-foot').every((element) => element.scrollWidth <= element.clientWidth + 1)],
    ]);
    // ---- an input method
    caretTo(field()!.value.indexOf('世界'));
    await bridge.call('changes.test-compose', 'xin de', undefined);
    await pause(100);
    const composing = drawn().includes('你好，xin de世界') && inStep();
    await step('edit-compose', [['compose-shown', () => composing]]);
    await bridge.call('changes.test-compose', undefined, '新的');
    await pause(100);
    // ---- the window closed with it, and opened again
    await key('Escape');
    const left = field() === null && present('.panel');
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await until(() => present('.side-strip [data-tool="files"] .dot.unsaved'), 3000);
    const onDisk = await read('edit/server.ts');
    await step('edit-kept', [
      ['kept-mark', () => left && present('.side-strip [data-tool="files"] .dot.unsaved')],
      ['kept-disk', () => onDisk.text?.includes('timeoutMs: 5000') === true],
    ]);
    click('.side-strip [data-tool="files"]');
    await until(() => present('.fs-text .txt'), 5000);
    click('.panel [data-act="full"]');
    await until(() => present('.fs.wide .tree-row'), 5000);
    await step('edit-back', [
      ['back-text', () => field() === null && drawn().includes('timeoutMs: 8000') && drawn().includes('你好，新的世界')],
      ['back-tree', () => all('.tree-row').some((one) => one.querySelector('.nm')?.textContent === 'server.ts' && one.querySelector('.mod.unsaved') !== null)],
    ]);
    // ---- undone to what is saved, and done again
    click('[data-act="edit"]');
    await until(() => field() !== null, 3000);
    document.execCommand('undo');
    await pause(200);
    await step('edit-undone', [['undone-none', () => !present('.fs-save') && drawn().includes('timeoutMs: 5000') && inStep()]]);
    document.execCommand('redo');
    await until(() => present('.fs-save'), 2000);
    await key('s', [COMMAND]);
    await saved();
    const written = await read('edit/server.ts');
    await step('edit-saved', [
      ['saved-disk', () => written.text?.includes('  timeoutMs: 8000,\n  keep: true,\n') === true && written.text.includes('你好，新的世界') && written.text.endsWith('}\n')],
      ['saved-stays', () => field() !== null && !present('.mod.unsaved') && words('.fs-foot').includes('已保存')],
    ]);
    await key('Escape');
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await actions.send('self-test edit: what do you know?');
    await until(running, 10_000);
    await until(() => (approveAll(), !running()), 30_000);
    await step('edit-told', [['told-lines', () => /edit[\\/]server\.ts \(lines 6-7, 11\)/.test(words('.chat .msg.agent'))]]);

    // ---- changed on the disk meanwhile, elsewhere in it
    await show('edit/server.ts');
    await doubleClick(5, '8080');
    await type('9090');
    const theirs = (written.text ?? '').replace('  return', '  // 由另一个程序加入\n  return');
    await write('edit/server.ts', theirs);
    inFront();
    await until(() => present('.fs-clash'), 5000);
    const untouched = await read('edit/server.ts');
    await step('edit-clash', [
      ['clash-said', () => words('.fs-clash').includes('磁盘上已被修改')],
      ['clash-both', () => present('.fs-clash [data-act="both"]')],
      ['clash-disk', () => untouched.text === theirs],
      ['typed-in-step', inStep],
    ]);
    await sizeTo(520, 760);
    await step('edit-narrow', [['narrow-fits', () => all('.fs, .fs-view, .view-head, .fs-foot, .fs-clash').every((element) => element.scrollWidth <= element.clientWidth + 1)]]);
    await sizeTo();
    click('.fs-clash [data-act="both"]');
    await until(() => !present('.fs-clash'), 3000);
    await step('edit-merged', [['merged-both', () => present('.fs-save') && field()?.value.includes('port: 9090') === true && field()!.value.includes('由另一个程序加入') && inStep()]]);
    // ---- the same line on both sides
    field()?.focus();
    await write('edit/server.ts', theirs.replace('port: 8080', 'port: 7070'));
    await key('s', [COMMAND]);
    await until(() => present('.fs-compare .dr'), 5000);
    const other = await read('edit/server.ts');
    await step('edit-compare', [
      ['compare-shown', () => words('.fs-compare').includes('7070') && words('.fs-compare').includes('9090')],
      ['compare-no-both', () => !present('.fs-clash [data-act="both"]')],
      ['compare-disk', () => other.text?.includes('port: 7070') === true],
    ]);
    click('.fs-clash [data-act="mine"]');
    await saved();
    const mine = await read('edit/server.ts');
    await step('edit-mine', [['mine-disk', () => mine.text?.includes('port: 9090') === true && !present('.fs-clash') && !present('.fs-compare')]]);

    // ---- finding words
    await until(() => field() !== null, 2000);
    field()?.focus();
    caretTo(0);
    await key('f', [COMMAND]);
    await until(() => present('.fs-finder input'), 3000);
    setField('.fs-finder input', 'server');
    await pause(200);
    await key('Enter');
    await step('edit-find', [['find-count', () => /^2\/\d$/.test(words('.fs-finder .cnt'))]]);
    await key('Escape');
    await pause(200);
    const found = document.activeElement === field() && chosen() === 'server' && field()!.selectionStart > 0;

    // ---- an older encoding, and Windows line ends
    await show('edit/价格.csv');
    await doubleClick(2, '299');
    await type('259');
    await key('s', [COMMAND]);
    await saved();
    const prices = await read('edit/价格.csv');
    await step('edit-encoding', [
      ['find-chosen', () => found],
      ['encoding-same', () => prices.encoding === 'gbk' && prices.text === '品名,单价\r\n键盘,259\r\n鼠标,99\r\n'],
    ]);

    // ---- a line begun at the end, saved, and gone on with: in a file whose last line has no end, then in one like any other
    const whole = (await read('edit/gone.txt')).text ?? '';
    await write('edit/gone.txt', 'one');
    await show('edit/gone.txt');
    await until(() => drawn() === 'one', 5000);
    await doubleClick(1, 'one');
    await key('End');
    const lines: string[] = [];
    const lineAfter = async (next: string): Promise<void> => {
      await key('Enter');
      await key('s', [COMMAND]);
      await saved();
      // Read again by now.
      await pause(400);
      lines.push(`${String(field()?.value)}|${String(field()?.selectionStart)}|${String((await read('edit/gone.txt')).text)}`);
      await type(next);
    };
    await lineAfter('two');
    await key('s', [COMMAND]);
    await saved();
    await pause(400);
    await lineAfter('three');
    await key('s', [COMMAND]);
    await saved();
    const ends = await read('edit/gone.txt');
    await step('edit-line', [
      ['line-kept', () => lines.join() === 'one\n|4|one\n,one\ntwo\n|8|one\ntwo\n\n'],
      ['line-went', () => field()?.value === 'one\ntwo\nthree' && ends.text === 'one\ntwo\nthree\n' && !present('.mod.unsaved') && inStep()],
    ]);
    await key('Escape');
    await write('edit/gone.txt', whole);
    inFront();
    await until(() => drawn() === whole.trimEnd(), 5000);

    // ---- a file taken away meanwhile
    await show('edit/gone.txt');
    await doubleClick(1, 'one');
    await type('1');
    await actions.send('self-test edit: remove');
    await until(running, 10_000);
    await until(() => (approveAll(), !running()), 30_000);
    await until(() => present('.fs-clash'), 5000);
    await step('edit-gone', [['gone-said', () => words('.fs-clash').includes('已从磁盘上删除')]]);
    click('.fs-clash [data-act="mine"]');
    await saved();
    const again = await read('edit/gone.txt').catch(() => undefined);

    // ---- five thousand lines
    await show('edit/long.ts');
    click('.panel [data-act="full"]');
    await pause(300);
    click('[data-act="edit"]');
    await until(() => field() !== null, 5000);
    await until(() => present('.fs-text .hljs-keyword'), 5000);
    const middle = field()!.value.indexOf('value2500');
    field()!.setSelectionRange(middle, middle);
    document.querySelector('.fs-text')!.scrollTop = 2490 * 20;
    await pause(300);
    const took = async (put: string): Promise<readonly [number, number]> => {
      const times: number[] = [];
      for (let n = 0; n < 15; n += 1) {
        const begun = performance.now();
        document.execCommand('insertText', false, put);
        // What is drawn after the letter: the page's own work and the laying out.
        await Promise.resolve();
        document.querySelector('.fs-text')!.getBoundingClientRect();
        times.push(performance.now() - begun);
        await new Promise(requestAnimationFrame);
      }
      times.sort((a, b) => a - b);
      return [times[Math.floor(times.length / 2)]!, times[Math.floor(times.length * 0.9)]!];
    };
    const [letter, line] = [await took('x'), await took('\n')];
    await step('edit-long', [
      ['gone-again', () => again?.text === '1\ntwo\n'],
      limit('long-letter', `一個字母 ${letter[0].toFixed(1)} 毫秒`, () => letter[0] <= 16),
      limit('long-line', `一行 ${line[0].toFixed(1)} 毫秒`, () => line[0] <= 16),
      ['long-in-step', inStep],
      [`量到（中間值、十次裡九次）：一個字母 ${letter.map((ms) => ms.toFixed(1)).join('、')} 毫秒，一行 ${line.map((ms) => ms.toFixed(1)).join('、')} 毫秒`, () => true],
    ]);
    click('.fs-save .btn.quiet');
    await saved();
    await key('Escape');

    await show('edit/packed.js');
    await step('edit-packed', [
      ['packed-said', () => words('.fs-foot').includes('个字符，不能在此编辑')],
      ['packed-none', () => !present('[data-act="edit"]')],
    ]);
    // ---- the other theme, and what another start would find
    await show('edit/server.ts');
    const { setPrefs } = await import('../prefs.ts');
    setPrefs({ theme: 'light' });
    await doubleClick(6, '8000');
    await type('6000');
    await step('edit-light', [['typed-in-step', inStep]]);
    setPrefs({ theme: 'dark' });
    await pause(400);
    const base = await new Promise<IDBDatabase>((done) => (indexedDB.open('sccode-files').onsuccess = (event) => done((event.target as IDBOpenDBRequest).result)));
    const kept = await new Promise<unknown[]>((done) => (base.transaction('drafts').objectStore('drafts').getAll().onsuccess = (event) => done((event.target as IDBRequest<unknown[]>).result)));
    const one = { project: project(), path: 'edit/gone.txt', was: 'x', base: 'a', text: 'b', ends: '\n', closed: true };
    await new Promise((done) => (base.transaction('drafts', 'readwrite').objectStore('drafts').put(one, `${one.project}\n${one.path}`).onsuccess = done));
    await readFileDrafts();
    await pause(100);
    const back = all('.tree-row').some((row) => row.querySelector('.nm')?.textContent === 'gone.txt' && row.querySelector('.mod.unsaved') !== null);
    await step('drafts-again', [['drafts-again', () => kept.length === 1 && (kept[0] as { text: string }).text.includes('6000') && back]]);
    base.close();
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await copied(step, OWN);
    await actions.newSession(bridge.selftestProject);
  },
};
