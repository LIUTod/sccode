import { EventEmitter } from 'node:events';

import { expect, it } from 'vitest';

import { listening } from './listening.ts';

/** What Electron tells of a window's page (measured), by what happens in it. */
const LOADED = ['did-start-loading', 'did-start-navigation', 'did-navigate', 'did-finish-load', 'did-stop-loading'];
const INSIDE = {
  'a frame in it': ['did-start-loading', 'did-start-navigation', 'did-stop-loading'],
  'a link that is refused': ['did-start-loading', 'did-start-navigation', 'will-navigate', 'did-stop-loading'],
  'a link to a place in it': ['did-start-loading', 'did-start-navigation', 'did-navigate-in-page', 'did-stop-loading'],
};

const opened = () => {
  const page = new EventEmitter();
  let times = 0;
  const there = listening(page, () => (times += 1));
  return { page, there, times: () => times, tell: (events: readonly string[]) => events.forEach((event) => page.emit(event)) };
};

it('it listens once it has loaded, and not while another takes its place', () => {
  const { there, times, tell } = opened();
  expect(there()).toBe(false);
  tell(LOADED);
  expect([there(), times()]).toEqual([true, 1]);
  tell(LOADED.slice(0, 3));
  expect(there()).toBe(false);
  tell(LOADED.slice(3));
  expect([there(), times()]).toEqual([true, 2]);
});

it.each(Object.entries(INSIDE))('%s leaves it there: a service that starts again is given to it', (_what, events) => {
  const { there, times, tell } = opened();
  tell(LOADED);
  tell(events);
  expect([there(), times()]).toEqual([true, 1]);
});
