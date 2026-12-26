import { describe, expect, it } from 'vitest';

import { standstill } from './standstill.ts';

describe('a window that drew nothing for a while', () => {
  it('the page at rest meanwhile: the computer\'s, beyond what may pass between two frames', () => {
    expect(standstill([[100, 540]], [])).toEqual({ own: 0, others: 390 });
    expect(standstill([[0, 16], [16, 33], [33, 83]], [])).toEqual({ own: 0, others: 0 });
  });

  it('the page at work meanwhile: its own', () => {
    expect(standstill([[100, 540]], [[105, 535]])).toEqual({ own: 430, others: 0 });
    expect(standstill([[100, 540]], [[100, 220], [300, 420]])).toEqual({ own: 240, others: 150 });
  });

  it('only what a task has in common with the standstill counts', () => {
    expect(standstill([[100, 400]], [[0, 150], [380, 900], [1000, 1200]])).toEqual({ own: 70, others: 180 });
  });
});
