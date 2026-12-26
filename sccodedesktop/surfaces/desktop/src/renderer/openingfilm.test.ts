/** The opening by its clock: one line at a time, the mark whole before the page comes, and in its place at the end. */

import { describe, expect, it } from 'vitest';

import { covers, draw, END, fits, FLY, line, LINES, type Place } from './openingfilm.ts';

const INKS = { ink: '#12151c', light: '#1f5ae0', glow: 0.3 };
/** What is drawn, as the arcs and lines asked for. */
function drawn(t: number, home?: Place, [width, height] = [1000, 860]): { readonly arcs: { x: number; y: number; r: number; alpha: number; kind: 'stroke' | 'fill' }[]; readonly to: number } {
  const arcs: { x: number; y: number; r: number; alpha: number; kind: 'stroke' | 'fill' }[] = [];
  let [at, to]: [{ x: number; y: number; r: number } | undefined, number] = [undefined, 0];
  const paper = {
    globalAlpha: 1,
    clearRect: () => undefined, save: () => undefined, restore: () => undefined, clip: () => undefined, moveTo: () => undefined,
    beginPath: () => (at = undefined),
    arc: (x: number, y: number, r: number) => (at = { x, y, r }),
    lineTo: (x: number) => (to = Math.max(to, x)),
    stroke: () => at !== undefined && arcs.push({ ...at, alpha: paper.globalAlpha, kind: 'stroke' }),
    fill: () => at !== undefined && arcs.push({ ...at, alpha: paper.globalAlpha, kind: 'fill' }),
    createRadialGradient: () => ({ addColorStop: () => undefined }),
    createLinearGradient: () => ({ addColorStop: () => undefined }),
  };
  draw(paper as unknown as CanvasRenderingContext2D, width, height, t, INKS, home);
  return { arcs, to };
}

describe('the opening', () => {
  it('says one line at a time, the last with the mark whole, and none on its way', () => {
    expect(LINES.every(([from, to], at) => from < to && to <= (LINES[at + 1]?.[0] ?? FLY))).toBe(true);
    expect([0, 1.4, 2.5, 4, 6.5, 8.5, FLY].map((t) => line(t).at)).toEqual([-1, 0, -1, 1, 2, 3, -1]);
    expect(drawn(8.5).arcs).toHaveLength(2);
    for (let t = 0; t <= END; t += 0.05) expect(line(t).there).toBeGreaterThanOrEqual(0);
  });

  it('holds the light behind the rings until their openings are in line, then lets it out to the edge of the window', () => {
    expect([1, 3, 5].map((t) => drawn(t).to)).toEqual([0, 0, 0]);
    expect(drawn(6.4).to).toBeGreaterThan(500);
    expect(drawn(7).to).toBeGreaterThanOrEqual(1000);
    expect(drawn(7, undefined, [2400, 860]).to).toBeGreaterThanOrEqual(2400);
  });

  it('ends as the mark of the page, in its place and size, with nothing left over the page', () => {
    const home = { x: 146, y: 221, unit: 2 };
    const { arcs } = drawn(END, home);
    expect(arcs).toHaveLength(2);
    const [ring, dot] = arcs as [(typeof arcs)[number], (typeof arcs)[number]];
    expect([ring.x, ring.y, ring.r, ring.alpha, dot.x, dot.y, dot.r, dot.alpha].map((one) => Math.round(one * 1000) / 1000)).toEqual([146, 221, 12.4, 1, 158.592, 221, 2.6, 1]);
    expect([covers(FLY), covers(END)]).toEqual([1, 0]);
  });

  it('without such a page goes with what covers it', () => {
    expect(drawn(END).arcs.every((one) => one.alpha === 0)).toBe(true);
  });

  it('has room for its rings in every window', () => {
    for (const [width, height] of [[380, 420], [380, 900], [1000, 860], [2400, 500], [3000, 2000]] as const) {
      const { size, x, y } = fits(width, height);
      expect([x - 212 * size, y - 212 * size, height - (y + 212 * size)].every((room) => room > 0)).toBe(true);
    }
  });
});
