import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { atLeast } from '../../../../../../limits.ts';
import { installerCommand, placeOf, swapCommand, unpack } from './install.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-install-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
let made = 0;
const folder = (): string => {
  const path = join(root, `${String((made += 1))} 应用 程序`);
  mkdirSync(path, { recursive: true });
  return path;
};
const unix = process.platform !== 'win32';

describe('what an update replaces', () => {
  const may = (): boolean => true;
  it('the bundle it runs from, the AppImage it was opened from, the installer on Windows', () => {
    expect(placeOf({ platform: 'darwin', exe: '/Applications/sccode.app/Contents/MacOS/sccode', may })).toEqual({ how: 'bundle', app: '/Applications/sccode.app' });
    expect(placeOf({ platform: 'linux', exe: '/tmp/.mount_x/sccode', appImage: '/home/人/sccode.AppImage', may })).toEqual({ how: 'image', app: '/home/人/sccode.AppImage' });
    expect(placeOf({ platform: 'win32', exe: 'C:\\Users\\人\\AppData\\Local\\Programs\\sccode\\sccode.exe', may })).toEqual({ how: 'installer' });
  });

  it('nothing where it may not: a deb, someone else’s folder, the disk image, the copy macOS makes', () => {
    const page = { how: 'page' };
    expect(placeOf({ platform: 'linux', exe: '/opt/sccode/sccode', may })).toEqual(page);
    expect(placeOf({ platform: 'linux', exe: '/tmp/.mount_x/sccode', appImage: '/opt/sccode.AppImage', may: () => false })).toEqual(page);
    expect(placeOf({ platform: 'darwin', exe: '/Applications/sccode.app/Contents/MacOS/sccode', may: (path) => path !== '/Applications' })).toEqual(page);
    expect(placeOf({ platform: 'darwin', exe: '/Volumes/sccode 0.1.0/sccode.app/Contents/MacOS/sccode', may })).toEqual(page);
    expect(placeOf({ platform: 'darwin', exe: '/private/var/folders/x/AppTranslocation/1/d/sccode.app/Contents/MacOS/sccode', may })).toEqual(page);
    expect(placeOf({ platform: 'darwin', exe: '/work/node_modules/electron/dist/electron', may })).toEqual(page);
  });

  it('the installer runs without a window and opens the app after', () => {
    expect(installerCommand('C:\\x\\sccode-0.2.0-win-x64.exe')).toEqual({ command: 'C:\\x\\sccode-0.2.0-win-x64.exe', args: ['/S', '--updated', '--force-run'] });
  });
});

/** A program that stands for an app: says which version ran, and, when it is one that starts, leaves the mark. */
const program = (path: string, version: string, mark: string | undefined, ran: string): string => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `#!/bin/sh\necho ${version} >> '${ran}'\n${mark === undefined ? `echo $$ > '${join(root, 'none')}'\nsleep 30` : `: > '${mark}'`}\n`);
  chmodSync(path, 0o755);
  return path;
};
const swapped = (swap: Parameters<typeof swapCommand>[0]): number | null => {
  const { command, args } = swapCommand(swap);
  return spawnSync(command, args, { stdio: 'ignore', timeout: 20_000 }).status;
};
const lines = (path: string): string[] => (existsSync(path) ? readFileSync(path, 'utf8').trim().split('\n') : []);
/** An app that is gone: the script waits for it no longer. */
const gone = (): number => spawnSync('/bin/sh', ['-c', 'exit 0']).pid;

// The system looks at a new program before its first start, which takes a moment here: times are generous.
describe.runIf(unix)('changing the old one for the new one', { timeout: atLeast(30_000) }, () => {
  it('the new one is in place, was opened, said it started, and the old one is gone', () => {
    const at = folder();
    const [app, fresh, mark, ran] = [join(at, 'sccode.AppImage'), join(at, 'down', 'new'), join(at, 'started'), join(at, 'ran')];
    program(app, 'old', mark, ran);
    program(fresh, 'new', mark, ran);
    expect(swapped({ pid: gone(), place: { how: 'image', app }, fresh, mark, patience: 50 })).toBe(0);
    expect(lines(ran)).toEqual(['new']);
    expect(readFileSync(app, 'utf8')).toContain('echo new');
    expect(readdirSync(at).sort()).toEqual(['down', 'ran', 'sccode.AppImage']);
  });

  it('one that does not say it started is stopped, and the old one is back and opened', () => {
    const at = folder();
    const [app, fresh, mark, ran] = [join(at, 'sccode.AppImage'), join(at, 'new'), join(at, 'started'), join(at, 'ran')];
    program(app, 'old', mark, ran);
    program(fresh, 'new', undefined, ran);
    writeFileSync(fresh, readFileSync(fresh, 'utf8').replace(join(root, 'none'), `${mark}.pid`));
    expect(swapped({ pid: gone(), place: { how: 'image', app }, fresh, mark, patience: 30 })).toBe(1);
    for (const until = Date.now() + 10_000; lines(ran).length < 2 && Date.now() < until; ) spawnSync('sleep', ['0.05']);
    expect(lines(ran)).toEqual(['new', 'old']);
    expect(readFileSync(app, 'utf8')).toContain('echo old');
    const pid = Number(readFileSync(`${mark}.pid`, 'utf8'));
    expect(() => process.kill(pid, 0)).toThrow();
  });

  it('a new one that is not there leaves the old one where it was', () => {
    const at = folder();
    const [app, mark, ran] = [join(at, 'sccode.AppImage'), join(at, 'started'), join(at, 'ran')];
    program(app, 'old', mark, ran);
    expect(swapped({ pid: gone(), place: { how: 'image', app }, fresh: join(at, 'missing'), mark, patience: 5 })).toBe(1);
    expect(readFileSync(app, 'utf8')).toContain('echo old');
  });

  it('waits until the app has quit', async () => {
    const at = folder();
    const [app, fresh, mark, ran] = [join(at, 'sccode.AppImage'), join(at, 'new'), join(at, 'started'), join(at, 'ran')];
    program(app, 'old', mark, ran);
    program(fresh, 'new', mark, ran);
    const still = spawn('sleep', ['0.6']);
    const { command, args } = swapCommand({ pid: still.pid!, place: { how: 'image', app }, fresh, mark, patience: 50 });
    const swap = spawn(command, args, { stdio: 'ignore' });
    await new Promise((done) => setTimeout(done, 250));
    expect(lines(ran)).toEqual([]);
    expect(await new Promise((done) => swap.once('exit', done))).toBe(0);
    expect(lines(ran)).toEqual(['new']);
  });
});

describe.runIf(process.platform === 'darwin')('the bundle out of the zip', { timeout: atLeast(30_000) }, () => {
  /** A bundle as small as one can be, signed for no one, zipped as a release is. */
  const zipped = (version: string, id = 'com.scream.desktop', after?: (app: string) => void): { readonly at: string; readonly zip: string } => {
    const at = folder();
    const app = join(at, 'made', 'sccode.app');
    mkdirSync(join(app, 'Contents', 'MacOS'), { recursive: true });
    writeFileSync(join(app, 'Contents', 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>${id}</string><key>CFBundleExecutable</key><string>sccode</string><key>CFBundleShortVersionString</key><string>${version}</string></dict></plist>`);
    writeFileSync(join(app, 'Contents', 'MacOS', 'sccode'), '#!/bin/sh\n');
    chmodSync(join(app, 'Contents', 'MacOS', 'sccode'), 0o755);
    spawnSync('/usr/bin/codesign', ['--force', '--sign', '-', app]);
    after?.(app);
    const zip = join(at, 'sccode.zip');
    spawnSync('/usr/bin/ditto', ['-c', '-k', '--keepParent', app, zip]);
    return { at, zip };
  };
  const wanted = { id: 'com.scream.desktop', version: '0.2.0', name: 'sccode.app' };
  const trouble = (run: Promise<unknown>): Promise<string> => run.then(() => 'none', (error: { trouble?: string }) => error.trouble ?? String(error));

  it('is taken when it is this app, that version, and whole', async () => {
    const { at, zip } = zipped('0.2.0');
    const to = await unpack(zip, join(at, 'ready'), wanted);
    expect(to).toBe(join(at, 'ready', 'sccode.app'));
    expect(readdirSync(join(at, 'ready'))).toEqual(['sccode.app']);
  });

  it('is not taken when it is another version or app, was changed after signing, or is no zip', async () => {
    const other = zipped('0.1.0');
    expect(await trouble(unpack(other.zip, join(other.at, 'ready'), wanted))).toBe('damaged');
    const app = zipped('0.2.0', 'com.example.other');
    expect(await trouble(unpack(app.zip, join(app.at, 'ready'), wanted))).toBe('damaged');
    const changed = zipped('0.2.0', wanted.id, (made) => writeFileSync(join(made, 'Contents', 'MacOS', 'sccode'), '#!/bin/sh\necho other\n'));
    expect(await trouble(unpack(changed.zip, join(changed.at, 'ready'), wanted))).toBe('damaged');
    writeFileSync(join(changed.at, 'no.zip'), 'no');
    expect(await trouble(unpack(join(changed.at, 'no.zip'), join(changed.at, 'ready'), wanted))).toBe('damaged');
    expect(readdirSync(join(changed.at, 'ready'))).toEqual([]);
  });

  it('a bundle is changed the same way, opened by the system', async () => {
    const { at, zip } = zipped('0.2.0');
    const fresh = await unpack(zip, join(at, 'ready'), wanted);
    const app = join(at, 'sccode.app');
    mkdirSync(join(app, 'Contents'), { recursive: true });
    writeFileSync(join(app, 'Contents', 'old'), '');
    const mark = join(at, 'started');
    const opener = join(at, 'open');
    writeFileSync(opener, `#!/bin/sh\necho "$1" > '${join(at, 'opened')}'\n: > '${mark}'\n`);
    chmodSync(opener, 0o755);
    expect(swapped({ pid: gone(), place: { how: 'bundle', app }, fresh, mark, opener, patience: 50 })).toBe(0);
    expect(readFileSync(join(at, 'opened'), 'utf8').trim()).toBe(app);
    expect(existsSync(join(app, 'Contents', 'old'))).toBe(false);
    expect(existsSync(join(app, 'Contents', 'MacOS', 'sccode'))).toBe(true);
    // The system's own, when nothing else is said.
    expect(swapCommand({ pid: 1, place: { how: 'bundle', app }, fresh, mark }).args.at(-2)).toBe('/usr/bin/open');
  });
});
