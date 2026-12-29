/**
 * The main process's part of one area: the systems it runs on. Here: the icon in the menu bar or the tray with its small
 * window, the number on the app's icon, what closing the window does, and the word before quitting. The page says
 * how the work stands when it changes; nothing here asks for it. All that runs while all is still is one look a second
 * at whether this process answers, with a window in front (`platform/hung.ts`).
 */

import { execFile } from 'node:child_process';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { app, BrowserWindow, nativeTheme, Notification, powerMonitor, session, type BrowserWindowConstructorOptions } from 'electron';

import { logLine, watchStrain } from '@sccode/service/client';

import { watchComputer, type Part } from '../platform/computer.ts';
import { tellOfPage, whileInFront } from '../platform/hung.ts';
import { SmallWindow } from '../platform/smallwindow.ts';
import { asksFirst, closing, standingFrom, trayTip, type Language } from '../platform/standing.ts';
import { systemTheme } from '../platform/systemtheme.ts';
import { showBadge, TrayIcon, trayMenu } from '../platform/tray.ts';
import { updates, type Updates } from '../platform/updates/index.ts';
import { emulate } from './emulated.ts';
import type { MainKit } from './kit.ts';

/** False in a build that goes out (`build.mjs`). */
declare const CHECKS: boolean;

const linux = process.platform === 'linux';

/** Whether a Linux desktop shows tray icons at all: whether anything on the session's bus takes them. GNOME does not without an extension, and an app hidden there would be gone. */
export async function traysShown(run: (command: string, args: readonly string[]) => Promise<string>): Promise<boolean> {
  const name = 'org.kde.StatusNotifierWatcher';
  const ways: readonly (readonly [string, readonly string[]])[] = [
    ['dbus-send', ['--session', '--print-reply', '--dest=org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus.NameHasOwner', `string:${name}`]],
    ['gdbus', ['call', '--session', '--dest', 'org.freedesktop.DBus', '--object-path', '/org/freedesktop/DBus', '--method', 'org.freedesktop.DBus.NameHasOwner', name]],
  ];
  for (const [command, args] of ways) {
    try {
      return /\btrue\b/.test(await run(command, args));
    } catch {
      // Not on this computer: the other one.
    }
  }
  return false;
}
const ran = (command: string, args: readonly string[]): Promise<string> => new Promise((done, failed) => execFile(command, args, { timeout: 3000, encoding: 'utf8' }, (error, out) => (error === null ? done(out) : failed(error))));

/** WM_SETTINGCHANGE. */
const SETTING_CHANGED = 0x001a;

/** How long the page has to draw the word before quitting; one that does not answer must not keep the app open. */
const ANSWERS_MS = 2000;

let updating: Updates | undefined;
/** For the main process, before it opens a window: whether it is leaving for a new version instead. */
export const beforeWindow = async (): Promise<boolean> => (await updating?.beforeWindow()) ?? false;
let small: SmallWindow | undefined;
/** For the main process: what a window the page opens by this name may be; undefined: none (`platform/smallwindow.ts`). */
export const mayOpen = (name: string, url: string): BrowserWindowConstructorOptions | undefined => small?.allows(name, url);

export function platform(kit: MainKit): void {
  /** Nothing of the system's is touched while the window is only drawn for a picture. */
  const real = kit.selftest === undefined && !(CHECKS && process.env['SCCODE_SHOT'] !== undefined);
  let standing = standingFrom(undefined);
  let language: Language = 'zh';
  let leaving = false;
  /** Set once known: a tray icon can be seen here. */
  let trays = !linux;
  let unanswered: NodeJS.Timeout | undefined;

  const does = {
    open: () => kit.show(),
    session: (session: string) => {
      kit.show();
      kit.tell('platform.open', session);
    },
    fresh: () => {
      kit.show();
      kit.tell('platform.new', true);
    },
    settings: () => {
      kit.show();
      kit.tell('platform.settings', true);
    },
    quit: () => app.quit(),
    small: () => void (leaving || opening.press()),
  };
  const icon = new TrayIcon(does);
  const opening = new SmallWindow({
    page: kit.window,
    icon: () => icon.place,
    zoom: () => {
      const { zoom } = kit.prefs();
      return typeof zoom === 'number' && zoom >= 0.75 && zoom <= 1.5 ? zoom : 1;
    },
    dark: () => nativeTheme.shouldUseDarkColors || kit.prefs()['lightWords'] === true,
    shows: real,
    ask: (how) => kit.tell('platform.small', how),
    instead: () => kit.show(),
  });
  small = opening;
  /** Nothing of the bar's is left behind, and nothing is opened from it any more. */
  const leave = (): void => {
    leaving = true;
    opening.close();
    icon.hide();
  };
  /** The person's choice (`tray`; on unless turned off): on macOS the icon in the menu bar, elsewhere whether closing leaves the app in the tray. */
  const look = (): void => {
    // Before the window there are no settings to go by, and making the icon would hold it up.
    if (!real || leaving || kit.window() === undefined) return;
    if (trays && kit.prefs()['tray'] !== false) icon.show(standing, language);
    else icon.hide();
    showBadge(standing, language, kit.window());
  };

  kit.answer('platform.state', (said: unknown) => {
    standing = standingFrom(said);
    language = (said as { language?: unknown } | null)?.language === 'en' ? 'en' : 'zh';
    look();
    updating?.settled();
  });
  // A setting of this area changed (`tray`).
  kit.answer('platform.look', look);
  kit.answer('platform.reopen', () => real && kit.reopen());
  kit.answer('platform.trays', () => trays);
  // The small window: how high what the page drew in it is, and its own way out of the app.
  kit.answer('platform.small-size', (height: unknown) => opening.sized(height));
  kit.answer('platform.leave', () => real && does.quit());

  // ---------- what it leaves in the log

  const log = (line: string): void => logLine(kit.home, line);
  const running = (): string => `windows ${String(BrowserWindow.getAllWindows().length)}, turns ${String(standing.running)}, background commands ${String(standing.jobs)}, terminals ${String(standing.programs)}`;
  if (real) app.on('web-contents-created', (_event, page) => tellOfPage(page, log, running));

  // ---------- closing the window

  const told = (): string => join(app.getPath('userData'), 'tray-told');
  const hide = (window: BrowserWindow): void => {
    // A window hidden while it fills the screen leaves an empty one behind on macOS: out of it first.
    if (window.isFullScreen()) {
      window.once('leave-full-screen', () => window.hide());
      window.setFullScreen(false);
    } else window.hide();
    if (process.platform === 'darwin' || existsSync(told())) return;
    // Said once: the window is gone from the taskbar, the app is not.
    const zh = language === 'zh';
    const [title, body] = zh ? ['sccode 仍在运行', '窗口已关闭，可从托盘图标打开或退出。关闭窗口后是否继续运行可在设置中更改。'] : ['sccode is still running', 'The window is closed. Open or quit sccode from the tray icon. Whether it keeps running can be changed in Settings.'];
    if (linux) new Notification({ title, body }).show();
    else icon.say(title, body);
    try {
      writeFileSync(told(), '');
    } catch {
      // Said again next time.
    }
  };
  updating = updates(
    kit,
    () => standing.waiting.length > 0,
    () => {
      leave();
      app.quit();
    },
  );
  app.on('browser-window-created', (_created, window) => {
    if (opening.takes(window)) return;
    window.once('ready-to-show', () => {
      updating?.drawn();
      updating?.front();
      // Once the window is up.
      setImmediate(look);
    });
    window.on('focus', () => updating?.front());
    // Windows tells every window that a setting of its own changed; that the taskbar's shade did, it says in no other way.
    if (process.platform === 'win32') window.hookWindowMessage(SETTING_CHANGED, () => icon.look());
    // Windows makes a new taskbar button for a window that was hidden or made again, without the number.
    window.on('show', () => window === kit.window() && look());
    window.on('close', (event) => {
      if (!real || leaving || window !== kit.window()) return;
      event.preventDefault();
      // Quitting goes the same way as from the menu, with the window still there to say what happens.
      if (closing(process.platform, icon.shown) === 'hide') hide(window);
      else app.quit();
    });
    window.on('enter-full-screen', () => window === kit.window() && kit.tell('platform.full', true));
    window.on('leave-full-screen', () => window === kit.window() && kit.tell('platform.full', false));
    // Windows is being shut down or signed out of: nothing is asked.
    window.on('query-session-end', () => (leaving = true));
  });
  app.on('activate', () => real && kit.show());

  // ---------- quitting

  /** Whether the page is there to say it: shown what is asked of it, and drawing. */
  const ask = (): boolean => {
    const page = kit.window()?.webContents;
    if (page === undefined || page.isDestroyed() || page.isCrashed() || page.isLoading()) return false;
    kit.show();
    kit.tell('platform.quitting', { stays: kit.prefs()['stay'] === true });
    return true;
  };
  app.on('before-quit', (event) => {
    if (!real || leaving) return;
    opening.close();
    if (asksFirst(standing, kit.prefs()['stay'] === true) && ask()) {
      event.preventDefault();
      clearTimeout(unanswered);
      unanswered = setTimeout(() => {
        leaving = true;
        app.quit();
      }, ANSWERS_MS);
      return;
    }
    leave();
  });
  kit.answer('platform.asking', () => clearTimeout(unanswered));
  kit.answer('platform.quit', () => {
    if (!real) return;
    leave();
    app.quit();
  });

  // Asked while the workbench is looked at (`gauges.ts`); `service`: that process's own part, which the page has from it.
  const computer = watchComputer(
    // Windows tells what of it no other process shares, which its own list of tasks says too.
    () => app.getAppMetrics().map(({ pid, cpu, memory }): Part => ({ pid, cpu: cpu.cumulativeCPUUsage ?? 0, memory: (memory.privateBytes ?? memory.workingSetSize) * 1024 })),
    () => session.defaultSession.resolveProxy('https://example.com'),
  );
  kit.answer('platform.computer', (service: unknown) => computer(((one) => (typeof one?.pid === 'number' && typeof one.cpu === 'number' && typeof one.memory === 'number' ? [one as Part] : []))(service as Partial<Part> | undefined)));

  void app.whenReady().then(async () => {
    // The computer is shutting down: no question holds it up.
    powerMonitor.on('shutdown', () => (leaving = true));
    if (real) {
      const memory = (): Record<string, number> => Object.fromEntries(app.getAppMetrics().map(({ pid, type, memory: { workingSetSize } }) => [`the ${type} process ${String(pid)}`, workingSetSize / 1024]));
      whileInFront(watchStrain({ log, who: 'the main process', running, memory, round: Infinity }), app as never, powerMonitor as never, () => BrowserWindow.getFocusedWindow() !== null);
    }
    if (!linux) return;
    trays = await traysShown(ran);
    look();
  });

  if (kit.selftest === undefined) return;
  // Only for the self-test: what the icon would say and list (`whole`: where the menu is all there is), its small window
  // as pressed at some place and never shown, the word before quitting, and the system's high contrast.
  kit.answer('platform.tray', (whole: unknown) => ({ tip: trayTip(standing, language), counted: standing.counted, lines: trayMenu(standing, language, does, whole === true).items.map((item) => (item.type === 'separator' ? '-' : item.label)) }));
  kit.answer('platform.press', (at: unknown, whole: unknown) => trayMenu(standing, language, does, whole === true).items[Number(at)]?.click());
  kit.answer('platform.small-open', (place: unknown) => opening.open(place as Electron.Rectangle));
  kit.answer('platform.small-close', () => opening.close());
  kit.answer('platform.small-shot', async (name: unknown) => {
    // A window that is not shown draws only when asked for its picture: the first ones are of what it was before.
    for (let n = 0; n < 3; n += 1) await opening.window?.webContents.capturePage().then(() => new Promise((done) => setTimeout(done, 150)));
    const image = await opening.window?.webContents.capturePage();
    if (image !== undefined && kit.selftest !== undefined) writeFileSync(join(kit.selftest, `small-${String(name).replace(/[^\w-]/g, '_')}.png`), image.toPNG());
    return opening.window?.getBounds();
  });
  kit.answer('platform.ask', ask);
  kit.answer('platform.size', (width: unknown, height: unknown) => kit.window()?.setSize(Number(width), Number(height)));
  kit.answer('platform.contrast', (on: unknown) => emulate(kit.window()?.webContents, on === true ? [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-color-scheme', value: 'dark' }] : []));
  // The theme as each part has it (`selftest/theme.ts`): the page by its own look, the icon and the system's buttons by
  // what they were last given. The system's own is changed only where `systemTheme` may.
  if (CHECKS) {
    let ink: string | undefined;
    kit.answer('platform.theme', () => ({ dark: nativeTheme.shouldUseDarkColors, source: nativeTheme.themeSource, ground: kit.window()?.getBackgroundColor(), tray: icon.shade, ink, began: process.env['SCCODE_SELFTEST_SYSTEM'] === 'dark' }));
    kit.answer('platform.turn', async (dark: unknown) => {
      const [system, window] = [await systemTheme(), kit.window()];
      if (system === undefined || window === undefined) return false;
      if (process.platform !== 'darwin' && icon.shade === undefined) {
        icon.show(standing, language);
        const give = window.setTitleBarOverlay.bind(window);
        window.setTitleBarOverlay = (look) => {
          ink = look.symbolColor;
          give(look);
        };
      }
      return system.turn(dark === true);
    });
  }
}
