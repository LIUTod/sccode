/** The small window's own life: opened only when the icon asked for it, closed by a press elsewhere, nothing left of it. */

import { beforeEach, describe, expect, it, vi } from 'vitest';

type Listener = (...args: unknown[]) => void;
const system = vi.hoisted(() => ({ cursor: { x: 0, y: 0 } }));
vi.mock('electron', () => ({
  app: { isHidden: () => false },
  screen: { getCursorScreenPoint: () => system.cursor, getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 }, workArea: { x: 0, y: 0, width: 1920, height: 1032 } }) },
}));

import { SmallWindow } from './smallwindow.ts';

/** As much of a window as it uses. */
class Fake {
  readonly hears = new Map<string, Listener>();
  readonly did: string[] = [];
  bounds = { x: 0, y: 0, width: 0, height: 0 };
  readonly webContents = { setWindowOpenHandler: (how: () => { action: string }) => void this.did.push(`opens: ${how().action}`), on: () => {}, once: () => {} };
  on = (name: string, listener: Listener): void => void this.hears.set(name, listener);
  once = this.on;
  setAlwaysOnTop = (): void => {};
  setBounds = (bounds: typeof this.bounds): void => void (this.bounds = bounds);
  getBounds = (): typeof this.bounds => this.bounds;
  isDestroyed = (): boolean => false;
  show = (): void => void this.did.push('show');
  focus = (): void => void this.did.push('focus');
  destroy = (): void => void this.did.push('destroy');
}

const icon = { x: 1700, y: 1044, width: 24, height: 24 };
let asked: { readonly up: boolean }[];
let instead: number;
let loading: boolean;
let dark = true;
const made = (shows = true): SmallWindow =>
  new SmallWindow({
    page: () => ({ webContents: { isDestroyed: () => false, isCrashed: () => false, isLoading: () => loading } }) as never,
    icon: () => icon,
    zoom: () => 1,
    dark: () => dark,
    shows,
    ask: (how) => void asked.push(how),
    instead: () => void (instead += 1),
  });
/** As the page does when it is asked. */
const opens = (small: SmallWindow): Fake => {
  const window = new Fake();
  expect(small.allows('sccode-small', 'about:blank')).toMatchObject({ show: false, width: 344, webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false } });
  expect(small.takes(window as never)).toBe(true);
  return window;
};

describe('the small window', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    [asked, instead, loading] = [[], 0, false];
    system.cursor = { x: 0, y: 0 };
  });

  it.skipIf(process.platform === 'darwin')('has the ground its words ask for: dark under light words, in a light system too', () => {
    for (const [now, ground] of [[true, '#262932'], [false, '#ffffff']] as const) {
      dark = now;
      const small = made();
      small.open();
      expect(small.allows('sccode-small', 'about:blank')).toMatchObject({ backgroundColor: ground });
    }
    dark = true;
  });

  it('is made by the page once it is asked, and shown when it has said how high it is, not before', () => {
    const small = made();
    small.press();
    expect(asked).toEqual([{ up: true }]);
    const window = opens(small);
    expect(window.did).toEqual(['opens: deny']);
    small.sized(300);
    expect(window.bounds).toEqual({ x: 1540, y: 724, width: 344, height: 300 });
    expect(window.did.slice(1)).toEqual(['show', 'focus']);
    // Higher now: its lower edge stays where it was, and it is not brought to the front again.
    small.sized(400);
    expect(window.bounds).toEqual({ x: 1540, y: 624, width: 344, height: 400 });
    expect(window.did).toHaveLength(3);
  });

  it('nothing else is let open: not unasked, not by another name or address, not a second one', () => {
    const small = made();
    expect(small.allows('sccode-small', 'about:blank')).toBeUndefined();
    small.press();
    expect(small.allows('other', 'about:blank')).toBeUndefined();
    expect(small.allows('sccode-small', 'https://example.com/')).toBeUndefined();
    opens(small);
    expect(small.allows('sccode-small', 'about:blank')).toBeUndefined();
    expect(small.takes(new Fake() as never)).toBe(false);
  });

  it('a press on the icon while it is open closes it; the press that took its focus does not open it again', async () => {
    const small = made();
    small.press();
    const first = opens(small);
    small.sized(300);
    small.press();
    expect(first.did.at(-1)).toBe('destroy');
    small.press();
    const second = opens(small);
    small.sized(300);
    system.cursor = { x: 1710, y: 1050 };
    second.hears.get('blur')?.();
    await vi.advanceTimersByTimeAsync(20);
    expect(second.did.at(-1)).toBe('destroy');
    small.press();
    expect(asked).toHaveLength(2);
    small.press();
    expect(asked).toHaveLength(3);
  });

  it('a press elsewhere closes it, and the next on the icon opens it', async () => {
    const small = made();
    small.press();
    const window = opens(small);
    window.hears.get('blur')?.();
    await vi.advanceTimersByTimeAsync(20);
    expect(small.window).toBeUndefined();
    small.press();
    expect(asked).toHaveLength(2);
  });

  it('a page that cannot draw it, or does not in time: the app’s own window', async () => {
    const small = made();
    loading = true;
    small.press();
    expect([asked.length, instead]).toEqual([0, 1]);
    loading = false;
    small.press();
    await vi.advanceTimersByTimeAsync(2000);
    expect(instead).toBe(2);
    expect(small.allows('sccode-small', 'about:blank')).toBeUndefined();
  });

  it('is never shown where it only is to be measured', () => {
    const small = made(false);
    small.open();
    const window = opens(small);
    small.sized(300);
    expect(window.did).toEqual(['opens: deny']);
  });
});
