import { describe, expect, it } from 'vitest';

import { rowAt } from './windowed.tsx';

describe('a long list drawn in part', () => {
  it('finds the row at a height, whatever the heights are', () => {
    const tops = [0, 30, 66, 102, 132, 168];
    expect([-50, 0, 29, 30, 65, 66, 131, 132, 167, 168, 900].map((y) => rowAt(tops, y))).toEqual([0, 0, 0, 1, 1, 2, 3, 4, 4, 4, 4]);
    expect(rowAt([0], 40)).toBe(0);
  });
});
