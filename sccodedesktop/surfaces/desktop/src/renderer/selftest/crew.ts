/** The self-test's part of one area: members given tasks at the same time, a branch each in the conversation. */

import { bridge } from '../bridge.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, atEnd, openCrew, pause, present, running, setField, show, sizeTo, until, type AreaWalk } from './kit.ts';
import { seen } from './sight.ts';

const $ = <T extends HTMLElement = HTMLElement>(selector: string): T | null => document.querySelector<T>(selector);
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const limb = (name: string): string => `.crew .limb[data-member="${name}"]`;
const text = (selector: string): string => $(selector)?.textContent ?? '';

export const walk: AreaWalk = {
  titles: {
    crew: '四個成員同時：各一條分支', 'crew-four': '四條分支', 'crew-steps': '分支下面是它最近的幾步', 'crew-not-waiting': '不寫「正在等待模型」', 'crew-three': '每條最多三行', 'crew-lit': '一條分支最多亮一步',
    'crew-waits': '一個成員等人批准：原地說明', 'crew-asks': '分支上寫著待批准，不是運行中', 'crew-head-waits': '總行數得出待處理', 'crew-to-card': '點它到輸入框上的那張卡',
    'crew-still': '分支只往下長：前面的不動', 'crew-firm': '第一條分支的位置沒變',
    'crew-telling': '正在給一個成員寫補充，它做完了', 'crew-tell-ended': '它從進行中到了已結束', 'crew-tell-kept': '寫到一半的字還在', 'crew-tell-keys': '焦點還在輸入框裡',
    'crew-done': '做完：步驟收起，各剩一句結果', 'crew-said': '寫著結果的第一句', 'crew-folded': '步驟都收起了', 'crew-failed': '做不成的寫著未完成和原因', 'crew-named': '沒起名的也對得上', 'crew-plain': '沒有給模型看的英文報告', 'crew-end': '仍在最底部',
    'crew-open': '展開一條：任務、改了哪些文件、完整回答', 'crew-table': '回答按格式畫', 'crew-files': '列出文件',
    'crew-shut': '整組收成一行', 'crew-one-line': '只剩一行',
    'crew-narrow': '480 寬', 'crew-fits': '不出框', 'crew-light': '淺色', 'crew-line': '重新打開會話：成員和前後的思考合在一行，一個成員一格', 'crew-line-one': '只有一行，四格，沒做成的那格是紅的', 'crew-again': '點開那一行：還是同樣的結果', 'crew-kept': '四條都在', 'crew-by-square': '按沒做成的那一格：到它的分支，已展開', 'crew-square-there': '焦點在那條分支上',
    'crew-many': '十五個成員：運行、排隊、待處理、未完成同時都有', 'crew-many-480': '十五個成員，480 寬', 'crew-many-380': '十五個成員，380 寬', 'crew-many-480-en': '十五個成員，480 寬，英文', 'crew-many-380-en': '十五個成員，380 寬，英文',
    'crew-one-told': '一個成員，做到一半收到補充', 'one-told-steps': '分支的步驟還在，仍在運行', 'one-told-row': '補充在它的位置上是一行，寫著「补充」', 'one-told-count': '沒有「2 个成员」',
    'crew-one-back': '它帶著問題交回，答覆後繼續', 'one-back-asked': '第一條分支的結果是它的問題', 'one-back-tag': '新的一條寫著「继续」，步驟在走',
    'crew-one-list': '成員窗口：原來的任務不變，下面是誰說的話', 'one-list-task': '標題還是最初的任務', 'one-list-told': '寫著主會話和繼續',
    'crew-one-done': '全部做完', 'one-done-line': '重新打開：仍是一個成員',
    'crew-head-line': '總行只有一行，不出框；每條分支裡也沒有字疊著字', 'crew-head-says': '每個數都看得到，待處理和未完成寫得全', 'crew-head-aligned': '沒有差一點點沒對上的',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await sizeTo(1000, 860);
    await actions.choose('mode', 'ask');
    await actions.send('并行：四件事');
    await until(() => all('.crew .limb').length === 4, 15_000);
    const top = (): number => Math.round(($(limb('接口'))?.getBoundingClientRect().top ?? 0) - ($('.crew')?.getBoundingClientRect().top ?? 0));
    const began = top();
    /** At most this many steps shown, and lit, in one branch, looked at as it goes. */
    let most = 0;
    let lit = 0;
    const look = setInterval(() => {
      for (const one of all('.crew .limb')) {
        most = Math.max(most, one.querySelectorAll('.lately li').length);
        lit = Math.max(lit, one.querySelectorAll('.lately li.now').length);
      }
    }, 60);
    await until(() => all(`${limb('接口')} .lately li[data-state]`).length >= 2, 10_000);
    await step('crew', [['crew-four', () => all('.crew .limb').length === 4], ['crew-steps', () => all('.crew .lately li[data-state]').length >= 3], ['crew-not-waiting', () => present('.turn-line[data-as="running"]')]]);
    const waits = await until(() => present(`${limb('文档')} .branch-ask`), 10_000);
    await step('crew-waits', [
      ['crew-asks', () => waits && present(`${limb('文档')} .dot.waiting`) && !present(`${limb('文档')} .dot.running`)],
      ['crew-head-waits', () => present('.crew-head .crew-count.wait')],
    ]);
    const fold = $('.capsule .q-fold');
    fold?.click();
    await until(() => present('.capsule .ask-fold'), 2000);
    $(`${limb('文档')} .branch-ask`)?.click();
    const there = await until(() => present('.capsule .ask'), 2000);
    await until(() => all(`${limb('接口')} .lately li[data-state]`).length === 3, 10_000);
    await step('crew-still', [['crew-to-card', () => there], ['crew-firm', () => top() === began]]);
    // Words being written to a member as it ends stay where they are written.
    const its = '.panel [data-member="文档"]';
    $('.tools [data-tool="members"]')?.click();
    await until(() => present(`${its} [data-act="tell"]`), 3000);
    $(`${its} [data-act="tell"]`)?.click();
    await until(() => present(`${its} textarea`), 2000);
    setField(`${its} textarea`, '再补上限流的说明');
    const works = present(`${its} .dot.waiting, ${its} .dot.running`);
    await until(() => (approveAll(), !running()), 60_000);
    await until(() => present(`${its} .dot.ok`), 5000);
    await step('crew-telling', [
      ['crew-tell-ended', () => works && present(`${its} .dot.ok`)],
      ['crew-tell-kept', () => $<HTMLTextAreaElement>(`${its} textarea`)?.value === '再补上限流的说明'],
      ['crew-tell-keys', () => document.activeElement === $(`${its} textarea`)],
    ]);
    $('.panel [aria-label="关闭"]')?.click();
    await until(() => !present('.panel'), 3000);
    clearInterval(look);
    await until(() => all('.crew .limb[data-state="running"], .crew .limb[data-state="waiting"]').length === 0, 5000);
    await openCrew();
    await step('crew-done', [
      ['crew-said', () => text(`${limb('接口')} .branch-said`) === '两处请求没有设超时，已按 5 秒和 10 秒补上。'],
      ['crew-folded', () => !present('.crew .lately')],
      ['crew-three', () => most === 3],
      ['crew-lit', () => lit === 1],
      ['crew-failed', () => /未完成/.test(text(`${limb('依赖')} .branch-meta`)) && text(`${limb('依赖')} .branch-said`).includes('密钥') && !/401/.test(text(`${limb('依赖')} .branch-said`))],
      ['crew-named', () => all('.crew .limb').every((one) => (one.dataset['member'] ?? '') !== '' && ['done', 'failed'].includes(one.dataset['state'] ?? ''))],
      ['crew-plain', () => !/Member |, \d+ steps?/.test(text('.crew'))],
      ['crew-end', atEnd],
    ]);
    $(`${limb('接口')} .branch-line`)?.click();
    await pause(400);
    show('.crew');
    await step('crew-open', [['crew-table', () => present('.branch-whole table')], ['crew-files', () => /crew\/timeouts\.md/.test(text('.branch-whole')) && /crew\/retries\.md/.test(text('.branch-whole'))]]);

    await sizeTo(480, 860);
    await pause(300);
    show('.crew');
    await step('crew-narrow', [['crew-fits', () => all('.crew .branch-row, .crew .branch-said').every((one) => one.getBoundingClientRect().right <= window.innerWidth + 1)]]);
    setPrefs({ theme: 'light' });
    await pause(300);
    await step('crew-light', []);
    setPrefs({ theme: 'dark' });
    await sizeTo(1000, 860);
    $(`${limb('接口')} .branch-line`)?.click();
    $('.crew-head')?.click();
    await pause(400);
    await step('crew-shut', [['crew-one-line', () => !present('.crew .limb')]]);
    $('.crew-head')?.click();
    await pause(300);

    // Shut and opened again: what each came to is read from the record.
    const at = getState().active;
    await actions.close(at);
    await until(() => getState().active !== at, 3000);
    await actions.open(at);
    await until(() => getState().active === at && getState().active !== BENCH && present('.course-line'), 8000);
    await pause(300);
    await step('crew-line', [['crew-line-one', () => all('.course-line').length === 1 && all('.course-line .course-cell').length === 4 && all('.course-line .course-cell.bad').length === 1 && !present('.crew') && !present('.thought')]]);
    await openCrew();
    await step('crew-again', [['crew-kept', () => all('.crew .limb[data-state="done"]').length === 3 && all('.crew .limb[data-state="failed"]').length === 1]]);
    $('.course-button')?.click();
    await until(() => !present('.crew'), 3000);
    $('.course-cell.bad')?.click();
    await until(() => present('.crew .limb'), 3000);
    await pause(400);
    await step('crew-by-square', [['crew-square-there', () => document.activeElement === $(`${limb('依赖')} .branch-line`) && $(`${limb('依赖')} .branch-line`)?.getAttribute('aria-expanded') === 'true']]);

    // One alone: told more at work, back with a question, sent on.
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'trust');
    await actions.send('单个成员：补充后继续');
    const rowOf = (state: string): string => `.crew-one .limb[data-member="接口"][data-state="${state}"]`;
    const toldRow = (): HTMLElement | undefined => all('.step .step-line').find((one) => (one.textContent ?? '').startsWith('补充'));
    // While a turn runs its steps are in its line: opened, they stand a row each.
    await until(() => (text('.turn-line .turn-words') || '').includes('补充'), 15_000);
    $('.turn-line .stretch-line')?.click();
    await until(() => toldRow() !== undefined, 3000);
    await pause(300);
    await step('crew-one-told', [
      ['one-told-steps', () => all(`${rowOf('running')} .lately li[data-state]`).length >= 2],
      ['one-told-row', () => /接口/.test(toldRow()?.textContent ?? '') && /重试的上限/.test(toldRow()?.textContent ?? '')],
      ['one-told-count', () => !present('.crew-head') && all('.crew-one').length === 1],
    ]);
    await until(() => all('.crew-one').length === 2 && all(`${rowOf('running')} .lately li[data-state]`).length >= 1, 15_000);
    await step('crew-one-back', [
      ['one-back-asked', () => text(`${rowOf('done')} .branch-said`).includes('以哪一个为准')],
      ['one-back-tag', () => text(`${rowOf('running')} .branch-again`) === '继续' && present('.crew-one .lately')],
    ]);
    $('.tools [data-tool="members"]')?.click();
    await until(() => present('.panel [data-member="接口"] .mb-said[data-told]'), 5000);
    await pause(300);
    await step('crew-one-list', [
      ['one-list-task', () => text('.panel [data-member="接口"]').includes('核对接口的超时设置')],
      ['one-list-told', () => /主会话 继续：以 10 秒为准/.test(text('.panel [data-member="接口"] .mb-said[data-told]'))],
    ]);
    $('.panel [aria-label="关闭"]')?.click();
    await until(() => !running(), 30_000);
    const one = getState().active;
    await actions.close(one);
    await until(() => getState().active !== one, 3000);
    await actions.open(one);
    await until(() => getState().active === one && present('.stretch-line'), 8000);
    await pause(300);
    await step('crew-one-done', [['one-done-line', () => !/[2-9] 个成员/.test(text('.page-main'))]]);

    // All it can say of them at once, at each width.
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'ask');
    await actions.send('并行：十五件事');
    await until(() => all('.crew-head .crew-count').length === 4, 20_000);
    const { language } = getPrefs();
    /** Nothing of a row stands over what is beside it. */
    const clear = (one: HTMLElement): boolean => [...one.querySelectorAll('.branch-meta > span:last-child, .branch-ask')].every((part) => part.getBoundingClientRect().right <= ((part.matches('.branch-ask') ? part : part.closest('.branch-line'))!.nextElementSibling?.getBoundingClientRect().left ?? Infinity));
    for (const [name, width, tongue] of [['', 1000, 'zh'], ['-480', 480, 'zh'], ['-380', 380, 'zh'], ['-480-en', 480, 'en'], ['-380-en', 380, 'en']] as const) {
      setPrefs({ language: tongue });
      await sizeTo(width, 860);
      $('.crew-head')?.scrollIntoView({ block: 'center' });
      await pause(300);
      const head = $('.crew-head')!;
      const parts = [...head.children].filter((one) => one.localName === 'span') as HTMLElement[];
      const whole = (one: HTMLElement): boolean => (one.matches('.wait, .bad') ? seen(one) === one.textContent : seen(one).startsWith(/\d+/.exec(one.textContent ?? '')![0]));
      console.warn(`the members' heading at ${String(width)}, ${tongue}: ${parts.map(seen).join(' | ')}`);
      await step(`crew-many${name}`, [
        ['crew-head-line', () => parts.every((one) => one.offsetHeight <= head.offsetHeight && one.getBoundingClientRect().right <= head.getBoundingClientRect().right - 12) && all('.crew .branch-row').every(clear)],
        ['crew-head-says', () => parts.length === 5 && parts.every(whole)],
        ['crew-head-aligned', () => aligned('.crew')],
      ]);
    }
    setPrefs({ language });
    await sizeTo(1000, 860);
    await actions.stop(getState().active);
    await until(() => !running(), 10_000);
  },
};
