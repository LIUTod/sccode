/** The main process's part of one area: settings, models, the look of the window. */

import { arch, release } from 'node:os';
import { isAbsolute, join } from 'node:path';

import { app, dialog, nativeImage, screen, shell } from 'electron';

import { machineHere } from '@sccode/session/machine';

import { canStay, loginItem, loginPlace, renewLogin, runItem, SERVICE_ONLY, type LoginItem } from '../login.ts';
import { bytesIn, pictures } from '../pictures.ts';
import type { MainKit } from './kit.ts';

/** The longest side a picture the page cannot read is given to it in. */
const LONGEST = 3840;
/** How long after the start the login item is looked at. */
const RENEW_MS = 10_000;

export function settings(kit: MainKit): void {
  const backgrounds = (): string => join(app.getPath('userData'), 'backgrounds');
  kit.answer('settings.picture', (id, small) => pictures(backgrounds()).read(id, small));
  kit.answer('settings.keep-picture', (whole, small) => pictures(backgrounds()).keep(whole, small));
  kit.answer('settings.drop-picture', (id) => pictures(backgrounds()).drop(id));
  // HEIC: read by the system where it can (macOS; Windows with its HEIF extension), from the file the person chose.
  kit.answer('settings.read-heic', async (path) => {
    if (typeof path !== 'string' || !isAbsolute(path) || !/\.(?:heic|heif|hif)$/i.test(path) || process.platform === 'linux') return undefined;
    try {
      const image = await nativeImage.createThumbnailFromPath(path, { width: LONGEST, height: LONGEST });
      return image.isEmpty() ? undefined : new Uint8Array(image.toPNG());
    } catch {
      return undefined;
    }
  });

  // Starting at login: the system keeps it, and is asked for it.
  const item = (): LoginItem => {
    // While developing, this program is Electron, and needs the app's folder to be started again.
    const command = [process.env['APPIMAGE'] ?? process.execPath, ...(app.isPackaged ? [] : [app.getAppPath()])];
    const args = [...command.slice(1).map((one) => `"${one}"`), SERVICE_ONLY];
    return loginItem({ command: kit.service, home: kit.home }, loginPlace(command, process.platform === 'win32' ? runItem(app, process.execPath, args) : undefined));
  };
  // Once the window is there: on Linux it asks a command.
  if (app.isPackaged && kit.selftest === undefined && canStay()) setTimeout(() => renewLogin(item(), process.execPath), RENEW_MS).unref();
  // The self-test must not touch the person's own login items: there it only remembers.
  let pretended = false;
  kit.answer('settings.login', (on) => {
    if (!canStay()) return { can: false, on: false };
    if (kit.selftest !== undefined) {
      if (typeof on === 'boolean') pretended = on;
      return { can: true, on: pretended };
    }
    try {
      if (typeof on === 'boolean') item().set(on);
      return { can: true, on: item().on() };
    } catch (error) {
      return { can: true, on: false, problem: error instanceof Error ? error.message : String(error) };
    }
  });

  kit.answer('settings.pick-folder', async (title) => {
    if (kit.selftest !== undefined) return kit.selftest;
    const options = { ...(typeof title === 'string' ? { title, message: title } : {}), properties: ['openDirectory' as const, 'createDirectory' as const] };
    const window = kit.window();
    const picked = window === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(window, options);
    return picked.canceled ? undefined : picked.filePaths[0];
  });
  kit.answer('settings.open-home', async () => {
    const failed = kit.selftest === undefined ? await shell.openPath(kit.home) : '';
    if (failed !== '') throw new Error(failed);
  });

  // The window's own room: the pictures kept, and what Chromium keeps to show pages sooner, which is made again.
  const cache = async (): Promise<number> => (await kit.window()?.webContents.session.getCacheSize().catch(() => 0)) ?? 0;
  kit.answer('settings.room', async (clear) => {
    const session = kit.window()?.webContents.session;
    const before = await cache();
    if (clear === true && session !== undefined) {
      await session.clearCache();
      await session.clearCodeCaches({}).catch(() => undefined);
    }
    const after = clear === true ? await cache() : before;
    return { pictures: bytesIn(backgrounds()), cache: after, freed: Math.max(0, before - after) };
  });

  // Two letters, as the person set it in the system; '' where that is not known.
  kit.answer('settings.region', () => (kit.selftest === undefined ? app.getLocaleCountryCode() : ''));

  // Facts about the system for a report: nothing that names the person, their computer or their folders.
  kit.answer('settings.system', async () => {
    const { size, scaleFactor } = screen.getPrimaryDisplay();
    // By the name people know, as an exported session says it: the kernel has a number of its own.
    const { system = `${process.platform} ${release()}`, arch: made = arch() } = await machineHere();
    return {
      app: app.isPackaged ? app.getVersion() : '',
      system: `${system} ${made}`,
      runtime: `Electron ${process.versions['electron'] ?? ''}, Chromium ${process.versions['chrome'] ?? ''}, Node ${process.versions.node}`,
      locale: app.getLocale(),
      screen: `${String(size.width)}x${String(size.height)} @${String(scaleFactor)}x`,
    };
  });

  if (kit.selftest === undefined) return;
  // Only for the self-test: another size of window, and the points of the window as they are drawn, to measure words on.
  kit.answer('settings.size', async (width, height) => {
    kit.window()?.setSize(Number(width), Number(height));
    await new Promise((done) => setTimeout(done, 400));
  });
  // Gives a file to the page's own file field, as the system's chooser would.
  kit.answer('settings.choose', async (name) => {
    const page = kit.window()?.webContents;
    if (page === undefined || typeof name !== 'string') return;
    const file = join(kit.home, '..', 'pictures', name);
    // Another area's walk may have left it attached (`areas/work.ts`).
    const attached = page.debugger.isAttached();
    if (!attached) page.debugger.attach('1.3');
    try {
      const { root } = (await page.debugger.sendCommand('DOM.getDocument')) as { root: { nodeId: number } };
      const { nodeId } = (await page.debugger.sendCommand('DOM.querySelector', { nodeId: root.nodeId, selector: '.wallpapers input[type="file"]' })) as { nodeId: number };
      await page.debugger.sendCommand('DOM.setFileInputFiles', { files: [file], nodeId });
    } finally {
      if (!attached) page.debugger.detach();
    }
  });
  kit.answer('settings.points', async (x, y, width, height) => {
    const image = await kit.window()?.webContents.capturePage({ x: Math.round(Number(x)), y: Math.round(Number(y)), width: Math.max(1, Math.round(Number(width))), height: Math.max(1, Math.round(Number(height))) });
    return image === undefined ? undefined : new Uint8Array(image.toBitmap());
  });
}
