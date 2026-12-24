import { describe, expect, it } from 'vitest';

import { atRest, dotAt, levelAt, moment, pace, reach, ROWS, standsAt, SWEEP_MS } from './depthfield.ts';

const COLUMNS = 52;
const lit = (edge: number): number => {
  let many = 0;
  for (let column = 0; column < COLUMNS; column += 1) for (let row = 0; row < ROWS; row += 1) if (dotAt(column, row, COLUMNS, atRest(edge)).light > 0.16) many += 1;
  return many;
};

describe('the field of dots of a level', () => {
  it('no thinking lights none, the most all of it, and every level between more than the one before', () => {
    for (const count of [2, 3, 6, 7]) {
      const lights = Array.from({ length: count }, (_, index) => reach(standsAt(index, count, COLUMNS), count, COLUMNS, true));
      expect(lights[0]).toBeCloseTo(0);
      expect(lights.at(-1)).toBeCloseTo(1);
      for (let at = 1; at < count; at += 1) expect(lit(lights[at]!)).toBeGreaterThan(lit(lights[at - 1]!));
    }
    // A model that always thinks: its least level is not nothing.
    expect(lit(reach(standsAt(0, 3, COLUMNS), 3, COLUMNS, false))).toBeGreaterThan(0);
  });
  it('every level stands on a column of dots, as far from the one before as the others, in the middle of the field', () => {
    for (const count of [1, 2, 3, 4, 5, 6, 7]) for (let index = 0; index < count; index += 1) expect((standsAt(index, count, COLUMNS) * COLUMNS - 0.5) % 1).toBeCloseTo(0);
    for (const columns of [40, 52, 53, 90]) {
      const steps = [1, 2, 3, 4, 5].map((index) => Math.round((standsAt(index, 6, columns) - standsAt(index - 1, 6, columns)) * columns));
      expect(new Set(steps).size).toBe(1);
      expect(Math.abs(standsAt(0, 6, columns) - (1 - standsAt(5, 6, columns))) * columns).toBeLessThanOrEqual(1.001);
    }
  });
  it('between the first two and the last two the light ends where the level stands', () => {
    for (const index of [1, 2, 3, 4]) expect(reach(standsAt(index, 6, COLUMNS), 6, COLUMNS, true)).toBeCloseTo(standsAt(index, 6, COLUMNS));
  });
  it('dragged from end to end the light never goes back nor jumps', () => {
    for (const [count, none] of [[2, true], [2, false], [3, true], [6, true], [6, false]] as const) {
      const [first, last] = [standsAt(0, count, COLUMNS), standsAt(count - 1, count, COLUMNS)];
      const lights = Array.from({ length: 101 }, (_, at) => reach(first + ((last - first) * at) / 100, count, COLUMNS, none));
      for (let at = 1; at < lights.length; at += 1) {
        expect(lights[at]! - lights[at - 1]!).toBeGreaterThan(0);
        expect(lights[at]! - lights[at - 1]!).toBeLessThan(0.03);
      }
    }
  });
  it('a place along it is the level that stands nearest, and past the ends the first and the last', () => {
    expect([-0.2, 0, 0.07, 0.2, 0.25, 0.55, 0.93, 1.4].map((place) => levelAt(place, 4, COLUMNS))).toEqual([0, 0, 0, 0, 1, 2, 3, 3]);
    for (const index of [0, 1, 2, 3, 4, 5]) expect(levelAt(standsAt(index, 6, COLUMNS), 6, COLUMNS)).toBe(index);
  });
  it('a change goes one way, from the old place to the new, and stays there', () => {
    for (const [from, to] of [[0.2, 0.8], [0.8, 0.2]] as const) {
      const edges = Array.from({ length: 41 }, (_, at) => moment(from, to, at * 10).edge);
      expect(edges[0]).toBeCloseTo(from);
      for (let at = 1; at < edges.length; at += 1) expect((edges[at]! - edges[at - 1]!) * (to - from)).toBeGreaterThanOrEqual(0);
      expect(moment(from, to, SWEEP_MS)).toEqual(atRest(to));
    }
  });
  it('the higher the level, the stronger its colour and the faster its flow', () => {
    const hottest = (edge: number): number => Math.max(...Array.from({ length: COLUMNS }, (_, column) => dotAt(column, 0, COLUMNS, atRest(edge)).heat));
    const [low, middle, most] = [0.2, 0.55, 1].map(hottest) as [number, number, number];
    expect(low).toBeLessThan(0.2);
    expect(middle).toBeGreaterThan(low);
    expect(most).toBeGreaterThan(0.95);
    expect(pace(1)).toBeGreaterThan(3 * pace(0.2));
  });
  it('at rest the flow changes nothing; alive it changes only what is lit', () => {
    const at = (edge: number, turned: number, life: number): unknown[] => Array.from({ length: COLUMNS }, (_, column) => dotAt(column, 2, COLUMNS, atRest(edge), turned, life));
    expect(at(0.8, 5, 0)).toEqual(at(0.8, 0, 0));
    expect(at(0.8, 5, 1)).not.toEqual(at(0.8, 0, 1));
    expect(at(0, 5, 1)).toEqual(at(0, 0, 0));
    expect(at(0.5, 5, 1).slice(27)).toEqual(at(0.5, 0, 0).slice(27));
  });
});
