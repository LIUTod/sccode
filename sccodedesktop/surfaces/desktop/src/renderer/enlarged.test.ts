/** The input over a window that has the page to itself: it is put away once its words are said, and not while others are being written in it. */

import { createElement } from 'react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import type { Notice } from '@sccode/session/protocol';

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
  const { actions } = await import('./store.ts');
  port = attach();
  await answers(port);
  void actions.open('s');
  await answers(port);
});
afterAll(() => vi.unstubAllGlobals());

const told = (notice: Notice): Promise<void> => act(async () => port.give(notice));
const spoken = (text: string, joins: boolean) => [{ at: '2026-12-27T09:00:00.000Z', who: 'person', parts: [{ type: 'text', text }], joins }] as const;

/** A turn is at work; the line at the foot is drawn, and the input stands over the window. */
async function inputOver() {
  const { createRoot } = await import('react-dom/client');
  const { LineFoot, over } = await import('./enlarged.tsx');
  const { getState } = await import('./store.ts');
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  const root = createRoot(place as never);
  await told({ notice: 'turn', session: 's', running: true });
  await told({ notice: 'spoken', session: 's', spoken: [] });
  expect(getState().sessions['s']?.running).toBe(true);
  await act(async () => root.render(createElement(LineFoot, { session: 's', onLine: () => {} })));
  await act(async () => over.set({ shown: 'input' }));
  return { shown: () => over.get().shown, end: () => act(async () => root.unmount()) };
}

it('is put away once the words written in it are taken, unless more are being written by then', async () => {
  const { taken } = await import('./enlarged.tsx');
  const { setDraft } = await import('./inputs.ts');
  const input = await inputOver();
  await act(async () => setDraft('s', { text: 'and the' }));
  await act(async () => taken('s'));
  expect(input.shown()).toBe('input');
  await act(async () => setDraft('s', { text: '' }));
  // Of another session, sent before it was gone to: not this one's.
  await act(async () => taken('other'));
  expect(input.shown()).toBe('input');
  await act(async () => taken('s'));
  expect(input.shown()).toBeUndefined();
  await input.end();
});

it('stays while the next words are written, when those left for after the turn go out by themselves', async () => {
  const { setDraft } = await import('./inputs.ts');
  const input = await inputOver();
  await act(async () => setDraft('s', { text: 'and then the read' }));
  // The turn ends and the next begins with the words that waited for it (`session.ts`, `ended`).
  await told({ notice: 'turn', session: 's', running: false });
  await told({ notice: 'spoken', session: 's', spoken: spoken('run the tests after this', false) });
  await told({ notice: 'turn', session: 's', running: true });
  expect(input.shown()).toBe('input');
  await input.end();
});
