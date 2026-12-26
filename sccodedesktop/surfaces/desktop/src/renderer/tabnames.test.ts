/** The names of the open tabs, as the window's state changes many times a second. */

import { beforeEach, expect, it, vi } from 'vitest';

import type { State } from './store.ts';

let state: State;
vi.mock('./store.ts', () => ({ useStore: (select: (all: State) => unknown) => select(state) }));
const { useTabName, useTabs } = await import('./tabnames.ts');

let looked = 0;
/** A list of so many sessions that counts how many of them are looked at. */
const list = (many: number, title = 'one'): State['summaries'] =>
  new Proxy(
    Array.from({ length: many }, (_, n) => ({ id: `s${String(n)}`, title: `${title} ${String(n)}`, titleBy: 'person', project: '/work' })),
    { get: (all, key, its) => ((looked += typeof key === 'string' && /^\d+$/.test(key) ? 1 : 0), Reflect.get(all, key, its) as unknown) },
  ) as unknown as State['summaries'];
const said = (text: string): object => ({ kind: 'said', who: 'person', text });
const session = (...lines: object[]): State['sessions'][string] => ({ project: '/work', lines }) as unknown as State['sessions'][string];
const put = (patch: object): void => void (state = { ...state, ...patch });
beforeEach(() => {
  state = { tabs: ['s0', 's7', 's12', 'fresh'], sessions: { s0: session(), fresh: session(said('Look at the login page')) }, summaries: list(3000) } as unknown as State;
  looked = 0;
});

it('words streaming into a session look through no list again, and the answers stay the same objects', () => {
  const tabs = useTabs();
  expect(tabs.map((one) => one.title)).toEqual(['one 0', 'one 7', 'one 12', 'Look at the login page']);
  looked = 0;
  for (let n = 0; n < 100; n += 1) {
    put({ sessions: { ...state.sessions, s0: session({ kind: 'said', who: 'agent', text: String(n) }) } });
    expect(useTabs()).toBe(tabs);
  }
  expect(looked).toBe(0);
});
it('a list told anew is looked through as far as the last open one stands in it', () => {
  put({ tabs: ['s0', 's7', 's12'] });
  useTabs();
  looked = 0;
  put({ summaries: list(3000, 'two') });
  expect(useTabs().map((one) => one.title)).toEqual(['two 0', 'two 7', 'two 12']);
  expect(looked).toBeLessThan(20);
});
it('a tab is called anew when it alone changes: by another name, its first words, opened, closed and opened again', () => {
  expect(useTabName('s7')).toEqual({ title: 'one 7' });
  put({ sessions: { ...state.sessions, fresh: session() } });
  expect(useTabs().at(-1)?.title).toBe('新会话');
  put({ sessions: { ...state.sessions, fresh: session(said('Another thing')) } });
  expect(useTabs().at(-1)?.title).toBe('Another thing');
  put({ tabs: ['s7'] });
  expect(useTabs().map((one) => one.id)).toEqual(['s7']);
  put({ tabs: ['s7', 's9'] });
  expect(useTabName('s9')).toEqual({ title: 'one 9' });
  put({ tabs: ['fresh', 's7'], sessions: { fresh: session(said('Third')) } });
  expect(useTabs().map((one) => one.title)).toEqual(['Third', 'one 7']);
});
