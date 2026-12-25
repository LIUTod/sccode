/** The self-test's part of the scheduled tasks together: all paused and going on, and the day's limit, reached by a real run at its time. */

import { bench } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { NO_BACKING, setPrefs, type Backing } from '../prefs.ts';
import { wallState } from '../settings/wall.ts';
import { actions, BENCH, getState } from '../store.ts';
import { openTasks } from '../taskview.ts';
import { localZone } from '../zones.ts';
import { pause, present, sizeTo, until, type AreaWalk, type Walk } from './kit.ts';
import { fits, plain } from './sight.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const words = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const times = (): string[] => all('[data-schedule] .time').map((one) => one.textContent ?? '');
/** Typed as a person types it: the field hears of it. */
const type = (selector: string, value: string): void => {
  const its = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (its === null) return;
  Object.getOwnPropertyDescriptor(its instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype, 'value')?.set?.call(its, value);
  its.dispatchEvent(new Event('input', { bubbles: true }));
};
const two = (n: number): string => String(n).padStart(2, '0');
/** A task for the minute that comes next: the host's first beat in it runs it. */
async function onceNow(name: string): Promise<string> {
  // Not made in the last seconds of a minute: the next one is still to come when it is saved.
  if (new Date().getSeconds() > 55) await pause(6000);
  const at = new Date(Date.now() + 60_000);
  const answer = await actions.ask({
    kind: 'save-schedule',
    set: { name, task: '步骤：检查链接', project: bridge.selftestProject, every: { kind: 'once', at: `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())}T${two(at.getHours())}:${two(at.getMinutes())}` }, timeZone: localZone(), budget: 200_000 },
  });
  if (!('schedule' in answer)) throw new Error(`the task ${name} was not saved: ${JSON.stringify(answer)}`);
  return answer.schedule.id;
}
/** To the next minute and the beat after it. */
const BEAT = 100_000;

const option = (group: string, name: string): HTMLElement | undefined => all(`[role="radiogroup"][aria-label="${group}"] [role="radio"]`).find((one) => one.textContent === name);
const chosen = (group: string): string => document.querySelector(`[role="radiogroup"][aria-label="${group}"] [aria-checked="true"]`)?.textContent ?? '';

const dusk: Backing = { ...NO_BACKING, kind: 'drawn', id: 'dusk' };
const PART: Readonly<Record<string, string>> = { needs: '需要处理', on: '已启用', off: '已停用' };
/** The rows of one part, by the names of their tasks. */
const rowsOf = (part: keyof typeof PART): HTMLElement[] => all(`.task-rows[aria-label="${PART[part]!}"] [data-schedule]`);
const named = (name: string): HTMLElement | undefined => all('[data-schedule]').find((one) => (one.querySelector('.task-name')?.textContent ?? '').includes(name));
const fact = (name: string): string => all('.task-fact').find((one) => one.querySelector('span')?.textContent === name)?.textContent ?? '';
const field = (label: string): HTMLElement | undefined => all('.set-field').find((one) => one.querySelector('.set-label')?.textContent === label);
const escape = (on = document.activeElement): boolean | undefined => on?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
const submit = (): void => click('[data-act="save"]');
const seen = (element: HTMLElement | null | undefined): boolean => ((box) => box !== undefined && box.top >= 0 && box.bottom <= window.innerHeight && box.height > 0)(element?.getBoundingClientRect());

/** The list as it is found in the morning: what failed first, then what runs, then what does not. */
async function listed(step: Walk['step']): Promise<void> {
  await step('tasks-list', [
    ['tasks-parts', () => ['周报草稿', '同步文档'].every((name) => rowsOf('needs').includes(named(name)!)) && rowsOf('on').includes(named('夜间测试')!) && rowsOf('off').length === 1],
    ['tasks-needs-said', () => /失败：仓库拒绝访问/.test(named('同步文档')?.textContent ?? '') && /错过：/.test(named('周报草稿')?.textContent ?? '') && named('同步文档')?.querySelector('[data-act="run"]')?.textContent === '重新运行' && named('周报草稿')?.querySelector('[data-act="run"]')?.textContent === '立即运行'],
    ['tasks-on-said', () => /每天 03:00 · 上次：.*已完成/.test(named('夜间测试')?.textContent ?? '') && /后|即将/.test(words(`.task-rows[aria-label="${PART['on']!}"] .time small`))],
    ['tasks-plain', () => plain('tasks, list')],
  ]);
  setPrefs({ theme: 'light' });
  await step('tasks-list-light', []);
  await sizeTo(480);
  await step('tasks-list-480', [['tasks-480-in', () => fits()]]);
  await sizeTo(400);
  await step('tasks-list-400', [['tasks-400-in', () => fits() && all('.task-name > .ell:first-child').every((one) => one.clientWidth >= 60)]]);
  await sizeTo();
  setPrefs({ theme: 'dark', language: 'en', backLight: dusk, backDark: dusk });
  await until(() => wallState.get().shown, 4000);
  await pause(300);
  await step('tasks-list-en', [['tasks-en-in', () => fits() && /Needs attention/.test(words('.panel'))]]);
  setPrefs({ language: 'zh', backLight: NO_BACKING, backDark: NO_BACKING });
  await pause(300);

  // The one that is off: on with one press, and off again from its page; the keys come back to its row.
  const name = rowsOf('off')[0]?.dataset['schedule'] ?? '';
  document.querySelector<HTMLElement>(`[data-schedule="${name}"] [data-act="enable"]`)?.focus();
  click(`[data-schedule="${name}"] [data-act="enable"]`);
  await until(() => rowsOf('on').some((one) => one.dataset['schedule'] === name), 3000);
  // The row went to another part, and the keys with it.
  const enabled = document.activeElement?.closest<HTMLElement>('[data-schedule]')?.dataset['schedule'] === name;
  const row = document.querySelector<HTMLElement>(`[data-schedule="${name}"] .task-name`);
  row?.focus();
  row?.click();
  await until(() => present('.task-acts'), 3000);
  await until(() => present('.runs, .part-none'), 3000);
  await step('task-one', [
    ['task-one-said', () => /后|即将/.test(fact('下次运行')) && /每 4 小时/.test(fact('频率')) && /12 小时内补做/.test(fact('错过时')) && /自动/.test(fact('权限')) && /8 万/.test(fact('每次的预算'))],
    ['task-one-plain', () => plain('tasks, one')],
  ]);
  click('.task-acts [data-act="pause"]');
  await until(() => /已停用/.test(fact('下次运行')), 3000);
  const inPage = document.querySelector('.panel')?.contains(document.activeElement) === true || document.activeElement === document.body;
  escape(document.querySelector('.task-acts [data-act="edit"]'));
  await until(() => present('.task-rows'), 3000);
  await step('task-back', [['task-enabled', () => enabled && rowsOf('off').some((one) => one.dataset['schedule'] === name)], ['task-back-focus', () => inPage && document.activeElement?.closest<HTMLElement>('[data-schedule]')?.dataset['schedule'] === name && present('.panel')]]);

  // A failed one again: it stays where it was pressed while it runs, and goes to the others once it is done.
  const failed = named('同步文档')?.dataset['schedule'] ?? '';
  // Seen as it is drawn: the run may be over before the next look.
  let stayed = false;
  const drawn = new MutationObserver(() => (stayed ||= rowsOf('needs').some((one) => one.dataset['schedule'] === failed && /正在重新运行/.test(one.textContent ?? ''))));
  drawn.observe(document.body, { subtree: true, childList: true, characterData: true });
  click(`[data-schedule="${failed}"] [data-act="run"]`);
  await until(() => stayed, 8000);
  drawn.disconnect();
  await until(() => !rowsOf('needs').some((one) => one.dataset['schedule'] === failed), 30_000);
  await until(() => /已完成/.test(named('同步文档')?.textContent ?? ''), 5000);
  await step('task-again', [
    ['task-again-said', () => stayed],
    ['task-again-done', () => /今天 .*已完成/.test(named('同步文档')?.textContent ?? '')],
    ['task-again-moved', () => failed !== '' && rowsOf('on').some((one) => one.dataset['schedule'] === failed)],
  ]);
}

/** The form: three things to say, what is seldom changed folded under a line that says how it stands, and nothing typed lost. */
async function written(step: Walk['step']): Promise<void> {
  click('[data-act="new"]');
  await until(() => present('.task-form'), 3000);
  await step('form-new', [
    ['form-three', () => ['任务内容', '运行时间', '所在项目'].every((label) => field(label) !== undefined) && !present('.task-more')],
    ['form-folded', () => /权限：自动 · 每次最多 200,000 token · 错过 12 小时内补做/.test(words('.part-more > button'))],
    ['form-alone', () => /需要批准的操作不执行/.test(words('.task-alone')) && seen(document.querySelector('[data-act="save"]')) && words('[data-act="save"]') === '创建任务' && document.querySelector('.task-alone')!.getBoundingClientRect().bottom <= document.querySelector('.page-foot')!.getBoundingClientRect().top],
    ['form-plain', () => plain('tasks, form')],
  ]);
  submit();
  await until(() => present('.set-field.wrong'), 2000);
  await step('form-missing', [['form-missing-said', () => /填写任务内容/.test(field('任务内容')?.textContent ?? '') && document.activeElement?.tagName === 'TEXTAREA']]);
  type('.task-form textarea', '检查文档里的链接，列出失效的。');
  option('运行时间', '工作日')?.click();
  await until(() => /工作日 09:00/.test(words('.say b')) && /下一次：/.test(words('.say span')), 5000);

  // Closed half done, and the window opened again: as it was left. Said in the list too.
  actions.closePanel();
  await pause(200);
  openTasks({ page: 'list' });
  await until(() => present('[data-draft]'), 3000);
  await step('form-kept', [['form-kept-said', () => /未保存的新任务：检查文档里的链接/.test(words('[data-draft]'))]]);
  click('[data-draft] .link');
  await until(() => present('.task-form'), 3000);
  await step('form-restored', [['form-restored-said', () => document.querySelector<HTMLTextAreaElement>('.task-form textarea')?.value === '检查文档里的链接，列出失效的。' && chosen('运行时间') === '工作日' && /已恢复/.test(words('.task-draft'))]]);

  click('.part-more > button');
  await until(() => present('.task-more'), 2000);
  option('权限', '只读')?.click();
  await pause(200);
  click('.task-more .choose[aria-label^="错过后的补做时限"]');
  await until(() => all('[role="option"]').length > 0, 2000);
  all('[role="option"]').find((one) => one.textContent === '3 小时')?.click();
  await until(() => /错过 3 小时内补做/.test(words('.part-more > button')), 2000);
  document.querySelector('.task-more')?.scrollIntoView({ block: 'end' });
  await pause(200);
  await step('form-reads', [['form-reads-said', () => /只读取文件/.test(words('.task-alone')) && /权限：只读/.test(words('.part-more > button')) && seen(document.querySelector('[data-act="save"]'))]]);

  // It cannot be written: nothing typed is lost, and what happened is said beside the button.
  const { ask } = actions;
  actions.ask = (request) => (request.kind === 'save-schedule' ? Promise.resolve({ id: 0, ok: false, error: 'EACCES: permission denied' }) : ask(request));
  submit();
  await until(() => present('.page-foot .set-stands.bad'), 3000);
  actions.ask = ask;
  await step('form-unsaved', [['form-unsaved-said', () => /未能保存：EACCES/.test(words('.page-foot')) && document.querySelector<HTMLTextAreaElement>('.task-form textarea')?.value === '检查文档里的链接，列出失效的。' && !document.querySelector<HTMLButtonElement>('[data-act="save"]')!.disabled]]);
  const project = bridge.selftestProject;
  submit();
  await until(() => present('.task-acts'), 5000);
  await until(() => present('.runs, .part-none'), 3000);
  await step('form-made', [['form-made-said', () => /只读/.test(fact('权限')) && /3 小时内补做/.test(fact('错过时')) && /工作日 09:00/.test(fact('频率')) && project.endsWith(fact('项目').replace(/^项目/, ''))]]);
  const made = bench.get().schedules.find((one) => one.mode === 'read-only')?.id ?? '';

  click('[data-act="edit"]');
  await until(() => present('.task-form'), 3000);
  await step('form-again', [['form-again-said', () => /权限：只读/.test(words('.part-more > button')) && /错过 3 小时内补做/.test(words('.part-more > button')) && words('[data-act="save"]') === '保存修改' && words('[data-act="cancel"]') === '取消']]);
  setPrefs({ theme: 'light' });
  await sizeTo(480);
  click('.part-more > button');
  await pause(300);
  await step('form-480', [['form-in', () => fits() && seen(document.querySelector('[data-act="save"]'))]]);
  await sizeTo(400);
  document.querySelector('.task-more')?.scrollIntoView({ block: 'center' });
  await step('form-400', [['form-in', () => fits()]]);
  setPrefs({ theme: 'dark', language: 'en' });
  document.querySelector('.task-form')?.scrollIntoView({ block: 'start' });
  await pause(300);
  await step('form-400-en', [['form-in', () => fits()]]);
  setPrefs({ language: 'zh' });
  await sizeTo();
  if (!present('.task-more')) click('.part-more > button');
  await pause(100);
  option('权限', '自动')?.click();
  await until(() => words('[data-act="cancel"]') === '放弃修改', 2000);
  const discards = words('[data-act="cancel"]');
  submit();
  await until(() => /自动/.test(fact('权限')), 5000);
  await step('form-saved', [['form-saved-said', () => discards === '放弃修改' && bench.get().schedules.find((one) => one.id === made)?.mode === undefined]]);
  await actions.ask({ kind: 'remove-schedule', schedule: made });
  openTasks({ page: 'list' });
  await until(() => present('[data-act="pause-all"]'), 3000);
}

export const walk: AreaWalk = {
  titles: {
    'tasks-none': '還沒有定時任務',
    'tasks-none-said': '一句話，一個按鈕',
    'tasks-list': '任務窗：需要處理的在前，然後是已啟用、已停用，最後是每日上限',
    'tasks-parts': '四個任務各在一處：兩個要處理，一個啟用，一個停用',
    'tasks-needs-said': '要處理的寫著什麼時候、怎麼了，能重新運行；錯過的能立即運行',
    'tasks-on-said': '啟用的寫著頻率、上次怎樣、下次什麼時候',
    'tasks-plain': '每塊有 14px 的名字，一個主按鈕，要按的不超過 15 個',
    'tasks-list-light': '淺色',
    'tasks-list-480': '480 寬',
    'tasks-480-in': '沒有超出窗口',
    'tasks-list-400': '400 寬',
    'tasks-400-in': '沒有超出窗口，名字還看得到',
    'tasks-list-en': '英文，壁紙上',
    'tasks-en-in': '沒有超出窗口',
    'task-one': '一個任務：能做什麼，什麼時候，做什麼，最近的運行',
    'task-one-said': '下次、頻率、補做、權限、預算都寫著',
    'task-one-plain': '一眼看得完',
    'task-back': 'Esc 回到清單',
    'task-enabled': '啟用一次、停用一次，都按一下就行；焦點跟著那一行',
    'task-back-focus': '焦點回到那一行，窗口沒有關',
    'task-again': '失敗的重新運行：做完後到已啟用裡',
    'task-again-said': '運行期間留在原處，寫著正在重新運行',
    'task-again-done': '做完：寫著今天已完成',
    'task-again-moved': '到了已啟用裡',
    'form-new': '新建：三項在前，其餘收在寫著現值的一行下',
    'form-three': '做什麼、什麼時候、在哪個項目',
    'form-folded': '一行寫著權限、預算、補做',
    'form-alone': '保存以前就寫著無人值守時能做什麼；「创建任务」在視野裡',
    'form-plain': '一眼看得完',
    'form-missing': '什麼都沒寫就按創建',
    'form-missing-said': '錯在那一項下面，焦點也在那裡',
    'form-kept': '沒寫完就關了窗口：清單上寫著',
    'form-kept-said': '寫著是哪個任務，能繼續或放棄',
    'form-restored': '繼續填寫：和離開時一樣',
    'form-restored-said': '寫的話、選的頻率都在，也說了是恢復的',
    'form-reads': '選了只讀：說明換成只讀的；按鈕一直在下面',
    'form-reads-said': '寫著只讀做什麼',
    'form-unsaved': '存不下來：在按鈕旁邊說原因',
    'form-unsaved-said': '寫的都還在，能再按一次',
    'form-made': '建好以後：任務的頁面',
    'form-made-said': '只讀、3 小時、工作日 09:00、項目都對',
    'form-again': '再編輯：仍是只讀',
    'form-again-said': '沒改過是「取消」，存是「保存修改」',
    'form-480': '480 寬，淺色',
    'form-400': '400 寬，淺色，展開',
    'form-400-en': '400 寬，英文',
    'form-in': '沒有超出窗口',
    'form-saved': '改回自動後保存',
    'form-saved-said': '改過以後是「放弃修改」；存下的不再是只讀',
    'all-paused': '全部暫停：寫著從什麼時候起',
    'all-paused-said': '啟用的都寫著已暫停，鍵變成「全部继续」',
    'all-paused-one': '一個任務的頁面：寫著全部已暫停，能從這裡繼續',
    'all-paused-there': '「全部继续」在下次運行那裡',
    'all-on': '全部繼續：各有下次運行；單獨停用的仍是停用',
    'all-on-times': '和暫停以前一樣',
    'cap-wrong': '每日上限寫得不對：說出來，設定不能按',
    'cap-wrong-said': '寫著怎麼填',
    'cap-reached': '上限已達到：寫著用了多少，之後的不運行',
    'cap-reached-said': '今天已用的數和上限',
    'cap-missed': '到時間的任務沒有運行：當場說出來',
    'cap-missed-said': '寫著是哪個任務、為什麼',
    'cap-narrow': '窄窗口，淺色',
    'cap-in': '沒有超出窗口',
  },
  async run({ step }) {
    // From the workbench, whatever was in front before: without a session's tools over it the window is at its full height.
    actions.activate(BENCH);
    openTasks({ page: 'list' });
    await until(() => present('[data-act="pause-all"]') && all('[data-schedule]').length >= 4, 8000);
    await pause(300);
    await listed(step);
    const before = times();
    click('[data-act="pause-all"]');
    await until(() => present('.all-held'), 5000);
    await pause(200);
    await step('all-paused', [['all-paused-said', () => rowsOf('on').length > 0 && rowsOf('on').every((one) => one.querySelector('.time')?.textContent === '已暂停') && words('[data-act="pause-all"]') === '全部继续']]);
    rowsOf('on')[0]?.querySelector<HTMLElement>('.task-name')?.click();
    await until(() => present('.task-fact [data-act="pause-all"]'), 3000);
    await step('all-paused-one', [['all-paused-there', () => /全部定时任务已暂停/.test(fact('下次运行'))]]);
    click('.task-fact [data-act="pause-all"]');
    await until(() => !present('.task-fact [data-act="pause-all"]'), 3000);
    openTasks({ page: 'list' });
    await until(() => present('[data-act="pause-all"]') && !present('.all-held'), 3000);
    await step('all-on', [['all-on-times', () => times().join() === before.join() && rowsOf('off').length === 1 && times().some((time) => /后|即将/.test(time))]]);

    await written(step);

    type('#day-cap', '很多');
    await pause(200);
    document.querySelector('.day-cap')?.scrollIntoView({ block: 'end' });
    await step('cap-wrong', [['cap-wrong-said', () => /填写 token 数/.test(words('.day-cap small')) && document.querySelector<HTMLButtonElement>('[data-act="set-cap"]')?.disabled === true]]);

    // One runs at its time and spends something; then the limit is under that, and the next one is not begun.
    const spent = bench.get().together.spent;
    await onceNow('检查链接');
    await until(() => bench.get().together.spent > spent && !getState().summaries.some((one) => one.running), BEAT);
    type('#day-cap', '1,000');
    await pause(100);
    document.querySelector<HTMLFormElement>('.day-cap')?.requestSubmit();
    await until(() => /已达到上限/.test(words('.day-cap small')), 5000);
    document.querySelector('.day-cap')?.scrollIntoView({ block: 'end' });
    await pause(300);
    await step('cap-reached', [['cap-reached-said', () => bench.get().together.cap === 1000 && /今天已用 \S+/.test(words('.day-cap small'))]]);
    const missed = await onceNow('检查拼写');
    // The hidden window has never had the focus: as one the person is at.
    window.dispatchEvent(new Event('focus'));
    await until(() => /检查拼写/.test(words('.notices')), BEAT);
    await step('cap-missed', [['cap-missed-said', () => /「检查拼写」未运行：已达到每日上限/.test(words('.notices')) && /错过/.test(words(`.task-rows[aria-label="${PART['needs']!}"] [data-schedule="${missed}"]`))]]);

    setPrefs({ theme: 'light' });
    await sizeTo(480);
    document.querySelector('.day-cap')?.scrollIntoView({ block: 'end' });
    await step('cap-narrow', [['cap-in', () => fits()]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    type('#day-cap', '');
    document.querySelector<HTMLFormElement>('.day-cap')?.requestSubmit();
    await until(() => bench.get().together.cap === undefined, 3000);
    await actions.ask({ kind: 'remove-schedule', schedule: missed });
    openTasks({ page: 'list' });
    // Before there is any.
    const { schedules } = bench.get();
    // What was just taken away is read again meanwhile, and may put them back.
    await until(() => (bench.set({ schedules: [] }), present('.page-none')), 3000);
    await pause(300);
    bench.set({ schedules: [] });
    await pause(50);
    await step('tasks-none', [['tasks-none-said', () => /暂无定时任务/.test(words('.page-none')) && all('.panel-body .btn.primary').length === 1]]);
    bench.set({ schedules });
    actions.closePanel();
  },
};
