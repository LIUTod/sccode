/** A part of the window that cannot be drawn, and what an older service still at work leaves out. */

import { createElement } from 'react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Port } from './storekit.ts';

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
beforeAll(async () => {
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  ({ act } = await import('react'));
  await import('./store.ts');
  port = attach();
  await answers(port);
});
afterAll(() => vi.unstubAllGlobals());

const drawn = async (part: Parameters<typeof createElement>[0]): Promise<PageElement> => {
  const { createRoot } = await import('react-dom/client');
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  await act(async () => createRoot(place as never).render(createElement('div', null, createElement('p', null, 'the rest'), createElement(part as never))));
  return place;
};

it('a part that cannot be drawn says so in its place, with why, and is drawn again when asked; the rest stays', async () => {
  const { Caught } = await import('./caught.tsx');
  const told = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  let broken = true;
  const Part = () => {
    if (broken) throw new Error('nothing to read');
    return createElement('p', null, 'the part');
  };
  const place = await drawn(() => createElement(Caught, null, createElement(Part)));
  expect(place.textContent).toContain('the rest');
  expect(place.textContent).toContain('nothing to read');
  broken = false;
  await act(async () => place.querySelectorAll('button')[0]!.click());
  expect(place.textContent).toBe('the restthe part');
  told.mockRestore();
});

/** Said by the service of 1.0.1, which stays until its work is done while the window is newer. */
describe('an older service still at work', () => {
  it('words set for after the turn are shown', async () => {
    const { waitRows } = await import('./waitrows.ts');
    const later = [{ n: 1, text: 'and then this', files: 0 }] as unknown as Parameters<typeof waitRows>[0]['later'];
    expect(waitRows({ spoken: [], later, asked: [], lines: [], idle: false }).map(({ text, parts }) => ({ text, parts }))).toEqual([{ text: 'and then this', parts: [] }]);
  });

  it('what was used is shown', async () => {
    const { Usage } = await import('./windows/usage.tsx');
    const total = { tokens: 900, read: 800, written: 100, cached: 300, kept: 0, turns: 1 };
    const place = await drawn(Usage);
    await act(() => answers(port, { said: { usage: { usage: { days: [{ day: '2026-12-26', ...total }], total, models: [{ model: 'm', tokens: 900 }], projects: [], sessions: [], today: { tokens: 900, turns: 1, sessions: [] } } } } }));
    expect(place.textContent).toContain('900');
  });

  it('how it grows cannot be said', async () => {
    const { growth, useGrowth } = await import('./growth.ts');
    await drawn(() => (useGrowth('view', true), null));
    await act(() => answers(port, { said: { growth: { growth: { seed: { path: '/home/seed.md', text: 'a' }, drafting: { state: 'on', notes: 0, of: 5, turns: 0, turnsOf: 20 }, ended: [] } } } }));
    expect(growth.get().view).toBeNull();
  });
});
