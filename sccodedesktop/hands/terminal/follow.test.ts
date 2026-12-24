import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Following, FRAME_CHARACTERS, GATHER_MS, HOLD_CHARACTERS, WINDOW_CHARACTERS, type Told } from './follow.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

function follower() {
  const told: Told[] = [];
  let quiet = 0;
  let seen = 0;
  const following = new Following({
    tell: (event) => void told.push(event),
    picture: (whole) => ({ screen: whole ? 'WHOLE' : 'SCREEN', cols: 80, rows: 24, whole }),
    quietFor: () => quiet,
  });
  const size = (event: Told): number => ('data' in event ? event.data.length : 'screen' in event ? event.screen.length : 0);
  return {
    following,
    told,
    calm: (ms: number) => (quiet = ms),
    /** The window has drawn everything it was told. */
    drew: () => {
      seen = told.reduce((sum, event) => sum + size(event), 0);
      following.seen(seen);
    },
    words: () => told.flatMap((event) => ('data' in event ? [event.data] : [])).join(''),
  };
}

describe('a face following a terminal', () => {
  it('begins with a picture; what comes next is told at once, and what comes within a frame together', () => {
    const { following, told } = follower();
    following.begin();
    expect(told).toEqual([{ screen: 'WHOLE', cols: 80, rows: 24, whole: true }]);
    following.push('a');
    expect(told.at(-1)).toEqual({ data: 'a' });
    following.push('b');
    following.push('c');
    expect(told).toHaveLength(2);
    vi.advanceTimersByTime(GATHER_MS);
    expect(told.at(-1)).toEqual({ data: 'bc' });
  });

  it('a new size and a clearing come in their place between the words', () => {
    const { following, told } = follower();
    following.begin();
    following.push('a');
    following.push('b');
    following.control({ cols: 100, rows: 30 });
    following.push('c');
    vi.advanceTimersByTime(GATHER_MS);
    following.control({ cleared: true });
    expect(told.slice(1)).toEqual([{ data: 'a' }, { data: 'b' }, { cols: 100, rows: 30 }, { data: 'c' }, { cleared: true }]);
  });

  it('no more is told than the window has room for, a bounded piece a frame, nothing lost while it keeps up', () => {
    const { following, told, drew, words } = follower();
    following.begin();
    // More than its window's worth, and less than is dropped.
    const text = 'x'.repeat(FRAME_CHARACTERS * 8);
    following.push(text);
    expect((told.at(-1) as { data: string }).data).toHaveLength(FRAME_CHARACTERS);
    vi.advanceTimersByTime(GATHER_MS * 50);
    // It stops at the window's worth, and one piece over it at most, until the window says it has drawn some.
    const first = words().length;
    expect(first).toBeLessThanOrEqual((192 + 64) * 1024);
    vi.advanceTimersByTime(GATHER_MS * 50);
    expect(words()).toHaveLength(first);
    for (let round = 0; round < 8 && words().length < text.length; round += 1) {
      drew();
      vi.advanceTimersByTime(GATHER_MS * 50);
    }
    expect(words()).toBe(text);
  });

  it('a flood it cannot keep up with is not kept or sent: it is shown as pictures now and then, and whole once it is calm', () => {
    const { following, told, drew, calm, words } = follower();
    following.begin();
    drew();
    for (let n = 0; n < 40; n += 1) following.push('y'.repeat(HOLD_CHARACTERS / 4));
    const before = words().length;
    expect(before).toBeLessThanOrEqual(WINDOW_CHARACTERS);
    // The window has not drawn what it was told: nothing more goes out, however long the flood.
    vi.advanceTimersByTime(5000);
    following.push('y'.repeat(1000));
    expect(words().length).toBe(before);
    drew();
    vi.advanceTimersByTime(200);
    expect(told.at(-1)).toMatchObject({ screen: 'SCREEN', whole: false });
    // The same picture is not sent again and again while the window is still at the last one.
    const count = told.length;
    vi.advanceTimersByTime(1000);
    expect(told).toHaveLength(count);
    calm(500);
    drew();
    vi.advanceTimersByTime(200);
    expect(told.at(-1)).toMatchObject({ screen: 'WHOLE', whole: true });
    drew();
    following.push('after');
    vi.advanceTimersByTime(GATHER_MS);
    expect(told.at(-1)).toEqual({ data: 'after' });
  });

  it('the computer’s clock set back holds nothing back: neither the next words nor the next picture', () => {
    const { following, told, drew } = follower();
    following.begin();
    following.push('a');
    vi.setSystemTime(Date.now() - 3_600_000);
    following.push('b');
    vi.advanceTimersByTime(GATHER_MS);
    expect(told.at(-1)).toEqual({ data: 'b' });
    for (let n = 0; n < 5; n += 1) following.push('y'.repeat(HOLD_CHARACTERS / 4));
    drew();
    const count = told.length;
    vi.setSystemTime(Date.now() - 3_600_000);
    vi.advanceTimersByTime(300);
    expect(told.length).toBeGreaterThan(count);
    expect(told.at(-1)).toMatchObject({ screen: 'SCREEN' });
  });

  it('one that went away without a word costs nothing: no timers run for it, nothing is kept', () => {
    const { following, told } = follower();
    following.begin();
    for (let n = 0; n < 40; n += 1) following.push('y'.repeat(HOLD_CHARACTERS / 4));
    vi.advanceTimersByTime(1000);
    expect(vi.getTimerCount()).toBe(0);
    const count = told.length;
    following.push('more');
    expect(vi.getTimerCount()).toBe(0);
    following.close();
    following.seen(1_000_000);
    expect(told).toHaveLength(count);
  });
});
