/** The self-test's part of the scheduled tasks: the list and all of them together, one of them changed word by word, a new one, the goals; all paused and going on, and the day's limit, reached by a real run at its time. */

import { bench } from '../bench.ts';
import { bridge } from '../bridge.ts';
import { getPrefs, NO_BACKING, setPrefs, type Backing } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { draftOf, drafts, keepDraft } from '../taskdrafts.ts';
import { openTasks } from '../taskview.ts';
import { localZone } from '../zones.ts';
import { aligned } from './aligned.ts';
import { daylight, painted, hang } from './hang.ts';
import { pause, present, sizeTo, until, type AreaWalk, type Walk } from './kit.ts';
import { evenField, FIELD_TITLE } from './oneframe.ts';
import { fits, plain } from './sight.ts';
import { keepNumbers } from './smooth.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const words = (selector: string): string => document.querySelector(selector)?.textContent ?? '';
const times = (): string[] => all('[data-schedule] small').map((one) => one.textContent ?? '');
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

/** At how many widths, of those from 180 to 640, a mark that closes a clause begins a line without its word; and whether anything is wider than the sentence at one of them. */
function loose(): { readonly widths: number; readonly wider: number; readonly widest: string } {
  const says = document.querySelector<HTMLElement>('.sentence-says');
  let [widths, wider, widest] = [0, 0, ''];
  if (says === null) return { widths: 999, wider: 999, widest };
  for (let width = 180; width <= 640; width += 2) {
    says.style.width = `${String(width)}px`;
    const off = [...says.querySelectorAll('.sentence-kept')].some((kept) => {
      const [word, marks] = [kept.querySelector('.sentence-word')!.getBoundingClientRect(), kept.lastChild!];
      if (marks.nodeType !== Node.TEXT_NODE) return false;
      const range = document.createRange();
      range.selectNodeContents(marks);
      const box = range.getClientRects()[0];
      return box !== undefined && Math.abs((box.top + box.bottom) / 2 - (word.top + word.bottom) / 2) > 12;
    });
    if (off) widths += 1;
    // What is seen of it: the room kept behind a piece may stand over the end of its line.
    const end = says.getBoundingClientRect().right;
    const over = [...says.querySelectorAll('*')].find((one) => one.getBoundingClientRect().right > end + 0.5);
    if (over !== undefined) {
      wider += 1;
      widest ||= `at ${String(width)}: ${(over.textContent ?? '').slice(0, 20)}`;
    }
  }
  says.style.width = '';
  return { widths, wider, widest };
}
/** Held together at every width, with a very long word too; and the measure finds it where they are not held. */
function holds(name: string): boolean {
  const own = loose();
  const word = document.querySelector<HTMLElement>('.sentence-word[data-word="project"] .ell, .sentence-word .ell');
  const was = word?.textContent ?? '';
  if (word !== null) word.textContent = 'a-very-long-name-of-a-folder-'.repeat(6);
  const long = loose();
  if (word !== null) word.textContent = was;
  const free = document.createElement('style');
  free.textContent = '.sentence-kept { white-space: normal; }';
  document.head.append(free);
  const without = loose();
  free.remove();
  void keepNumbers(`sentence: ${name}`, { held: own.widths, long: long.widths, wider: own.wider + long.wider, widest: own.widest || long.widest, free: without.widths });
  // In English no mark stands right after a word of these.
  return own.widths + own.wider + long.widths + long.wider === 0 && (without.widths > 0 || /[a-z]\.$/.test(words('.sentence-says')));
}

const dusk: Backing = { ...NO_BACKING, kind: 'drawn', id: 'dusk' };
type Stand = 'needs' | 'on' | 'off';
/** The rows of those that stand so, in the order they are seen. */
const rowsOf = (stand: Stand): HTMLElement[] => all(`[data-schedule][data-stand="${stand}"]`);
const named = (name: string): HTMLElement | undefined => all('[data-schedule]').find((one) => (one.querySelector('b')?.textContent ?? '').includes(name));
/** Of all of them together, the row of one: its days and how it last went. */
const past = (id: string | undefined): HTMLElement | null => document.querySelector<HTMLElement>(`[data-past="${id ?? ''}"]`);
const press = (key: string, on: Element | null = document.activeElement, more: KeyboardEventInit = {}): boolean | undefined => on?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }));
const escape = (on = document.activeElement): boolean | undefined => press('Escape', on);
const submit = (): void => click('[data-act="save"]');
const seen = (element: HTMLElement | null | undefined): boolean => ((box) => box !== undefined && box.top >= 0 && box.bottom <= window.innerHeight && box.height > 0)(element?.getBoundingClientRect());
const lefts = (selector: string): number[] => all(selector).filter((one) => one.getClientRects().length > 0).map((one) => Math.round(one.getBoundingClientRect().left * 2) / 2);
const same = (places: readonly number[]): boolean => places.length > 1 && new Set(places).size === 1;

/** The sentence, and a word of it: pressed, one of its list taken, or written. */
const says = (): string => words('.sentence-says');
const word = (name: string): HTMLElement | null => document.querySelector<HTMLElement>(`[data-word="${name}"]`);
const kind = (name: string): HTMLElement | undefined => all('.task-when [role="radio"]').find((one) => one.textContent === name);
async function open(name: string): Promise<void> {
  word(name)?.click();
  await until(() => present('.sentence-field, .choices'), 3000);
}
async function take(name: string, option: string): Promise<void> {
  await open(name);
  all('[role="option"]').find((one) => (one.textContent ?? '').startsWith(option))?.click();
  await until(() => !present('.choices'), 3000);
}
async function shut(): Promise<void> {
  escape(document.querySelector('.sentence-field :is(input, button)'));
  await until(() => !present('.sentence-field'), 3000);
}

/** The tasks there are when it begins (`selftest-seed/sessions.mjs`). */
const SEEDED: ReadonlySet<string> = new Set(['s-a1b2c3', 's-d4e5f6', 's-0718ab', 's-c0ffee']);

/** Words of a line are in sight whole, whatever of it is cut short after them. */
function ends(line: HTMLElement, words: RegExp): boolean {
  const holds = [...line.querySelectorAll<HTMLElement>('.ell')].find((one) => words.test(one.textContent ?? '')) ?? line;
  const text = [...holds.childNodes].find((one) => one.nodeType === Node.TEXT_NODE && words.test(one.textContent ?? ''));
  const found = words.exec(text?.textContent ?? '');
  if (text === undefined || found === null) return false;
  const range = document.createRange();
  range.setStart(text, found.index);
  range.setEnd(text, found.index + found[0].length);
  return holds.scrollWidth <= holds.clientWidth || range.getBoundingClientRect().right <= holds.getBoundingClientRect().right - 12;
}
/** Beside those that run once a day, one that runs every hour, and one every five minutes of two hours: none of it soon. */
async function often(step: Walk['step']): Promise<void> {
  const now = new Date();
  const from = (now.getHours() + 6) % 24;
  const made: string[] = [];
  for (const [name, every] of [
    ['检查服务状态', { kind: 'hour', minute: (now.getMinutes() + 45) % 60 }],
    ['跟进发布进度', { kind: 'rule', rule: `FREQ=DAILY;BYHOUR=${String(from)},${String((from + 1) % 24)};BYMINUTE=${Array.from({ length: 12 }, (_, n) => n * 5).join(',')}` }],
  ] as const) {
    const answer = await actions.ask({ kind: 'save-schedule', set: { name, task: name, project: bridge.selftestProject, every, budget: 1000 } });
    if ('schedule' in answer) made.push(answer.schedule.id);
  }
  const axis = (at: number): HTMLElement | null => document.querySelector<HTMLElement>(`[data-ahead="${made[at] ?? ''}"]`);
  await until(() => axis(0) !== null && axis(1) !== null, 5000);
  /** Neither one bar nor a row of dots that touch. */
  const apart = (): boolean => ((marks) => marks.length >= 23 && marks.every((one, n) => n === 0 || one.left - marks[n - 1]!.right >= 2))([...(axis(0)?.querySelectorAll('.task-axis.lines i') ?? [])].map((one) => one.getBoundingClientRect()).toSorted((a, b) => a.left - b.left));
  const runs: Parameters<Walk['step']>[1] = [
    ['often-each', () => apart() && axis(1)?.querySelectorAll('.task-axis.lines b').length === 1 && /24 小时内 2[34] 次/.test(axis(0)?.querySelector<HTMLElement>('.task-when-next')?.title ?? '')],
    ['often-said', () => /每小时(第 \d+ 分|整点)/.test(axis(0)?.querySelector('.task-often')?.textContent ?? '') && all('.task-ahead .task-axis').every((one) => one.clientWidth >= 120)],
    ['tasks-aligned', () => lined()],
  ];
  await step('tasks-often', runs);
  document.querySelector<HTMLElement>('.ext-row')?.focus();
  click('.ext-row');
  await sizeTo(480);
  await step('tasks-often-480', runs);
  await sizeTo();
  for (const id of made) await actions.ask({ kind: 'remove-schedule', schedule: id });
  // As it was found: nothing pressed yet.
  openTasks({ page: 'list' });
  await until(() => axis(0) === null && axis(1) === null, 5000);
}

/** The window as it is found in the morning: what failed first, then what runs, then what does not; beside it all of them together. */
async function listed(step: Walk['step']): Promise<void> {
  const nightly = named('夜间测试')?.dataset['schedule'];
  await step('tasks-list', [
    ['tasks-order', () => all('[data-schedule]').map((one) => one.dataset['stand']).join() === 'needs,needs,on,off' && ['周报草稿', '同步文档'].every((name) => rowsOf('needs').includes(named(name)!)) && rowsOf('on').includes(named('夜间测试')!)],
    ['tasks-groups', () => all('.ext-list .ext-cap').map((one) => one.textContent).join() === '需要处理,定时任务' && all('.ext-list [data-group="needs"] [data-goal]').length >= 1 && document.querySelector('.ext-row[aria-current="true"]')?.textContent?.startsWith('时间表') === true],
    ['tasks-counts', () => /2 个需要处理 · 1 个已启用 · 1 个已停用/.test(words('.sectioned-page'))],
    ['tasks-needs-said', () => /^上次失败 · 下次 .+\d\d:\d\d · /.test(named('同步文档')?.querySelector('small')?.textContent ?? '') && /^上次错过 · /.test(named('周报草稿')?.querySelector('small')?.textContent ?? '') && present('[data-stand="needs"] .dot.bad') && present('[data-stand="needs"] .dot.missed')],
    ['tasks-on-said', () => /^下次 .+\d\d:\d\d · /.test(named('夜间测试')?.querySelector('small')?.textContent ?? '') && document.querySelector(`[data-ahead="${nightly ?? ''}"] .task-axis i`) !== null && /后|即将/.test(document.querySelector<HTMLElement>(`[data-ahead="${nightly ?? ''}"] .task-when-next`)?.title ?? '')],
    ['tasks-dots', () => all('[data-stand="on"], [data-stand="off"]').length >= 2 && !present('[data-stand="on"] .dot, [data-stand="off"] .dot') && rowsOf('off').every((one) => one.classList.contains('off') && /已停用/.test(one.textContent ?? ''))],
    ['tasks-days', () => same(lefts('.days')) && all('.days svg').every((one) => Math.round(one.getBoundingClientRect().width) === 191) && /5 次已完成|次已完成/.test(past(nightly)?.querySelector('.days')?.getAttribute('aria-label') ?? '')],
    ['tasks-went', () => /已完成$/.test(past(nightly)?.querySelector(':scope > small')?.textContent ?? '')],
    ['tasks-aligned', () => lined()],
    // Each task is pressed in the list and in both of the tables.
    ['tasks-plain', () => plain('tasks, list', 30)],
  ]);
  await often(step);
  // From row to row by the arrows; what is shown changes when one is pressed.
  document.querySelector<HTMLElement>('.ext-row')?.focus();
  press('ArrowDown');
  const second = document.activeElement === rowsOf('needs')[0];
  press('End');
  const last = document.activeElement === all('.ext-row').at(-1);
  press('Home');
  const first = document.activeElement === all('.ext-row')[0] && present('.task-past');
  setPrefs({ theme: 'light' });
  await step('tasks-list-light', [['tasks-arrows', () => second && last && first]]);
  await sizeTo(1440, 860);
  await step('tasks-list-1440', [['tasks-aligned', () => lined()]]);
  actions.toggleFull();
  await pause(300);
  await step('tasks-full', [['tasks-aligned', () => lined()]]);
  actions.toggleFull();
  await pause(300);
  // Too narrow for both: the list, then what was pressed, and the way back.
  await sizeTo(480);
  const alone = !present('.task-past') || document.querySelector('.task-past')?.checkVisibility() === false;
  await step('tasks-list-480', [['tasks-480-in', () => alone && whole480()], ['tasks-aligned', () => lined()]]);
  document.querySelector<HTMLElement>('.ext-row')?.focus();
  click('.ext-row');
  await until(() => document.querySelector('.task-past')?.checkVisibility() === true, 3000);
  await step('tasks-all-480', [['tasks-480-in', () => fits() && document.querySelector('[data-act="back"]')?.checkVisibility() === true], ['tasks-narrow-keys', () => document.activeElement?.classList.contains('sectioned-page') === true], ['tasks-aligned', () => lined()]]);
  // From where the keys are: the row that was pressed is out of sight.
  escape();
  await until(() => document.querySelector('.ext-list')?.checkVisibility() === true, 3000);
  await pause(100);
  const row = present('.panel') && document.activeElement === all('.ext-row')[0];
  escape();
  await until(() => !present('.panel'), 3000);
  const closes = !present('.panel');
  openTasks({ page: 'list' });
  await until(() => present('.ext-list'), 3000);
  await sizeTo(380);
  await step('tasks-list-380', [['tasks-narrow-back', () => row], ['tasks-narrow-shut', () => closes], ['tasks-380-in', () => whole480() && all('.ext-row b').every((one) => one.clientWidth >= 60)]]);
  setPrefs({ language: 'en' });
  openTasks({ page: 'all' });
  await pause(300);
  /** The hours over the axis, each clear of the next. */
  const hours = (): boolean => ((boxes) => boxes.length >= 2 && boxes.every((one, n) => n === 0 || one.left - boxes[n - 1]!.right >= 4))(all('.task-hours > span').filter((one) => one.checkVisibility()).map((one) => one.getBoundingClientRect()));
  await step('tasks-list-380-en', [['tasks-380-in', () => fits()], ['ahead-hours', hours]]);
  openTasks({ page: 'list' });
  await sizeTo();
  await hang(painted('dusk'));
  await step('tasks-list-en', [
    ['tasks-en-in', () => fits() && /2 need attention/.test(words('.sectioned-page')) && hours()],
    // When it runs next is read whole, a day by its name or by its date: what is cut short is the project after it.
    ['tasks-en-said', () => all('[data-stand="needs"][data-schedule] small').every((one) => /^\w+ · Next: [\w-]+ \d\d:\d\d · /.test(one.textContent ?? '') && ends(one, /\d\d:\d\d/))],
    ['tasks-aligned', () => lined()],
  ]);
  setPrefs({ language: 'zh', theme: 'dark' });
  await pause(300);

  // The one that is off: on with one press on its page, and off again; the keys are still in the list.
  const name = rowsOf('off')[0]?.dataset['schedule'] ?? '';
  const stands = (stand: Stand): boolean => rowsOf(stand).some((one) => one.dataset['schedule'] === name);
  const its = (): HTMLElement | null => document.querySelector<HTMLElement>(`[data-schedule="${name}"]`);
  its()?.focus();
  its()?.click();
  await until(() => present('.runs, .part-none') && present('.task-switch'), 3000);
  const kept = document.activeElement === its() && its()?.getAttribute('aria-current') === 'true';
  click('.task-switch .switch');
  await until(() => stands('on'), 3000);
  const enabled = stands('on') && document.querySelector('.task-switch .switch')?.getAttribute('aria-checked') === 'true';
  await step('task-one', [
    ['says-holds', () => holds('a task, Chinese')],
    ['task-one-said', () => /^每 4 小时.*在.+中运行，权限自动，每次最多8 万 token。$/.test(says()) && /下次运行.*(后|即将)/.test(words('[data-next]')) && /需要批准的操作不执行/.test(words('.task-alone'))],
    ['task-one-aligned', () => lined()],
    ['task-one-plain', () => plain('tasks, one', 20)],
  ]);
  click('.task-switch .switch');
  await until(() => /已停用/.test(words('[data-next]')), 3000);
  await step('task-back', [
    ['task-enabled', () => enabled && stands('off') && /起已停用/.test(its()?.querySelector('small')?.textContent ?? '')],
    ['task-back-focus', () => kept && present('.panel')],
  ]);

  // A failed one again: it stays where it was pressed while it runs, and goes to the others once it is done.
  const failed = named('同步文档')?.dataset['schedule'] ?? '';
  named('同步文档')?.click();
  await until(() => present('.task-call'), 3000);
  const plainGround = (): boolean => {
    const probe = document.createElement('i');
    probe.style.background = 'var(--sunk)';
    document.querySelector('.task-call')?.append(probe);
    const [is, sunk] = [getComputedStyle(document.querySelector('.task-call')!).backgroundColor, getComputedStyle(probe).backgroundColor];
    probe.remove();
    return is === sunk;
  };
  await step('task-failed', [
    ['task-failed-said', () => /失败：仓库拒绝访问/.test(words('.task-call > .bad')) && /重新运行/.test(words('.task-call')) && /查看会话/.test(words('.task-call')) && document.querySelector('.task-acts [data-act="run"]') === null],
    ['task-failed-ground', plainGround],
    ['task-one-aligned', () => lined()],
  ]);
  // Seen as it is drawn: the run may be over before the next look.
  let stayed = false;
  const drawn = new MutationObserver(() => (stayed ||= rowsOf('needs').some((one) => one.dataset['schedule'] === failed) && /正在重新运行/.test(words('.task-call'))));
  drawn.observe(document.body, { subtree: true, childList: true, characterData: true });
  click('.task-call [data-act="run"]');
  await until(() => stayed, 8000);
  drawn.disconnect();
  await until(() => !rowsOf('needs').some((one) => one.dataset['schedule'] === failed), 30_000);
  openTasks({ page: 'list' });
  await until(() => /已完成/.test(past(failed)?.textContent ?? ''), 5000);
  await step('task-again', [
    ['task-again-said', () => stayed],
    ['task-again-done', () => /今天 .*已完成/.test(past(failed)?.textContent ?? '')],
    ['task-again-moved', () => failed !== '' && rowsOf('on').some((one) => one.dataset['schedule'] === failed)],
  ]);
}
/** The list has the window to itself, and nothing of it is cut. */
const whole480 = (): boolean => {
  const list = document.querySelector<HTMLElement>('.ext-list');
  const box = document.querySelector('.panel')?.getBoundingClientRect();
  return list !== null && box !== undefined && list.scrollWidth <= list.clientWidth && box.left >= 0 && box.right <= innerWidth + 0.5;
};

/** Nothing is nearly in line. The words of the sentence are running text: each ends where its line happens to, by how long the project's name is. */
const lined = (): boolean =>
  aligned('.panel', all('.sentence [data-word]').flatMap((one) => ((name) => (name === '' ? [] : [`right: “${name}: `]))((one.getAttribute('aria-label') ?? '').split(': ')[0]!)));
/** The keys leave a field: for another part of the page, or only because the whole window loses them, which leaves it the one in hand. */
function leave(field: string, how: 'page' | 'window'): void {
  const its = document.querySelector<HTMLElement>(field);
  if (how === 'page') its?.blur();
  its?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }));
}
const stood = (id: string) => bench.get().schedules.find((schedule) => schedule.id === id);
/** What is sent to change a task, from here on. */
function listen(): { readonly sent: string[]; readonly end: () => void } {
  const sent: string[] = [];
  const { ask } = actions;
  actions.ask = (request) => {
    if (request.kind === 'save-schedule') sent.push(Object.keys(request.set).join('+'));
    return ask(request);
  };
  return { sent, end: () => void (actions.ask = ask) };
}
/** How late a missed run is still made, chosen in the open word. */
async function late(id: string, hours: number): Promise<void> {
  click('.task-when .choose[aria-label^="错过后多久内补做"]');
  await until(() => all('[role="option"]').length > 0, 2000);
  all('[role="option"]').find((one) => one.textContent === `${String(hours)} 小时`)?.click();
  await until(() => stood(id)?.lateHours === hours, 3000);
}
/** A task as another may have written it: the time in words the window does not write itself, more than a day apart, changed while its word is open; and what to do in several lines. */
async function byOthers(step: Walk['step'], id: string): Promise<void> {
  const { task } = stood(id)!;
  const every = async (its: NonNullable<ReturnType<typeof stood>>['every']): Promise<void> => {
    await actions.ask({ kind: 'save-schedule', schedule: id, set: { every: its } });
    await until(() => JSON.stringify(stood(id)?.every) === JSON.stringify(its), 3000);
  };
  const five = { kind: 'rule', rule: 'RRULE:FREQ=HOURLY;BYMINUTE=0;INTERVAL=5' } as const;
  await every(five);
  await again(id);
  const due = stood(id)?.next;
  const heard = listen();
  await open('when');
  await late(id, 3);
  await shut();
  heard.end();
  await step('task-late-only', [['task-late-sent', () => due !== undefined && heard.sent.join(' ') === 'lateHours' && stood(id)?.next === due && JSON.stringify(stood(id)?.every) === JSON.stringify(five)]]);

  const long = { kind: 'rule', rule: 'FREQ=HOURLY;INTERVAL=36;BYMINUTE=0' } as const;
  await every(long);
  await again(id);
  await open('when');
  await until(() => /下一次：/.test(words('.task-next-times')), 3000);
  const read = document.querySelector<HTMLInputElement>('.task-when input.mono')?.value === long.rule && /下一次：/.test(words('.task-next-times'));
  await late(id, 6);
  await step('task-long', [['task-long-kept', () => read && stood(id)?.lateHours === 6 && JSON.stringify(stood(id)?.every) === JSON.stringify(long)]]);
  await shut();
  // The agent sets another time while the word is open.
  await every({ kind: 'day', at: '03:00' });
  await again(id);
  await open('when');
  const four = { kind: 'day', at: '04:00' } as const;
  await every(four);
  await late(id, 24);
  await pause(300);
  await shut();
  await step('task-meanwhile', [['task-meanwhile-stays', () => stood(id)?.lateHours === 24 && JSON.stringify(stood(id)?.every) === JSON.stringify(four) && /每天 04:00/.test(says())]]);

  const lines = '运行测试\n整理失败的用例\n不修改代码';
  await actions.ask({ kind: 'save-schedule', schedule: id, set: { task: lines, every: { kind: 'day', at: '03:00' }, lateHours: null } });
  await again(id);
  click('[data-act="edit"]');
  await until(() => present('.task-says-field textarea'), 2000);
  type('.task-says-field textarea', '运行测试');
  leave('.task-says-field textarea', 'page');
  await until(() => stood(id)?.task === '运行测试', 3000);
  await until(() => present('.sentence-was'), 1000);
  const was = words('.sentence-was .ell') === '任务内容原为「运行测试…」';
  await step('task-lines', [['task-lines-was', () => was]]);
  click('[data-act="take-back"]');
  await until(() => stood(id)?.task === lines, 2000);
  await step('task-lines-back', [['task-lines-all', () => stood(id)?.task === lines]]);
  await actions.ask({ kind: 'save-schedule', schedule: id, set: { task } });
  await again(id);
}
/** Written twice while the field is open: what it says last counts, also when that is what it said when it was opened; and each change is sent once. */
async function twice(step: Walk['step'], id: string): Promise<void> {
  const hour = '.task-when [inputmode="numeric"]';
  const { sent, end } = listen();
  await open('when');
  document.querySelector<HTMLElement>(hour)?.focus();
  type(hour, '10:00');
  leave(hour, 'window');
  await pause(300);
  const stays = /每天 03:00/.test(says()) && sent.length === 0;
  leave(hour, 'page');
  await until(() => /每天 10:00/.test(says()), 3000);
  type(hour, '3:00');
  press('Enter', document.querySelector(hour));
  await until(() => /每天 03:00/.test(says()) && !present('.task-when'), 3000);
  const last = JSON.stringify(stood(id)?.every) === '{"kind":"day","at":"03:00"}';
  sent.length = 0;
  await open('when');
  await late(id, 3);
  type(hour, '10:00');
  press('Enter', document.querySelector(hour));
  await until(() => /每天 10:00/.test(says()) && !present('.task-when'), 3000);
  await pause(300);
  const each = sent.join(' ') === 'lateHours every';
  end();
  await step('task-twice', [['task-stays', () => stays], ['task-last', () => last], ['task-each', () => each]]);
  await actions.ask({ kind: 'save-schedule', schedule: id, set: { every: { kind: 'day', at: '03:00' }, lateHours: null } });
  await again(id);
}
/** Its page opened anew: nothing to take back any more. */
async function again(id: string): Promise<void> {
  openTasks({ page: 'list' });
  await until(() => present('[data-schedule]'), 3000);
  openTasks({ page: 'one', id });
  await until(() => present('.runs .run'), 5000);
}
/** Half written when the window loses the keys, to copy something elsewhere: neither saved nor closed. Not to be saved: still there. */
async function halfWritten(step: Walk['step'], id: string): Promise<void> {
  const field = '.task-says-field textarea';
  const { task } = stood(id)!;
  click('[data-act="edit"]');
  await until(() => present(field), 2000);
  type(field, `${task} 先看`);
  leave(field, 'window');
  await pause(300);
  const stays = present(field) && stood(id)?.task === task && drafts.get().of[id]?.task === `${task} 先看`;
  const { ask } = actions;
  actions.ask = (request) => (request.kind === 'save-schedule' ? Promise.resolve({ id: 0, ok: false, error: 'ENOSPC: no space left on device' }) : ask(request));
  if (!present(field)) click('[data-act="edit"]');
  await until(() => present(field), 2000);
  type(field, `${task} 先看日志。`);
  leave(field, 'page');
  await until(() => present('.sentence-problem'), 3000);
  await pause(100);
  actions.ask = ask;
  const kept = drafts.get().of[id]?.task === `${task} 先看日志。`;
  await step('task-refused', [
    ['task-half', () => stays],
    ['task-refused-said', () => kept && words('.sentence-problem').includes('磁盘空间不足') && /有未保存的修改/.test(words('.task-draft')) && !present(field)],
  ]);
  // Opened again it is written on from what was kept, and Escape goes back to that.
  click('[data-act="edit"]');
  await until(() => present(field), 2000);
  await pause(100);
  const goes = document.querySelector<HTMLTextAreaElement>(field)?.value;
  type(field, `${task} 换一种说法`);
  press('Escape', document.querySelector(field));
  await until(() => !present(field), 2000);
  await step('task-refused-on', [
    ['task-kept-opens', () => goes === `${task} 先看日志。`],
    ['task-kept-back', () => stood(id)?.task === task && drafts.get().of[id]?.task === `${task} 先看日志。` && /有未保存的修改/.test(words('.task-draft'))],
  ]);
  // What was changed meanwhile stays when the words are saved.
  await take('mode', '只读');
  await until(() => stood(id)?.mode === 'read-only', 3000);
  await open('budget');
  type('.sentence-typed input', '5 万');
  press('Enter', document.querySelector('.sentence-typed input'));
  await until(() => stood(id)?.budget === 50_000, 3000);
  const heard = listen();
  click('[data-act="save-kept"]');
  await until(() => stood(id)?.task === `${task} 先看日志。`, 3000);
  heard.end();
  await step('task-refused-again', [
    ['task-refused-kept', () => stood(id)?.task === `${task} 先看日志。` && drafts.get().of[id] === undefined && !present('.task-draft')],
    ['task-refused-only', () => heard.sent.join(' ') === 'task' && stood(id)?.mode === 'read-only' && stood(id)?.budget === 50_000],
  ]);
  await actions.ask({ kind: 'save-schedule', schedule: id, set: { task, mode: null, budget: 200_000 } });
  keepDraft(id, undefined);
  await again(id);
}
/** One task: its days and runs, and each thing that holds for it changed where it stands, and taken back. */
async function one(step: Walk['step']): Promise<void> {
  const id = named('夜间测试')?.dataset['schedule'] ?? '';
  const its = () => bench.get().schedules.find((schedule) => schedule.id === id);
  // A dot of its row opens it at that day: the one that failed, three days ago.
  const days = past(id)?.querySelector<HTMLElement>('.days');
  const box = days?.getBoundingClientRect();
  const failed = past(id)?.querySelector<SVGPathElement>('.days .bad')?.getBoundingClientRect();
  days?.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: (failed?.left ?? 0) + 4, clientY: (box?.top ?? 0) + 4 }));
  await until(() => present('.runs .run'), 5000);
  await step('task-day', [['task-day-said', () => all('.runs .run').length === 1 && /失败：模型服务不可用/.test(words('.runs .run')) && document.querySelector('.month [aria-pressed="true"]') !== null && /的运行$/.test(words('.part-head h4'))]]);
  // The arrows go along the days that have runs.
  const from = document.querySelector<HTMLElement>('.month [aria-pressed="true"]');
  from?.focus();
  press('ArrowRight');
  const along = document.activeElement !== from && (document.activeElement as HTMLElement | null)?.dataset['day'] !== undefined;
  click('[data-act="all-days"]');
  await until(() => all('.runs .run').length > 5, 3000);
  await step('task-runs', [
    ['task-runs-said', () => along && /近 30 天：.*次已完成，1 次失败，1 次错过/.test(words('.part-head > p')) && all('.runs .run').some((one) => /测试全部通过/.test(one.textContent ?? '')) && all('.runs .run .time.r').some((one) => /38\.4k|3\.8 万/.test(one.textContent ?? ''))],
    ['task-one-aligned', () => lined()],
    ['task-late', () => all('.runs .run').some((one) => /错过：sccode 未运行，已超过 14 小时/.test(one.textContent ?? ''))],
  ]);

  // Its hour: written at the word, counted when the field is left, and taken back.
  await open('when');
  await until(() => /下一次：/.test(words('.task-next-times')), 3000);
  await step('task-when', [['task-when-said', () => present('.task-when .task-seldom') && fits() && /后/.test(words('.task-next-times'))]]);
  type('.task-when [inputmode="numeric"]', '5:30');
  await until(() => /05:30/.test(words('.task-next-times')), 3000);
  press('Enter', document.querySelector('.task-when [inputmode="numeric"]'));
  await until(() => /每天 05:30/.test(says()), 3000);
  await until(() => present('[data-act="take-back"]'), 3000);
  await step('task-hour', [['task-hour-said', () => JSON.stringify(its()?.every) === '{"kind":"day","at":"05:30"}' && /运行时间原为「每天 03:00」/.test(words('.sentence-was')) && /05:30/.test(words('[data-next]'))]]);
  press('z', word('when'), bridge.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true });
  await until(() => /每天 03:00/.test(says()) && !present('.sentence-was'), 3000);
  const back = its()?.every.kind === 'day' && document.activeElement === word('when');
  // An hour that is none, or a day that has gone by, is said and never counted.
  await open('when');
  type('.task-when [inputmode="numeric"]', '25:00');
  await until(() => present('.task-when .set-field.wrong'), 2000);
  const told = /填写时间/.test(words('.task-when .set-field.wrong'));
  await shut();
  await take('mode', '只读');
  await until(() => /权限只读/.test(says()), 3000);
  await open('budget');
  type('.sentence-typed input', '30 万');
  press('Enter', document.querySelector('.sentence-typed input'));
  await until(() => /300,000|30 万/.test(says()), 3000);
  await step('task-changed', [
    ['task-back-again', () => back && told && /每天 03:00/.test(says())],
    ['task-changed-said', () => its()?.mode === 'read-only' && its()?.budget === 300_000 && /只读取文件/.test(words('.task-alone'))],
  ]);
  click('[data-act="take-back"]');
  await until(() => its()?.budget === 200_000, 3000);
  // One that is the same when shortened is another amount: said whole, and it is what is taken back, not what was changed before it.
  await open('budget');
  type('.sentence-typed input', '200,400');
  press('Enter', document.querySelector('.sentence-typed input'));
  await until(() => its()?.budget === 200_400, 3000);
  await pause(200);
  await step('task-near', [['task-near-said', () => /每次最多200,400 token/.test(says()) && /用量上限原为「20 万 token」/.test(words('.sentence-was'))]]);
  click('[data-act="take-back"]');
  await until(() => its()?.budget === 200_000, 3000);
  await until(() => /权限原为「自动」/.test(words('.sentence-was')), 3000);
  await step('task-near-back', [['task-near-one', () => its()?.budget === 200_000 && its()?.mode === 'read-only' && /权限原为「自动」/.test(words('.sentence-was'))]]);
  click('[data-act="take-back"]');
  await until(() => its()?.mode === undefined && !present('.sentence-was'), 3000);

  await twice(step, id);

  // What it does: written where it stands; kept while it is typed, whatever becomes of the window.
  const { task } = its()!;
  click('[data-act="edit"]');
  await until(() => present('.task-says-field textarea'), 2000);
  await step('task-write', [['task-write-said', () => document.activeElement?.tagName === 'TEXTAREA' && drafts.get().of[id] === undefined]]);
  type('.task-says-field textarea', '');
  await pause(100);
  const empty = /填写任务内容/.test(words('.task-says-field'));
  type('.task-says-field textarea', `${task} 用中文写。`);
  await pause(100);
  const keeps = drafts.get().of[id]?.task === `${task} 用中文写。`;
  press('Enter', document.activeElement, bridge.platform === 'darwin' ? { metaKey: true } : { ctrlKey: true });
  await until(() => its()?.task === `${task} 用中文写。`, 3000);
  const saved = words('.task-says p').endsWith('用中文写。') && drafts.get().of[id] === undefined;
  click('[data-act="take-back"]');
  await until(() => its()?.task === task, 3000);
  // One that was being written when the program ended.
  keepDraft(id, { ...draftOf(its()), task: '运行测试，只写结论。' });
  await until(() => present('.task-draft'), 2000);
  await step('task-kept', [['task-kept-said', () => empty && keeps && saved && /有未保存的修改/.test(words('.task-draft')) && present('[data-act="save-kept"]')]]);
  click('.task-draft .link.quiet');
  await until(() => !present('.task-draft'), 2000);

  await halfWritten(step, id);
  await byOthers(step, id);

  // Its name, and what else is in the menu.
  click('.task-acts [data-act="more"]');
  await until(() => present('[role="menu"]'), 2000);
  await step('task-menu', [['task-menu-said', () => ['编辑任务内容', '重命名', '删除'].every((name) => all('[role="menuitem"]').some((one) => (one.textContent ?? '').includes(name)))]]);
  all('[role="menuitem"]').find((one) => /重命名/.test(one.textContent ?? ''))?.click();
  await until(() => present('.sentence-field input'), 2000);
  type('.sentence-field input', '每晚测试');
  press('Enter', document.querySelector('.sentence-field input'));
  await until(() => words('.page-name h3') === '每晚测试', 3000);
  await step('task-named', [['task-named-said', () => its()?.name === '每晚测试' && /名称原为「夜间测试」/.test(words('.sentence-was'))]]);
  click('[data-act="take-back"]');
  await until(() => words('.page-name h3') === '夜间测试', 3000);

  setPrefs({ theme: 'light' });
  await sizeTo(1440, 860);
  await step('task-1440', [['task-one-aligned', () => lined()]]);
  await sizeTo(480);
  await step('task-480', [['form-in', () => fits()], ['task-one-aligned', () => lined()]]);
  await sizeTo(380);
  setPrefs({ language: 'en' });
  await pause(300);
  await step('task-380-en', [['form-in', () => fits()]]);
  await sizeTo();
  await hang(await daylight());
  await step('task-en', [['form-in', () => fits()], ['says-holds', () => holds('a task, English')], ['task-one-aligned', () => lined()]]);
  await open('when');
  await until(() => /Next/.test(words('.task-next-times')), 3000);
  await step('task-when-en', [['form-in', () => fits()]]);
  await shut();
  setPrefs({ language: 'zh', theme: 'dark' });
  openTasks({ page: 'list' });
  await until(() => present('.task-past'), 3000);
}

/** A new one: what to do, the same sentence, and nothing typed lost. */
async function written(step: Walk['step']): Promise<void> {
  click('.panel-head [data-act="new"]');
  await until(() => present('.task-form'), 3000);
  await until(() => /下次运行/.test(words('[data-next]')), 3000);
  await step('form-new', [
    ['says-holds', () => holds('a new one, Chinese')],
    ['form-sentence', () => ['when', 'project', 'mode', 'budget'].every((name) => word(name) !== null) && /^每天 .*在.+中运行，权限自动，每次最多20 万 token。$/.test(says())],
    ['form-alone', () => /需要批准的操作不执行/.test(words('.task-alone')) && seen(document.querySelector('[data-act="save"]')) && words('[data-act="save"]') === '创建任务' && document.activeElement?.tagName === 'TEXTAREA'],
    ['form-aligned', () => lined()],
    ['form-plain', () => plain('tasks, form')],
  ]);
  submit();
  await until(() => present('.set-field.wrong'), 2000);
  await step('form-missing', [['form-missing-said', () => /填写任务内容/.test(words('.set-field.wrong')) && document.activeElement?.tagName === 'TEXTAREA']]);
  type('.task-form textarea', '检查文档里的链接，列出失效的。');
  await open('when');
  kind('工作日')?.click();
  await until(() => /工作日 09:00/.test(says()) && /下次运行.*之后/.test(words('[data-next]')), 5000);
  await shut();

  // Closed half done, and the window opened again: as it was left. Said in the list too.
  actions.closePanel();
  await pause(200);
  openTasks({ page: 'list' });
  await until(() => present('[data-draft]'), 3000);
  await step('form-kept', [['form-kept-said', () => /未保存的新任务：检查文档里的链接/.test(words('[data-draft]'))]]);
  click('[data-draft] .link');
  await until(() => present('.task-form'), 3000);
  await step('form-restored', [['form-restored-said', () => document.querySelector<HTMLTextAreaElement>('.task-form textarea')?.value === '检查文档里的链接，列出失效的。' && /工作日 09:00/.test(says()) && /已恢复/.test(words('.task-draft'))]]);

  await take('mode', '只读');
  await open('when');
  click('.task-when .choose[aria-label^="错过后多久内补做"]');
  await until(() => all('[role="option"]').length > 0, 2000);
  all('[role="option"]').find((one) => one.textContent === '3 小时')?.click();
  await until(() => drafts.get().of['']?.lateHours === '3', 2000);
  // Half an hour that is none: said at the word, and it is not made.
  type('.task-when [inputmode="numeric"]', '9:7');
  await until(() => present('.task-when .set-field.wrong'), 2000);
  await shut();
  const wrong = /填写时间/.test(words('.sentence-foot')) && word('when')?.classList.contains('wrong') === true;
  submit();
  await pause(200);
  const kept = present('.task-form') && document.activeElement === word('when');
  await open('when');
  type('.task-when [inputmode="numeric"]', '9:00');
  await shut();
  await until(() => /下次运行/.test(words('[data-next]')), 3000);
  await step('form-reads', [['form-reads-said', () => wrong && kept && /只读取文件/.test(words('.task-alone')) && /权限只读/.test(says()) && seen(document.querySelector('[data-act="save"]'))]]);

  // It cannot be written: nothing typed is lost, and what happened is said beside the button.
  const { ask } = actions;
  actions.ask = (request) => (request.kind === 'save-schedule' ? Promise.resolve({ id: 0, ok: false, error: 'EACCES: permission denied' }) : ask(request));
  submit();
  await until(() => present('.page-foot .set-stands.bad'), 3000);
  actions.ask = ask;
  await step('form-unsaved', [['form-unsaved-said', () => words('.page-foot').includes('未能保存：没有访问权限') && document.querySelector<HTMLTextAreaElement>('.task-form textarea')?.value === '检查文档里的链接，列出失效的。' && !document.querySelector<HTMLButtonElement>('[data-act="save"]')!.disabled]]);
  setPrefs({ theme: 'light' });
  await sizeTo(480);
  await step('form-480', [['form-in', () => fits() && seen(document.querySelector('[data-act="save"]'))], ['form-aligned', () => lined()]]);
  await sizeTo(380);
  setPrefs({ theme: 'dark', language: 'en' });
  await pause(300);
  await step('form-380-en', [['form-in', () => fits()]]);
  await sizeTo();
  await step('form-en', [['form-in', () => fits()], ['says-holds', () => holds('a new one, English')], ['form-aligned', () => lined()]]);
  setPrefs({ language: 'zh' });
  await pause(200);
  submit();
  await until(() => present('.task-acts [data-act="run"]'), 5000);
  await until(() => present('.part-none'), 3000);
  const made = bench.get().schedules.find((one) => one.mode === 'read-only');
  await step('form-made', [
    ['form-made-said', () => /^工作日 09:00在.+中运行，权限只读，每次最多20 万 token。$/.test(says())],
    ['form-made-next', () => /^下次运行 (\d\d-\d\d|明天|今天) 09:00 /.test(words('[data-next]')) && !/(\d\d-\d\d) .*\1/.test(words('[data-next]'))],
    ['form-made-late', () => made?.lateHours === 3],
    ['form-made-where', () => made !== undefined && made.project === getState().projects[0]],
    ['form-made-draft', () => drafts.get().of[''] === undefined],
  ]);
  // Away again: asked first, and back to the list.
  click('.task-acts [data-act="more"]');
  await until(() => present('[role="menu"]'), 2000);
  all('[role="menuitem"]').find((one) => /删除/.test(one.textContent ?? ''))?.click();
  await until(() => present('.confirm'), 2000);
  await step('task-remove', [['task-remove-said', () => /删除「检查文档里的链接/.test(words('.confirm b')) && /删除后不再运行，已运行的会话保留/.test(words('.confirm'))]]);
  click('.confirm [data-act="yes"]');
  await until(() => present('[data-act="pause-all"]') && all('[data-schedule]').length === 4, 3000);
}

/** Set up with many words and no name: called by its first sentence wherever it is named, and all its words stand once on its page. */
async function nameless(step: Walk['step']): Promise<void> {
  const [called, rest] = ['把昨天的账汇总给用户看', '。用 read 工具读 data/entries.json（amount 的单位是分），只取日期等于昨天的记录；先写一行合计，再按分类从多到少列出金额和笔数。\n昨天没有记录就只说「昨天没有记账」。只读文件，不修改任何东西。'];
  const answer = await actions.ask({ kind: 'save-schedule', set: { task: called + rest, project: bridge.selftestProject, every: { kind: 'day', at: '09:00' }, budget: 200_000 } });
  const id = 'schedule' in answer ? answer.schedule.id : '';
  await until(() => document.querySelector(`[data-schedule="${id}"]`) !== null, 5000);
  const listed = document.querySelector(`[data-schedule="${id}"] b`)?.textContent === called;
  click(`[data-schedule="${id}"]`);
  await until(() => words('.page-name h3') === called, 3000);
  const once = (): boolean => words('.sectioned-page').split(called).length === 3 && words('.task-says').includes(called + rest);
  await step('task-nameless', [['task-nameless-listed', () => listed], ['task-nameless-once', once], ['form-in', () => fits()], ['task-one-aligned', () => lined()]]);
  const { theme } = getPrefs();
  setPrefs({ theme: theme === 'light' ? 'dark' : 'light' });
  await step('task-nameless-theme', [['task-nameless-once', once]]);
  await sizeTo(480);
  await step('task-nameless-480', [['form-in', () => fits()], ['task-one-aligned', () => lined()]]);
  await sizeTo();
  setPrefs({ theme });
  click('.task-acts [data-act="more"]');
  await until(() => present('[role="menu"]'), 2000);
  all('[role="menuitem"]').find((one) => /删除/.test(one.textContent ?? ''))?.click();
  await until(() => present('.confirm'), 2000);
  await step('task-nameless-remove', [['task-nameless-short', () => words('.confirm b') === `删除「${called}」？`]]);
  click('.confirm [data-act="yes"]');
  await until(() => present('[data-act="pause-all"]') && all('[data-schedule]').length === 4, 3000);
}

/** Very many: the first of them, all with one press, and one found by a word. */
async function many(step: Walk['step']): Promise<void> {
  const { schedules } = bench.get();
  const more = Array.from({ length: 160 }, (_, at) => ({ ...schedules[at % schedules.length]!, id: `s-${at.toString(16).padStart(6, '0')}`, name: `任务 ${String(at + 1)}` }));
  await until(() => (bench.set({ schedules: more }), present('.show-all')), 3000);
  const first = all('[data-past]').length;
  bench.set({ schedules: more });
  click('.task-past ~ .show-all');
  await until(() => all('[data-past]').length === 160, 3000);
  await step('tasks-many', [['tasks-many-said', () => first === 12 && all('[data-schedule]').length === 160 && all('[data-past]').length === 160 && present('.panel .search')], ['tasks-field', evenField]]);
  type('.panel .search', '任务 37');
  await until(() => all('[data-schedule]').length === 1, 3000);
  const found = named('任务 37') !== undefined;
  type('.panel .search', '没有这个');
  await until(() => present('.ext-none'), 3000);
  await step('tasks-found', [['tasks-found-said', () => found && /没有匹配的任务/.test(words('.ext-none'))]]);
  type('.panel .search', '');
  bench.set({ schedules });
  await until(() => all('[data-schedule]').length === schedules.length, 3000);
}

/** What is met less often: every kind of time, a project that is not there, settings that cannot be read, the goals, and the ways in. */
async function seldom(step: Walk['step']): Promise<void> {
  const hour = '.task-when [inputmode="numeric"]';
  const choose = async (label: string, which: (one: HTMLElement) => boolean): Promise<void> => {
    click(`.task-when .choose[aria-label^="${label}"]`);
    await until(() => all('[role="option"]').length > 0, 2000);
    all('[role="option"]').find(which)?.click();
    await until(() => !present('[role="option"]'), 2000);
  };
  openTasks({ page: 'form' });
  await until(() => present('.task-form'), 3000);
  await open('when');
  kind('每周')?.click();
  await until(() => present('.week-days'), 2000);
  const day = async (at: number): Promise<void> => {
    all('.week-days button')[at]?.click();
    await pause(60);
  };
  await day(all('.week-days button').findIndex((one) => one.getAttribute('aria-pressed') === 'true'));
  const none = /至少选择一天/.test(words('.task-when'));
  await day(2);
  await day(4);
  await until(() => /下一次：/.test(words('.task-next-times')), 3000);
  await step('when-week', [['when-week-said', () => none && /^每.*三.*五.*09:00/.test(says())], ['form-in', () => fits()], ['form-aligned', () => aligned('.task-when')]]);
  kind('间隔')?.click();
  await until(() => /第几分/.test(words('.task-when')), 2000);
  type(hour, '99');
  await pause(100);
  const minute = /填写 0 至 59/.test(words('.task-when'));
  type(hour, '30');
  await until(() => /第 30 分/.test(says()), 2000);
  const hours = /第 30 分/.test(says());
  kind('一次')?.click();
  await until(() => /日期/.test(words('.task-when')), 2000);
  await choose('日期', (one) => one === all('[role="option"]')[0]);
  type(hour, '0:00');
  await until(() => present('.task-next-times.wrong'), 3000);
  await step('when-once', [['when-once-said', () => minute && hours && /此时间已过，不会运行/.test(words('.task-next-times')) && /^仅一次/.test(says())], ['form-in', () => fits()]]);
  kind('自定义')?.click();
  const rule = '.task-when input.mono';
  await until(() => present(rule), 2000);
  type(rule, 'FREQ=NEVER');
  await until(() => /规则无法使用/.test(words('.task-when')), 3000);
  const bad = /规则无法使用/.test(words('.task-when'));
  type(rule, 'FREQ=MONTHLY;BYMONTHDAY=1;BYHOUR=9;BYMINUTE=0');
  await until(() => /每月 1 日/.test(says()), 3000);
  await choose('时区', (one) => one.getAttribute('aria-selected') === 'false');
  await until(() => /^每月 1 日 09:00，/.test(says()), 3000);
  await step('when-rule', [['when-rule-said', () => bad && /^每月 1 日 09:00，.+在/.test(says())], ['form-in', () => fits()]]);
  await shut();
  click('[data-act="cancel"]');
  await until(() => present('.task-past') && drafts.get().of[''] === undefined, 3000);

  // Its folder is gone: said at the row and at the word, and another is chosen there.
  const { schedules } = bench.get();
  // Kept again when it was taken off the list by what was walked before.
  const site = getState().summaries.find((one) => /old-site$/.test(one.project))?.project ?? '';
  await actions.ask({ kind: 'keep-project', project: site, added: true });
  await actions.refreshProjects();
  const away = getState().projectViews.find((one) => !one.there)?.path ?? '';
  const its = rowsOf('needs')[0]?.dataset['schedule'] ?? '';
  const lost = schedules.map((one) => (one.id === its ? { ...one, project: away } : one));
  bench.set({ schedules: lost });
  openTasks({ page: 'one', id: its });
  await until(() => (bench.set({ schedules: lost }), /更换项目/.test(words('.task-call'))), 5000);
  await until(() => present('.runs .run, .part-none'), 5000);
  bench.set({ schedules: lost });
  await step('task-gone', [['task-gone-does', () => /更换项目/.test(words('.task-call')) && document.querySelector('.ext-main [data-act="run"]') === null], ['task-gone-said', () => /文件夹不存在，需选择其他项目/.test(words('.sentence-foot')) && word('project')?.classList.contains('wrong') === true]]);
  click('.task-call [data-act="move"]');
  await until(() => present('.sentence-field, .choices'), 3000);
  const chooses = present('.sentence-field, .choices');
  press('Escape', document.querySelector('.choices, .sentence-field :is(input, button)'));
  await until(() => !present('.sentence-field, .choices'), 3000);
  bench.set({ schedules });

  // The settings cannot be read: nothing runs by itself, and it is said why.
  const { together } = bench.get();
  openTasks({ page: 'list' });
  await until(() => (bench.set({ together: { ...together, problem: 'Unexpected token } in JSON at position 41' } }), present('.all-held')), 3000);
  await step('tasks-unread', [['tasks-unread-said', () => /设置文件 settings\.json 无法使用/.test(words('.all-held')) && /修复前不按时运行/.test(words('.all-held')) && !present('.day-cap')]]);
  bench.set({ together });
  await until(() => !present('.all-held'), 2000);

  // Run by hand: written so among its runs.
  const again = named('同步文档')?.dataset['schedule'] ?? '';
  click(`[data-schedule="${again}"]`);
  await until(() => /同步文档/.test(words('.page-name h3')) && present('.runs .run'), 5000);
  const byHand = /手动/.test(words('.runs .run'));
  click('[data-goal]');
  await until(() => present('.task-facts'), 3000);
  await step('tasks-goals', [
    ['task-by-hand', () => byHand && chooses],
    ['tasks-goals-said', () => /暂停|继续/.test(words('.task-acts')) && /打开会话/.test(words('.task-acts')) && /需要处理/.test(words('.task-facts')) && words('.task-call') !== '' && /^需要处理 · .*project/.test(words('[data-goal] small'))],
    ['tasks-aligned', () => lined()],
  ]);
  setPrefs({ theme: 'light' });
  await sizeTo(480);
  await step('tasks-goal-480', [['tasks-480-in', () => fits()], ['tasks-aligned', () => lined()]]);
  setPrefs({ theme: 'dark' });
  await sizeTo();

  // The ways in: the workbench's own list, one of its rows, and the rail.
  actions.closePanel();
  await until(() => !present('.panel'), 3000);
  click('[data-sec="next"] [data-tool="tasks"]');
  await until(() => present('.task-past'), 3000);
  const whole = present('.task-past');
  actions.closePanel();
  await until(() => !present('.panel'), 3000);
  click('[data-sec="next"] .rows button');
  await until(() => present('.task-acts'), 3000);
  const row = present('.task-acts');
  actions.closePanel();
  await until(() => !present('.panel'), 3000);
  click('[data-rail="tasks"]');
  await until(() => present('.panel .ext-list'), 3000);
  await step('tasks-ways', [['tasks-ways-in', () => whole && row && present('.panel .ext-list')]]);
  openTasks({ page: 'list' });
  await until(() => present('.task-past'), 3000);
}

export const walk: AreaWalk = {
  titles: {
    'tasks-none': '還沒有定時任務',
    'tasks-broken': '存任務的文件讀不出來',
    'tasks-broken-said': '寫明是哪個文件，不說「暂无定时任务」',
    'tasks-none-said': '一句話，一個按鈕',
    'tasks-list': '任務窗：左邊一張清單（時間表、需要處理、定時任務、目標），右邊是全部任務的時間表',
    'tasks-groups': '需要處理的在前（受阻的目標也在裡面），然後是定時任務；一開始選著時間表',
    'tasks-arrows': '方向鍵、Home、End 走清單，按了才換右邊',
    'tasks-all-480': '480 寬：時間表佔滿窗口，有返回',
    'tasks-narrow-back': '窄的時候 Esc 回到清單，焦點在那一行，窗口還在',
    'tasks-narrow-keys': '按了一行以後，焦點在換上來的那一頁上',
    'tasks-narrow-shut': '在清單上再按一次 Esc，窗口才關',
    'tasks-goal-480': '一個目標，480 寬，淺色',
    'task-failed': '上次失敗的一個：怎麼了、能做什麼在最上面',
    'task-failed-said': '寫著什麼時候、為什麼；重新運行和查看會話',
    'task-failed-ground': '底色和別的一樣，只有字是紅的',
    'tasks-order': '四個任務按順序：兩個要處理，一個啟用，一個停用',
    'tasks-counts': '過去 14 天那一塊寫著各有幾個',
    'tasks-needs-said': '要處理的寫著怎麼了、下次什麼時候，點是紅的或空心的',
    'tasks-on-said': '啟用的寫著下次什麼時候；接下來 24 小時的軸上有它的點',
    'tasks-often': '每小時一次的，和兩個小時裡每 5 分鐘一次的',
    'tasks-often-480': '同樣的，480 寬',
    'often-each': '每一次都在軸上：分得開的各是一條細線，分不開的是一段密的線，不是實心一條',
    'often-said': '名字旁寫著多久一次；軸還夠寬',
    'tasks-dots': '啟用的、停用的沒有點；停用的淡一級，字裡說',
    'tasks-days': '各任務的日子在同一列上，讀得出幾次怎樣',
    'tasks-aligned': '沒有差一點點沒對上的',
    'tasks-plain': '一眼看得過來',
    'tasks-list-light': '淺色',
    'tasks-list-1440': '1440 寬，淺色',
    'tasks-full': '鋪滿',
    'tasks-went': '每個任務那行寫著上次什麼時候、怎樣',
    'tasks-list-480': '480 寬：先是清單',
    'tasks-480-in': '沒有超出窗口',
    'tasks-list-380': '380 寬',
    'tasks-list-380-en': '380 寬，英文',
    'tasks-380-in': '沒有超出窗口，名字還看得到',
    'tasks-list-en': '英文，壁紙上',
    'tasks-en-in': '沒有超出窗口',
    'tasks-en-said': '要處理的那行，下次什麼時候讀得全', 'ahead-hours': '軸上的鐘點不疊在一起',
    'task-one': '一個任務：做什麼，一句話說什麼時候、在哪裡、能用多少，最近的運行',
    'says-holds': '180 到 640 寬每 2 量一次：逗號、句號都不落到行首，很長的詞也放得下；不綁在一起時量得出來',
    'task-one-said': '頻率、項目、權限、預算在一句裡；下次、無人時能做什麼在下面',
    'task-one-aligned': '沒有差一點點沒對上的',
    'task-one-plain': '一眼看得完',
    'task-back': '停用以後',
    'task-enabled': '開關按一下啟用，再按一下停用；清單那一行跟著變',
    'task-back-focus': '選了以後焦點還在清單那一行，窗口沒有關',
    'task-again': '失敗的重新運行：做完後到已啟用裡',
    'task-again-said': '運行期間留在原處，寫著正在重新運行',
    'task-again-done': '做完：寫著今天已完成',
    'task-again-moved': '到了定時任務那一組',
    'task-day': '按時間表裡的一個點：開到那一天',
    'task-day-said': '只有那天的一次，寫著為什麼失敗；那天的點選著',
    'task-runs': '最近的運行：三十天的點，每次一行',
    'task-runs-said': '方向鍵沿著有運行的日子走；寫著幾次怎樣，每行是最後說的話和用量',
    'task-when': '按「每天 03:00」：在原處改運行時間',
    'task-when-said': '下一次、時區、補做時限都在，沒有超出窗口',
    'task-hour': '改成 05:30：立刻算數',
    'task-hour-said': '存下了；寫著原來是什麼，能撤銷；下次也跟著變',
    'task-changed': '權限、預算也在原處改',
    'task-back-again': '⌘Z 撤銷，焦點在那個詞；寫錯的時間說出來，不算數',
    'task-changed-said': '存下了；下面的說明換成只讀的',
    'task-write': '任務內容在原處寫',
    'task-write-said': '焦點在裡面，還沒有草稿',
    'task-near': '預算從 200,000 改成 200,400',
    'task-near-said': '句子裡是完整的數；下面寫著原來是多少',
    'task-near-back': '撤銷這一次',
    'task-near-one': '撤的是預算，不是上一步的權限',
    'task-twice': '運行時間打開一次，前後改兩回',
    'task-stays': '整個窗口失去焦點時，寫了一半的時間不算數',
    'task-last': '以最後寫的為準，改回打開時的那個時間也算',
    'task-each': '補做時限和時間各送一次',
    'task-refused': '寫好的任務內容沒有存成',
    'task-half': '整個窗口失去焦點時，寫了一半的任務內容不存，也不關上',
    'task-refused-said': '寫明原因，寫的字還在，頂上有「有未保存的修改」',
    'task-refused-on': '沒存成的文字再打開',
    'task-kept-opens': '接著沒存成的那些字寫',
    'task-kept-back': '按 Escape 回到沒存成的那些字，不丟',
    'task-refused-again': '再存一次',
    'task-refused-only': '只送任務內容；期間改過的權限、預算還在',
    'task-late-only': '時間是別的寫法：只改補做時限',
    'task-late-sent': '只送補做時限，下次運行不變',
    'task-long': '間隔超過一天的規則',
    'task-long-kept': '當成規則讀出來；補做時限存得進去',
    'task-meanwhile': '打開著的時候 agent 改了時間',
    'task-meanwhile-stays': '只改這裡動過的，時間是新的那個',
    'task-lines': '多行的任務內容刪到只剩第一行',
    'task-lines-was': '寫著原來是什麼，能撤銷',
    'task-lines-back': '撤銷',
    'task-lines-all': '每一行都回來了',
    'task-refused-kept': '存成了，草稿才清掉',
    'task-kept': '寫到一半程序結束了：再開時還在',
    'task-kept-said': '空的說出來；寫的時候留草稿，⌘Enter 存下並清掉；舊的草稿能保存或放棄',
    'task-menu': '更多操作',
    'task-menu-said': '編輯、重命名、刪除',
    'task-named': '改了名稱',
    'task-named-said': '存下了，能撤銷',
    'task-1440': '1440 寬，淺色',
    'task-480': '480 寬，淺色',
    'task-380-en': '380 寬，英文',
    'task-en': '英文，壁紙上',
    'task-when-en': '改運行時間，英文',
    'form-new': '新建：寫做什麼，下面是同一句話',
    'form-sentence': '什麼時候、在哪裡、權限、預算都在一句裡',
    'form-alone': '建以前就寫著無人值守時能做什麼；「创建任务」在視野裡，焦點在輸入框',
    'form-aligned': '沒有差一點點沒對上的',
    'form-plain': '一眼看得完',
    'form-missing': '什麼都沒寫就按創建',
    'form-missing-said': '錯在那一項下面，焦點也在那裡',
    'form-kept': '沒寫完就關了窗口：清單下面寫著',
    'form-kept-said': '寫著是哪個任務，能繼續或放棄',
    'form-restored': '繼續填寫：和離開時一樣',
    'form-restored-said': '寫的話、選的頻率都在，也說了是恢復的',
    'form-reads': '選了只讀：說明換成只讀的；按鈕一直在下面',
    'form-reads-said': '寫錯的時間說出來，按創建時焦點到那個詞；寫著只讀做什麼',
    'form-unsaved': '存不下來：在按鈕旁邊說原因',
    'form-unsaved-said': '寫的都還在，能再按一次',
    'form-480': '480 寬，淺色',
    'form-380-en': '380 寬，英文',
    'form-en': '英文',
    'form-in': '沒有超出窗口',
    'form-made': '建好以後：任務的頁面',
    'form-made-said': '只讀、工作日 09:00 寫在一句裡',
    'task-late': '錯過的寫著當時晚了幾小時',
    'form-made-next': '下次運行的日期只寫一遍',
    'form-made-late': '補做時限是選的 3 小時',
    'form-made-where': '從工作台建的，在最近用的那個項目裡',
    'form-made-draft': '創建之後，留著的草稿清掉了',
    'tasks-many': '一百六十個任務', 'tasks-field': FIELD_TITLE,
    'tasks-many-said': '清單全有；時間表先出十二個，按一下全部；有搜索框',
    'tasks-found': '按名字找；找不到時說出來',
    'tasks-found-said': '找到一個；沒有匹配時有一句話',
    'task-remove': '刪除：先問', 'task-nameless': '沒有名字、說明很長的任務：大標題是第一句，全文在正文', 'task-nameless-listed': '左欄也是第一句', 'task-nameless-once': '全文在頁面上只出現一次', 'task-nameless-theme': '另一種明暗', 'task-nameless-480': '480 寬', 'task-nameless-remove': '刪除它：問的是名字', 'task-nameless-short': '確認框裡只有名字',
    'task-remove-said': '寫著是哪個；會話保留',
    'when-week': '每周，選兩天',
    'when-week-said': '一天都不選時說出來；選的兩天在句子裡',
    'when-once': '一次，時間已過',
    'when-once-said': '第幾分寫錯時說怎麼填；過了的時間說不會運行',
    'when-rule': '自定義規則，另一個時區',
    'when-rule-said': '用不了的規則說為什麼；能用的讀成話，時區寫在句子裡',
    'task-gone-does': '能更換項目，不能運行；「更换项目」打開那個詞',
    'task-gone': '項目的文件夾不在：任務的頁面',
    'task-gone-said': '那個詞標紅，下面寫明原因',
    'tasks-unread': '設置文件無法使用',
    'tasks-unread-said': '寫著修復前不按時運行，不說每日上限',
    'tasks-goals': '一個目標',
    'task-by-hand': '手動的那次寫著手動',
    'tasks-goals-said': '能暫停或繼續、打開會話，寫著怎樣了、為什麼、輪次、用量、哪個項目',
    'tasks-ways': '從工作台的「全部」、其中一行、圖標軌進來',
    'tasks-ways-in': '都到任務窗',
    'all-paused': '全部暫停：寫著從什麼時候起',
    'all-paused-said': '啟用的都寫著已暫停，鍵變成「全部继续」',
    'all-paused-one': '一個任務的頁面：寫著全部已暫停，能從這裡繼續',
    'all-paused-there': '「全部继续」在下次運行那裡',
    'all-on': '全部繼續：各有下次運行；單獨停用的仍是停用',
    'all-on-times': '和暫停以前一樣',
    'cap-wrong': '每日上限寫得不對：說出來，不算數',
    'cap-wrong-said': '寫著怎麼填',
    'cap-near': '上限從 20 万改成 200,400',
    'cap-near-said': '寫的是完整的數，已用的也是；撤銷回到改之前',
    'cap-reached': '上限已達到：寫著用了多少，之後的不運行',
    'cap-reached-said': '今天已用的數和上限在一句裡',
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
    // Other walks set tasks too: only those it was begun with are counted here.
    const there = await actions.ask({ kind: 'schedules' });
    for (const { id } of 'schedules' in there ? there.schedules : []) if (!SEEDED.has(id)) await actions.ask({ kind: 'remove-schedule', schedule: id });
    await until(() => all('[data-schedule]').length === SEEDED.size, 5000);
    await pause(300);
    await listed(step);
    const before = times();
    click('[data-act="pause-all"]');
    await until(() => present('.all-held'), 5000);
    await pause(200);
    await step('all-paused', [['all-paused-said', () => rowsOf('on').length > 0 && rowsOf('on').every((one) => !/\d\d:\d\d/.test(one.textContent ?? '')) && /全部定时任务已暂停/.test(words('[data-pick="all"]')) && words('[data-act="pause-all"]') === '全部继续']]);
    rowsOf('on')[0]?.click();
    await until(() => present('.sentence-foot [data-act="pause-all"]'), 3000);
    await step('all-paused-one', [['all-paused-there', () => /全部定时任务已暂停/.test(words('[data-next]'))]]);
    click('.sentence-foot [data-act="pause-all"]');
    await until(() => !present('.sentence-foot [data-act="pause-all"]'), 3000);
    openTasks({ page: 'list' });
    await until(() => present('[data-act="pause-all"]') && !present('.all-held'), 3000);
    await step('all-on', [['all-on-times', () => times().join() === before.join() && rowsOf('off').length === 1 && times().some((time) => /\d\d:\d\d/.test(time))]]);

    await one(step);
    await written(step);
    await nameless(step);
    await many(step);
    await seldom(step);

    const cap = async (typed: string): Promise<void> => {
      await open('cap');
      type('.sentence-typed input', typed);
      await pause(100);
    };
    await cap('很多');
    document.querySelector('.day-cap')?.scrollIntoView({ block: 'end' });
    await step('cap-wrong', [['cap-wrong-said', () => /填写 token 数/.test(words('.sentence-typed [role="alert"]')) && /不限/.test(words('.day-cap'))]]);
    await shut();

    // One runs at its time and spends something; then the limit is under that, and the next one is not begun.
    const spent = bench.get().together.spent;
    await onceNow('检查链接');
    await until(() => bench.get().together.spent > spent && !getState().summaries.some((one) => one.running), BEAT);
    // Two caps that are one number when shortened: the change is there to take back.
    const set = await actions.ask({ kind: 'all-schedules', cap: 200_000 });
    if ('together' in set) bench.set({ together: set.together });
    await until(() => /每日上限20 万 token/.test(says()), 3000);
    await cap('200,400');
    press('Enter', document.querySelector('.sentence-typed input'));
    await until(() => bench.get().together.cap === 200_400 && !present('.sentence-typed'), 3000);
    await pause(200);
    document.querySelector('.day-cap')?.scrollIntoView({ block: 'end' });
    await step('cap-near', [['cap-near-said', () => /今天已用 [\d,]+ token，每日上限200,400 token/.test(says()) && /每日上限原为「20 万 token」/.test(words('.day-cap .sentence-was'))]]);
    click('.day-cap [data-act="take-back"]');
    await until(() => bench.get().together.cap === 200_000, 3000);
    await cap('1,000');
    press('Enter', document.querySelector('.sentence-typed input'));
    await until(() => present('.day-cap.over'), 5000);
    document.querySelector('.day-cap')?.scrollIntoView({ block: 'end' });
    await pause(300);
    await step('cap-reached', [['cap-reached-said', () => bench.get().together.cap === 1000 && /今天已用 \S+.*已达到每日上限1000 token.*不再运行/.test(says())]]);
    const missed = await onceNow('检查拼写');
    // The hidden window has never had the focus: as one the person is at.
    window.dispatchEvent(new Event('focus'));
    await until(() => /检查拼写/.test(words('.notices')), BEAT);
    // The list reads what became of it once it is told.
    await until(() => /错过/.test(words(`[data-stand="needs"][data-schedule="${missed}"]`)), 3000);
    await step('cap-missed', [['cap-missed-said', () => /「检查拼写」未运行：已达到每日上限/.test(words('.notices')) && /错过/.test(words(`[data-stand="needs"][data-schedule="${missed}"]`))]]);

    setPrefs({ theme: 'light' });
    openTasks({ page: 'all' });
    await sizeTo(480);
    document.querySelector('.day-cap')?.scrollIntoView({ block: 'end' });
    await step('cap-narrow', [['cap-in', () => fits()]]);
    setPrefs({ theme: 'dark' });
    await sizeTo();
    await cap('');
    press('Enter', document.querySelector('.sentence-typed input'));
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
    // The file they are kept in cannot be read: not told as none.
    bench.set({ unread: 'schedules.json is not valid JSON' });
    await until(() => present('.all-held'), 2000);
    await step('tasks-broken', [['tasks-broken-said', () => /任务文件 schedules\.json 无法使用/.test(words('.all-held')) && !present('.page-none') && !/暂无定时任务/.test(words('.panel'))]]);
    bench.set({ schedules, unread: undefined });
    actions.closePanel();
  },
};
