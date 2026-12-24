/**
 * Only for the self-test (`selftest.mjs`, `selftest/theme.ts`): the system's own light or dark, really changed, to see
 * that the app follows it. On a computer made for one run and thrown away after it, never on a person's (`changeable`),
 * and put back as it was there too.
 */

import { execFile } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';

type Env = Readonly<Record<string, string | undefined>>;
export type Run = (command: string, args: readonly string[]) => Promise<string>;

export interface SystemTheme {
  /** Turns it; says whether programs that are open are told. False: only one started from now on sees it. */
  turn(dark: boolean): Promise<boolean>;
  /** As it was when this was made. */
  back(): Promise<void>;
}

/** Both are said by the service that lends the computer; one of them alone may be set on anyone's. */
export const changeable = (env: Env = process.env): boolean => env['CI'] === 'true' && env['GITHUB_ACTIONS'] === 'true';

const run: Run = (command, args) => new Promise((done, failed) => execFile(command, args, { timeout: 15_000, encoding: 'utf8' }, (error, out) => (error === null ? done(out) : failed(error))));

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Themes\\Personalize';
/** The windows of programs, and the taskbar. Neither is there until someone chose: light. */
const NAMES = ['AppsUseLightTheme', 'SystemUsesLightTheme'] as const;
async function windows(run: Run): Promise<SystemTheme> {
  const was = await Promise.all(NAMES.map((name) => run('reg', ['query', KEY, '/v', name]).then((said) => /0x([0-9a-f]+)/i.exec(said)?.[1], () => undefined)));
  const put = async (values: readonly (string | undefined)[]): Promise<void> => {
    for (const [at, name] of NAMES.entries()) await run('reg', values[at] === undefined ? ['delete', KEY, '/v', name, '/f'] : ['add', KEY, '/v', name, '/t', 'REG_DWORD', '/d', String(Number.parseInt(values[at], 16)), '/f']);
  };
  return { turn: (dark) => put(dark ? ['0', '0'] : ['1', '1']).then(() => true), back: () => put(was) };
}

async function mac(run: Run): Promise<SystemTheme> {
  const was = (await run('defaults', ['read', '-g', 'AppleInterfaceStyle']).catch(() => '')).trim() === 'Dark';
  const turn = async (dark: boolean): Promise<boolean> => {
    try {
      await run('osascript', ['-e', `tell application "System Events" to tell appearance preferences to set dark mode to ${String(dark)}`]);
      return true;
    } catch {
      // It may not be steered here: written down, for what is started after this.
      await run('defaults', dark ? ['write', '-g', 'AppleInterfaceStyle', 'Dark'] : ['delete', '-g', 'AppleInterfaceStyle']).catch(() => '');
      return false;
    }
  };
  return { turn, back: () => turn(was).then(() => {}) };
}

const SCHEME = ['org.gnome.desktop.interface', 'color-scheme'] as const;
const PORTAL = ['call', '--session', '--timeout', '10', '--dest', 'org.freedesktop.portal.Desktop', '--object-path', '/org/freedesktop/portal/desktop', '--method', 'org.freedesktop.portal.Settings.Read', 'org.freedesktop.appearance', 'color-scheme'] as const;
async function linux(run: Run, wait: number): Promise<SystemTheme> {
  const was = (await run('gsettings', ['get', ...SCHEME]).catch(() => '')).trim();
  const turn = async (dark: boolean): Promise<boolean> => {
    try {
      await run('gsettings', ['set', ...SCHEME, dark ? 'prefer-dark' : 'default']);
      // What programs hear is the portal's word, which it gives a moment later; where there is no portal, nobody's.
      for (let n = 0; n < 20; n += 1) {
        if ((await run('gdbus', PORTAL)).includes(`uint32 ${dark ? '1' : '0'}`)) return true;
        await pause(wait);
      }
    } catch {
      // Not to be had here.
    }
    return false;
  };
  return { turn, back: async () => void (was === '' ? '' : await run('gsettings', ['set', ...SCHEME, was])) };
}

/** Undefined on a person's computer: nothing is asked of it, and nothing changed. */
export async function systemTheme({ env = process.env, platform = process.platform, run: how = run, wait = 250 }: { readonly env?: Env; readonly platform?: NodeJS.Platform; readonly run?: Run; readonly wait?: number } = {}): Promise<SystemTheme | undefined> {
  if (!changeable(env)) return undefined;
  return platform === 'win32' ? windows(how) : platform === 'darwin' ? mac(how) : linux(how, wait);
}

/**
 * How a program is started to be told of it: on Linux with a session bus and settings of its own (in `folder`), where the
 * desktop's portal answers as it does on a person's computer; there is none where no one has signed in.
 */
export function told(command: readonly string[], folder: string, platform: NodeJS.Platform = process.platform): { readonly command: readonly string[]; readonly env: Env } {
  if (platform !== 'linux') return { command, env: {} };
  mkdirSync(join(folder, 'xdg-desktop-portal'), { recursive: true });
  writeFileSync(join(folder, 'xdg-desktop-portal', 'portals.conf'), '[preferred]\ndefault=gtk\n');
  return { command: ['dbus-run-session', '--', ...command], env: { XDG_CONFIG_HOME: folder } };
}
