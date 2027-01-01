/** The page tests are drawn in: a window that was taken down does nothing more. */

import { afterEach, expect, it, vi } from 'vitest';

import { openPage } from './pagekit.ts';

afterEach(() => vi.unstubAllGlobals());

it('what a window was to do later is done while it is there, and not once it is gone', async () => {
  openPage();
  const did: string[] = [];
  await new Promise<void>((done) => void window.setTimeout((what: string) => (did.push(what), done()), 0, 'there'));
  window.setTimeout(() => did.push('gone'), 0);
  vi.unstubAllGlobals();
  await new Promise((done) => setTimeout(done, 20));
  expect(did).toEqual(['there']);
});
