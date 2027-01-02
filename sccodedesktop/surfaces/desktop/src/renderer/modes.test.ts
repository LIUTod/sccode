/** What the permission menu says of each tier stands on one line, whatever draws it. */

import { readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

import { MODES, TIERS } from './modes.ts';

it('the menu may grow as wide as its longest line: Chinese characters and marks are one em each in every system\'s font', () => {
  const css = readFileSync(new URL('./styles/app.css', import.meta.url), 'utf8');
  const most = Number(/\.pop\.mode \{[^}]*max-width: min\(100%, (\d+)px\)/.exec(css)![1]);
  // The text at 12px; beside it the padding of the menu and of a row, an icon and a mark of 16px, and the two gaps.
  const needs = TIERS.map((tier) => MODES[tier].short.length * 12 + 2 * 8 + 2 * 8 + 2 * 16 + 2 * 8);
  expect(Math.max(...needs)).toBe(428);
  expect(most).toBeGreaterThanOrEqual(Math.max(...needs));
});
