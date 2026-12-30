/**
 * Git for Windows' bash, wherever it is installed: models write POSIX shell, and most computers people write code on
 * have it. Found from the `git` and `bash` on PATH, then from the places installers and package managers use; the
 * registry is not asked. `System32\bash.exe` and the store's alias start Linux beside Windows (another file system,
 * other programs), so they are never taken for it.
 */

import { existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { win32 } from 'node:path';
import { pathToFileURL } from 'node:url';

import { foldersOnPath, valueOf } from '@sccode/home/store';

export { foldersOnPath, valueOf };

type Env = Readonly<Record<string, string | undefined>>;
type Exists = (path: string) => boolean;

const same = (a: string, b: string): boolean => win32.normalize(a).replace(/\\$/, '').toLowerCase() === win32.normalize(b).replace(/\\$/, '').toLowerCase();

/** Above the program found, how far the installation's own folder may be: `mingw64\libexec\git-core\git.exe`. */
const UP = 3;

export function bashOnWindows(env: Env = process.env, exists: Exists = existsSync): string | undefined {
  const onPath = foldersOnPath(env);
  const git = onPath.find((folder) => exists(win32.join(folder, 'git.exe')));
  if (git !== undefined) {
    for (let up = 1; up <= UP; up += 1) {
      const root = win32.resolve(git, ...Array<string>(up).fill('..'));
      // A package manager's shims stand beside the folder of what they start.
      for (const place of [root, win32.join(root, 'apps', 'git', 'current')]) if (exists(win32.join(place, 'bin', 'bash.exe'))) return win32.join(place, 'bin', 'bash.exe');
    }
  }
  const windows = valueOf(env, 'SystemRoot') ?? 'C:\\Windows';
  const linux = [win32.join(windows, 'System32'), win32.join(windows, 'Sysnative'), win32.join(windows, 'SysWOW64')];
  const bash = onPath.find((folder) => !linux.some((other) => same(folder, other)) && !/\\WindowsApps\\?$/i.test(folder) && exists(win32.join(folder, 'bash.exe')));
  if (bash !== undefined) {
    // The one that sets up where its programs are, when there is one before it.
    const first = win32.resolve(bash, '..', '..', 'bin', 'bash.exe');
    return /\\usr\\bin\\?$/i.test(bash) && exists(first) ? first : win32.join(bash, 'bash.exe');
  }
  const drive = valueOf(env, 'SystemDrive') ?? 'C:';
  const under = (name: string, ...parts: readonly string[]): string[] => ((at) => (at === undefined ? [] : [win32.join(at, ...parts)]))(valueOf(env, name));
  const roots = [
    ...['ProgramFiles', 'ProgramW6432', 'ProgramFiles(x86)'].flatMap((name) => under(name, 'Git')),
    ...under('LOCALAPPDATA', 'Programs', 'Git'),
    ...under('SCOOP', 'apps', 'git', 'current'),
    ...under('USERPROFILE', 'scoop', 'apps', 'git', 'current'),
    ...under('SCOOP_GLOBAL', 'apps', 'git', 'current'),
    ...under('ProgramData', 'scoop', 'apps', 'git', 'current'),
    `${drive}\\tools\\git`,
    `${drive}\\Git`,
  ];
  return [...roots.map((root) => win32.join(root, 'bin', 'bash.exe')), `${drive}\\msys64\\usr\\bin\\bash.exe`].find(exists);
}

/** The environment for a shell found so: a bash started from `usr\bin` directly, with no login, has its own programs (`ls`, `grep`) only when that folder is on PATH. */
export function withItsTools(shell: string, env: Env): Env {
  const folder = /^([A-Za-z]:\\.*\\usr\\bin)\\bash(?:\.exe)?$/i.exec(shell)?.[1];
  if (folder === undefined || foldersOnPath(env).some((one) => same(one, folder))) return env;
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'Path';
  return { ...env, [key]: [folder, env[key]].filter((part) => part !== undefined && part !== '').join(';') };
}

/**
 * A path as this bash writes it, as Windows has it: `/c/Users/a` is `C:\Users\a`, and `/tmp` the person's temporary
 * folder. Its `pwd` and `ls` print paths so, and they come back in what the model asks for next. Any other path, and
 * every path on another system, stays as it is.
 */
export function asWindows(path: string, platform: NodeJS.Platform = process.platform, temporary: () => string = tmpdir): string {
  if (platform !== 'win32') return path;
  const drive = /^\/(?:cygdrive\/)?([A-Za-z])(\/.*)?$/s.exec(path);
  if (drive !== null) return win32.normalize(`${drive[1]!.toUpperCase()}:${drive[2] ?? '/'}`);
  return /^\/tmp(?:\/|$)/.test(path) ? win32.join(temporary(), path.slice('/tmp'.length)) : path;
}

/** A path of Windows as this bash writes it: `C:\Users\a` is `/c/Users/a`. */
export const asBash = (path: string): string => path.replaceAll('\\', '/').replace(/^([A-Za-z]):/, (_, drive: string) => `/${drive.toLowerCase()}`);

/** The address of a file made with such a path (`file://$PWD/a.html`), with the path as Windows has it. Any other address stays as it is. */
export function addressAsWindows(address: string, platform: NodeJS.Platform = process.platform, temporary: () => string = tmpdir): string {
  if (platform !== 'win32' || !/^\s*file:/i.test(address)) return address;
  try {
    const { host, pathname, search, hash } = new URL(address);
    const path = decodeURIComponent(pathname);
    const its = asWindows(path, platform, temporary);
    if (host !== '' || its === path) return address;
    return `${pathToFileURL(its, { windows: true }).href}${search}${hash}`;
  } catch {
    // No address, or one written wrong: whoever opens it says so.
    return address;
  }
}
