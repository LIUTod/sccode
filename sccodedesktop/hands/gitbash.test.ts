/** Git Bash found on an invented Windows: only the files a test puts there exist, names compared as Windows does. */

import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { addressAsWindows, asWindows, bashOnWindows, withItsTools } from './gitbash.ts';
import { defaultShell } from './shell.ts';
import { shellsHere } from './terminal/shells.ts';

const HOME = { SystemRoot: 'C:\\Windows', SystemDrive: 'C:', ProgramFiles: 'C:\\Program Files', 'ProgramFiles(x86)': 'C:\\Program Files (x86)', ProgramData: 'C:\\ProgramData', LOCALAPPDATA: 'C:\\Users\\li\\AppData\\Local', USERPROFILE: 'C:\\Users\\li' };
const disk = (...files: readonly string[]) => {
  const there = new Set(files.map((file) => file.toLowerCase()));
  return (path: string): boolean => there.has(path.toLowerCase());
};
const find = (env: Readonly<Record<string, string>>, ...files: readonly string[]): string | undefined => bashOnWindows({ ...HOME, ...env }, disk(...files));

describe('Git Bash on Windows', () => {
  it('beside the git the person’s own terminal finds, wherever that is installed', () => {
    const bash = 'D:\\Tools\\Git 工具\\bin\\bash.exe';
    // As the installer puts it on PATH, as a portable copy does, and from the folder of its own programs.
    for (const folder of ['cmd', 'bin', 'mingw64\\bin', 'clangarm64\\bin', 'mingw64\\libexec\\git-core']) expect(find({ Path: `C:\\Windows\\system32;"D:\\Tools\\Git 工具\\${folder}";C:\\node` }, `D:\\Tools\\Git 工具\\${folder}\\git.exe`, bash), folder).toBe(bash);
    // The one on PATH before one in a usual place: it is the one they use.
    expect(find({ PATH: 'D:\\Tools\\Git 工具\\cmd\\' }, 'D:\\Tools\\Git 工具\\cmd\\git.exe', bash, 'C:\\Program Files\\Git\\bin\\bash.exe')).toBe(bash);
  });

  it('from a shim of a package manager, whose own folder holds no Git', () => {
    const bash = 'E:\\scoop\\apps\\git\\current\\bin\\bash.exe';
    expect(find({ Path: 'E:\\scoop\\shims' }, 'E:\\scoop\\shims\\git.exe', bash)).toBe(bash);
  });

  it('a bash on PATH by itself; its own start-up program rather than the one behind it; never the door to another system', () => {
    expect(find({ Path: 'D:\\msys\\usr\\bin' }, 'D:\\msys\\usr\\bin\\bash.exe')).toBe('D:\\msys\\usr\\bin\\bash.exe');
    expect(find({ Path: 'D:\\Git\\usr\\bin' }, 'D:\\Git\\usr\\bin\\bash.exe', 'D:\\Git\\bin\\bash.exe')).toBe('D:\\Git\\bin\\bash.exe');
    // These start Linux beside Windows: other files, other programs.
    const linux = ['C:\\Windows\\System32\\bash.exe', 'C:\\Windows\\Sysnative\\bash.exe', 'C:\\Users\\li\\AppData\\Local\\Microsoft\\WindowsApps\\bash.exe'];
    expect(find({ Path: 'C:\\WINDOWS\\system32\\;C:\\Windows\\Sysnative;C:\\Users\\li\\AppData\\Local\\Microsoft\\WindowsApps' }, ...linux)).toBeUndefined();
  });

  it('in the places it is usually put when PATH does not name it', () => {
    for (const bash of [
      'C:\\Program Files\\Git\\bin\\bash.exe',
      'C:\\Program Files (x86)\\Git\\bin\\bash.exe',
      'C:\\Users\\li\\AppData\\Local\\Programs\\Git\\bin\\bash.exe',
      'C:\\Users\\li\\scoop\\apps\\git\\current\\bin\\bash.exe',
      'C:\\ProgramData\\scoop\\apps\\git\\current\\bin\\bash.exe',
      'C:\\tools\\git\\bin\\bash.exe',
      'C:\\Git\\bin\\bash.exe',
      'C:\\msys64\\usr\\bin\\bash.exe',
    ])
      expect(find({}, bash)?.toLowerCase(), bash).toBe(bash.toLowerCase());
    expect(find({ SCOOP: 'F:\\s' }, 'F:\\s\\apps\\git\\current\\bin\\bash.exe')).toBe('F:\\s\\apps\\git\\current\\bin\\bash.exe');
    // Windows on another drive.
    expect(find({ SystemDrive: 'D:' }, 'D:\\msys64\\usr\\bin\\bash.exe')).toBe('D:\\msys64\\usr\\bin\\bash.exe');
  });

  it('there is none: a relative or empty name on PATH is no place to look in', () => {
    expect(find({ Path: ';.;tools; ' }, '.\\git.exe', 'tools\\git.exe', 'bin\\bash.exe', 'bash.exe')).toBeUndefined();
  });
});

describe('its paths', () => {
  it('a drive and the temporary folder as Windows has them; what is no path of its, and any path elsewhere, as it was', () => {
    const windows = (path: string): string => asWindows(path, 'win32', () => 'C:\\Users\\li\\AppData\\Local\\Temp');
    expect(windows('/c/work/项目/a.ts')).toBe('C:\\work\\项目\\a.ts');
    expect(windows('/d')).toBe('D:\\');
    expect(windows('/d/')).toBe('D:\\');
    expect(windows('/cygdrive/e/x')).toBe('E:\\x');
    expect(windows('/tmp/sccode-1/a')).toBe('C:\\Users\\li\\AppData\\Local\\Temp\\sccode-1\\a');
    for (const same of ['src/a.ts', 'C:\\work', 'c:/work/a', '/code/a', '/etc/hosts', '/tmpfiles', '\\\\server\\share', '.', '']) expect(windows(same), same).toBe(same);
    expect(asWindows('/c/work', 'darwin')).toBe('/c/work');
  });

  it('a file\'s address made with one (`file://$PWD/a.html`) as well; any other address, and every address elsewhere, as it was', () => {
    const windows = (address: string): string => addressAsWindows(address, 'win32', () => 'C:\\Users\\li\\AppData\\Local\\Temp');
    const opened = (address: string): string => fileURLToPath(windows(address), { windows: true });
    expect(opened('file:///d/work/项目/a b.html')).toBe('D:\\work\\项目\\a b.html');
    expect(opened('file:///tmp/sccode-1/out/%E5%9C%B0%E5%9D%80.html')).toBe('C:\\Users\\li\\AppData\\Local\\Temp\\sccode-1\\out\\地址.html');
    expect(windows('file:///c/work/a.html?x=1#two')).toBe('file:///C:/work/a.html?x=1#two');
    for (const same of ['file:///C:/work/a.html', 'file:///etc/hosts', 'file://server/c/a.html', 'file:///c/%zz', 'https://example.com/c/a', 'about:blank', '']) expect(windows(same), same).toBe(same);
    expect(addressAsWindows('file:///c/work/a.html', 'linux')).toBe('file:///c/work/a.html');
  });
});

describe('what uses it', () => {
  it('commands run in it, else in PowerShell; a terminal may choose it', () => {
    const bash = 'D:\\Tools\\Git\\bin\\bash.exe';
    const env = { ...HOME, Path: 'D:\\Tools\\Git\\cmd' };
    const here = disk(bash, 'D:\\Tools\\Git\\cmd\\git.exe');
    expect(defaultShell('win32', env, here)).toBe(bash);
    expect(defaultShell('win32', env, disk())).toBe('C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(shellsHere('win32', env, here, null)).toContainEqual({ path: bash, name: 'bash' });
  });

  it('one behind its own start-up program finds ls and the others only with its folder on PATH', () => {
    expect(withItsTools('C:\\msys64\\usr\\bin\\bash.exe', { Path: 'C:\\Windows', A: '1' })).toEqual({ Path: 'C:\\msys64\\usr\\bin;C:\\Windows', A: '1' });
    expect(withItsTools('C:\\msys64\\usr\\bin\\bash.exe', { Path: 'c:\\MSYS64\\usr\\bin;C:\\Windows' })).toEqual({ Path: 'c:\\MSYS64\\usr\\bin;C:\\Windows' });
    for (const shell of ['C:\\Program Files\\Git\\bin\\bash.exe', 'powershell.exe', '/usr/bin/bash']) {
      const env = { Path: 'C:\\Windows' };
      expect(withItsTools(shell, env)).toBe(env);
    }
  });
});
