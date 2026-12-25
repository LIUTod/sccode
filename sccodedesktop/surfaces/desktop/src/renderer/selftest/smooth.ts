/**
 * Smoothness, measured in the real window: frames while a very long answer streams into a session
 * of 400 turns, opening that session, and the heap over an hour's worth of streaming run fast. The numbers go beside
 * the pictures (`smooth.json`) and into the run's output.
 */

import { bridge } from '../bridge.ts';
import { pause } from './kit.ts';

export { watchFrames, type Frames } from './frames.ts';

export type Counters = Readonly<Record<string, number>>;
export const counters = async (collect = false): Promise<Counters> => ((await bridge.call('work.counters', collect)) as Counters | undefined) ?? {};
/** The page at a fraction of this computer's speed (4: about an ordinary laptop); 1: as it is. */
export const slowed = (rate: number): Promise<unknown> => bridge.call('work.slow', rate);
export const keepNumbers = (name: string, value: unknown): Promise<unknown> => bridge.call('work.numbers', name, value);

/** The renderer's own time between two readings of its counters, in ms, and how often it laid out and worked styles out. */
export const spentBetween = (before: Counters, now: Counters): Record<string, number> => {
  const since = (name: string): number => (now[name] ?? 0) - (before[name] ?? 0);
  return { script: Math.round(since('ScriptDuration') * 1000), layout: Math.round(since('LayoutDuration') * 1000), style: Math.round(since('RecalcStyleDuration') * 1000), task: Math.round(since('TaskDuration') * 1000), layouts: since('LayoutCount'), styles: since('RecalcStyleCount'), nodes: now['Nodes'] ?? 0 };
};

/** Two frames later: what a change drew is on screen. */
export const drawn = async (): Promise<void> => {
  await new Promise((done) => requestAnimationFrame(done));
  await new Promise((done) => requestAnimationFrame(done));
  await pause(0);
};
