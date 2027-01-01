/** A scheduled task in its window, drawn: what it is called, and where the whole of what it does stands. */

import { createElement, Fragment } from 'react';
import { afterAll, expect, it, vi } from 'vitest';

import { openPage, PageElement as Kit, type PageElement } from './pagekit.ts';
import { answers, attach, heard } from './storekit.ts';

afterAll(() => vi.unstubAllGlobals());

const TASK = '把昨天的账汇总给用户看。用 read 读 data/entries.json（amount 单位是分），只取日期等于昨天的；先写一行合计，再按分类列出金额。\n只读文件，不改任何东西。';
const daily = { id: 's-1', project: '/home/ann/shop', every: { kind: 'day', at: '09:00' }, when: 'every day at 09:00', budget: 200_000, created: '2026-12-20T00:00:00.000Z', next: '2026-12-27T01:00:00.000Z' } as const;

it.each([
  ['without a name: the first sentence of what it does', { ...daily, task: TASK }, '把昨天的账汇总给用户看'],
  ['with one: that', { ...daily, task: TASK, name: '昨天的账' }, '昨天的账'],
])('is called the same over its page, in the list and as it is deleted, and all it does stands there once; %s', async (_, schedule, called) => {
  const page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: () => {}, removeEventListener: () => {} });
  Object.assign(Kit.prototype, { checkVisibility: () => true, showPopover: () => {} });
  const { act } = await import('react');
  const port = attach();
  await answers(port);
  const { createRoot } = await import('react-dom/client');
  const { OneTask } = await import('./windows/onetask.tsx');
  const { TaskList } = await import('./windows/tasklist.tsx');
  const place = document.createElement('div') as unknown as PageElement;
  page.root.appendChild(place);
  const root = createRoot(place as never);
  const parts = { needs: [], on: [schedule], off: [] };
  await act(async () => root.render(createElement(Fragment, {}, createElement(TaskList, { on: 's-1', parts, goals: [], lasts: { of: {} } as never }), createElement(OneTask, { schedule, day: undefined, last: undefined }))));
  await act(() => answers(port, { says: () => ({ runs: [], days: {} }) }));

  expect(place.querySelector('h3')?.textContent).toBe(called);
  expect(place.querySelector('[data-schedule="s-1"] b')?.textContent).toBe(called);
  expect(place.textContent.split(TASK)).toHaveLength(2);
  expect(place.querySelector('.task-says p')?.textContent).toBe(TASK);

  await act(async () => place.querySelector('[data-act="more"]')!.click());
  const its = (): PageElement[] => (document.body as unknown as PageElement).querySelectorAll('[role="menuitem"]').concat(page.root.querySelectorAll('[role="menuitem"]'));
  await act(async () => its().find((one) => one.textContent.includes('删除'))!.click());
  const asks = [document.body as unknown as PageElement, page.root].map((one) => one.querySelector('.confirm b')?.textContent).find((words) => words !== undefined);
  expect(asks).toBe(`删除「${called}」？`);
  await act(async () => root.unmount());
});
