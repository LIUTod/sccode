/** The app before this one: its folder's name, and its service, whose program went with it. */

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { AS_IT_IS, endFormerService, leftRunning, moveCommand, ownPlace, programOf, type FormerPlace } from './former.ts';

const root = mkdtempSync(join(tmpdir(), 'sccode-former-'));
afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
let made = 0;
const folder = (): string => {
  const path = join(root, String((made += 1)));
  mkdirSync(path);
  return path;
};

describe('the name of the app before', () => {
  const may = (): boolean => true;
  const there = (): boolean => false;
  it('is changed to its own, in the same folder', () => {
    for (const name of ['SC Code.app', 'SC CODE.app', 'Scream.app']) expect(ownPlace(`/Applications/${name}/Contents/MacOS/sccode`, { may, there })).toEqual({ from: `/Applications/${name}`, to: '/Applications/sccode.app' });
  });
  it('is left where it cannot be, or need not be, changed', () => {
    expect(ownPlace('/Applications/sccode.app/Contents/MacOS/sccode', { may, there })).toBeUndefined();
    // One the person named is theirs.
    expect(ownPlace('/Applications/My Agent.app/Contents/MacOS/sccode', { may, there })).toBeUndefined();
    expect(ownPlace('/Volumes/x/SC Code.app/Contents/MacOS/sccode', { may, there })).toBeUndefined();
    expect(ownPlace('/Applications/SC Code.app/Contents/MacOS/sccode', { may: () => false, there })).toBeUndefined();
    // Both are there: neither is touched.
    expect(ownPlace('/Applications/SC Code.app/Contents/MacOS/sccode', { may, there: () => true })).toBeUndefined();
    expect(ownPlace('C:\\Programs\\SC Code\\sccode.exe', { may, there })).toBeUndefined();
  });

  it.runIf(process.platform !== 'win32')('is changed once the app has ended, and it is opened under the new one; not changed, where it is', async () => {
    const at = folder();
    const opener = join(at, 'open');
    writeFileSync(opener, `#!/bin/sh\necho "$@" >> '${join(at, 'opened')}'\n`);
    chmodSync(opener, 0o755);
    const [from, to] = [join(at, 'SC Code.app'), join(at, 'sccode.app')];
    mkdirSync(from);
    const app = spawn('/bin/sleep', ['0.5']);
    const one = moveCommand(app.pid!, { from, to }, opener);
    const began = Date.now();
    expect(await once(spawn(one.command, one.args), 'close')).toEqual([0, null]);
    expect(Date.now() - began).toBeGreaterThan(300);
    expect([existsSync(from), existsSync(to)]).toEqual([false, true]);
    expect(readFileSync(join(at, 'opened'), 'utf8')).toBe(`${to}\n`);
    // Nothing to move any more: opened as it is, and told not to try again.
    const other = moveCommand(app.pid!, { from, to: join(at, 'no', 'sccode.app') }, opener);
    await once(spawn(other.command, other.args), 'close');
    expect(readFileSync(join(at, 'opened'), 'utf8')).toBe(`${to}\n${from} --args ${AS_IT_IS}\n`);
  });
});

describe('the service of the app before', () => {
  const HELPER = '/Applications/SC Code.app/Contents/Frameworks/SC Code Helper.app/Contents/MacOS/SC Code Helper';
  const ENTRY = '/Applications/SC Code.app/Contents/Resources/app.asar/apps/scream-code/dist/main.mjs';
  const unix = (program: string, entry = ENTRY): string => `#!/bin/sh\n# Written by \`scream service install\`. scream-launcher-format 2\nPATH='/usr/bin'\nexport PATH\nexec '${program}' '${entry}' host "$@" >> '/log' 2>&1\n`;

  function setup(platform: NodeJS.Platform, launcher: string | undefined, over: Partial<FormerPlace> = {}) {
    const home = join(folder(), '.scream-code');
    mkdirSync(join(home, 'bin'), { recursive: true });
    if (launcher !== undefined) writeFileSync(join(home, 'bin', platform === 'win32' ? 'scream-host.cmd' : 'scream-host.sh'), launcher);
    const agents = folder();
    const key = createHash('sha256').update(realpathSync.native(home)).digest('hex').slice(0, 10);
    const ran: string[] = [];
    const ended: number[] = [];
    const place: FormerPlace = {
      platform,
      home,
      agents,
      uid: 501,
      there: () => false,
      end: (pid) => ended.push(pid),
      run: async (command, args) => {
        ran.push([command, ...args].join(' '));
        return '';
      },
      ...over,
    };
    return { place, key, agents, ran, ended };
  }

  it('its launcher says which program it ran', () => {
    expect(programOf(unix(HELPER))).toBe(HELPER);
    expect(programOf(unix("/Users/o'\\''neil/SC Code.app/Contents/MacOS/SC Code"))).toBe("/Users/o'neil/SC Code.app/Contents/MacOS/SC Code");
    expect(programOf('@echo off\r\nset "PATH=C:\\x"\r\n"C:\\Users\\张三\\AppData\\Local\\Programs\\SC Code\\SC Code.exe" "C:\\a\\main.mjs" host %* >> "C:\\log" 2>&1\r\n')).toBe('C:\\Users\\张三\\AppData\\Local\\Programs\\SC Code\\SC Code.exe');
    expect(programOf('nothing')).toBeUndefined();
  });

  it('macOS: no longer started at login, when its program is gone', async () => {
    const one = setup('darwin', unix(HELPER));
    const file = join(one.agents, `dev.scream-code.host.${one.key}.plist`);
    writeFileSync(file, 'x');
    expect(await endFormerService(one.place)).toEqual([`dev.scream-code.host.${one.key}`]);
    expect(existsSync(file)).toBe(false);
    expect(one.ran[0]).toBe(`/bin/launchctl bootout gui/501/dev.scream-code.host.${one.key}`);
    // Seen to: nothing is done a second time.
    expect(await endFormerService(one.place)).toEqual([]);
  });

  it('is left alone when its program is there, or when the command line runs it on a Node of its own', async () => {
    for (const [launcher, there] of [[unix(HELPER), true], [unix('/usr/local/bin/node', '/usr/local/lib/node_modules/scream-code/dist/main.mjs'), false]] as const) {
      const one = setup('darwin', launcher, { there: () => there });
      const file = join(one.agents, `dev.scream-code.host.${one.key}.plist`);
      writeFileSync(file, 'x');
      expect(await endFormerService(one.place)).toEqual([]);
      expect(existsSync(file)).toBe(true);
    }
  });

  it('Windows: its task is deleted; Linux: its unit', async () => {
    const windows = setup('win32', '"C:\\Users\\a\\AppData\\Local\\Programs\\SC Code\\SC Code.exe" "C:\\a\\main.mjs" host %* >> "C:\\log" 2>&1\r\n');
    expect(await endFormerService(windows.place)).toEqual([`ScreamHost-${windows.key}`]);
    expect(windows.ran).toEqual(['/Query', '/End', '/Delete'].map((verb) => `schtasks ${verb} /TN ScreamHost-${windows.key}${verb === '/Delete' ? ' /F' : ''}`));
    const linux = setup('linux', unix('/opt/SC Code/scream', '/opt/SC Code/resources/app.asar/apps/scream-code/dist/main.mjs'));
    const file = join(linux.agents, `scream-host-${linux.key}.service`);
    writeFileSync(file, 'x');
    expect(await endFormerService(linux.place)).toEqual([`scream-host-${linux.key}.service`]);
    expect(existsSync(file)).toBe(false);
  });

  it('one still running from the app that is gone is told to end; the command line’s and one whose app is there are not', async () => {
    const listed = [
      `  501 ${HELPER} ${ENTRY} host`,
      '  502 /usr/local/bin/node /usr/local/lib/node_modules/scream-code/dist/main.mjs host',
      '  503 /opt/SC Code/scream /opt/SC Code/resources/app.asar/apps/scream-code/dist/main.mjs host --x',
      '  504 /Applications/SC Code.app/Contents/MacOS/SC Code',
      '  505 grep SC Code.app host',
    ].join('\n');
    expect(leftRunning(listed, () => false)).toEqual([501, 503]);
    expect(leftRunning(listed, (path) => path === HELPER)).toEqual([503]);
    const one = setup('darwin', undefined, { run: async (command) => (command === 'ps' ? listed : '') });
    expect(await endFormerService(one.place)).toEqual(['process 501', 'process 503']);
    expect(one.ended).toEqual([501, 503]);
  });
});
