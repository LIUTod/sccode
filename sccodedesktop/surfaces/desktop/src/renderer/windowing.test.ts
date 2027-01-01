import { readdirSync, readFileSync } from 'node:fs';

import { describe, expect, it } from 'vitest';

import { GAPS, roomsOf, Rows, spanAt, spanAtEnd, together } from './windowing.ts';

/** Rows of 100, 200, 300 and so on again, 10 apart. */
const rows = (count: number): Rows => new Rows(count, 10, (at) => 100 * ((at % 3) + 1));
/** Added up one by one. */
const topOf = (all: Rows, row: number): number => {
  let top = 0;
  for (let at = 0; at < row; at += 1) top += all.heightOf(at) + all.gap;
  return top;
};

describe('where the rows stand', () => {
  it('is what adding them up one by one gives, before and after some are measured', () => {
    const all = new Rows(1000, 14, (at) => 20 + ((at * 37) % 400));
    const right = (): void => {
      for (const at of [0, 1, 2, 3, 63, 64, 65, 500, 999, 1000]) {
        const top = topOf(all, at);
        expect(all.topOf(at)).toBe(top);
        expect(all.begunBy(top)).toBe(at);
        expect(all.begunBy(top + 0.5)).toBe(at);
        if (at > 0) expect(all.begunBy(top - 0.5)).toBe(at - 1);
      }
    };
    right();
    for (const at of [0, 7, 64, 500, 999]) all.measured(at, 900 + at);
    right();
    expect([all.heightOf(500), all.begunBy(-5), all.begunBy(1e9)]).toEqual([1400, 0, 1000]);
  });

  it('is found without going through them: a session of tens of thousands costs what a short one does', () => {
    let asked = 0;
    const all = new Rows(50_000, 14, () => (asked += 1, 80));
    expect(asked).toBe(50_000);
    const looks: number[] = [];
    const heightOf = all.heightOf.bind(all);
    all.heightOf = (at) => (looks.push(at), heightOf(at));
    const span = spanAt(all, 2_000_000, 900, undefined);
    spanAt(all, 2_000_400, 900, span);
    roomsOf(all, span);
    spanAtEnd(all, 900);
    // Only from the end back, for the rows drawn there.
    expect(looks.length).toBeLessThan(60);
  });
});

describe('which rows are drawn', () => {
  it('those in view and about a screen and a half around; far fewer than there are', () => {
    const all = rows(3000);
    const top = topOf(all, 1500);
    const span = spanAt(all, top, 800, undefined);
    expect(topOf(all, span.from)).toBeLessThanOrEqual(top - 1000);
    expect(topOf(all, span.to)).toBeGreaterThanOrEqual(top + 800 + 1000);
    expect(span.to - span.from).toBeLessThan(25);
  });

  it('the same rows while the view moves within them, others once it comes near their edge', () => {
    const all = rows(3000);
    const top = topOf(all, 1500);
    const span = spanAt(all, top, 800, undefined);
    expect(spanAt(all, top + 300, 800, span)).toBe(span);
    const moved = spanAt(all, top + 1200, 800, span);
    expect(moved).not.toBe(span);
    expect(moved.from).toBeGreaterThan(span.from);
  });

  it('gone somewhere else at once, only what is in view and close to it; more as the view moves on from there', () => {
    const all = rows(3000);
    const near = spanAt(all, topOf(all, 100), 800, undefined);
    const top = topOf(all, 2000);
    const span = spanAt(all, top, 800, near);
    expect(topOf(all, span.from)).toBeLessThanOrEqual(top - 400);
    expect(topOf(all, span.to)).toBeGreaterThanOrEqual(top + 800 + 400);
    expect(span.to - span.from).toBeLessThan(11);
    const on = spanAt(all, top + 60, 800, span);
    expect(topOf(all, on.to)).toBeGreaterThanOrEqual(top + 800 + 1200);
    expect(on.from).toBeLessThanOrEqual(span.from);
  });

  it('dragged past: hardly more than what is in view, however it moves on, until it rests', () => {
    const all = rows(3000);
    let span = spanAt(all, topOf(all, 100), 800, undefined);
    for (const at of [900, 1700, 1702, 2500]) {
      const top = topOf(all, at);
      span = spanAt(all, top, 800, span, true);
      expect(topOf(all, span.from)).toBeLessThanOrEqual(top);
      expect(topOf(all, span.to)).toBeGreaterThanOrEqual(top + 800);
      expect(span.to - span.from).toBeLessThan(8);
    }
    const rests = spanAt(all, topOf(all, 2500), 800, span);
    expect(topOf(all, rests.to)).toBeGreaterThanOrEqual(topOf(all, 2500) + 800 + 1200);
  });

  it('at the end: from the last row back; all of a short conversation; nothing of an empty one', () => {
    const all = rows(3000);
    const span = spanAtEnd(all, 800);
    expect(span.to).toBe(3000);
    expect(topOf(all, 3000) - topOf(all, span.from)).toBeGreaterThan(1900);
    expect(3000 - span.from).toBeLessThan(15);
    expect(spanAtEnd(rows(4), 800)).toEqual({ from: 0, to: 4 });
    expect(spanAtEnd(rows(0), 800)).toEqual({ from: 0, to: 0 });
    expect(spanAt(rows(0), 0, 800, undefined)).toEqual({ from: 0, to: 0 });
  });

  it('the first row, one longer than the view, a view past the end after rows left', () => {
    expect(spanAt(rows(3000), 0, 800, undefined).from).toBe(0);
    const long = new Rows(3, 10, () => 20_000);
    expect(spanAt(long, 30_000, 800, undefined)).toEqual({ from: 1, to: 2 });
    const left = spanAt(rows(10), topOf(rows(10), 9), 800, { from: 200, to: 220 });
    expect(left.to).toBe(10);
  });

  it('the room for the others keeps the whole as tall as it would be', () => {
    const all = rows(3000);
    const span = spanAt(all, topOf(all, 1500), 800, undefined);
    const { above, below } = roomsOf(all, span);
    let drawn = 0;
    for (let at = span.from; at < span.to; at += 1) drawn += all.heightOf(at) + all.gap;
    // Above, a gap, the rows with a gap after each, below.
    expect(above + 10 + drawn + below).toBe(topOf(all, 3000) - 10);
    expect(roomsOf(all, { from: 0, to: 3000 })).toEqual({ above: 0, below: 0 });
  });

  it('counts the room between two rows as the styles have it, however close they are set', () => {
    const style = (name: string): string => readFileSync(new URL(`styles/${name}.css`, import.meta.url), 'utf8');
    expect(/^\.col \{[^}]*\bgap: (\d+)px/m.exec(style('app'))?.[1]).toBe(String(GAPS.normal));
    for (const density of ['compact', 'relaxed'] as const) expect(new RegExp(`data-density="${density}"\\] \\{ --say-gap: (\\d+)px`).exec(style('settings'))?.[1]).toBe(String(GAPS[density]));
  });

  it('no row has a margin of its own above or below: a row is counted by its height, so what brings it nearer is within it', () => {
    const found: string[] = [];
    for (const sheet of readdirSync(new URL('styles/', import.meta.url)).filter((one) => one.endsWith('.css'))) {
      const text = readFileSync(new URL(`styles/${sheet}`, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
      for (const [, names, body] of text.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
        // What is asked of it in brackets says which row, not that it is another thing.
        let bare = names!.trim();
        while (/\([^()]*\)/.test(bare)) bare = bare.replace(/\([^()]*\)/g, '');
        if (bare.split(',').some((one) => /(?:^|\s)\.msg[\w.:-]*$/.test(one.trim())) && /(?:^|;)\s*margin(?:-top|-bottom|-block(?:-start|-end)?)?:/.test(body!)) found.push(`${sheet}: ${names!.trim()}`);
      }
    }
    expect(found).toEqual([]);
  });

  it('a selection keeps the rows it began in', () => {
    expect(together({ from: 10, to: 20 }, { from: 15, to: 40 })).toEqual({ from: 10, to: 40 });
  });
});
