/**
 * Putting a new version where the old one is, on each system:
 *
 * - macOS and an AppImage: a small shell script outlives this app. It moves the old one aside, puts the new one in its
 * place, opens it and waits for its word that it started (`mark`, written when its window is drawn). Without that
 * word the old one comes back. So there is always one that works, whatever happens in between.
 * - Windows: the installer of the release, without a window. It replaces files in use by stopping what uses them, so
 * it is run only after the service has left by itself (`updater.ts`).
 * - Where the app may not write its own place (a deb is the system's; a folder that is someone else's; opened from the
 * disk image, or from the copy macOS makes of an app it does not trust yet): the release's page is opened instead.
 */

import { execFile } from 'node:child_process';
import { accessSync, constants } from 'node:fs';
import { chmod, mkdir, rename, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { UpdateTrouble } from './manifest.ts';

export interface Place {
  readonly how: 'bundle' | 'image' | 'installer' | 'page';
  /** What is replaced: the bundle, or the image. */
  readonly app?: string;
}

export const writable = (path: string): boolean => {
  try {
    accessSync(path, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};

export function placeOf({ platform, exe, appImage, may = writable }: { readonly platform: string; readonly exe: string; readonly appImage?: string | undefined; readonly may?: (path: string) => boolean }): Place {
  if (platform === 'win32') return { how: 'installer' };
  if (platform === 'linux') return appImage !== undefined && may(dirname(appImage)) ? { how: 'image', app: appImage } : { how: 'page' };
  const app = /^(.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe)?.[1];
  // Moving a folder asks for its parent's leave and its own. A volume that ejects, or a read-only copy: nothing to replace.
  if (platform !== 'darwin' || app === undefined || app.includes('/AppTranslocation/') || app.startsWith('/Volumes/') || !may(dirname(app)) || !may(app)) return { how: 'page' };
  return { how: 'bundle', app };
}

export type Run = (command: string, args: readonly string[]) => Promise<string>;
export const run: Run = (command, args) => new Promise((done, failed) => execFile(command, args, { encoding: 'utf8', maxBuffer: 4 * 1024 * 1024 }, (error, out, err) => (error === null ? done(out) : failed(new Error(err.trim() || error.message)))));

/**
 * The bundle out of the release's zip, ready to be moved into place: whole (its own signature holds), this app, and
 * the version it was said to be.
 */
export async function unpack(zip: string, folder: string, wanted: { readonly id: string; readonly version: string; readonly name: string }, by: Run = run): Promise<string> {
  const aside = join(folder, 'unpacking');
  await rm(aside, { recursive: true, force: true });
  await mkdir(aside, { recursive: true });
  try {
    await by('/usr/bin/ditto', ['-x', '-k', zip, aside]);
    const app = join(aside, wanted.name);
    const said = async (key: string): Promise<string> => (await by('/usr/bin/plutil', ['-extract', key, 'raw', '-o', '-', join(app, 'Contents', 'Info.plist')])).trim();
    const [id, version] = [await said('CFBundleIdentifier'), await said('CFBundleShortVersionString')];
    if (id !== wanted.id || version !== wanted.version) throw new UpdateTrouble('damaged', `it holds ${id} ${version}, not ${wanted.id} ${wanted.version}`);
    await by('/usr/bin/codesign', ['--verify', '--deep', '--strict', app]);
    const to = join(folder, wanted.name);
    await rm(to, { recursive: true, force: true });
    await rename(app, to);
    return to;
  } catch (error) {
    if (error instanceof UpdateTrouble) throw error;
    if (/no space left/i.test(String(error))) throw new UpdateTrouble('space', String(error));
    throw new UpdateTrouble('damaged', String(error));
  } finally {
    await rm(aside, { recursive: true, force: true });
  }
}

/** An image is run as it is: it only has to be a program. */
export async function runnable(file: string): Promise<string> {
  await chmod(file, 0o755);
  return file;
}

/**
 * $1 the process to wait for, $2 the app, $3 the new one, $4 where the old one waits, $5 the mark the new one leaves,
 * $6 how the app is opened ('' for itself), $7 how many tenths of a second it has to start.
 */
export const SWAP = `
pid=$1 app=$2 new=$3 old=$4 mark=$5 opener=$6 patience=$7
start() { if [ -n "$opener" ]; then "$opener" "$app"; else "$app" >/dev/null 2>&1 & fi; }
n=0
while kill -0 "$pid" 2>/dev/null; do
  n=$((n + 1)); [ "$n" -gt 600 ] && exit 1
  sleep 0.1
done
rm -rf "$old" "$mark" "$mark.pid"
mv "$app" "$old" || { start; exit 1; }
mv "$new" "$app" || { rm -rf "$app"; mv "$old" "$app"; start; exit 1; }
start
n=0
while [ ! -e "$mark" ]; do
  n=$((n + 1))
  if [ "$n" -gt "$patience" ]; then
    [ -s "$mark.pid" ] && kill -9 "$(cat "$mark.pid")" 2>/dev/null
    rm -rf "$app"; mv "$old" "$app"
    start
    exit 1
  fi
  sleep 0.1
done
rm -rf "$old" "$mark" "$mark.pid"
`;

/** Long enough for a slow computer that checks a new app before its first start. */
const PATIENCE = 900;

export interface Swap {
  readonly pid: number;
  readonly place: Place;
  readonly fresh: string;
  /** Where the old one waits: beside the app, so that moving is only a new name. */
  readonly mark: string;
  readonly opener?: string;
  readonly patience?: number;
}

export function swapCommand({ pid, place, fresh, mark, opener = place.how === 'bundle' ? '/usr/bin/open' : '', patience = PATIENCE }: Swap): { readonly command: string; readonly args: readonly string[] } {
  const app = place.app!;
  const old = join(dirname(app), `.${app.slice(dirname(app).length + 1)}.old`);
  return { command: '/bin/sh', args: ['-c', SWAP, 'sccode-update', String(pid), app, fresh, old, mark, opener, String(patience)] };
}

/** The Windows installer without a window, that opens the app when it is done. */
export const installerCommand = (file: string): { readonly command: string; readonly args: readonly string[] } => ({ command: file, args: ['/S', '--updated', '--force-run'] });
