/** The person's own editors and terminals: which are here, and how each is told to open a file at a line, on the three systems. */

import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, posix, win32 } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { atLeast } from '../../../../limits.ts';
import { findOpeners, launchOf, runsWhenOpened, start, type Computer, type Opener } from './openwith.ts';

const made: string[] = [];
afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })));

const computer = (platform: Computer['platform'], there: readonly string[], more: Partial<Computer> = {}): Computer => ({
  platform,
  env: {},
  exists: (path) => there.includes(path),
  list: (folder) => {
    const path = platform === 'win32' ? win32 : posix;
    return [...new Set(there.flatMap((one) => (one.startsWith(folder + path.sep) ? [one.slice(folder.length + 1).split(path.sep)[0]!] : [])))];
  },
  applications: () => Promise.resolve({}),
  ...more,
});
const names = (found: readonly Opener[]): string[] => found.map((one) => `${one.kind} ${one.name}`);
const byId = async (from: Computer, id: string): Promise<Opener> => (await findOpeners(from)).find((one) => one.id === id)!;
const target = { path: '/w/my shop/src/a.ts', folder: '/w/my shop/src' };

describe('on macOS, by the applications the system knows', () => {
  const code = '/Applications/Visual Studio Code.app';
  const mac = computer('darwin', [`${code}/Contents/Resources/app/bin/code`, '/Applications/Zed.app/Contents/MacOS/cli', '/Applications/Xcode.app/Contents/Developer/usr/bin/xed'], {
    applications: (ids) =>
      Promise.resolve(Object.fromEntries(Object.entries({ 'com.microsoft.VSCode': code, 'dev.zed.Zed': '/Applications/Zed.app', 'com.jetbrains.WebStorm': '/Applications/WebStorm.app', 'com.apple.dt.Xcode': '/Applications/Xcode.app', 'com.apple.Terminal': '/System/Applications/Utilities/Terminal.app', 'com.mitchellh.ghostty': '/Applications/Ghostty.app' }).filter(([id]) => ids.includes(id)))),
  });
  it('editors first, then terminals', async () => {
    expect(names(await findOpeners(mac))).toEqual(['editor VS Code', 'editor Zed', 'editor WebStorm', 'editor Xcode', 'terminal Terminal', 'terminal Ghostty']);
  });
  it('called what the person sees it called: an application can be another\'s under a name of its own', async () => {
    const renamed = computer('darwin', [], { applications: () => Promise.resolve({ 'com.todesktop.230313mzl4w4u92': '/Applications/Other Name.app' }) });
    expect(names(await findOpeners(renamed))).toEqual(['editor Other Name']);
  });
  it('each at the line, by its own program; without one, the file alone', async () => {
    expect(launchOf(await byId(mac, 'vscode'), { ...target, line: 12 }, mac)).toEqual({ command: `${code}/Contents/Resources/app/bin/code`, args: ['-g', '/w/my shop/src/a.ts:12'] });
    expect(launchOf(await byId(mac, 'vscode'), target, mac).args).toEqual(['/w/my shop/src/a.ts']);
    expect(launchOf(await byId(mac, 'zed'), { ...target, line: 12 }, mac)).toEqual({ command: '/Applications/Zed.app/Contents/MacOS/cli', args: ['/w/my shop/src/a.ts:12'] });
    expect(launchOf(await byId(mac, 'xcode'), { ...target, line: 12 }, mac)).toEqual({ command: '/Applications/Xcode.app/Contents/Developer/usr/bin/xed', args: ['-l', '12', '/w/my shop/src/a.ts'] });
    expect(launchOf(await byId(mac, 'webstorm'), { ...target, line: 12 }, mac)).toEqual({ command: '/usr/bin/open', args: ['-na', '/Applications/WebStorm.app', '--args', '--line', '12', '/w/my shop/src/a.ts'] });
  });
  it('its program not where it is known to be: the application is opened with the file', async () => {
    const bare = computer('darwin', [], { applications: () => Promise.resolve({ 'com.microsoft.VSCode': code }) });
    expect(launchOf(await byId(bare, 'vscode'), { ...target, line: 12 }, bare)).toEqual({ command: '/usr/bin/open', args: ['-a', code, '/w/my shop/src/a.ts'] });
  });
  it('a folder is opened as a project by those that take one; the others are known to take files only', async () => {
    const folder = { path: '/w/my shop', folder: '/w/my shop' };
    expect(launchOf(await byId(mac, 'vscode'), folder, mac).args).toEqual(['/w/my shop']);
    expect(launchOf(await byId(mac, 'webstorm'), folder, mac).args).toEqual(['-na', '/Applications/WebStorm.app', '--args', '/w/my shop']);
    expect((await findOpeners(mac)).filter((one) => one.files === true)).toEqual([]);
  });
  it('a terminal begins in the folder of the file', async () => {
    expect(launchOf(await byId(mac, 'ghostty'), { ...target, line: 12 }, mac)).toEqual({ command: '/usr/bin/open', args: ['-a', '/Applications/Ghostty.app', '/w/my shop/src'] });
  });
});

describe('on Windows, by where they are installed and PATH', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\li\\AppData\\Local', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', SystemRoot: 'C:\\Windows', Path: '.;C:\\tools;D:\\code\\bin;' };
  const shell = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
  const windows = computer(
    'win32',
    ['C:\\Users\\li\\AppData\\Local\\Programs\\cursor\\Cursor.exe', 'D:\\code\\bin\\code.cmd', 'D:\\code\\Code.exe', 'C:\\Program Files\\JetBrains\\WebStorm 2025.3\\bin\\webstorm64.exe', 'C:\\Program Files\\JetBrains\\WebStorm 2026.2\\bin\\webstorm64.exe', 'C:\\Program Files\\Notepad++\\notepad++.exe', 'C:\\Users\\li\\AppData\\Local\\Microsoft\\WindowsApps\\wt.exe', shell, 'C:\\Program Files\\Git\\git-bash.exe'],
    { env },
  );
  const file = { path: 'C:\\w\\my shop\\a;b.ts', folder: 'C:\\w\\my shop' };
  it('finds the program itself, never the script on PATH: a script would go through the shell', async () => {
    expect(names(await findOpeners(windows))).toEqual(['editor VS Code', 'editor Cursor', 'editor WebStorm', 'editor Notepad++', 'terminal Windows Terminal', 'terminal PowerShell', 'terminal Git Bash']);
    expect((await byId(windows, 'vscode')).at).toBe('D:\\code\\Code.exe');
    expect((await byId(windows, 'webstorm')).at).toBe('C:\\Program Files\\JetBrains\\WebStorm 2026.2\\bin\\webstorm64.exe');
  });
  it('which of them take files only', async () => {
    expect((await findOpeners(windows)).filter((one) => one.files === true).map((one) => one.id)).toEqual(['notepadpp']);
  });
  it('at the line', async () => {
    expect(launchOf(await byId(windows, 'cursor'), { ...file, line: 3 }, windows).args).toEqual(['-g', 'C:\\w\\my shop\\a;b.ts:3']);
    expect(launchOf(await byId(windows, 'webstorm'), { ...file, line: 3 }, windows).args).toEqual(['--line', '3', 'C:\\w\\my shop\\a;b.ts']);
    expect(launchOf(await byId(windows, 'notepadpp'), { ...file, line: 3 }, windows).args).toEqual(['-n3', 'C:\\w\\my shop\\a;b.ts']);
  });
  it('a terminal is given its folder as the one it starts in: no command line has the path', async () => {
    for (const id of ['windows-terminal', 'powershell', 'git-bash']) {
      const { command, args, cwd } = launchOf(await byId(windows, id), file, windows);
      expect(cwd).toBe('C:\\w\\my shop');
      expect([command, ...args].join(' ')).not.toContain('my shop');
    }
    // By its whole path: by its name alone, one of the project's could run instead.
    expect(launchOf(await byId(windows, 'powershell'), file, windows)).toEqual({ command: 'C:\\Windows\\System32\\cmd.exe', args: ['/d', '/c', 'start', '""', `"${shell}"`], cwd: 'C:\\w\\my shop', verbatim: true });
  });
});

describe('on Linux, by PATH', () => {
  const linux = computer('linux', ['/usr/bin/code', '/opt/bin/zeditor', '/usr/bin/kate', '/usr/bin/konsole', 'bin/subl', '/w/subl'], { env: { PATH: 'bin::/opt/bin:/usr/bin' } });
  it('by the whole path; a folder on PATH that is not one, as the current one, is passed over', async () => {
    expect((await findOpeners(linux)).map((one) => one.at)).toEqual(['/usr/bin/code', '/opt/bin/zeditor', '/usr/bin/kate', '/usr/bin/konsole']);
    expect(launchOf(await byId(linux, 'kate'), { ...target, line: 7 }, linux)).toEqual({ command: '/usr/bin/kate', args: ['-l', '7', '/w/my shop/src/a.ts'] });
    expect(launchOf(await byId(linux, 'konsole'), target, linux)).toEqual({ command: '/usr/bin/konsole', args: ['--workdir', '/w/my shop/src'], cwd: '/w/my shop/src' });
  });
});

describe.skipIf(process.platform === 'win32')('starting one', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sccode-openwith-'));
  made.push(folder);
  const program = (name: string, script: string): string => {
    const path = join(folder, name);
    writeFileSync(path, `#!/bin/sh\n${script}\n`);
    chmodSync(path, 0o755);
    return path;
  };
  it('a path is one argument, whatever is in it; nothing of it is run', async () => {
    const said = join(folder, 'said');
    const strange = join(folder, '$(touch hit) ; "a" \'b\' & `touch hit`.ts');
    mkdirSync(join(folder, 'work'));
    await start({ command: program('editor', `printf '%s\\n' "$#" "$1" "$2" > '${said}'`), args: ['-g', `${strange}:3`], cwd: join(folder, 'work') });
    expect(readFileSync(said, 'utf8')).toBe(`2\n-g\n${strange}:3\n`);
  });
  it('one that cannot start, or ends at once in failure, is an error; on macOS with its words', async () => {
    await expect(start({ command: join(folder, 'none'), args: [] })).rejects.toThrow(/ENOENT/);
    // Waited for longer than a person would be kept: on a busy computer the program itself may need seconds to start.
    await expect(start({ command: program('broken', 'echo "no display" >&2; exit 3'), args: [] }, 20_000)).rejects.toThrow(process.platform === 'darwin' ? 'no display' : 'ended with 3');
  }, atLeast(30_000));
  it('one that goes on running can go on writing: nothing it holds is closed under it', async () => {
    const kept = join(folder, 'kept');
    // On macOS what is started hands over and ends; elsewhere it is the editor itself.
    if (process.platform === 'darwin') return;
    await start({ command: program('writes', `sleep 0.6; echo warning >&2; echo here > '${kept}'`), args: [] }, 200);
    await new Promise((done) => setTimeout(done, 900));
    expect(readFileSync(kept, 'utf8')).toBe('here\n');
  });
  it('one that goes on running is not waited for', async () => {
    const began = performance.now();
    await start({ command: program('stays', 'sleep 3'), args: [] }, 200);
    expect(performance.now() - began).toBeLessThan(2000);
  });
});

describe('opening with the system', () => {
  it('what would run is not opened', () => {
    expect(['a.command', 'x.EXE', 'run.bat', 'a.app', 'x.desktop', 'a.lnk', 'x.jar', 'x.workflow'].every((name) => runsWhenOpened(name, 0o644))).toBe(true);
    if (process.platform !== 'win32') expect(['build', 'deploy.sh', 'x.py'].map((name) => [runsWhenOpened(name, 0o755), runsWhenOpened(name, 0o644)])).toEqual([[true, false], [true, false], [true, false]]);
    expect(['a.ts', 'a.pdf', 'a.png', 'README.md', '说明.docx'].some((name) => runsWhenOpened(name, 0o755))).toBe(false);
    expect(runsWhenOpened('notes', 0o644)).toBe(false);
  });
});
