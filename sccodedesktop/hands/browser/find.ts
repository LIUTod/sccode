/**
 * The browser on this computer: which one, where, and its version. Any of the Chrome family will do; the first found
 * is used, or the one the person names in `SCCODE_BROWSER`.
 */

import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';

import { valueOf } from '../gitbash.ts';

export type Env = Readonly<Record<string, string | undefined>>;

export interface Found {
  /** Its name, as people call it. */
  readonly name: string;
  readonly path: string;
}

/** Each system's places, in the order they are looked at. */
function places(platform: string, env: Env): Found[] {
  if (platform === 'darwin') {
    const home = env['HOME'];
    return [
      ['Google Chrome', 'Google Chrome'],
      ['Microsoft Edge', 'Microsoft Edge'],
      ['Chromium', 'Chromium'],
      ['Brave', 'Brave Browser'],
    ].flatMap(([name, app]) => ['/Applications', ...(home === undefined ? [] : [`${home}/Applications`])].map((folder) => ({ name: name!, path: `${folder}/${app!}.app/Contents/MacOS/${app!}` })));
  }
  if (platform === 'win32') {
    const roots = ['ProgramFiles', 'ProgramFiles(x86)', 'LOCALAPPDATA'].map((name) => valueOf(env, name)).filter((root) => root !== undefined);
    const kinds: readonly (readonly [string, string])[] = [
      ['Google Chrome', join('Google', 'Chrome', 'Application', 'chrome.exe')],
      ['Microsoft Edge', join('Microsoft', 'Edge', 'Application', 'msedge.exe')],
      ['Chromium', join('Chromium', 'Application', 'chrome.exe')],
      ['Brave', join('BraveSoftware', 'Brave-Browser', 'Application', 'brave.exe')],
    ];
    return kinds.flatMap(([name, path]) => roots.map((root) => ({ name, path: join(root, path) })));
  }
  const folders = [...new Set([...(env['PATH'] ?? '').split(':').filter((folder) => folder !== ''), '/usr/bin', '/usr/local/bin', '/snap/bin'])];
  const kinds: readonly (readonly [string, readonly string[]])[] = [
    ['Google Chrome', ['google-chrome', 'google-chrome-stable']],
    ['Microsoft Edge', ['microsoft-edge', 'microsoft-edge-stable']],
    ['Chromium', ['chromium', 'chromium-browser']],
    ['Brave', ['brave-browser', 'brave-browser-stable', 'brave']],
  ];
  return kinds.flatMap(([name, names]) => names.flatMap((one) => folders.map((folder) => ({ name, path: join(folder, one) }))));
}

export function browserOn(platform: string = process.platform, env: Env = process.env, exists: (path: string) => boolean = existsSync): Found | undefined {
  const given = env['SCCODE_BROWSER'];
  if (given !== undefined && given !== '' && exists(given)) return { name: places(platform, env).find((one) => one.path === given)?.name ?? basename(given).replace(/\.exe$/i, ''), path: given };
  return places(platform, env).find((one) => exists(one.path));
}

/** Where it is, without its name. */
export const findBrowser = (platform?: string, env?: Env, exists?: (path: string) => boolean): string | undefined => browserOn(platform, env, exists)?.path;

/**
 * Its version, read without opening it: from the app's own description on macOS, from the folder beside the program
 * on Windows (asking the program there would open a window), from the program elsewhere. Undefined when it does not say.
 */
export async function versionOf(found: Found, platform: string = process.platform): Promise<string | undefined> {
  try {
    if (platform === 'darwin') {
      const said = readFileSync(join(dirname(dirname(found.path)), 'Info.plist'), 'utf8');
      return /<key>CFBundleShortVersionString<\/key>\s*<string>([\d.]+)<\/string>/.exec(said)?.[1];
    }
    if (platform === 'win32') {
      const parts = (name: string): number[] => name.split('.').map(Number);
      return readdirSync(dirname(found.path))
        .filter((name) => /^\d+(?:\.\d+){3}$/.test(name))
        .sort((a, b) => parts(a).reduce((order, part, at) => (order !== 0 ? order : part - parts(b)[at]!), 0))
        .at(-1);
    }
    return await new Promise((done) => {
      execFile(found.path, ['--version'], { timeout: 5000, encoding: 'utf8' }, (_error, out) => done(/\d+(?:\.\d+)+/.exec(out ?? '')?.[0]));
    });
  } catch {
    return undefined;
  }
}
