import { bridge } from '../bridge.ts';
import { levelsFor } from '../levels.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { modelName } from '../switches.ts';
import { aligned } from './aligned.ts';
import { TITLES as RIGHT, walkRight } from './asideright.ts';
import { approveAll, armed, box, chat, keyIn, pause, present, running, typeIn, until, type AreaWalk } from './kit.ts';

const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
/** Those that wait, each in its line; the one in hand by its place. */
const lines = (): readonly HTMLElement[] => [...document.querySelectorAll<HTMLElement>('.capsule .waits > .wait-one')];
const inHand = (): number => lines().findIndex((one) => one.classList.contains('on'));
const goLine = (at: number): void => lines()[at]?.querySelector<HTMLButtonElement>('.wait-line')?.click();
/** The answers of the one in hand stand at the two ends of its row, no at the left, yes at the right. */
const atEnds = (): boolean => {
  const row = document.querySelector('.capsule .wait-one.on .wait-keys')?.getBoundingClientRect();
  const [no, yes] = [document.querySelector('.capsule .wait-keys > .btn')?.getBoundingClientRect(), [...document.querySelectorAll('.capsule .wait-keys > .btn')].at(-1)?.getBoundingClientRect()];
  return row !== undefined && no !== undefined && yes !== undefined && Math.abs(no.left - row.left - 8) < 1 && Math.abs(row.right - yes.right - 8) < 1 && Math.abs(no.top - yes.top) < 1;
};
const all = (selector: string): readonly Element[] => [...document.querySelectorAll(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const mac = bridge.platform === 'darwin';
/** A key with ⌘ or Ctrl, in the input or on the window. */
const command = (key: string, target: EventTarget = window): void => void target.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...(mac ? { metaKey: true } : { ctrlKey: true }) }));
/** A long text pasted into the input. */
const paste = (words: string): void => {
  const data = new DataTransfer();
  data.setData('text/plain', words);
  box()?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true }));
};
/** Selects these words in the last answer that holds them, as dragging over them would. */
const select = (words: string): void => {
  const walker = document.createTreeWalker(chat() ?? document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    const at = node.nodeValue?.indexOf(words) ?? -1;
    if (at < 0 || node.parentElement?.closest('.msg.agent') == null) continue;
    const range = document.createRange();
    range.setStart(node, at);
    range.setEnd(node, at + words.length);
    getSelection()?.removeAllRanges();
    getSelection()?.addRange(range);
    chat()?.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
    return;
  }
};
const waiting = (): number => questionsIn(getState(), getState().active).length;

export const walk: AreaWalk = {
  titles: {
    'side-in-line': '字和鍵都在同一條線上',
    'side-kept-foot': '末尾只有一行收尾',
    'side-english-words': '480 寬的英文：氣泡和下面的按鈕都在窗口裡',
    'side-approve-gone-to': '幾項待批准：按第三行，它攤開', 'side-third-open': '攤開的是第三條', 'side-focus-back': '鍵盤回到輸入框',
    'side-answer-acts': '指着一條回答：引用、順便問、複製', 'side-answer-acts-shown': '操作出現了',
    'side-commands': '打 /：每一行寫着可以直接打的命令', 'side-commands-written': '每個動作都有命令', 'side-commands-groups': '按用途分組', 'side-commands-lines': '一條一行，28 高', 'side-commands-columns': '名字、說明、命令各在一條豎線上',
    'side-commands-enter': '往下一條：底部寫明按 Enter 會怎樣', 'side-enter-said': '查找是立即執行', 'side-commands-english': '英文、淺色',
    'side-command-words': '/compact 後面寫要留下的內容', 'side-words-row': '只剩這一條命令', 'side-words-said': '寫明接的是甚麼',
    'side-command-values': '/think 後面：可選的值', 'side-values': '列出每一檔',
    'side-command-unknown': '打錯的命令：最接近的幾個，或當文字發送', 'side-unknown-said': '寫明沒有這項功能', 'side-unknown-nearest': '第一個是最接近的', 'side-path-is-text': '以斜杠開頭的路徑不是命令',
    'side-select': '選中回答裡的一段：引用、順便問', 'side-selbar': '浮出一條操作',
    'side-input': '引用、長文字在輸入框裡，各是一塊', 'side-quote-in': '引用在輸入框裡', 'side-paste-chip': '長文字收成一個標記',
    'side-paste-open': '點開長文字：可以看和改', 'side-paste-words': '全文都在',
    'side-sent': '發出去：引用和長文字在氣泡裡', 'side-quote-said': '氣泡裡是引用的樣子', 'side-paste-said': '長文字收成一個標記，不鋪滿對話',
    'side-find': '⌘F：在會話裡查找，每一處都標出來', 'side-find-count': '寫着第幾處、共幾處', 'side-find-marks': '每一處都標了', 'side-find-next': '到了下一處', 'side-find-closed': 'Esc 收起查找',
    'side-recall': '空輸入框裡按 ↑：上一條說過的話', 'side-recalled': '上一條回到輸入框', 'side-recall-cleared': 'Esc 清空',
    'side-asking': 'Agent 工作時順便問：答案在輸入框上方', 'side-aside-shown': '卡片在輸入框上方', 'side-still-running': '主對話仍在運行', 'side-covers-nothing': '不蓋住對話的最後一行',
    'side-asked': '答完：可以接着問、放入輸入框、轉為會話', 'side-aside-answer': '答案排好了版', 'side-aside-foot': '寫着用量和三個操作',
    'side-follow': '接着問一句', 'side-follow-answer': '兩問兩答',
    'side-queue': '⌘Enter：兩條消息排到本輪之後', 'side-queued': '兩條在輸入框上方', 'side-queue-edit': '取回一條改', 'side-queue-back': '回到了輸入框', 'side-queue-left': '列表裡少一條',
    'side-queue-sent': '本輪結束，排隊的消息自動發出', 'side-queue-gone': '列表清空', 'side-queue-said': '對話裡有這條消息', 'side-aside-apart': '順便問的問答不在對話裡',
    'side-kept': '順便問轉為會話：在新標籤中打開', 'side-kept-tab': '多了一個標籤', 'side-kept-words': '問答都在', 'side-kept-pages': '從主對話來的一行',
    ...RIGHT,
    'side-approve-file': '修改文件：批准卡上是改動本身', 'side-diff': '增減的行都在', 'side-three-lines': '三條一條一行，第一條攤開，寫着 3 项', 'side-all-read': '三條的命令都讀得到', 'side-same-kind': '同類的可以一次批准', 'side-at-ends': '拒絕在左端，批准在右端',
    'side-approve-kept': '指着「本会话」：命令裡會被記住的那段有下劃線', 'side-kept-drawn': '只在指着時有',
    'side-approve-several': '同一步的三條命令一起等：都列出來',
    'side-english': '英文、淺色、480 寬：每個按鈕都放得下', 'side-narrow-ends': '拒絕和批准仍在兩端，同一行',
    'side-approve-second': '批准中間的一條，它下面的那條接上', 'side-next-up': '攤開的是下一條', 'side-two-left': '寫着還有 2 项',
    'side-approve-line': '不攤開，在行尾批准', 'side-line-shown': '走到那裡就看得見', 'side-approve-last': '雙擊只算一次', 'side-once': '最後一條還在等',
    'side-approve-kinds': '推送、命令、無法撤銷的命令、提問一起等', 'side-kinds-said': '每行寫明是什麼事', 'side-kinds-danger': '無法撤銷的在行尾寫明，行尾沒有批准', 'side-kinds-column': '每一條的字都從同一處起', 'side-kinds-apart': '沒有同類的，不出現全部批准', 'side-kinds-one': '對話裡只有一行，寫著幾步待批准和待回答，沒有在動的東西',
    'side-refused': '拒絕了三條：那一行寫明', 'side-refused-count': '寫著 3 步已拒绝，指著看得到是哪三條',
    'side-approve-question': '按提問的那一行：換成提問的卡片', 'side-question-open': '選項在，可以翻回去',
    'side-folded': '收起：批准卡成一行，輸入框照常用', 'side-fold-line': '一行', 'side-fold-controls': '輸入框的按鈕都在',
    'side-receipts': '批准之後：記在那兩步上', 'side-receipt-files': '點開，兩步各寫着已批准；對話裡不另起一行',
    'side-approve-command': '運行命令：標出要批准的那一段', 'side-why': '命令上面是 Agent 自己說的這一步為了什麼', 'side-command-mark': '標出 git push', 'side-rules-both': '一行兩條命令：批准一次，兩條都記得', 'side-danger': '無法撤銷的命令：紅色卡片，一句話寫明後果', 'side-danger-red': '整張是紅色', 'side-danger-said': '寫明刪除甚麼、為甚麼撤銷不了', 'side-danger-two': '只有拒絕和僅批准這一次',
    'side-reason': '寫理由拒絕：理由交給 Agent，對話裡留一行', 'side-reason-kept': '對話裡寫着已拒絕和理由', 'side-not-run': '目錄還在，命令沒有運行',
    'side-light': '淺色主題：紅色卡片', 'side-narrow-card': '窄窗口裡的紅色卡片', 'side-narrow-card-fits': '按鈕都在窗口裡', 'side-narrow': '窄窗口：菜單和卡片都放得下', 'side-narrow-fits': '沒有橫向溢出',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    const first = getState().active;
    await actions.send('side: survey');
    await until(running, 5000);
    await until(() => !running(), 30_000);

    // From the last link of the answer the keyboard goes on into what can be done with it.
    await until(() => present('.foot .line-acts'), 3000);
    await bridge.call('work.focused', true);
    [...document.querySelectorAll<HTMLElement>('.msg.agent .md :is(a, button)')].at(-1)?.focus();
    await bridge.call('terminal.selftest-key', 'Tab', []);
    await until(() => document.activeElement?.closest('.foot .line-acts') != null, 2000);
    await pause(400);
    await step('side-answer-acts', [['side-answer-acts-shown', () => present('.foot .line-acts') && getComputedStyle(document.querySelector('.foot .more')!).opacity === '1' && !present('.msg.agent .answer-acts')]]);
    await bridge.call('work.focused', false);

    // Commands.
    typeIn('/');
    await until(() => present('.fn .fn-item code'), 3000);
    await step('side-commands', [
      ['side-commands-written', () => all('.fn .fn-item').length > 20 && all('.fn .fn-item:not(:has(code))').length === 0],
      ['side-commands-groups', () => all('.fn .fn-group').length >= 4],
      ['side-commands-lines', () => all('.fn .fn-item').every((row) => Math.round(row.getBoundingClientRect().height) === 28) && all('.fn .fn-item').every((row) => row.scrollWidth <= row.clientWidth + 1)],
      ['side-commands-columns', () => [['b', 'left'], ['small', 'left'], ['code', 'right']].every(([part, end]) => new Set(all(`.fn .fn-item ${part!}`).map((one) => Math.round(one.getBoundingClientRect()[end as 'left' | 'right'] * 2))).size === 1)],
      ['side-in-line', () => aligned('.fn')],
    ]);
    // What Enter does to the row in hand, at the foot.
    const enters = text('.fn .fn-enter');
    keyIn('ArrowDown');
    await pause(100);
    keyIn('ArrowDown');
    await until(() => text('.fn .fn-enter') !== enters, 1000);
    await step('side-commands-enter', [['side-enter-said', () => enters !== '' && text('.fn .fn-enter').endsWith('立即执行') && text('.fn .fn-item.on code').startsWith('/find')]]);
    // In another language the window is drawn anew, and the menu with it.
    setPrefs({ language: 'en', theme: 'light' });
    await pause(300);
    typeIn('');
    typeIn('/');
    await until(() => present('.fn .fn-item code'), 3000);
    await step('side-commands-english', [['side-commands-written', () => all('.fn .fn-item').length > 20], ['side-in-line', () => aligned('.fn')], ['side-commands-lines', () => all('.fn .fn-item').every((row) => Math.round(row.getBoundingClientRect().height) === 28)]]);
    setPrefs({ language: 'zh', theme: 'dark' });
    await pause(200);
    typeIn('/compact 接口的约定');
    await pause(200);
    await step('side-command-words', [['side-words-row', () => all('.fn .fn-item').length === 1], ['side-words-said', () => present('.fn .fn-item code i')]]);
    typeIn('/think ');
    await pause(200);
    const levels = levelsFor(getState().settings?.models[modelName(getState().sessions[getState().active]?.model ?? '')], undefined).offered.length;
    // The model of this session may have none to choose from; the menu says so then.
    await step('side-command-values', [['side-values', () => all('.fn .fn-item').length === levels && (levels > 0 || text('.fn').includes('没有匹配的选项'))]]);
    typeIn('/etc/hosts 里有这个域名');
    await pause(200);
    const path = !present('.fn');
    typeIn('/compcat');
    await pause(200);
    await step('side-command-unknown', [['side-unknown-said', () => text('.fn .fn-said').includes('/compcat')], ['side-unknown-nearest', () => text('.fn .fn-item code').includes('/compact')], ['side-path-is-text', () => path]]);
    keyIn('Escape');
    typeIn('');

    // Quoting, and a long text.
    select('上游变慢时，页面会一直等待');
    await until(() => present('.selbar.over-words'), 2000);
    await step('side-select', [['side-selbar', () => present('.selbar.over-words')]]);
    click('.selbar.over-words button');
    await until(() => present('.quote-in'), 2000);
    getSelection()?.removeAllRanges();
    paste(Array.from({ length: 40 }, (_, n) => `2026-12-22T10:${String(n).padStart(2, '0')}:00Z refresh waited ${String(4000 + n * 37)} ms`).join('\n'));
    typeIn('这段日志里等得最久的是哪一次？');
    await pause(200);
    await step('side-input', [['side-quote-in', () => present('.quote-in')], ['side-paste-chip', () => present('.chip.paste')]]);
    click('.chip.paste .paste-open');
    await until(() => present('.text-view'), 2000);
    await step('side-paste-open', [['side-paste-words', () => (document.querySelector<HTMLTextAreaElement>('.text-view textarea')?.value.split('\n').length ?? 0) === 40]]);
    document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    await until(() => !present('.text-view'), 2000);
    box()?.focus();
    keyIn('Enter');
    await until(running, 5000);
    await until(() => (approveAll(), !running()), 60_000);
    document.querySelector('.msg.person:has(.quote-said)')?.scrollIntoView({ block: 'center' });
    await step('side-sent', [['side-quote-said', () => present('.msg.person .quote-said')], ['side-paste-said', () => present('.msg.person .chip.paste-said') && !text('.msg.person:has(.quote-said)').includes('refresh waited')]]);

    // Finding.
    command('f');
    await until(() => present('.findbar input'), 2000);
    const field = document.querySelector<HTMLInputElement>('.findbar input');
    if (field !== null) {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(field, '超时');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    }
    const counted = await until(() => /^\d+\/\d+$/.test(text('.findbar .cnt')), 3000);
    const was = text('.findbar .cnt');
    await step('side-find', [['side-find-count', () => counted && Number(was.split('/')[1]) >= 8], ['side-find-marks', () => (CSS.highlights.get('find')?.size ?? 0) >= 8]]);
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
    const moved = await until(() => text('.findbar .cnt') !== was, 2000);
    field?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    const closed = await until(() => !present('.findbar'), 2000);

    // What was said before.
    box()?.focus();
    keyIn('ArrowUp');
    await until(() => present('.recall'), 2000);
    const recalled = box()?.value ?? '';
    await step('side-recall', [['side-find-next', () => moved], ['side-find-closed', () => closed], ['side-recalled', () => recalled.includes('等得最久')]]);
    keyIn('Escape');
    const cleared = await until(() => (box()?.value ?? '') === '' && !present('.recall'), 2000);

    // The side question, while the agent works; words for after the turn.
    typeIn('side: long work');
    keyIn('Enter');
    await until(running, 5000);
    typeIn('/btw 刷新的请求现在等多久？');
    keyIn('Enter');
    await until(() => present('.aside .aside-doing'), 8000);
    await step('side-asking', [['side-recall-cleared', () => cleared], ['side-aside-shown', () => present('.aside .aside-q')], ['side-still-running', running], ['side-covers-nothing', () => (all('.chat .msg').at(-1)?.getBoundingClientRect().bottom ?? 0) <= (document.querySelector('.dock')?.getBoundingClientRect().top ?? 0)]]);
    await until(() => present('.aside .aside-foot'), 10_000);
    await step('side-asked', [['side-aside-answer', () => present('.aside .md li')], ['side-aside-foot', () => all('.aside .aside-foot button').length === 3]]);
    typeIn('超时改成多少合适？');
    keyIn('Enter');
    await until(() => all('.aside .aside-one').length === 2 && present('.aside .aside-foot'), 12_000);
    await step('side-follow', [['side-follow-answer', () => all('.aside .aside-one .md').length === 2]]);
    // The mark away: words are for the conversation again.
    click('.capsule .chip-fn button');
    await until(() => !present('.capsule .chip-fn'), 2000);
    typeIn('改完后更新 README 里的超时说明');
    command('Enter', box() ?? window);
    await until(() => all('.queue .queue-row').length === 1, 3000);
    typeIn('再把重试次数改成 1');
    command('Enter', box() ?? window);
    // Beside a side question several are one line, opened to see them.
    await until(() => present('.queue-head [aria-expanded="false"]'), 3000);
    click('.queue-head [aria-expanded="false"]');
    await until(() => all('.queue .queue-row').length === 2, 3000);
    const queued = all('.queue .queue-row').length;
    await step('side-queue', [['side-queued', () => queued === 2]]);
    all('.queue .queue-row')[1]?.querySelector<HTMLButtonElement>('[data-act="back"]')?.click();
    await until(() => (box()?.value ?? '') !== '', 3000);
    await step('side-queue-edit', [['side-queue-back', () => (box()?.value ?? '').includes('重试次数')], ['side-queue-left', () => all('.queue .queue-row').length === 1]]);
    typeIn('');
    const sent = await until(() => all('.msg.person').some((one) => (one.textContent ?? '').includes('更新 README')), 40_000);
    await step('side-queue-sent', [['side-queue-gone', () => !present('.queue')], ['side-queue-said', () => sent], ['side-aside-apart', () => !all('.chat .msg').some((one) => /现在等多久|改成多少合适/.test(one.textContent ?? ''))]]);
    await until(() => (approveAll(), !running()), 60_000);

    // Kept: a session of its own.
    const tabs = getState().tabs.length;
    const keep = [...document.querySelectorAll<HTMLButtonElement>('.aside .aside-foot button')].at(-1);
    keep?.click();
    const opened = await until(() => getState().tabs.length === tabs + 1, 5000);
    await until(() => present('.msg.agent .md'), 5000);
    await step('side-kept', [['side-kept-foot', () => { const [before, last] = all('.chat [data-entry]').slice(-2); return last?.querySelector('.foot') !== null && before?.querySelector('.foot') === null; }], ['side-kept-tab', () => opened], ['side-kept-words', () => all('.msg.person').some((one) => (one.textContent ?? '').includes('现在等多久')) && all('.msg.person').some((one) => (one.textContent ?? '').includes('改成多少'))]]);
    const apart = getState().active;
    actions.activate(first);
    await until(() => getState().active === first, 3000);
    await walkRight(step, apart);

    // Approvals: files.
    await actions.send('side: change files');
    await until(() => present('.capsule .ask .difference .dr'), 10_000);
    await step('side-approve-file', [['side-in-line', () => aligned('.capsule')], ['side-diff', () => all('.capsule .ask .difference .dr.add').length >= 2 && all('.capsule .ask .difference .dr.del').length >= 1]]);
    click('.capsule .ask .q-fold');
    await until(() => present('.capsule .ask-fold'), 2000);
    await step('side-folded', [['side-fold-line', () => present('.capsule .ask-fold') && !present('.capsule .ask')], ['side-fold-controls', () => present('.capsule .controls .round')]]);
    click('.capsule .ask-fold');
    await until(() => present('.capsule .ask'), 2000);
    await armed();
    keyIn('Enter');
    await until(() => text('.capsule .ask .file-head .path').includes('config.ts'), 5000);
    await armed();
    keyIn('Enter');
    await until(() => !running(), 20_000);
    // Its line has taken its place at the end of the turn.
    await until(() => !present('.chat .turn-line'), 3000);
    const work = all('.stretch').at(-1);
    work?.querySelector<HTMLButtonElement>('.stretch-line[aria-expanded="false"]')?.click();
    await pause(300);
    await step('side-receipts', [['side-receipt-files', () => work?.querySelectorAll('.step-yes').length === 2]]);
    // What was opened stays where it was pressed: back to the end, as the person goes.
    click('.to-latest');
    await until(() => !present('.to-latest'), 3000);

    // Several waiting: one after another, and those of a kind together.
    await actions.send('side: check');
    await until(() => waiting() === 3 && present('.capsule .ask .cmd'), 10_000);
    await step('side-approve-several', [['side-in-line', () => aligned('.capsule')], ['side-three-lines', () => lines().length === 3 && inHand() === 0 && text('.capsule .q-head').includes('待批准 3 项')], ['side-all-read', () => lines().every((one) => /node --test|git log|wc -l/.test(one.textContent ?? ''))], ['side-same-kind', () => text('.capsule .wait-all') === '全部批准'], ['side-at-ends', atEnds]]);
    // Another of them looked at first, and back: by a press on its line, and with the arrows, which stop at the ends.
    goLine(2);
    await until(() => inHand() === 2, 2000);
    await step('side-approve-gone-to', [['side-third-open', () => inHand() === 2 && text('.capsule .wait-one.on .cmd').includes('wc -l')], ['side-focus-back', () => document.activeElement === box()]]);
    keyIn('ArrowDown');
    keyIn('ArrowUp');
    await until(() => inHand() === 1, 2000);
    keyIn('ArrowUp');
    await until(() => inHand() === 0, 2000);
    // What a yes for longer would keep is drawn on the command while that yes has the pointer or the keys.
    const kept = (): string => getComputedStyle(document.querySelector('.capsule .wait-one.on .kept')!).textDecorationLine;
    const before = kept();
    const longer = document.querySelector('.capsule .keep')!.getBoundingClientRect();
    await bridge.call('browser.selftest-mouse', 'mouseMove', longer.left + 20, longer.top + 14);
    await until(() => kept() === 'underline', 2000);
    await step('side-approve-kept', [['side-kept-drawn', () => before === 'none' && kept() === 'underline' && text('.capsule .wait-one.on .kept') === text('.capsule .wait-keep .rule code')]]);
    await bridge.call('browser.selftest-mouse', 'mouseMove', 2, 2);
    box()?.focus();
    // The longest words the card has, in the narrowest window.
    const { outerWidth, outerHeight } = window;
    const { language } = getPrefs();
    setPrefs({ language: 'en', theme: 'light' });
    window.resizeTo(480, outerHeight);
    await pause(600);
    await step('side-english', [['side-in-line', () => aligned('.capsule')], ['side-english-words', () => all('.chat .bubble').every((one) => one.getBoundingClientRect().right <= innerWidth - 8) && all('.chat .msg.person .acts').every((one) => one.getBoundingClientRect().left >= 0)], ['side-narrow-card-fits', () => all('.capsule .ask .row .btn').length === 4 && all('.capsule .ask :is(.row .btn, .wait-all)').every((one) => one.getBoundingClientRect().right <= window.innerWidth && one.getBoundingClientRect().left >= 0)], ['side-narrow-ends', atEnds]]);
    setPrefs({ language, theme: 'dark' });
    window.resizeTo(outerWidth, outerHeight);
    await pause(400);
    // The middle one answered, the one under it comes up; then a line's own answer, which a double press gives once.
    goLine(1);
    await until(() => inHand() === 1, 2000);
    keyIn('Enter');
    await until(() => waiting() === 2, 3000);
    await step('side-approve-second', [['side-next-up', () => lines().length === 2 && inHand() === 1 && text('.capsule .wait-one.on .cmd').includes('wc -l')], ['side-two-left', () => text('.capsule .q-head').includes('待批准 2 项')]]);
    const yes = lines()[0]?.querySelector<HTMLButtonElement>('.wait-quick button:last-child');
    yes?.focus({ focusVisible: true } as FocusOptions);
    await step('side-approve-line', [['side-line-shown', () => yes !== undefined && yes !== null && getComputedStyle(yes.parentElement!).opacity === '1' && yes.textContent === '批准']]);
    yes?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }));
    await until(() => waiting() === 1, 3000);
    document.querySelector('.capsule .wait-keys > .btn.primary')?.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 2 }));
    await pause(300);
    await step('side-approve-last', [['side-once', () => waiting() === 1 && lines().length === 1 && !present('.capsule .wait-all')]]);
    box()?.focus();
    keyIn('Enter');
    await until(() => !running(), 20_000);

    // Different things at the same time: each line says what it is for, and only what one yes may answer is answered together.
    await actions.send('side: all kinds');
    await until(() => waiting() === 4 && lines().length === 4, 10_000);
    await step('side-approve-kinds', [
      ['side-in-line', () => aligned('.capsule')],
      ['side-kinds-said', () => text('.capsule .q-head').includes('待批准 3 项 · 更改本机以外的内容') && lines().slice(1).map((one) => one.querySelector('.wait-end')?.textContent).join() === '运行命令,无法撤销,待回答'],
      ['side-kinds-danger', () => present('.wait-one:nth-child(3) .wait-end .bad') && lines()[2]?.querySelectorAll('.wait-quick button').length === 1],
      ['side-kinds-column', () => new Set([document.querySelector('.wait-one.on .cmd'), ...document.querySelectorAll('.wait-line > :first-child')].map((one) => Math.round((one!.getBoundingClientRect().left + parseFloat(getComputedStyle(one!).paddingLeft)) * 2))).size === 1],
      ['side-kinds-apart', () => !present('.capsule .wait-all')],
      // Nothing works while all of it waits, and one row of the conversation says so: the steps and the question.
      ['side-kinds-one', () => [...document.querySelectorAll('.chat .turn-line')].length === 1 && !present('.chat .asked-card .asked-a.none') && !present('.chat .turn-line .wave, .chat .turn-line .turn-light') && /3 步\s*待批准\s*待回答/.test(text('.chat .turn-line')) || (console.warn(`side: ${text('.chat .turn-line')}`), false)],
    ]);
    goLine(3);
    await until(() => present('.capsule .ask .opt'), 3000);
    await step('side-approve-question', [['side-question-open', () => present('.capsule.answer .ask .pager')]]);
    click('.capsule .ask .pager button');
    await until(() => present('.capsule .waits'), 3000);
    keyIn('Escape');
    await until(() => waiting() === 3, 3000);
    click('.capsule .ask .q-fold');
    click('.capsule .ask-fold');
    await until(() => present('.capsule .waits'), 3000);
    for (const _ of [1, 2]) {
      const now = waiting();
      await armed();
      keyIn('Escape');
      await until(() => waiting() < now, 3000);
    }
    await until(() => present('.capsule .ask .opt'), 3000);
    await armed();
    keyIn('Escape');
    await until(() => !running(), 20_000);
    await step('side-refused', [['side-in-line', () => aligned('.chat')], ['side-refused-count', () => all('.msg.work .step-no').at(-1)?.textContent === '3 步已拒绝' && (all('.msg.work .step-no').at(-1)?.getAttribute('title') ?? '').split('\n').length === 3]]);

    // Commands: the part that asks, then one that cannot be undone, refused with a reason.
    await actions.send('side: clean up');
    await until(() => present('.capsule .ask .cmd'), 10_000);
    await step('side-approve-command', [['side-in-line', () => aligned('.capsule')], ['side-why', () => text('.capsule .ask .key-why').startsWith('Agent 说明：')], ['side-command-mark', () => text('.capsule .ask .cmd mark.asked').includes('git push')], ['side-rules-both', () => all('.capsule .ask .rule code').map((one) => one.textContent).join() === 'cp,git push' && all('.capsule .ask .cmd .kept').map((one) => one.textContent).join() === 'cp,git push']]);
    keyIn('Escape');
    await until(() => present('.capsule.danger .ask .warn'), 10_000);
    await step('side-danger', [['side-in-line', () => aligned('.capsule')], ['side-danger-red', () => present('.capsule.danger')], ['side-danger-said', () => text('.capsule .ask .warn').includes('uploads') && present('.capsule .ask .warn .why')], ['side-danger-two', () => all('.capsule .ask .row .btn').length === 2], ['side-refused-there', () => all('.msg.work .step-no').at(-1)?.textContent === '1 步已拒绝']]);
    setPrefs({ theme: 'light' });
    await pause(400);
    await step('side-light');
    setPrefs({ theme: 'dark' });
    window.resizeTo(500, outerHeight);
    await pause(600);
    await step('side-narrow-card', [['side-in-line', () => aligned('.capsule')], ['side-narrow-card-fits', () => all('.capsule .ask .row .btn').every((one) => one.getBoundingClientRect().right <= window.innerWidth)]]);
    window.resizeTo(outerWidth, outerHeight);
    typeIn('上传目录里有用户的文件，保留');
    keyIn('Escape');
    await until(() => !running(), 20_000);
    // The turn is over and one line: each step's answer is in it.
    await until(() => !present('.chat .turn-line'), 3000);
    await pause(300);
    (all('.course-button[aria-expanded="false"]').at(-1) as HTMLElement | undefined)?.click();
    await until(() => present('.course.open .course-chapters'), 3000);
    (all('.course.open .course-chapters > .step > .step-row > .step-line').at(-1) as HTMLElement | undefined)?.click();
    await pause(300);
    await step('side-reason', [['side-in-line', () => aligned('.chat')], ['side-reason-kept', () => all('.msg.work .step-no').at(-1)?.textContent === '已拒绝· 上传目录里有用户的文件，保留'], ['side-reason-once', () => !(all('.msg.work .step-no').at(-1)?.closest('.step-row')?.textContent ?? '').includes('未获批准')], ['side-not-run', () => text('.chat').includes('refresh.bak')]]);

    // A narrow window.
    window.resizeTo(500, outerHeight);
    await pause(600);
    typeIn('/');
    await until(() => present('.fn .fn-item'), 3000);
    await step('side-narrow', [['side-in-line', () => aligned('.fn')], ['side-narrow-fits', () => document.documentElement.scrollWidth <= window.innerWidth && all('.fn .fn-item').every((row) => row.scrollWidth <= row.clientWidth + 1)]]);
    keyIn('Escape');
    typeIn('');
    window.resizeTo(outerWidth, outerHeight);
    await pause(400);
  },
};
