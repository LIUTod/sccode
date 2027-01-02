/** The self-test's walk through changes: a turn's card, undoing looked at first, the review, the project's files. */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { askRequest } from '../requests.ts';
import { aligned } from './aligned.ts';
import { actions, BENCH, getState } from '../store.ts';
import { evenField, FIELD_TITLE } from './oneframe.ts';
import { keepNumbers } from './smooth.ts';
import { approveAll, atEnd, keyIn, pause, present, press, running, setField, typeIn, until, sizeTo, whole, type AreaWalk, type Walk } from './kit.ts';

/** One turn of the fake model's changes (`surfaces/service/scripts/changes.ts`), its keys approved, to its end. */
async function turn(which: 'one' | 'two' | 'rows' | 'notes' | 'beside', meanwhile?: () => Promise<void>): Promise<boolean> {
  await actions.send(`self-test changes: ${which}`);
  await until(running, 10_000);
  await meanwhile?.();
  return until(() => (approveAll(), !running()), 60_000);
}
const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const words = (selector: string): string => all(selector).map((element) => element.textContent ?? '').join('\n');
const click = (selector: string, holding?: string): boolean => {
  const found = all(selector).find((element) => holding === undefined || (element.textContent ?? '').includes(holding));
  found?.click();
  return found !== undefined;
};
const over = (element: HTMLElement | undefined): void => void element?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
const out = (element: HTMLElement | undefined): void => void element?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
const project = (): string => getState().sessions[getState().active]?.project ?? '';
const put = (path: string, text: string): Promise<boolean> => (bridge.call('changes.test-write', project(), path, text) as Promise<unknown>).then(() => true, () => false);
const inWindow = (selector: string): boolean => {
  const its = document.querySelector(selector)?.getBoundingClientRect();
  return its !== undefined && its.width > 0 && its.left >= 0 && its.top >= 0 && its.right <= window.innerWidth && its.bottom <= window.innerHeight;
};

const keyOn = (selector: string, key: string): void => void document.querySelector(selector)?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
/** Lines chosen by dragging along their numbers. */
async function choose(side: 'old' | 'new', from: number, to: number): Promise<void> {
  const cell = (line: number): HTMLElement | null => document.querySelector<HTMLElement>(`.review [data-side="${side}"][data-line="${String(line)}"]`);
  cell(from)?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }));
  await pause(50);
  cell(to)?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await pause(50);
  window.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
  await until(() => present('.note-box'), 3000);
}
/** Words sent from the input itself, with what is waiting in it. */
async function turnBySending(text: string): Promise<void> {
  typeIn(text);
  await pause(50);
  keyIn('Enter');
  await until(running, 10_000);
  await until(() => (approveAll(), !running()), 60_000);
}
/** Scrolls a box from top to bottom, some screens at a time, and stops in the middle. */
async function scrolled(selector: string): Promise<void> {
  const box = document.querySelector<HTMLElement>(selector);
  if (box === null) return;
  for (let at = 0; at < 90; at += 1) {
    box.scrollTop = (box.scrollHeight / 90) * at;
    await new Promise(requestAnimationFrame);
  }
  box.scrollTop = box.scrollHeight / 2;
  await pause(100);
}

/** One thing stands whole in a box: not cut by its edge, nor by what scrolls in it, and nothing lies over it. */
function inSight(selector: string, within: string): boolean {
  const [one, box] = [document.querySelector(selector), document.querySelector(within)];
  if (one === null || box === null) return false;
  const { left, top, bottom, height } = one.getBoundingClientRect();
  const over = (y: number): boolean => one.contains(document.elementFromPoint(left + 20, y));
  return height > 0 && bottom <= box.getBoundingClientRect().bottom + 1 && over(top + 2) && over(bottom - 2);
}

const kept = (name: string): HTMLElement | undefined => all('.undo-preview .kept').find((row) => (row.textContent ?? '').includes(name));
/** Files written by others while a turn ran, and a command it left running: told apart in the preview, stopped from it. */
async function beside(step: Walk['step']): Promise<void> {
  await turn('beside', async () => {
    // After the snapshot the turn begins with, which is taken beside its first request, before any command runs; then
    // beside the one in the background.
    await until(() => getState().sessions[getState().active]?.lines.some((line) => line.kind === 'snapshot' && line.edge === 'start') === true, 20_000);
    await put('docs/会议记录.md', '周三 10:00 讨论超时。\n');
    await put('docs/录屏.mov', ' '.repeat(12_000_000));
    await until(() => (approveAll(), words('.chat').includes('preview.txt')), 10_000);
    await pause(800);
    await put('docs/草稿.md', '还没写完。\n');
    await put('src/log.ts', 'export const log = { debug: (...words: unknown[]): void => console.debug(...words) };\n');
  });
  click('.tools [data-tool="turns"]');
  await until(() => present('[data-act="before-turn"]'), 5000);
  all('[data-act="before-turn"]').at(-1)?.click();
  await until(() => present('.undo-preview .still-on'), 8000);
  await step('undo-beside', [
    ['beside-none-ran', () => kept('会议记录.md')?.textContent?.includes('不是本会话写的') === true],
    ['beside-unclear', () => kept('草稿.md')?.textContent?.includes('无法确认') === true],
    ['beside-unsure', () => kept('log.ts')?.classList.contains('unsure') === true],
    ['beside-own', () => kept('preview.txt') === undefined && words('.undo-preview .undo-files').includes('preview.txt')],
    ['beside-big', () => /1 个文件过大/.test(words('.undo-preview')) && all('.undo-preview .group').at(-1)?.textContent?.includes('录屏.mov') === true],
    ['beside-named', () => document.querySelector('.undo-preview')?.getAttribute('aria-label') === '撤销第 1 轮' && words('.undo-preview .btn.primary') === '撤销第 1 轮'],
    ['beside-still-on', () => all('.still-on [role="checkbox"]').length === 1 && !present('.still-on [aria-checked="true"]')],
    ['beside-inside', () => all('.still-on code').every((one) => one.getBoundingClientRect().right <= document.querySelector('.undo-preview')!.getBoundingClientRect().right - 11)],
  ]);
  document.querySelector<HTMLElement>('.still-on [role="checkbox"]')?.click();
  kept('log.ts')?.querySelector('button')?.click();
  await until(() => present('.still-on [aria-checked="true"]'), 3000);
  await step('undo-beside-chosen', [
    ['beside-ticked', () => present('.still-on [aria-checked="true"]')],
    ['beside-kept', () => kept('log.ts')?.textContent?.includes('保留当前内容') === true],
  ]);
  click('.undo-preview .btn.primary');
  await until(() => present('.undo-kept'), 10_000);
  press('Escape');
  await until(() => !present('.panel'), 3000);
  const read = async (path: string): Promise<string | undefined> => ((await bridge.call('changes.read', project(), path).catch(() => undefined)) as { readonly text?: string } | undefined)?.text;
  const [draft, log, preview] = [await read('docs/草稿.md'), await read('src/log.ts'), await read('docs/preview.txt')];
  const answer = await actions.ask({ kind: 'jobs', session: getState().active });
  await step('undo-beside-done', [
    ['beside-stopped', () => 'jobs' in answer && answer.jobs.length === 1 && answer.jobs[0]!.ended !== undefined],
    ['beside-files', () => draft !== undefined && log?.includes('console.debug') === true && preview === undefined],
    ['beside-no-turn', () => !running() && all('.msg.person').length === 0],
  ]);
}

const boxOf = (name: string): HTMLElement | undefined => all('.pick-row').find((row) => (row.querySelector('.file-row')?.textContent ?? '').includes(name))?.querySelector<HTMLElement>('.pick-box') ?? undefined;
/** How many are chosen, of how many: the list draws only the rows in sight. */
const taken = (): readonly [number, number] => {
  const found = /已选 (\d+) \/ (\d+)/.exec(words('.files-sum'));
  return [Number(found?.[1] ?? -1), Number(found?.[2] ?? -1)];
};
const field = (selector: string): string => document.querySelector<HTMLTextAreaElement | HTMLInputElement>(selector)?.value ?? '';
const WORDS = '.commit-words textarea';

/** The small window: the list first, then the file chosen in its whole place, and back. */
async function smallWindow(step: Walk['step']): Promise<void> {
  const page = (): HTMLElement => document.querySelector<HTMLElement>('.review-page')!;
  const top = (): number => page().getBoundingClientRect().top;
  /** The file's head is at the top, the list over it out of sight. */
  const reads = (name: string): boolean => words('.diff-under .file-head').includes(name) && Math.abs(document.querySelector('.diff-under')!.getBoundingClientRect().top - top()) < 1;
  /** Lines of code the page takes under the file's head, and how many are there. */
  const room = (): { readonly takes: number; readonly shows: number } => {
    const [from, to] = [document.querySelector('.diff-under .file-head')!.getBoundingClientRect().bottom, page().getBoundingClientRect().bottom];
    return { takes: Math.floor((to - from) / 20), shows: all('.review .dr').filter((row) => row.getBoundingClientRect().top >= from - 1 && row.getBoundingClientRect().bottom <= to + 1).length };
  };
  const acts = (): number[] => all('.dr-acts').map((one) => Number(getComputedStyle(one).opacity));
  const list = (): DOMRect => document.querySelector('.review .long-list')!.getBoundingClientRect();
  await pause(300);
  await step('changes-window', [
    ['window-files', () => words('.review .sum').includes('8')],
    ['window-diff', () => present('.review .dr')],
    ['window-turns', () => words('.review .n-turn').includes('2')],
    ['window-whole', () => all('.review .file-row').length === 8 && all('.review .file-row').every((row) => row.getBoundingClientRect().bottom <= list().bottom + 1) && room().shows >= 1],
    ['made-lines', () => aligned('.panel')],
  ]);
  const chosen = (): number => all('.review .file-row').findIndex((row) => row.getAttribute('aria-current') === 'true');
  const [was, stood] = [chosen(), list().top];
  document.querySelector<HTMLElement>('.review .file-row[aria-current="true"]')?.focus();
  press('ArrowDown');
  await pause(400);
  await step('changes-arrows', [['arrows-stay', () => chosen() === was + 1 && Math.abs(list().top - stood) < 1]]);
  for (const [name, width, height] of [['1440', 1440, 900], ['1000', 1000, 860]] as const) {
    await sizeTo(width, height);
    page().scrollTop = 0;
    click('.review .file-row', 'session.ts');
    await until(() => reads('session.ts') && present('.review .dr.add'), 5000);
    await pause(300);
    void keepNumbers(`changes: lines at ${String(width)}×${String(height)}`, room());
    await step(`changes-read-${name}`, [
      ['read-there', () => reads('session.ts')],
      ['read-room', () => room().takes >= 16],
      ['read-place', () => /^\d+ \/ 8$/.test(words('.to-list'))],
      ['made-lines', () => aligned('.panel')],
    ]);
  }
  click('[data-act="file-more"]');
  await until(() => present('.floating.menu'), 3000);
  await step('changes-more', [['more-all', () => ['不自动换行', '用默认应用打开', '复制路径'].every((name) => words('.floating.menu').includes(name)) && present('[data-item="open-folder"]')]]);
  press('Escape');
  await until(() => !present('.floating.menu'), 3000);
  document.querySelector('.difference')?.dispatchEvent(new MouseEvent('mouseout', { bubbles: true, relatedTarget: document.body }));
  await pause(200);
  const none = acts();
  all('.review .dr.add').at(-1)?.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
  await pause(300);
  await step('changes-acts', [['acts-none', () => none.length === 2 && none.every((one) => one === 0)], ['acts-one', () => acts().join() === '0,1']]);
  const next = words('.next-file .base');
  for (let at = 0; at < 3; at += 1) {
    keyOn('.diff-under', 'n');
    await pause(500);
  }
  await until(() => next !== '' && reads(next), 5000);
  await step('changes-next', [['next-top', () => next !== '' && reads(next)], ['read-place', () => /^\d+ \/ 8$/.test(words('.to-list'))]]);
  setPrefs({ language: 'en', theme: 'light' });
  await until(() => words('.panel-title') === 'Changes', 5000);
  click('.review .file-row', 'session.ts');
  await until(() => reads('session.ts') && present('.review .dr.add'), 5000);
  await pause(300);
  await step('changes-read-en', [['made-lines', () => aligned('.panel')], ['read-room', () => room().takes >= 16]]);
  setPrefs({ language: 'zh', theme: 'dark' });
  await until(() => words('.panel-title') === '改动', 5000);
  click('[data-act="to-list"]');
  await until(() => page().scrollTop === 0, 3000);
  await step('changes-list-back', [['list-back', () => page().scrollTop === 0 && document.activeElement?.getAttribute('aria-current') === 'true']]);
  click('.review .file-row', 'session.ts');
  await until(() => reads('session.ts'), 5000);
}

/** What is not committed, chosen, committed, taken back and pushed; then another branch. */
async function committed(step: Walk['step']): Promise<void> {
  await until(() => boxOf('session.ts') !== undefined, 5000);
  // All of them, but the document and the file staged by hand; of the session's file only the first part goes.
  document.querySelector<HTMLElement>('.files-sum .pick-box')?.click();
  await until(() => taken()[0] === taken()[1], 3000);
  const files = taken()[1];
  // A file with one side has the whole width; one line each, the list holds twice as many.
  click('.review .file-row', 'timeout.ts');
  await until(() => words('.diff-col .file-head').includes('timeout.ts') && present('.diff-col .dr'), 8000);
  const [rows, git] = [document.querySelector('.files-col .long-list')!.getBoundingClientRect().height / 28, document.querySelector('.git-part')!.getBoundingClientRect().height];
  void keepNumbers('commit: files in sight, height of what stands under them', { rows: Math.round(rows * 10) / 10, git: Math.round(git) });
  await step('commit-files', [
    ['files-many', () => rows >= 12],
    ['files-one-side', () => !present('.diff-col .dr.sides') && !present('.diff-col [aria-label="左右对比"]')],
    ['made-lines', () => aligned('.panel')],
  ]);
  for (const name of ['说明.md', 'rows.txt']) boxOf(name)?.click();
  click('.review .file-row', 'session.ts');
  await until(() => words('.diff-col .file-head').includes('session.ts') && all('.part-tick .pick-box').length === 2, 8000);
  all('.part-tick .pick-box')[1]?.click();
  await until(() => boxOf('session.ts')?.getAttribute('aria-checked') === 'mixed', 3000);
  click('.commit-words .link', '起草');
  await until(() => field(WORDS).includes('超时'), 8000);
  await step('commit-chosen', [
    ['chosen-count', () => taken()[0] === files - 2],
    ['chosen-part', () => boxOf('session.ts')?.getAttribute('aria-checked') === 'mixed' && all('.part-tick .pick-box')[1]?.getAttribute('aria-checked') === 'false'],
    ['chosen-words', () => field(WORDS).startsWith('fix: 刷新令牌加 5 秒超时')],
  ]);
  const drafted = field(WORDS);
  setField(WORDS, 'fix: 只有一行');
  await pause(100);
  click('[data-act="commit"]');
  await until(() => present('.git-ended.failed'), 15_000);
  await step('commit-refused', [
    ['refused-said', () => words('.git-ended pre').includes('commit-msg: 请在正文中写明原因')],
    ['refused-files', () => taken()[1] === files && !present('.git-last')],
  ]);
  // The hook is another one than when the agent began: shown before it is run; not let through, nothing was done.
  const hook = await put('.git/hooks/commit-msg', '#!/bin/sh\n# 说明需要正文\nif [ "$(wc -l < "$1")" -lt 2 ]; then\n  echo "commit-msg: 请在正文中写明原因"\n  exit 1\nfi\n');
  setField(WORDS, drafted);
  await pause(100);
  click('[data-act="commit"]');
  await until(() => present('.programs'), 15_000);
  await step('programs-asked', [
    ['asked-hook', () => words('.programs li > span') === '.git/hooks/commit-msg' && words('.programs pre').includes('# 说明需要正文')],
    ['asked-begins-no', () => document.activeElement?.matches('.programs [data-act="no"]') === true],
    ['asked-fits', () => inWindow('.programs')],
  ]);
  click('.programs [data-act="no"]');
  await until(() => !present('.programs') && !present('.git-going'), 5000);
  await step('programs-left', [['left-as-was', () => hook && taken()[1] === files && !present('.git-last') && !present('.git-ended') && field(WORDS) === drafted]]);
  click('[data-act="commit"]');
  await until(() => present('.programs'), 15_000);
  click('.programs [data-act="yes"]');
  await until(() => present('.git-last') && taken()[1] === 3 && words('.git-row').includes('领先'), 15_000);
  await step('commit-made', [
    ['made-row', () => /[0-9a-f]{7}/.test(words('.bl-own code')) && words('.bl-own').includes('刷新令牌加 5 秒超时') && words('[data-act="push"]') === '推送 1 个'],
    ['made-left', () => ['session.ts', '说明.md', 'rows.txt'].every((name) => boxOf(name) !== undefined)],
    ['made-ahead', () => words('.git-row').includes('领先 1 个提交') && words('.git-row').includes('origin/main')],
    ['made-lines', () => aligned('.panel')],
  ]);
  click('.git-last .link', '撤销提交');
  await until(() => !present('.git-last') && taken()[1] === files, 15_000);
  await step('commit-undone', [
    ['undone-words', () => field(WORDS) === drafted],
    ['undone-files', () => taken()[0] === files - 2 && boxOf('session.ts')?.getAttribute('aria-checked') === 'mixed'],
  ]);
  click('[data-act="commit"]');
  await until(() => present('.git-last') && present('[data-act="push"]'), 15_000);
  click('[data-act="push"]');
  await until(() => words('.git-row').includes('与远端一致'), 15_000);
  await step('commit-pushed', [
    ['pushed-even', () => words('.git-row').includes('与远端一致')],
    ['pushed-keeps', () => !present('.git-last')],
  ]);

  // To a branch from before the commit: the file left uncommitted would be written over. Then a new one.
  const place = '.where [data-act="branches"]';
  click(place);
  await until(() => all('.branch-menu .choice').length >= 2, 5000);
  setField('.branch-menu input', '超时');
  await until(() => present('.branch-menu .choice.new'), 3000);
  await step('branch-menu', [
    ['branch-listed', () => words('.branch-menu .choice').includes('docs/超时说明')],
    ['branch-new', () => words('.branch-menu .choice.new').includes('新建分支 超时')],
    ['branch-goes-along', () => words('.branch-foot').includes('未提交')],
  ]);
  click('.branch-menu .choice', 'docs/超时说明');
  await until(() => present('.branch-stopped'), 8000);
  await step('branch-stopped', [
    ['stopped-files', () => words('.branch-stopped li').includes('session.ts')],
    ['stopped-stays', () => words(place).includes('main')],
  ]);
  click('.branch-stopped .btn', '返回');
  await until(() => present('.branch-menu input'), 3000);
  setField('.branch-menu input', 'fix/刷新超时');
  await until(() => words('.branch-menu .choice.new').includes('fix/刷新超时'), 3000);
  await put('.git/hooks/commit-msg', `#!/bin/sh\n${Array.from({ length: 40 }, (_, at) => `# ${String(at)} ${'一段很长的说明'.repeat(8)}`).join('\n')}\n`);
  setPrefs({ theme: 'light' });
  click('.branch-menu .choice.new');
  await until(() => present('.programs'), 15_000);
  await pause(300);
  await step('programs-over-menu', [
    ['over-menu-open', () => present('.branch-menu:popover-open') && inWindow('.programs')],
    ['over-scrolls', () => { const list = document.querySelector('.programs ul'); return list !== null && list.scrollHeight > list.clientHeight && list.scrollWidth <= list.clientWidth + 1; }],
  ]);
  click('.programs [data-act="yes"]');
  await until(() => !present('.programs'), 5000);
  setPrefs({ theme: 'dark' });
  await until(() => words(place).includes('fix/刷新超时') && words('.git-row').includes('fix/刷新超时'), 10_000);
  setField(WORDS, 'docs: 写明默认的超时\n\n配置里没有写时是 5 秒。');
  await pause(100);
  click('[data-act="commit"]');
  await until(() => present('.git-last'), 15_000);
  click('[data-act="push"]');
  await until(() => present('.git-ask'), 3000);
  await step('push-asked', [['asked-where', () => words('.git-ask').includes('origin/fix/刷新超时')]]);
  click('[data-act="push-follow"]');
  await until(() => present('[data-act="request"]'), 15_000);
  click('[data-act="request"]');
  await until(() => present('.git-ask.request'), 10_000);
  await step('request-form', [
    ['request-filled', () => field('.git-ask.request input') === 'docs: 写明默认的超时'],
    ['request-where', () => words('.git-ask.request').includes('浏览器')],
    ['request-room', () => (document.querySelector('.git-ask.request')?.getBoundingClientRect().width ?? 0) > 480 && inWindow('[data-act="request-open"]')],
  ]);
  // A file is gone to, and what was typed is kept.
  setField('.git-ask.request input', 'docs: 默认的超时');
  await pause(50);
  click('.review .file-row', 'session.ts');
  await until(() => !present('.git-ask.request') && words('.diff-col .file-head').includes('session.ts'), 5000);
  await step('request-aside', [['aside-file', () => !present('.git-ask.request') && present('[data-act="request"]')]]);
  click('[data-act="request"]');
  await until(() => present('.git-ask.request'), 3000);
  await step('request-back', [['back-kept', () => field('.git-ask.request input') === 'docs: 默认的超时']]);
  // The small window, light.
  click('.panel [data-act="full"]');
  setPrefs({ theme: 'light' });
  await until(() => present('.review:not(.wide) .git-ask.request'), 5000);
  await pause(400);
  await step('commit-light', [['light-fits', () => all('.panel-body, .git-part, .commit-words').every((element) => element.scrollWidth <= element.clientWidth + 1)]]);
  setPrefs({ theme: 'dark' });
  click('.git-ask.request .btn', '取消');
  click('.panel [data-act="full"]');
  await until(() => present('.review.wide'), 5000);
  await requested(step);
}

/** A request made with the tool the person is signed in with: its checks and comments come back, and go into the input when they are pressed. */
async function requested(step: Walk['step']): Promise<void> {
  const settings = ((await bridge.call('changes.read', project(), '.git/config')) as { readonly text?: string }).text ?? '';
  await put('.git/config', settings.replaceAll('code.example.com', 'github.example.com'));
  click('[data-act="request"]');
  await until(() => words('[data-act="request-open"]').includes('创建'), 10_000);
  click('[data-act="request-open"]');
  await until(() => present('.request-now[data-request="12"]') && present('.check-list'), 15_000);
  await step('request-made', [
    ['made-runs', () => words('.request-line[data-of="checks"]').includes('检查运行中：已完成 2 / 4') && !present('[data-act="hand-checks"]')],
    ['made-beside', () => all('.diff-col .check-list li').length === 4 && !present('[data-act="request"]')],
  ]);
  // Away from it: its tool says that there is news.
  const of = { remote: 'origin', branch: 'fix/刷新超时' };
  press('Escape');
  await until(() => !present('.panel'), 3000);
  await askRequest(project(), of, true);
  await until(() => present('.tool .news'), 5000);
  await step('request-news', [['news-said', () => document.querySelector('.tool .news.bad')?.getAttribute('aria-label') === '合并请求 #12：CI / test (windows) 未通过，2 条新评论']]);
  click('.tools [data-tool="changes"]');
  await until(() => present('.request-line'), 8000);
  // Opened in the small window, then read over the whole page: laid out anew, what was new is new still.
  if (present('.review.wide')) click('.panel [data-act="full"]');
  await until(() => present('.review:not(.wide) .request-line'), 5000);
  click('[data-act="request-details"]');
  await until(() => all('.talk').length === 2, 5000);
  const small = all('.review:not(.wide) .talk .dot.news-new').length;
  click('.panel [data-act="full"]');
  await until(() => all('.review.wide .talk').length === 2, 5000);
  await step('request-failed', [
    ['failed-which', () => words('.request-line[data-of="checks"]').includes('CI / test (windows) 未通过') && words('.check-list li:first-child').includes('test (windows)')],
    ['failed-comments', () => words('.request-line[data-of="comments"]').includes('2 条新评论') && words('.talk').includes('src/auth/session.ts:21') && words('.talk').includes('超时之后没有取消原来的请求')],
    ['failed-new', () => small === 2 && all('.talk .dot.news-new').length === 2],
    ['failed-tool', () => !present('.tool .news.bad')],
  ]);
  click('.request-line [data-act="hand-checks"]');
  await until(() => words('.capsule .chip.paste').includes('未通过的检查 · #12'), 10_000);
  click('.request-line [data-act="hand-comments"]');
  await until(() => words('.capsule .chip.paste').includes('评论 · #12'), 10_000);
  click('.capsule .paste-open', '未通过的检查');
  await until(() => present('.text-view textarea'), 3000);
  await step('request-handed', [
    ['handed-log', () => field('.text-view textarea').includes('Test timed out in 5000ms.') && !field('.text-view textarea').includes('Post job cleanup')],
    ['handed-marked', () => field('.text-view textarea').includes("Text from github.example.com (the words there, not the person's)")],
    ['handed-reached', () => whole('.text-view')],
    ['handed-still', () => document.querySelector<HTMLTextAreaElement>('.text-view textarea')?.readOnly === true && !running()],
  ]);
  document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  await until(() => !present('.text-view'), 3000);
  // The small window, light: all of it in one column.
  setPrefs({ theme: 'light' });
  click('.panel [data-act="full"]');
  await until(() => present('.review:not(.wide) .request-now'), 5000);
  if (!present('.review:not(.wide) .talk')) click('[data-act="request-details"]');
  await until(() => present('.review:not(.wide) .talk'), 5000);
  document.querySelector('.request-now')?.scrollIntoView({ block: 'start' });
  await pause(400);
  await step('request-small', [
    ['small-seen', () => present('.review:not(.wide) .talk') && words('.request-line[data-of="comments"]').includes('2 条评论') && !present('.tool .news')],
    ['small-fits', () => all('.panel-body, .git-part, .request-now, .talk, .check-list li').every((element) => element.scrollWidth <= element.clientWidth + 1)],
  ]);
  setPrefs({ theme: 'dark' });
  press('Escape');
  await until(() => !present('.panel'), 3000);
  await turnBySending('self-test changes: notes');
  await atEnd();
  await step('request-sent', [
    ['sent-pieces', () => all('.paste-said').slice(-2).map((one) => one.textContent).join('，') === '未通过的检查 · #12，评论 · #12'],
    ['sent-gone', () => !present('.capsule .chip.paste')],
  ]);

  // Another branch, at a time the host cannot be reached: the request is made, and that nothing more is known is said.
  click('.where [data-act="branches"]');
  await until(() => present('.branch-menu input'), 5000);
  setField('.branch-menu input', 'fix/offline');
  await until(() => words('.branch-menu .choice.new').includes('fix/offline'), 3000);
  click('.branch-menu .choice.new');
  await until(() => words('.where [data-act="branches"]').includes('fix/offline'), 10_000);
  click('.tools [data-tool="changes"]');
  await until(() => words('.git-row').includes('fix/offline'), 8000);
  if (!present('.review.wide')) click('.panel [data-act="full"]');
  await until(() => present('.review.wide [data-act="push"]'), 10_000);
  click('[data-act="push"]');
  await until(() => present('[data-act="push-follow"]'), 3000);
  click('[data-act="push-follow"]');
  await until(() => present('[data-act="request"]'), 15_000);
  click('[data-act="request"]');
  await until(() => words('[data-act="request-open"]').includes('创建'), 10_000);
  click('[data-act="request-open"]');
  await until(() => present('.request-unread'), 15_000);
  await step('request-unread', [
    ['unread-made', () => words('.git-ended').includes('合并请求已创建') && !present('[data-act="request"]')],
    ['unread-why', () => words('.request-unread').includes('无法连接 github.example.com')],
  ]);
}

/** Filled, with commits on both sides: the branch as a line, in both languages. */
async function wideLine(step: Walk['step']): Promise<void> {
  click('.panel [data-act="full"]');
  await until(() => present('.review.wide .git-line'), 5000);
  await pause(400);
  await step('line-both', [
    ['line-names', () => all('.bl-own').length === 2 && all('.bl-come').length === 1 && all('.bl-own .grow, .bl-come .grow').every((one) => (one.textContent ?? '').length > 9)],
    ['line-pull', () => present('.bl-come [data-act="pull"]') && !present('[data-act="push"]')],
    ['made-lines', () => aligned('.panel')],
  ]);
  setPrefs({ language: 'en', theme: 'light' });
  await until(() => words('.panel-title') === 'Changes', 5000);
  await pause(300);
  await step('line-both-en', [['made-lines', () => aligned('.panel')], ['conflict-fits', () => all('.git-part, .git-ask, .git-row').every((element) => element.scrollWidth <= element.clientWidth + 1)]]);
  setPrefs({ language: 'zh', theme: 'dark' });
  await until(() => words('.panel-title') === '改动', 5000);
  click('.panel [data-act="full"]');
  await until(() => present('.review:not(.wide) .git-row'), 5000);
}

/** What others pushed: heard when the window opens, listed, taken in; then on a branch where both sides changed one line. */
async function pulled(step: Walk['step']): Promise<void> {
  await actions.newSession(bridge.selftestProject.replace(/[^/\\]+$/, 'pulling'));
  await until(() => present('.tools [data-tool="changes"]'), 5000);
  click('.tools [data-tool="changes"]');
  await until(() => present('.panel') && present('.panel-head [role="radio"]'), 5000);
  all('.panel [role="radio"]').find((one) => one.textContent?.includes('未提交') === true)?.click();
  await until(() => words('.git-row').includes('落后'), 60_000);
  const [readme, retry] = [await bridge.call('changes.read', project(), 'README.md'), await bridge.call('changes.read', project(), 'src/retry.ts').catch(() => undefined)];
  await step('pull-behind', [
    ['behind-said', () => words('.git-row').includes('落后 3 个提交')],
    ['behind-ways', () => present('[data-act="pull"]') && present('[data-act="check"]') && !present('[data-act="push"]')],
    ['behind-untouched', () => (readme as { readonly text?: string }).text?.includes('pnpm dev') === true && retry === undefined],
  ]);
  click('[data-act="incoming"]');
  await until(() => all('.git-commits li').length === 3, 3000);
  await step('pull-listed', [
    ['listed-commits', () => words('.git-commits').includes('docs: 写明重试的次数') && words('.git-commits').includes('林溪')],
    ['listed-how', () => words('.git-ask').includes('分支将前进到最新的提交')],
  ]);
  click('[data-act="pull-now"]');
  // How it went is said at once, how the branch stands when git was asked again.
  await until(() => words('.git-last').includes('已拉取') && words('.git-row').includes('与远端一致'), 15_000);
  const now = (await bridge.call('changes.read', project(), 'src/retry.ts').catch(() => undefined)) as { readonly text?: string } | undefined;
  await step('pull-made', [
    ['pulled-said', () => words('.git-last').includes('已拉取 3 个提交') && words('.git-row').includes('与远端一致')],
    ['pulled-disk', () => now?.text?.includes('retries = 2') === true],
    ['pulled-keeps', () => words('.review .file-row').includes('README.md')],
  ]);

  const place = '.where [data-act="branches"]';
  click(place);
  await until(() => present('.branch-menu .choice'), 5000);
  click('.branch-menu .choice', 'fix/超时');
  await until(() => words('.git-row').includes('fix/超时') && words('.git-row').includes('落后 1'), 10_000);
  click('[data-act="pull"]');
  await until(() => present('.git-commits li'), 3000);
  await step('pull-both', [
    ['both-said', () => words('.git-row').includes('领先 1 个提交') && words('.git-row').includes('落后 1 个提交')],
    ['both-how', () => words('.git-ask').includes('合并提交')],
  ]);
  click('[data-act="pull-now"]');
  await until(() => present('.git-ended.failed'), 15_000);
  const kept = (await bridge.call('changes.read', project(), 'README.md')) as { readonly text?: string };
  await step('pull-in-the-way', [
    ['way-files', () => words('.git-ended.failed li') === 'README.md'],
    ['way-untouched', () => kept.text?.includes('pnpm dev') === true],
  ]);
  setField(WORDS, 'docs: 怎样运行');
  await pause(100);
  click('[data-act="commit"]');
  await until(() => words('.git-row').includes('领先 2'), 15_000);
  await wideLine(step);
  click('[data-act="pull"]');
  await until(() => present('[data-act="pull-now"]'), 3000);
  click('[data-act="pull-now"]');
  await until(() => present('.git-ask.merging') && all('.pick-row.conflict').length === 2, 15_000);
  await step('pull-conflict', [
    ['conflict-files', () => all('.pick-row').slice(0, 2).map((one) => (one.matches('.conflict') ? one.querySelector('.path-name')?.textContent : '')).join(' ') === 'README.md src/timeouts.ts' && !present('.git-ask.merging li')],
    ['made-lines', () => aligned('.panel')],
    ['conflict-ways', () => present('[data-act="hand-conflicts"]') && present('[data-act="unmerge-ask"]') && !present('[data-act="push"]') && !present('[data-act="pull"]')],
    ['conflict-once', () => !present('.git-ended.failed')],
  ]);
  setPrefs({ theme: 'light' });
  click('.panel [data-act="full"]');
  await until(() => present('.review.wide .git-ask.merging') && all('.dr .cf-ours, .dr.cf-ours').length > 0, 5000);
  await pause(400);
  await step('pull-conflict-wide', [['conflict-sides', () => all('.dr .cf-ours, .dr.cf-ours').length > 0 && all('.dr .cf-theirs, .dr.cf-theirs').length > 0 && all('.dr .cut.from').length === 3], ['conflict-fits', () => all('.git-part, .git-ask, .git-row').every((element) => element.scrollWidth <= element.clientWidth + 1)], ['conflict-row', () => inSight('.files-col .git-line > .git-row', '.files-col')], ['made-lines', () => aligned('.panel')]]);
  // One place settled, the settling taken back, settled again by both; then the file.
  const readmeNow = async (): Promise<string> => ((await bridge.call('changes.read', project(), 'README.md')) as { readonly text?: string }).text ?? '';
  click('.review .file-row', 'README.md');
  await until(() => words('.file-head').includes('README.md') && all('.settling').length > 0, 5000);
  const stopped = await readmeNow();
  const ways = words('.settling');
  click('.settling [data-way="theirs"]');
  await until(() => !present('.settling'), 8000);
  const [theirs, offered] = [await readmeNow(), present('.pick-row.conflict [data-act="resolve"]') || (await until(() => present('.pick-row.conflict [data-act="resolve"]'), 8000))];
  await step('pull-settled', [
    ['settled-ways', () => ways.includes('采用当前更改') && ways.includes('采用传入更改') && ways.includes('保留双方更改')],
    ['settled-disk', () => stopped.includes('<<<<<<< ') && !/^[<=>]{7}/m.test(theirs) && theirs !== stopped],
    ['settled-offered', () => offered !== false && all('.pick-row.conflict [data-act="resolve"]').length === 1],
  ]);
  click('.banner .link', '撤销');
  await until(() => present('.settling'), 8000);
  const again = await readmeNow();
  await until(() => !present('.pick-row.conflict [data-act="resolve"]'), 8000);
  click('.settling [data-way="both"]');
  await until(() => !present('.settling'), 8000);
  await until(() => present('.pick-row.conflict [data-act="resolve"]'), 8000);
  const both = await readmeNow();
  await step('pull-settle-row', [['made-lines', () => aligned('.panel')]]);
  click('.pick-row.conflict [data-act="resolve"]');
  await until(() => all('.pick-row.conflict').length === 1, 10_000);
  await step('pull-resolved', [
    ['settled-back', () => again === stopped],
    ['settled-both', () => both.length > theirs.length && !/^[<=>]{7}/m.test(both)],
    ['resolved-left', () => words('.pick-row.conflict .path-name') === 'src/timeouts.ts'],
  ]);
  setPrefs({ theme: 'dark' });
  click('.panel [data-act="full"]');
  await until(() => present('.review:not(.wide) .git-ask.merging'), 5000);
  click('[data-act="hand-conflicts"]');
  await until(() => field('.capsule textarea') !== '', 3000);
  await step('pull-handed', [['handed-words', () => field('.capsule textarea').includes('src/timeouts.ts') && field('.capsule textarea').includes('git add')]]);
  typeIn('');
  click('[data-act="unmerge-ask"]');
  await until(() => present('.confirm [data-act="yes"]'), 3000);
  await step('pull-leave', [['leave-said', () => words('.confirm').includes('已解决的冲突会丢失')]]);
  click('.confirm [data-act="yes"]');
  await until(() => !present('.git-ask.merging') && present('[data-act="pull"]'), 15_000);
  const back = (await bridge.call('changes.read', project(), 'src/timeouts.ts')) as { readonly text?: string };
  await step('pull-left', [
    ['left-disk', () => back.text?.includes('refresh: 5000') === true && !back.text.includes('<<<<')],
    ['left-row', () => words('.git-row').includes('领先 2 个提交') && words('.git-row').includes('落后 1 个提交')],
  ]);
  // The same merge again, each file settled as it was on this side: no change is left, and it is still to be committed.
  click('[data-act="pull"]');
  await until(() => present('[data-act="pull-now"]'), 3000);
  click('[data-act="pull-now"]');
  await until(() => present('.git-ask.merging') && all('.pick-row.conflict').length === 2, 15_000);
  for (const name of ['README.md', 'src/timeouts.ts']) {
    click('.review .file-row', name.split('/').at(-1)!);
    await until(() => words('.file-head').includes(name.split('/').at(-1)!) && present('.settling'), 8000);
    while (present('.settling')) {
      const left = all('.settling').length;
      click('.settling [data-way="ours"]');
      if (!(await until(() => all('.settling').length < left, 8000))) break;
    }
    const rows = all('.pick-row.conflict').length;
    // As it was before the merge, it is no change any more: it is marked where the merge is told of.
    if (await until(() => present('.git-ask.merging li [data-act="resolve"]'), 8000)) click('.git-ask.merging li [data-act="resolve"]');
    await until(() => !present('.git-ask.merging li') && all('.pick-row.conflict').length < rows, 10_000);
  }
  await until(() => words('.git-ask.merging').includes('冲突均已解决') && all('.pick-row').length === 0, 8000);
  const box = (): boolean => present(WORDS) && document.querySelector<HTMLButtonElement>('[data-act="commit"]')?.disabled === false;
  await step('pull-all-ours', [['ours-none', () => all('.pick-row').length === 0], ['ours-box', box], ['made-lines', () => aligned('.panel')]]);
  click('.panel [data-act="full"]');
  await until(() => present('.review.wide .git-ask.merging'), 5000);
  await pause(300);
  await step('pull-all-ours-wide', [['ours-box', box], ['made-lines', () => aligned('.panel')]]);
  click('[data-act="commit"]');
  await until(() => !present('.git-ask.merging'), 15_000);
  await until(() => !words('.git-row').includes('落后'), 8000);
  await step('pull-ours-made', [['ours-made', () => !present('.git-ask.merging') && words('.git-row').includes('领先 3 个提交') && !words('.git-row').includes('落后')]]);
  click('.panel [data-act="full"]');
  press('Escape');
  await until(() => !present('.panel'), 3000);
}

export const walk: AreaWalk = {
  titles: {
    'changes-card': '一輪結束：改動卡，逐文件寫加減行數',
    'card-counts-commands': '六個文件都在：命令刪的、改名的、新建的也算',
    'card-lines': '每個文件有加減行數，只改了名的沒有',
    'changes-peek': '停在一個文件上：旁邊浮出它的差異',
    'peek-drawn': '差異畫出來了',
    'changes-undo-look': '回退點：撤銷之前先列出每個文件會怎樣',
    'undo-lists-kept': '手動改過的文件列在不會還原裡',
    'undo-lists-back': '會還原的文件列出來了',
    'undo-counts': '還原的和刪除的分開數',
    'changes-rewrite': '改寫：先說將撤銷什麼，再放回輸入框',
    'rewrite-lists': '列出會還原的文件',
    'changes-undone': '撤銷之後：對話裡一行結果，沒有還原的寫明原因',
    'undone-said': '寫明還原了幾個、哪個沒有還原',
    'undone-disk': '那個文件還是手動改的樣子',
    'changes-redo-look': '取消撤銷：同樣先看',
    'changes-redone': '撤銷的撤銷：對話和文件都回來了',
    'redone-turn': '第二輪回到對話裡',
    'files-tree': '「文件」窗：項目的文件樹，按需展開',
    'files-field': FIELD_TITLE,
    'files-folders-first': '文件夾在前',
    'files-ignored': '.gitignore 忽略的不列出',
    'files-mark-in': '合着的文件夾裡有本會話改過的文件：空心點',
    'files-view': '小窗裡看一個文件：路徑、行數、大小、第幾輪改過',
    'files-lines': '寫明行數',
    'files-coloured': '內容按語言上色',
    'files-fits': '小窗裡沒有橫向溢出',
    'files-full': '鋪滿：左邊樹，右邊內容',
    'files-beside': '兩欄並排',
    'files-mark-changed': '本會話改過的文件有實心點',
    'files-cited': '「引用」把文件名放進輸入框',
    'files-long': '按名稱找到六千行的文件，從頭滾到尾',
    'files-found': '只列出名稱匹配的',
    'files-long-whole': '整個文件都能滾到',
    'files-binary': '二進制文件',
    'files-binary-said': '說明不能預覽',
    'files-named': '回答裡的文件位置能點',
    'named-link': '存在的文件是鏈接',
    'named-missing': '不存在的文件照常顯示為文字',
    'files-named-open': '點開後跳到那一行',
    'named-line': '那一行在畫面裡並標出',
    'files-in-answer': '代碼塊的頭寫文件名，指向項目文件的鏈接在窗口裡打開',
    'sent-to-end': '從輸入框發出後，視圖回到最新',
    'answer-code-file': '代碼塊頭上的文件名能點',
    'answer-link-file': '文檔鏈接能點',
    'answer-plain-code': '不是文件的行內代碼不變',
    'files-kept': '生成的文件：圖片縮略圖和長輸出',
    'kept-pictures': '兩張圖片',
    'kept-output': '長輸出寫明命令',
    'kept-sizes': '寫明大小',
    'changes-window': '改動小窗，剛打開：整個會話的文件，下面是第一個的差異',
    'window-whole': '八個文件都在眼前，代碼的開頭也在',
    'window-lines': '名字、數字、鍵都在線上',
    'changes-arrows': '方向鍵在清單裡走：下面換成那個文件，清單還在',
    'arrows-stay': '清單沒有動，選中的是下一個',
    'changes-read-1440': '按下一個文件，1440×900：它佔住窗口', 'changes-read-1000': '1000×860：同樣', 'changes-read-en': '英文、淺色',
    'read-there': '清單在上面看不見了，文件頭貼着頂上', 'read-room': '放得下至少十六行代碼', 'read-place': '寫着是第幾個文件',
    'changes-more': '「⋯」：換行、打開方式、複製路徑都在裡面', 'more-all': '每一樣都有名字',
    'changes-acts': '指着一段：這一段的鍵才出現', 'acts-one': '別的段沒有', 'acts-none': '沒指着時一個都沒有',
    'changes-next': 'N 走完這個文件的兩處，再到下一個；末尾有「下一个」', 'next-top': '從它的開頭看起',
    'changes-list-back': '按左上角的數回到清單', 'list-back': '清單在眼前，光標在看過的那個文件上',
    'window-files': '兩輪改的文件都在',
    'window-diff': '差異畫出來了',
    'window-turns': '每個文件寫著是第幾輪改的',
    'changes-review': '鋪滿審閱：左邊文件，右邊左右對比',
    'review-beside': '文件在左、差異在右',
    'review-sides': '舊的在左，新的在右',
    'changes-keys': '按鍵：N 下一處，到底了接著下一個文件；[ 回上一個文件',
    'keys-change': 'N 按兩次到第二處',
    'keys-file': '再按到了下一個文件的第一處',
    'keys-back': '[ 回到原來的文件',
    'changes-note-sent': '意見正在修改時，原來的已隨消息發出', 'note-own': '寫好的成為新的一條',
    'changes-note-left': '意見寫到一半，去了別的頁再回來', 'note-there': '寫的字還在那幾行下面',
    'changes-note': '選幾行寫意見：寫好的留在那幾行下面，正在寫的是輸入框',
    'note-kept': '寫好的一條在',
    'note-box': '輸入框在選中的行下面',
    'changes-notes-sent': '意見隨消息發出：對話裡是一張短卡，不是一頁代碼',
    'notes-chip-gone': '輸入框裡的標記收走了',
    'notes-card': '對話裡列出兩條',
    'pull-behind': '打開窗時已問過遠端：落後幾個提交，文件還沒動',
    'behind-said': '寫明落後 3 個',
    'behind-ways': '能拉取、能再檢查；推送收起',
    'behind-untouched': '沒有拉取之前文件不變',
    'pull-listed': '先看會拉取什麼',
    'listed-commits': '列出每個提交和是誰的',
    'listed-how': '說明分支直接前進',
    'pull-made': '拉取之後',
    'pulled-said': '說明拉取了幾個，與遠端一致',
    'pulled-disk': '新的文件在磁盤上',
    'pulled-keeps': '不相干的未提交修改還在',
    'pull-both': '兩邊都有提交：先說會生成合併提交',
    'both-said': '領先和落後都寫明',
    'both-how': '說明會生成合併提交',
    'pull-in-the-way': '未提交的修改擋着：列出文件，什麼都沒動',
    'way-files': '列出的是那個文件',
    'way-untouched': '那個文件還是原樣',
    'pull-conflict': '有衝突：哪些文件，兩條路',
    'conflict-files': '有衝突的兩個文件排在清單最前面，各自標明',
    'line-both': '鋪滿：分支是一條線，要拉取的一個在旁邊，自己做的兩個各有名字', 'line-both-en': '英文、淺色',
    'line-names': '三個提交都寫着名字', 'line-pull': '拉取的鍵在那一個提交上，此時沒有推送',
    'pull-settle-row': '改完的文件：那一行上有「标记为已解决」',
    'conflict-ways': '交給 Agent，或放棄合併；推送和拉取收起',
    'conflict-once': '只說一次',
    'conflict-sides': '兩邊的內容各一種底色，標記行寫明是誰的', 'pull-conflict-wide': '鋪滿、淺色下的衝突',
    'pull-settled': '一處衝突採用了傳入的一側',
    'settled-ways': '三種處理方式都在標記行上',
    'settled-disk': '文件裡沒有標記了',
    'settled-offered': '沒有標記的文件可以標為已解決',
    'pull-resolved': '撤銷以後改為保留雙方，文件標為已解決',
    'settled-back': '撤銷以後與原來一字不差',
    'settled-both': '兩邊的內容都在',
    'resolved-left': '只剩另一個文件',
    'conflict-fits': '窄的一列裡放得下',
    'conflict-row': '有衝突時分支那一行整行都在',
    'pull-handed': '交給 Agent：話放進輸入框，不自動發',
    'handed-words': '寫着哪些文件、怎樣算解決',
    'pull-leave': '放棄合併前先說會失去什麼',
    'leave-said': '說明已處理的衝突會丟失',
    'pull-left': '回到合併之前',
    'left-disk': '文件是合併之前的樣子',
    'left-row': '領先和落後照舊',
    'pull-all-ours': '兩個文件都按自己這邊解決：沒有改動了，合併仍可提交', 'ours-none': '清單是空的', 'ours-box': '提交說明和提交的鍵都在', 'pull-all-ours-wide': '鋪滿：同樣',
    'pull-ours-made': '提交之後', 'ours-made': '合併完成：領先 3 個，不再落後',
    'changes-head': '未提交：按文件夾排，分支和提交、推送',
    'head-count': '標題欄寫的未提交數和窗裡列的一樣',
    'head-branch': '寫著分支',
    'head-files': '文件列出來了',
    'head-ticks': '每個文件前面能選進提交；人手動暫存過一個文件，開始時就只選它',
    'commit-chosen': '選提交什麼：留下一個文件，另一個文件只提交一段；說明由後台模型起草',
    'chosen-count': '寫著選了幾個',
    'chosen-part': '那個文件的框是「一部分」，那一段的框空著',
    'chosen-words': '起草的說明在框裡',
    'commit-refused': '鉤子不讓提交：原樣顯示它寫了什麼，沒有提交',
    'refused-said': '鉤子的話在',
    'refused-files': '文件都還在列表裡',
    'commit-made': '提交了：寫明是哪一條，能撤銷；沒選的留在列表裡',
    'made-row': '寫著提交號和說明',
    'made-left': '列表裡剩沒提交的',
    'made-lines': '名字、數字、鍵都在線上',
    'commit-files': '鋪滿：一個文件一行；新文件只有一邊，佔整個寬度', 'files-many': '列表放得下至少十二個文件', 'files-one-side': '沒有空着的一欄，也沒有左右對比的鍵',
    'made-ahead': '分支領先一個提交，推到哪裡寫著',
    'commit-undone': '撤銷提交：修改回到未提交，說明放回框裡',
    'undone-words': '說明回來了',
    'undone-files': '文件回到列表裡，和提交前選的一樣',
    'programs-asked': '鉤子在 Agent 開始工作後變了：提交前先列出來，從「取消」開始',
    'asked-hook': '寫著是哪個鉤子、現在的內容',
    'asked-begins-no': '焦點在「取消」上',
    'asked-fits': '整個在窗口裡',
    'programs-left': '取消：什麼都沒做，選的文件和說明都在',
    'left-as-was': '沒有提交，也不報錯',
    'programs-over-menu': '在分支菜單裡換分支，也先列出來；菜單留在後面（淺色）',
    'over-menu-open': '分支菜單還開著，框在窗口裡',
    'over-scrolls': '很長的鉤子在框裡滾動，不橫向溢出',
    'commit-pushed': '再提交，推送：和遠端一致，不能再撤銷提交',
    'pushed-even': '寫著與遠端一致',
    'pushed-keeps': '撤銷提交沒有了',
    'branch-menu': '標題欄點分支：找一個，或寫個新名字',
    'branch-listed': '本地的分支都在，當前的打勾',
    'branch-new': '新名字下面是「新建分支」',
    'branch-goes-along': '寫明未提交的修改會跟著走',
    'branch-stopped': '會覆蓋未提交的修改時不切換，寫明是哪些文件',
    'stopped-files': '列出文件',
    'stopped-stays': '還在原來的分支',
    'push-asked': '新分支第一次推送：先說明推到哪裡、設不設上游',
    'asked-where': '寫著遠端和分支',
    'request-form': '合併請求：標題和說明從提交裡來，寫明在哪裡完成',
    'request-filled': '標題填好了',
    'request-where': '寫明會在瀏覽器裡打開',
    'request-room': '填在寬的一欄裡，創建的按鈕看得見',
    'request-aside': '填到一半去看文件：表單讓開，內容留著',
    'aside-file': '看的是文件，「合并请求…」能回去',
    'request-back': '回到表單',
    'back-kept': '填過的還在',
    'request-made': '用命令行工具創建之後：檢查跑到哪裡',
    'made-runs': '寫明完成了幾項；沒有失敗，不能交',
    'made-beside': '每一項檢查列在寬的一欄裡，不再請人創建',
    'request-news': '窗關著時有了消息：「改动」上有一點',
    'news-said': '說明哪一項沒通過、幾條新評論',
    'request-failed': '檢查和評論：哪一項沒通過，誰在哪一行寫了什麼',
    'failed-which': '寫明是哪一項，並排在最前',
    'failed-comments': '兩條新評論，寫明文件和行',
    'failed-new': '新的有點，從小窗到整頁都在',
    'failed-tool': '看過失敗的檢查，工具上不再是紅的',
    'request-handed': '交給 Agent：輸入框裡兩件，能打開看，還沒有發出',
    'handed-reached': '按鈕都點得到，不被系統的按鈕壓住', 'handed-log': '有日誌的末尾，沒有後面的收尾',
    'handed-marked': '標明是外面的文字',
    'handed-still': '只能看，不能改；沒有開始工作',
    'request-small': '小窗、淺色：檢查和評論在一欄裡',
    'small-seen': '看過、交過的不再是新的',
    'small-fits': '沒有橫著溢出',
    'request-sent': '和自己的話一起發出：對話裡是兩張小卡',
    'sent-pieces': '寫明是檢查還是評論、哪一個請求',
    'sent-gone': '輸入框裡收走了',
    'request-unread': '連不上托管服務：請求已創建，讀不到什麼也說明白',
    'unread-made': '寫著已創建，不再請人創建',
    'unread-why': '寫明連不上',
    'commit-light': '淺色：小窗裡的提交和分支',
    'light-fits': '沒有橫著溢出',
    'changes-long': '改了兩千行的文件：只畫看得見的行',
    'long-drawn': '差異畫出來了',
    'long-few-rows': '頁面裡的行不多於三百',
    'changes-part': '撤銷一段：只有這一段回到修改前，別的留著',
    'part-disk': '磁盤上這一段是修改前的，後面加的還在',
    'part-diff': '差異裡少了這一段',
    'part-said': '頂上說做了，旁邊能恢復',
    'changes-file-asked': '還原手動改過的文件：先說清楚，讓人決定',
    'asked-said': '寫著之後又被修改',
    'asked-untouched': '這時文件還沒動',
    'changes-file-back': '仍然還原：文件回到修改前，從列表裡去掉',
    'back-gone': '列表裡沒有它了',
    'back-disk': '磁盤上是修改前的內容',
    'back-next': '接著看的是列表裡的下一個文件',
    'changes-back-note': '對話裡留一行：還原了哪些文件，能一起恢復',
    'back-names': '兩個文件都列了，只還原一段的註明',
    'changes-back-again': '恢復修改：兩個文件都回到還原之前，那一行也去掉',
    'again-disk': '磁盤上和還原之前一樣',
    'again-note': '那一行沒有了',
    'turns-go': '點回退點的一行：對話到那一輪，鋪滿的窗口讓開',
    'go-there': '對話停在第 1 輪開始的地方',
    'go-beside': '窗口縮回一旁，仍開著',
    'turns-go-narrow': '480 寬時窗口蓋住對話：關上，露出那一輪',
    'go-closed': '窗口關上了，對話停在第 1 輪',
    'changes-narrow': '480 寬：改動卡和小窗',
    'undo-beside': '撤銷預覽：這一輪裡別人寫的文件和自己命令寫的分開，仍在運行的後台命令可以先停',
    'beside-none-ran': '沒有命令在運行時寫的文件不還原，寫明原因',
    'beside-unclear': '後台命令運行期間新建的文件不還原，寫明無法確認',
    'beside-unsure': '後台命令運行期間修改的文件會還原，寫明無法確認，可以選保留',
    'beside-own': '命令裡寫明的文件照常還原',
    'beside-big': '過大的新文件沒有快照：寫明保持現狀',
    'beside-named': '標題和按鈕都寫「撤销第 1 轮」',
    'beside-still-on': '後台命令有一格，默認不勾',
    'beside-inside': '命令長的截短，不伸出窗口',
    'undo-beside-chosen': '勾上「撤销前停止」，一個文件選「保留」',
    'beside-ticked': '勾上了',
    'beside-kept': '寫著保留當前內容',
    'undo-beside-done': '撤銷之後：對話裡一行，後台命令停了，沒有新的一輪',
    'beside-stopped': '後台命令已結束',
    'beside-files': '別人的文件還在，命令寫的刪除了',
    'beside-no-turn': '沒有自己開始新的一輪',
    'narrow-fits': '沒有橫著溢出',
    'narrow-head': '一段的頭裡放不下時換行，沒有被截掉的按鈕',
  },
  async run({ step }) {
    // A session of its own: what it counts is only what it did.
    await actions.newSession(bridge.selftestProject);
    const first = await turn('one');
    await until(() => all('.changes-card .n-add').length > 4, 8000);
    await step('changes-card', [
      ['turn-ended', () => first],
      ['card-counts-commands', () => words('.cc-toggle').includes('6')],
      ['card-lines', () => all('.cc-row').length > 3 && all('.cc-row').every((row) => (row.querySelector('.n-add') === null) === (row.querySelector('.kind')?.textContent === '重命名'))],
    ]);
    const row = all('.cc-row')[3];
    over(row);
    await until(() => present('.peek .difference .dr'), 5000);
    await step('changes-peek', [['peek-drawn', () => present('.peek .difference .dr.add')]]);
    out(row);
    await until(() => !present('.peek'), 2000);

    await turn('two');
    await until(() => all('.changes-card').length === 2, 8000);
    await bridge.call('changes.test-write', project(), 'src/config.ts', "export const config = {\n  api: 'https://api.example.com',\n  retries: 3,\n};\n");
    document.querySelector<HTMLButtonElement>('.tools [data-tool="turns"]')?.click();
    await until(() => all('[data-act="before-turn"]').length >= 2, 5000);
    all('[data-act="before-turn"]')[1]?.click();
    await until(() => present('.undo-preview'), 8000);
    await step('changes-undo-look', [
      ['undo-lists-kept', () => words('.undo-preview .kept').includes('config.ts')],
      ['undo-lists-back', () => words('.undo-preview .undo-files').includes('.md')],
      ['undo-counts', () => {
        const does = all('.undo-preview .does').map((one) => one.textContent ?? '');
        const said = (name: string, of: readonly string[]): string => (does.filter((one) => of.includes(one)).length === 0 ? '' : `${name} ${String(does.filter((one) => of.includes(one)).length)}`);
        return words('.undo-sums > *') === [`${String(does.length)} 个文件`, said('还原', ['还原', '重新创建']), said('删除', ['删除']), said('保留', ['保留'])].filter((one) => one !== '').join('\n');
      }],
    ]);
    document.querySelector<HTMLButtonElement>('.panel [aria-label="关闭"]')?.click();
    await until(() => !present('.panel'), 3000);

    all('.msg.person .acts button[aria-haspopup="dialog"]').at(-1)?.click();
    await until(() => present('.rewrite .undo-files'), 8000);
    await step('changes-rewrite', [['rewrite-lists', () => words('.rewrite .undo-files').includes('.md')]]);
    click('.rewrite .btn', '取消');

    document.querySelector<HTMLButtonElement>('.tools [data-tool="turns"]')?.click();
    await until(() => all('[data-act="before-turn"]').length >= 2, 5000);
    all('[data-act="before-turn"]')[1]?.click();
    await until(() => present('.undo-preview .btn.primary'), 8000);
    click('.undo-preview .btn.primary');
    await until(() => present('.undo-kept'), 10_000);
    document.querySelector<HTMLButtonElement>('.panel [aria-label="关闭"]')?.click();
    await until(() => !present('.panel'), 3000);
    const now = (await bridge.call('changes.read', project(), 'src/config.ts')) as { readonly text?: string };
    await step('changes-undone', [
      ['undone-said', () => words('.undo-kept').includes('src/config.ts')],
      ['undone-disk', () => now.text?.includes('retries: 3') === true],
    ]);
    click('.msg.note .link', '恢复');
    await until(() => present('.undo-preview .btn.primary'), 8000);
    await step('changes-redo-look', [['undo-lists-back', () => words('.undo-preview .undo-files').includes('.md')]]);
    click('.undo-preview .btn.primary');
    await until(() => all('.changes-card').length === 2, 10_000);
    document.querySelector<HTMLButtonElement>('.panel [aria-label="关闭"]')?.click();
    await until(() => !present('.panel'), 3000);
    await pause(300);
    await step('changes-redone', [['redone-turn', () => all('.msg.person').length === 2]]);

    // A row goes to its turn: the window makes room for the conversation.
    const isAt = (n: number): boolean => {
      const [row, chat] = [document.querySelector(`.msg[data-turn="${String(n)}"]`)?.getBoundingClientRect(), document.querySelector('.chat')?.getBoundingClientRect()];
      return row !== undefined && chat !== undefined && row.top >= chat.top - 1 && row.top < chat.top + chat.height / 2;
    };
    click('.tools [data-tool="turns"]');
    await until(() => all('.turn-row button.grow').length === 2, 5000);
    click('.panel [data-act="full"]');
    await pause(400);
    click('.turn-row button.grow');
    await until(() => isAt(1), 5000);
    await pause(400);
    await step('turns-go', [
      ['go-there', () => isAt(1)],
      ['go-beside', () => (document.querySelector('.panel')?.clientWidth ?? 9999) < 600],
    ]);
    await sizeTo(480, 860);
    await atEnd();
    click('.turn-row button.grow');
    await until(() => !present('.panel') && isAt(1), 5000);
    await step('turns-go-narrow', [['go-closed', () => !present('.panel') && isAt(1)]]);
    await sizeTo(1000, 860);
    await atEnd();

    // The whole session in the small window, a file chosen.
    click('.tools [data-tool="changes"]');
    await until(() => present('.review .file-row') && present('.review .dr'), 8000);
    await smallWindow(step);

    // The page filled: files beside, old and new side by side; comments on lines.
    await sizeTo(1400, 900);
    click('.panel [data-act="full"]');
    await until(() => present('.review.wide .dr.sides'), 8000);
    await step('changes-review', [
      ['review-beside', () => (document.querySelector('.files-col')?.getBoundingClientRect().right ?? 1) <= (document.querySelector('.diff-col')?.getBoundingClientRect().left ?? 0) + 1],
      ['review-sides', () => present('.dr.sides .del') && present('.dr.sides .add')],
    ]);
    // From change to change by keys, on into the next file, and back.
    for (let at = 0; at < 2; at += 1) keyOn('.diff-col', 'n');
    await pause(100);
    const second = words('.diff-col .stepper').includes('2 / 2');
    keyOn('.diff-col', 'n');
    await until(() => words('.diff-col .file-head').includes('config.ts') && words('.diff-col .stepper').includes('1 / '), 5000);
    const onward = words('.diff-col .file-head').includes('config.ts') && words('.diff-col .stepper').includes('1 / ');
    keyOn('.diff-col', '[');
    await until(() => words('.diff-col .file-head').includes('session.ts') && present('.dr.sides .add'), 5000);
    await step('changes-keys', [
      ['keys-change', () => second],
      ['keys-file', () => onward],
      ['keys-back', () => words('.diff-col .file-head').includes('session.ts')],
    ]);
    // Half written, the page left and come back to.
    await choose('new', 2, 3);
    setField('.note-box textarea', '超时时间不要');
    const own = getState().active;
    actions.activate(BENCH);
    await until(() => !present('.panel'), 3000);
    actions.activate(own);
    await until(() => present('.review.wide .dr.sides .add'), 8000);
    await pause(200);
    await step('changes-note-left', [['note-there', () => document.querySelector<HTMLTextAreaElement>('.note-box textarea')?.value === '超时时间不要']]);
    if (!present('.note-box')) await choose('new', 2, 3);
    setField('.note-box textarea', '超时时间不要写死，从配置里读。');
    click('.note-box .btn.primary');
    await until(() => present('.note-kept'), 3000);
    await choose('new', 21, 22);
    setField('.note-box textarea', '重试前先等 200 毫秒，避免上游刚恢复时被重试请求打满。');
    await step('changes-note', [
      ['note-kept', () => all('.note-kept').length === 1],
      ['note-box', () => present('.note-box')],
    ]);
    click('.note-box .btn.primary');
    await until(() => all('.note-kept').length === 2, 3000);
    // One of them being changed as they go with the next message: what is written of it is a comment of its own then.
    click('.note-kept .link');
    await until(() => present('.note-box'), 3000);
    setField('.note-box textarea', '改过的意见');
    await turnBySending('self-test changes: notes');
    const left = !present('.chip.comments');
    click('.note-box .btn.primary');
    await until(() => present('.chip.comments'), 3000);
    await step('changes-note-sent', [['note-own', () => left && words('.chip.comments').includes('1') && words('.note-kept').includes('改过的意见')]]);
    click('.chip.comments > button:last-of-type');
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await step('changes-notes-sent', [
      ['notes-chip-gone', () => !present('.chip.comments')],
      ['notes-card', () => all('.notes-sent li').length === 2],
    ]);

    click('.tools [data-tool="changes"]');
    await until(() => present('.panel'), 3000);
    click('.panel [data-act="full"]');
    await until(() => present('.review.wide'), 5000);
    click('.panel-head [role="radio"]', '未提交');
    await until(() => present('.git-row') && present('.review .file-row'), 8000);
    all('.files-sum .icon')[0]?.click();
    await until(() => present('.file-row.folder'), 3000);
    await until(() => present('.pick-row .pick-box'), 3000);
    await step('changes-head', [
      ['head-branch', () => words('.git-row').includes('main') && words('.git-row').includes('origin/main')],
      ['head-files', () => all('.file-row:not(.folder)').length >= 6],
      ['head-count', () => /^(\d+)/.exec(words('.dirty'))?.[1] === /\/ (\d+)/.exec(words('.files-sum'))?.[1]],
      ['head-ticks', () => taken()[0] === 1 && taken()[1] >= 6 && boxOf('rows.txt')?.getAttribute('aria-checked') === 'true'],
    ]);
    all('.files-sum .icon')[0]?.click();
    await committed(step);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    await turn('rows');
    // Only a command changed it: the card names no file until the turn is compared.
    const itsRow = (): HTMLElement | null | undefined => (all('.changes-card').length === 3 ? all('.changes-card').at(-1)?.querySelector<HTMLElement>('.cc-row') : undefined);
    await until(() => itsRow() instanceof HTMLElement, 15_000);
    itsRow()?.click();
    await until(() => present('.review .dr'), 8000);
    click('.panel [data-act="full"]');
    await until(() => present('.review.wide .dr'), 8000);
    await scrolled('.diff-col');
    await step('changes-long', [
      ['long-drawn', () => present('.review .dr')],
      ['long-few-rows', () => all('.review .dr').length < 300],
    ]);

    click('.panel [data-act="full"]');
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // Less than an undo: one stretch, then a file someone changed by hand since.
    const text = async (path: string): Promise<string> => ((await bridge.call('changes.read', project(), path)) as { readonly text?: string }).text ?? '';
    click('.tools [data-tool="changes"]');
    await until(() => present('.review .file-row'), 5000);
    click('.panel [data-act="full"]');
    // It was opened at one turn: over git's view to the whole session again.
    click('.panel-head [role="radio"]', '未提交');
    await until(() => present('.git-row'), 8000);
    click('.panel-head [role="radio"]', '本会话');
    await until(() => words('.review .file-row').includes('session.ts') && !present('.git-row'), 8000);
    click('.review .file-row', 'session.ts');
    await until(() => words('.diff-col .file-head').includes('session.ts') && all('.dr-head').length === 2, 5000);
    const [session, config] = [await text('src/auth/session.ts'), await text('src/config.ts')];
    click('.dr-head button', '撤销这段');
    await until(() => all('.dr-head').length === 1, 8000);
    const parted = await text('src/auth/session.ts');
    await step('changes-part', [
      ['part-disk', () => parted !== session && parted.length > 0],
      ['part-diff', () => all('.dr-head').length === 1 && words('.diff-col .stepper').includes('1')],
      ['part-said', () => document.body.textContent?.includes('已撤销一段修改') === true && document.body.textContent.includes('恢复改动')],
    ]);
    click('.review .file-row', 'config.ts');
    await until(() => words('.diff-col .file-head').includes('config.ts'), 5000);
    document.querySelector<HTMLButtonElement>('.file-head [aria-label^="还原此文件"]')?.click();
    await until(() => present('.floating.confirm'), 8000);
    const untouched = (await text('src/config.ts')) === config;
    await step('changes-file-asked', [
      ['asked-said', () => words('.floating.confirm').includes('之后又被修改')],
      ['asked-untouched', () => untouched],
    ]);
    click('.floating.confirm .btn', '仍然还原');
    await until(() => !words('.review .file-row').includes('config.ts'), 8000);
    const restored = await text('src/config.ts');
    await step('changes-file-back', [
      ['back-gone', () => !words('.review .file-row').includes('config.ts')],
      ['back-disk', () => restored !== config && !restored.includes('retries: 3')],
      ['back-next', () => words('.diff-col .file-head').includes('timeout.ts')],
    ]);
    click('.panel [data-act="full"]');
    press('Escape');
    await until(() => !present('.panel'), 3000);
    await atEnd();
    await step('changes-back-note', [['back-names', () => words('.restored').includes('src/config.ts') && words('.restored').includes('（部分改动）')]]);
    click('.msg.note .link', '恢复改动');
    await until(() => !present('.restored'), 8000);
    const again = (await text('src/auth/session.ts')) === session && (await text('src/config.ts')) === config;
    await step('changes-back-again', [
      ['again-disk', () => again],
      ['again-note', () => !present('.restored')],
    ]);

    // The project's files (4.8), then what the session kept (4.5).
    click('.tools [data-tool="files"]');
    await until(() => present('.fs .tree-row'), 5000);
    const inTree = (name: string): HTMLElement | undefined => all('.tree-row').find((one) => one.querySelector('.nm')?.textContent === name);
    inTree('src')?.click();
    await until(() => inTree('auth') !== undefined, 3000);
    await step('files-tree', [
      ['files-field', evenField],
      ['files-folders-first', () => all('.tree-row .nm').map((one) => one.textContent).indexOf('src') < all('.tree-row .nm').map((one) => one.textContent).indexOf('package.json')],
      ['files-ignored', () => inTree('node_modules') === undefined && inTree('notes.local') === undefined],
      ['files-mark-in', () => inTree('auth')?.querySelector('.mod.in') !== null],
    ]);
    inTree('auth')?.click();
    await until(() => inTree('session.ts') !== undefined, 3000);
    inTree('session.ts')?.click();
    await until(() => present('.fs-text .txt'), 5000);
    await step('files-view', [
      ['files-lines', () => words('.view-head .meta').includes('行')],
      ['files-coloured', () => present('.fs-text .hljs-keyword')],
      ['files-fits', () => all('.fs, .fs-view, .view-head').every((element) => element.scrollWidth <= element.clientWidth + 1)],
    ]);
    click('.view-acts .btn', '引用');
    await until(() => (document.querySelector<HTMLTextAreaElement>('.capsule textarea')?.value ?? '') !== '', 2000);
    click('.panel [data-act="full"]');
    await until(() => present('.fs.wide .tree-row'), 5000);
    await step('files-full', [
      ['files-beside', () => present('.fs.wide .fs-tree') && present('.fs.wide .fs-view .txt')],
      ['files-mark-changed', () => inTree('session.ts')?.querySelector('.mod.changed') !== null],
      ['files-cited', () => (document.querySelector<HTMLTextAreaElement>('.capsule textarea')?.value ?? '').startsWith('@src/auth/session.ts')],
    ]);
    typeIn('');
    setField('.fs-find input', 'rows');
    await until(() => inTree('rows.txt') !== undefined, 5000);
    inTree('rows.txt')?.click();
    await until(() => words('.view-head .path-name').includes('rows.txt') && all('.fs-block').length > 10, 8000);
    await scrolled('.fs-text');
    await step('files-long', [
      ['files-found', () => all('.tree-row').length < 10],
      ['files-long-whole', () => (document.querySelector('.fs-text')?.scrollHeight ?? 0) > 6000 * 20],
    ]);
    setField('.fs-find input', 'data.bin');
    await until(() => inTree('data.bin') !== undefined, 3000);
    inTree('data.bin')?.click();
    await until(() => words('.fs-view').includes('二进制'), 3000);
    await step('files-binary', [['files-binary-said', () => words('.fs-view').includes('二进制')]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // A place named in an answer.
    // Rows far from the view are not drawn: to its start first.
    document.querySelector('.chat')?.scrollTo({ top: 0 });
    await until(() => all('.flink').some((one) => (one.textContent ?? '').includes('session.ts:18')), 5000);
    const named = all('.flink').find((one) => (one.textContent ?? '').includes('session.ts:18'));
    named?.scrollIntoView({ block: 'center' });
    await step('files-named', [
      ['named-link', () => named !== undefined],
      ['named-missing', () => !all('.flink').some((one) => (one.textContent ?? '').includes('none.ts'))],
    ]);
    named?.click();
    await until(() => present('.fs-asked'), 5000);
    await step('files-named-open', [
      ['named-line', () => { const [line, view] = [document.querySelector('.fs-asked')?.getBoundingClientRect(), document.querySelector('.fs-text')?.getBoundingClientRect()]; return line !== undefined && view !== undefined && line.top >= view.top && line.bottom <= view.bottom; }],
    ]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // Sent from the input while the view is at the start: it goes to the end.
    await turnBySending('self-test changes: kept');
    await until(() => present('.code-head .flink'), 5000);
    await step('files-in-answer', [
      ['sent-to-end', atEnd],
      ['answer-code-file', () => present('.code-head .flink')],
      ['answer-link-file', () => all('.flink').some((one) => one.textContent === '超时设置')],
      ['answer-plain-code', () => !all('.flink').some((one) => (one.textContent ?? '').includes('withTimeout'))],
    ]);
    click('.tools [data-tool="files"]');
    await until(() => present('.panel [role="radio"]'), 3000);
    click('.panel [role="radio"]', '生成的');
    await until(() => all('.shot img').length === 2 && words('.shot .meta').includes('B'), 8000);
    await step('files-kept', [
      ['kept-pictures', () => all('.shot').length === 2],
      ['kept-output', () => words('.kept-files .list').includes('seq 1 60000')],
      ['kept-sizes', () => /KB/.test(words('.kept-files .list'))],
    ]);
    press('Escape');
    await until(() => !present('.panel'), 3000);

    // As narrow as a phone.
    click('.tools [data-tool="changes"]');
    await until(() => present('.review .file-row'), 5000);
    await sizeTo(480, 860);
    await pause(400);
    // A head with all it may hold: a long fold, opened from either end.
    const head = document.querySelector<HTMLElement>('.review .dr-head');
    const long = [...['120 行未改动', '向下 20 行', '向上 20 行', '全部展开'].entries()].map(([at, said]) => Object.assign(document.createElement(at === 0 ? 'span' : 'button'), { textContent: said }));
    head?.querySelector('.num')?.after(...long);
    await pause(100);
    await step('changes-narrow', [
      ['narrow-fits', () => all('.panel-body, .chat, .changes-card').every((element) => element.scrollWidth <= element.clientWidth + 1)],
      ['narrow-head', () => head !== null && [...head.querySelectorAll('button')].every((button) => button.getBoundingClientRect().right <= head.getBoundingClientRect().right + 0.5)],
    ]);
    for (const each of long) each.remove();
    press('Escape');
    await sizeTo(1000, 860);
    await until(() => !present('.panel'), 3000);

    await pulled(step);
    await actions.newSession(bridge.selftestProject);
    await beside(step);
    await actions.newSession(bridge.selftestProject);
  },
};
