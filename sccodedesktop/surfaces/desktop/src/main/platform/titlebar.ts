/**
 * The window's frame on each system. macOS: its three buttons on the app's bar.
 * Windows and Linux: the caption buttons drawn by the system over the app's bar; on Linux also the system's own title
 * bar when the person asks for it (the app then draws none).
 */

import type { BrowserWindow, BrowserWindowConstructorOptions } from 'electron';

/** The height of the app's bar, at the usual size (`styles/app.css`, `.titlebar`). */
const BAR = 40;
/** The window's solid ground and the ink on it (`styles/app.css`: --solid-window, --fg). */
const GROUND = { dark: '#1c1e25', light: '#f1f3f7' } as const;
const INK = { dark: '#edeff4', light: '#12151c' } as const;

export interface FrameAsked {
  readonly platform: NodeJS.Platform;
  readonly dark: boolean;
  /** The size of everything, as a factor: the bar grows with it, and the system's buttons must sit in it. */
  readonly zoom: number;
  /** The person asked for the system's own title bar (Linux). */
  readonly systemBar: boolean;
  /** The system's high contrast: the ink its own windows use, when it is on. */
  readonly forcedInk?: string | undefined;
}

export const ownsBar = (asked: Pick<FrameAsked, 'platform' | 'systemBar'>): boolean => !(asked.platform === 'linux' && asked.systemBar);

const shade = (dark: boolean): 'dark' | 'light' => (dark ? 'dark' : 'light');

/** How the system's buttons over the app's bar look: Windows and Linux. Clear on Windows, so that a wallpaper goes on under them. */
export function overlay(asked: FrameAsked): { color: string; symbolColor: string; height: number } {
  const now = shade(asked.dark);
  return { color: asked.platform === 'win32' ? '#00000000' : GROUND[now], symbolColor: asked.forcedInk ?? INK[now], height: Math.round(BAR * asked.zoom) };
}

/** macOS's three buttons, their middle on the bar's. */
export const lights = (zoom: number): { x: number; y: number } => ({ x: 16, y: Math.round((BAR * zoom) / 2) - 7 });

export function frame(asked: FrameAsked): Partial<BrowserWindowConstructorOptions> {
  const ground = { backgroundColor: GROUND[shade(asked.dark)] };
  // The press that brings the window to the front counts for what is under it, as it does on the other systems.
  if (asked.platform === 'darwin') return { titleBarStyle: 'hiddenInset', trafficLightPosition: lights(asked.zoom), acceptFirstMouse: true, ...ground };
  return ownsBar(asked) ? { titleBarStyle: 'hidden', titleBarOverlay: overlay(asked), ...ground } : ground;
}

/** The frame of a window that is open, after the theme, the size of everything or the contrast changed. */
export function reframe(window: BrowserWindow, asked: FrameAsked): void {
  if (window.isDestroyed()) return;
  window.setBackgroundColor(GROUND[shade(asked.dark)]);
  if (asked.platform === 'darwin') return window.setWindowButtonPosition(lights(asked.zoom));
  if (ownsBar(asked)) window.setTitleBarOverlay(overlay(asked));
}
