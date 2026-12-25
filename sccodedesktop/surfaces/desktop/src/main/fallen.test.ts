import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { askWhenStuck, loadAgain, WELL_MS } from './fallen.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function page(leaving = (): boolean => false): { readonly loads: () => number; fall(reason?: string): void } {
  let loads = 0;
  let listener: ((event: unknown, details: { readonly reason: string }) => void) | undefined;
  loadAgain({ on: (_event, its) => void (listener = its), isDestroyed: () => false, reload: () => void (loads += 1) }, leaving);
  return { loads: () => loads, fall: (reason = 'crashed') => listener?.({}, { reason }) };
}

it('a page that fell is loaded again at once; one that goes on falling waits longer each time', () => {
  const { loads, fall } = page();
  fall('oom');
  vi.advanceTimersByTime(1);
  expect(loads()).toBe(1);
  for (const [again, wait] of [1000, 2000, 4000].entries()) {
    fall();
    vi.advanceTimersByTime(wait - 1);
    expect(loads()).toBe(again + 1);
    vi.advanceTimersByTime(1);
    expect(loads()).toBe(again + 2);
  }
  vi.advanceTimersByTime(WELL_MS + 1);
  fall();
  vi.advanceTimersByTime(1);
  expect(loads()).toBe(5);
});

it('one that ended by itself, or while the app leaves, is let go', () => {
  const ended = page();
  ended.fall('clean-exit');
  const left = page(() => true);
  left.fall('killed');
  vi.runAllTimers();
  expect([ended.loads(), left.loads()]).toEqual([0, 0]);
});

/** A page that hangs and answers again when told to; each question put to the person, and whether it was taken back. */
function hanging(leaving = (): boolean => false) {
  const heard = new Map<string, () => void>();
  const asked: { answer(again: boolean): void; readonly gone: AbortSignal }[] = [];
  let ended = 0;
  askWhenStuck({ on: (event, its) => void heard.set(event, its), isDestroyed: () => false, forcefullyCrashRenderer: () => void (ended += 1) }, (gone) => new Promise((done) => asked.push({ answer: done, gone })), leaving);
  return { asked, ended: () => ended, is: (event: 'unresponsive' | 'responsive' | 'render-process-gone') => heard.get(event)!(), settled: () => vi.advanceTimersByTimeAsync(0) };
}

it('a page that hangs is asked about once at a time, and ended when the person says so, to be loaded again', async () => {
  const { asked, ended, is, settled } = hanging();
  is('unresponsive');
  is('unresponsive');
  expect(asked).toHaveLength(1);
  asked[0]!.answer(false);
  await settled();
  expect(ended()).toBe(0);
  // They chose to wait, and it still hangs at what they press later.
  is('unresponsive');
  expect(asked).toHaveLength(2);
  asked[1]!.answer(true);
  await settled();
  expect(ended()).toBe(1);
});

it('one that answers again, or falls by itself, takes the question back: an answer that comes after it ends nothing', async () => {
  const { asked, ended, is, settled } = hanging();
  for (const over of ['responsive', 'render-process-gone'] as const) {
    is('unresponsive');
    const question = asked.at(-1)!;
    expect(question.gone.aborted).toBe(false);
    is(over);
    expect(question.gone.aborted).toBe(true);
    question.answer(true);
    await settled();
  }
  expect([asked.length, ended()]).toEqual([2, 0]);
});

it('nothing is asked while the app leaves, and a question that cannot be put is let go', async () => {
  const left = hanging(() => true);
  left.is('unresponsive');
  expect(left.asked).toEqual([]);
  const heard = new Map<string, () => void>();
  let asked = 0;
  askWhenStuck({ on: (event, its) => void heard.set(event, its), isDestroyed: () => false, forcefullyCrashRenderer: () => undefined }, () => Promise.reject(new Error(`no window ${String((asked += 1))}`)), () => false);
  heard.get('unresponsive')!();
  await vi.advanceTimersByTimeAsync(0);
  heard.get('unresponsive')!();
  expect(asked).toBe(2);
});
