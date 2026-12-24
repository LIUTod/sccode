/**
 * The self-test's part of going from tool to tool fast, with the mouse as the system gives it, in a session of 400
 * turns: every click is heard, however soon it follows the last; what it opens is on screen at once; the frames go on.
 * So too while a window grows out of its button, and while the page gives way to a docked one.
 */

import { bridge } from '../bridge.ts';
import { actions, getState } from '../store.ts';
import { limit, withCard } from './card.ts';
import { drawn, keepNumbers, slowed, watchFrames } from './smooth.ts';
import { pause, present, press, running, until, type AreaWalk } from './kit.ts';

/** The session of 400 turns the seed put there (`selftest-seed/work.mjs`). */
const LONG = '20261101T080000Z-0400';
const TOOLS = ['changes', 'turns', 'crew', 'browser', 'terminal', 'files'];
/** A person pressing one after the other without waiting. */
const APART = 120;

const buttons = (): HTMLElement[] => TOOLS.flatMap((tool) => document.querySelector<HTMLElement>(`.tools [data-tool="${tool}"]`) ?? []);
const opened = (): string | undefined => getState().panels[getState().active]?.tool ?? getState().docks[getState().active]?.open;

async function mouse(one: HTMLElement): Promise<void> {
  const box = one.getBoundingClientRect();
  const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
  await bridge.call('browser.selftest-mouse', 'mouseMove', x, y);
  await bridge.call('browser.selftest-mouse', 'mouseDown', x, y);
  await bridge.call('browser.selftest-mouse', 'mouseUp', x, y);
}

/** Goes over the tools twice; what was heard of it, how long until each stood there, and the frames meanwhile. */
async function round(): Promise<{ readonly pressed: number; readonly heard: number; readonly took: readonly number[]; readonly frames: ReturnType<ReturnType<typeof watchFrames>> }> {
  const took: number[] = [];
  let heard = 0;
  let pressed = 0;
  const ended = watchFrames();
  for (const one of [...buttons(), ...buttons()]) {
    const begun = performance.now();
    const tool = one.dataset['tool'];
    pressed += 1;
    void mouse(one);
    while (performance.now() - begun < APART) {
      await new Promise((done) => requestAnimationFrame(done));
      if (opened() !== tool || !present(`.panel.is-${tool ?? ''}`)) continue;
      heard += 1;
      took.push(Math.round(performance.now() - begun));
      break;
    }
    await pause(Math.max(0, APART - (performance.now() - begun)));
  }
  return { pressed, heard, took: took.sort((a, b) => a - b), frames: ended() };
}

/** Clicks while something still moves: whether each was heard. */
async function whileMoving(first: () => void, tool: string, heard: () => boolean): Promise<boolean> {
  first();
  await pause(90);
  await mouse(document.querySelector<HTMLElement>(`.tools [data-tool="${tool}"]`)!);
  return until(heard, 600);
}

/** Pressed while an answer comes: how long until its window is there, and what of it is a picture or without its frosting meanwhile. */
async function comes(button: string, window: string): Promise<{ readonly there: number; readonly whole: number; readonly bare: number }> {
  const begun = performance.now();
  let there: number | undefined;
  let whole: number | undefined;
  let bare = 0;
  void mouse(document.querySelector<HTMLElement>(button)!);
  while (performance.now() - begun < 1500) {
    await new Promise((done) => requestAnimationFrame(done));
    const now = Math.round(performance.now() - begun);
    const element = document.querySelector(window);
    if (element === null) continue;
    there ??= now;
    const style = getComputedStyle(element);
    const pictured = document.getAnimations().some((one) => (one.effect as KeyframeEffect | null)?.pseudoElement?.startsWith('::view-transition') === true);
    // Where nothing is frosted (a system that asks for less transparency) its ground is whole.
    const clear = /^rgba|\/ 0?\.\d+\)$/.test(style.backgroundColor) || style.backgroundColor === 'transparent';
    if (pictured || Number(style.opacity) < 1 || (clear && !style.backdropFilter.includes('blur'))) bare += 1;
    else {
      whole ??= now;
      break;
    }
  }
  return { there: there ?? 9999, whole: whole ?? 9999, bare };
}

export const walk: AreaWalk = {
  titles: {
    'switch-running': '回答正在輸出時，用鼠標點左下角的設置',
    'switch-running-whole': '窗口一出現就帶著磨砂底，後面的字不透上來',
    'switch-running-soon': '點下到窗口完整出現，不到 250 毫秒',
    'switch-fast': '400 輪的會話裡，用鼠標一個接一個點六個功能鍵，每 0.12 秒一下，點兩圈',
    'switch-heard': '每一下都有反應',
    'switch-last': '停下時開著的是最後點的那個',
    'switch-quick': '點下到窗口出現，中間值不到 50 毫秒',
    'switch-moving': '小窗還在展開、收回，或頁面正在讓出位置時點別的功能鍵',
    'switch-opening': '展開到一半時換另一個，換了',
    'switch-closing': '收回到一半時點另一個，開了',
    'switch-docking': '側邊打開到一半時點另一個，開了',
    'switch-slow': '同樣的走法，頁面只有這台電腦四分之一的速度',
    'switch-slow-heard': '每一下都有反應（慢四倍）',
  },
  async run({ step }) {
    const before = getState().active;
    await actions.open(LONG);
    await until(() => getState().active === LONG && document.querySelectorAll('.msg').length > 3, 10_000);
    await pause(1500);

    // The first time each is opened its code and its data are fetched: that is not what is measured here.
    for (const one of buttons()) {
      one.click();
      await pause(500);
    }
    await drawn();
    const usual = await round();
    await keepNumbers('switching', usual);
    const last = opened();
    await step('switch-fast', [
      ['switch-heard', () => usual.heard === usual.pressed],
      ['switch-last', () => last === TOOLS.at(-1)],
      limit('switch-quick', `中間值 ${String(usual.took[Math.floor(usual.took.length / 2)])} 毫秒`, () => (usual.took[Math.floor(usual.took.length / 2)] ?? 999) < 50),
    ]);

    const shows = (tool: string) => (): boolean => present(`.panel.is-${tool}`);
    const button = (tool: string): void => document.querySelector<HTMLElement>(`.tools [data-tool="${tool}"]`)?.click();
    press('Escape');
    await until(() => !present('.panel'), 2000);
    await pause(400);
    const opening = await whileMoving(() => button('changes'), 'turns', shows('turns'));
    await pause(500);
    const closing = await whileMoving(() => button('turns'), 'changes', shows('changes'));
    await pause(500);
    button('files');
    await until(shows('files'), 2000);
    await pause(400);
    const docking = await whileMoving(() => document.querySelector<HTMLElement>('.panel-head [data-act="dock"]')?.click(), 'changes', shows('changes'));
    await pause(400);
    // The page half way through giving way, both ways, to be looked at.
    document.querySelector<HTMLElement>('.side-dock [data-act="undock"]')?.click();
    await pause(110);
    await bridge.selftestShot('switch-undocking');
    await pause(500);
    document.querySelector<HTMLElement>('.panel-head [data-act="dock"]')?.click();
    await pause(110);
    await bridge.selftestShot('switch-docking-half');
    await pause(500);
    await step('switch-moving', [['switch-opening', () => opening], ['switch-closing', () => closing], ['switch-docking', () => docking]]);
    press('Escape');
    if (present('.side-dock')) document.querySelector<HTMLElement>('.side-dock [data-act="undock"]')?.click();
    await pause(500);
    press('Escape');
    await until(() => !present('.panel') && !present('.side-dock'), 2000);
    button('files');
    await pause(500);

    await slowed(4);
    await pause(300);
    await actions.send('流畅度：长回答');
    await until(() => running() && (getState().sessions[LONG]?.live ?? '').length > 1500, 15_000);
    const SETTINGS = '.rail [data-tool="settings"]';
    press('Escape');
    await until(() => !present('.panel'), 2000);
    await pause(400);
    const first = await comes(SETTINGS, '.panel.is-settings');
    press('Escape');
    await until(() => !present('.panel'), 2000);
    await pause(400);
    const again = await comes(SETTINGS, '.panel.is-settings');
    await keepNumbers('settings while an answer comes, four times slower', { first, again });
    press('Escape');
    await until(() => !present('.panel'), 2000);
    await pause(400);
    void mouse(document.querySelector<HTMLElement>(SETTINGS)!);
    for (const at of [1, 2, 3]) {
      await pause(at === 1 ? 60 : 20);
      await bridge.selftestShot(`switch-running-${String(at)}`);
    }
    await step('switch-running', [
      ['switch-running-whole', () => first.bare === 0 && again.bare === 0],
      limit('switch-running-soon', `${String(first.whole)}、${String(again.whole)} 毫秒`, () => first.whole < 250 && again.whole < 250),
    ]);
    press('Escape');
    actions.stop();
    await until(() => !running(), 20_000);
    button('files');
    await pause(500);
    const slow = await round();
    await slowed(1);
    await keepNumbers('switching, four times slower', slow);
    await step('switch-slow', withCard() ? [['switch-slow-heard', () => slow.heard === slow.pressed]] : []);

    press('Escape');
    await pause(400);
    if (getState().tabs.includes(before)) actions.activate(before);
  },
};
