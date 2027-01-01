/** The approval card (`approve.tsx`, `composer.tsx`): the answer marked with Enter is the one that Enter gives. */

import { createElement } from 'react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

let page: Page;
let port: Port;
const asked: Asked[] = [];
beforeAll(() => {
  page = openPage();
  heard.clear();
  Object.assign(document, { oninput: null });
  Object.assign(window, { CompositionEvent: class {}, addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
});
afterAll(() => vi.unstubAllGlobals());

it('with the list of names open over the words, Enter takes the name and is marked on neither answer', async () => {
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { actions, getState } = await import('./store.ts');
  const { Composer } = await import('./composer.tsx');
  port = attach();
  const pass = port.postMessage.bind(port);
  port.postMessage = (message) => (asked.push(message), pass(message));
  const at = '2026-12-26T01:00:00.000Z';
  const said = {
    settings: { settings: { default: 'main', models: { main: { protocol: 'openai', model: 'm', hasKey: true } } } },
    sessions: { sessions: [{ id: 'old', project: '/work', title: 'Old talk', updated: at, last: 'x', running: false, turn: 2 }] },
  };
  const settled = (): Promise<void> => act(async () => answers(port, { said }));
  await answers(port, { said });
  const opened = actions.open('a');
  await answers(port, { said });
  await opened;
  await act(async () => createRoot(page.root as never).render(createElement(Composer)));
  await settled();
  await act(async () => void port.give({ session: 'a', notice: 'question', question: 1, kind: 'key', text: 'run: pnpm add left-pad', at }));
  await settled();
  const root = page.root as unknown as PageElement;
  const kbds = (): string[] => root.querySelectorAll('.wait-keys button').filter((one) => one.querySelector('kbd') !== null).map((one) => one.textContent);
  const hears = async (type: string, target: PageElement, more: object = {}): Promise<void> => {
    await act(async () => {
      const event = { type, target, bubbles: true, isComposing: false, defaultPrevented: false, timeStamp: performance.now(), preventDefault: () => {}, stopPropagation: () => {}, ...more };
      for (const listener of [...(root.listeners.get(type) ?? [])]) listener(event);
    });
    await settled();
  };
  const type = async (text: string): Promise<PageElement> => {
    const field = Object.assign(root.querySelector('textarea')!, { value: text, selectionStart: text.length, selectionEnd: text.length, setSelectionRange: () => undefined });
    await hears('input', field);
    return field;
  };
  // Enter approves while the input is empty; with words in it, it sends them, and the send key says so.
  expect(kbds().some((one) => one.includes('Enter'))).toBe(true);
  await type('not here');
  expect(kbds().some((one) => one.includes('Enter'))).toBe(false);
  const field = await type('do as in @');
  const marked = kbds();
  await hears('keydown', field, { key: 'Enter', keyCode: 13 });
  expect(asked.filter((one) => one.kind === 'answer')).toHaveLength(0);
  expect(marked.some((one) => one.includes('Enter'))).toBe(false);
});
