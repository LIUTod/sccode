/**
 * The small window beside the icon in the menu bar or the taskbar. The app's page opens it and draws in it
 * (`renderer/small.tsx`) from what it knows already, so there is one account of how things stand; this process says
 * whether it may open, where, how high, and closes it. It is made at each opening and gone when it closes, so nothing of
 * it takes memory or time in between. It has no script of its own, no bridge to this process, and leads nowhere.
 */

import { app, screen, type BrowserWindow, type BrowserWindowConstructorOptions, type Rectangle } from 'electron';

import { heightOn, pressDoes, smallAt, WIDTH, type Display } from './small.ts';

/** The name the page opens it by. */
const NAME = 'sccode-small';
/** The page opens it in some tens of milliseconds; when it has not by then, the app's own window comes instead. */
const COMES_MS = 1500;
/** The ground of what floats (`styles/app.css`, `--mat-float`), seen until the page's first frame and as it grows. */
const GROUND = { dark: '#262932', light: '#ffffff' } as const;
const mac = process.platform === 'darwin';

export interface SmallKit {
  /** The window whose page draws it. */
  readonly page: () => BrowserWindow | undefined;
  /** Where the icon is; undefined where the system does not say. */
  readonly icon: () => Rectangle | undefined;
  readonly zoom: () => number;
  /** Dark: the theme, or light words over a wallpaper. */
  readonly dark: () => boolean;
  /** False: made and measured, never shown. */
  readonly shows: boolean;
  /** Asks the page to open it; `up`: it grows upwards, its lower edge stays. */
  ask(how: { readonly up: boolean }): void;
  /** The page cannot: the app's own window. */
  instead(): void;
}

export class SmallWindow {
  readonly #kit: SmallKit;
  #window: BrowserWindow | undefined;
  /** Asked of the page, and not open yet. */
  #asked: NodeJS.Timeout | undefined;
  /** The next window made is this one. */
  #making = false;
  #at: { readonly icon: Rectangle; readonly display: Display } | undefined;
  #left: { readonly at: number; readonly onIcon: boolean } | undefined;

  constructor(kit: SmallKit) {
    this.#kit = kit;
  }

  /** The icon was pressed. */
  press(): void {
    const does = pressDoes({ open: this.#window !== undefined || this.#asked !== undefined, now: Date.now(), left: this.#left });
    this.#left = undefined;
    if (does === 'open') this.open();
    else if (does === 'close') this.close();
  }

  open(icon = this.#kit.icon() ?? { ...screen.getCursorScreenPoint(), width: 1, height: 1 }): void {
    const page = this.#kit.page()?.webContents;
    if (page === undefined || page.isDestroyed() || page.isCrashed() || page.isLoading()) return this.#kit.instead();
    const display = screen.getDisplayMatching(icon);
    this.#at = { icon, display };
    const top = (height: number): number => smallAt(icon, display, { width: this.#width, height }).y;
    clearTimeout(this.#asked);
    this.#asked = setTimeout(() => {
      this.close();
      this.#kit.instead();
    }, COMES_MS);
    this.#kit.ask({ up: top(100) !== top(200) });
  }

  get #width(): number {
    return Math.round(WIDTH * this.#kit.zoom());
  }

  /** What the page may open a window by this name as: once for each time it was asked to; undefined: not at all. */
  allows(name: string, url: string): BrowserWindowConstructorOptions | undefined {
    if (name !== NAME || url !== 'about:blank' || this.#asked === undefined || this.#window !== undefined || this.#at === undefined) return undefined;
    this.#making = true;
    return {
      width: this.#width,
      // As high as it may be until the page has said how high it is.
      height: heightOn(this.#at.display, Number.MAX_SAFE_INTEGER, this.#kit.zoom()),
      show: false,
      frame: false,
      title: 'sccode',
      resizable: false,
      minimizable: false,
      maximizable: false,
      fullscreenable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      // On macOS it takes the keys without bringing the app to the front, over an app that fills the screen too, and has
      // corners of its own. Elsewhere corners and shadow are the system's, as every window has them there.
      ...(mac ? { type: 'panel', transparent: true } : { backgroundColor: GROUND[this.#kit.dark() ? 'dark' : 'light'] }),
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, zoomFactor: this.#kit.zoom() },
    };
  }

  /** Whether a window just made is this one. */
  takes(window: BrowserWindow): boolean {
    if (!this.#making) return false;
    this.#making = false;
    this.#window = window;
    if (mac) window.setAlwaysOnTop(true, 'pop-up-menu');
    window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    window.webContents.on('will-navigate', (event) => event.preventDefault());
    window.on('blur', () => {
      const [icon, { x, y }] = [this.#kit.icon(), screen.getCursorScreenPoint()];
      this.#left = { at: Date.now(), onIcon: icon !== undefined && x >= icon.x && x <= icon.x + icon.width && y >= icon.y && y <= icon.y + icon.height };
      // Not while the system is still telling it so.
      setImmediate(() => this.#window === window && this.close());
    });
    window.webContents.once('render-process-gone', () => this.close());
    window.once('closed', () => {
      if (this.#window === window) this.#window = undefined;
    });
    return true;
  }

  /** The page says how high what it drew is: the window is as high as that, by the icon; shown the first time. */
  sized(said: unknown): void {
    const window = this.#window;
    if (window === undefined || window.isDestroyed() || this.#at === undefined) return;
    const { icon, display } = this.#at;
    const place = smallAt(icon, display, { width: this.#width, height: heightOn(display, said, this.#kit.zoom()) });
    window.setBounds(place);
    // Brought to a screen of another scale it has been measured by the last one's.
    if (window.getBounds().height !== place.height || window.getBounds().width !== place.width) window.setBounds(place);
    if (this.#asked === undefined) return;
    clearTimeout(this.#asked);
    this.#asked = undefined;
    if (!this.#kit.shows) return;
    // An app hidden as a whole on macOS shows none of its windows: only this one is to come back.
    if (mac && app.isHidden()) {
      this.#kit.page()?.hide();
      app.show();
    }
    window.show();
    window.focus();
  }

  close(): void {
    clearTimeout(this.#asked);
    this.#asked = undefined;
    this.#making = false;
    const window = this.#window;
    this.#window = undefined;
    if (window !== undefined && !window.isDestroyed()) window.destroy();
  }

  /** The window itself, while it is open. */
  get window(): BrowserWindow | undefined {
    return this.#window;
  }
}
