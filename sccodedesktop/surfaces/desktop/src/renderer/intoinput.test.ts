/** What is given back to a session's input is seen there, however many sessions are given something at once. */

import { createElement } from 'react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { atLeast } from '../../../../limits.ts';
import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard } from './storekit.ts';

let page: Page;
beforeAll(() => {
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
});
afterAll(() => vi.unstubAllGlobals());

it('words given back to two sessions in one moment are both seen: in the one in front at once, in the other when it comes to the front', async () => {
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { actions } = await import('./store.ts');
  const { giveBack } = await import('./inputs.ts');
  const { Composer } = await import('./composer.tsx');
  const port = attach();
  await answers(port);
  for (const id of ['b', 'a']) {
    const opened = actions.open(id);
    await answers(port);
    await opened;
  }
  await act(async () => createRoot(page.root as never).render(createElement(Composer)));
  const box = (): string => (page.root as unknown as { querySelector(of: string): (PageElement & { value: string }) | null }).querySelector('textarea')!.value;
  await act(async () => {
    giveBack('a', { text: 'for a' }, { stays: true });
    giveBack('b', { text: 'for b' }, { stays: true });
  });
  expect(box()).toBe('for a');
  await act(async () => void actions.open('b'));
  expect(box()).toBe('for b');
}, atLeast(20_000));
