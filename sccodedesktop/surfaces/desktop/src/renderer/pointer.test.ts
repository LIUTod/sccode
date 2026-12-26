/** An agent's pointer over the picture of a page: when it comes, glides, rests and goes, and what stands beside it. */

import { describe, expect, it } from 'vitest';

import type { ActView, StepView } from '@sccode/session/requests/browser';

import { besideAt, follow, GOES_MS, glideFor, nextAt, outlined, RESTS_MS, saidOf, SEEN_MS, type Shown, type Told } from './pointer.ts';

const SIZE = { width: 1280, height: 900 };
const step = (more: Partial<StepView> = {}): StepView => ({ id: 7, what: 'click', page: 1, name: '立即购买', state: 'running', at: '', ...more });
const act = (more: Partial<ActView> = {}): ActView => ({ page: 1, n: 1, step: 7, x: 100, y: 100, box: { x: 60, y: 80, width: 80, height: 40 }, presses: 0, down: false, now: true, ...more });
const told = (its: ActView | undefined, more: Partial<Told> = {}): Told => ({ act: its, step: step(), size: SIZE, scale: 0.5, busy: true, hidden: false, ...more });
/** Each telling at its time, one after another. */
const after = (...all: readonly (readonly [number, Told])[]): Shown | undefined => all.reduce<Shown | undefined>((was, [at, one]) => follow(was, one, at), undefined);

describe('where an agent\'s pointer is', () => {
  it('comes at the place of the first act, glides to the next from where it was, longer the further, never long', () => {
    const first = after([0, told(act())]);
    expect(first).toMatchObject({ act: { x: 100, y: 100 }, glide: 0 });
    const next = after([0, told(act())], [500, told(act({ n: 2, x: 500 }))]);
    expect(next).toMatchObject({ act: { x: 500 }, life: first!.life });
    expect(next!.glide).toBe(glideFor(200));
    expect(glideFor(0)).toBe(0);
    expect(glideFor(20)).toBeGreaterThan(80);
    expect(glideFor(900)).toBeGreaterThan(glideFor(200));
    expect(glideFor(5000)).toBeLessThanOrEqual(260);
  });

  it('of several acts one after another the latest is all there is', () => {
    const last = after([0, told(act())], [10, told(act({ n: 2, x: 300 }))], [15, told(act({ n: 3, x: 700, now: false }))], [20, told(act({ n: 4, x: 900 }))]);
    expect(last).toMatchObject({ act: { n: 4, x: 900 }, rests: false });
    expect(last?.over).toBeUndefined();
    expect(nextAt(last!, true)).toBeUndefined();
  });

  it('a press makes one ring where it was, begun once the pointer is about there; another press another ring', () => {
    const one = after([0, told(act())], [1000, told(act({ n: 2, x: 700 }))], [1010, told(act({ n: 2, x: 700, presses: 1, down: true }))]);
    expect(one!.ring).toMatchObject({ x: 700, y: 100 });
    expect(one!.ring!.after).toBeGreaterThan(0);
    expect(one!.ring!.after).toBeLessThan(one!.glide / 2);
    // The way of a drag leaves the ring where the press was.
    const held = follow(one, told(act({ n: 2, x: 900, presses: 1, down: true })), 1100);
    expect(held).toMatchObject({ act: { x: 900 }, ring: { x: 700, key: one!.ring!.key } });
    expect(follow(held, told(act({ n: 2, x: 900, presses: 1 })), 1200)!.ring!.key).toBe(one!.ring!.key);
    const again = follow(held, told(act({ n: 2, x: 900, presses: 2 })), 1300);
    expect(again!.ring).toMatchObject({ x: 900, after: 0 });
    expect(again!.ring!.key).not.toBe(one!.ring!.key);
    // Seen first when it was pressed already.
    expect(after([0, told(act({ presses: 1 }))])!.ring).toMatchObject({ x: 100, after: 0 });
    expect(after([0, told(act())])!.ring).toBeUndefined();
  });

  it('goes with what it drags once its place changes while it is held; to the next act it glides, also when that is pressed by the time it is told', () => {
    const pressed = after([0, told(act())], [1000, told(act({ n: 2, x: 700, presses: 1, down: true }))]);
    expect(pressed).toMatchObject({ glide: glideFor(300), drags: false });
    expect(follow(pressed, told(act({ n: 2, x: 700, presses: 1 })), 1050)).toMatchObject({ drags: false });
    const drawn = follow(pressed, told(act({ n: 2, x: 720, presses: 1, down: true })), 1050);
    expect(drawn).toMatchObject({ drags: true });
    // Its last place may be told with the button let go of.
    expect(follow(drawn, told(act({ n: 2, x: 740, presses: 1 })), 1100)).toMatchObject({ act: { x: 740 }, drags: true });
    expect(follow(drawn, told(act({ n: 3, x: 100, presses: 1, down: true })), 1200)).toMatchObject({ drags: false });
    // Moved without being held, as when what it is on is scrolled.
    expect(follow(after([0, told(act())]), told(act({ x: 300 })), 100)).toMatchObject({ drags: false });
  });

  it('its act over, it is seen for a moment, rests while the agent goes on, and goes; without the agent it goes at once after that moment', () => {
    const over = after([0, told(act())], [300, told(act({ now: false }))]);
    expect(over).toMatchObject({ over: 300, rests: false });
    expect(nextAt(over!, true)).toBe(300 + SEEN_MS);
    const rests = follow(over, told(act({ now: false })), 300 + SEEN_MS);
    expect(rests).toMatchObject({ rests: true, over: 300 });
    expect(rests!.going).toBeUndefined();
    expect(nextAt(rests!, true)).toBe(300 + RESTS_MS);
    const goes = follow(rests, told(act({ now: false })), 300 + RESTS_MS);
    expect(goes!.going).toBe(300 + RESTS_MS);
    expect(nextAt(goes!, true)).toBe(300 + RESTS_MS + GOES_MS);
    expect(follow(goes, told(act({ now: false })), 300 + RESTS_MS + GOES_MS)).toBeUndefined();
    // The turn over while it rests, and while it is still seen.
    expect(follow(rests, told(act({ now: false }), { busy: false }), 2000)!.going).toBe(2000);
    const done = follow(over, told(act({ now: false }), { busy: false }), 400);
    expect(done!.going).toBeUndefined();
    expect(nextAt(done!, false)).toBe(300 + SEEN_MS);
    expect(follow(done, told(act({ now: false }), { busy: false }), 300 + SEEN_MS)!.going).toBe(300 + SEEN_MS);
  });

  it('gone at once when the person takes the pages, and not back for the same act once that is over', () => {
    const there = after([0, told(act())]);
    expect(follow(there, told(act(), { hidden: true }), 10)).toBeUndefined();
    expect(follow(undefined, told(act({ now: false })), 20)).toBeUndefined();
    // Nor does a window opened later show an act of before.
    expect(after([0, told(act({ now: false }))])).toBeUndefined();
  });

  it('goes with its page: none told any more, or the page laid out anew; the next act comes afresh, without a glide', () => {
    const there = after([0, told(act())]);
    const left = follow(there, told(undefined), 100);
    expect(left!.going).toBe(100);
    expect(follow(left, told(undefined), 100 + GOES_MS)).toBeUndefined();
    const next = follow(left, told(act({ n: 2, x: 800 })), 150);
    expect(next).toMatchObject({ glide: 0, act: { x: 800 } });
    expect(next!.going).toBeUndefined();
    expect(next!.life).not.toBe(there!.life);
    expect(follow(there, told(act(), { size: { width: 700, height: 900 } }), 100)!.going).toBe(100);
    // The picture drawn larger or smaller changes nothing.
    expect(follow(there, told(act(), { scale: 0.9 }), 100)).toMatchObject({ glide: 0, act: { x: 100 } });
  });
});

describe('what stands beside it', () => {
  it('the thing is outlined while it is acted on; what is dragged only until it is moved', () => {
    const box = act().box;
    const seen = after([0, told(act({ presses: 1 }))], [300, told(act({ presses: 1, now: false }))])!;
    expect(outlined(seen)).toEqual(box);
    expect(outlined(follow(seen, told(act({ presses: 1, now: false })), 300 + SEEN_MS)!)).toBeUndefined();
    const drags = { step: step({ what: 'drag' }) };
    const before = after([0, told(act(), drags)])!;
    expect(outlined(before)).toEqual(box);
    expect(outlined(follow(before, told(act({ presses: 1, down: true }), drags), 10)!)).toBeUndefined();
  });

  it('the words of the steps; what was typed is not repeated; a member by its name', () => {
    expect(saidOf(step())).toEqual({ what: '点击「立即购买」' });
    expect(saidOf(step({ what: 'type', name: '密码', text: '' }))).toEqual({ what: '输入' });
    expect(saidOf(step({ what: 'type', name: '邮箱', text: 'demo@example.com' }))).toEqual({ what: '输入' });
    expect(saidOf(step({ what: 'scroll', name: undefined as never, member: '校对' }))).toEqual({ who: '校对', what: '滚动' });
    expect(saidOf(undefined)).toBeUndefined();
  });

  it('stays in the picture: on the side with more room, over the pointer near the lower edge, never wider than there is room', () => {
    for (const { width, height } of [{ width: 300, height: 210 }, { width: 640, height: 450 }, { width: 1400, height: 980 }]) {
      for (const x of [0, 1, width * 0.3, width / 2, width * 0.51, width - 1, width]) {
        for (const y of [0, height / 2, height - 30, height]) {
          const { left, right, top, bottom, maxWidth } = besideAt({ x, y }, { width, height });
          const from = left !== undefined ? x + left : x - right! - maxWidth;
          expect(from).toBeGreaterThanOrEqual(0);
          expect(from + maxWidth).toBeLessThanOrEqual(width);
          expect(maxWidth).toBeGreaterThanOrEqual(100);
          const over = top !== undefined ? y + top : y - bottom! - 20;
          expect(over).toBeGreaterThanOrEqual(0);
          expect(over + 20).toBeLessThanOrEqual(height);
        }
      }
    }
  });
});
