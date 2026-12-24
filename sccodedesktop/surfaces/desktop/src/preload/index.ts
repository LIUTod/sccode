/**
 * The page's only door to the computer: the port to the host (handed over as it comes), choosing a folder, opening a
 * link in the person's browser. Nothing else: the page cannot read the disk, run anything, or see a key.
 */

import { contextBridge, ipcRenderer, webUtils } from 'electron';

/** The page's window, as much of it as this script uses (it is type-checked with Node's types, not the browser's). */
declare const window: { postMessage(message: unknown, targetOrigin: string, transfer?: unknown[]): void; addEventListener(event: 'online', listener: () => void): void };

const flag = (name: string): string | undefined => process.argv.find((arg) => arg.startsWith(`--${name}=`))?.slice(name.length + 3);

// The port goes to the page as a window message: ports cannot cross the bridge any other way.
ipcRenderer.on('sccode:port', (event) => window.postMessage('sccode:port', '*', [...event.ports]));
ipcRenderer.on('sccode:host', (_event, state: unknown) => window.postMessage({ sccodeHost: state }, '*'));

// The network is back, and may be another one: the system's proxy is asked for again.
window.addEventListener('online', () => ipcRenderer.send('sccode:online'));

/** A value the main process handed over as base64 JSON (UTF-8). A sandboxed preload has no Buffer: the web's own decoding. */
const handed = (name: string): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(flag(name) ?? ''), (char) => char.charCodeAt(0)))) as unknown;
  } catch {
    return {};
  }
};

contextBridge.exposeInMainWorld('sccode', {
  platform: flag('sccode-platform') ?? 'darwin',
  /** The person's settings as kept, and what the window says about itself (version, where the home is). */
  prefs: ipcRenderer.sendSync('sccode:prefs') as unknown,
  about: handed('sccode-about'),
  setPrefs: (patch: Record<string, unknown>): Promise<void> => ipcRenderer.invoke('sccode:set-prefs', patch),
  focus: (): Promise<void> => ipcRenderer.invoke('sccode:focus'),
  /** The menu asks for something to be opened (settings). */
  onOpen: (listener: (what: string) => void): void => void ipcRenderer.on('sccode:open', (_event, what: string) => listener(what)),
  shot: process.argv.includes('--sccode-shot'),
  selftest: process.argv.includes('--sccode-selftest'),
  selftestProject: (() => {
    try {
      return new TextDecoder().decode(Uint8Array.from(atob(flag('sccode-selftest-project') ?? ''), (char) => char.charCodeAt(0)));
    } catch {
      return '';
    }
  })(),
  selftestAreas: (flag('sccode-selftest-areas') ?? '').split(',').filter((name) => name !== ''),
  selftestHidden: process.argv.includes('--sccode-selftest-hidden'),
  selftestShot: (name: string): Promise<string | undefined> => ipcRenderer.invoke('sccode:selftest-shot', name),
  selftestSoFar: (results: unknown): Promise<void> => ipcRenderer.invoke('sccode:selftest-so-far', results),
  selftestDone: (results: unknown): Promise<void> => ipcRenderer.invoke('sccode:selftest-done', results),
  shotScript: flag('sccode-shot-script') ?? '',
  pickFolder: (): Promise<string | undefined> => ipcRenderer.invoke('sccode:pick-folder'),
  pickFiles: (): Promise<string[]> => ipcRenderer.invoke('sccode:pick-files'),
  /** Where a file dropped on the window is on disk ('' for one that has no path, like a picture pasted in). */
  pathOf: (file: unknown): string => webUtils.getPathForFile(file as Parameters<typeof webUtils.getPathForFile>[0]),
  openExternal: (url: string): Promise<void> => ipcRenderer.invoke('sccode:open-external', url),
  showFile: (path: string): Promise<void> => ipcRenderer.invoke('sccode:show-file', path),
  /** An area's own request to the main process (`src/main/areas/`), by its name (`<area>.<what>`). */
  call: (name: string, ...args: unknown[]): Promise<unknown> => (/^[a-z]+\.[a-z-]+$/.test(name) ? ipcRenderer.invoke(`sccode:${name}`, ...args) : Promise.reject(new Error(`no request ${name}`))),
  /** What the main process tells an area as it happens; returns: stop listening. */
  on: (name: string, listener: (value: unknown) => void): (() => void) => {
    if (!/^[a-z]+\.[a-z-]+$/.test(name)) throw new Error(`no notice ${name}`);
    const pass = (_event: unknown, value: unknown): void => listener(value);
    ipcRenderer.on(`sccode:${name}`, pass);
    return () => void ipcRenderer.removeListener(`sccode:${name}`, pass);
  },
  /** Saves text where the person chooses; the path, or undefined when they did not. */
  saveText: (name: string, text: string): Promise<string | undefined> => ipcRenderer.invoke('sccode:save-text', name, text),
  /** The project's branch and what is not committed, for the title bar. */
  gitState: (project: string): Promise<{ branch: string; ahead: number; changed: number } | undefined> => ipcRenderer.invoke('sccode:git-state', project),
});
