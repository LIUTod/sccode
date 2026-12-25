/**
 * The icon in the menu bar or the tray, and the number on the app's own icon, from how the work stands
 * (`standing.ts`). A press on it opens the small window (`smallwindow.ts`) and the other button the system's menu; on
 * Linux, where many desktops tell of no press and of no place, the menu is all there is. The pictures are the mark drawn
 * at each of the system's scales (`mark.ts`). Made again only when what it shows changed.
 */

import { execFile } from 'node:child_process';

import { programAt } from '@sccode/session/gitlook';
import { app, Menu, nativeImage, nativeTheme, Tray, type BrowserWindow, type MenuItemConstructorOptions, type NativeImage, type Rectangle } from 'electron';

import { countIcon, menuDot, png, trayIcon, type Picture } from './mark.ts';
import { badgeOf, trayEntries, trayTip, type Entry, type Language, type Standing } from './standing.ts';

const mac = process.platform === 'darwin';
const windows = process.platform === 'win32';
/** The icon tells of its presses and of its place, so a window can open beside it. */
const opens = mac || windows;

/** A picture of `points` at each scale a screen may have, drawn for each. */
function scaled(points: number, draw: (pixels: number) => Picture, scales: readonly number[] = [1, 1.25, 1.5, 2, 3]): NativeImage {
  const image = nativeImage.createEmpty();
  for (const scaleFactor of scales) {
    const pixels = Math.round(points * scaleFactor);
    image.addRepresentation({ scaleFactor, width: pixels, height: pixels, buffer: png(draw(pixels)) });
  }
  return image;
}

type Shade = 'dark' | 'light';
/** The taskbar's shade as Windows has written it; undefined where it has not, or cannot be asked. */
const taskbar = (): Promise<Shade | undefined> =>
  new Promise((done) =>
    execFile(programAt('reg'), ['query', 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize', '/v', 'SystemUsesLightTheme'], { encoding: 'utf8', timeout: 5000, windowsHide: true }, (error, out) => {
      const value = error === null ? /0x([0-9a-f]+)/i.exec(out)?.[1] : undefined;
      done(value === undefined ? undefined : Number.parseInt(value, 16) === 0 ? 'dark' : 'light');
    }),
  );
/** How long after a word of the system's that shade is read: Windows writes one thing after another. */
const WRITTEN_MS = 1000;

/** The shade of the bar the icon stands on. macOS shades it itself; GNOME's top bar is dark in both of its themes. */
function barShade(read: Shade | undefined): Shade | 'template' {
  if (mac) return 'template';
  if (windows) return read ?? (nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ? 'dark' : 'light');
  return nativeTheme.shouldUseDarkColors || /gnome|unity/i.test(process.env['XDG_CURRENT_DESKTOP'] ?? '') ? 'dark' : 'light';
}

function trayImage(waiting: number, counted: boolean, shade: Shade | 'template'): NativeImage {
  const image = scaled(mac ? 18 : windows ? 16 : 22, (pixels) => trayIcon(pixels, shade, waiting, counted));
  if (mac) image.setTemplateImage(true);
  return image;
}

export interface TrayDoes {
  open(): void;
  session(id: string): void;
  fresh(): void;
  settings(): void;
  quit(): void;
  /** The icon was pressed, and there is a small window to open. */
  small(): void;
}

/** `list`: with what the small window shows, where there is none. */
export function trayMenu(standing: Standing, language: Language, does: TrayDoes, list = !opens): Menu {
  const click = (entry: Entry): (() => void) | undefined => {
    if (entry.does === 'session') return () => does.session(entry.session ?? '');
    return entry.does === 'nothing' || entry.does === 'line' ? undefined : { open: does.open, new: does.fresh, settings: does.settings, quit: does.quit }[entry.does];
  };
  return Menu.buildFromTemplate(
    trayEntries(standing, language, list).map((entry): MenuItemConstructorOptions => {
      if (entry.does === 'line') return { type: 'separator' };
      const run = click(entry);
      const dot = entry.dot;
      return {
        label: entry.label ?? '',
        ...(run === undefined ? { enabled: false } : { click: run }),
        ...(dot === undefined ? {} : { icon: scaled(16, (pixels) => menuDot(pixels, dot, nativeTheme.shouldUseDarkColors), [1, 2]) }),
      };
    }),
  );
}

/** The icon while it is to be shown, kept as things stand. */
export class TrayIcon {
  #tray: Tray | undefined;
  #shown = '';
  /** The shade it is drawn for, while it is up. */
  shade: Shade | 'template' | undefined;
  /** Windows: the taskbar's shade as it was last read. */
  #read: Shade | undefined;
  #reading: NodeJS.Timeout | undefined;
  readonly #does: TrayDoes;

  constructor(does: TrayDoes) {
    this.#does = does;
    nativeTheme.on('updated', () => this.look());
  }

  /**
   * The system's look may be another: the icon is drawn for the shade its bar has now. Windows tells of the programs'
   * shade and not of the taskbar's, which it writes after it when both are switched, and which can be switched alone;
   * so there the taskbar's is read where it is written, once the system has had time to.
   */
  look(): void {
    this.#again();
    if (!windows) return;
    clearTimeout(this.#reading);
    this.#reading = setTimeout(() => {
      void taskbar().then((shade) => {
        this.#read = shade;
        this.#again();
      });
    }, WRITTEN_MS);
  }
  #again(): void {
    if (this.#tray !== undefined && this.#last !== undefined) this.show(...this.#last);
  }

  #last: Parameters<TrayIcon['show']> | undefined;

  show(standing: Standing, language: Language): void {
    this.#last = [standing, language];
    const shade = barShade(this.#read);
    const { waiting, counted } = standing;
    const count = waiting.length;
    const said = JSON.stringify([count, counted, language, shade, nativeTheme.shouldUseDarkColors, ...(opens ? [] : [waiting, standing.going, standing.next])]);
    if (this.#tray !== undefined && said === this.#shown) return;
    this.#shown = said;
    this.shade = shade;
    // macOS writes the number beside the icon; elsewhere it is drawn on it.
    const image = trayImage(mac && counted ? 0 : count, counted, shade);
    const menu = trayMenu(standing, language, this.#does);
    if (this.#tray === undefined) this.#tray = this.#made(image);
    else this.#tray.setImage(image);
    this.#tray.setToolTip(trayTip(standing, language));
    if (mac) {
      this.#tray.setTitle(counted && count > 0 ? String(count) : '', { fontType: 'monospacedDigit' });
      this.#menu = menu;
    } else this.#tray.setContextMenu(menu);
  }

  /** macOS: a menu set on the icon takes every press for itself, so it is opened from here. */
  #menu: Menu | undefined;

  #made(image: NativeImage): Tray {
    const tray = new Tray(image);
    if (!opens) return tray;
    const menu = (): void => tray.popUpContextMenu(this.#menu);
    // Every press is one of its own: the second of two quick ones closes what the first opened.
    if (mac) tray.setIgnoreDoubleClickEvents(true);
    tray.on('click', (event) => (mac && event.ctrlKey === true ? menu() : this.#does.small()));
    if (mac) tray.on('right-click', menu);
    // On Windows, two quick presses open the app itself.
    if (windows) tray.on('double-click', () => this.#does.open());
    return tray;
  }

  /** Where it is on the screen; undefined where the system does not say. */
  get place(): Rectangle | undefined {
    const place = this.#tray?.getBounds();
    return place === undefined || place.width === 0 || place.height === 0 ? undefined : place;
  }

  hide(): void {
    this.#tray?.destroy();
    this.#tray = undefined;
    this.shade = undefined;
  }

  get shown(): boolean {
    return this.#tray !== undefined;
  }

  /** Said once by the icon itself (Windows): the window closed and the app goes on here. */
  say(title: string, content: string): void {
    if (windows) this.#tray?.displayBalloon({ title, content, iconType: 'none', noSound: true, respectQuietTime: true });
  }
}

/** The number on the app's icon: the Dock's and the launcher's own; on Windows a small picture over the taskbar's button. */
export function showBadge(standing: Standing, language: Language, window: BrowserWindow | undefined): void {
  const count = badgeOf(standing);
  if (!windows) {
    app.setBadgeCount(count);
    return;
  }
  if (window === undefined || window.isDestroyed()) return;
  window.setOverlayIcon(count === 0 ? null : scaled(16, (pixels) => countIcon(pixels, count)), count === 0 ? '' : trayTip(standing, language));
}
