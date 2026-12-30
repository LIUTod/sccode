/** When a step is let go of (`steps.ts`), by a clock of the test's own: what holds it, what has had its time, and words that wait. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Hand, HandContext, HandResult } from '@sccode/kernel';

import { openSteps } from './steps.ts';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => void vi.useRealTimers());

const SECOND = 1000;
/** Calls that end when the test says so, or when they are let go of. `whole`: one that cannot be. */
function world() {
  const calls = new Map<string, { readonly began: number; readonly whole: boolean; over: boolean; readonly end: (text: string) => void }>();
  const steps = openSteps(
    () => false,
    (call) => {
      const its = calls.get(call);
      return its === undefined || its.whole ? undefined : { began: its.began, over: its.over, go: (by) => its.end(`goes on: ${by}`) };
    },
  );
  const hand = (whole: boolean): Hand => ({
    name: 'waits',
    description: '',
    parameters: {},
    concurrent: true,
    run: (_args, ctx) =>
      new Promise((done) => {
        const end = (text: string): void => {
          calls.delete(ctx.call);
          done({ ok: true, text });
        };
        calls.set(ctx.call, { began: performance.now(), whole, over: false, end });
      }),
  });
  /** What each call came back with, once it has. */
  const came: Record<string, string | undefined> = {};
  const run = (call: string, whole = false): void => {
    const ctx: HandContext = { call, signal: new AbortController().signal, gate: () => undefined, live: () => undefined };
    void steps.under(hand(whole)).run({}, ctx).then((result: HandResult) => (came[call] = result.text));
  };
  const timeUp = (call: string): void => {
    calls.get(call)!.over = true;
    steps.timeUp();
  };
  const settled = (): Promise<unknown> => vi.advanceTimersByTimeAsync(0);
  return { steps, run, came, timeUp, settled, end: (call: string) => calls.get(call)!.end('ended') };
}

describe('its time', () => {
  it('once all it waits for has had it, all of that goes on; what comes after them in the same answer is not begun, the next answer\'s is', async () => {
    const { steps, run, came, timeUp, settled } = world();
    run('c1.1');
    run('c1.2');
    timeUp('c1.1');
    await settled();
    expect(came).toEqual({});
    timeUp('c1.2');
    await settled();
    expect(came).toEqual({ 'c1.1': 'goes on: time', 'c1.2': 'goes on: time' });
    run('c1.3');
    await settled();
    expect(came['c1.3']).toBe('Not run: it was to come after c1.1, which goes on in the background.');
    steps.heard();
    run('c1.4');
    await settled();
    expect(came['c1.4']).toBeUndefined();
  });

  it('beside something that is waited for whole, not before that has ended; then at once. Nothing is looked at meanwhile', async () => {
    const { run, came, timeUp, settled, end } = world();
    run('c1.1');
    run('c1.2', true);
    timeUp('c1.1');
    await settled();
    expect([came, vi.getTimerCount()]).toEqual([{}, 0]);
    end('c1.2');
    await settled();
    expect(came).toEqual({ 'c1.1': 'goes on: time', 'c1.2': 'ended' });
  });

  it('one beside it that ends holds it no longer', async () => {
    const { run, came, timeUp, settled, end } = world();
    run('c1.1');
    run('c1.2');
    timeUp('c1.1');
    end('c1.2');
    await settled();
    expect(came).toEqual({ 'c1.1': 'goes on: time', 'c1.2': 'ended' });
  });
});

describe('with words that wait for it', () => {
  it('whichever comes first lets go of it, and is the reason', async () => {
    const early = world();
    early.run('c1.1');
    vi.advanceTimersByTime(100 * SECOND);
    early.steps.spoke();
    await vi.advanceTimersByTimeAsync(5 * SECOND);
    expect(early.came).toEqual({ 'c1.1': 'goes on: heard' });

    const late = world();
    late.run('c1.1');
    vi.advanceTimersByTime(118 * SECOND);
    late.steps.spoke();
    await vi.advanceTimersByTimeAsync(2 * SECOND);
    late.timeUp('c1.1');
    await late.settled();
    expect(late.came).toEqual({ 'c1.1': 'goes on: time' });
    // Nothing is left to come of the words.
    await vi.advanceTimersByTimeAsync(10 * SECOND);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('taken back, they leave its time as it was', async () => {
    const { steps, run, came, timeUp, settled } = world();
    run('c1.1');
    steps.spoke();
    steps.unsaid();
    await vi.advanceTimersByTimeAsync(60 * SECOND);
    expect(came).toEqual({});
    timeUp('c1.1');
    await settled();
    expect(came).toEqual({ 'c1.1': 'goes on: time' });
  });
});
