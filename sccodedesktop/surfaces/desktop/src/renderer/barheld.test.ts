import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { holdBar } from './barheld.ts';

type Moved = (event: { clientX: number; clientY: number }) => void;
let hears: Moved[] = [];
beforeEach(() => {
  vi.useFakeTimers();
  hears = [];
  vi.stubGlobal('window', {
    setTimeout,
    clearTimeout,
    addEventListener: (_name: string, one: Moved) => hears.push(one),
    removeEventListener: (_name: string, one: Moved) => (hears = hears.filter((its) => its !== one)),
  });
});
afterEach(() => (vi.useRealTimers(), vi.unstubAllGlobals()));
const row = (): HTMLElement => ({ dataset: {} }) as HTMLElement;
const move = (clientX: number, clientY: number): void => [...hears].forEach((one) => one({ clientX, clientY }));

it('is held while the pointer rests, and let go as it goes on', () => {
  const its = row();
  holdBar(its, { clientX: 100, clientY: 60 });
  move(102, 61);
  expect(its.dataset).toHaveProperty('held');
  move(100, 70);
  expect(its.dataset).not.toHaveProperty('held');
  expect(hears).toEqual([]);
});

it('is let go by itself, the last press counting', () => {
  const its = row();
  holdBar(its, { clientX: 100, clientY: 60 });
  vi.advanceTimersByTime(1500);
  holdBar(its, { clientX: 100, clientY: 60 });
  vi.advanceTimersByTime(1500);
  expect(its.dataset).toHaveProperty('held');
  expect(hears).toHaveLength(1);
  vi.advanceTimersByTime(600);
  expect(its.dataset).not.toHaveProperty('held');
  expect(hears).toEqual([]);
});
