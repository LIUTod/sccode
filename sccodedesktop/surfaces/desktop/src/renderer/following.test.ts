/** Where a link leads: one that means the project's server into the session's browser, a terminal's on another by its port here, the rest to the system's browser. */

import { beforeEach, expect, it, vi } from 'vitest';

const went = vi.hoisted((): string[] => []);
const state = vi.hoisted(() => ({ project: '' }));
vi.mock('./pages.ts', () => ({ visit: async (session: string, address: string) => (went.push(`in ${session}: ${address}`), true) }));
vi.mock('./saved.ts', () => ({ openPage: async (address: string) => void went.push(`out: ${address}`) }));
vi.mock('./servers.ts', () => ({ serverActions: { page: async (server: string, address: string) => void went.push(`port of ${server}: ${address}`) } }));
vi.mock('./shownpages.tsx', () => ({ openBrowser: () => void went.push('browser') }));
vi.mock('./store.ts', () => ({ getState: () => ({ active: 's1', sessions: { s1: { project: state.project } } }) }));
vi.mock('./work.ts', () => ({ leadOf: (session: string) => session }));

const { followLink, isOn, openOutside } = await import('./following.ts');
const { servers } = await import('./onserver.ts');

const THERE = '/home/ann/.sccode/far/web-1.3f2a/root/srv/shop';
beforeEach(() => {
  went.length = 0;
  servers.set({ list: [{ name: 'web-1', inner: '10.0.4.33' }] as never });
});

it('what means the server: itself, its name, its address in its own network', () => {
  for (const address of ['http://localhost:3000/', 'https://shop.localhost/', 'http://127.0.0.1:8080', 'http://0.0.0.0:8000/', 'http://[::]:8000/', 'http://[::1]/', 'http://WEB-1/', 'http://10.0.4.33:5173/a']) expect(isOn('web-1', address), address).toBe(true);
  for (const address of ['https://example.com/', 'http://10.0.4.34/', 'http://localhost.example.com/', 'mailto:ann@localhost', 'src/a.ts', 'file:///srv/a']) expect(isOn('web-1', address), address).toBe(false);
});

it('in a project there, such a link leads into the session\'s browser; any other goes out', () => {
  state.project = THERE;
  followLink('http://localhost:3000/a');
  followLink('http://localhost:3000/b', 'web-1');
  followLink('https://example.com/');
  // A terminal on another server: what it calls itself is that one.
  followLink('http://localhost:9000/', 'db');
  expect(went).toEqual(['in s1: http://localhost:3000/a', 'browser', 'in s1: http://localhost:3000/b', 'browser', 'out: https://example.com/', 'port of db: http://localhost:9000/']);
});

it('in a project on this computer everything goes out as ever, but for a terminal on a server', () => {
  state.project = '/home/ann/shop';
  followLink('http://localhost:3000/a');
  followLink('http://localhost:3000/a', 'web-1');
  followLink('https://example.com/', 'web-1');
  openOutside('http://localhost:3000/', undefined);
  expect(went).toEqual(['out: http://localhost:3000/a', 'port of web-1: http://localhost:3000/a', 'out: https://example.com/', 'out: http://localhost:3000/']);
});
