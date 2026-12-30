/**
 * What moves on the lines to the members, in their conversation and on the workbench: each thing that happens once, and
 * nothing where nothing does. It is counted where it is done: the lines that grow, what a light has come to, the frames
 * of the canvas it runs on, and its colours.
 */

import { bench } from '../bench.ts';
import { waitingRows } from '../benchrows.ts';
import { bridge } from '../bridge.ts';
import { reducedMotion } from '../motion.ts';
import { getPrefs, setPrefs } from '../prefs.ts';
import { staged } from '../staged.ts';
import { actions, BENCH, getState, questionsIn } from '../store.ts';
import { aligned } from './aligned.ts';
import { hang, painted } from './hang.ts';
import { chat, endAll, pause, present, running, sizeTo, until, type AreaWalk } from './kit.ts';

const all = (selector: string): HTMLElement[] => [...document.querySelectorAll<HTMLElement>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const NAMES = ['页面', '接口', '测试'];
/** To each as it is given its task, and for each of its steps. */
const LIT: Readonly<Record<string, number>> = { 页面: 3, 接口: 4, 测试: 4 };
/** Of the canvas: only as wide as the lines are. */
const WIDEST = 64;

interface Moves {
  /** Whose line grew. */
  readonly grown: string[];
  /** Whose row a light has come to; LEAD: it came back; HEAD: from a session to sccode. */
  readonly lit: string[];
  /** The colours of the lights, as a canvas writes them; `outer`: of what is drawn on the lines from sccode to its sessions. */
  readonly inks: Set<string>;
  readonly outer: Set<string>;
  /** The frames drawn, and how wide the widest was. */
  frames: number;
  wide: number;
}
const [LEAD, HEAD] = ['lead', 'head'];
const none = (): Moves => ({ grown: [], lit: [], inks: new Set(), outer: new Set(), frames: 0, wide: 0 });
let now = none();
/** What has moved since it was last asked. */
const moved = (): Moves => {
  const was = now;
  now = none();
  return was;
};
const quiet = ({ grown, lit, frames }: Moves): boolean => grown.length + lit.length + frames === 0;
/** From here on it is counted; until it is told to stop. */
function counting(): () => void {
  const { animate } = Element.prototype;
  const { clearRect, stroke } = CanvasRenderingContext2D.prototype;
  Element.prototype.animate = function (this: HTMLElement, frames, how) {
    const own = typeof how === 'object' ? how : {};
    if (own.pseudoElement === '::before' && this.matches('.limb')) now.grown.push(this.dataset['member'] ?? '');
    if (this.matches('.limb-glow, .st-glow')) {
      const its = this.closest<HTMLElement>('.limb, .st-mate');
      if (its !== null) now.lit.push(its.dataset['member'] ?? its.querySelector('b')?.textContent ?? '');
      // The session's own sign is lit from the side by the light that comes to it, from below by one that comes back.
      else if (this.style.getPropertyValue('--gy') === '100%' && this.closest('.crew-head, .st-card, .st-lead') !== null) now.lit.push(this.closest('.st-lead') === null ? LEAD : HEAD);
    }
    return animate.call(this, frames, how);
  };
  CanvasRenderingContext2D.prototype.clearRect = function (this: CanvasRenderingContext2D, x, y, w, h) {
    if (this.canvas.matches('.crew-ink, .st-ink')) [now.frames, now.wide] = [now.frames + 1, Math.max(now.wide, w)];
    clearRect.call(this, x, y, w, h);
  };
  // The lines are drawn as paths; what is drawn piece by piece is a light.
  CanvasRenderingContext2D.prototype.stroke = function (this: CanvasRenderingContext2D, ...path: [] | [Path2D]) {
    if (path.length === 0 && this.canvas.matches('.crew-ink, .st-ink, .st-in > canvas')) now[this.canvas.matches('.crew-ink, .st-ink') ? 'inks' : 'outer'].add(String(this.strokeStyle));
    stroke.call(this, ...(path as [Path2D]));
  };
  return () => {
    Element.prototype.animate = animate;
    Object.assign(CanvasRenderingContext2D.prototype, { clearRect, stroke });
  };
}
const times = (list: readonly string[], name: string): number => list.filter((one) => one === name).length;
/** Said of each by name where it is not as it should be. */
const once = (what: string, list: readonly string[], due: Readonly<Record<string, number>>): boolean => {
  const off = Object.entries(due).filter(([name, n]) => times(list, name) !== n);
  if (off.length > 0) console.warn(`${what}: ${off.map(([name, n]) => `${name} ${String(times(list, name))}, not ${String(n)}`).join('; ')}`);
  return off.length === 0;
};

/** By how much the colours of a light are off the accent, wherever there is enough of it to say. */
function offColour(canvas: HTMLCanvasElement): number {
  const probe = Object.assign(document.createElement('canvas'), { width: canvas.width, height: canvas.height });
  const pen = probe.getContext('2d', { willReadFrequently: true })!;
  pen.fillStyle = getComputedStyle(canvas).textDecorationColor;
  pen.fillRect(0, 0, 1, 1);
  const accent = pen.getImageData(0, 0, 1, 1).data;
  pen.clearRect(0, 0, 1, 1);
  pen.drawImage(canvas, 0, 0);
  const { data } = pen.getImageData(0, 0, probe.width, probe.height);
  let most = 0;
  for (let at = 0; at < data.length; at += 4) if (data[at + 3]! >= 24) for (let n = 0; n < 3; n += 1) most = Math.max(most, Math.abs(data[at + n]! - accent[n]!));
  return most;
}

/** A colour of the page as a canvas writes it. */
function inkOf(token: string): string {
  const its = document.body.appendChild(Object.assign(document.createElement('i'), { style: `color: var(${token})` }));
  const pen = document.createElement('canvas').getContext('2d')!;
  pen.fillStyle = getComputedStyle(its).color;
  its.remove();
  return String(pen.fillStyle);
}
/** The line of each member as the page draws it: its own piece, and the piece of the trunk that goes on under it. */
const piecesOf = (): readonly { readonly name: string; readonly own: string; readonly down?: string }[] =>
  all('.crew .limb').map((limb) => ({
    name: limb.dataset['member'] ?? '',
    own: getComputedStyle(limb, '::before').borderBottomColor,
    ...(limb.nextElementSibling === null ? {} : { down: getComputedStyle(limb, '::after').borderLeftColor }),
  }));
/** How strong the trunk is seen from under the head to the bend to the last member, point by point down the window: the least held against the most. */
async function evenly(): Promise<number> {
  const [head, last] = [document.querySelector('.crew-head'), all('.crew .limb').at(-1)].map((one) => one!.getBoundingClientRect());
  const [x, y, w, h] = [Math.round(head!.left) + 9, Math.round(head!.bottom), 8, Math.round(last!.top + 6 - head!.bottom)];
  const points = (await bridge.call('settings.points', x, y, w, h)) as Uint8Array;
  const scale = Math.sqrt(points.length / 4 / (w * h));
  const [wide, tall] = [Math.round(w * scale), Math.round(h * scale)];
  const seen = Array.from({ length: tall }, (_, row) => {
    const at = (column: number, channel: number): number => points[(row * wide + column) * 4 + channel]!;
    return Math.max(...Array.from({ length: wide }, (__, column) => [0, 1, 2].reduce((sum, channel) => sum + Math.abs(at(column, channel) - at(0, channel)), 0)));
  });
  // A light on its way stands out of most of it, which is as the middle of all is.
  const [least, most] = [Math.min(...seen), seen.toSorted((a, b) => a - b)[Math.floor(seen.length / 2)]!];
  console.warn(`the trunk: ${String(least)} at the least, ${String(most)} for most of it, of 765 off the ground beside it`);
  return least / most;
}

const limbOf = (name: string): HTMLElement | null => document.querySelector(`.limb[data-member="${name}"]`);
const stateOf = (name: string): string | undefined => limbOf(name)?.dataset['state'];
/** What it measures, frame by frame, as long as `holds`: each number that is not the one before it. */
function following(measured: () => number | undefined, holds: () => boolean): readonly number[] {
  const been: number[] = [];
  const look = (): void => {
    if (!holds()) return;
    const its = measured();
    if (its !== undefined && Math.round(its) !== been.at(-1)) been.push(Math.round(its));
    requestAnimationFrame(look);
  };
  look();
  return been;
}
/** Where the last of them stands under their head. */
const lastStands = (): number | undefined => {
  const [crew, last] = [document.querySelector('.crew'), limbOf('测试')];
  return crew === null || last === null ? undefined : last.getBoundingClientRect().top - crew.getBoundingClientRect().top;
};
const firm = (what: string, been: readonly number[], fits: (at: number, before: number) => boolean): boolean => {
  const ok = been.length > 0 && been.every((at, n) => n === 0 || fits(at, been[n - 1]!));
  if (!ok) console.warn(`it moved, ${what}: ${been.join(' ')}`);
  return ok;
};
const mateOf = (name: string): HTMLElement | undefined => all('.st-mate').find((one) => one.querySelector('b')?.textContent === name);
const endedAt = (name: string): Promise<boolean> => until(() => stateOf(name) === 'done' || mateOf(name)?.dataset['state'] === 'done', 30_000);

type Ends = 'done' | 'failed' | 'waiting' | 'stopped';
/** The members that go on in the background after their turn is over, as each ends in its own way: `stateOf` says how one stands where they are looked at. */
async function asEach(session: string, stands: (name: string) => string | undefined): Promise<Readonly<Record<Ends | 'last', Moves>>> {
  /** What moved as they came to that, and until it is over. */
  const comes = async (state: Ends, ...names: readonly string[]): Promise<Moves> => {
    moved();
    if (!(await until(() => names.every((name) => stands(name) === state), 30_000))) console.warn(`not ${state}: ${names.map((name) => `${name} ${String(stands(name))}`).join(', ')}`);
    await pause(1100);
    return moved();
  };
  const done = await comes('done', '文档', '核对');
  const failed = await comes('failed', '依赖');
  const waiting = await comes('waiting', '发布');
  // There is no session in front on the workbench (`approveAll`).
  for (const one of questionsIn(getState(), session)) if (one.kind === 'key') actions.giveAnswer(one.question, true);
  const last = await comes('done', '发布');
  moved();
  const builds = getState().members[session]?.members.find((one) => one.name === '构建');
  if (builds !== undefined) await actions.stop(builds.session);
  // The last of them: they are there until its light is back, and go into the line of their turn then.
  if (!(await until(() => stands('构建') === 'stopped', 1500))) console.warn('the last of them was gone at once');
  await pause(500);
  return { done, failed, waiting, last, stopped: moved() };
}
/** Whether there was a light in this colour, `alone`: in no other, and it came back so many times. */
const came = (what: string, { lit, inks }: Pick<Moves, 'lit' | 'inks'>, token: string, due: number, alone = true, to = LEAD): boolean => {
  const ink = inkOf(token);
  const ok = inks.has(ink) && (!alone || inks.size === 1) && times(lit, to) === due;
  if (!ok) console.warn(`${what}: ${[...inks].join(', ') || 'no light'}, not ${ink}; back ${String(times(lit, to))} times, not ${String(due)}`);
  return ok;
};
/** What is asked of those lights, in the conversation and on the workbench alike; there what waits for the person takes the place of the members, and the light goes from the session to sccode. */
const endChecks = (its: Readonly<Record<Ends | 'last', Moves>>, bench = false): readonly (readonly [string, () => boolean])[] => [
  ['lights-done', () => came('two done at once', its.done, '--accent-mark', 2)],
  ['lights-failed', () => came('failed', its.failed, '--bad-mark', 1)],
  ['lights-waiting', () => (bench ? came('waiting', { ...its.waiting, inks: its.waiting.outer }, '--wait-mark', 1, false, HEAD) : came('waiting', its.waiting, '--wait-mark', 1, false))],
  ['lights-went-on', () => came('done after it was approved', its.last, '--accent-mark', 1)],
  ['lights-stopped', () => came('the last, stopped', its.stopped, '--fg', 0)],
];

export const walk: AreaWalk = {
  titles: {
    'limbs-ends-run': '轉到後台、主會話那一輪結束以後，深色壁紙：五個成員都在做', 'lights-one-colour': '每一段線同一個顏色', 'lights-even': '從上到下一樣深，沒有斷', 'lights-rests': '主會話那一輪已經結束',
    'limbs-ends': '在後台各自結束', 'lights-done': '兩個同時做完：各有一道強調色的光回來', 'lights-failed': '失敗：一道失敗色的光', 'lights-waiting': '等人：一道琥珀色的光', 'lights-went-on': '批准以後做完：強調色', 'lights-stopped': '停止：一道不亮的光，主會話不亮', 'lights-amber': '等人時，從主會話到它整條是琥珀色，它下面在做的仍是強調色', 'lights-folds': '最後一道光回來以後，成員收進那一輪的一行', 'lights-again': '再打開這個會話，不重播',
    'limbs-ends-turn': '主會話還在等成員時按停止', 'turn-stopped': '光不亮，主會話也不亮',
    'limbs-ends-bench': '工作台：成員在後台各自結束',
    'still-colours': '線的顏色照樣跟狀態變',
    'limbs-given': '對話：派出三個成員', 'given-grown': '線長到每個成員，各一次', 'given-one-by-one': '一個接一個，不是同時', 'given-colour': '光從頭到尾是強調色，沒有灰暈',
    'limbs-steps': '每做一步，光沿線走一次', 'steps-lit': '派出一次、每一步一次，不多不少', 'steps-back': '做完的那個，光回到主會話一次', 'steps-small': '每幀重畫的只有線那一窄條', 'steps-firm': '步驟開始時，下面的成員只往下移，不跳回去', 'steps-fold': '做完時步驟收起、回答出現：那一行只變矮，不先變高',
    'limbs-rest': '都在思考，沒有事發生', 'rest-none': '一幀都不畫',
    'limbs-again': '切走再切回、收起再展開、滾出去再回來', 'again-none': '都不重播', 'again-away': '滾出去時它不在頁面上', 'again-there': '回來時三個成員都在', 'again-firm': '再打開時每一行一開始就在它的位置上',
    'limbs-over': '三個都做完', 'over-back': '每個做完，光各回來一次', 'over-rest': '線安靜下來', 'limbs-aligned': '沒有差一點點沒對上的',
    'limbs-bench': '工作台：只有一個會話，成員直接列在它下面', 'bench-rows': '三個成員各一行：在做什麼、多久了', 'bench-title': '長標題不壓到右邊的 token', 'bench-own': '它自己開着，沒有點過',
    'limbs-bench-over': '工作台：都做完', 'bench-lit': '派出一次、每一步一次', 'bench-back': '做完各回來一次', 'bench-done': '做完的留在原位：綠點、用時',
    'limbs-bench-again': '收起再展開那一行，離開再回來', 'bench-none': '不重播',
    'limbs-still': '減少動態：對話裡派出、做完', 'still-moves': '沒有線在長，沒有光', 'still-states': '每個成員的狀態都在', 'limbs-still-bench': '減少動態：工作台', 'still-bench': '沒有光，沒有淡入，每行的狀態都在',
  },
  async run({ step }) {
    const { theme } = getPrefs();
    const begin = async (text: string, mode: 'ask' | 'trust' = 'trust'): Promise<string> => {
      await actions.newSession(bridge.selftestProject);
      await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
      await actions.choose('mode', mode);
      if (text !== '') await actions.send(text);
      return getState().active;
    };
    const stop = counting();
    // On a computer that asks for less movement, as those of the CI do, nothing would move: that is asked otherwise until the end.
    await bridge.call('side.test-still', 'moves');
    await until(() => !reducedMotion(), 3000);
    // What is at work, or waits for the person, would stand on the workbench beside it: ended, or put away until the end.
    await endAll();
    await until(() => getState().summaries.every((one) => one.running !== true), 10_000);
    const waits = [...new Set(waitingRows({ questions: [], summaries: getState().summaries, owed: bench.get().owed }).map((its) => its.session))];
    for (const its of waits) await actions.ask({ kind: 'keep-session', session: its, archived: true });
    try {
      // Something long to scroll away to first.
      const session = await begin('回答：文档');
      await until(running, 8000);
      await until(() => !running(), 30_000);
      await sizeTo(1000, 640);
      moved();
      await actions.send('分工：导出订单');
      await until(() => all('.crew .limb').length === 3, 15_000);
      const atWork = following(lastStands, () => stateOf('页面') === 'running');
      let told = false;
      const asItEnds = following(() => (stateOf('页面') === 'done' ? limbOf('页面')!.getBoundingClientRect().height : undefined), () => !told);
      // How far each line has grown a moment later.
      await pause(120);
      const grows = all('.crew .limb').map((one) => one.getAnimations({ subtree: true }).filter((its) => (its.effect as KeyframeEffect).pseudoElement === '::before' && its.effect!.getComputedTiming().progress !== 1).length);
      const ink = document.querySelector<HTMLCanvasElement>('.crew-ink')!;
      await pause(250);
      const off = offColour(ink);
      const { grown, lit: first } = moved();
      if (off > 40) console.warn(`the light is off its colour by ${String(off)}`);
      await step('limbs-given', [
        ['given-grown', () => once('grown', grown, { 页面: 1, 接口: 1, 测试: 1 })],
        ['given-one-by-one', () => grows.at(-1)! > 0],
        ['given-colour', () => off <= 40],
      ]);
      await endedAt('页面');
      // Its light is back.
      await pause(1000);
      told = true;
      const steps = moved();
      const lit = [...first, ...steps.lit];
      console.warn(`the members in the conversation: ${String(steps.frames)} frames of ${String(Math.round(steps.wide))} x ${String(ink.clientHeight)} for ${String(steps.lit.length)} lights`);
      await step('limbs-steps', [
        ['steps-lit', () => once('lit', lit, LIT)],
        ['steps-back', () => once('lit', lit, { [LEAD]: 1 })],
        ['steps-small', () => steps.wide > 0 && steps.wide <= WIDEST],
        ['steps-firm', () => firm('at work', atWork, (at, before) => at >= before - 1)],
        ['steps-fold', () => firm('as it ends', asItEnds, (at, before) => at <= before + 1) && asItEnds.length > 2],
      ]);
      moved();
      await pause(700);
      const rest = moved();
      const thinks = stateOf('接口') === 'running' && stateOf('测试') === 'running';
      // Another tab and back; folded and opened; scrolled out of sight and back.
      actions.activate(BENCH);
      await until(() => !present('.chat'), 3000);
      const end = performance.now() + 700;
      actions.activate(session);
      const opened = following(lastStands, () => performance.now() < end);
      await until(() => performance.now() > end && all('.crew .limb').length === 3, 5000);
      click('.crew-head');
      await until(() => !present('.crew .limb'), 2000);
      click('.crew-head');
      await until(() => all('.crew .limb').length === 3, 2000);
      chat()?.scrollTo({ top: 0, behavior: 'instant' });
      const away = await until(() => !present('.crew'), 1500);
      chat()?.scrollTo({ top: chat()!.scrollHeight, behavior: 'instant' });
      await until(() => all('.crew .limb').length === 3, 3000);
      await pause(200);
      const again = moved();
      const there = all('.crew .limb').length === 3 && stateOf('接口') === 'running';
      await step('limbs-rest', [['rest-none', () => thinks && quiet(rest)]]);
      await step('limbs-again', [
        ['again-none', () => again.grown.length + again.lit.length === 0],
        ['again-away', () => away],
        ['again-there', () => there],
        ['again-firm', () => firm('opened again', opened, (at, before) => Math.abs(at - before) <= 1)],
      ]);
      await endedAt('测试');
      await pause(1100);
      const over = moved();
      await pause(500);
      const after = moved();
      await step('limbs-over', [
        ['over-back', () => once('lit', over.lit, { [LEAD]: 2, 页面: 0, 接口: 0, 测试: 0 })],
        ['over-rest', () => running() && quiet(after)],
      ]);
      await until(() => !running(), 20_000);

      // On the workbench, alone there, with a name longer than there is room for.
      await sizeTo(1000, 860);
      const long = await begin('分工：把导出订单改成分批写入，页面上加进度条和取消按钮，接口按批次返回，测试覆盖空订单、单批和多批三种情况，完成后更新说明');
      await until(() => bench.get().doing[long]?.turn !== undefined, 5000);
      staged.set({ stood: [], into: undefined, open: undefined });
      actions.activate(BENCH);
      await until(() => present('.st-in[data-all]'), 5000);
      moved();
      await until(() => all('.st-mate').length === 3, 15_000);
      await until(() => all('.st-mate .st-does em').length === 3, 8000);
      const [title, sum] = ['.st-what > b', '.st-sum'].map((one) => document.querySelector(one)!.getBoundingClientRect());
      const rowsSay = (): boolean => NAMES.every((name) => /读取.+\d+ 秒$/.test(mateOf(name)?.textContent ?? ''));
      const said = rowsSay();
      await step('limbs-bench', [
        ['bench-rows', () => said],
        ['bench-own', () => all('.st-card').length === 1 && present('.st-card[data-open]')],
        ['bench-title', () => title!.right <= sum!.left],
        ['limbs-aligned', () => aligned('.b-above')],
      ]);
      await endedAt('页面');
      await pause(1000);
      const work = moved();
      console.warn(`the members on the workbench: ${String(work.frames)} frames of ${String(Math.round(work.wide))} x ${String(document.querySelector('.st-ink')?.clientHeight ?? 0)} for ${String(work.lit.length)} lights`);
      // What had just ended is as it stays from now on (`justended.ts`): from there on nothing is drawn.
      await pause(600);
      moved();
      await pause(700);
      const still = moved();
      click('.st-card .st-name');
      await until(() => !present('.st-mate'), 2000);
      await pause(200);
      click('.st-card .st-name');
      await until(() => all('.st-mate').length === 3, 2000);
      await pause(200);
      const folded = moved();
      actions.activate(session);
      await until(() => !present('.st-in'), 3000);
      actions.activate(BENCH);
      await until(() => all('.st-mate').length === 3, 5000);
      await pause(300);
      const back = moved();
      await step('limbs-bench-again', [['bench-none', () => folded.lit.length + back.lit.length === 0], ['rest-none', () => quiet(still)]]);
      await endedAt('测试');
      await pause(1100);
      const done = moved();
      await step('limbs-bench-over', [
        ['bench-lit', () => once('lit on the workbench', work.lit, LIT) && work.wide > 0 && work.wide <= WIDEST],
        ['bench-back', () => once('lit on the workbench', [...work.lit, ...done.lit], { [LEAD]: 3 })],
        ['bench-done', () => NAMES.every((name) => new RegExp(`^${name}\\d+ 秒$`).test(mateOf(name)?.textContent ?? '') && mateOf(name)?.querySelector('.dot.ok') != null)],
      ]);
      await until(() => getState().summaries.every((one) => !one.running), 20_000);

      // Sent to the background, they end one after another long after their turn is over; over a wallpaper.
      await sizeTo(1000, 860);
      await hang(painted('dusk'));
      const behind = async (): Promise<string> => {
        const its = await begin('分工到后台：五件事', 'ask');
        await until(() => present('.crew [data-act="background"]:not([data-gone])') && all('.crew .limb').length === 5, 15_000);
        click('.crew [data-act="background"]');
        await until(() => !running(), 15_000);
        // Each has begun its step, and its light is there.
        await until(() => all('.crew .limb[data-state="running"] .lately li').length === 5, 5000);
        await pause(1000);
        return its;
      };
      const fourth = await behind();
      const [ran, rests, even] = [piecesOf(), !running(), await evenly()];
      await step('limbs-ends-run', [
        ['lights-one-colour', () => ran.length === 5 && new Set(ran.flatMap(({ own, down }) => [own, down ?? own])).size === 1],
        ['lights-even', () => even > 0.8],
        ['lights-rests', () => rests],
      ]);
      const amber: ReturnType<typeof piecesOf>[] = [];
      const waits = setInterval(() => stateOf('发布') === 'waiting' && amber.push(piecesOf()), 200);
      const ends = await asEach(fourth, stateOf);
      clearInterval(waits);
      const folds = await until(() => !present('.crew'), 3000);
      actions.activate(BENCH);
      await until(() => !present('.chat'), 3000);
      moved();
      actions.activate(fourth);
      await until(() => present('.chat'), 3000);
      await pause(700);
      const replayed = moved();
      const inks = amber.at(-1) ?? [];
      await step('limbs-ends', [
        ...endChecks(ends),
        ['lights-amber', () => inks.length === 5 && inks.slice(0, 3).every(({ down }) => down === inks[3]!.own) && inks[3]!.down === inks[4]!.own && inks[3]!.own !== inks[4]!.own],
        ['lights-folds', () => folds],
        ['lights-again', () => replayed.lit.length + replayed.frames === 0],
      ]);
      const fifth = await begin('分工：导出订单');
      await until(() => all('.crew .limb[data-state="running"] .lately li').length === 3, 15_000);
      await pause(1000);
      moved();
      await actions.stop(fifth);
      const cut = await until(() => NAMES.every((name) => stateOf(name) === 'stopped'), 1500);
      await pause(900);
      const turned = moved();
      await step('limbs-ends-turn', [['turn-stopped', () => cut && came('the turn stopped', turned, '--fg', 0, false)]]);
      const sixth = await behind();
      staged.set({ stood: [], into: undefined, open: undefined });
      actions.activate(BENCH);
      await until(() => all('.st-mate').length === 5, 8000);
      await pause(300);
      const benched = await asEach(sixth, (name) => mateOf(name)?.dataset['state'] ?? (present('.st-card[data-state="waiting"]') ? 'waiting' : undefined));
      await step('limbs-ends-bench', endChecks(benched, true));

      // The same with less movement.
      setPrefs({ still: true });
      staged.set({ stood: [], into: undefined, open: undefined });
      const third = await begin('分工：导出订单');
      moved();
      await until(() => all('.crew .limb').length === 3, 15_000);
      const moving = new Set<string>();
      const look = setInterval(() => {
        for (const one of document.getAnimations()) {
          const { effect } = one;
          if (effect instanceof KeyframeEffect && effect.target?.closest('.crew, .st-crew') != null && Number(effect.getComputedTiming().activeDuration) > 2) moving.add(`${effect.target.className}${effect.pseudoElement ?? ''}`);
        }
      }, 16);
      await endedAt('页面');
      await pause(300);
      const calm = moved();
      const states = NAMES.map(stateOf).join();
      const [one, ...others] = piecesOf();
      const nothing = (its: Moves): boolean => {
        if (moving.size > 0) console.warn(`with less movement: ${[...moving].join('; ')}`);
        return its.grown.length + its.lit.length === 0 && moving.size === 0;
      };
      await step('limbs-still', [['still-moves', () => nothing(calm)], ['still-states', () => states === 'done,running,running' && all('.crew .limb .dot').length >= 3], ['still-colours', () => one!.down === others[0]!.own && others[0]!.own === others[1]!.own && one!.own !== one!.down]]);
      actions.activate(BENCH);
      await until(() => all('.st-mate').length === 3, 5000);
      await endedAt('测试');
      await pause(300);
      const calmer = moved();
      clearInterval(look);
      await step('limbs-still-bench', [['still-bench', () => nothing(calmer) && all('.st-mate .dot.ok').length === 3]]);
      await until(() => getState().sessions[third]?.running !== true, 20_000);
    } finally {
      stop();
      setPrefs({ still: false, theme });
      await bridge.call('side.test-still', false);
      for (const its of waits) await actions.ask({ kind: 'keep-session', session: its, archived: false });
    }
    await begin('');
  },
};
