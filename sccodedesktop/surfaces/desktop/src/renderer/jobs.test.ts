/** The background commands' window: what was opened of one stays open. */

import { createElement } from 'react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { openPage, type Page, type PageElement } from './pagekit.ts';
import type { Job } from './work.ts';

let page: Page;
beforeAll(() => {
  page = openPage();
});
afterAll(() => vi.unstubAllGlobals());

it('a command whose output is open ends: it stays open, in the other list', async () => {
  const { act } = await import('react');
  const { createRoot } = await import('react-dom/client');
  const { Jobs } = await import('./windows/jobs.tsx');
  const { work } = await import('./work.ts');
  const job = { id: 'j1', session: 's', command: 'npm run build', began: '2026-12-26T09:00:00.000Z', tail: 'one\ntwo\nthree\nfour\n', bytes: 19 } as unknown as Job;
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  await act(async () => createRoot(place as never).render(createElement(Jobs, { session: 's' })));
  await act(async () => work.set({ jobs: { s: [job] } }));
  const key = (): PageElement => place.querySelectorAll('button').find((one) => one.getAttribute('data-act') === 'job-output')!;
  await act(async () => key().click());
  expect(place.textContent).toContain('one');
  await act(async () => work.set({ jobs: { s: [{ ...job, ended: { at: '2026-12-26T09:01:00.000Z', code: 0, signal: null } } as Job] } }));
  expect(place.textContent).toContain('已结束');
  expect(key().getAttribute('aria-expanded')).toBe('true');
  expect(place.textContent).toContain('one');
});
