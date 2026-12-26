/** A canvas whose drawing is lost and comes back. */

import { expect, it } from 'vitest';

import { drawnAgain } from './drawnagain.ts';

it('is out of sight while it cannot be drawn on, and drawn once it can', () => {
  const canvas = Object.assign(new EventTarget(), { style: { visibility: '' } }) as unknown as HTMLCanvasElement;
  let drawn = 0;
  const end = drawnAgain(canvas, () => (drawn += 1));
  canvas.dispatchEvent(new Event('contextlost'));
  expect([canvas.style.visibility, drawn]).toEqual(['hidden', 0]);
  canvas.dispatchEvent(new Event('contextrestored'));
  expect([canvas.style.visibility, drawn]).toEqual(['', 1]);
  end();
  canvas.dispatchEvent(new Event('contextlost'));
  expect([canvas.style.visibility, drawn]).toEqual(['', 1]);
});
