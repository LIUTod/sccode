import { bridge } from '../bridge.ts';
import { levelsFor } from '../levels.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { modelName } from '../switches.ts';
import { approveAll, box, chat, keyIn, pause, present, running, typeIn, until, type AreaWalk } from './kit.ts';

const text = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const pager = (): readonly HTMLButtonElement[] => [...document.querySelectorAll<HTMLButtonElement>('.capsule .ask .pager button')];
const all = (selector: string): readonly Element[] => [...document.querySelectorAll(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const button = (within: string, words: RegExp): HTMLButtonElement | undefined => [...document.querySelectorAll<HTMLButtonElement>(`${within} button`)].find((one) => words.test(one.textContent ?? ''));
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
    'side-kept-foot': '末尾只有一行收尾',
    'side-english-words': '480 寬的英文：氣泡和下面的按鈕都在窗口裡',
    'side-approve-paged': '幾項待批准：翻到第二項', 'side-back-there': '兩邊都能翻',
    'side-answer-acts': '指着一條回答：引用、順便問、複製', 'side-answer-acts-shown': '操作出現了',
    'side-commands': '打 /：每一行寫着可以直接打的命令', 'side-commands-written': '每個動作都有命令', 'side-commands-groups': '按用途分組',
    'side-command-words': '/compact 後面寫要留下的內容', 'side-words-row': '只剩這一條命令', 'side-words-said': '寫明接的是甚麼',
    'side-command-values': '/think 後面：可選的值', 'side-values': '列出每一檔',
    'side-command-unknown': '打錯的命令：最接近的幾個，或當文字發送', 'side-unknown-said': '寫明沒有這條命令', 'side-unknown-nearest': '第一個是最接近的', 'side-path-is-text': '以斜杠開頭的路徑不是命令',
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
    'side-approve-file': '修改文件：批准卡上是改動本身', 'side-diff': '增減的行都在', 'side-one-of-three': '寫着 1 / 3', 'side-same-kind': '同類的可以一次批准',
    'side-approve-several': '同一步的三條命令一起等：寫着第幾個、共幾個',
    'side-english': '英文、淺色、480 寬：五個按鈕都放得下',
    'side-approve-second': '批准一個，換下一個', 'side-two-of-three': '寫着 2 / 3', 'side-approve-together': '展開同類的：每一個都寫明', 'side-together-named': '寫明是哪些命令',
    'side-folded': '收起：批准卡成一行，輸入框照常用', 'side-fold-line': '一行', 'side-fold-controls': '輸入框的按鈕都在',
    'side-receipts': '批准之後：記在那兩步上', 'side-receipt-files': '點開，兩步各寫着已批准；對話裡不另起一行',
    'side-approve-command': '運行命令：標出要批准的那一段', 'side-command-mark': '標出 git push', 'side-rules-both': '一行兩條命令：批准一次，兩條都記得', 'side-danger': '無法撤銷的命令：紅色卡片，一句話寫明後果', 'side-danger-red': '整張是紅色', 'side-danger-said': '寫明刪除甚麼、為甚麼撤銷不了', 'side-danger-two': '只有拒絕和僅批准這一次',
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

    document.querySelector<HTMLButtonElement>('.msg.agent .answer-acts button')?.focus();
    await step('side-answer-acts', [['side-answer-acts-shown', () => present('.msg.agent .answer-acts') && getComputedStyle(document.querySelector('.msg.agent .answer-acts')!).opacity === '1']]);

    // Commands.
    typeIn('/');
    await until(() => present('.fn .fn-item code'), 3000);
    await step('side-commands', [
      ['side-commands-written', () => all('.fn .fn-item').length > 20 && all('.fn .fn-item:not(:has(code))').length === 0],
      ['side-commands-groups', () => all('.fn .fn-group').length >= 4],
    ]);
    typeIn('/compact 接口的约定');
    await pause(200);
    await step('side-command-words', [['side-words-row', () => all('.fn .fn-item').length === 1], ['side-words-said', () => present('.fn .fn-item code i')]]);
    typeIn('/think ');
    await pause(200);
    await step('side-command-values', [['side-values', () => all('.fn .fn-item').length > 0 && all('.fn .fn-item').length === levelsFor(getState().settings?.models[modelName(getState().sessions[getState().active]?.model ?? '')], undefined).offered.length]]);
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
    for (const words of ['改完后更新 README 里的超时说明', '再把重试次数改成 1']) {
      typeIn(words);
      command('Enter', box() ?? window);
      // Beside a side question they are one line, opened to see them.
      await until(() => present('.queue'), 3000);
      click('.queue-head [aria-expanded="false"]');
      await until(() => all('.queue .queue-row').some((row) => (row.textContent ?? '').includes(words)), 3000);
    }
    const queued = all('.queue .queue-row').length;
    await step('side-queue', [['side-queued', () => queued === 2]]);
    all('.queue .queue-row')[1]?.querySelector<HTMLButtonElement>('button')?.click();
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
    actions.activate(first);
    await until(() => getState().active === first, 3000);

    // Approvals: files.
    await actions.send('side: change files');
    await until(() => present('.capsule .ask .difference .dr'), 10_000);
    await step('side-approve-file', [['side-diff', () => all('.capsule .ask .difference .dr.add').length >= 2 && all('.capsule .ask .difference .dr.del').length >= 1]]);
    click('.capsule .ask .q-fold');
    await until(() => present('.capsule .ask-fold'), 2000);
    await step('side-folded', [['side-fold-line', () => present('.capsule .ask-fold') && !present('.capsule .ask')], ['side-fold-controls', () => present('.capsule .controls .round')]]);
    click('.capsule .ask-fold');
    await until(() => present('.capsule .ask'), 2000);
    keyIn('Enter');
    await until(() => text('.capsule .ask .file-head .path').includes('config.ts'), 5000);
    keyIn('Enter');
    await until(() => !running(), 20_000);
    const work = all('.stretch').at(-1);
    work?.querySelector<HTMLButtonElement>('.stretch-line[aria-expanded="false"]')?.click();
    await pause(300);
    await step('side-receipts', [['side-receipt-files', () => work?.querySelectorAll('.step-yes').length === 2 && !present('.msg.receipt')]]);

    // Several waiting: one after another, and those of a kind together.
    await actions.send('side: check');
    await until(() => waiting() === 3 && present('.capsule .ask .cmd'), 10_000);
    await step('side-approve-several', [['side-one-of-three', () => /1\D+3/.test(text('.capsule .ask .q-head .rest'))], ['side-same-kind', () => button('.capsule .ask .row', /3/) !== undefined]]);
    // Another of them looked at first, and back.
    pager()[1]?.click();
    await step('side-approve-paged', [['side-two-of-three', () => /2\D+3/.test(text('.capsule .ask .q-head .rest'))], ['side-back-there', () => pager().every((one) => !one.disabled)]]);
    pager()[0]?.click();
    await until(() => /1\D+3/.test(text('.capsule .ask .q-head .rest')), 2000);
    // The longest words the card has, in the narrowest window.
    const { outerWidth, outerHeight } = window;
    const { language } = getPrefs();
    setPrefs({ language: 'en', theme: 'light' });
    window.resizeTo(480, outerHeight);
    await pause(600);
    await step('side-english', [['side-english-words', () => all('.chat .bubble').every((one) => one.getBoundingClientRect().right <= innerWidth - 8) && all('.chat .msg.person .acts').every((one) => one.getBoundingClientRect().left >= 0)], ['side-narrow-card-fits', () => all('.capsule .ask .row .btn').length === 5 && all('.capsule .ask .row .btn').every((one) => one.getBoundingClientRect().right <= window.innerWidth && one.getBoundingClientRect().left >= 0)]]);
    setPrefs({ language, theme: 'dark' });
    window.resizeTo(outerWidth, outerHeight);
    await pause(400);
    keyIn('Enter');
    await until(() => waiting() === 2, 3000);
    click('.capsule .ask .together .link');
    await step('side-approve-second', [['side-two-of-three', () => /2\D+3/.test(text('.capsule .ask .q-head .rest'))], ['side-together-named', () => all('.capsule .ask .together li').length === 1]]);
    button('.capsule .ask .row', /2/)?.click();
    await until(() => !running(), 20_000);

    // Commands: the part that asks, then one that cannot be undone, refused with a reason.
    await actions.send('side: clean up');
    await until(() => present('.capsule .ask .cmd'), 10_000);
    await step('side-approve-command', [['side-command-mark', () => text('.capsule .ask .cmd mark.asked').includes('git push')], ['side-rules-both', () => all('.capsule .ask .rule code').map((one) => one.textContent).join() === 'cp,git push']]);
    keyIn('Escape');
    await until(() => present('.capsule.danger .ask .warn'), 10_000);
    await step('side-danger', [['side-danger-red', () => present('.capsule.danger')], ['side-danger-said', () => text('.capsule .ask .warn').includes('uploads') && present('.capsule .ask .warn .why')], ['side-danger-two', () => all('.capsule .ask .row .btn').length === 2]]);
    setPrefs({ theme: 'light' });
    await pause(400);
    await step('side-light');
    setPrefs({ theme: 'dark' });
    window.resizeTo(500, outerHeight);
    await pause(600);
    await step('side-narrow-card', [['side-narrow-card-fits', () => all('.capsule .ask .row .btn').every((one) => one.getBoundingClientRect().right <= window.innerWidth)]]);
    window.resizeTo(outerWidth, outerHeight);
    typeIn('上传目录里有用户的文件，保留');
    keyIn('Enter');
    await until(() => !running(), 20_000);
    await step('side-reason', [['side-reason-kept', () => all('.msg.receipt').some((one) => (one.textContent ?? '').includes('保留'))], ['side-not-run', () => text('.chat').includes('refresh.bak')]]);

    // A narrow window.
    window.resizeTo(500, outerHeight);
    await pause(600);
    typeIn('/');
    await until(() => present('.fn .fn-item'), 3000);
    await step('side-narrow', [['side-narrow-fits', () => document.documentElement.scrollWidth <= window.innerWidth && all('.fn .fn-item').every((row) => row.scrollWidth <= row.clientWidth + 1)]]);
    keyIn('Escape');
    typeIn('');
    window.resizeTo(outerWidth, outerHeight);
    await pause(400);
  },
};
