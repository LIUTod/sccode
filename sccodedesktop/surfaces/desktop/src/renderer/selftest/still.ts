/**
 * Less movement (设置 → 外观, or the system's own setting): the conversation, the input and members at work are walked
 * through with it on, first as the system asks for it, then as the person does here, and every animation that runs
 * meanwhile is written down. There should be none.
 */

import { bridge } from '../bridge.ts';
import { setPrefs } from '../prefs.ts';
import { actions, BENCH, getState } from '../store.ts';
import { approveAll, armed, atEnd, box, chat, keyIn, openCrew, pause, present, press, running, sizeTo, typeIn, until, type AreaWalk, type Walk } from './kit.ts';

const all = <E extends HTMLElement>(selector: string): readonly E[] => [...document.querySelectorAll<E>(selector)];
const click = (selector: string): void => document.querySelector<HTMLElement>(selector)?.click();
const say = (text: string): void => (typeIn(text), keyIn('Enter'));

/** Longer than this it can be seen. */
const SEEN_MS = 2;
/** Writes down what moves until it is told to stop: each animation by its name and what it is on. */
function watch(): () => readonly string[] {
  const found = new Set<string>();
  const look = (): void => {
    for (const one of document.getAnimations()) {
      const { effect } = one;
      // One that follows the person's own scrolling does not move by itself.
      if (!(effect instanceof KeyframeEffect) || one.playState !== 'running' || one.timeline !== document.timeline || Number(effect.getComputedTiming().activeDuration) <= SEEN_MS) continue;
      const name = one instanceof CSSAnimation ? one.animationName : one instanceof CSSTransition ? one.transitionProperty : 'by script';
      found.add(`${name} on ${(effect.target?.getAttribute('class') ?? effect.target?.tagName ?? '').trim()}${effect.pseudoElement ?? ''}`);
    }
  };
  const timer = setInterval(look, 12);
  return () => {
    clearInterval(timer);
    return [...found].sort();
  };
}

/** A size that is changed is the new one from the start, for what measures itself as it changes. */
function atOnce(): boolean {
  const probe = document.body.appendChild(document.createElement('div'));
  probe.style.cssText = 'position: fixed; height: 0; width: 10px';
  const before = probe.offsetWidth;
  probe.style.width = '200px';
  const after = probe.offsetWidth;
  probe.remove();
  return before === 10 && after === 200;
}

async function through({ step }: Walk, by: 'system' | 'here'): Promise<void> {
  const scene = async (name: string, act: () => Promise<void>, more: readonly (readonly [string, () => boolean])[] = []): Promise<void> => {
    const stop = watch();
    await act();
    const moved = stop();
    if (moved.length > 0) console.warn(`still (${by}): ${name}: ${moved.join('; ')}`);
    await step(`still-${name}-${by}`, [['still-none', () => moved.length === 0], ['still-at-once', atOnce], ...more]);
  };
  const opened = async (button: string, what: string): Promise<void> => {
    click(button);
    await until(() => present(what), 3000);
    await pause(250);
    press('Escape');
    keyIn('Escape');
    await until(() => !present(what), 2000);
  };

  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  let jumped = false;
  await scene('talk', async () => {
    say('回答：文档');
    await until(running, 5000);
    await until(() => !running(), 30_000);
    await pause(300);
    click('.md .details-head');
    click('.note-mark button');
    await pause(300);
    chat()?.scrollTo({ top: 0, behavior: 'instant' });
    await until(() => present('.to-latest'), 3000);
    await pause(200);
    click('.to-latest');
    await pause(60);
    jumped = atEnd();
    await opened('.md .diagram .code-head .icon[aria-label="放大"]', '.diagram-view');
    say('回答：图片');
    await until(() => present('.md .picture-open.in-words'), 10_000);
    await opened('.md .picture-open.in-words', '.picture-view');
    await until(() => !running(), 10_000);
  }, [['still-jumps', () => jumped]]);

  let beside = false;
  await scene('steps', async () => {
    say('步骤：逐项');
    await until(running, 5000);
    // Words for after the turn, and a question beside it.
    typeIn('回答：图片');
    box()?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
    await until(() => present('.queue'), 3000);
    typeIn('/btw 现在等多久？');
    keyIn('Enter');
    beside = await until(() => present('.aside'), 5000) && present('.queue');
    await pause(400);
    await until(() => !running(), 60_000);
    await until(running, 5000);
    await until(() => !running(), 60_000);
    click('.stretch .stretch-line');
    await pause(250);
    click('.step .step-line');
    await pause(250);
    click('.step .step-line');
    await pause(250);
    click('.stretch .stretch-line');
    await pause(250);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', metaKey: bridge.platform === 'darwin', ctrlKey: bridge.platform !== 'darwin', bubbles: true, cancelable: true }));
    await until(() => present('.findbar'), 2000);
    await pause(200);
    press('Escape');
    await until(() => !present('.findbar'), 2000);
  }, [['still-beside', () => beside]]);

  await scene('input', async () => {
    await opened('.capsule .round.add', '.fn.short');
    typeIn('/');
    await until(() => present('.fn .fn-item'), 3000);
    await pause(200);
    typeIn('/记住');
    await pause(200);
    keyIn('Enter');
    await until(() => present('.chip-fn'), 2000);
    await pause(200);
    keyIn('Backspace');
    typeIn('@');
    await until(() => present('.fn.mention'), 3000);
    await pause(200);
    keyIn('Escape');
    typeIn('');
    await opened('.capsule .pick.mode', '.pop.mode');
    await opened('.capsule .pick.model', '.pop.model');
    typeIn('/goal x');
    await pause(200);
    keyIn('Enter');
    await until(() => present('.goal-line'), 3000);
    await pause(200);
    document.querySelector<HTMLButtonElement>('.chip-fn button')?.click();
    await until(() => !present('.goal-line'), 2000);
    typeIn('');
    const carried = new DataTransfer();
    carried.items.add(new File(['x'], 'server.log', { type: 'text/plain' }));
    document.querySelector('.chat')?.dispatchEvent(new DragEvent('dragover', { bubbles: true, cancelable: true, dataTransfer: carried }));
    await until(() => present('.drop-veil'), 2000);
    await pause(200);
    document.querySelector('.chat')?.dispatchEvent(new DragEvent('dragleave', { bubbles: true, cancelable: true, dataTransfer: carried }));
    await until(() => !present('.drop-veil'), 3000);
  });

  await scene('waits', async () => {
    await actions.choose('mode', 'careful');
    say('提问：两个');
    await until(() => present('.capsule .ask .opt'), 10_000);
    await armed();
    keyIn('1');
    await pause(1200);
    keyIn('Escape');
    await until(() => !running(), 20_000);
    say('提问：成员');
    await until(() => present('.capsule .ask .of-member'), 20_000);
    await pause(300);
    approveAll();
    await until(() => (approveAll(), !running()), 30_000);
    await pause(500);
    await until(() => (approveAll(), !running()), 30_000);
  });

  await scene('crew', async () => {
    await actions.choose('mode', 'ask');
    say('并行：四件事');
    await until(() => all('.crew .limb').length >= 4, 15_000);
    await until(() => (approveAll(), !running()), 60_000);
    await until(() => !present('.crew .lately'), 5000);
    await openCrew();
    click('.crew .limb .branch-line');
    await pause(250);
    click('.crew .limb .branch-line');
    await pause(250);
    click('.crew-head');
    await pause(250);
    click('.crew-head');
    await pause(250);
  });
}

const PLACES = { talk: '對話：思考、出字、折疊、腳註、回到最新、放大', steps: '步驟：運行、展開、收起；排隊、順便問、會話內查找', input: '輸入框：+、/、@、權限、模型、目標、拖入文件', waits: '提問、待批准', crew: '成員分支：運行、展開、收起' } as const;

export const walk: AreaWalk = {
  titles: {
    ...Object.fromEntries(Object.entries(PLACES).flatMap(([name, words]) => [[`still-${name}-system`, `系統要求減少動態，${words}`], [`still-${name}-here`, `設置裡減少動態，${words}`]])),
    'still-none': '沒有任何動畫', 'still-at-once': '尺寸一改就是新的，量得準', 'still-jumps': '「回到最新」直接到底', 'still-beside': '排隊的消息和順便問都出現過',
  },
  async run(walk) {
    await sizeTo();
    await bridge.call('side.test-still', true);
    // The page hears of it a frame later (`prefs.ts`), and what began to move before that ends as it began.
    await until(() => document.documentElement.hasAttribute('data-still'), 3000);
    await until(() => document.getAnimations().every((one) => one.playState !== 'running' || one.timeline !== document.timeline), 3000);
    await through(walk, 'system');
    await bridge.call('side.test-still', false);
    setPrefs({ still: true });
    await through(walk, 'here');
    setPrefs({ still: false });
  },
};
