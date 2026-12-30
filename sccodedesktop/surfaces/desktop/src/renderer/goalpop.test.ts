/** The goal's small window while a turn is at work: what came of its check stands there at once, though the record is told of it only as the turn ends. */

import { createElement } from 'react';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

import { openPage, type Page } from './pagekit.ts';
import { answers, attach, heard, type Port } from './storekit.ts';

let page: Page;
let port: Port;
let act: (does: () => Promise<void>) => Promise<void>;
let line = -1;
const facts = (...some: readonly object[]): object[] => some.map((one) => ({ line: (line += 1), at: new Date(Date.UTC(2026, 0, 1) + line * 1000).toISOString(), ...one }));
const goal = { text: 'Add a limit.', budget: {}, state: 'active', from: 0, check: 'npm test' };
/** What the service says of the goal from here on. */
let says: object = goal;
const answered = (): Promise<void> => act(() => answers(port, { said: { goal: { goal: says, mode: 'ask', used: { turns: 1, minutes: 0, tokens: 5, its: [] } } } }));
const recorded = async (...some: readonly object[]): Promise<void> => {
  await act(async () => facts(...some).forEach((one) => void port.give({ session: 'a', notice: 'fact', line: one })));
  await act(async () => void vi.advanceTimersByTime(100));
};
const checked = (): string => page.root.querySelector('.goal-checked')?.textContent ?? '';

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'], now: Date.UTC(2026, 0, 2) });
  page = openPage();
  heard.clear();
  Object.assign(window, { addEventListener: (type: string, listener: (event: unknown) => void) => heard.set(type, (heard.get(type) ?? new Set()).add(listener)) });
  ({ act } = await import('react'));
  const { createRoot } = await import('react-dom/client');
  const { actions } = await import('./store.ts');
  const { GoalPop } = await import('./goalpop.tsx');
  port = attach();
  await answers(port);
  const lines = facts({ kind: 'session', project: '/work' }, { kind: 'set', what: 'goal', to: goal, by: 'person' }, { kind: 'turn-start', n: 1, after: 0, by: 'app' }, { kind: 'call', id: 'c1.1', tool: 'shell', args: {} }, { kind: 'call', id: 'c1.1.1', parent: 'c1.1', tool: 'goal.done', args: {} });
  const opened = actions.open('a');
  await answers(port, { said: { open: { session: 'a', lines, running: true, mode: 'ask', model: 'main (m)', window: 1000 } } });
  await opened;
  await act(async () => createRoot(page.root as never).render(createElement(GoalPop, { id: 'a', onEdit: () => undefined })));
  await answered();
}, 60_000);
afterAll(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('says that it has not run, then what came of it, while the turn goes on', async () => {
  expect(checked()).toContain('尚未运行');
  says = { ...goal, checked: { how: 'failed', times: 1, at: '2026-01-02T00:00:00.000Z' } };
  await recorded({ kind: 'result', call: 'c1.1.1', ok: false, text: 'Not done yet: its check did not pass.' });
  await answered();
  expect(checked()).toContain('未通过');
  await recorded({ kind: 'result', call: 'c1.1', ok: true, text: '' });
  expect(port.asked.filter(({ kind }) => kind === 'goal')).toEqual([]);
});
