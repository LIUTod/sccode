/**
 * A turn that is over, on one line (`course.tsx`, `selftest-seed/course.mjs`): what is folded and what is not, the line's
 * squares by the pointer and the keyboard, opening at a step, finding in what is closed, and a turn that ran in view
 * folded at its end with its answer where it was.
 */

import { bridge } from '../bridge.ts';
import { closeFind, openFind } from '../findbar.tsx';
import { setPrefs, type Prefs } from '../prefs.ts';
import { wallState } from '../settings/wall.ts';
import { actions, BENCH, getState } from '../store.ts';
import { GAPS } from '../windowing.ts';
import { aligned } from './aligned.ts';
import { painted } from './hang.ts';
import { atEnd, chat, ownClipboard, pause, present, readThrough, running, sizeTo, until, type AreaWalk, type Walk } from './kit.ts';

const SESSION = '20261103T080000Z-0410';
const HUGE = '20261103T090000Z-0411';
/** Four hundred turns, the first of which alone says `--bail`, in one of its steps. */
const LONG = '20261101T080000Z-0400';

const all = (selector: string, within: ParentNode | null = chat()): HTMLElement[] => [...(within?.querySelectorAll<HTMLElement>(selector) ?? [])];
/** The rows of a turn that are drawn. */
const rows = (turn: number): HTMLElement[] => all(`.msg[data-of="${String(turn)}"]`);
/** A turn's rows by what they are, in order. */
const KINDS = { person: 'person', agent: 'agent', changes: 'changes', ended: 'end', work: 'steps' };
const kinds = (turn: number): string => rows(turn).map((row) => (row.querySelector('.course') !== null ? 'course' : (Object.entries(KINDS).find(([name]) => row.classList.contains(name))?.[1] ?? row.className))).join(' ');
/** Times and what can be done with a step end at the right and are of different lengths: where they begin is no column. */
const ENDS = ['left: “0.', 'left: “查看', 'left: “View'];
const inLine = (turn: number): boolean => aligned(`.chat .msg[data-of="${String(turn)}"]:has(.course)`, ENDS);
const courses = (turn: number): HTMLElement[] => rows(turn).flatMap((row) => all('.course', row));
const line = (course: HTMLElement | undefined): HTMLElement | null => course?.querySelector<HTMLElement>('.course-button') ?? null;
const cells = (course: HTMLElement | undefined, tone = ''): HTMLElement[] => all(`.course-cell${tone}`, course ?? null);
const facts = (course: HTMLElement | undefined): string => all('.course-facts > *', course ?? null).map((one) => one.textContent).join(' | ');
const topOf = (one: Element | null | undefined): number => one?.getBoundingClientRect().top ?? NaN;
const still = (): Promise<boolean> => until(() => (chat()?.getAnimations({ subtree: true }) ?? []).every((one) => one.playState !== 'running' || (one as CSSAnimation).animationName === 'arrived'), 2000);
const keyOn = (one: Element | null, key: string): void => void one?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
/** Where the conversation is seen whole: under the bar with the tools it fades in. */
const roof = (): number => topOf(chat()) + (parseFloat(getComputedStyle(chat()!).getPropertyValue('--tools-h')) || 0) + 16;
/** Whether nothing between it and the conversation cuts off what leaves its own box, and it is in view. */
const whole = (one: Element | null | undefined): boolean => {
  const box = chat();
  if (one === null || one === undefined || box === null) return false;
  for (let at = one.parentElement; at !== null && at !== box; at = at.parentElement) {
    const { overflowY, contentVisibility, contain, clipPath } = getComputedStyle(at);
    if (overflowY !== 'visible' || contentVisibility !== 'visible' || /paint|strict|content/.test(contain) || clipPath !== 'none') return false;
  }
  return topOf(one) >= roof() - 0.5;
};
/** Whether what can be done with words stands on no word of the conversation, whole within it and with no box of its own around it. By the letters, not by the room over and under them. */
const clearOf = (acts: Element | null | undefined): boolean => {
  const box = chat();
  if (acts === null || acts === undefined || box === null) return false;
  const lettersOf = (text: Node): DOMRect[] => {
    const range = document.createRange();
    range.selectNodeContents(text);
    const size = parseFloat(getComputedStyle(text.parentElement!).fontSize);
    return [...range.getClientRects()].filter((one) => one.width > 0).map((one) => new DOMRect(one.left, one.top + (one.height - size) / 2, one.width, size));
  };
  const texts = (within: Element): DOMRect[] => {
    const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT, (one) => (within !== acts && acts.contains(one)) || one.textContent!.trim() === '' || getComputedStyle(one.parentElement!).visibility !== 'visible' ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT);
    const found: DOMRect[] = [];
    for (let at = walker.nextNode(); at !== null; at = walker.nextNode()) found.push(...lettersOf(at));
    return found;
  };
  const { backgroundColor, boxShadow } = getComputedStyle(acts);
  const plain = backgroundColor === 'rgba(0, 0, 0, 0)' && boxShadow === 'none';
  const mine = [...(plain ? [] : [acts.getBoundingClientRect()]), ...texts(acts), ...[...acts.querySelectorAll('svg')].map((one) => one.getBoundingClientRect()).filter((one) => one.width > 0)];
  const covered = texts(box).find((one) => mine.some((its) => its.left < one.right && its.right > one.left && its.top < one.bottom && its.bottom > one.top));
  const [its, page] = [acts.getBoundingClientRect(), box.getBoundingClientRect()];
  const fits = its.left >= page.left && its.right <= page.right && box.scrollWidth <= box.clientWidth;
  if (covered !== undefined || !fits || !plain) console.warn(`course: over words ${covered === undefined ? 'no' : JSON.stringify(covered)}, fits ${String(fits)}, no box ${String(plain)}`);
  return mine.length >= 3 && covered === undefined && fits && plain;
};
const over = (one: Element | undefined): void => void one?.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }));

async function at(turn: number, words?: readonly string[]): Promise<void> {
  await actions.openAt(SESSION, turn, words);
  await until(() => rows(turn).length > 0, 5000);
  await pause(250);
  await still();
}
const closed = async (turn: number): Promise<void> => {
  for (const one of courses(turn).flatMap((course) => all('.step-line[aria-expanded="true"]', course)).reverse()) one.click();
  await still();
  for (const course of courses(turn)) if (line(course)?.getAttribute('aria-expanded') === 'true') line(course)?.click();
  await still();
};

const PLAIN: Partial<Prefs> = { theme: 'dark', language: 'zh', density: 'normal' };
const LOOKS: readonly (readonly [string, Partial<Prefs>, number | undefined])[] = [
  ['light', { theme: 'light' }, undefined],
  ['wide', {}, 1440],
  ['english', { theme: 'light', language: 'en' }, 1000],
  ['wall', { theme: 'wall', back: painted('dusk') }, undefined],
  ['narrow', {}, 480],
  ['least', { theme: 'light', language: 'en' }, 380],
];

const WAYS: readonly (readonly [string, Partial<Prefs>, number | undefined])[] = [
  ['dark', {}, undefined],
  ['compact', { density: 'compact' }, undefined],
  ['relaxed', { density: 'relaxed', theme: 'light' }, undefined],
  ['wall', { theme: 'wall', back: painted('dusk') }, undefined],
  ['narrow', {}, 480],
  ['least', { theme: 'light', language: 'en', density: 'compact' }, 380],
];

/** What is read in the record: folded from the first. */
async function read(walk: Walk): Promise<void> {
  await at(1);
  const first = (): HTMLElement | undefined => courses(1)[0];
  await walk.step('course-folded', [
    ['folded-rows', () => kinds(1) === 'person course agent changes end' || (console.warn(`course: ${kinds(1)}`), false)],
    ['folded-cells', () => cells(first()).length === 38 && cells(first(), '.bad').length === 2 && cells(first(), '.did').length === 9],
    ['folded-facts', () => /^2 步失败 \| 38 步 \| (?:\d+ 分 \d\d? 秒|\d+ 秒|\d+ 分)$/.test(facts(first())) || (console.warn(`course: ${facts(first())}`), false)],
    ['folded-end', () => rows(1).at(-1)?.querySelector('.foot-line')?.textContent === '' && rows(1).at(-1)?.querySelector('[data-act="copy"]') !== null],
    // The bars of the line that ran, its words and its clock stood on these edges.
    ['folded-edges', () => Math.abs((cells(first())[0]?.getBoundingClientRect().left ?? 0) + 2 - (first()?.getBoundingClientRect().left ?? 0) - 28) < 0.6],
    // It fills its row, and what lights up under the pointer reaches 8 px past the words on either side.
    ['folded-well', () => { const [well, row] = [first(), rows(1)[1]].map((one) => one?.getBoundingClientRect()); return well !== undefined && row !== undefined && [well.left - row.left + 8, well.right - row.right - 8, well.height - row.height].every((by) => Math.abs(by) < 0.6); }],
    ['course-aligned', () => inLine(1)],
  ]);
  over(cells(first(), '.bad')[0]);
  await pause(60);
  await walk.step('course-tip', [
    ['tip-says', () => /pnpm vitest run test\/refresh-timeout/.test(first()?.querySelector('.course-tip')?.textContent ?? '')],
    ['tip-whole', () => whole(first()?.querySelector('.course-tip'))],
    ['tip-inside', () => (first()?.querySelector('.course-tip')?.getBoundingClientRect().right ?? Infinity) <= (first()?.getBoundingClientRect().right ?? 0) + 1],
  ]);
  all('.course-run', first() ?? null)[0]?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
  await pause(60);
  // With the line right under the bar with the tools there is no room over it.
  const box = chat();
  const from = box?.scrollTop ?? 0;
  if (box !== null) box.scrollTop += topOf(line(first())) - roof() - 1;
  over(cells(first(), '.bad')[0]);
  await pause(60);
  await walk.step('course-tip-under', [
    ['tip-at-top', () => Math.abs(topOf(line(first())) - roof() - 1) < 1.5],
    ['tip-whole', () => whole(first()?.querySelector('.course-tip')) && topOf(first()?.querySelector('.course-tip')) > topOf(cells(first(), '.bad')[0])],
  ]);
  all('.course-run', first() ?? null)[0]?.dispatchEvent(new PointerEvent('pointerout', { bubbles: true, relatedTarget: document.body }));
  if (box !== null) box.scrollTop = from;
  // By the keyboard: one stop, the arrows along it, and the step pressed is stood at. A window that is not in front tells no focus.
  const stop = first()?.querySelector<HTMLElement>('.course-cell[tabindex="0"]');
  stop?.focus();
  keyOn(document.activeElement, 'ArrowRight');
  const next = document.activeElement;
  keyOn(document.activeElement, 'ArrowLeft');
  const back = document.activeElement;
  keyOn(document.activeElement, 'End');
  const last = document.activeElement;
  keyOn(document.activeElement, 'Home');
  const begin = document.activeElement;
  stop?.focus();
  back?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  await pause(60);
  const before = topOf(line(first()));
  await walk.step('course-keys', [
    ['keys-one-stop', () => cells(first()).filter((one) => one.tabIndex === 0).length === 1],
    ['keys-along', () => stop?.classList.contains('bad') === true && next === stop.nextElementSibling || next?.classList.contains('course-cell') === true && next !== stop],
    ['keys-back', () => back === stop],
    ['keys-ends', () => last === cells(first()).at(-1) && begin === cells(first())[0]],
    ['keys-tip', () => first()?.querySelector('.course-tip') !== null],
    ['keys-still', () => topOf(line(first())) === before],
  ]);
  stop?.click();
  await still();
  const its = (): HTMLElement | null => document.activeElement?.closest<HTMLElement>('[data-step]') ?? null;
  await walk.step('course-step', [
    ['step-there', () => its() !== null && its()!.querySelector('.step-line')?.getAttribute('aria-expanded') === 'true'],
    ['step-says', () => (its()?.textContent ?? '').includes('Test timed out')],
    ['step-seen', () => { const [box, step] = [chat()!.getBoundingClientRect(), its()?.getBoundingClientRect()]; return step !== undefined && step.top > box.top && step.top < box.bottom - 200; }],
    ['course-aligned', () => inLine(1)],
  ]);
  await closed(1);
  await walk.step('course-closed', [['closed-again', () => all('.course-chapters', first() ?? null).length === 0]]);
  // Opened under the pointer: the line stays where it was pressed.
  line(first())?.scrollIntoView({ block: 'center' });
  await pause(100);
  const pressed = topOf(line(first()));
  line(first())?.click();
  await still();
  const chapters = (): HTMLElement[] => all('.course-chapters > .step', first() ?? null);
  await walk.step('course-open', [
    ['open-chapters', () => chapters().length === 10],
    ['open-stands', () => Math.abs(topOf(line(first())) - pressed) < 1],
    ['open-said', () => (chapters()[0]?.textContent ?? '').startsWith('我先定位超时发生在哪一段')],
    ['open-failed', () => (chapters()[1]?.textContent ?? '').includes('1 步失败')],
    ['course-aligned', () => inLine(1)],
  ]);
  chapters()[0]?.querySelector<HTMLElement>('.step-line')?.click();
  await still();
  await walk.step('course-chapter', [
    ['chapter-words', () => all('.course-said .md', chapters()[0] ?? null).length === 1],
    ['chapter-steps', () => all('[data-step]', chapters()[0] ?? null).length === 5],
    ['chapter-thought', () => all('.thought', chapters()[0] ?? null).length === 1],
    ['chapter-arrow', () => getComputedStyle(all('.step-line > .slot > .chev', chapters()[0] ?? null)[0]!).transform === 'matrix(0, 1, -1, 0, 0, 0)'],
    ['course-aligned', () => inLine(1)],
  ]);
  // What can be done with words said on the way is what can be done with the last ones.
  const said = all('.course-said', chapters()[0] ?? null).find((one) => one.querySelector('.answer-acts') !== null);
  const acts = said?.querySelector<HTMLElement>('.answer-acts');
  // A window off the screen has no focus of its own, and keys show what they have come to only where there is one.
  await bridge.call('work.focused', true);
  acts?.querySelector('button')?.focus();
  await bridge.call('terminal.selftest-key', 'Tab', []);
  await pause(600);
  await walk.step('course-acts', [
    ['acts-shown', () => acts != null && getComputedStyle(acts).opacity === '1' && acts.querySelectorAll('button').length === 3],
    ['acts-whole', () => whole(acts)],
    ['acts-clear', () => clearOf(acts)],
  ]);
  (document.activeElement as HTMLElement | null)?.blur();
  await bridge.call('work.focused', false);
  // By the pointer: there while it is on the words, and gone once it has left them, also after one of the three was pressed.
  const clipboard = ownClipboard();
  const mouse = (kind: string, one: Element | null | undefined, count?: number): Promise<unknown> => {
    const box = one?.getBoundingClientRect() ?? new DOMRect(innerWidth / 2, innerHeight - 10);
    return bridge.call('browser.selftest-mouse', kind, box.left + box.width / 2, box.top + box.height / 2, count);
  };
  const seen = (): string => (acts == null ? '' : getComputedStyle(acts).opacity);
  await mouse('mouseMove', said?.querySelector('.md'));
  const pointed = await until(() => seen() === '1', 2000);
  for (const kind of ['mouseMove', 'mouseDown', 'mouseUp']) await mouse(kind, acts?.querySelector('button:last-of-type'), 1);
  const took = await until(() => clipboard.copied.length === 1, 2000);
  clipboard.back();
  await mouse('mouseMove', undefined);
  await until(() => seen() === '0', 1500);
  await walk.step('course-acts-gone', [['acts-pointed', () => pointed && took], ['acts-left', () => seen() === '0']]);
  document.getSelection()?.selectAllChildren(said?.querySelector('.md') ?? document.body);
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  await until(() => document.querySelector('.selbar.over-words') !== null, 1500);
  await walk.step('course-selected', [['selected-bar', () => document.querySelector('.selbar.over-words') !== null]]);
  // From one thing said to another there are steps between them: no words of an answer.
  chapters()[1]?.querySelector<HTMLElement>('.step-line')?.click();
  await still();
  const both = [chapters()[0], chapters()[1]].map((one) => all('.course-said .md', one ?? null)[0]);
  document.getSelection()?.setBaseAndExtent(both[0]!, 0, both[1]!, 1);
  document.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
  await pause(200);
  const barred = document.querySelector('.selbar.over-words') !== null;
  document.getSelection()?.removeAllRanges();
  chapters()[1]?.querySelector<HTMLElement>('.step-line')?.click();
  await still();
  await walk.step('course-parts', [['parts-no-bar', () => !barred && chapters()[1]?.classList.contains('open') === false]]);
  // Another tab, and back.
  actions.activate(getState().tabs.find((id) => id !== SESSION) ?? BENCH);
  await until(() => rows(1).length === 0, 3000);
  actions.activate(SESSION);
  await until(() => rows(1).length > 0, 3000);
  await still();
  await walk.step('course-kept', [['kept-open', () => all('.course-chapters > .step.open', first() ?? null).length === 1 && all('[data-step]', chapters()[0] ?? null).length === 5]]);
  await closed(1);
  await at(3);
  await walk.step('course-others', [
    ['others-few', () => courses(2).length === 1 && facts(courses(2)[0]).startsWith('已') && /3 步/.test(facts(courses(2)[0]))],
    ['others-added', () => kinds(3) === 'person course person course agent changes end' || (console.warn(`course: ${kinds(3)}`), false)],
    ['others-end', () => /· 5 步$/.test(rows(3).at(-1)?.querySelector('.foot-line')?.textContent ?? '')],
    ['course-aligned', () => inLine(3)],
  ]);
  await at(4);
  await walk.step('course-stopped', [
    ['stopped-rows', () => kinds(4) === 'person course agent steps end' || (console.warn(`course: ${kinds(4)}`), false)],
    ['stopped-end', () => /已停止/.test(rows(4).at(-1)?.textContent ?? '')],
  ]);
}

/** Read further up among turns that are one line, in one that is open, and in one that ran in view and stands as it did. */
async function keeps(walk: Walk): Promise<void> {
  // Asked for each time: another language draws the view anew.
  const under = (one: Element | undefined): void => {
    if (one !== undefined) chat()!.scrollTop += topOf(one) - roof() - 6;
  };
  await at(2);
  under(rows(2).find((row) => row.classList.contains('agent')));
  await pause(300);
  const folded = await readThrough('.msg.agent .md > p');
  await at(1);
  line(courses(1)[0])?.click();
  await still();
  for (const n of [0, 1]) all('.course-chapters > .step', courses(1)[0] ?? null)[n]?.querySelector<HTMLElement>('.step-line')?.click();
  await still();
  under(all('.course-said .md', courses(1)[0] ?? null)[1]);
  await pause(300);
  const open = await readThrough('.course-said .md > p');
  await walk.step('course-keeps', [
    ['keeps-folded', () => folded.words !== '' && folded.moved.length === 0],
    ['keeps-open', () => open.words !== '' && open.moved.length === 0],
  ]);
  await closed(1);
}

/** The hit gone to, which of how many it is, and whether it is in view in what was said on the way. */
const mark = (): Range | undefined => [...(CSS.highlights.get('find-now') ?? [])][0] as Range | undefined;
const count = (): string => document.querySelector('.findbar .cnt')?.textContent ?? '';
const seen = (within = '.course-in', range = mark()): boolean => {
  const its = range?.commonAncestorContainer;
  const words = its instanceof Element ? its : its?.parentElement;
  const box = range?.getBoundingClientRect();
  return words != null && box !== undefined && words.closest(within) !== null && words.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
};

/** Words looked for are found in what is closed, and only what holds them is opened. */
async function found(walk: Walk): Promise<void> {
  await at(1);
  openFind(SESSION, 'legacyClient');
  await until(() => /[1-9]/.test(document.querySelector('.findbar')?.textContent ?? ''), 5000);
  keyOn(document.querySelector('.findbar input'), 'Enter');
  await until(() => courses(1)[0]?.querySelector('.course-chapters') !== null, 3000);
  await still();
  await pause(300);
  await walk.step('course-find', [
    ['find-opens', () => all('.course-chapters > .step.open', courses(1)[0] ?? null).length === 1 || (console.warn(`course: ${String(all('.course-chapters > .step.open').length)} parts open`), false)],
    ['find-marks', () => CSS.highlights.has('find') || CSS.highlights.has('find-now')],
  ]);
  closeFind(SESSION);
  await closed(1);
  // In the closed end of a long piece of code: its part is opened, and the code with it.
  await at(3);
  openFind(SESSION, 'systemctl reload');
  await until(() => count() === '1/2' && seen(), 5000);
  const code = (): Element | null | undefined => mark()?.startContainer.parentElement?.closest('.codeblock');
  await walk.step('course-code-find', [
    ['code-opens', () => code() != null && !code()!.classList.contains('folded')],
    ['code-seen', () => seen()],
    ['code-only', () => all('.course-button[aria-expanded="true"]').length === 1 && all('.course-chapters > .step.open').length === 0],
  ]);
  closeFind(SESSION);
  await closed(3);
  // Gone to from a search: the part that says them is open, and they are in view.
  await at(1, ['otp.ts']);
  await walk.step('course-place', [
    ['place-opens', () => all('.course-chapters > .step.open', courses(1)[0] ?? null).length === 1],
    ['place-marks', () => CSS.highlights.has('found')],
  ]);
  await closed(1);
}

/** Goes up as a wheel does, which lets go of the end at once; says whether the view is away from it by now. */
const wentUp = (): boolean => {
  if (present('.to-latest')) return true;
  chat()!.dispatchEvent(new WheelEvent('wheel', { deltaY: -200, bubbles: true, cancelable: true }));
  chat()!.scrollTop -= 200;
  return false;
};

/** A turn that ran in view and was not folded: what was said on the way still stands under its line. */
const standsWhole = (turn: number): boolean => /^(person )?course agent agent.* end$/.test(kinds(turn));

/**
 * A turn that runs in view: nothing is folded while it does; at its end all but its last words is, and those make room
 * once, for the files it changed, as these come under them.
 */
async function ran(walk: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  // More than the window holds, so that the view follows its end.
  await actions.send('load: answer 2 9000');
  await until(running, 5000);
  await until(() => !running(), 20_000);
  await actions.send('步骤：每种状态');
  await until(running, 5000);
  let early = 0;
  /** Where the answer ended in each frame after the turn was, how far the view still had to go then, and whether it was folded. */
  const places: { readonly bottom: number; readonly behind: number; readonly folded: boolean; readonly when: number }[] = [];
  let going = true;
  const drawn = new MessageChannel();
  const next = (): void => void requestAnimationFrame(() => drawn.port2.postMessage(0));
  drawn.port1.onmessage = () => {
    if (!going) return;
    if (running()) early += courses(2).length;
    const last = rows(2).findLast((row) => row.classList.contains('agent'));
    const box = chat();
    if (!running() && last !== undefined && box !== null) places.push({ bottom: last.getBoundingClientRect().bottom, behind: box.scrollHeight - box.clientHeight - box.scrollTop, folded: courses(2).length > 0, when: performance.now() });
    next();
  };
  next();
  await until(() => !running(), 60_000);
  await until(() => courses(2).length > 0, 3000);
  await pause(600);
  going = false;
  drawn.port1.close();
  await walk.step('course-ran', [
    ['ran-not-before', () => early === 0],
    ['ran-folded', () => kinds(2) === 'person course agent changes end' || (console.warn(`course: ${kinds(2)}`), false)],
    // The view comes the last of its way to the end first, the answer with it and never back. Then the steps are folded and
    // what the turn changed comes under the answer, in one: that goes up by the height of it, over some frames, and stands.
    ['ran-stands', () => {
      const at = places.findIndex((one) => one.folded);
      const [before, after] = [places.slice(0, Math.max(0, at)), places.slice(Math.max(0, at))];
      const ends = before.map((one) => one.bottom - one.behind);
      // The last words may still come out as the turn ends: from their last line on, which is the last to come under what is seen.
      const from = before.findLastIndex((one, n) => n > 0 && (Math.abs(ends[n]! - ends[n - 1]!) > 1 || one.bottom > before[n - 1]!.bottom + 1));
      const [last, tail] = [Math.max(0, from), ends.slice(Math.max(0, from))];
      const card = rows(2).find((one) => one.classList.contains('changes'));
      const next = card?.nextElementSibling;
      const room = card === undefined || !(next instanceof HTMLElement) ? 0 : next.offsetTop - card.offsetTop;
      const went = (before.at(-1)?.bottom ?? NaN) - (after.at(-1)?.bottom ?? NaN);
      const up = places.every((one, n) => n <= last || one.bottom <= places[n - 1]!.bottom + 1);
      const rests = after.filter((one) => one.when - after[0]!.when > 400).map((one) => one.bottom);
      return (at > 0 && before.at(-1)!.behind <= 1 && Math.max(...tail) - Math.min(...tail) <= 1 && up && Math.abs(went - room) <= 1 && Math.max(...rests) - Math.min(...rests) <= 1) || (console.warn(`course: folded in frame ${String(at)}, ${String(Math.round(room))} came under the answer; it ended at ${places.map((one) => `${String(Math.round(one.bottom))}${one.behind > 1 ? ` (${String(Math.round(one.behind))} to go)` : ''}`).filter((one, n, all) => one !== all[n - 1]).join(', ')}`), false);
    }],
    ['ran-end', () => atEnd()],
    ['ran-wide', () => { const [well, card] = [courses(2)[0], all('.changes-card', rows(2).find((one) => one.classList.contains('changes')) ?? null)[0]].map((one) => one?.getBoundingClientRect()); return well !== undefined && card !== undefined && Math.abs(well.left + 8 - card.left) < 0.6 && Math.abs(well.right - 8 - card.right) < 0.6; }],
    ['course-aligned', () => inLine(2)],
  ]);
  // Gone up in its answer while it ran, it is not folded; and its steps, over what is read, stay when the page is drawn anew.
  await actions.send('步骤：每种状态');
  const said = (kind: string): HTMLElement[] => all(`.md > ${kind}`, rows(3).findLast((row) => row.classList.contains('agent')) ?? null);
  await until(() => said('ul').length > 0, 60_000);
  await until(wentUp, 5000);
  await until(() => !running(), 60_000);
  await pause(800);
  if (said('p')[0] !== undefined) chat()!.scrollTop += topOf(said('p')[0]) - roof() - 6;
  await pause(300);
  const up = await readThrough('.msg.agent .md > p');
  await walk.step('course-up', [['up-stands', () => /^(person )?course agent( changes)? end$/.test(kinds(3)) || (console.warn(`course: ${kinds(3)}`), false)], ['up-kept', () => up.words !== '' && up.moved.length === 0]]);
  document.querySelector<HTMLButtonElement>('.to-latest')?.click();
  await until(atEnd, 3000);
  // What is being marked on the way stays, until the next turn begins with nothing marked in it.
  await actions.send('步骤：逐项');
  await until(() => rows(4).some((row) => row.classList.contains('agent')), 10_000);
  const marked = rows(4).find((row) => row.classList.contains('agent'));
  document.getSelection()?.selectAllChildren(marked?.querySelector('.md') ?? marked!);
  await until(() => !running(), 30_000);
  await pause(1200);
  const [stood, kept] = [standsWhole(4), String(document.getSelection()).trim() !== ''];
  document.getSelection()?.removeAllRanges();
  await actions.send('load: answer 1 9000');
  await until(() => courses(4).length > 0 && !standsWhole(4), 10_000);
  await walk.step('course-held', [['held-stood', () => stood && kept], ['held-folds', () => / course agent( changes)? end$/.test(kinds(4)) || (console.warn(`course: ${kinds(4)}`), false)]]);
  await until(() => !running(), 10_000);
}

/** Words said on the way pointed at while the turn runs: what can be done with them covers neither them nor what is under them, in every spacing and width. */
async function onTheWay(walk: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  const id = getState().active;
  await actions.choose('mode', 'trust');
  await actions.send('步骤：途中的话');
  const words = (): HTMLElement[] => rows(1).filter((row) => row.classList.contains('agent'));
  await until(() => words()[1]?.querySelector('.answer-acts') != null, 10_000);
  /** The words of the first step: those of the next stand right under them. */
  const said = (): HTMLElement | undefined => words()[0];
  for (const [name, prefs, width] of WAYS) {
    setPrefs({ ...PLAIN, ...prefs });
    await sizeTo(width);
    if (prefs.theme === 'wall') await until(() => wallState.get().shown, 5000);
    await pause(300);
    const places = rows(1).map(topOf).join();
    const box = said()?.querySelector('.md')?.getBoundingClientRect() ?? new DOMRect();
    await bridge.call('browser.selftest-mouse', 'mouseMove', box.left + 40, box.top + 12);
    const acts = (): HTMLElement | null => said()?.querySelector<HTMLElement>('.answer-acts') ?? null;
    const shown = await until(() => acts() !== null && getComputedStyle(acts()!).opacity === '1', 2000);
    await walk.step(`course-way-${name}`, [
      ['way-running', () => running() && words().length === 2 && said()?.nextElementSibling === words()[1]],
      ['acts-shown', () => shown && acts()?.querySelectorAll('button').length === 3],
      ['way-stands', () => rows(1).map(topOf).join() === places],
      // A row is counted by its height and the gap after it: what stands nearer is lower itself.
      ['way-counted', () => rows(1).slice(1).every((row, at) => Math.abs(topOf(row) - topOf(rows(1)[at]!) - rows(1)[at]!.getBoundingClientRect().height - GAPS[prefs.density ?? 'normal']) < 0.6)],
      ['acts-clear', () => clearOf(acts())],
    ]);
    await bridge.call('browser.selftest-mouse', 'mouseMove', innerWidth / 2, innerHeight - 10);
    await until(() => acts() !== null && getComputedStyle(acts()!).opacity === '0', 1500);
  }
  setPrefs(PLAIN);
  await sizeTo();
  await actions.stop(id);
  await until(() => !running(), 10_000);
}

/** Read further up in a turn that stands as it ran, its tab closed and opened again: at the line that holds by now what was read. */
async function left(walk: Walk, name: string): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  const id = getState().active;
  await actions.choose('mode', 'trust');
  await actions.send('load: answer 2 9000');
  await until(running, 5000);
  await until(() => !running(), 20_000);
  await actions.send('load: work 2');
  await until(() => rows(2).some((row) => row.classList.contains('agent')), 10_000);
  await until(wentUp, 5000);
  await until(() => !running(), 20_000);
  // Its line is there once its last words have come out. Its end may be further down than what is drawn: what was said on the way still has rows of its own.
  const stood = (await until(() => /^(person )?course agent agent/.test(kinds(2)), 5000)) || (console.warn(`course: ${kinds(2)}`), false);
  // By as much at a time as a wheel gives: at one go it would pass what was the end when the view last moved, and follow again.
  const far = (): number => topOf(rows(2).find((row) => row.classList.contains('agent'))) - topOf(chat()) + 5;
  await until(() => {
    chat()!.scrollTop += Math.max(-120, Math.min(120, far()));
    return Math.abs(far()) < 1;
  }, 5000);
  await pause(200);
  actions.close(id);
  await until(() => rows(2).length === 0, 3000);
  await actions.open(id);
  await until(() => courses(2).length === 1, 5000);
  await still();
  const off = topOf(courses(2)[0]) - roof();
  await walk.step(name, [['back-stood', () => stood], ['back-there', () => Math.abs(off) < 4 || (console.warn(`course: ${String(off)} px off`), false)]]);
}

/** From the end of a long session, a word in the closed steps of its first turn, which is not drawn. */
async function far(walk: Walk): Promise<void> {
  await actions.open(LONG);
  await until(() => rows(400).length > 0, 10_000);
  await pause(300);
  const undrawn = rows(1).length === 0;
  openFind(LONG, '--bail');
  await until(seen, 5000);
  // It is gone to as soon as it is looked for; the key goes round to it again.
  const opens = line(courses(1)[0])?.getAttribute('aria-expanded') === 'true';
  keyOn(document.querySelector('.findbar input'), 'Enter');
  await pause(300);
  await walk.step('course-far-find', [
    ['far-undrawn', () => undrawn],
    ['far-opens', () => opens],
    ['far-seen', () => count() === '1/1' && seen()],
  ]);
  closeFind(LONG);
  await closed(1);
  // Every third answer has it once, its first word of another colour.
  const said = 'const fresh';
  openFind(LONG, said);
  await until(() => seen('.codeblock'), 5000);
  const counts = [count()];
  const marked = [mark()?.toString()];
  for (let n = 0; n < 8; n += 1) {
    keyOn(document.querySelector('.findbar input'), 'Enter');
    await until(() => count() !== counts.at(-1) && seen('.codeblock'), 2000);
    await pause(150);
    counts.push(count());
    marked.push(mark()?.toString());
  }
  await walk.step('course-colour-find', [
    ['colour-many', () => (counts.every((one) => one.endsWith('/133')) && new Set(counts).size === counts.length) || (console.warn(`course: ${counts.join(' ')}`), false)],
    ['colour-whole', () => marked.every((one) => one === said) && mark()?.startContainer !== mark()?.endContainer],
    ['colour-seen', () => seen('.codeblock')],
  ]);
  closeFind(LONG);
  // Said twice in the same answers and as often as it is in one that came since, and at the foot of each turn drawn, where it is no hit.
  const answers = getState().sessions[LONG]!.lines.flatMap((one) => (one.kind === 'said' && one.who === 'agent' ? (one.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])) : [])).join('\n');
  const times = answers.split('token').length - 1;
  openFind(LONG, 'token');
  await until(() => count() !== counts.at(-1) && seen('.codeblock'), 5000);
  const feet = [...document.querySelectorAll('.foot')].some((foot) => foot.textContent.includes('token'));
  const on = [count()];
  for (let n = 0; n < 5; n += 1) {
    keyOn(document.querySelector('.findbar input'), 'Enter');
    await until(() => count() !== on.at(-1), 2000);
    await pause(150);
    on.push(count());
  }
  const first = Number(on[0]!.split('/')[0]);
  await walk.step('course-foot-find', [
    ['foot-says', () => feet],
    ['foot-none', () => times >= 266 && on.every((one, n) => one === `${String(((first - 1 + n) % times) + 1)}/${String(times)}`) || (console.warn(`course: ${on.join(' ')}`), false)],
  ]);
  closeFind(LONG);
  // Gone to from a search, in a turn that is not drawn: the same words, marked as one.
  const place = 300;
  const there = rows(place).length > 0;
  await actions.openAt(LONG, place, [said]);
  const found = (): Range | undefined => [...(CSS.highlights.get('found') ?? [])][0] as Range | undefined;
  await until(() => seen('.codeblock', found()), 5000);
  await walk.step('course-place-colour', [
    ['far-undrawn', () => !there],
    ['place-whole', () => found()?.toString() === said && found()?.startContainer !== found()?.endContainer && rows(place).some((row) => row.contains(found()!.startContainer))],
    ['place-seen', () => seen('.codeblock', found())],
  ]);
}

async function huge(walk: Walk): Promise<void> {
  const began = performance.now();
  await actions.open(HUGE);
  await until(() => courses(1).length === 1, 10_000);
  const drawn = performance.now() - began;
  await still();
  const course = (): HTMLElement | undefined => courses(1)[0];
  await walk.step('course-huge', [
    ['huge-cells', () => cells(course()).length <= 160 && cells(course()).length > 120 && cells(course(), '.bad').length === 10],
    ['huge-facts', () => facts(course()).includes('1,600 步') || facts(course()).includes('1600 步')],
  ]);
  const pressed = performance.now();
  line(course())?.click();
  await until(() => all('.course-chapters > .step', course() ?? null).length === 400, 5000);
  const open = performance.now() - pressed;
  console.info(`course: 1600 steps drawn in ${String(Math.round(drawn))} ms, opened in ${String(Math.round(open))} ms`);
  await still();
  await walk.step('course-huge-open', [['huge-soon', () => open < 1000]]);
  line(course())?.click();
  await still();
  // From the first of what every part holds to the one before it, the last: that part alone is opened.
  openFind(HUGE, '跑它自己的测试');
  const parts = (): number => all('.course-chapters > .step.open', course() ?? null).length;
  await until(() => count() === '1/400' && seen(), 5000);
  const before = parts();
  const asked = performance.now();
  keyOn(document.querySelector('.findbar input'), 'ArrowUp');
  await until(() => count() === '400/400' && seen(), 30_000);
  const took = performance.now() - asked;
  console.info(`course: the last of 400 places found in ${String(Math.round(took))} ms`);
  await walk.step('course-huge-find', [['hfind-seen', () => count() === '400/400' && seen()], ['hfind-only', () => parts() === before + 1 || (console.warn(`course: ${String(before)} parts open, then ${String(parts())}`), false)], ['hfind-soon', () => took < 2000]]);
  closeFind(HUGE);
  line(course())?.click();
  await still();
}

export const walk: AreaWalk = {
  titles: {
    'course-folded': '結束的一輪：三十八步收成一行，答案在下面', 'folded-rows': '依次是人說的話、那一行、最後的回答、結尾', 'folded-cells': '一步一格：三十八格，兩格失敗，九格改了東西', 'folded-facts': '右端依次是失敗幾步、共幾步、用了多久', 'folded-end': '結尾不再重複步數和用時，複製還在', 'folded-edges': '第一格和正在工作時那一行的字在同一條邊上', 'folded-well': '占滿那一行，左右各比字多出 8px', 'course-aligned': '沒有差一點點沒對上的',
    'course-tip': '指著一格：說是哪一步', 'tip-says': '寫著它的命令', 'tip-whole': '整個看得見，沒有被裁掉', 'tip-inside': '沒有伸出這一行',
    'course-tip-under': '那一行貼在畫面最上面：說明在格子下面', 'tip-at-top': '那一行緊貼工具欄下面',
    'course-keys': '鍵盤：整排只停一次，左右鍵在格子間走', 'keys-one-stop': '只有一格能用 Tab 走到', 'keys-along': '先停在第一個失敗的，向右走一格', 'keys-back': '向左回來', 'keys-ends': 'End 到最後一格，Home 到第一格', 'keys-tip': '走到的那格也有說明', 'keys-still': '這一行沒有動',
    'course-step': '按下一格：展開並站在那一步', 'step-there': '焦點在那一步上，它開著', 'step-says': '失敗的輸出在眼前', 'step-seen': '在看得見的地方',
    'course-closed': '再按一次收起', 'closed-again': '各段都收起了',
    'course-open': '按這一行：每說一句話是一行', 'open-chapters': '十段', 'open-stands': '按下的那一行留在原處', 'open-said': '寫著它說的話', 'open-failed': '有失敗的一段寫著幾步失敗',
    'course-chapter': '展開一段：原話和每一步', 'chapter-words': '說的話完整', 'chapter-steps': '五步各一行', 'chapter-thought': '思考的那一行也在', 'chapter-arrow': '打開的那一段箭頭朝下',
    'course-acts': '指著中間說過的話：引用、順便問、複製', 'acts-shown': '三個操作出現了', 'acts-whole': '整條看得見，沒有被裁掉', 'acts-clear': '不蓋住那段話和它下面的步驟',
    'course-way-dark': '一輪在跑，指著途中說的話：引用、順便問、複製', 'course-way-compact': '同上，緊湊', 'course-way-relaxed': '同上，寬鬆，淺色', 'course-way-wall': '同上，壁紙', 'course-way-narrow': '同上，480 寬', 'course-way-least': '同上，380 寬，淺色，英文，緊湊', 'way-running': '這一輪還在跑，下面緊跟著下一段話', 'way-stands': '出現時，別的東西都沒有動', 'way-counted': '每一行的高度加間距，正好到下一行',
    'course-acts-gone': '指著時按了「复制」，指針移開', 'acts-pointed': '指著時三個操作在，複製到了', 'acts-left': '收起了',
    'course-selected': '選中中間說過的一段話', 'selected-bar': '浮出一條操作',
    'course-parts': '從一段選到另一段', 'parts-no-bar': '中間隔著步驟，不出現操作',
    'course-kept': '去別的標籤再回來', 'kept-open': '打開的那一段還開著',
    'course-keeps': '往上翻著讀：改寬度、開關小窗、換語言和主題', 'keeps-folded': '在收成一行的幾輪之間讀，位置沒有動', 'keeps-open': '在展開的一段裡讀，位置沒有動',
    'course-up': '跑的時候往上翻著讀，結束後改寬度、換語言', 'up-stands': '那一行一直在回答上面', 'up-kept': '正在讀的位置沒有動',
    'course-held': '跑的時候選中了一段話，結束後', 'held-stood': '途中說的話還在，選中的也在', 'held-folds': '取消選中、下一輪開始時收成一行',
    'course-others': '三步的一輪，和中途補充過的一輪', 'others-few': '步數少時格子後面寫做了什麼', 'others-added': '人補充的話留在原處，前後各一行', 'others-end': '分成兩行時結尾仍寫總數',
    'course-stopped': '被停止的一輪：最後說的話和之後的步驟留著', 'stopped-rows': '最後的話沒有收進去', 'stopped-end': '結尾寫著已停止',
    'course-find': '查找收起來的內容：打開有這個詞的那一段', 'find-opens': '只打開了一段', 'find-marks': '詞被標出來了',
    'course-place': '從搜索結果過來', 'place-opens': '有這個詞的一段開著', 'place-marks': '詞被標出來了',
    'course-ran': '在眼前跑完的一輪', 'ran-not-before': '跑的時候沒有收', 'ran-folded': '結束後收成一行', 'ran-stands': '收之前回答不動；改了的文件出現時只往上讓一次，正好是它的高度', 'ran-end': '仍在最末尾', 'ran-wide': '箭頭和用時對齊下面改動卡的左右兩邊',
    'course-code-find': '查找落在收起的長代碼裡', 'code-opens': '那段代碼展開了', 'code-seen': '詞在看得見的地方', 'code-only': '只打開了它在的那一行',
    'course-back': '往上讀到一半，關了標籤再打開', 'course-back-light': '往上讀到一半，關了標籤再打開：淺色', 'back-stood': '關之前說過的話還各是各的', 'back-there': '回到收著剛才讀的那段話的那一行，在工具欄下面',
    'course-huge': '一輪一千六百步', 'huge-cells': '格子不超過 160 個，失敗的都在', 'huge-facts': '寫著 1600 步', 'course-huge-open': '展開它：四百行', 'huge-soon': '一秒內展開',
    'course-far-find': '四百輪的會話，從末尾查第一輪收起的步驟裡的詞', 'far-undrawn': '那一輪原先沒有畫出來', 'far-opens': '它的那一行打開了', 'far-seen': '詞標出來，在看得見的地方',
    'course-colour-find': '跨著色的詞，連按八次下一處', 'colour-many': '總數一直是 133，每次都往下走', 'colour-whole': '整個詞標成一處', 'colour-seen': '在看得見的地方',
    'course-place-colour': '從搜索結果到第三百輪，詞跨著色', 'place-whole': '整個詞標成一處，在那一輪裡', 'place-seen': '在看得見的地方',
    'course-huge-find': '四百段都有的詞，從第一處按上一處', 'hfind-seen': '到第四百處，詞在看得見的地方', 'hfind-only': '只多打開了那一段', 'hfind-soon': '兩秒之內',
    'course-look-light': '淺色', 'course-look-wide': '寬 1440', 'course-look-english': '英文', 'course-look-wall': '壁紙上', 'course-look-narrow': '寬 480', 'course-look-least': '寬 380，英文', 'look-whole': '這一行沒有橫著溢出',
  },
  async run(walk) {
    setPrefs(PLAIN);
    await sizeTo();
    await read(walk);
    await keeps(walk);
    await found(walk);
    await ran(walk);
    await onTheWay(walk);
    await left(walk, 'course-back');
    setPrefs({ ...PLAIN, theme: 'light' });
    await left(walk, 'course-back-light');
    for (const [name, prefs, width] of LOOKS) {
      setPrefs({ ...PLAIN, ...prefs });
      await sizeTo(width);
      if (prefs.theme === 'wall') await until(() => wallState.get().shown, 5000);
      await at(1);
      line(courses(1)[0])?.click();
      await still();
      await walk.step(`course-look-${name}`, [
        ['look-whole', () => all('.course-line, .course-chapters').every((one) => one.scrollWidth <= one.clientWidth + 1)],
        ['course-aligned', () => inLine(1)],
      ]);
      line(courses(1)[0])?.click();
      await still();
    }
    setPrefs(PLAIN);
    await sizeTo();
    await huge(walk);
    await far(walk);
    await actions.newSession(bridge.selftestProject);
  },
};
