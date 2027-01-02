/**
 * What the window's self-test is made of (`selftest.mjs`, `selftest.ts`): waiting, clicking and typing as a person
 * would, and steps that keep a picture and check what is on screen. Each area walks its own part in its own file here,
 * and says in words what its steps and checks mean (`titles`, for the report).
 */

import { isArmed } from '../answering.ts';
import { bridge } from '../bridge.ts';
import { follows } from '../follow.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { stopJob } from '../work.ts';

/** How long each step stays on screen before its picture: long enough to see what changed; off screen, for what moves to come to rest. */
export const SHOW_MS = bridge.selftestHidden ? 500 : 1200;

export interface Check {
  readonly what: string;
  readonly ok: boolean;
}

export interface Step {
  readonly name: string;
  readonly picture?: string;
  readonly checks: readonly Check[];
}

/** The highest number a terminal had in the walks' project that an area closed again: a number is not given twice. */
export const numbered = { last: 0 };

export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** The branches of members given tasks together are in the line of their turn once it is over: that is opened. */
export async function openCrew(which = '.crew'): Promise<void> {
  // A turn that has just ended folds a moment later, on a slow computer a good while: they are there once they have stayed.
  const end = performance.now() + 10_000;
  for (let stood = 0; stood < 8 && performance.now() < end; stood = present(`${which} .limb`) ? stood + 1 : 0) {
    await pause(100);
    if (!present(which)) [...document.querySelectorAll<HTMLElement>('.course-button[aria-expanded="false"]')].at(-1)?.click();
  }
}
/** On screen, not only in the page: an element hidden by a style does not count, nor the picture of one that is going (`leaving.ts`). */
export const present = (selector: string): boolean => {
  const element = [...document.querySelectorAll(selector)].find((one) => one.closest('[data-parting]') === null);
  return element !== undefined && element.getClientRects().length > 0;
};

/** Waits until `what` holds, at most `ms`; says whether it came to hold. */
export async function until(what: () => boolean, ms = 20_000): Promise<boolean> {
  const end = performance.now() + ms;
  while (!what()) {
    if (performance.now() > end) return false;
    await pause(100);
  }
  return true;
}

/** Whether anything is to be seen on a canvas. */
export function drawnOn(canvas: HTMLCanvasElement | null): boolean {
  const pen = Object.assign(document.createElement('canvas'), { width: 200, height: 100 }).getContext('2d', { willReadFrequently: true });
  if (canvas === null || canvas.width === 0 || pen === null) return false;
  pen.drawImage(canvas, 0, 0, 200, 100);
  const parts = pen.getImageData(0, 0, 200, 100).data;
  for (let at = 0; at < parts.length; at += 4) if (parts[at + 3]! > 0 && parts[at]! + parts[at + 1]! + parts[at + 2]! > 0) return true;
  return false;
}

/** The page is told that a canvas's drawing is lost, and then that it can be drawn on again: whether it was out of sight between, and is drawn after. */
export async function comesBack(selector: string): Promise<boolean> {
  const canvas = document.querySelector<HTMLCanvasElement>(selector);
  if (canvas === null || !(await until(() => drawnOn(canvas), 3000))) return false;
  canvas.dispatchEvent(new Event('contextlost'));
  const away = getComputedStyle(canvas).visibility === 'hidden';
  // Its size set, nothing is on it any more.
  canvas.width = Number(canvas.width);
  const empty = !drawnOn(canvas);
  canvas.dispatchEvent(new Event('contextrestored'));
  return (await until(() => drawnOn(canvas), 300)) && away && empty && getComputedStyle(canvas).visibility === 'visible';
}

export const running = (): boolean => getState().active !== BENCH && getState().sessions[getState().active]?.running === true;

/** The window's own size, as a person dragging its edge changes it: what follows the window's width follows. */
export async function sizeTo(width = 1000, height = 860): Promise<void> {
  await bridge.call('changes.test-size', width, height);
  await until(() => Math.abs(window.innerWidth - width) < 3, 3000);
  await pause(250);
}

/** Brings an element into the middle of the conversation, so the picture shows it. */
export function show(selector: string): void {
  document.querySelector(selector)?.scrollIntoView({ block: 'center' });
}

/**
 * What is read further up, as the room and the words around it change: other widths, a window beside it, the other
 * language. Gives what was read, of all that `parts` says can be, and which changes moved it on the way, by how much;
 * no words where the view is at its end, which it then keeps to.
 */
export async function readThrough(parts: string): Promise<{ readonly words: string; readonly moved: readonly string[] }> {
  const under = (one: Element): number => one.getBoundingClientRect().top - (chat()?.getBoundingClientRect().top ?? 0) - parseFloat(getComputedStyle(chat()!).paddingTop);
  const all = (): readonly Element[] => [...(chat()?.querySelectorAll(parts) ?? [])];
  const read = all().find((one) => under(one) >= 0);
  if (read === undefined || !present('.to-latest')) return { words: '', moved: [] };
  const [words, was] = [read.textContent ?? '', under(read)];
  const moved: string[] = [];
  const tool = (name: string) => (): void => document.querySelector<HTMLButtonElement>(`.tools [data-tool="${name}"]`)?.click();
  const changes: readonly (readonly [string, () => unknown])[] = [
    ['380', () => sizeTo(380, 760)], ['1000', () => sizeTo()], ['640', () => sizeTo(640, 860)], ['1440', () => sizeTo(1440, 900)],
    ['a window', tool('changes')], ['shut', tool('changes')], ['1000 again', () => sizeTo()],
    ['English', () => setPrefs({ language: 'en' })], ['back', () => setPrefs({ language: 'zh' })], ['light', () => setPrefs({ theme: 'light' })], ['dark', () => setPrefs({ theme: 'dark' })],
  ];
  // On a slow computer the view is told where the new width has left it before it can put that right: here always.
  const early = (): void => void (chat()!.scrollHeight > 0 && chat()!.dispatchEvent(new Event('scroll')));
  window.addEventListener('resize', early);
  for (const [name, change] of changes) {
    await change();
    await pause(500);
    // Said twice, it is the one nearest to where it was.
    const [by] = all().filter((one) => one.textContent === words).map((one) => under(one) - was).sort((a, b) => Math.abs(a) - Math.abs(b));
    if (by === undefined || Math.abs(by) > 2 || !present('.to-latest')) moved.push(`${name}: ${by === undefined ? 'gone' : String(Math.round(by))}`);
  }
  window.removeEventListener('resize', early);
  if (moved.length > 0) console.warn(`what was read moved: ${moved.join(', ')}`);
  return { words, moved };
}

/** A clipboard of the page's own for as long as it is wanted: the person's is not touched. `takes`: whether it takes what is copied. */
export function ownClipboard(): { readonly copied: (string | Blob)[]; takes: boolean; back: () => void } {
  const refused = (): Promise<never> => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  const its = {
    copied: [] as (string | Blob)[],
    takes: true,
    back: (): void => {
      Reflect.deleteProperty(navigator, 'clipboard');
      Reflect.deleteProperty(document, 'execCommand');
    },
  };
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: {
      writeText: async (text: string) => (its.takes ? void its.copied.push(text) : refused()),
      write: async ([item]: ClipboardItem[]) => (its.takes ? void its.copied.push(await item!.getType(item!.types[0]!)) : refused()),
    },
  });
  Object.defineProperty(document, 'execCommand', { configurable: true, value: () => false });
  return its;
}

/** A key as a person presses it: where the keys are, so that what is innermost hears it first. */
export const press = (key: string): void => void (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
/** Where words are typed now: the input, or in its place the field of the question that waits. */
export const box = (): HTMLTextAreaElement | null => document.querySelector<HTMLTextAreaElement>('.capsule .words:not([hidden]) textarea') ?? document.querySelector('.capsule .q-own textarea');
/** Fills a field as typing would: through the element's own setter, so a page that holds its value hears it too. */
const fill = (field: HTMLInputElement | HTMLTextAreaElement, value: string): void => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field) as object, 'value')?.set?.call(field, value);
  field.dispatchEvent(new Event('input', { bubbles: true }));
};
/** Types into the input as a person would. */
export const typeIn = (text: string): void => {
  const input = box();
  if (input === null) return;
  input.focus();
  fill(input, text);
};
export function setField(selector: string, value: string): void {
  const field = document.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector);
  if (field !== null) fill(field, value);
}
/** A key pressed in the input. */
export const keyIn = (key: string): void => void box()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
/** Types a slash and a word, and chooses the first row the menu keeps. */
export async function slashPick(word: string): Promise<boolean> {
  typeIn(`/${word}`);
  const shown = await until(() => present('.fn .fn-item'), 3000);
  keyIn('Enter');
  return shown;
}
/** Where something stands in each frame from the one that first has what `does` does, for `ms`: seen, with what moves it. */
export async function stands(of: () => number, does: () => void, ms = 400): Promise<readonly number[]> {
  const all: number[] = [];
  does();
  const until = performance.now() + ms;
  while (performance.now() < until) {
    await new Promise((next) => requestAnimationFrame(next));
    all.push(of());
  }
  return all;
}
/** The middle of an element, across. */
export const middleOf = (selector: string): number => ((at) => (at === undefined ? NaN : at.left + at.width / 2))(document.querySelector(selector)?.getBoundingClientRect());
export const chat = (): HTMLElement | null => document.querySelector('.chat');
export const atEnd = (): boolean => {
  const box = chat();
  return box !== null && follows(box);
};
/** The view glides to its end as what is under it grows (`gliding.ts`): it is never further from it than half of itself. */
export const leftBehind = (): boolean => {
  const box = chat();
  return box === null || box.scrollHeight - box.scrollTop - box.clientHeight > box.clientHeight / 2 + 1;
};

/** The last words of the conversation end above the input, however tall it is. */
export const clearOfInput = (): boolean => {
  const last = [...document.querySelectorAll('.chat .msg')].at(-1);
  const input = document.querySelector('.dock');
  return last !== undefined && input !== null && last.getBoundingClientRect().bottom <= input.getBoundingClientRect().top;
};

/** Where the last words of the conversation have faded out, scrolled away from its end; the mask's last stop says it. */
const wordsEnd = (): number => {
  const box = chat();
  if (box === null) return 0;
  const stop = [...getComputedStyle(box).maskImage.matchAll(/calc\(100% - ([\d.]+)px\)/g)].at(-1);
  return box.getBoundingClientRect().bottom - Number(stop?.[1] ?? 0);
};
/** What stands over the input lies on no words: the conversation ends above it, or has faded out by then. */
export const overNoWords = (selector: string): boolean => {
  const over = document.querySelector(selector)?.getBoundingClientRect();
  const last = [...document.querySelectorAll('.chat .msg')].at(-1);
  if (over === undefined || last === undefined) return false;
  return over.top >= Math.min(wordsEnd(), last.getBoundingClientRect().bottom);
};

/** Where the system's own buttons lie over the page: none where it draws a bar itself, or takes them away. */
function systemButtons(): DOMRect | undefined {
  const { dataset } = document.documentElement;
  if (dataset['bar'] === 'system' || dataset['full'] !== undefined) return undefined;
  if (bridge.platform === 'darwin') return new DOMRect(0, 0, 70 / getPrefs().zoom, 40);
  const free = (navigator as unknown as { readonly windowControlsOverlay?: { getTitlebarAreaRect(): DOMRect } }).windowControlsOverlay?.getTitlebarAreaRect();
  return free === undefined || free.width === 0 ? undefined : new DOMRect(free.right, 0, window.innerWidth - free.right, free.height);
}
const meet = (a: DOMRect, b: DOMRect): boolean => a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
const region = (one: Element): string => getComputedStyle(one).getPropertyValue('-webkit-app-region');
/** A press on it moves the window instead: it lies where the bar is, and neither it nor what holds it says otherwise. */
const drags = (one: Element, box: DOMRect): boolean => {
  for (let at: Element | null = one; at !== null; at = at.parentElement) if (region(at) !== 'none' && region(at) !== '') return region(at) === 'drag';
  return [...document.querySelectorAll('.titlebar, .tabs')].some((bar) => region(bar) === 'drag' && meet(bar.getBoundingClientRect(), box));
};

/**
 * What can be pressed or written in and is out of reach: beyond the window's sides, cut by what holds it and does not
 * scroll, under the system's own buttons, or where a press moves the window.
 */
export function outOfReach(within = 'body'): string[] {
  const system = systemButtons();
  return [...document.querySelectorAll<HTMLElement>(`${within} :is(button, input, textarea, select, a[href], [role="switch"], [role="slider"])`)].flatMap((one) => {
    const box = one.getBoundingClientRect();
    if (box.width === 0 || box.height === 0 || !one.checkVisibility({ opacityProperty: true, visibilityProperty: true }) || one.closest('[inert], [aria-hidden="true"]') !== null) return [];
    const said = (why: string): string[] => [`${one.tagName.toLowerCase()}.${one.className} “${one.getAttribute('aria-label') ?? one.textContent?.trim().slice(0, 24) ?? ''}” ${why}`];
    let [left, right] = [0, window.innerWidth];
    for (let holder = one.parentElement; holder !== null; holder = holder.parentElement) {
      const { overflowX } = getComputedStyle(holder);
      if (overflowX === 'visible') continue;
      // Brought into view by scrolling sideways.
      if (overflowX !== 'hidden' && overflowX !== 'clip' && holder.scrollWidth > holder.clientWidth + 1) return [];
      const its = holder.getBoundingClientRect();
      // Scrolled out of what holds it: brought back by scrolling, and nothing to press until then.
      if (getComputedStyle(holder).overflowY !== 'visible' && (box.top + box.height / 2 < its.top || box.top + box.height / 2 > its.bottom)) return [];
      [left, right] = [Math.max(left, its.left), Math.min(right, its.right)];
    }
    if (box.left < left - 1 || box.right > right + 1) return said(`${String(Math.round(box.left))}–${String(Math.round(box.right))} in ${String(Math.round(left))}–${String(Math.round(right))}`);
    // What is covered by another layer is not pressed at all.
    const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
    if (top === null || !(one.contains(top) || top.contains(one))) return [];
    if (system !== undefined && meet(system, box)) return said('under the system\'s buttons');
    return drags(one, box) ? said('where a press moves the window') : [];
  });
}
/** The words of an element are not under the system's buttons. */
export function clearOfSystem(selector: string): boolean {
  const [one, system] = [document.querySelector(selector), systemButtons()];
  if (one === null) return false;
  const words = document.createRange();
  words.selectNodeContents(one);
  return system === undefined || !meet(system, words.getBoundingClientRect());
}
/** All of it is within reach; what is not is said in the report. */
export const whole = (within?: string): boolean => {
  const found = outOfReach(within);
  if (found.length > 0) console.warn(`out of reach: ${found.join('; ')}`);
  return found.length === 0;
};
/** A path, or words with paths in them, written the same way on every system. */
export const slashed = (text: string): string => text.replaceAll('\\', '/');

/** Says yes to every key the session waits for, as a person pressing 批准 would. */
export function approveAll(): void {
  for (const question of questionsIn(getState(), getState().active)) if (question.kind === 'key') actions.giveAnswer(question.question, true);
}

/** What waits in the session has been there long enough for a press to be for it. */
export const armed = (): Promise<boolean> => until(() => questionsIn(getState(), getState().active).every((one) => isArmed(one.question)), 3000);

/** Ends what is at work in every session, turns and background commands: it would stand on the workbench beside what is looked at there. */
export async function endAll(): Promise<void> {
  for (const one of getState().summaries.filter((its) => its.running === true)) await actions.stop(one.id);
  const jobs = await actions.ask({ kind: 'jobs' });
  if ('jobs' in jobs) for (const job of jobs.jobs.filter((its) => its.ended === undefined)) await stopJob(job);
}

/** Every button in the tools row that opens a small window, as the row shows them now. */
export const toolButtons = (): string[] => [...document.querySelectorAll<HTMLButtonElement>('.tools [data-tool]')].map((button) => button.dataset['tool'] ?? '').filter((tool) => tool !== '');

export interface Walk {
  /** Pictures the window after a moment, and checks what should be on it. */
  step(name: string, checks?: readonly (readonly [string, () => boolean])[]): Promise<void>;
  failed(name: string, what: string): void;
  /** Clicks a real button, pictures the small window it opens, and closes it again with Escape. */
  opens(name: string, selector: string): Promise<void>;
}

export interface AreaWalk {
  /** What its steps and checks mean, in words, for the report. */
  readonly titles: Readonly<Record<string, string>>;
  /** Walks its part: begins with a session of the self-test's project in front, and leaves one there. */
  run(walk: Walk): Promise<void>;
}

/** What is meant to be scrolled across: code, tables, formulas, a terminal's lines, the members' columns. */
const WIDE = 'pre, .scroll, .use-scroll, .fs-text, .formula-block, textarea, .xterm *, .mcs';
/** The steps in the browser: a row more with each, so it is scrolled sooner or later, and by how little it is over just then is chance. */
const GROWS = '.bsteps .roll';
/** Scroll bars that take room and are of no use: across what was to fit, or down a small box for the last few dots of it. Only where bars take room at all. */
function needlessBars(): string[] {
  return [...document.querySelectorAll<HTMLElement>('body *')].flatMap((one) => {
    if (one.offsetWidth - one.clientWidth < 5 && one.offsetHeight - one.clientHeight < 5) return [];
    const { overflowX, overflowY, borderTopWidth, borderBottomWidth, borderLeftWidth, borderRightWidth } = getComputedStyle(one);
    const bar = { across: one.offsetHeight - one.clientHeight - parseFloat(borderTopWidth) - parseFloat(borderBottomWidth) > 4, down: one.offsetWidth - one.clientWidth - parseFloat(borderLeftWidth) - parseFloat(borderRightWidth) > 4 };
    const over = { across: one.scrollWidth - one.clientWidth, down: one.scrollHeight - one.clientHeight };
    const named = `${one.tagName.toLowerCase()}.${[...one.classList].join('.')}`;
    return [
      ...(overflowX !== 'visible' && bar.across && over.across > 0 && !one.matches(WIDE) ? [`across ${named}, ${String(over.across)}`] : []),
      ...(overflowY !== 'visible' && bar.down && over.down > 0 && over.down < 8 && one.clientHeight < 200 && !one.matches(GROWS) ? [`down ${named}, ${String(over.down)}`] : []),
    ];
  });
}

/**
 * What would move the window beside the bars at its top. Where it does, the system takes the press and the page hears
 * nothing of it. What stands in a bar has it from there, and so has the sheet as large as the window that the browser
 * puts under whatever opens over the page.
 */
function movesBeside(): string[] {
  const bars = [...document.querySelectorAll('.titlebar, .tabs, .diagram-view-head')].map((one) => one.getBoundingClientRect());
  const moves = (one: Element, part?: string): boolean => getComputedStyle(one, part).getPropertyValue('app-region') === 'drag';
  return [...document.querySelectorAll('body *')].flatMap((one) => {
    const named = `${one.tagName.toLowerCase()}.${[...one.classList].join('.')}`;
    const under = one.matches(':popover-open, :modal') && getComputedStyle(one, '::backdrop').display !== 'none' && moves(one, '::backdrop') ? [`under ${named}`] : [];
    if (!moves(one)) return under;
    const at = one.getBoundingClientRect();
    const inBar = at.width === 0 || at.height === 0 || bars.some((bar) => at.left >= bar.left - 1 && at.right <= bar.right + 1 && at.top >= bar.top - 1 && at.bottom <= bar.bottom + 1);
    return inBar ? under : [...under, named];
  });
}

/** The walk's hands, and the steps they keep. */
export function walking(own: Readonly<Record<string, string>>): { readonly walk: Walk; readonly steps: Step[] } {
  const titles = { ...own, 'needless-bars': '沒有多餘的滾動條', 'moves-bars-only': '只有窗口頂部的兩排能拖動窗口' };
  const steps: Step[] = [];
  const step: Walk['step'] = async (name, checks = []) => {
    await pause(SHOW_MS);
    const picture = await bridge.selftestShot(name);
    const bars = needlessBars();
    if (bars.length > 0) console.warn(`needless scroll bars, ${name}: ${bars.join('; ')}`);
    const beside = movesBeside();
    if (beside.length > 0) console.warn(`moves the window, ${name}: ${beside.join('; ')}`);
    steps.push({ name, ...(picture === undefined ? {} : { picture }), checks: [...checks.map(([what, ok]) => ({ what, ok: ok() })), ...(bars.length > 0 ? [{ what: 'needless-bars', ok: false }] : []), ...(beside.length > 0 ? [{ what: 'moves-bars-only', ok: false }] : [])] });
    await bridge.selftestSoFar({ at: new Date().toISOString(), steps, titles });
  };
  const failed: Walk['failed'] = (name, what) => void steps.push({ name, checks: [{ what, ok: false }] });
  const opens: Walk['opens'] = async (name, selector) => {
    const button = document.querySelector<HTMLButtonElement>(selector);
    if (button === null) return failed(name, 'button-missing');
    button.click();
    const shown = await until(() => present('.panel .panel-body'), 5000);
    await step(name, [['panel-open', () => shown]]);
    press('Escape');
    await until(() => !present('.panel'), 3000);
  };
  return { walk: { step, failed, opens }, steps };
}
