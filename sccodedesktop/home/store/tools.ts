/**
 * What to start a program by.
 *
 * On Windows a name alone is looked for in the folder a program is started in before anywhere else, and that is often a
 * project: a `git.exe` in it would be run as soon as sccode looks at the project. So there everything sccode starts by
 * itself is started by its whole path (`programAt`).
 *
 * Programs that are on the PATH and are not there. A Mac has `/usr/bin/git` and `/usr/bin/python3` from the start; until
 * Apple's developer tools are installed they are stand-ins, and starting one puts up the system's window that offers
 * the install. sccode looks at git by itself, so on such a Mac it would come up again and again, asked for by no one.
 */

import { existsSync, lstatSync, readdirSync, readlinkSync, rmSync } from 'node:fs';
import { join, win32 } from 'node:path';

type Env = Readonly<Record<string, string | undefined>>;
type Exists = (path: string) => boolean;

/** Where the stand-ins look for the real ones: the folder chosen, then the two places they are installed to. */
const TOOLS = ['/var/db/xcode_select_link', '/Applications/Xcode.app/Contents/Developer', '/Library/Developer/CommandLineTools'];
const STAND_INS: ReadonlySet<string> = new Set(['/usr/bin/git', '/usr/bin/python3']);

/** Whether a program found is only the system's stand-in for one not installed. */
export function standsInOnly(path: string, env: Env = process.env, platform: NodeJS.Platform = process.platform, exists: Exists = existsSync): boolean {
  if (platform !== 'darwin' || !STAND_INS.has(path)) return false;
  return ![...(env['DEVELOPER_DIR'] === undefined ? [] : [env['DEVELOPER_DIR']]), ...TOOLS].some(exists);
}

/**
 * An empty file by the name git has for it on every system: as its settings, none; as the folder of its hooks, none.
 * Not Node's `devNull`, which is `\\.\nul` on Windows: git cannot open that and stops at once.
 */
export const EMPTY_TO_GIT = '/dev/null';

/** Before git's command, where git keeps what is on disk: on Windows it fails on a path of more than 260 characters unless told, and then keeps nothing. */
export const LONG_PATHS: readonly string[] = ['-c', 'core.longpaths=true'];

/**
 * Whether git made this store of its own to the end: the place for what it keeps comes last. One cut off before that
 * (a crash, the power gone) is made anew, which git allows once its locks are gone (`clearLocks`).
 */
export const madeWhole = (store: string): boolean => existsSync(join(store, 'HEAD')) && existsSync(join(store, 'objects'));

/** Takes away the locks, on its settings or its head, that stand in a store not made whole; `longerThan`, in ms: only those nobody can be holding any more. */
export function clearLocks(store: string, longerThan?: number): void {
  for (const name of readdirSync(store)) {
    if (!name.endsWith('.lock')) continue;
    try {
      if (longerThan === undefined || Date.now() - lstatSync(join(store, name)).mtimeMs > longerThan) rmSync(join(store, name), { force: true });
    } catch {
      // Gone by itself, or open in another program (Windows): git says what it has against it.
    }
  }
}

/** Where a link leads, as git keeps it: on Windows with `/`, though the system has it with `\`. What is held against what git kept has to be read this way. */
export function linkText(path: string, platform: NodeJS.Platform = process.platform): string {
  const to = readlinkSync(path);
  return platform === 'win32' ? to.replaceAll('\\', '/') : to;
}

/** By its name in whatever case, as Windows has it: a copy of the environment no longer does that by itself. */
export const valueOf = (env: Env, name: string): string | undefined => {
  const value = (env[name] ?? Object.entries(env).find(([key]) => key.toUpperCase() === name.toUpperCase())?.[1])?.trim();
  return value === '' ? undefined : value;
};

/** The folders on Windows' PATH that are whole paths: `.`, `tools` and `\\tools` mean another one wherever one stands. */
export const foldersOnPath = (env: Env): string[] =>
  (valueOf(env, 'PATH') ?? '')
    .split(';')
    .map((folder) => folder.trim().replace(/^"(.*)"$/, '$1'))
    .filter((folder) => /^(?:[A-Za-z]:[\\/]|\\\\)/.test(folder));

/** Windows' own, in its `System32`. */
const WINDOWS_OWN: Readonly<Record<string, string>> = { cmd: 'cmd.exe', powershell: 'WindowsPowerShell\\v1.0\\powershell.exe', reg: 'reg.exe', schtasks: 'schtasks.exe' };

/** What to start a program of this name by: on Windows its whole path, and one that cannot be there when it is not found; elsewhere the name, which is only looked for on the PATH. */
export function programAt(name: string, env: Env = process.env, platform: NodeJS.Platform = process.platform, exists: Exists = existsSync): string {
  if (platform !== 'win32') return name;
  const system = win32.join(valueOf(env, 'SystemRoot') ?? 'C:\\Windows', 'System32');
  if (Object.hasOwn(WINDOWS_OWN, name)) return win32.join(system, WINDOWS_OWN[name]!);
  return foldersOnPath(env).map((folder) => win32.join(folder, `${name}.exe`)).find(exists) ?? win32.join(system, `${name} (not installed)`);
}

/** For what sccode starts by itself: cmd, which may run below it (`npx` is a script of its), looks for a name in the folder it stands in no more. */
export const NOT_FROM_HERE: Readonly<Record<string, string>> = process.platform === 'win32' ? { NoDefaultCurrentDirectoryInExePath: '1' } : {};

/** What to start git by: its name, or, where that is the stand-in, one that is not there, which fails as where git was never installed. */
export function gitProgram(env: Env = process.env, platform: NodeJS.Platform = process.platform, exists: Exists = existsSync): string {
  if (platform !== 'darwin') return programAt('git', env, platform, exists);
  const first = (env['PATH'] ?? '').split(':').find((folder) => folder !== '' && exists(`${folder}/git`));
  return first !== undefined && standsInOnly(`${first.replace(/\/+$/, '')}/git`, env, platform, exists) ? '/usr/bin/git (not installed)' : 'git';
}

/** Where git itself is in the folder Git for Windows is installed to, by the kind of computer. */
const ITSELF = ['mingw64', 'clangarm64', 'ucrt64', 'mingw32'];

/**
 * What to start for sccode's own stores, where git runs nothing of anyone's. On Windows the PATH mostly has a small
 * program in front of git (`cmd\git.exe`), which sets things up for its hooks and for ssh and starts it: every
 * question would start two programs, where starting one is slow, and to end the one in front says nothing of git, which
 * may still be at work in the folder. So git itself.
 */
export function gitAlone(env: Env = process.env, platform: NodeJS.Platform = process.platform, exists: Exists = existsSync): string {
  if (platform !== 'win32') return gitProgram(env, platform, exists);
  const first = foldersOnPath(env).find((folder) => exists(win32.join(folder, 'git.exe')));
  return (first === undefined ? [] : ITSELF).map((kind) => win32.join(first!, '..', kind, 'bin', 'git.exe')).find(exists) ?? gitProgram(env, platform, exists);
}
