/** The list of changes: what stands there never becomes shorter while it is looked at, and opened anew it begins with its latest steps. */

import { createElement } from 'react';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';

import type { GrowthStep } from '@sccode/session/protocol';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import { answers, attach, heard, type Asked, type Port } from './storekit.ts';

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

/** The history, the latest first; one that took another back is no step of its own. */
let changes: { readonly id: string; readonly step: boolean }[];
beforeEach(() => {
  changes = Array.from({ length: 100 }, (_, at) => ({ id: `c${String(at)}`, step: at % 13 !== 5 }));
});
const limitOf = (request: Asked): number => (request as Asked & { readonly limit: number }).limit;
const says = (request: Asked): object => {
  if (request.kind !== 'growth-steps') return {};
  const limit = limitOf(request);
  const steps = changes.slice(0, limit).flatMap(({ id, step }): GrowthStep[] => (step ? [{ id, at: '2026-12-26T09:00:00.000Z', kind: 'other', message: id, words: [], files: [] }] : []));
  return { steps, more: changes.length > limit };
};
const said = (held?: (request: Asked) => boolean): Promise<void> => act(() => answers(port, { says, ...(held === undefined ? {} : { held }) }));

/** The list in a window: opened, closed, drawn in another place of it; how many steps stood there each time it was drawn since it was opened. */
async function windowWith() {
  const { createRoot } = await import('react-dom/client');
  const { Grown } = await import('./windows/grown.tsx');
  const { growth } = await import('./growth.ts');
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  const root = createRoot(place as never);
  let drawn: number[] = [];
  const Counted = () => {
    const steps = growth.use((state) => state.steps);
    if (steps !== undefined) drawn.push(steps.length);
    return null;
  };
  const show = (where: string | undefined): Promise<void> => act(async () => root.render(where === undefined ? null : createElement('div', { key: where }, createElement(Grown), createElement(Counted))));
  const button = (name: string): PageElement | undefined => place.querySelectorAll('button').find((one) => one.textContent.includes(name));
  return {
    show,
    open: async (): Promise<void> => {
      drawn = [];
      await show('panel');
    },
    close: () => show(undefined),
    more: () => act(async () => button('更早的记录')!.click()),
    hasMore: () => button('更早的记录') !== undefined,
    drawn: () => drawn,
    rows: () => place.querySelectorAll('li').length,
  };
}
const neverShorter = (counts: readonly number[]): boolean => counts.every((count, at) => at === 0 || count >= counts[at - 1]!);

it('opened anew it begins with its latest steps, and what comes then is no shorter', async () => {
  const list = await windowWith();
  await list.open();
  await said();
  await list.more();
  await said();
  expect(list.rows()).toBeGreaterThan(70);
  await list.close();
  await list.open();
  expect(list.rows()).toBeGreaterThan(30);
  await said();
  expect(neverShorter(list.drawn()), list.drawn().join(', ')).toBe(true);
  expect(list.drawn()[0]).toBeLessThanOrEqual(40);
  expect(list.rows()).toBeLessThan(45);
  expect(list.hasMore()).toBe(true);
  await list.close();
});

it('a change that is no step of its own, as one that takes another back, puts none of the steps out of it', async () => {
  const { growth, revert } = await import('./growth.ts');
  const list = await windowWith();
  await list.open();
  await said();
  await list.more();
  await said();
  const before = growth.get().steps!.map(({ id }) => id);
  changes = [{ id: 'back', step: false }, ...changes];
  await act(async () => void revert('c0', 'c0'));
  await said();
  expect(growth.get().steps!.map(({ id }) => id)).toEqual(before);
  expect(neverShorter(list.drawn()), list.drawn().join(', ')).toBe(true);
  await list.close();
});

it('further back is asked for while an answer is on its way: the shorter one, coming last, does not take the place of the longer', async () => {
  const { revert } = await import('./growth.ts');
  const list = await windowWith();
  await list.open();
  await said();
  await act(async () => void revert('c0', 'c0'));
  await said((request) => request.kind === 'growth-steps');
  await list.more();
  await said((request) => request.kind === 'growth-steps' && limitOf(request) === 40);
  expect(list.rows()).toBeGreaterThan(70);
  await said();
  expect(neverShorter(list.drawn()), list.drawn().join(', ')).toBe(true);
  await list.close();
});

it('drawn in another place of the window, as when it is enlarged, it stays as far back as it was', async () => {
  const list = await windowWith();
  await list.open();
  await said();
  await list.more();
  await said();
  const before = list.rows();
  await list.show('page');
  await said();
  expect(list.rows()).toBe(before);
  expect(neverShorter(list.drawn()), list.drawn().join(', ')).toBe(true);
  await list.close();
});
