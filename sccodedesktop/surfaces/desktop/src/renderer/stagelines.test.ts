import { describe, expect, it } from 'vitest';

import { lineTo } from './stagelines.ts';

const lead = { x: 400, y: 0, w: 264, h: 52 };
const gaps = (points: readonly (readonly [number, number])[]): number => Math.max(...points.slice(1).map(([x, y], n) => Math.hypot(x - points[n]![0], y - points[n]![1])));

describe('a line from the agent to a card', () => {
  it('goes from under the agent to the top of the card, without a break, wherever the card stands', () => {
    for (const x of [0, 300, 428, 431, 440, 900]) {
      const points = lineTo('across', lead, { x, y: 96, w: 208, h: 204 });
      expect(points[0]).toEqual([532, 52]);
      expect(points.at(-1)).toEqual([x + 104, 96]);
      expect(gaps(points)).toBeLessThan(3);
      expect(points.every(([, y]) => y >= 52 && y <= 96)).toBe(true);
    }
  });
  it('under each other: down from the agent and in at the middle of the card', () => {
    const points = lineTo('down', { ...lead, x: 16 }, { x: 68, y: 200, w: 400, h: 104 });
    expect([points[0], points.at(-1)]).toEqual([[42, 52], [68, 252]]);
    expect(gaps(points)).toBeLessThan(3);
  });
});
