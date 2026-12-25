/** When a repository is asked how it stands: at once where it is looked at or was changed here, never all the time. */

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { reads } from './gitreads.ts';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] }));
afterEach(() => void vi.useRealTimers());

/** Repositories that take so long to say; what was asked, and when it was answered. */
function repositories(takes: Readonly<Record<string, number>>) {
  const moves: Record<string, number> = {};
  const [asked, said]: [string[], [string, number][]] = [[], []];
  const from = performance.now();
  const its = reads(
    async (path) => {
      asked.push(path);
      await new Promise<void>((done) => setTimeout(done, takes[path] ?? 0));
      said.push([path, Math.round(performance.now() - from)]);
    },
    (path) => moves[path],
  );
  return { ...its, asked, said, moved: (path: string) => (moves[path] = (moves[path] ?? 0) + 1) };
}
const always = (): boolean => true;
const pass = (ms: number): Promise<unknown> => vi.advanceTimersByTimeAsync(ms);

it('one that is slow is asked again at once after something was done to it here', async () => {
  const { each, asked, moved } = repositories({ big: 500 });
  void each(['big'], always);
  await pass(600);
  moved('big');
  void each(['big'], always);
  await pass(1);
  expect(asked).toEqual(['big', 'big']);
});

it('also where it was done while it was being read', async () => {
  const { each, asked, moved } = repositories({ big: 2000 });
  void each(['big'], always);
  await pass(1000);
  moved('big');
  void each(['big'], always);
  await pass(1100);
  expect(asked).toEqual(['big', 'big']);
});

it('asked for many times while it rests, a slow one is read once, when its rest is over', async () => {
  const { each, asked } = repositories({ big: 500 });
  void each(['big'], always);
  await pass(600);
  for (let n = 0; n < 100; n += 1) {
    void each(['big'], always);
    await pass(100);
  }
  expect(asked.length).toBeGreaterThan(1);
  expect(asked.length).toBeLessThanOrEqual(4);
  const had = asked.length;
  await pass(60_000);
  expect(asked.length).toBeLessThanOrEqual(had + 1);
});

it('nothing is read once nobody wants it', async () => {
  const { each, asked } = repositories({ big: 500 });
  let wanted = true;
  void each(['big'], () => wanted);
  await pass(600);
  void each(['big'], () => wanted);
  wanted = false;
  await pass(60_000);
  expect(asked).toEqual(['big']);
});

it('the one looked at waits for no other, and is not read a second time for the list it stands in', async () => {
  const { each, one, asked, said } = repositories({ slow: 1500, slower: 1500, mine: 5 });
  void each(['slow', 'slower', 'mine'], always);
  void one('mine');
  await pass(4000);
  expect(said[0]).toEqual(['mine', 5]);
  expect(asked.filter((path) => path === 'mine')).toHaveLength(1);
});

it('the one looked at is read each time it may have changed, however slow it is', async () => {
  const { one, asked } = repositories({ mine: 2000 });
  void one('mine');
  await pass(2100);
  void one('mine');
  expect(asked).toEqual(['mine', 'mine']);
});
