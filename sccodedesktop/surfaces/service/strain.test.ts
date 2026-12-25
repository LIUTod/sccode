/** What the log says of a process that answered nothing for a while, or took much memory; and when it says nothing. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { watchStrain, type StrainSetup } from './strain.ts';

const undo: (() => void)[] = [];
afterEach(() => {
  for (const one of undo.splice(0)) one();
  vi.useRealTimers();
});
/** `ms` of computing in one go. */
const compute = (ms: number): void => {
  for (const end = performance.now() + ms; performance.now() < end; );
};
const wait = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
function watching(more: Partial<StrainSetup>): { readonly said: string[]; readonly strain: ReturnType<typeof watchStrain> } {
  const said: string[] = [];
  const strain = watchStrain({ log: (line) => said.push(line), who: 'the service', running: () => 'turns 1', memory: () => ({}), muchMb: 1000, ...more });
  undo.push(strain.rest);
  return { said, strain };
}

describe('a process that answers nothing', () => {
  it.each([['its loop says how long it waited', () => performance.eventLoopUtilization().idle], ['its loop does not say', undefined]])('is written down with how long, how much of it was computing, and what was at work: %s', async (_name, waited) => {
    const { said, strain } = watching({ everyMs: 10, heldMs: 200, ...(waited === undefined ? {} : { waited }) });
    strain.look();
    await wait(30);
    compute(400);
    await wait(30);
    expect(said).toEqual([expect.stringMatching(/^the service answered nothing for 0\.[3-9] s, computing for \d\.\d s: turns 1$/)]);
  });

  it('a computer that slept, and a timer the system held back, are not that', () => {
    vi.useFakeTimers();
    let [at, idle] = [0, 0];
    const { said, strain } = watching({ now: () => at, waited: () => idle });
    strain.look();
    [at, idle] = [8 * 3_600_000, 8 * 3_600_000 - 5];
    vi.advanceTimersByTime(1000);
    expect(said).toEqual([]);
    // A loop that does not say: rested when the computer goes to sleep, it begins anew after.
    const other = watching({ now: () => at });
    other.strain.look();
    other.strain.rest();
    at += 8 * 3_600_000;
    other.strain.look();
    at += 1000;
    vi.advanceTimersByTime(1000);
    expect(other.said).toEqual([]);
  });

  it('one that stutters fills no log: within a minute only a longer one is written', () => {
    vi.useFakeTimers();
    let at = 0;
    const { said, strain } = watching({ now: () => at });
    const hold = (ms: number): void => {
      strain.look();
      at += 1000 + ms;
      vi.advanceTimersByTime(1000);
    };
    for (const ms of [2500, 2100, 2500, 4000, 3000]) hold(ms);
    expect(said.map((line) => /for (\S+) s,/.exec(line)?.[1])).toEqual(['2.5', '4.0']);
    at += 60_000;
    strain.rest();
    hold(2200);
    expect(said).toHaveLength(3);
  });
});

it('much memory is written once, and again only after it was well below', () => {
  vi.useFakeTimers();
  let mb = 300;
  const { said, strain } = watching({ memory: () => ({ 'the service': mb }) });
  for (const now of [300, 1200, 1500, 900, 1300, 700, 1100.4]) {
    mb = now;
    strain.look();
    vi.advanceTimersByTime(10_000);
  }
  expect(said).toEqual(['the service takes 1200 MB of memory: turns 1', 'the service takes 1100 MB of memory: turns 1']);
});

it('with nothing going on there is no timer', () => {
  vi.useFakeTimers();
  const { strain } = watching({});
  expect(vi.getTimerCount()).toBe(0);
  strain.look();
  vi.advanceTimersByTime(5_000);
  strain.look();
  vi.advanceTimersByTime(9_000);
  expect(vi.getTimerCount()).toBe(1);
  vi.advanceTimersByTime(1_000);
  expect(vi.getTimerCount()).toBe(0);
});
