/** Python found on an invented Windows: only the files a test puts there exist, names compared as Windows does. */

import { win32 } from 'node:path';
import { describe, expect, it } from 'vitest';

import { pythonOnWindows } from './findpython.ts';

const HOME = { SystemDrive: 'C:', ProgramFiles: 'C:\\Program Files', LOCALAPPDATA: 'C:\\Users\\li\\AppData\\Local' };
const STORE = 'C:\\Users\\li\\AppData\\Local\\Microsoft\\WindowsApps';
const find = (path: string, files: readonly string[], aliases: Readonly<Record<string, string>> = {}): string | undefined => {
  const there = [...files, ...Object.keys(aliases)];
  return pythonOnWindows(
    { ...HOME, Path: path },
    {
      exists: (file) => there.some((one) => one.toLowerCase() === file.toLowerCase()),
      list: (folder) => [...new Set(there.filter((one) => one.toLowerCase().startsWith(`${win32.normalize(folder).replace(/\\$/, '').toLowerCase()}\\`)).map((one) => one.slice(win32.normalize(folder).replace(/\\$/, '').length + 1).split('\\')[0]!))],
      starts: (alias) => aliases[alias],
    },
  );
};
const REDIRECTOR = 'C:\\Program Files\\WindowsApps\\Microsoft.DesktopAppInstaller_1.22_x64__8wekyb3d8bbwe\\AppInstallerPythonRedirector.exe';

describe('Python on Windows', () => {
  it('the alias of a new account is none: it only opens the store', () => {
    const stub = { [`${STORE}\\python.exe`]: REDIRECTOR, [`${STORE}\\python3.exe`]: REDIRECTOR };
    expect(find(`C:\\Windows\\system32;${STORE}`, [], stub)).toBeUndefined();
    // Before the one there is on the PATH, or beside one that is not on it.
    expect(find(`${STORE};D:\\Python312`, ['D:\\Python312\\python.exe'], stub)).toBe('D:\\Python312\\python.exe');
    expect(find(STORE, ['C:\\Users\\li\\AppData\\Local\\Programs\\Python\\Python39\\python.exe', 'C:\\Users\\li\\AppData\\Local\\Programs\\Python\\Python313\\python.exe'], stub)).toBe('C:\\Users\\li\\AppData\\Local\\Programs\\Python\\Python313\\python.exe');
  });

  it('the store’s own Python, installed, is one', () => {
    const real = 'C:\\Program Files\\WindowsApps\\PythonSoftwareFoundation.Python.3.12_x64__qbz5n2kfra8p0\\python3.12.exe';
    expect(find(STORE, [], { [`${STORE}\\python.exe`]: real })).toBe(`${STORE}\\python.exe`);
  });

  it('put in for everyone, or at the root of the disk; one for another processor only when there is no other; never the old 2', () => {
    expect(find('C:\\Windows', ['C:\\Program Files\\Python311\\python.exe'])).toBe('C:\\Program Files\\Python311\\python.exe');
    expect(find('C:\\Python27', ['C:\\Python27\\python.exe', 'C:\\Python310\\python.exe'])).toBe('C:\\Python310\\python.exe');
    expect(find('', ['C:\\Program Files\\Python313-32\\python.exe', 'C:\\Program Files\\Python311\\python.exe'])).toBe('C:\\Program Files\\Python311\\python.exe');
    expect(find('C:\\Windows', [])).toBeUndefined();
  });
});
