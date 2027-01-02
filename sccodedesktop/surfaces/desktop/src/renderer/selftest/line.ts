/**
 * The line of a turn under way (`turnline.tsx`), from the words sent to the last word of the answer: one element in one
 * place, right under the person's words, whatever it says, and kept at the top of the view when a long answer takes it out; what it says in each state; and at rest, nothing of it left. Asked for by name it is walked
 * in every look; in the whole walk in two that are far apart.
 */

import { bridge } from '../bridge.ts';
import { goes } from '../giving.ts';
import { setPrefs, type Prefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { daylight, painted, hang } from './hang.ts';
import { chat, pause, running, sizeTo, until, type AreaWalk, type Walk, middleOf, stands } from './kit.ts';

const line = (): HTMLElement | null => document.querySelector<HTMLElement>('.chat .turn-line');
const says = (): string => line()?.querySelector('.turn-words .step-verb')?.textContent ?? '';
const as = (what: string): boolean => line()?.dataset['as'] === what;
const timed = (): boolean => /\d/.test(line()?.querySelector('.turn-clock')?.textContent ?? '');

interface Look {
  readonly name: string;
  readonly prefs: Partial<Prefs>;
  readonly width?: number;
}
const PLAIN: Partial<Prefs> = { theme: 'dark', language: 'zh' };
const LOOKS: readonly Look[] = [
  { name: 'dark', prefs: {} },
  { name: 'light-en', prefs: { theme: 'light', language: 'en' }, width: 480 },
  { name: 'light', prefs: { theme: 'light' } },
  { name: 'wall', prefs: { theme: 'wall', back: painted('dusk') } },
  { name: 'wall-light', prefs: { theme: 'wall' } },
  { name: 'narrow', prefs: {}, width: 400 },
];

/** A picture with the light at its middle: where it is as a picture is taken is by chance. */
async function pictured(name: string): Promise<void> {
  const lights = (line()?.getAnimations({ subtree: true }) ?? []).filter((one) => /^light-/.test((one as CSSAnimation).animationName));
  for (const one of lights) {
    one.pause();
    one.currentTime = Number(one.effect?.getComputedTiming().duration ?? 0) * 0.36;
  }
  await bridge.selftestShot(name);
  for (const one of lights) one.play();
}

/** The states in the order the turn goes through them, and when each is there to be seen. */
const STATES: readonly (readonly [string, () => boolean])[] = [
  ['waiting', () => as('waiting') && says() !== ''],
  ['thinking', () => as('thinking') && timed()],
  ['writing', () => as('writing') && timed()],
  ['parallel', () => as('running') && (line()?.querySelectorAll('.step-verb').length ?? 0) > 0 && getState().sessions[getState().active]!.lines.filter((one) => one.kind === 'result').length > 8],
  ['handed', () => as('waiting') && timed()],
  ['running', () => as('running') && (line()?.querySelector('.prints')?.textContent ?? '').includes('case 3')],
  ['retrying', () => as('retrying') && timed()],
  ['away', () => as('retrying') && timed() && /\d\d:\d\d/.test(line()?.querySelector('.turn-words .step-word')?.textContent ?? '')],
  ['answering', () => as('answering') && timed()],
];

async function through(walk: Walk, { name, prefs, width }: Look): Promise<void> {
  setPrefs({ ...PLAIN, ...prefs });
  await sizeTo(width);
  if (prefs.theme === 'wall') await hang(prefs.back ?? (await daylight()));
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  // More than the window holds, so that the view follows its end from the first moment.
  await actions.send('load: answer 2 9000');
  await until(running, 5000);
  await until(() => !running(), 20_000);
  await pause(400);

  /** Every element the line was, how far under the person's words it stood, and how many lines there were at once. */
  const were = new Set<HTMLElement>();
  const stood = new Map<number, string>();
  let [most, over, watching] = [0, true, true];
  const watch = (): void => {
    if (!watching) return;
    const one = line();
    if (one !== null) {
      were.add(one.querySelector<HTMLElement>('.stretch-line')!);
      most = Math.max(most, document.querySelectorAll('.chat .turn-line').length);
      const row = one.closest<HTMLElement>('.msg')!;
      const rows = [...document.querySelectorAll<HTMLElement>('.chat .msg')];
      const asked = rows.findLast((its) => its.classList.contains('person'));
      if (asked !== undefined && row.getAnimations().length === 0 && asked.getAnimations().length === 0) {
        const under = row.offsetTop - asked.offsetTop - asked.offsetHeight;
        if (!stood.has(under)) stood.set(under, `${one.dataset['as'] ?? ''} at ${String(Math.round(performance.now() - from))} ms`);
        over &&= rows.indexOf(row) === rows.indexOf(asked) + 1;
      }
    }
    requestAnimationFrame(watch);
  };
  await actions.send('步骤：每种状态');
  const from = performance.now();
  watch();
  const seen: string[] = [];
  /** How high the empty input is, measured again while the turn runs: what stands in its place then is the longest there is. */
  let input = 0;
  for (const [state, there] of STATES) {
    if (!(await until(there, 12_000))) continue;
    seen.push(state);
    if (state === 'thinking') {
      const words = document.querySelector<HTMLTextAreaElement>('.composer .field-words textarea');
      words?.dispatchEvent(new InputEvent('input', { bubbles: true }));
      input = words?.offsetHeight ?? 0;
    }
    // Come in, as every new row does.
    await until(() => line()?.closest('.msg')?.getAnimations().length === 0, 1000);
    // Other words roll in: the ones before them are gone.
    await until(() => line()?.querySelector('.rolls-was') === null, 400);
    await pictured(`line-${name}-${state}`);
  }
  await until(() => !running(), 20_000);
  watching = false;
  await pause(700);
  // One that follows the person's own scrolling does not move by itself.
  const moving = (chat()?.getAnimations({ subtree: true }) ?? []).filter((one) => one.playState === 'running' && one.timeline === document.timeline).map((one) => `${(one as CSSAnimation).animationName ?? (one as CSSTransition).transitionProperty} on ${((one.effect as KeyframeEffect).target as Element).className}`);
  await walk.step(`line-${name}`, [
    ['line-every-state', () => seen.length === STATES.length || (console.warn(`line: seen only ${seen.join(', ')}`), false)],
    ['line-one', () => (were.size === 1 && most === 1) || (console.warn(`line: ${String(were.size)} elements, ${String(most)} at once`), false)],
    ['line-input', () => input === 52 || (console.warn(`line: the empty input is ${String(input)} high`), false)],
    ['line-one-place', () => (stood.size > 0 && Math.max(...stood.keys()) - Math.min(...stood.keys()) <= 1) || (console.warn(`line: it stood under the words by ${[...stood].map(([under, then]) => `${String(under)} (${then})`).join(', then ')}`), false)],
    ['line-over', () => over],
    ['line-gone', () => (line() === null && moving.length === 0) || (console.warn(`line: ${line() === null ? '' : 'still there; '}${moving.join(', ')}`), false)],
  ]);
}

/** What of the turn under way stands in the conversation: how tall it is, how much was said in it, how many lines tell of its steps, which rows it has, and each of them in words. */
function shape(): { readonly high: number; readonly said: number; readonly bars: number; readonly keys: string; readonly rows: string } | undefined {
  const rows = [...document.querySelectorAll<HTMLElement>('.chat .msg')];
  const from = rows.findLastIndex((one) => one.classList.contains('person'));
  const last = rows.at(-1);
  if (from < 0 || last === undefined) return undefined;
  const its = rows.slice(from + 1);
  const words = its.filter((one) => one.classList.contains('agent'));
  return {
    high: last.offsetTop + last.offsetHeight - rows[from]!.offsetTop,
    // Words that begin count from the frame their place is there, before the first letter.
    said: words.reduce((sum, one) => sum + 1 + (one.querySelector('.md')?.textContent ?? '').length, 0),
    bars: its.reduce((sum, one) => sum + [...one.querySelectorAll('.stretch, .thought')].filter((bar) => bar.parentElement!.closest('.stretch, .thought') === null).length, 0),
    keys: its.map((one) => one.dataset['entry']).join(' '),
    rows: rows.slice(from).map((one) => `${one.className.replace('msg ', '')} ${String(one.offsetTop - rows[from]!.offsetTop)}+${String(one.offsetHeight)} "${(one.textContent ?? '').slice(0, 24)}"`).join(' | '),
  };
}

/**
 * A turn of some commands, short steps and words between them, watched in every frame: how often what stands in the
 * conversation got taller or shorter with no word more said, and how many lines told of its steps at once. Once it is
 * over what was said on the way goes into its line and what it changed comes, together: its rows are others once, not twice.
 */
async function steady(walk: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  await actions.send('load: answer 2 9000');
  await until(running, 5000);
  await until(() => !running(), 20_000);
  await pause(400);
  const ends = (): number => getState().sessions[getState().active]!.lines.filter((one) => one.kind === 'turn-end').length;
  const before = ends();
  await actions.send('步骤：一次检查');
  await until(() => line() !== null, 5000);
  await pause(400);
  let [jumps, puts, bars, last, watching] = [0, 0, 0, -Infinity, true];
  /** When the turn was last seen under way; and each jump as it was: when, from what to what. */
  let ran = performance.now();
  const told: string[] = [];
  const begun = performance.now();
  let was = shape();
  /** What was said in it, a letter for each row: on the way (`a`) or the newest (`n`); each other such row of letters there was. */
  const inks: string[] = [];
  const watch = (): void => {
    if (!watching) return;
    const now = shape();
    const ink = [...document.querySelectorAll<HTMLElement>('.chat .msg.person')].at(-1)?.parentElement;
    const rows = [...(ink?.children ?? [])];
    const said = rows.slice(rows.findLastIndex((one) => one.classList.contains('person')) + 1).filter((one) => one.querySelector(':scope > * > .md, :scope > .md, .reply') !== null && !one.classList.contains('work'));
    const letters = said.map((one) => (one.classList.contains('along') ? 'a' : 'n')).join('');
    if (letters !== '' && letters !== inks.at(-1)) inks.push(letters);
    if (now !== undefined && was !== undefined) {
      const put = ends() > before && now.keys !== was.keys;
      if (put) puts += 1;
      const jumped = !put && now.high !== was.high && now.said === was.said;
      if (jumped) {
        // What opens or shuts over some frames is one.
        if (performance.now() - last > 120) jumps += 1;
        last = performance.now();
      }
      if (put || jumped)
        told.push(`${String(Math.round(performance.now() - begun))} ms, ${String(was.high)} to ${String(now.high)}: ${was.rows} >> ${now.rows}`);
      bars = Math.max(bars, now.bars);
    }
    was = now;
    if (running()) ran = performance.now();
    if (performance.now() - ran < 1500) requestAnimationFrame(watch);
    else watching = false;
  };
  watch();
  const over = (): number => getState().sessions[getState().active]!.lines.filter((one) => one.kind === 'result').length;
  const from = over();
  await until(() => over() === from + 1, 20_000);
  await until(() => as('running'), 10_000);
  await pause(2700);
  await bridge.selftestShot('line-steady-command');
  await until(() => over() === from + 2, 10_000);
  await pause(120);
  await bridge.selftestShot('line-steady-failed');
  // On the page with no ground of its own, its glyph where the words begin.
  const edges = [line()!.querySelector('.slot')!, [...document.querySelectorAll('.chat .msg.agent .md')].at(-1)!].map((one) => one.getBoundingClientRect().left);
  const ground = [line()!, line()!.closest('.msg')!, line()!.querySelector('.stretch-line')!, line()!.querySelector('.turn-lit')!].map((one) => getComputedStyle(one).backgroundColor);
  await until(() => over() === from + 5, 20_000);
  await pause(2200);
  await bridge.selftestShot('line-steady-last');
  await until(() => !watching, 30_000);
  await walk.step('line-steady', [
    ['line-no-jump', () => jumps === 0 || (console.warn(`line: jumped ${String(jumps)} times; ${told.join('; ')}`), false)],
    ['line-put-once', () => puts === 1 || (console.warn(`line: ${String(puts)} times other rows once it was over; ${told.join('; ')}`), false)],
    // Over, those on the way go into the line.
    ['line-newest', () => inks.join() === 'n,an,aan,n' || (console.warn(`line: what was said was ${inks.join()}`), false)],
    ['line-on-page', () => (Math.abs(edges[0]! - edges[1]!) < 1 && ground.every((one) => one === 'rgba(0, 0, 0, 0)')) || (console.warn(`line: it begins at ${edges.join(', the words at ')}; its grounds ${ground.join(' ')}`), false)],
    ['line-one-bar', () => bars === 1 || (console.warn(`line: ${String(bars)} lines at once`), false)],
  ]);
}

/** How much of the answer has come. */
const written = (): number => (getState().sessions[getState().active]?.live ?? '').length;
/** A line of an answer. */
const LINE = 23;
/**
 * The view follows words that come fast, and the person turns the wheel by one small notch, a real one, given to the
 * window: that is enough to let go, and what is read then stays where it is while the answer goes on. Back at the end the
 * view follows again; so twenty times, each at another moment between two lines.
 */
async function wheel(walk: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  await actions.send('load: answer 60 900');
  const more = async (by: number): Promise<boolean> => {
    const from = written();
    return until(() => written() >= from + by, 10_000);
  };
  await more(2500);
  // The answer is longer than the view: the line is kept at its top, over the words, what is written in it as wide as they are.
  const kept = (): HTMLElement | null => document.querySelector<HTMLElement>('.line-pin .turn-line');
  await until(() => kept() !== null, 5000);
  const [pin, col] = [kept()?.getBoundingClientRect(), document.querySelector('.chat .col')!.getBoundingClientRect()];
  await walk.step('line-pinned', [
    ['pin-there', () => kept()?.dataset['as'] === 'answering'],
    ['pin-place', () => pin !== undefined && Math.abs(pin.left + 8 - col.left) < 1 && Math.abs(pin.right - 8 - col.right) < 1 && pin.top >= document.querySelector('.tools')!.getBoundingClientRect().bottom],
  ]);
  const free = (): boolean => document.querySelector('.to-latest') !== null;
  // The page gives way to a column at its edge: the line goes along from where it stood, no further.
  const level = middleOf('.line-pin');
  const along = await stands(() => middleOf('.line-pin') - level, () => goes(document.querySelector<HTMLElement>('.line-pin')!, [20, 0]), 300);
  // Gone up, and back at the end by hand while the answer goes on: what came meanwhile does not come up once more.
  await bridge.call('browser.selftest-mouse', 'wheel', col.left + col.width / 2, chat()!.getBoundingClientRect().top + 160, 400);
  await until(free, 1000);
  await more(1200);
  // By how much more the end is away than has come since.
  let long = 0;
  const thrown = await stands(() => long - chat()!.clientHeight - chat()!.scrollTop, () => {
    chat()!.scrollTop = chat()!.scrollHeight;
    long = chat()!.scrollHeight;
  }, 900);
  const returned = !free();
  await walk.step('line-back', [
    ['line-pin-along', () => Math.max(...along.map(Math.abs)) <= 21 || (console.warn(`line: the pinned line went ${Math.max(...along.map(Math.abs)).toFixed(0)} px aside`), false)],
    ['line-back-there', () => returned],
    ['line-back-still', () => Math.max(...thrown) < LINE || (console.warn(`line: thrown up by ${Math.max(...thrown).toFixed(0)} px once back at the end`), false)],
  ]);
  let [followed, letGo, up, stayed, grew] = [0, 0, 0, 0, 0];
  /** By how much what is read was moved up again, each time it was. */
  const down: number[] = [];
  const NOTCHES = 20;
  for (let n = 0; n < NOTCHES; n += 1) {
    if (!free()) followed += 1;
    const box = chat()!.getBoundingClientRect();
    /** What the end was as the turn of the wheel came: the view is never after it. Until then it follows, however long that takes. */
    let end = Infinity;
    const inSight = (): HTMLElement => [...document.querySelectorAll<HTMLElement>('.chat .msg.agent .md > *')].find((one) => one.getBoundingClientRect().top > box.top + 40)!;
    // From the turn of the wheel on nothing puts the view further down, not by a pixel and not for a frame. Told by where
    // what is read stands: how far the view is scrolled changes too when rows over it are drawn as tall as they are.
    let looking = true;
    const heard = (): void => {
      end = chat()!.scrollHeight - chat()!.clientHeight;
      let one = inSight();
      let last = one.getBoundingClientRect().top;
      const look = (): void => {
        if (!looking) return;
        if (!one.isConnected) [one, last] = [inSight(), -Infinity];
        const top = one.getBoundingClientRect().top;
        if (top < last - 0.5) down.push(Math.round((last - top) * 10) / 10);
        last = top;
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    };
    window.addEventListener('wheel', heard, { capture: true, once: true });
    await bridge.call('browser.selftest-mouse', 'wheel', box.left + box.width / 2, box.top + 160, 12);
    if (await until(free, 500)) letGo += 1;
    // The browser moves the view by a notch over some frames.
    await pause(300);
    if (end < Infinity && chat()!.scrollTop < end + LINE) up += 1;
    const read = inSight();
    const [top, tall] = [read.getBoundingClientRect().top, chat()!.scrollHeight];
    await more(500);
    if (Math.abs(read.getBoundingClientRect().top - top) <= 0.5 && free()) stayed += 1;
    if (chat()!.scrollHeight > tall + LINE) grew += 1;
    if (n === NOTCHES - 1) await bridge.selftestShot('words-wheel-away');
    looking = false;
    document.querySelector<HTMLElement>('.to-latest')?.click();
    await until(() => !free(), 2000);
    await more(400 + (n % 9) * 13);
  }
  await walk.step('words-wheel', [
    ['wheel-let-go', () => (followed === NOTCHES && letGo === NOTCHES && up === NOTCHES) || (console.warn(`wheel: followed ${String(followed)}, let go ${String(letGo)}, went up ${String(up)} times of ${String(NOTCHES)}`), false)],
    ['wheel-at-once', () => down.length === 0 || (console.warn(`wheel: put down again by ${down.join(', ')} px`), false)],
    ['wheel-stays', () => (stayed === NOTCHES && grew === NOTCHES) || (console.warn(`wheel: stayed ${String(stayed)}, grew ${String(grew)} times of ${String(NOTCHES)}`), false)],
    ['wheel-follows', () => !free()],
  ]);
  await actions.stop();
  await until(() => !running(), 5000);
  await walk.step('line-pin-gone', [['pin-gone', () => kept() === null]]);
  // After steps there is something to open.
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().sessions[getState().active] !== undefined && document.querySelector('.chat .msg.agent') === null);
  await actions.choose('mode', 'trust');
  await actions.send('load: steps 60 900');
  await until(() => kept() !== null, 15_000);
  kept()?.querySelector<HTMLElement>('.stretch-line')?.click();
  await until(() => kept() === null && line()?.querySelector('[aria-expanded="true"]') != null, 3000);
  await pause(300);
  const [stood, view] = [line()?.getBoundingClientRect(), chat()!.getBoundingClientRect()];
  const opened = kept() === null && line()?.querySelector('[aria-expanded="true"]') != null && stood !== undefined && stood.top > view.top && stood.bottom < view.bottom;
  await walk.step('line-pin-open', [['pin-goes', () => opened]]);
  await actions.stop();
  await until(() => !running(), 5000);
  // Opened while many steps are made, the line shows the newest of them, not the first ones; gone back through, it stays there.
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().sessions[getState().active] !== undefined && document.querySelector('.chat .msg.agent') === null);
  await actions.choose('mode', 'trust');
  await actions.send('load: work 90');
  await until(() => kept() !== null && getState().sessions[getState().active]!.lines.filter((one) => one.kind === 'result').length > 14, 40_000);
  kept()?.querySelector<HTMLElement>('.stretch-line')?.click();
  const steps = (): HTMLElement | null => document.querySelector<HTMLElement>('.chat .steps-box');
  const rows = (): readonly HTMLElement[] => [...(steps()?.querySelectorAll<HTMLElement>('ol > .step') ?? [])];
  const under = (): number => (steps() === null ? Infinity : steps()!.scrollHeight - steps()!.scrollTop - steps()!.clientHeight);
  const seen = (row: HTMLElement | undefined): boolean => {
    const [its, box] = [row?.getBoundingClientRect(), steps()?.getBoundingClientRect()];
    return its !== undefined && box !== undefined && its.top >= box.top - 1 && its.bottom <= box.bottom + 1;
  };
  const come = async (n: number): Promise<boolean> => {
    const before = rows().length;
    // It glides to where it will stand.
    return (await until(() => rows().length >= before + n, 12_000)) && (await pause(400), true);
  };
  /** How far under what is seen the newest is, frame by frame over a while: words come all along, and it glides after them. */
  const trail = async (ms: number): Promise<readonly number[]> => {
    const frames: number[] = [];
    for (const end = performance.now() + ms; performance.now() < end; await new Promise(requestAnimationFrame)) frames.push(Math.round(under()));
    return frames;
  };
  await until(() => steps() !== null && steps()!.scrollHeight > steps()!.clientHeight + 56, 5000);
  await pause(400);
  const [tall, newest] = [steps()?.offsetHeight ?? 0, under() <= 1 && seen(rows().at(-1)) && !seen(rows()[0])];
  const went = await come(2);
  // Never more than the one row that comes, and there again each time.
  const row = rows().at(-1)?.offsetHeight ?? 0;
  const behind = await trail(2000);
  await walk.step('line-steps-newest', [
    ['steps-at-newest', () => newest || (console.warn(`steps: ${String(under())} px under, ${String(rows().length)} rows`), false)],
    ['steps-keep-newest', () => (went && Math.max(...behind) <= row + 2 && behind.filter((one) => one <= 1).length > behind.length / 3) || (console.warn(`steps: a row is ${String(row)} px; behind by ${behind.join(' ')}`), false)],
    ['steps-as-tall', () => steps()?.offsetHeight === tall],
  ]);
  // A step opened by hand stays where it was pressed, with its own height added, while others come; closed, they are followed again.
  const pressed = rows().at(-3);
  const at = pressed?.getBoundingClientRect().top ?? 0;
  const moved = (): number => Math.round(Math.abs((pressed?.getBoundingClientRect().top ?? Infinity) - at) * 10) / 10;
  pressed?.querySelector<HTMLElement>('.step-line')?.click();
  await pause(500);
  const [by, its] = [moved(), (steps()?.offsetHeight ?? 0) - tall - (pressed?.querySelector<HTMLElement>('.step-fold')?.offsetHeight ?? Infinity)];
  const still = (await come(1)) && moved() <= 1;
  await bridge.selftestShot('line-steps-opened');
  pressed?.querySelector<HTMLElement>('.step-line')?.click();
  await pause(500);
  const closed = moved();
  steps()?.scrollTo({ top: steps()!.scrollHeight, behavior: 'instant' });
  const again = (await come(1)) && (await until(() => under() <= 1, 1000));
  const spot = steps()?.getBoundingClientRect();
  if (spot !== undefined) await bridge.call('browser.selftest-mouse', 'wheel', spot.left + 80, spot.top + 80, 120);
  await pause(300);
  const [back, held] = [steps()?.scrollTop ?? 0, under()];
  const stays = (await come(2)) && Math.abs((steps()?.scrollTop ?? 0) - back) <= 1 && under() > held + 28;
  await walk.step('line-steps-back', [
    ['steps-opened-in-place', () => (by <= 1 && Math.abs(its) <= 1 && still && closed <= 1) || (console.warn(`steps: opened moved it ${String(by)} px, room ${String(its)} px off, still ${String(still)}, closed moved it ${String(closed)} px`), false)],
    ['steps-followed-again', () => again],
    ['steps-gone-back', () => (held > 28 && stays) || (console.warn(`steps: gone back ${String(held)} px, stays ${String(stays)}`), false)],
  ]);
  // The turn over, another line takes the place of this one: what was read is still there.
  const first = (): string | undefined => rows().find((row) => row.getBoundingClientRect().bottom > steps()!.getBoundingClientRect().top + 2)?.dataset['step'];
  const read = first();
  await actions.stop();
  await until(() => !running() && document.querySelector('.chat .course .steps-box') !== null, 5000);
  await pause(300);
  await walk.step('line-steps-left', [['steps-left-there', () => (read !== undefined && first() === read) || (console.warn(`steps: read ${String(read)}, now ${String(first())}, in a line that is over ${String(document.querySelector('.chat .course .steps-box') !== null)}`), false)]]);
}

const FRAME_MS = 1000 / 60;
/** One step of many is over, taken in frame by frame: what moves in the line is set to where it is at each. */
async function strip(name: string): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  await actions.send('步骤：并行停顿');
  const over = (): number => getState().sessions[getState().active]!.lines.filter((one) => one.kind === 'result').length;
  await until(() => over() === 11, 10_000);
  await pause(700);
  const rolls = (): boolean => (line()?.getAnimations({ subtree: true }) ?? []).some((one) => (one as CSSAnimation).animationName === 'rolls-in');
  await until(() => over() === 12 && rolls(), 5000);
  const all = line()!.getAnimations({ subtree: true }).filter((one) => one.playState === 'running');
  for (const one of all) one.pause();
  const begun = all.map((one) => (Number(one.effect?.getComputedTiming().iterations) === Infinity ? Number(one.currentTime) : 0));
  for (let n = 0; n <= 14; n += 1) {
    for (const [at, one] of all.entries()) one.currentTime = begun[at]! + n * FRAME_MS;
    await bridge.selftestShot(`strip-${name}-${String(n).padStart(2, '0')}`);
  }
  for (const one of all) one.play();
  await actions.stop();
  await until(() => !running(), 5000);
}

export const walk: AreaWalk = {
  titles: {
    'line-dark': '工作的那一行：一輪走完', 'line-light-en': '淺色、英文、寬 480', 'line-light': '淺色', 'line-wall': '壁紙上', 'line-wall-light': '壁紙上，淺色', 'line-narrow': '寬 400',
    'line-every-state': '等待、思考、編寫、並行、交回結果、運行、重試、連不上、回答都出現過', 'line-one': '從頭到尾是同一個元素，只有一行', 'line-one-place': '一直緊挨在你的話下面，沒有挪過', 'line-over': '從頭到尾在回答上面', 'line-input': '輸入框空著時只有一行高，不隨占位的字變', 'line-gone': '這一輪結束後它不在了，對話裡沒有動的東西',
    'line-steady': '幾個命令、一步失敗、中間說兩次話的一輪，每一幀都看', 'line-no-jump': '沒有多出話來時，對話的高度一次也沒變', 'line-put-once': '結束後中間說的話收進那一行、改了的文件出現，是同一次', 'line-one-bar': '講步驟的行同時只有一條', 'line-newest': '說過的話裡只有最新一句是正文的深淺，前面的是灰的；從它的第一個字起就這樣', 'line-on-page': '沒有底色，圖標和字的左邊對齊',
    'line-pinned': '回答長過一屏，那一行留在頁頂', 'pin-there': '在，寫着正在回答', 'pin-place': '和字一樣寬，在工具行下面', 'line-pin-gone': '停下以後', 'line-back': '往上看一會兒，自己滾回底部', 'line-pin-along': '旁邊的細欄來去時，頁頂那一條只跟著挪，不跳開', 'line-back-there': '接著跟著往下走', 'line-back-still': '回到底部後接著往下寫，畫面不會彈上去', 'line-pin-open': '有步驟的一輪，按頂上那一條', 'pin-goes': '按它：回到它站的地方，打開', 'pin-gone': '頁頂的那一條沒有了',
    'line-steps-newest': '跑了很多步時打開那一行', 'steps-at-newest': '停在最新一步，看得到它，看不到第一步', 'steps-keep-newest': '新的步驟來了跟著走', 'steps-as-tall': '高度不變',
    'line-steps-back': '點開一步、往上回看', 'steps-opened-in-place': '按下的那一行不動，這塊加高的正是展開的那段；新步驟來了也不動，合上也不動', 'steps-followed-again': '回到底部後又跟著走', 'steps-gone-back': '往上滾以後，新步驟來了也停在看的地方',
    'line-steps-left': '一輪停下以後', 'steps-left-there': '正在看的那一步還在原處',
    'words-wheel': '字正快速出來時，真的滾輪往上滾一小格', 'wheel-let-go': '一小格就停止跟隨，畫面在往上', 'wheel-at-once': '從滾動那一刻起，畫面沒有再往下過一幀', 'wheel-stays': '回答繼續寫，讀的那一段不動', 'wheel-follows': '回到最末尾後又跟著走',
  },
  async run(walk) {
    const byName = bridge.selftestAreas.includes('line');
    setPrefs(PLAIN);
    await sizeTo();
    await steady(walk);
    for (const look of byName ? LOOKS : LOOKS.slice(0, 2)) {
      await through(walk, look);
      if (look.name === 'dark') await wheel(walk);
      if (byName && ['dark', 'light'].includes(look.name)) await strip(look.name);
    }
    setPrefs(PLAIN);
    await sizeTo();
  },
};
