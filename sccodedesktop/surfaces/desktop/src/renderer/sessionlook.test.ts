/** A session looked at beside the list: what is said of its last turn while that is not over, and after. */

import { createElement } from 'react';
import { expect, it, vi } from 'vitest';

import type { SessionSummary } from '@sccode/session/protocol';

import { openPage, type PageElement } from './pagekit.ts';

it('at work and with nothing said yet, it is not said to have answered nothing; over without a word, it is', async () => {
  const page = openPage();
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { SessionLook } = await import('./windows/sessionlook.tsx');
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  const root = createRoot(place as never);
  // Of a turn that began, the host has nothing said (`session/digest.ts`, `turn-start`).
  const one = { id: 's', project: '/w/shop', title: 'Pages', updated: '2026-12-28T00:00:00.000Z', turn: 1 };
  const said = async (more: Partial<SessionSummary>): Promise<string> => {
    await act(async () => root.render(createElement(SessionLook, { key: JSON.stringify(more), summary: { ...one, ...more } as SessionSummary, waits: new Map(), asking: new Map(), children: null })));
    return place.querySelector('.look-body')!.textContent;
  };
  const at = '2026-12-28T00:00:00.000Z';
  const working = await said({ running: true, last: { n: 1, by: 'person', state: 'running', started: at } as never });
  expect(working).toContain('运行中');
  expect(working).not.toContain('没有文字回复');
  expect(await said({ running: true, said: 'First I look.', last: { n: 1, by: 'person', state: 'running', started: at } as never })).toContain('First I look.');
  // Cut off, it is not at work any more.
  expect(await said({ running: false, last: { n: 1, by: 'person', state: 'running', started: at } as never })).toContain('本轮没有文字回复');
  expect(await said({ running: false, turn: 0 })).toContain('暂无回复');
  // What it began with has answers in it: only since then there is none.
  expect(await said({ running: false, turn: 0, from: { imported: 'elsewhere', title: 'Pages' } })).toContain('导入后暂无新回复');
  expect(await said({ running: false, turn: 0, from: { session: 'other', turn: 3 } })).toContain('另开后暂无新回复');
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});
