/**
 * The window's frame as this system draws it (`main/platform/titlebar.ts`), given with the page's
 * address: whether the title bar is the app's or the system's, and whether the system draws the ground behind the
 * window. On the page's root, so the styles follow it.
 */

import { bridge } from './bridge.ts';
import { live } from './live.ts';

const given = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

export interface Frame {
  readonly bar: 'app' | 'system';
  /** Filling the screen: macOS then takes its three buttons away, and the bar needs no room for them. */
  readonly full: boolean;
}

export const frame = live<Frame>({ bar: given.get('bar') === 'system' ? 'system' : 'app', full: false });

export function setFrame(change: Partial<Frame>): void {
  frame.set(change);
  const { bar, full } = frame.get();
  const root = document.documentElement;
  root.dataset['bar'] = bar;
  root.toggleAttribute('data-full', full);
}

/** Before the first frame is drawn, and then as it changes. */
export function followFrame(): void {
  setFrame({});
  bridge.on('platform.full', (full) => setFrame({ full: full === true }));
}
