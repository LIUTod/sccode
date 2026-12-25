/**
 * What the conversation costs while the model works at its fastest: an answer of 20,000 characters at 300 tokens a
 * second, and twenty steps at once that end one after another within three seconds; at this computer's speed and at a
 * quarter of it. Walked only when asked for by name: it is a measurement.
 */

import { bridge } from '../bridge.ts';
import { actions, BENCH, getState } from '../store.ts';
import { counters, keepNumbers, slowed, spentBetween, watchFrames } from './smooth.ts';
import { pause, running, until, type AreaWalk } from './kit.ts';

/** How often what stands above the work moved on screen, and by how much in all: the message it was asked with. */
function watchMoves(): () => { readonly moves: number; readonly by: number } {
  const said = [...document.querySelectorAll<HTMLElement>('.chat .msg.person')].at(-1);
  let [going, moves, by] = [true, 0, 0];
  let last: number | undefined;
  const look = (): void => {
    if (!going) return;
    const top = said?.isConnected === true ? said.getBoundingClientRect().top : undefined;
    if (top !== undefined && last !== undefined && Math.abs(top - last) >= 1) {
      moves += 1;
      by += Math.abs(top - last);
    }
    last = top;
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
  return () => ((going = false), { moves, by: Math.round(by) });
}

async function measured(name: string, words: string, rate: number): Promise<void> {
  await actions.newSession(bridge.selftestProject);
  await until(() => getState().active !== BENCH && getState().sessions[getState().active] !== undefined);
  await actions.choose('mode', 'trust');
  await pause(1000);
  await slowed(rate);
  const before = await counters(true);
  const sent = actions.send(words);
  await until(running, 5000);
  const frames = watchFrames();
  const moves = watchMoves();
  await until(() => !running(), 120_000);
  await pause(600);
  const [seen, moved] = [frames(), moves()];
  const after = await counters();
  await slowed(1);
  await sent;
  await keepNumbers(name, { ...seen, ...spentBetween(before, after), ...moved });
}

export const walk: AreaWalk = {
  titles: { 'pace-over': '量完了' },
  async run({ step }) {
    // Once unmeasured: the first time its code is read as well.
    await measured('first', 'load: answer 4 900', 1);
    for (const rate of [1, 4]) {
      for (let n = 1; n <= 2; n += 1) {
        await measured(`answer ×${String(rate)} #${String(n)}`, 'load: answer 20 900', rate);
        await measured(`parallel ×${String(rate)} #${String(n)}`, '流畅度：并行', rate);
      }
    }
    await step('pace-over', []);
  },
};
