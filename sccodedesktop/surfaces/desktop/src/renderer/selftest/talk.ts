/** The conversation's walk: the thinking row, a link and its arrow on one line, a key waiting at the row's end, what was approved and how a turn ended in the middle, a new session from an earlier message. */

import { bridge } from '../bridge.ts';
import { goalNow } from '../goalview.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { aligned } from './aligned.ts';
import { approveAll, box, keyIn, pause, present, running, setField, show, sizeTo, typeIn, until, type AreaWalk, type Walk } from './kit.ts';

const all = <E extends HTMLElement>(selector: string): readonly E[] => [...document.querySelectorAll<E>(selector)];
const centre = (element: Element | undefined): number => {
  const at = element?.getBoundingClientRect();
  return at === undefined ? Number.NaN : at.left + at.width / 2;
};
const ground = (selector: string): string => (document.querySelector(selector) === null ? '' : getComputedStyle(document.querySelector(selector)!).backgroundColor);
const ended = async (): Promise<void> => {
  await until(running, 5000);
  await until(() => (approveAll(), !running()), 60_000);
  await pause(1200);
};

/** A picture made here, as a file dragged in would come: `noisy` makes it heavy. */
export async function drawnFile(name: string, width: number, height: number, from: string, to: string): Promise<File> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  const ground = context.createLinearGradient(0, 0, width, height);
  ground.addColorStop(0, from);
  ground.addColorStop(1, to);
  context.fillStyle = ground;
  context.fillRect(0, 0, width, height);
  return new File([await canvas.convertToBlob({ type: 'image/png' })], name, { type: 'image/png' });
}
/** Files over the window, and let go there, as a person drags them in. */
export function drag(kind: 'dragover' | 'drop' | 'dragleave', files: readonly File[] = [], at: Element = document.querySelector('.chat')!): void {
  const carried = new DataTransfer();
  for (const file of files) carried.items.add(file);
  at.dispatchEvent(new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: carried }));
}

/** A row of the input's menu, pressed. */
const row = (name: string): void => all<HTMLButtonElement>('.fn .fn-item').find((one) => one.textContent?.includes(name) === true)?.click();

/** The texts of all there are. */
const words = (selector: string): readonly string[] => all(selector).map((one) => one.textContent ?? '');
/** What goes with the words in the input: quotes, pastes, files. */
const beside = (): readonly string[] => [...words('.capsule .quote-in'), ...words('.capsule .chip.paste'), ...words('.capsule .with-rail [role="listitem"]')];
/** The session's goal is to be changed, from its small window. */
const edit = async (): Promise<void> => {
  if (!present('.pop.goal')) document.querySelector<HTMLButtonElement>('.capsule .pick.goal')?.click();
  await until(() => present('.pop.goal'), 3000);
  [...document.querySelectorAll<HTMLButtonElement>('.pop.goal .btn')].find((one) => one.textContent === '编辑')?.click();
  await until(() => document.querySelector('.chip-fn')?.textContent === '修改目标', 3000);
  await pause(200);
};
const cross = (): void => document.querySelector<HTMLButtonElement>('.chip-fn button')?.click();
const clear = async (): Promise<void> => {
  const next = (): HTMLElement | undefined => all('.capsule .quote-in .icon, .capsule .chip.paste button:last-child, .capsule .with-rail .off')[0];
  for (let one = next(); one !== undefined; one = next()) {
    one.click();
    await pause(50);
  }
};
/** One of everything there is, chosen from the whole list over what is written. */
const list = async (name: string): Promise<void> => {
  document.querySelector<HTMLButtonElement>('.capsule .round.add')?.click();
  await until(() => present('.fn.short'), 3000);
  row('全部功能');
  await until(() => present('.fn.lines .fn-group'), 3000);
  row(name);
};
/** Pressed with the mouse, as the system gives it. */
const pressed = async (one: Element | null | undefined): Promise<void> => {
  one?.scrollIntoView({ block: 'nearest' });
  await pause(100);
  const at = one?.getBoundingClientRect();
  if (at === undefined) return;
  for (const kind of ['mouseMove', 'mouseDown', 'mouseUp'] as const) await bridge.call('browser.selftest-mouse', kind, at.left + at.width / 2, at.top + at.height / 2);
};

/** The page's storage full while words are typed: they stay in the input, which is said once; room again, the notice goes and the draft is written down. */
async function draftUnkept({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  const filler = 'sccode.selftest-full';
  const fill = (): void => {
    let [text, more] = ['', 1 << 23];
    while (more >= 64) {
      try {
        localStorage.setItem(filler, text + 'x'.repeat(more));
        text += 'x'.repeat(more);
      } catch {
        more /= 2;
      }
    }
  };
  const kept = (): string => localStorage.getItem('sccode.drafts') ?? '';
  const said = (): string => document.querySelector('.banner.card')?.textContent ?? '';
  const long = `${'把超时改为可配置，默认 5 秒。'.repeat(12)}第一段`;
  fill();
  typeIn(long);
  const told = await until(() => said() !== '', 3000);
  await step('talk-unkept', [['talk-unkept-said', () => told && said().includes('草稿未能保存：存储空间已满') && said().includes('重新打开 sccode 后不再保留')], ['talk-unkept-there', () => box()?.value === long && !kept().includes('第一段')]]);
  // Closed, it does not come up again with what is typed next.
  actions.closeProblem();
  typeIn(`${long}，第二段`);
  await pause(900);
  const once = said() === '';
  localStorage.removeItem(filler);
  typeIn(`${long}，第三段`);
  const written = await until(() => kept().includes('第三段'), 3000);
  await step('talk-kept-again', [['talk-unkept-once', () => once], ['talk-kept-written', () => written && said() === '']]);
  // Full another time, it is said another time, and goes by itself.
  await sizeTo(380, 760);
  setPrefs({ theme: 'light', language: 'en' });
  fill();
  typeIn(`${long}${long}`);
  const more = await until(() => said() !== '', 3000);
  await pause(400);
  await step('talk-unkept-narrow', [['talk-unkept-more', () => more && /^[^\u4e00-\u9fff]+$/.test(said())], ['talk-unkept-fits', () => document.documentElement.scrollWidth <= innerWidth && document.querySelector('.banner.card')!.scrollWidth <= document.querySelector('.banner.card')!.clientWidth]]);
  localStorage.removeItem(filler);
  typeIn(`${long}，第四段`);
  const gone = await until(() => kept().includes('第四段') && said() === '', 3000);
  setPrefs({ theme: 'dark', language: 'zh' });
  await sizeTo();
  await step('talk-unkept-over', [['talk-unkept-gone', () => gone]]);
  typeIn('');
}

/** A goal written in the input, where the person is asked each time: the line under it says what comes of that, and offers 自动 for this goal alone. */
async function goalAlone({ step }: Walk): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  const mode = (): string | undefined => getState().sessions[getState().active]?.mode;
  const line = (): string => document.querySelector('.goal-line')?.textContent ?? '';
  const auto = (): HTMLButtonElement | null => document.querySelector('.goal-line .switch');
  const go = (): HTMLButtonElement | null => document.querySelector('.capsule .round.go');
  const turns = (): HTMLInputElement | null => document.querySelector('.goal-line .goal-limit input');
  typeIn('/goal look around');
  await pause(200);
  keyIn('Enter');
  await until(() => present('.goal-line'), 3000);
  await step('talk-goal-form', [
    ['talk-goal-mark', () => document.querySelector('.chip-fn')?.textContent === '目标' && box()?.value === 'look around'],
    ['talk-goal-asks', () => line().includes('需要批准时暂停') && auto()?.getAttribute('aria-checked') === 'false'],
    ['talk-goal-ten', () => turns()?.value === '10' && document.querySelectorAll('.goal-line .goal-squares > .on').length === 10],
    ['talk-goal-under', () => Math.abs((document.querySelector('.goal-line')?.getBoundingClientRect().left ?? 0) - (document.querySelector('.capsule .chip-fn')?.getBoundingClientRect().left ?? 9)) <= 4],
    ['talk-in-line', () => aligned('.capsule')],
  ]);
  // The squares and the number say the same; at 0 a part is no limit, and it can begin with none at all.
  const squares = document.querySelector('.goal-line .goal-squares')!.getBoundingClientRect();
  for (const kind of ['mouseMove', 'mouseDown', 'mouseUp'] as const) await bridge.call('browser.selftest-mouse', kind, squares.left + squares.width * 0.24, squares.top + 14);
  await until(() => turns()?.value === '5', 2000);
  await step('talk-goal-squares', [['talk-goal-five', () => turns()?.value === '5' && document.querySelectorAll('.goal-line .goal-squares > .on').length === 5]]);
  setField('.goal-line .goal-limit input', '0');
  await pause(200);
  await step('talk-goal-none', [['talk-goal-says', () => all('.goal-line .goal-free').map((one) => one.textContent).join() === '不限,不限,不限' && go()?.disabled === false], ['talk-in-line', () => aligned('.capsule')]]);
  setField('.goal-line .goal-limit input', '10');
  // Each part is read as a person writes a number; one that cannot be read is marked, and nothing is set with it.
  const parts = (): readonly HTMLInputElement[] => all<HTMLInputElement>('.goal-line .goal-limit input');
  const part = (n: number, value: string): void => setField(`.goal-line .goal-limit:nth-last-child(${String(3 - n)}) input`, value);
  const marks = (): string => parts().map((one) => (one.getAttribute('aria-invalid') === 'true' ? 'x' : '-')).join('');
  const read: boolean[] = [];
  for (const [n, amount] of [[1, '20万'], [1, '200k'], [1, '1.5m'], [1, '200,000'], [2, '1,200'], [0, '1k']] as const) {
    part(n, amount);
    await pause(100);
    read.push(parts()[n]?.value === amount && marks() === '---' && go()?.disabled === false);
    part(n, n === 0 ? '10' : '');
  }
  await pause(100);
  const unread: string[] = [];
  // `m` counts tokens in millions; for turns and minutes it is not read as one.
  for (const [n, typed] of [[0, '3m'], [1, '12e'], [2, '30m']] as const) {
    part(n, typed);
    await pause(100);
    keyIn('Enter');
    await pause(100);
    unread.push(`${marks()} ${String(go()?.disabled)} ${String(line().includes('上限为整数，0 为不限'))} ${String(present('.goal-line'))}`);
    if (n < 2) part(n, n === 0 ? '10' : '');
  }
  await step('talk-goal-unread', [
    ['talk-goal-reads', () => read.every((one) => one)],
    ['talk-goal-marked', () => unread.join('|') === ['x--', '-x-', '--x'].map((one) => `${one} true true true`).join('|')],
    ['talk-in-line', () => aligned('.capsule')],
  ]);
  part(2, '');
  // The arrows go up and down by one, to 0 and not under it.
  const arrow = async (key: 'ArrowUp' | 'ArrowDown'): Promise<string | undefined> => {
    turns()?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
    await pause(100);
    return turns()?.value;
  };
  const stepped = [await arrow('ArrowUp'), await arrow('ArrowUp'), await arrow('ArrowDown')].join();
  part(0, '1');
  await pause(100);
  const least = [await arrow('ArrowDown'), await arrow('ArrowDown')].join();
  part(0, '');
  await pause(100);
  const none = await arrow('ArrowDown');
  part(0, '10');
  part(1, '20万');
  await pause(100);
  await step('talk-goal-read', [['talk-goal-arrows', () => stepped === '11,12,11' && least === '0,0' && none === ''], ['talk-in-line', () => aligned('.capsule')]]);
  // Another language draws the window anew; what is written stays.
  await sizeTo(480);
  setPrefs({ theme: 'light', language: 'en' });
  await pause(400);
  const inside = (): boolean => [...document.querySelectorAll('.goal-line > *, .goal-line .switch')].every((one) => { const at = one.getBoundingClientRect(); return at.left >= 0 && at.right <= innerWidth - 12; });
  /** Each number stands as far from its word as the others. */
  const even = (): boolean => {
    const ends = [document.querySelector('.goal-most'), ...document.querySelectorAll('.goal-limit > span:first-child')].map((one) => one?.getBoundingClientRect().right ?? 0);
    const begins = [...document.querySelectorAll('.goal-limit > input')].map((one) => one.getBoundingClientRect().left);
    const apart = begins.map((left, n) => left - ends[n]!);
    return apart.length === 3 && Math.max(...apart) - Math.min(...apart) <= 0.5;
  };
  await step('talk-goal-english', [['talk-goal-fits', inside], ['talk-goal-even', even], ['talk-goal-mark', () => document.querySelector('.chip-fn')?.textContent === 'Goal' && box()?.value === 'look around'], ['talk-in-line', () => aligned('.capsule')]]);
  await sizeTo(380);
  setPrefs({ theme: 'dark', language: 'zh' });
  await pause(400);
  await step('talk-goal-narrow', [['talk-goal-fits', inside], ['talk-goal-even', even], ['talk-in-line', () => aligned('.capsule')]]);
  await sizeTo();
  // Kept with the session's draft: another in front and back.
  const here = getState().active;
  const beside = getState().tabs.find((id) => id !== here);
  if (beside !== undefined) actions.activate(beside);
  await pause(200);
  actions.activate(here);
  await until(() => present('.goal-line .switch'), 3000);
  auto()?.click();
  setField('.goal-line .goal-limit input', '1');
  await until(() => go()?.disabled === false && auto()?.getAttribute('aria-checked') === 'true', 2000);
  await step('talk-goal-auto', [['talk-goal-on', () => auto()?.getAttribute('aria-checked') === 'true' && line().includes('恢复')], ['talk-goal-kept', () => box()?.value === 'look around']]);
  box()?.focus();
  keyIn('Enter');
  await until(running, 5000);
  const during = mode();
  const asked = await until(() => getState().questions.some((question) => question.session === getState().active && question.kind === 'key') || !running(), 20_000) && running();
  await until(() => !running() && mode() === 'careful', 20_000);
  await pause(300);
  const { budget } = goalNow(getState().sessions[here]) ?? {};
  await step('talk-goal-over', [['talk-goal-limit', () => budget?.tokens === 200_000 && budget.turns === 1], ['talk-goal-ran-auto', () => during === 'ask' && !asked], ['talk-goal-back', () => mode() === 'careful' && /默认/.test(document.querySelector('.pick.mode')?.textContent ?? '')]]);
  const said = [...document.querySelectorAll('.msg.person .bubble')].map((one) => one.textContent);
  document.querySelector<HTMLButtonElement>('.capsule .pick.goal')?.click();
  await until(() => present('.pop.goal .goal-rounds'), 3000);
  await pause(300);
  await step('talk-goal-window', [['talk-goal-said', () => said.length === 1 && said[0]!.includes('look around')], ['talk-goal-rounds', () => document.querySelectorAll('.pop.goal .goal-rounds li').length === 1 && document.querySelectorAll('.pop.goal .goal-squares i').length === 1], ['talk-in-line', () => aligned('.pop.goal')]]);
  // Open while the window grows narrow, it stays in it.
  await sizeTo(380);
  await step('talk-goal-window-narrow', [['talk-goal-in', () => { const its = document.querySelector('.pop.goal')!.getBoundingClientRect(); return its.left >= 0 && its.right <= innerWidth; }], ['talk-in-line', () => aligned('.pop.goal')]]);
  await sizeTo();
  // Changed, it is written in the input, in the place of what stood there, which comes back.
  typeIn('half a sentence');
  [...document.querySelectorAll<HTMLButtonElement>('.pop.goal .btn')].find((one) => one.textContent === '编辑')?.click();
  await until(() => present('.goal-line'), 3000);
  await step('talk-goal-change', [['talk-goal-its', () => box()?.value === 'look around' && document.querySelector('.chip-fn')?.textContent === '修改目标' && turns()?.value === '1']]);
  document.querySelector<HTMLButtonElement>('.chip-fn button')?.click();
  await until(() => !present('.goal-line'), 2000);
  await step('talk-goal-left', [['talk-goal-back-words', () => box()?.value === 'half a sentence' && !present('.chip-fn')]]);
  await goalAside(step);
  typeIn('');
  await actions.goalState('ended');
  // Written while an approval waits, the words are the goal's, not the reason for a no.
  await actions.send('look around');
  await until(() => present('.capsule .ask .cmd'), 10_000);
  typeIn('/goal and once more');
  await pause(200);
  keyIn('Enter');
  await until(() => present('.goal-line'), 3000);
  await step('talk-goal-asked', [['talk-goal-both', () => present('.capsule .ask .cmd') && present('.goal-line') && box()?.value === 'and once more'], ['talk-in-line', () => aligned('.capsule')]]);
  keyIn('Enter');
  await until(() => !present('.goal-line'), 3000);
  await step('talk-goal-kept-apart', [['talk-goal-not-no', () => present('.capsule .ask .cmd') && all('.step-no').length === 0 && box()?.value === '' && document.querySelector('.capsule .ask')?.textContent?.includes('and once more') !== true]]);
  // Ended before it began: the turn at work ends, and no turn of it comes.
  const command = async (words: string): Promise<void> => {
    typeIn(words);
    await pause(200);
    keyIn('Enter');
  };
  const waits = (): boolean => getState().sessions[getState().active]?.goalNext !== undefined;
  const waited = await until(waits, 3000);
  await command('/goal end');
  const gone = await until(() => !waits(), 3000);
  await until(() => (approveAll(), !running()), 20_000);
  await pause(1500);
  await step('talk-goal-not-begun', [['talk-goal-none-ran', () => waited && gone && !running() && !present('.capsule .pick.goal') && !all('.msg.person .bubble').some((one) => one.textContent?.includes('and once more') === true)]]);
  // With no card over them the keys under the words are there: so is the goal, and says when it begins.
  await actions.send('side: slow answer');
  await until(running, 5000);
  await command('/goal and once more');
  await until(() => present('.goal-line'), 3000);
  keyIn('Enter');
  await until(() => present('.capsule .pick.goal'), 3000);
  document.querySelector<HTMLButtonElement>('.capsule .pick.goal')?.click();
  await until(() => present('.pop.goal'), 3000);
  await pause(300);
  const [pill, words] = [document.querySelector('.capsule .pick.goal')?.textContent, document.querySelector('.pop.goal')?.textContent ?? ''];
  await step('talk-goal-soon', [['talk-goal-when', () => pill === '目标 · 本轮结束后开始' && words.includes('and once more') && words.includes('本轮结束后开始')], ['talk-in-line', () => aligned('.pop.goal')]]);
  document.querySelector<HTMLButtonElement>('.pop.goal [data-act="end"]')?.click();
  await until(() => !present('.capsule .pick.goal'), 3000);
  actions.stop();
  await until(() => !running(), 10_000);
  await goalHeld(step);
  await goalElsewhere(step);
}

/** All that stands in the input when a goal is to be changed is set aside whole, with the caret where it was, and comes back whole however that ends. */
async function goalAside(step: Walk['step']): Promise<void> {
  const here = getState().active;
  const other = getState().tabs.find((id) => id !== here) ?? BENCH;
  const stands = (): string => [box()?.value, box()?.selectionStart, box()?.selectionEnd, ...beside(), ...words('.capsule .chip-fn')].join('\n');
  const goal = (): string => goalNow(getState().sessions[here])?.text ?? '';
  /** As it was, a moment after. */
  const same = (was: string): Promise<boolean> => until(() => stands() === was, 1500);
  /** Words with the caret in them, a quote, a long paste, a file. */
  const fill = async (): Promise<string> => {
    await clear();
    typeIn('half a sentence');
    all<HTMLButtonElement>(':is(.answer-acts, .line-acts) button').find((one) => one.textContent === '引用')?.click();
    const pasted = new DataTransfer();
    pasted.setData('text/plain', Array.from({ length: 30 }, (_, n) => `line ${String(n + 1)} of the log`).join('\n'));
    box()?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: pasted, bubbles: true, cancelable: true }));
    drag('drop', [new File(['x'.repeat(86_000)], 'server.log', { type: 'text/plain' })]);
    await until(() => beside().length === 3, 5000);
    await pause(300);
    box()?.setSelectionRange(5, 9);
    return stands();
  };

  // Cells are copied with a picture of them; a picture alone is one.
  await clear();
  const pastes = (text: string): boolean => {
    const cells = new DataTransfer();
    if (text !== '') cells.setData('text/plain', text);
    cells.items.add(new File([new Uint8Array([137, 80, 78, 71])], 'image.png', { type: 'image/png' }));
    return box()?.dispatchEvent(new ClipboardEvent('paste', { clipboardData: cells, bubbles: true, cancelable: true })) === true;
  };
  const asWords = pastes('name\tcount\nA\t3');
  await pause(300);
  const none = beside().length === 0;
  const asPicture = !pastes('');
  await until(() => beside().length === 1, 5000);
  await step('talk-paste-cells', [['talk-paste-words', () => asWords && none], ['talk-paste-picture', () => asPicture && beside().length === 1]]);

  let was = await fill();
  await step('talk-goal-stands', [['talk-goal-three', () => beside().length === 3]]);
  await edit();
  const alone = box()?.value === goal() && beside().length === 0;
  await step('talk-goal-aside', [['talk-goal-alone-in', () => alone], ['talk-in-line', () => aligned('.capsule')]]);
  cross();
  const crossed = await same(was);
  await step('talk-goal-again-whole', [['talk-goal-whole', () => crossed], ['talk-in-line', () => aligned('.capsule')]]);

  was = await fill();
  await edit();
  box()?.setSelectionRange(0, 0);
  keyIn('Backspace');
  const erased = await same(was);
  was = await fill();
  await edit();
  keyIn('Escape');
  const escaped = await same(was);
  was = await fill();
  await edit();
  document.querySelector('.goal-line .goal-limit input')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
  const fromBudget = await same(was);
  // Another tab in front and back, then closed and opened again: the goal is still being changed, and what was set aside is there after it.
  was = await fill();
  await edit();
  typeIn('look around, then the docs');
  actions.activate(other);
  await pause(300);
  const elsewhere = beside().length === 0 && box()?.value !== 'half a sentence';
  actions.activate(here);
  await until(() => getState().active === here && present('.goal-line'), 3000);
  const kept = box()?.value === 'look around, then the docs' && beside().length === 0;
  cross();
  const switched = elsewhere && kept && (await same(was));
  was = await fill();
  await edit();
  actions.close(here);
  await until(() => getState().active !== here, 3000);
  await actions.open(here);
  await until(() => getState().active === here && present('.goal-line'), 5000);
  cross();
  const reopened = await same(was);
  // Asked beside the conversation about an answer: the goal is left as it is, and what was there is there, with the quote.
  await edit();
  all<HTMLButtonElement>(':is(.answer-acts, .line-acts) button').find((one) => one.textContent === '顺便问')?.click();
  const asides = await until(() => box()?.value === 'half a sentence' && beside().length === 4 && document.querySelector('.chip-fn')?.textContent === '顺便问', 1500);
  cross();
  // Another thing chosen from the whole list: until then the goal is still being changed, and after it what was there is there.
  was = await fill();
  await edit();
  await list('定时…');
  const listed = await until(() => document.querySelector('.chip-fn')?.textContent === '定时' && beside().length === 3 && box()?.value === 'half a sentence', 1500);
  cross();
  await step('talk-goal-ways', [['talk-goal-listed', () => listed], ['talk-goal-erased', () => erased], ['talk-goal-escaped', () => escaped], ['talk-goal-from-budget', () => fromBudget], ['talk-goal-switched', () => switched], ['talk-goal-reopened', () => reopened], ['talk-goal-asked-beside', () => asides]]);

  // Not taken by the service: the goal is still being written, and what was written meanwhile is set aside with the rest.
  const { setGoal } = actions;
  let refuse = (): void => undefined;
  Object.assign(actions, { setGoal: () => new Promise<boolean>((done) => (refuse = () => (actions.fail('未能更改目标', 'EIO: i/o error'), done(false)))) });
  was = await fill();
  await edit();
  typeIn('look around, then the docs');
  await pause(100);
  keyIn('Enter');
  const meanwhile = await same(was);
  typeIn('half a sentence, and more');
  await pause(200);
  refuse();
  await until(() => present('.goal-line'), 3000);
  await pause(200);
  const still = box()?.value === 'look around, then the docs' && beside().length === 0 && goal() === 'look around';
  await step('talk-goal-refused', [['talk-goal-still', () => still], ['talk-in-line', () => aligned('.capsule')]]);
  cross();
  await until(() => !present('.goal-line'), 2000);
  const more = box()?.value === 'half a sentence, and more' && beside().length === 3;
  Object.assign(actions, { setGoal });
  actions.fail('', undefined);
  // Taken: only the goal's own words have changed.
  was = await fill();
  await edit();
  typeIn('look around, then the docs');
  await pause(100);
  keyIn('Enter');
  const saved = await same(was);
  await until(() => goal() === 'look around, then the docs', 3000);
  await step('talk-goal-saved', [['talk-goal-meanwhile', () => meanwhile], ['talk-goal-more', () => more], ['talk-goal-whole', () => saved && stands() === was], ['talk-goal-own-words', () => goal() === 'look around, then the docs'], ['talk-in-line', () => aligned('.capsule')]]);
  await actions.goalState('ended');
  await until(() => (approveAll(), !running()), 20_000);
  // Words the window has of its own, sent from there, go alone.
  await list('写项目说明');
  await until(() => running() && words('.msg.person .bubble').some((one) => one.includes('AGENTS.md')), 5000);
  await step('talk-goal-sent-alone', [['talk-goal-whole', () => stands() === was], ['talk-goal-own-sent', () => words('.msg.person .bubble').at(-1)?.startsWith('在项目中编写 AGENTS.md') === true && all('.msg.person').at(-1)?.textContent?.includes('server.log') !== true]]);
  await until(() => (approveAll(), !running()), 30_000);
  await clear();
}

/** While a goal is changed in the input, what comes there from elsewhere waits with the message set aside for it, and changed words that are left are among those said before. */
async function goalElsewhere(step: Walk['step']): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  const here = getState().active;
  const goal = (): string => goalNow(getState().sessions[here])?.text ?? '';
  const quiet = (): Promise<boolean> => until(() => (approveAll(), !running()), 30_000);
  /** Only the goal's own words are in the input. */
  const alone = (words = goal()): boolean => box()?.value === words && beside().length === 0 && document.querySelector('.chip-fn')?.textContent === '修改目标';
  typeIn('/goal look around');
  await pause(200);
  keyIn('Enter');
  await until(() => present('.goal-line'), 3000);
  setField('.goal-line .goal-limit input', '1');
  await pause(200);
  keyIn('Enter');
  await until(running, 5000);
  await quiet();

  // Taken back out of what waits for the turn's end, with its file.
  typeIn('side: slow answer');
  keyIn('Enter');
  await until(running, 5000);
  drag('drop', [new File(['x'.repeat(86_000)], 'server.log', { type: 'text/plain' })]);
  await until(() => beside().length === 1, 5000);
  typeIn('fix the log');
  box()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
  await until(() => present('.queue-row [data-act="back"]') && beside().length === 0, 5000);
  typeIn('half a sentence');
  await edit();
  await pressed(document.querySelector('.queue-row [data-act="back"]'));
  await until(() => !present('.queue-row'), 5000);
  await pause(500);
  const unmixed = alone();
  await step('talk-goal-taken-back', [['talk-goal-its-own', () => unmixed], ['talk-goal-where', () => words('.notices').some((one) => one.includes('已放入原来的输入内容'))], ['talk-in-line', () => aligned('.capsule')]]);
  cross();
  const back = await until(() => box()?.value === 'half a sentence\n\nfix the log' && beside().join() === words('.capsule .with-rail [role="listitem"]').join() && beside().length === 1, 2000);
  await step('talk-goal-back-left', [['talk-goal-with', () => back], ['talk-in-line', () => aligned('.capsule')]]);
  actions.stop();
  await until(() => !running(), 10_000);
  await clear();

  // A message to be said differently, with a quote; then the goal is saved.
  all<HTMLButtonElement>(':is(.answer-acts, .line-acts) button').find((one) => one.textContent === '引用')?.click();
  await until(() => beside().length === 1, 2000);
  typeIn('and the tests too');
  await pause(100);
  keyIn('Enter');
  await until(running, 5000);
  await quiet();
  await pause(500);
  typeIn('half a sentence');
  await edit();
  typeIn('look around, then the docs');
  const acts = '.acts button[aria-haspopup="dialog"]';
  await pressed(all('.msg.person').find((one) => one.textContent?.includes('and the tests too') === true)?.querySelector(acts));
  await until(() => document.querySelector<HTMLButtonElement>('.rewrite .btn.primary')?.disabled === false, 8000);
  await pressed(document.querySelector('.rewrite .btn.primary'));
  await until(() => getState().sessions[here]?.lines.some((line) => line.kind === 'undo') === true, 8000);
  await pause(500);
  const rewritten = alone('look around, then the docs');
  await step('talk-goal-rewrite', [['talk-goal-its-own', () => rewritten], ['talk-in-line', () => aligned('.capsule')]]);
  box()?.focus();
  keyIn('Enter');
  await until(() => goal() !== 'look around', 3000);
  const saved = await until(() => box()?.value === 'half a sentence\n\nand the tests too' && words('.capsule .quote-in').length === 1, 2000);
  await step('talk-goal-rewrite-saved', [['talk-goal-own-words', () => goal() === 'look around, then the docs'], ['talk-goal-with', () => saved]]);
  // Saved, it goes on: held, and its turn stopped.
  await actions.goalState('paused');
  actions.stop();
  await until(() => !running(), 10_000);
  await clear();

  // Written for a question that is over without it; not sent; a quote.
  typeIn('');
  await edit();
  await actions.send('提问：两个');
  await until(() => present('.capsule .q-own textarea'), 10_000);
  setField('.capsule .q-own textarea', 'neither of them');
  await pause(200);
  actions.stop();
  await until(() => getState().questions.length === 0 && !running(), 10_000);
  await pause(300);
  const unasked = alone();
  cross();
  const answer = await until(() => box()?.value === 'neither of them', 2000);
  const { send } = actions;
  let refuse = (): void => undefined;
  Object.assign(actions, { send: () => new Promise<boolean>((done) => (refuse = () => done(false))) });
  typeIn('one more thing');
  await pause(50);
  keyIn('Enter');
  await until(() => box()?.value === '', 2000);
  await edit();
  refuse();
  await pause(300);
  const unsent = alone();
  Object.assign(actions, { send });
  all<HTMLButtonElement>(':is(.answer-acts, .line-acts) button').find((one) => one.textContent === '引用')?.click();
  await pause(300);
  const unquoted = alone();
  cross();
  const more = await until(() => box()?.value === 'one more thing' && beside().length === 1, 2000);
  await step('talk-goal-others', [['talk-goal-question', () => unasked && answer], ['talk-goal-unsent', () => unsent && more], ['talk-goal-quoted', () => unquoted && more], ['talk-in-line', () => aligned('.capsule')]]);
  await clear();

  // Changed and left, each way: the words are there with ↑.
  let n = 0;
  const found = async (leave: () => unknown): Promise<boolean> => {
    await edit();
    const changed = `look around, then ${String((n += 1))}`;
    typeIn(changed);
    await pause(50);
    await leave();
    await pause(200);
    typeIn('');
    await pause(50);
    keyIn('ArrowUp');
    await pause(50);
    const is = box()?.value === changed;
    keyIn('Escape');
    await pause(50);
    cross();
    await pause(50);
    typeIn('');
    return is;
  };
  const ways: readonly (readonly [string, () => unknown])[] = [
    ['talk-goal-crossed', cross],
    ['talk-goal-erased', () => (box()?.setSelectionRange(0, 0), keyIn('Backspace'))],
    ['talk-goal-escaped', () => keyIn('Escape')],
    ['talk-goal-to-remember', () => list('记住…')],
    ['talk-goal-to-aside', () => list('顺便问')],
    ['talk-goal-to-run', () => list('运行命令')],
    ['talk-goal-to-quote', () => all<HTMLButtonElement>(':is(.answer-acts, .line-acts) button').find((one) => one.textContent === '顺便问')?.click()],
  ];
  const again: boolean[] = [];
  for (const [, leave] of ways) {
    again.push(await found(leave));
    await clear();
  }
  await step('talk-goal-again-up', ways.map(([name], at) => [name, () => again[at] === true]));
  // The goal chosen again while it is changed: it is what is there.
  await edit();
  typeIn('look around, then the rest');
  setField('.goal-line .goal-limit input', '3');
  await pause(50);
  await list('目标');
  await pause(200);
  await step('talk-goal-same', [['talk-goal-kept', () => alone('look around, then the rest') && document.querySelector<HTMLInputElement>('.goal-line .goal-limit input')?.value === '3'], ['talk-in-line', () => aligned('.capsule')]]);
  cross();
  await pause(100);
  await clear();
  typeIn('');
  await actions.goalState('ended');
  await quiet();
}

/** A goal at work, held, gone on with and ended in its small window; while it is at work the permission is this goal's alone. */
async function goalHeld(step: Walk['step']): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active]?.mode === 'careful');
  const command = async (words: string): Promise<void> => {
    typeIn(words);
    await pause(200);
    keyIn('Enter');
  };
  // The name alone is enough to begin one; Backspace before the first word takes the mark away.
  await command('/goal');
  await until(() => present('.goal-line'), 3000);
  const hint = document.querySelector('.capsule')?.textContent ?? '';
  const bare = present('.goal-line') && box()?.value === '' && `${hint} ${box()?.placeholder ?? ''}`.includes('要完成的任务') && document.querySelector<HTMLButtonElement>('.capsule .round.go')?.disabled === true;
  keyIn('Backspace');
  await until(() => !present('.goal-line'), 2000);
  await step('talk-goal-bare', [['talk-goal-empty', () => bare], ['talk-goal-taken', () => !present('.goal-line') && !present('.chip-fn')]]);
  await command('/goal look around');
  await until(() => present('.goal-line .switch'), 3000);
  document.querySelector<HTMLButtonElement>('.goal-line .switch')?.click();
  setField('.goal-line .goal-limit input', '5');
  await pause(200);
  box()?.focus();
  // The other key that sends.
  box()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
  const pill = (): HTMLButtonElement | null => document.querySelector('.capsule .pick.goal');
  const only = (): DOMRect | undefined => document.querySelector('.goal-only')?.getBoundingClientRect();
  const mode = (): string => document.querySelector('.pick.mode')?.textContent ?? '';
  const state = (): string => document.querySelector('.pop.goal .goal-state')?.textContent ?? '';
  const press = (words: string): void => [...document.querySelectorAll<HTMLButtonElement>('.pop.goal .btn')].find((one) => one.textContent === words)?.click();
  await until(() => running() && only() !== undefined, 5000);
  pill()?.click();
  await until(() => state() !== '', 3000);
  await step('talk-goal-alone', [
    ['talk-goal-only', () => /自动/.test(mode()) && document.querySelector('.goal-only')?.textContent === '仅本目标'],
    ['talk-goal-apart', () => (pill()?.getBoundingClientRect().left ?? 0) - (only()?.right ?? 0) >= 6 && (only()?.left ?? 0) - (document.querySelector('.pick.mode')?.getBoundingClientRect().right ?? 0) >= -4],
    ['talk-in-line', () => aligned('.capsule')],
  ]);
  press('暂停');
  await until(() => state() === '已暂停', 5000);
  await until(() => !running(), 20_000);
  await pause(1500);
  await step('talk-goal-held', [['talk-goal-rests', () => state() === '已暂停' && !running() && /默认/.test(mode()) && only() === undefined]]);
  press('继续');
  await until(() => running() && state() === '进行中', 10_000);
  await step('talk-goal-goes-on', [['talk-goal-again', () => running() && state() === '进行中' && /自动/.test(mode())]]);
  actions.setPop(undefined);
  await command('/goal end');
  await until(() => !present('.pop.goal') && pill() === null && !running(), 20_000);
  await step('talk-goal-ended', [['talk-goal-no-pill', () => pill() === null && !present('.pop.goal') && /默认/.test(mode())]]);
}

/** What goes with the words and how the input stands at its sizes. */
async function input({ step }: Walk): Promise<void> {
  document.querySelector<HTMLButtonElement>('.capsule .round.add')?.click();
  await until(() => present('.fn.short .fn-item'), 3000);
  await step('talk-plus', [
    ['talk-plus-wide', () => Math.round(document.querySelector('.fn.short')?.getBoundingClientRect().width ?? 0) === 340],
    ['talk-plus-mention', () => /引用文件或会话/.test(all('.fn.short .fn-item')[1]?.textContent ?? '')],
  ]);
  // Everything there is, over words that are typed: they stay, and a command to run is made of them.
  typeIn('ls out');
  row('全部功能');
  await until(() => present('.fn.lines .fn-group'), 3000);
  await step('talk-all-over-words', [['talk-all-listed', () => all('.fn.lines .fn-item').length > 10], ['talk-words-stay', () => box()?.value === 'ls out'], ['talk-in-line', () => aligned('.capsule')]]);
  row('运行命令');
  await pause(200);
  await step('talk-run-of-words', [['talk-words-run', () => box()?.value === '!ls out' && !present('.fn') && present('.recall.own-typed')]]);
  // Words that begin with a slash are words, whatever is chosen over them.
  const sentence = '/login 页面报错，帮我看看';
  const across = async (choose: () => unknown): Promise<boolean> => {
    typeIn(sentence);
    await pause(200);
    await choose();
    await pause(300);
    const [is, chip] = [box()?.value === sentence, document.querySelector<HTMLButtonElement>('.chip-fn button')];
    chip?.click();
    await pause(50);
    typeIn('');
    await pause(50);
    return is;
  };
  const compact = await across(() => list('压缩上下文'));
  const remember = await across(() => list('记住…'));
  const attached = await across(async () => {
    document.querySelector<HTMLButtonElement>('.capsule .round.add')?.click();
    await until(() => present('.fn.short'), 3000);
    row('图片或文件');
  });
  await step('talk-slash-words', [['talk-slash-compact', () => compact], ['talk-slash-remember', () => remember], ['talk-slash-files', () => attached]]);
  typeIn('');
  const files = [await drawnFile('报错截图.png', 640, 420, '#3a4a66', '#1d2433'), await drawnFile('设计稿.png', 2600, 1800, '#e8e2d6', '#b9c4d6'), new File(['x'.repeat(86_000)], 'server.log', { type: 'text/plain' }), new File(['x'.repeat(1_200_000)], '接口说明.pdf', { type: 'application/pdf' })];
  // A drag goes on saying it is there, as the system does while the pointer is over the window.
  const over = setInterval(() => drag('dragover', files), 100);
  await until(() => present('.drop-veil'), 2000);
  await step('talk-drop', [['talk-drop-whole', () => { const veil = document.querySelector('.drop-veil')?.getBoundingClientRect(); return veil !== undefined && veil.width === innerWidth && veil.height === innerHeight; }], ['talk-drop-read', () => /^rgb\(/.test(getComputedStyle(document.querySelector('.drop-box')!).backgroundColor)]]);
  clearInterval(over);
  drag('drop', files);
  await until(() => all('.with-rail [role="listitem"]').length === 4, 5000);
  typeIn('看看截图里的报错，对照日志找原因');
  await step('talk-attached', [
    ['talk-drop-gone', () => !present('.drop-veil')],
    ['talk-attached-four', () => all('.with-picture').length === 2 && all('.with-file').length === 2],
    ['talk-attached-sizes', () => all('.with-file small').map((one) => one.textContent).join(',') === '86 KB,1.2 MB'],
    ['talk-attached-large', () => (document.querySelector('.shrink-note')?.textContent ?? '').startsWith('设计稿.png')],
  ]);
  await sizeTo(480);
  await step('talk-attached-narrow', [['talk-fits', () => fits()]]);
  await sizeTo();
  document.querySelector<HTMLButtonElement>('.with-picture .off')?.click();
  await until(() => all('.with-picture').length === 1, 2000);
  keyIn('Enter');
  await until(() => [...document.querySelectorAll<HTMLImageElement>('.msg.person .picture')].some((one) => one.naturalWidth > 0), 10_000);
  await step('talk-attached-sent', [
    ['talk-rail-gone', () => !present('.with-rail') && box()?.value === ''],
    ['talk-sent-sizes', () => all('.chip.sent small').map((one) => one.textContent).join(',') === '86 KB,1.2 MB'],
    ['talk-sent-smaller', () => [...document.querySelectorAll<HTMLImageElement>('.msg.person .picture')].some((one) => one.naturalWidth === 2000 && one.naturalHeight === 1385)],
  ]);
  await ended();

  // Let go over one session, with another in front before they are read.
  const here = getState().active;
  drag('drop', [await drawnFile('迟到的截图.png', 1800, 1400, '#3a4a66', '#1d2433'), new File(['x'.repeat(400_000)], 'late.log', { type: 'text/plain' })]);
  actions.activate(BENCH);
  await pause(1000);
  const elsewhere = present('.with-rail');
  actions.activate(here);
  await until(() => all('.with-rail [role="listitem"]').length === 2, 3000);
  await step('talk-dropped-late', [
    ['talk-late-not-there', () => !elsewhere],
    ['talk-late-here', () => all('.with-rail [role="listitem"]').length === 2],
  ]);
  while (present('.with-rail .off')) {
    document.querySelector<HTMLButtonElement>('.with-rail .off')?.click();
    await pause(100);
  }

  // The keys reach the input by Tab: it says so. The pointer does not leave a ring.
  document.querySelector<HTMLButtonElement>('.round.add')?.focus();
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }));
  box()?.focus();
  // Off screen the window never has the focus, and the page is told of none.
  if (!document.hasFocus()) box()?.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
  await step('talk-focus-keys', [['talk-ring', () => present('.capsule[data-keys]')]]);
  box()?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }));
  await until(() => !present('.capsule[data-keys]'), 2000);

  const lines = ['把列表接口改成分页：', '1. 默认每页 20 条，上限 100', '2. 返回里加 total 和 hasMore', '3. 旧的调用不带参数时行为不变', '4. 补上测试，覆盖越界和空结果'];
  typeIn(lines.join('\n'));
  await until(() => present('.expand'), 2000);
  await step('talk-lines', [['talk-expand', () => present('.expand')], ['talk-ring-gone', () => !present('.capsule[data-keys]')]]);
  typeIn(Array.from({ length: 14 }, (_, at) => `${String(at + 1)}. 一行说明`).join('\n'));
  await step('talk-lines-many', [['talk-eight-lines', () => box()?.clientHeight === 216 && (box()?.scrollHeight ?? 0) > 216]]);
  document.querySelector<HTMLButtonElement>('.expand')?.click();
  await until(() => present('.text-view textarea'), 2000);
  await step('talk-large', [['talk-large-open', () => document.activeElement === document.querySelector('.text-view textarea')]]);
  document.querySelector<HTMLButtonElement>('.text-view footer .btn.quiet')?.click();
  await until(() => !present('.text-view'), 2000);
  typeIn('');

  // Narrower and narrower: the number alone, the shield alone, the level without its word; + and send stay.
  const shown = (selector: string): boolean => present(selector);
  await sizeTo(570);
  await step('talk-560', [['talk-mode-said', () => all('.pick.mode > span').every((one) => one.getClientRects().length > 0)], ['talk-fits', () => fits()]]);
  await sizeTo(470);
  await step('talk-460', [['talk-mode-shield', () => !shown('.pick.mode > span') && shown('.pick.mode svg')], ['talk-add-send', () => shown('.round.add') && shown('.round.go')], ['talk-fits', () => fits()]]);
  await sizeTo();
}
const fits = (): boolean => document.documentElement.scrollWidth <= innerWidth && all('.capsule *').every((one) => one.closest('.sr-only, .hint') !== null || one.getClientRects().length === 0 || one.getBoundingClientRect().right <= innerWidth);

export const walk: AreaWalk = {
  titles: {
    'talk-goal-english': '寫目標：英文、淺色、480 寬', 'talk-goal-even': '三項的數離各自的字一樣遠', 'talk-goal-fits': '那一行整個在輸入框裡', 'talk-goal-narrow': '寫目標：380 寬', 'talk-in-line': '沒有差一點對齊的',
    'talk-unkept': '頁面的存儲滿了，草稿存不下：說一次', 'talk-unkept-said': '寫明原因和後果', 'talk-unkept-there': '字還在輸入框裡', 'talk-unkept-narrow': '再滿一次：再說一次；窄窗口、淺色、英文', 'talk-unkept-more': '又說了，是英文', 'talk-unkept-fits': '沒有切掉', 'talk-unkept-over': '又有地方了', 'talk-unkept-gone': '提示自己消失', 'talk-kept-again': '又有地方了：存下最後寫的', 'talk-unkept-once': '關掉之後再打字，不再出現', 'talk-kept-written': '存下了',
    'talk-goal-form': '打 `/goal …`：在輸入框裡寫，下面一行是預算', 'talk-goal-mark': '有「目标」的標記，字在輸入框裡', 'talk-goal-asks': '會話是「默认」時：寫明會暫停，開關關著', 'talk-goal-ten': '默認十輪：十格、數字十', 'talk-goal-under': '那一行和標記的左邊對齊', 'talk-goal-squares': '按一格就是幾輪', 'talk-goal-five': '五格、數字五', 'talk-goal-none': '三項都是 0', 'talk-goal-says': '三處寫著「不限」，可以開始', 'talk-goal-auto': '開關打開：說明換成停止後恢復', 'talk-goal-kept': '換個會話再回來，寫的都在',
    'talk-goal-bare': '只打 /goal，再按退格', 'talk-goal-empty': '輸入框寫著要什麼，還不能發送', 'talk-goal-taken': '標記和那一行都沒有了', 'talk-goal-alone': '在做的時候：權限旁邊寫著「仅本目标」', 'talk-goal-only': '自动，只給這個目標', 'talk-goal-apart': '和權限、和牌子都不擠著', 'talk-goal-held': '小窗裡按「暂停」', 'talk-goal-rests': '停下了，權限恢復「默认」', 'talk-goal-goes-on': '按「继续」', 'talk-goal-again': '又在做，權限又是「自动」', 'talk-goal-ended': '打 /goal end', 'talk-goal-no-pill': '牌子和小窗都沒有了',
    'talk-goal-window': '做完一輪：小窗裡有各輪，對話裡有目標的話', 'talk-goal-said': '目標的話是人說的一個氣泡', 'talk-goal-rounds': '一輪一行，一輪一格', 'talk-goal-window-narrow': '開著時窗口變窄', 'talk-goal-in': '小窗整個在窗口裡', 'talk-goal-change': '編輯：在輸入框裡改', 'talk-goal-its': '目標的話和預算', 'talk-goal-left': '放下不改', 'talk-goal-back-words': '原來寫了一半的話回來了', 'talk-goal-asked': '有待批准時寫目標', 'talk-goal-both': '卡片和預算那一行都在', 'talk-goal-kept-apart': '回車是設定目標', 'talk-goal-soon': '有一輪在跑時設的目標：牌子馬上在，小窗說什麼時候開始', 'talk-goal-when': '「本轮结束后开始」，字是剛設的那句', 'talk-goal-not-begun': '開始之前結束它', 'talk-goal-none-ran': '這一輪完了，沒有目標的一輪跟著開始', 'talk-goal-not-no': '那一項仍在等批准，沒有被當成拒絕理由', 'talk-goal-on': '開關開著',
    'talk-goal-unread': '預算裡寫了讀不出的數', 'talk-goal-reads': '20万、200k、1.5m、200,000、1,200、1k 都讀得出', 'talk-goal-marked': '讀不出的那一格標出來（輪數寫 3m、時間寫 30m 也是），寫明原因，發送和回車都不設下', 'talk-goal-read': '預算寫成 20万', 'talk-goal-arrows': '上、下鍵加一減一，到 0 為止，0 就是不限；沒寫數時按下鍵還是空的', 'talk-goal-limit': '設下的正是寫的：一輪、二十萬 token',
    'talk-paste-cells': '粘貼表格裡複製的格子，再粘貼一張圖片', 'talk-paste-words': '格子按文字粘貼，不成圖片', 'talk-paste-picture': '圖片是附件',
    'talk-goal-stands': '輸入框裡有話、引用、粘貼、文件', 'talk-goal-three': '引用、粘貼、文件各一', 'talk-goal-aside': '這時改目標', 'talk-goal-alone-in': '輸入框裡只有目標的話', 'talk-goal-again-whole': '按標記的「×」', 'talk-goal-whole': '原來的話、光標、引用、粘貼、文件都在，沒有多沒有少',
    'talk-goal-ways': '放下不改的其他辦法，之後都和原來一樣', 'talk-goal-erased': '最前面按退格', 'talk-goal-escaped': '按 Esc', 'talk-goal-from-budget': '在預算的格裡按 Esc', 'talk-goal-switched': '換個標籤再回來，還在改；放下後都在', 'talk-goal-reopened': '關了標籤再打開，還在改；放下後都在', 'talk-goal-asked-beside': '改的時候對一段回答「顺便问」：原來的都在，多一段引用',
    'talk-goal-refused': '服務沒有接受改的目標', 'talk-goal-still': '改的話還在輸入框裡，目標沒變', 'talk-goal-saved': '改好了', 'talk-goal-meanwhile': '按下保存，還沒回答時：原來的已經回來', 'talk-goal-more': '沒接受的那次，等的時候接著寫的也在', 'talk-goal-own-words': '目標只有它自己的話',
    'talk-goal-over': '目標停止後，權限恢復為「默认」', 'talk-goal-ran-auto': '在做的時候是「自动」，沒有請求批准', 'talk-goal-back': '輸入框下寫著「默认」',
    'talk-all-over-words': '寫了話再打開「全部功能」', 'talk-all-listed': '全部的行都在', 'talk-words-stay': '寫的話還在', 'talk-run-of-words': '選「运行命令」', 'talk-words-run': '寫的話成了要運行的命令',
    'talk-goal-listed': '改的時候從「全部功能」選「定时」：原來的都在', 'talk-goal-sent-alone': '從「全部功能」選「写项目说明」', 'talk-goal-own-sent': '發出去的只有那一句',
    'talk-goal-taken-back': '改目標時，用鼠標把排著的一條撤回', 'talk-goal-its-own': '輸入框裡還是只有目標的話', 'talk-goal-where': '寫明放到了哪裡', 'talk-goal-back-left': '放下不改', 'talk-goal-with': '原來的話後面接著放回的話，帶的東西都在',
    'talk-goal-rewrite': '改目標時，用鼠標把說過的一條改寫', 'talk-goal-rewrite-saved': '然後保存目標', 'talk-goal-others': '改目標時從別處來的其他幾種，放下後都在', 'talk-goal-question': '沒答完的問題裡寫的字', 'talk-goal-unsent': '沒送出去的話', 'talk-goal-quoted': '引用的一段回答',
    'talk-goal-again-up': '目標改了一半就離開：按 ↑ 找得回改過的話', 'talk-goal-crossed': '按標記的「×」', 'talk-goal-to-remember': '選「记住」', 'talk-goal-to-aside': '選「顺便问」', 'talk-goal-to-run': '選「运行命令」', 'talk-goal-to-quote': '對一段回答「顺便问」', 'talk-goal-same': '改的時候再選「目标」：還是改到一半的樣子',
    'talk-slash-words': '以斜線開頭的一句話，從「+」裡選了別的：話還在', 'talk-slash-compact': '全部功能裡選「压缩上下文」', 'talk-slash-remember': '全部功能裡選「记住」', 'talk-slash-files': '選「图片或文件」',
    'talk-plus': '「+」的菜單', 'talk-plus-wide': '寬 340', 'talk-plus-mention': '第二項是引用文件或會話',
    'talk-drop': '拖着文件經過窗口：整窗蓋一層', 'talk-drop-whole': '蓋住整個窗口', 'talk-drop-read': '提示有自己的實底，底下的字不透上來', 'talk-drop-gone': '鬆開後那一層沒了',
    'talk-attached': '附件：圖片 56 方的縮略圖，文件是寫明類型和大小的卡片，大圖寫明會縮小', 'talk-attached-four': '兩張圖、兩張卡', 'talk-attached-sizes': '類型和大小', 'talk-attached-large': '寫明哪一張較大',
    'talk-attached-narrow': '附件：480 寬', 'talk-fits': '沒有東西出界', 'talk-attached-sent': '發出去：圖片在氣泡裡，發的是縮小過的', 'talk-rail-gone': '附件條和字都空了', 'talk-sent-smaller': '長邊 2000', 'talk-sent-sizes': '文件寫名字和大小',
    'talk-dropped-late': '文件拖進一個會話，還沒讀完就換到工作台，再回來', 'talk-late-not-there': '工作台的輸入框裡沒有', 'talk-late-here': '兩個都在原來的會話裡',
    'talk-focus-keys': '用鍵盤走到輸入框：外面一圈強調色', 'talk-ring': '有一圈', 'talk-ring-gone': '鼠標點進去沒有',
    'talk-lines': '多行：右上角可以展開', 'talk-expand': '展開的按鈕', 'talk-lines-many': '十四行：最高八行，在裡面滾', 'talk-eight-lines': '停在八行高', 'talk-large': '展開成大的編輯框', 'talk-large-open': '焦點在裡面',
    'talk-560': '卡寬 560：權限的名字和檔位都在', 'talk-mode-said': '權限兩個詞都在', 'talk-460': '卡寬小於 460：權限只留盾牌', 'talk-mode-shield': '只有盾牌和箭頭', 'talk-add-send': '加號和發送還在',
    'talk-waiting': '等批准的一步：橙點和「待批准」在行的右端', 'talk-wait-right': '在行的右端', 'talk-wait-still': '橙點不動',
    'talk-thinking': '步驟之後思考：寫在工作行裡，右邊是秒數', 'talk-thinking-row': '同一行，不另起一行', 'talk-thinking-time': '秒數在右端', 'talk-stop-said': '空的輸入框寫明連按兩次 Esc 停止，沒有被截掉', 'talk-stop-large': '停止鍵的方塊 12 見方，在正中', 'talk-thought': '只有一步的一輪：思考在那一步的行裡', 'talk-thought-row': '打開看得到，行高 36',
    'talk-link': '外鏈：箭頭跟着字，句號跟着箭頭', 'talk-link-line': '箭頭不單獨佔一行', 'talk-bubble': '氣泡四角一樣圓',
    'talk-end': '一輪的收尾', 'talk-end-left': '和正文左對齊', 'talk-end-took': '寫著用時', 'talk-receipt': '本會話批准的，寫在那一步的末尾', 'talk-receipt-said': '寫著已批准 · 本会话', 'talk-receipt-line': '和命令同一行，不另起一行',
    'talk-rewrite-left': '改寫：撤銷還沒完成就去了別的標籤', 'talk-rewrite-others': '別的標籤的輸入框沒有多出文字', 'talk-rewrite-own': '文字在它自己的輸入框裡',
    'talk-acts': '說過的話下面：四個操作，都帶圖標', 'talk-acts-four': '复制、改写、从这里另开、回到这一轮之前',
    'talk-forked': '从这里另开：新標籤帶着此前的對話，這條內容在輸入框', 'talk-fork-tab': '多了一個標籤', 'talk-forked-twice': '同一條再另开一次：兩個同名的標籤', 'talk-fork-times': '寫着時間', 'talk-fork-apart': '時間沒有被截掉', 'talk-fork-named': '標籤是原會話的名字，寫着另開',  'talk-fork-words': '內容在輸入框裡', 'talk-fork-carries': '帶着此前的對話，不帶這一條',
  },
  async run(walk) {
    const { step } = walk;
    await actions.newSession(bridge.selftestProject);
    await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
    await actions.send('look around');
    await ended();
    await actions.send('self-test: every kind of answer');
    await until(() => getState().questions.some((question) => question.session === getState().active && question.kind === 'key'), 10_000);
    const row = (): DOMRect | undefined => document.querySelector('.stretch-line:has(.step-wait)')?.getBoundingClientRect();
    await step('talk-waiting', [
      ['talk-wait-right', () => (row()?.right ?? 0) - (document.querySelector('.step-wait')?.getBoundingClientRect().right ?? -99) < 16],
      ['talk-wait-still', () => present('.step-wait .dot') && getComputedStyle(document.querySelector('.step-wait .dot')!, '::after').display === 'none'],
    ]);
    // A yes that is kept leaves a line of its own.
    for (const question of getState().questions) if (question.session === getState().active && question.kind === 'key') actions.giveAnswer(question.question, true, 'session');
    await until(() => /\d/.test([...document.querySelectorAll('.turn-line[data-as="thinking"] .step-time')].at(-1)?.textContent ?? ''), 10_000);
    // Looked at as it is seen: on a slow computer the thinking is over by the time its picture is taken.
    const inRow = present('.turn-line[data-as="thinking"] .object') && !present('.thought');
    const atEnd = (document.querySelector('.turn-line .stretch-line')?.getBoundingClientRect().right ?? 0) - (document.querySelector('.turn-clock .step-time')?.getBoundingClientRect().right ?? -99) < 16;
    const hint = document.querySelector<HTMLElement>('.capsule .hint');
    const stopSaid = hint !== null && hint.getClientRects().length > 0 && [...hint.querySelectorAll('kbd')].at(-1)?.textContent === 'Esc' && hint.scrollWidth <= hint.clientWidth;
    const stop = document.querySelector('.round.stop');
    // It comes in growing; a hidden window may not have drawn that yet.
    for (const one of stop?.getAnimations({ subtree: true }) ?? []) if (one.effect?.getComputedTiming().endTime !== Infinity) one.finish();
    const [round, square] = [stop?.getBoundingClientRect(), stop?.querySelector('svg rect')?.getBoundingClientRect()];
    const stopMiddle = round !== undefined && square !== undefined && Math.abs(round.left + round.width / 2 - square.left - square.width / 2) < 0.6 && Math.abs(round.top + round.height / 2 - square.top - square.height / 2) < 0.6 && square.width >= 11 && square.width <= 13;
    await step('talk-thinking', [['talk-thinking-row', () => inRow], ['talk-thinking-time', () => atEnd], ['talk-stop-said', () => stopSaid], ['talk-stop-large', () => stopMiddle]]);
    await ended();
    // Of a turn of one step, what was thought is in the line of that step.
    const its = [...document.querySelectorAll<HTMLElement>('.msg.work .stretch-line')].at(-1);
    its?.click();
    await pause(400);
    show('.stretch.open');
    await step('talk-thought', [['talk-thought-row', () => present('.stretch.open .thinks') && all('.msg.work .stretch-line').every((one) => one.clientHeight === 36)]]);
    its?.click();
    await pause(300);
    show('.msg.agent a.outward');
    await step('talk-link', [
      ['talk-link-line', () => all('.msg.agent a.outward').every((link) => getComputedStyle(link).display === 'inline' && ([...link.getClientRects()].at(-1)?.width ?? 0) > 18)],
      ['talk-bubble', () => new Set(['borderTopLeftRadius', 'borderTopRightRadius', 'borderBottomLeftRadius', 'borderBottomRightRadius'].map((corner) => (document.querySelector('.bubble') === null ? corner : getComputedStyle(document.querySelector('.bubble')!)[corner as 'borderTopLeftRadius']))).size === 1],
    ]);
    const col = (): number => centre(document.querySelector('.col') ?? undefined);
    const last = (): HTMLElement | undefined => all('.msg.ended .foot-line').at(-1);
    last()?.scrollIntoView({ block: 'center' });
    await step('talk-end', [
      ['talk-end-left', () => Math.abs((last()?.firstElementChild?.getBoundingClientRect().left ?? 0) - (document.querySelector('.msg.agent .md')?.getBoundingClientRect().left ?? -9)) < 1.5],
      ['talk-end-took', () => /^用时 \d+ (?:秒|分)/.test(last()?.textContent ?? '')],
    ]);
    show('.step-yes');
    await step('talk-receipt', [
      ['talk-receipt-said', () => all('.step-yes').some((one) => one.textContent === '已批准 · 本会话')],
      ['talk-receipt-line', () => [...document.querySelectorAll('.step-yes')].every((one) => one.closest('.step-row')?.querySelector('.object') !== null)],
    ]);
    const said = all('.msg.person').at(-1);
    said?.scrollIntoView({ block: 'center' });
    said?.querySelector<HTMLButtonElement>('.acts button')?.focus();
    await step('talk-acts', [['talk-acts-four', () => (said?.querySelectorAll('.acts > button').length ?? 0) === 4 && [...(said?.querySelectorAll('.acts > button') ?? [])].every((button) => button.querySelector('svg') !== null)]]);
    const tabs = getState().tabs.length;
    const from = getState().active;
    const named = document.querySelector('.tab.on .name')?.textContent ?? '';
    said?.querySelector<HTMLButtonElement>('[data-act="fork"]')?.click();
    await until(() => getState().tabs.length === tabs + 1 && (box()?.value ?? '') !== '', 5000);
    await step('talk-forked', [
      ['talk-fork-tab', () => getState().tabs.length === tabs + 1],
      ['talk-fork-named', () => named !== '' && document.querySelector('.tab.on .name')?.textContent === named && /^另开(?: |$)/.test(document.querySelector('.tab.on .beside')?.textContent ?? '')],
      ['talk-fork-words', () => box()?.value === 'self-test: every kind of answer'],
      ['talk-fork-carries', () => all('.msg.person').some((one) => one.textContent?.includes('look around') === true) && !all('.msg.person').some((one) => one.textContent?.includes('every kind') === true)],
    ]);
    // Another of the same message: two of one name and one kind, told apart by the time, which is read whole.
    const { active } = getState();
    await actions.open(from);
    await until(() => getState().active === from, 3000);
    const again = all('.msg.person').find((one) => one.textContent?.includes('every kind') === true);
    again?.querySelector<HTMLButtonElement>('[data-act="fork"]')?.click();
    await until(() => getState().tabs.length === tabs + 2 && (box()?.value ?? '') !== '', 5000);
    // As narrow as tabs get, with many open.
    const list = document.querySelector<HTMLElement>('.tab-list')!;
    list.style.maxWidth = '320px';
    document.querySelector('.tab.on')?.scrollIntoView({ inline: 'nearest' });
    await pause(300);
    await step('talk-forked-twice', [
      ['talk-fork-times', () => /^另开 \d\d:\d\d(?::\d\d| · \d+)?$/.test(document.querySelector('.tab.on .beside')?.textContent ?? '')],
      ['talk-fork-apart', () => { const mark = document.querySelector('.tab.on .beside'); return mark !== null && mark.scrollWidth <= mark.clientWidth; }],
    ]);
    list.style.maxWidth = '';
    await actions.open(active);
    await until(() => getState().active === active, 3000);
    typeIn('');
    await pause(100);
    // Words taken back while another tab is gone to: they are its own session's.
    actions.activate(from);
    await pause(300);
    all('.msg.person').find((one) => one.textContent?.includes('every kind') === true)?.querySelector<HTMLButtonElement>('.acts button[aria-haspopup="dialog"]')?.click();
    await until(() => document.querySelector<HTMLButtonElement>('.rewrite .btn.primary')?.disabled === false, 8000);
    document.querySelector<HTMLButtonElement>('.rewrite .btn.primary')?.click();
    actions.activate(active);
    const undone = await until(() => getState().sessions[from]?.lines.some((line) => line.kind === 'undo') === true, 8000);
    await pause(500);
    const others = box()?.value;
    actions.activate(from);
    await pause(300);
    await step('talk-rewrite-left', [
      ['talk-rewrite-others', () => undone && others === ''],
      ['talk-rewrite-own', () => box()?.value === 'self-test: every kind of answer'],
    ]);
    typeIn('');
    await actions.open(active);
    await until(() => getState().active === active, 3000);
    typeIn('');
    await input(walk);
    await draftUnkept(walk);
    await goalAlone(walk);
  },
};
