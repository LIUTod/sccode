/** One of a few, side by side: where the thumb goes is asked of the page only when it goes somewhere. */

import { afterAll, expect, it, vi } from 'vitest';

import { openPage, PageElement } from './pagekit.ts';

openPage();
afterAll(() => vi.unstubAllGlobals());
const { act, createElement } = await import('react');
const { createRoot } = await import('react-dom/client');
const { Segmented } = await import('./controls.tsx');

it('is asked where it stands when another is chosen or they read otherwise, not as what is around it is drawn again', async () => {
  let asked = 0;
  Object.defineProperty(PageElement.prototype, 'offsetLeft', { configurable: true, get: () => ((asked += 1), 10), set: () => undefined });
  const place = document.createElement('div') as unknown as PageElement;
  const root = createRoot(place as never);
  const draw = (value: string, names: readonly string[], count?: number): Promise<void> => act(async () => root.render(createElement(Segmented, { label: 'By', options: names.map((name, n) => ({ value: String(n), name, count })), value, onChange: () => undefined })));
  await draw('0', ['Project', 'Session']);
  asked = 0;
  for (let n = 0; n < 50; n += 1) await draw('0', ['Project', 'Session']);
  expect(asked).toBe(0);
  const each: number[] = [];
  for (const [value, names, count] of [['1', ['Project', 'Session']], ['1', ['项目', '会话']], ['1', ['项目', '会话'], 3], ['1', ['项目', '会话', '模型'], 3]] as const) {
    asked = 0;
    await draw(value, names, count);
    each.push(asked);
  }
  expect(each.every((n) => n > 0)).toBe(true);
  await act(async () => root.unmount());
});
