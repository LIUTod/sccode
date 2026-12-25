/**
 * The self-test's part of what is said, by the person and by the model to itself: the person's words are in the
 * conversation from the moment they are sent, once, and do not move as the record takes them in; what the model thinks
 * with nothing shown between is one row, from its first word on.
 */

import { bridge } from '../bridge.ts';
import { actions } from '../store.ts';
import { approveAll, keyIn, pause, present, running, typeIn, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const bubblesOf = (words: string): HTMLElement[] => all('.chat .msg.person').filter((one) => one.querySelector('.said-words')?.textContent?.includes(words) === true);

/** Looks at every frame until told to stop. */
function everyFrame<T>(look: () => T): () => T[] {
  const seen: T[] = [];
  let on = true;
  const next = (): void => {
    if (!on) return;
    seen.push(look());
    requestAnimationFrame(next);
  };
  requestAnimationFrame(next);
  return () => ((on = false), seen);
}

interface Shown {
  readonly at: number;
  readonly count: number;
  /** Where it stands under what comes before it, so that following the conversation does not count. */
  readonly top: number;
  readonly going: boolean;
  readonly entering: boolean;
}
const shownNow = (words: string): Shown => {
  const found = bubblesOf(words);
  const row = found.at(-1);
  const before = row?.closest('[data-entry]')?.previousElementSibling;
  return { at: performance.now(), count: found.length, top: row === undefined ? 0 : row.getBoundingClientRect().top - (before?.getBoundingClientRect().bottom ?? 0), going: row?.querySelector('.on-its-way') != null, entering: row?.classList.contains('enter') === true || row?.closest('.enter') != null };
};
/** A tenth of a second is seen as at once; a computer at its limit gets a little longer. */
const AT_ONCE_MS = 250;

export const walk: AreaWalk = {
  titles: {
    'heard-first': '發出的第一句話馬上在對話裡',
    'heard-at-once': '按下發送後馬上看得見',
    'heard-once': '從看見起一直在，而且只有一份',
    'heard-joins': '運行中補充的話馬上在對話裡，寫明何時加入',
    'heard-says-when': '寫明下一步前加入',
    'heard-joined': '加入以後',
    'heard-landed': '記錄收下以後不再標「下一步前加入」，沒有再進場一次',
    'heard-thinking': '連著的思考：進行中',
    'heard-in-line': '寫在工作的那一行裡，沒有另外一行',
    'heard-one-row': '說話之後只有一行思考',
    'heard-thoughts': '連著的思考：打開',
    'heard-all-thoughts': '一行裡有每一段思考，時間是總共的',
  },
  async run({ step }) {
    await actions.newSession(bridge.selftestProject);
    await until(() => present('.composer textarea, .capsule textarea') && !running(), 5000);
    await pause(300);

    /** What the row of these words did from the press to when it is over. */
    const watched = async (words: string, over: () => boolean): Promise<{ readonly after: number; readonly rows: readonly Shown[] }> => {
      typeIn(words);
      await pause(50);
      const stop = everyFrame(() => shownNow(words));
      const pressed = performance.now();
      keyIn('Enter');
      await until(over, 20_000);
      await pause(300);
      const rows = stop();
      const from = rows.findIndex((one) => one.count > 0);
      const seen = from < 0 ? [] : rows.slice(from);
      return { after: (seen[0]?.at ?? Infinity) - pressed, rows: seen };
    };

    const first = await watched('side: long work', () => present('.stretch'));
    await step('heard-first', [['heard-at-once', () => first.after < AT_ONCE_MS], ['heard-once', () => first.rows.length > 0 && first.rows.every((one) => one.count === 1)]]);

    typeIn('先看登录的重试');
    await pause(50);
    const joining = watched('先看登录的重试', () => bubblesOf('先看登录的重试').some((one) => one.querySelector('.on-its-way') === null));
    // On a slow computer it may have joined by the time this looks: what every frame had counts as well.
    const waiting = (): boolean => all('.msg.person .on-its-way').length === 1;
    const frames = everyFrame(waiting);
    const said = (await Promise.race([until(waiting, 2000), joining.then(() => false)])) || frames().includes(true);
    await step('heard-joins', [['heard-says-when', () => said]]);
    const joined = await joining;
    const landed = joined.rows.findIndex((one) => !one.going);
    await step('heard-joined', [
      ['heard-at-once', () => joined.after < AT_ONCE_MS],
      ['heard-once', () => joined.rows.every((one) => one.count === 1)],
      ['heard-landed', () => landed > 0 && joined.rows.slice(landed).every((one) => !one.going && !one.entering)],
    ]);
    actions.stop();
    await until(() => (approveAll(), !running()), 20_000);

    // Thoughts with only the to-do list between them, which stands over the input and not in the conversation: in the
    // turn's line while they come, and in one row once the words do.
    typeIn('步骤：只有清单');
    await pause(50);
    const before = all('.chat .thought').length;
    const stop = everyFrame(() => all('.chat .thought').length - before);
    keyIn('Enter');
    const thinks = (): boolean => present('.turn-line[data-as="thinking"]');
    await until(thinks, 10_000);
    await until(() => present('.todo, [class*="todo"]'), 10_000);
    await pause(700);
    await until(thinks, 5000);
    await step('heard-thinking', [['heard-in-line', () => all('.chat .thought').length === before && all('.turn-line').length === 1]]);
    await until(() => (approveAll(), !running()), 40_000);
    await pause(500);
    const counts = stop();
    const began = counts.findIndex((n) => n > 0);
    all('.chat .thought').at(-1)?.querySelector<HTMLButtonElement>('.thought-head')?.click();
    await until(() => present('.chat .thought.open .thought-body'), 2000);
    const body = document.querySelector('.chat .thought.open .thought-body')?.textContent ?? '';
    const seconds = Number(/\d+/.exec(document.querySelector('.chat .thought.open .secs')?.textContent ?? '')?.[0] ?? 0);
    await step('heard-thoughts', [
      ['heard-one-row', () => began >= 0 && counts.slice(began).every((n) => n === 1) && all('.chat .thought').length - before === 1],
      ['heard-all-thoughts', () => ['先列出三件事', '把第一项划掉', '还差一条测试', '三件都完成了'].every((part) => body.includes(part)) && seconds >= 3],
    ]);
  },
};
