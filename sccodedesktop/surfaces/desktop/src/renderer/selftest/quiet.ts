/**
 * What is said once: while a turn goes on only its own line moves in the conversation, at rest nothing does; words
 * written while a step waits go to the agent and leave it waiting; and the words of the conversation and
 * of the input stand on one line, wide, narrow and beside a docked window.
 */

import { bridge } from '../bridge.ts';
import { reducedMotion } from '../motion.ts';
import { setPrefs } from '../prefs.ts';
import { actions, getState, questionsIn } from '../store.ts';
import { armed, box, keyIn, pause, present, running, sizeTo, typeIn, until, type AreaWalk } from './kit.ts';
import { keepNumbers } from './smooth.ts';

/** Where each movement without end is, by the part of the window it is in; what is not drawn is left out, and so is the dot of another session that waits for the person, wherever one is told of. */
function endless(): Readonly<Record<string, number>> {
  const found: Record<string, number> = {};
  for (const one of document.getAnimations()) {
    const { effect } = one;
    if (!(effect instanceof KeyframeEffect) || one.playState !== 'running' || effect.getTiming().iterations !== Infinity || effect.target?.checkVisibility({ opacityProperty: true, visibilityProperty: true }) !== true || effect.target.closest('.dot.waiting') !== null) continue;
    const place = ['turn-line', 'tab', 'tools', 'rail', 'capsule', 'st-row', 'st-lead', 'panel', 'side-dock', 'chat'].find((name) => effect.target!.closest(`.${name}`) !== null) ?? 'elsewhere';
    found[place] = (found[place] ?? 0) + 1;
  }
  return found;
}
const moves = (told: Readonly<Record<string, number>>): string => Object.entries(told).map(([place, n]) => `${place} ${String(n)}`).join(', ');

/** Where the first letter is: of what the agent said last, and of what would be typed. */
function lefts(): readonly [number, number] {
  const said = [...document.querySelectorAll<HTMLElement>('.chat .msg.agent .md > p')].at(-1);
  const input = box();
  if (said === undefined || input === null) return [NaN, NaN];
  const range = document.createRange();
  range.selectNodeContents(said);
  return [range.getBoundingClientRect().left, input.getBoundingClientRect().left + Number.parseFloat(getComputedStyle(input).paddingLeft)];
}
const oneLine = (): boolean => {
  const [words, typed] = lefts();
  const same = Math.abs(words - typed) < 0.6;
  if (!same) console.warn(`quiet: the words at ${String(words)}, what is typed at ${String(typed)}, in ${String(window.innerWidth)}`);
  return same;
};
const keysOf = (): string => [...document.querySelectorAll<HTMLElement>('.capsule .wait-keys .btn')].map((one) => `${one.classList.contains('primary') ? '*' : ''}${one.textContent?.trim() ?? ''}`).join(' | ');

export const walk: AreaWalk = {
  titles: {
    'quiet-works': '一輪在跑：對話裡只有工作的那一行在動', 'quiet-one-place': '沒有別的地方有不停的動畫', 'quiet-front': '前面的標籤是一個靜止的點',
    'quiet-rests': '停下：全應用沒有不停的動畫', 'quiet-none': '一個也沒有',
    'quiet-wide': '寬窗口：說的話和要打的字在一條左線上', 'quiet-page': '1000 寬：同一條左線', 'quiet-narrow': '620 寬：同一條左線', 'quiet-docked': '右側停靠著小窗：同一條左線', 'quiet-line': '兩處第一個字的左邊相差不到 0.6',
    'quiet-ask': '有一步等著批准：主按鈕是「批准」，寫著 Enter', 'quiet-yes': '白色的只有「批准」',
    'quiet-why': '卡片在，輸入框裡寫了字：右邊是發送和停止', 'quiet-no': '卡片裡沒有白色的按鈕，批准那邊不再寫 Enter，「拒绝」還是 Esc', 'quiet-keys': '發送和停止在字的右邊，不出界',
    'quiet-kept': '按回車：字發給 Agent，卡片還在等', 'quiet-said': '字在輸入框上面排著，輸入框空了', 'quiet-waits': '同一張卡片還在，緊接著的第二下回車不算批准',
    'quiet-gone': '按下「拒绝」：理由跟著拒絕一起回去', 'quiet-sent': '那一步寫著理由，輸入框空了',
  },
  async run({ step }) {
    setPrefs({ theme: 'dark' });
    await sizeTo(1440, 900);
    await actions.newSession(bridge.selftestProject);
    await actions.choose('mode', 'trust');
    await actions.send('side: long work');
    await until(() => running() && present('.turn-line'), 8000);
    await pause(900);
    const works = endless();
    await step('quiet-works', [
      // Where the computer asks for less movement nothing moves at all.
      ['quiet-one-place', () => Object.keys(works).every((place) => place === 'turn-line') && (reducedMotion() || (works['turn-line'] ?? 0) > 0)],
      ['quiet-front', () => present('.tab.on > .dot.running') && getComputedStyle(document.querySelector('.tab.on > .dot.running')!).animationName === 'none'],
    ]);
    if (Object.keys(works).some((place) => place !== 'turn-line')) console.warn(`quiet: moves while it works: ${moves(works)}`);
    await actions.stop();
    await until(() => !running(), 10_000);
    await pause(700);
    const rests = endless();
    await step('quiet-rests', [['quiet-none', () => Object.keys(rests).length === 0]]);
    if (Object.keys(rests).length > 0) console.warn(`quiet: moves at rest: ${moves(rests)}`);
    await keepNumbers('quiet: movements without end, a turn at work in front and at rest', { works: Object.values(works).reduce((sum, n) => sum + n, 0), rests: Object.values(rests).reduce((sum, n) => sum + n, 0) });

    await actions.send('回答：文档');
    await until(running, 5000);
    await until(() => !running(), 30_000);
    await step('quiet-wide', [['quiet-line', oneLine]]);
    await sizeTo(1000, 860);
    await step('quiet-page', [['quiet-line', oneLine]]);
    await sizeTo(620, 860);
    await step('quiet-narrow', [['quiet-line', oneLine]]);
    await sizeTo(1280, 860);
    actions.togglePanel('files', undefined, true);
    actions.dockPanel();
    await until(() => present('.side-dock'), 3000);
    await pause(400);
    await step('quiet-docked', [['quiet-line', oneLine]]);
    actions.closePanel();
    await sizeTo(1000, 860);

    await actions.choose('mode', 'careful');
    await actions.send('步骤：逐项');
    const asks = (): boolean => questionsIn(getState(), getState().active).some((one) => one.kind === 'key');
    await until(() => asks() && present('.capsule .wait-keys'), 10_000);
    await armed();
    const [yes] = [keysOf()];
    await step('quiet-ask', [['quiet-yes', () => /^拒绝 Esc \|.*\| \*批准 Enter$/.test(yes)]]);
    typeIn('先看一遍再说');
    await pause(150);
    const no = keysOf();
    const beside = (): Element[] => [...document.querySelectorAll('.capsule .words .words-keys button')];
    await step('quiet-why', [
      ['quiet-no', () => /^拒绝 Esc \|/.test(no) && /\| 批准$/.test(no)],
      ['quiet-keys', () => beside().map((one) => one.getAttribute('aria-label')).join() === '停止,补充' && beside().every((one) => one.getBoundingClientRect().right <= document.querySelector('.capsule')!.getBoundingClientRect().right)],
    ]);
    if (!/^拒绝 Esc/.test(no)) console.warn(`quiet: ${yes} → ${no}`);
    const held = questionsIn(getState(), getState().active)[0]?.question;
    keyIn('Enter');
    keyIn('Enter');
    await until(() => present('.queue-row'), 5000);
    await pause(300);
    await step('quiet-kept', [
      ['quiet-said', () => (document.querySelector('.queue')?.textContent ?? '').includes('先看一遍再说') && box()?.value === ''],
      ['quiet-waits', () => held !== undefined && questionsIn(getState(), getState().active)[0]?.question === held && beside().map((one) => one.getAttribute('aria-label')).join() === '停止'],
    ]);
    typeIn('不改这个文件');
    await pause(150);
    await armed();
    document.querySelector<HTMLButtonElement>('.capsule .wait-keys .btn')?.click();
    await until(() => present('.chat .step-why, .capsule .wait-keys'), 5000);
    await step('quiet-gone', [['quiet-sent', () => box()?.value === '' && (document.querySelector('.chat')?.textContent ?? '').includes('不改这个文件')]]);
    await actions.stop();
    await until(() => !running(), 10_000);
  },
};
