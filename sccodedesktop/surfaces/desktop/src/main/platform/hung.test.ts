import { EventEmitter } from 'node:events';

import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { tellOfPage, whileInFront } from './hung.ts';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('this process is looked at while a window is in front and the computer is awake and open', () => {
  const [app, power] = [new EventEmitter(), new EventEmitter()];
  let looks = false;
  let front = false;
  whileInFront({ look: () => (looks = true), rest: () => (looks = false) }, app, power, () => front);
  expect(looks).toBe(false);
  const after = (from: EventEmitter, event: string): boolean => (from.emit(event), looks);
  expect(after(app, 'browser-window-focus')).toBe(true);
  front = true;
  for (const [goes, comes] of [['suspend', 'resume'], ['lock-screen', 'unlock-screen']] as const) {
    expect(after(power, goes)).toBe(false);
    expect(after(power, comes)).toBe(true);
  }
  expect(after(app, 'browser-window-blur')).toBe(false);
  front = false;
  // Awake again behind another program's window.
  expect(after(power, 'resume')).toBe(false);
});

it('a page that takes no key, that takes them again, and that is gone, are written down with what was at work', () => {
  const page = new EventEmitter();
  const said: string[] = [];
  tellOfPage(page as never, (line) => said.push(line), () => 'windows 1');
  page.emit('responsive');
  page.emit('unresponsive');
  page.emit('unresponsive');
  vi.advanceTimersByTime(21_000);
  page.emit('responsive');
  page.emit('render-process-gone', {}, { reason: 'oom', exitCode: 5 });
  page.emit('render-process-gone', {}, { reason: 'clean-exit', exitCode: 0 });
  expect(said).toEqual(['a page takes no key or click: windows 1', 'the page takes them again, 21 s later', 'a page is gone (oom, exit code 5): windows 1']);
});
