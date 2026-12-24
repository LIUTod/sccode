/** For the tests of commands: a POSIX shell on every system, a folder as it prints one, and folders taken away once nothing stands in them. */

import { rmSync } from 'node:fs';

import { bashOnWindows } from './gitbash.ts';

const windows = process.platform === 'win32';

/** What runs the commands of a test: on Windows the shell sccode itself finds there (Git for Windows' bash), elsewhere `sh`. */
export const posixShell = windows ? (bashOnWindows() ?? 'bash.exe of Git for Windows, which is not installed here') : '/bin/sh';

/** Prints the folder a command runs in, and what it prints for `path`. Git's bash writes `C:\a` as `/c/a` unless asked for the system's own. */
export const printFolder = windows ? 'pwd -W' : 'pwd';
export const folderPrinted = (path: string): string => (windows ? path.replaceAll('\\', '/') : path);

/**
 * Takes test folders away. Windows removes no folder a process stands in, and one just ended still stands there for a
 * moment: it is tried again until it goes.
 */
export async function takeAway(folders: readonly string[]): Promise<void> {
  const end = Date.now() + 8000;
  for (const folder of folders) {
    for (;;) {
      try {
        rmSync(folder, { recursive: true, force: true });
        break;
      } catch (error) {
        if (Date.now() > end) throw error;
        await new Promise((wait) => setTimeout(wait, 100));
      }
    }
  }
}
