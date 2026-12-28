/**
 * The main process: the window, the folder dialog, and the host — started,
 * watched, restarted after a crash. It runs no session and carries none of their messages: the window and the host
 * talk over a pair of message ports this process only hands out.
 */

import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { app, BrowserWindow, dialog, ipcMain, Menu, MessageChannelMain, nativeTheme, screen, session, shell, systemPreferences, utilityProcess, type MenuItemConstructorOptions, type UtilityProcess } from 'electron';

import { keepDebuggerShut, SERVICE_FELL } from '@sccode/service/client';

import { SERVICE_ONLY, startServiceOnly } from './login.ts';
import { emulate } from './areas/emulated.ts';
import { areas } from './areas/index.ts';
import { beforeWindow, mayOpen } from './areas/platform.ts';
import { gitStateIn } from './git.ts';
import { askWhenStuck, loadAgain } from './fallen.ts';
import { keepFile } from './keep.ts';
import { AS_IT_IS, endFormerService, formerPlace, moveCommand, ownPlace } from './platform/former.ts';
import { languageOf } from './platform/language.ts';
import { listening } from './platform/listening.ts';
import { LEAST, placeOn, type Place } from './platform/place.ts';
import { APP_ID, programs } from './platform/programs.ts';
import { frame, ownsBar, reframe, type FrameAsked } from './platform/titlebar.ts';
import { writable } from './platform/updates/install.ts';
import { followWays } from './platform/ways.ts';

keepDebuggerShut();

const here = dirname(fileURLToPath(import.meta.url));
const { relay: HOST, service: SERVICE_COMMAND } = programs({ packed: app.isPackaged, resources: process.resourcesPath, here, exe: process.execPath, appImage: process.env['APPIMAGE'] });
const HOME = process.env['SCCODE_HOME'] ?? join(homedir(), '.sccode');
const mac = process.platform === 'darwin';
const windows = process.platform === 'win32';
/** False in a build that goes out (`build.mjs`): there the two below cannot be asked for. */
declare const CHECKS: boolean;
/** A picture of the window for checking the layout (`SCCODE_SHOT=<file.png>`): drawn off screen, saved, then quit. */
const shot = CHECKS ? process.env['SCCODE_SHOT'] : undefined;
/**
 * The window's self-test (`selftest.mjs`, `SCCODE_SELFTEST=<folder>`): the window walks through its parts on screen,
 * saving a picture at each step and the checks at the end, then quits. `SCCODE_SELFTEST_HIDE=1` draws it off screen.
 */
const selftest = CHECKS ? process.env['SCCODE_SELFTEST'] : undefined;
/** Drawn off screen: a picture for checking the layout, or a self-test asked to stay out of sight. */
const hidden = shot !== undefined || (selftest !== undefined && process.env['SCCODE_SELFTEST_HIDE'] === '1');

// The window's own storage elsewhere (`SCCODE_USER_DATA`): for trying the app without touching the person's.
if (process.env['SCCODE_USER_DATA'] !== undefined) app.setPath('userData', process.env['SCCODE_USER_DATA']);

// Notifications and the taskbar know the app by the name its installer gave it.
if (windows) app.setAppUserModelId(APP_ID);

let win: BrowserWindow | undefined;
let host: UtilityProcess | undefined;
let quitting = false;
/** Whether the page is there to be handed a port (`platform/listening.ts`). */
let listens = (): boolean => false;
let restarts = 0;
/** A relay that ran this long was well: when it ends, the wait before the next begins again at a second. */
const WELL_MS = 60_000;

/** Hands the window and the host a fresh pair of ports: after the page loads, and after the host restarts. */
function connect(): void {
  if (win === undefined || host === undefined || !listens()) return;
  const { port1, port2 } = new MessageChannelMain();
  host.postMessage({ face: true }, [port1]);
  win.webContents.postMessage('sccode:port', null, [port2]);
}

/** The system's proxy, which only this process can ask for: the service is told of it as it changes. */
const ways = followWays((url) => session.defaultSession.resolveProxy(url), (said) => host?.postMessage({ service: 'ways', ways: said }));
app.on('browser-window-focus', () => void ways.look());
ipcMain.on('sccode:online', () => void ways.look());

function startHost(): void {
  // Quitting began meanwhile: nothing is started any more, least of all while an update puts another app here.
  if (quitting) return;
  // The relay starts the service with this program as its Node when none runs (ELECTRON_RUN_AS_NODE). A proxy the
  // environment names by hand is Node's to use.
  const proxies = process.env['HTTPS_PROXY'] === undefined && process.env['https_proxy'] === undefined ? {} : { NODE_USE_ENV_PROXY: '1' };
  const child = utilityProcess.fork(HOST, [], { serviceName: 'sccode relay', env: { ...process.env, ...proxies, SCCODE_SERVICE: JSON.stringify(SERVICE_COMMAND) }, stdio: 'inherit' });
  host = child;
  const since = Date.now();
  child.once('spawn', () => connect());
  child.on('message', (message) => {
    const { service, of } = (message ?? {}) as { service?: unknown; of?: unknown };
    if (service === 'ways') void ways.asked(of);
  });
  child.once('exit', (code) => {
    if (host === child) host = undefined;
    if (quitting) return;
    // A host that stopped is started again: after 1, 2, 4 … seconds, at most 30; the window says it is reconnecting.
    win?.webContents.send('sccode:host', { running: false, fell: code === SERVICE_FELL });
    // One that ran for a while was well: what ended it is not what ended the last one.
    if (Date.now() - since > WELL_MS) restarts = 0;
    const wait = Math.min(30_000, 1000 * 2 ** restarts);
    restarts += 1;
    setTimeout(startHost, wait);
  });
}

/** How long the relay has to say it (ms). */
const GOODBYE_MS = 1000;
/** Quitting for good: the relay tells the service so and ends by itself (on Windows, ended from here it could say nothing); a hung one is ended. */
function goodbye(): void {
  quitting = true;
  const child = host;
  child?.postMessage({ service: 'gone' });
  setTimeout(() => child?.kill(), GOODBYE_MS);
}

/** Where the window was, kept between launches (`platform/place.ts` says what is made of it). */
const placeFile = (): string => join(app.getPath('userData'), 'window.json');
function lastPlace(): Place {
  let kept: unknown;
  try {
    kept = JSON.parse(readFileSync(placeFile(), 'utf8'));
  } catch {
    // None yet, or not readable: the first time's.
  }
  const main = screen.getPrimaryDisplay();
  return placeOn(kept, [main, ...screen.getAllDisplays().filter((display) => display.id !== main.id)].map((display) => display.workArea));
}
function keepPlace(window: BrowserWindow): void {
  let timer: NodeJS.Timeout | undefined;
  const save = (): void => {
    clearTimeout(timer);
    if (window.isDestroyed() || window.isMinimized() || shot !== undefined || selftest !== undefined) return;
    try {
      keepFile(placeFile(), JSON.stringify({ ...window.getNormalBounds(), maximized: window.isMaximized() } satisfies Place));
    } catch {
      // A place that cannot be kept is only a convenience lost.
    }
  };
  const soon = (): void => {
    clearTimeout(timer);
    timer = setTimeout(save, 400);
  };
  for (const event of ['resize', 'move', 'maximize', 'unmaximize'] as const) window.on(event as 'resize', soon);
  // Closed right after it was moved: where it is now.
  window.on('close', save);
}

/**
 * The person's settings for the window (设置): kept in `prefs.json` beside the window's place. The page gets them as
 * it starts and sends each change; what only this process can do (the theme of the system's own parts, the size of
 * everything, the menu's language) it does here.
 */
type Prefs = Record<string, unknown>;
const prefsFile = (): string => join(app.getPath('userData'), 'prefs.json');
/** As kept, and as they hold: with the system's language until one is chosen, which is not kept, so it goes on following. */
let kept: Prefs = {};
let prefs: Prefs = {};
function readPrefs(): Prefs {
  try {
    const read = JSON.parse(readFileSync(prefsFile(), 'utf8')) as unknown;
    return typeof read === 'object' && read !== null && !Array.isArray(read) ? (read as Prefs) : {};
  } catch {
    return {};
  }
}
function applyPrefs(window: BrowserWindow | undefined): void {
  // For pictures of the other theme while developing (`SCCODE_THEME=light|dark`); otherwise the person's, or the system's.
  const theme = process.env['SCCODE_THEME'] ?? prefs['theme'];
  // By the person's own picture: the light one, over which the page puts light words where the picture is dark (`lightWords`).
  const own = prefs['backApart'] !== true && (prefs['backLight'] as { readonly kind?: unknown } | null | undefined)?.kind === 'own';
  nativeTheme.themeSource = theme === 'light' || theme === 'dark' ? theme : theme === 'wall' && own ? 'light' : 'system';
  const zoom = typeof prefs['zoom'] === 'number' && prefs['zoom'] >= 0.75 && prefs['zoom'] <= 1.5 ? prefs['zoom'] : 1;
  if (window !== undefined && !window.isDestroyed()) {
    window.webContents.setZoomFactor(zoom);
    reframe(window, frameAsked());
  }
  setMenu(prefs['language'] === 'en' ? 'en' : 'zh');
}

/**
 * The menu: on macOS the app's own (settings with ⌘, and the editing commands text fields need); elsewhere none, the
 * window draws its own bar. Reloading and the developer tools only while developing.
 */
function setMenu(language: 'zh' | 'en'): void {
  if (!mac) return Menu.setApplicationMenu(null);
  const zh = language === 'zh';
  const openSettings = (): void => win?.webContents.send('sccode:open', 'settings');
  const template: MenuItemConstructorOptions[] = [
    {
      label: 'sccode',
      submenu: [
        { role: 'about', label: zh ? '关于 sccode' : 'About sccode' },
        { type: 'separator' },
        { label: zh ? '设置…' : 'Settings…', accelerator: 'CmdOrCtrl+,', click: openSettings },
        { type: 'separator' },
        { role: 'hide', label: zh ? '隐藏 sccode' : 'Hide sccode' },
        { role: 'hideOthers', label: zh ? '隐藏其他' : 'Hide Others' },
        { role: 'unhide', label: zh ? '全部显示' : 'Show All' },
        { type: 'separator' },
        { role: 'quit', label: zh ? '退出 sccode' : 'Quit sccode' },
      ],
    },
    {
      label: zh ? '编辑' : 'Edit',
      submenu: [
        { role: 'undo', label: zh ? '撤销' : 'Undo' },
        { role: 'redo', label: zh ? '重做' : 'Redo' },
        { type: 'separator' },
        { role: 'cut', label: zh ? '剪切' : 'Cut' },
        { role: 'copy', label: zh ? '拷贝' : 'Copy' },
        { role: 'paste', label: zh ? '粘贴' : 'Paste' },
        { role: 'selectAll', label: zh ? '全选' : 'Select All' },
      ],
    },
    {
      label: zh ? '窗口' : 'Window',
      submenu: [
        { role: 'minimize', label: zh ? '最小化' : 'Minimize' },
        { role: 'zoom', label: zh ? '缩放' : 'Zoom' },
        { type: 'separator' },
        { role: 'front', label: zh ? '前置全部窗口' : 'Bring All to Front' },
      ],
    },
    ...(app.isPackaged ? [] : [{ label: zh ? '开发' : 'Develop', submenu: [{ role: 'reload' as const }, { role: 'toggleDevTools' as const }] }]),
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

/** What the window's frame is made from (`platform/titlebar.ts`): the system, the theme as it is now or light words over the wallpaper, the person's settings. */
const frameAsked = (): FrameAsked => ({
  platform: process.platform,
  dark: nativeTheme.shouldUseDarkColors || prefs['lightWords'] === true,
  zoom: typeof prefs['zoom'] === 'number' && prefs['zoom'] >= 0.75 && prefs['zoom'] <= 1.5 ? prefs['zoom'] : 1,
  systemBar: prefs['systemBar'] === true,
  ...(windows && nativeTheme.shouldUseHighContrastColors ? { forcedInk: systemPreferences.getColor('window-text') } : {}),
});

/** Whether a window whose page hangs is to be loaded again; taken back (`gone`), it is waited for. Nothing is asked over a window that is not on the screen. */
async function askOfStuck(window: BrowserWindow, gone: AbortSignal): Promise<boolean> {
  if (!window.isVisible()) return false;
  const en = prefs['language'] === 'en';
  const { response } = await dialog.showMessageBox(window, {
    type: 'question',
    message: en ? 'The window is not responding' : '窗口没有响应',
    detail: en ? 'Tasks run in the background service. Reloading the window does not interrupt them.' : '任务在后台服务中运行，重新加载窗口不会中断任务。',
    buttons: en ? ['Reload', 'Keep Waiting'] : ['重新加载', '继续等待'],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
    signal: gone,
  });
  return response === 0;
}

function createWindow(): BrowserWindow {
  // Nothing of this window's own is on the computer yet: the opening is shown (`renderer/opening.tsx`), also in the walk through a first start.
  const opening = !existsSync(prefsFile()) && !existsSync(placeFile()) && shot === undefined && (selftest === undefined || process.env['SCCODE_SELFTEST_AREAS'] === 'first');
  kept = readPrefs();
  // The self-test reads the words it looks for: in Chinese, whatever the computer's language.
  prefs = { language: selftest === undefined ? languageOf(app.getPreferredSystemLanguages()) : 'zh', opening, ...kept };
  applyPrefs(undefined);
  const asked = frameAsked();
  const about = { version: app.isPackaged ? app.getVersion() : '', home: HOME, person: homedir() };
  const place: Place = shot === undefined && selftest === undefined ? lastPlace() : { width: 1000, height: 860, maximized: false };
  const window = new BrowserWindow({
    width: place.width,
    height: place.height,
    ...(place.x === undefined || place.y === undefined ? {} : { x: place.x, y: place.y }),
    minWidth: LEAST.width,
    minHeight: LEAST.height,
    show: false,
    title: 'sccode',
    // The self-test's window is the same on every computer, also one whose screen is lower than it.
    ...(selftest === undefined ? {} : { enableLargerThanScreen: true }),
    ...frame(asked),
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
      additionalArguments: [
        `--sccode-platform=${process.platform}`,
        `--sccode-about=${Buffer.from(JSON.stringify(about)).toString('base64')}`,
        ...(shot === undefined ? [] : ['--sccode-shot', `--sccode-shot-script=${Buffer.from(process.env['SCCODE_SHOT_SCRIPT'] ?? '[]').toString('base64')}`]),
        ...(selftest === undefined ? [] : ['--sccode-selftest', ...(hidden ? ['--sccode-selftest-hidden'] : []), `--sccode-selftest-areas=${process.env['SCCODE_SELFTEST_AREAS'] ?? ''}`, `--sccode-selftest-project=${Buffer.from(process.env['SCCODE_SELFTEST_PROJECT'] ?? '').toString('base64')}`]),
      ],
      ...(hidden ? { offscreen: { deviceScaleFactor: Number(process.env['SCCODE_SELFTEST_SCALE'] ?? 1) } } : {}),
      // A self-test keeps its frames running when other windows cover it, or what it checks would wait on them.
      ...(selftest === undefined ? {} : { backgroundThrottling: false }),
    },
  });
  // Shown once its first frame is drawn: no white flash.
  window.once('ready-to-show', () => {
    drawn ??= Date.now();
    if (hidden) return;
    if (place.maximized) window.maximize();
    window.show();
  });
  keepPlace(window);
  listens = listening(window.webContents, () => {
    applyPrefs(window);
    connect();
  });
  // A self-test would begin again from its first step: it says that its page is gone (below), and ends there.
  if (selftest === undefined) {
    loadAgain(window.webContents, () => quitting);
    askWhenStuck(window.webContents, (gone) => askOfStuck(window, gone), () => quitting);
  }
  // Links open in the person's browser, never inside the app; the one window the page may open is the small one it is asked for.
  window.webContents.setWindowOpenHandler(({ url, frameName }) => {
    const small = mayOpen(frameName, url);
    if (small !== undefined) return { action: 'allow', overrideBrowserWindowOptions: small };
    if (/^https?:\/\//.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  window.webContents.on('will-navigate', (event) => event.preventDefault());
  // The self-test prints what the page reports as wrong, and a page that went away, so a failure has its reason.
  if (selftest !== undefined) {
    window.webContents.once('dom-ready', () => void emulate(window.webContents));
    window.webContents.on('console-message', (event) => {
      if (event.level === 'error' || event.level === 'warning') process.stdout.write(`page ${event.level}: ${event.message}\n`);
    });
    window.webContents.on('render-process-gone', (_event, details) => process.stdout.write(`page gone: ${details.reason}\n`));
  }
  // The system's buttons follow the theme, whether the system or the settings changed it.
  const follow = (): void => reframe(window, frameAsked());
  if (!mac) {
    nativeTheme.on('updated', follow);
    window.once('closed', () => nativeTheme.off('updated', follow));
  }
  void window.loadFile(join(here, 'renderer', 'index.html'), { query: { bar: ownsBar(asked) ? 'app' : 'system' } });
  if (shot !== undefined) {
    const wait = Number(process.env['SCCODE_SHOT_WAIT'] ?? '3000');
    window.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        void window.webContents.capturePage().then((image) => {
          writeFileSync(shot, image.toPNG());
          quitting = true;
          app.quit();
        });
      }, wait);
    });
  }
  return window;
}

/** The window in front: from hidden, folded to the Dock or the taskbar, or made again when it is gone. Never while it is drawn off screen. */
function showWindow(): void {
  if (hidden || !app.isReady()) return;
  if (win === undefined || win.isDestroyed()) {
    win = createWindow();
    return;
  }
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

// The self-test's calls: a picture of the window now, kept under the step's name; the checks so far; all of them, and quitting.
let selftestSteps = 0;
/** When the page was first drawn, for the time a start takes. */
let drawn: number | undefined;
ipcMain.handle('sccode:selftest-shot', async (_event, name: unknown) => {
  if (selftest === undefined || win === undefined || typeof name !== 'string') return undefined;
  // Asked for before the window has drawn anything, or while what draws it starts again, a picture is refused.
  let image;
  for (let left = 20; ; left -= 1) {
    try {
      image = await win.webContents.capturePage();
      break;
    } catch (error) {
      if (left === 0) throw error;
      await new Promise((wait) => setTimeout(wait, 250));
    }
  }
  selftestSteps += 1;
  const file = `${String(selftestSteps).padStart(2, '0')}-${name.replace(/[^\w-]/g, '_')}.png`;
  writeFileSync(join(selftest, file), image.toPNG());
  return file;
});
/** What has been checked so far, kept after every step: a walk cut short still says how far it came. */
const keepResults = (results: unknown, ended: boolean): void => {
  if (selftest !== undefined) writeFileSync(join(selftest, 'results.json'), JSON.stringify({ ...(results as object), drawn, ended }, null, 2));
};
ipcMain.handle('sccode:selftest-so-far', (_event, results: unknown) => keepResults(results, false));
ipcMain.handle('sccode:selftest-done', (_event, results: unknown) => {
  if (selftest === undefined) return;
  keepResults(results, true);
  quitting = true;
  app.quit();
});

areas({
  window: () => win,
  prefs: () => prefs,
  home: HOME,
  service: SERVICE_COMMAND,
  selftest,
  answer: (name, how) => ipcMain.handle(`sccode:${name}`, (_event, ...args: unknown[]) => how(...args)),
  tell: (name, value) => win?.webContents.send(`sccode:${name}`, value),
  show: showWindow,
  reopen: () => {
    // The new one first: with no window at all the app would leave.
    const old = win;
    win = createWindow();
    old?.destroy();
  },
  letGo: goodbye,
});

// The project's git state for the title bar: only for a folder that is there, read when the window asks.
ipcMain.handle('sccode:git-state', (_event, project: unknown) => {
  if (typeof project !== 'string' || !isAbsolute(project) || !existsSync(project)) return undefined;
  return gitStateIn(project);
});

// Text the window saves where the person chooses (an exported session): the save dialog, then the file; the path it went to.
ipcMain.handle('sccode:save-text', async (_event, name: unknown, text: unknown) => {
  if (typeof name !== 'string' || typeof text !== 'string') return undefined;
  // The self-test has no one to answer a dialog: the file goes into its own folder.
  if (selftest !== undefined) {
    const path = join(selftest, 'export.md');
    writeFileSync(path, text);
    return path;
  }
  const options = { title: prefs['language'] === 'en' ? 'Save' : '保存', defaultPath: join(app.getPath('documents'), name.replace(/[\\/:*?"<>|\n\r]+/g, ' ').trim().slice(0, 120) || 'session.md') };
  const chosen = win === undefined ? await dialog.showSaveDialog(options) : await dialog.showSaveDialog(win, options);
  if (chosen.canceled || chosen.filePath === undefined || chosen.filePath === '') return undefined;
  writeFileSync(chosen.filePath, text);
  return chosen.filePath;
});

ipcMain.handle('sccode:pick-folder', async () => {
  // The one the self-test made for this (`selftest-seed/folders.mjs`).
  if (selftest !== undefined) return join(dirname(selftest), 'beside', 'api');
  const options = { title: prefs['language'] === 'en' ? 'Choose a folder' : '选择文件夹', properties: ['openDirectory' as const, 'createDirectory' as const] };
  const picked = win === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(win, options);
  return picked.canceled ? undefined : picked.filePaths[0];
});
ipcMain.handle('sccode:pick-files', async () => {
  // The self-test chooses none: no window of the system comes up for it.
  if (selftest !== undefined) return [];
  const options = { title: prefs['language'] === 'en' ? 'Choose files to send' : '选择要发送的文件', properties: ['openFile' as const, 'multiSelections' as const] };
  const picked = win === undefined ? await dialog.showOpenDialog(options) : await dialog.showOpenDialog(win, options);
  return picked.canceled ? [] : picked.filePaths;
});
// These two are answered once it is known whether it could be done: the page says when not (`renderer/saved.ts`).
ipcMain.handle('sccode:open-external', async (_event, url: unknown) => {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) throw new Error('not the address of a page');
  // The self-test presses such links too: nobody's browser opens for it.
  if (selftest === undefined) await shell.openExternal(url);
});
ipcMain.handle('sccode:show-file', async (_event, path: unknown) => {
  if (typeof path !== 'string') return;
  // Of a place that is not there the system says nothing.
  await stat(path);
  if (selftest === undefined) shell.showItemInFolder(path);
});
// As they are when a page begins, also one loaded again after changes: it waits for them, so its first frame has them.
ipcMain.on('sccode:prefs', (event) => (event.returnValue = prefs));
ipcMain.handle('sccode:set-prefs', (_event, patch: unknown) => {
  if (typeof patch !== 'object' || patch === null || Array.isArray(patch)) return;
  kept = { ...kept, ...(patch as Prefs) };
  prefs = { ...prefs, ...(patch as Prefs) };
  applyPrefs(win);
  // Settings that cannot be kept last until the app closes: the page says so.
  keepFile(prefsFile(), JSON.stringify(kept, null, 2));
});
// A notification clicked: the window comes to the front.
ipcMain.handle('sccode:focus', () => showWindow());

app.on('before-quit', (event) => {
  // The person is told first what happens to what runs or waits (`areas/platform.ts`).
  if (event.defaultPrevented) return;
  goodbye();
});
app.on('window-all-closed', () => {
  // On macOS the app stays until the person quits it; the host's work goes on meanwhile.
  if (!mac) app.quit();
});
/**
 * One app for each place its window's storage is in: opened again while it runs (closed to the tray, or behind other
 * windows), the one that runs shows its window and the new one leaves.
 */
const serviceOnly = process.argv.includes(SERVICE_ONLY);
const only = hidden || serviceOnly || app.requestSingleInstanceLock();
if (!only) app.exit(0);
app.on('second-instance', () => showWindow());

/** The app before this one put this one where it was, under its own name (`platform/former.ts`): moved, and opened again. */
function takesItsName(): boolean {
  if (!app.isPackaged || process.argv.includes(AS_IT_IS)) return false;
  const place = ownPlace(process.execPath, { may: writable });
  if (place === undefined) return false;
  const { command, args } = moveCommand(process.pid, place);
  spawn(command, args, { detached: true, stdio: 'ignore' }).unref();
  app.exit(0);
  return true;
}

void app.whenReady().then(async () => {
  if (!only) return;
  // Started by the login item where it cannot start the service itself (Windows, Linux): the service, and no window.
  if (serviceOnly) {
    startServiceOnly({ command: SERVICE_COMMAND, home: HOME });
    app.exit(0);
    return;
  }
  if (hidden) app.dock?.hide();
  if (selftest !== undefined) mkdirSync(selftest, { recursive: true });
  // A new version fetched earlier is put in place now, and opens in this one's stead (`platform/updates/updater.ts`).
  if (!hidden && takesItsName()) return;
  if (await beforeWindow()) return;
  // Making the window holds this process for a while: what starts beside it is asked for first.
  startHost();
  // Opened a second time while an update was looked for, it has its window.
  if (win === undefined) win = createWindow();
  // Nothing waits for it, and nothing here depends on it: tried again at the next start.
  if (app.isPackaged && selftest === undefined) void endFormerService(formerPlace()).catch(() => undefined);
});
