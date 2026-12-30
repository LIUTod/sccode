/** The word before quitting: what it says of the setting that keeps sccode at work once its window is shut. */

import { createElement } from 'react';
import { expect, it, vi } from 'vitest';

import { openPage, type PageElement } from './pagekit.ts';

it('off, that setting is told of as one that can be turned on; on, it is not told of', async () => {
  const page = openPage();
  let quitting: (how: unknown) => void = () => {};
  const on = (name: string, listener: (value: unknown) => void): (() => void) => {
    if (name === 'platform.quitting') quitting = listener;
    return () => {};
  };
  Object.assign(window, { sccode: { platform: 'darwin', prefs: {}, about: {}, call: async () => undefined, on } });
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Desk } = await import('./desk.tsx');
  const { actions } = await import('./store.ts');
  vi.spyOn(actions, 'ask').mockResolvedValue({ id: 0, ok: true, schedules: [] } as never);
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  const root = createRoot(place as never);
  await act(async () => root.render(createElement(Desk)));
  await act(async () => quitting({ stays: false }));
  expect(place.querySelector('.quit .hint')?.textContent).toBe('开启「关闭窗口后继续运行」后，退出只关闭窗口：任务在后台继续运行，定时任务按时执行。');
  await act(async () => quitting({ stays: true }));
  expect(place.querySelector('.quit')).not.toBeNull();
  expect(place.querySelector('.quit .hint')).toBeNull();
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
