/**
 * How long the windows that list everything take to open with a year of work behind them (`selftest-seed/year.mjs`),
 * the page at a quarter of this computer's speed. Walked only when asked for by name: it is a measurement, and what it
 * opens would be in the other areas' way.
 */

import { bench } from '../bench.ts';
import { closeSmallWindow, toggleSmallWindow } from '../panels.tsx';
import { actions, BENCH, type Tool } from '../store.ts';
import { counters, keepNumbers, slowed, spentBetween, watchFrames } from './smooth.ts';
import { pause, present, until, type AreaWalk } from './kit.ts';

/** Resolves once nothing in the window has changed for this long. */
const STILL_MS = 700;
async function settled(): Promise<number> {
  let last = performance.now();
  const watching = new MutationObserver(() => (last = performance.now()));
  watching.observe(document.querySelector('.stage') ?? document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  while (performance.now() - last < STILL_MS) await pause(50);
  watching.disconnect();
  return last;
}

async function opening(tool: Tool, rows: string): Promise<Record<string, unknown>> {
  const before = await counters(true);
  const watched = watchFrames();
  const begun = performance.now();
  toggleSmallWindow(tool);
  let there: number | undefined;
  while (there === undefined && performance.now() - begun < 20_000) {
    await new Promise((done) => requestAnimationFrame(done));
    if (present(rows)) there = Math.round(performance.now() - begun);
  }
  const quiet = Math.round((await settled()) - begun);
  const frames = watched();
  const after = await counters();
  return { there, quiet, elements: document.querySelectorAll('.panel *').length, worst: frames.work.max, over16: frames.work.over16, long: frames.long, ...spentBetween(before, after) };
}

export const walk: AreaWalk = {
  titles: {
    'year-tasks': '200 個定時任務：窗口打開後停穩的樣子',
    'year-usage': '一年的用量：窗口打開後停穩的樣子',
    'year-projects': '三十多個項目',
  },
  async run({ step }) {
    actions.activate(BENCH);
    await until(() => bench.get().schedules.length >= 200, 60_000);
    // Opened once before: the first time its code is read as well.
    const windows = [['tasks', '[data-schedule]'], ['usage', '.use-bars'], ['projects', '[data-project]']] as const;
    for (const [tool, rows] of windows) {
      toggleSmallWindow(tool);
      await until(() => present(rows), 20_000);
      await settled();
      await step(`year-${tool}`, []);
      closeSmallWindow();
      await until(() => !present('.panel'), 3000);
      await pause(400);
    }
    for (const rate of [1, 4]) {
      await slowed(rate);
      for (const [tool, rows] of windows) {
        const tries = [];
        for (let n = 0; n < 3; n += 1) {
          tries.push(await opening(tool, rows));
          closeSmallWindow();
          await until(() => !present('.panel'), 3000);
          await pause(400);
        }
        await keepNumbers(`year: ${tool}, ${String(rate)} times slower`, tries);
      }
    }
    await slowed(1);
  },
};
