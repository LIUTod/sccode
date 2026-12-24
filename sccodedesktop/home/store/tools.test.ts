import { mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { gitAlone, gitProgram, linkText, programAt, standsInOnly } from './tools.ts';

const disk = (...files: readonly string[]) => (path: string): boolean => files.includes(path);
const PATH = '/usr/local/bin:/usr/bin:/bin';

it('a Mac without the developer tools: its git and Python are stand-ins, and are not started', () => {
  const bare = disk('/usr/bin/git', '/usr/bin/python3');
  expect(gitProgram({ PATH }, 'darwin', bare)).not.toBe('git');
  expect(standsInOnly('/usr/bin/python3', {}, 'darwin', bare)).toBe(true);
});

it('with the tools, wherever they are; or another git before it: that one is started', () => {
  for (const tools of ['/Library/Developer/CommandLineTools', '/Applications/Xcode.app/Contents/Developer', '/var/db/xcode_select_link']) expect(gitProgram({ PATH }, 'darwin', disk('/usr/bin/git', tools))).toBe('git');
  expect(gitProgram({ PATH, DEVELOPER_DIR: '/opt/tools' }, 'darwin', disk('/usr/bin/git', '/opt/tools'))).toBe('git');
  expect(gitProgram({ PATH }, 'darwin', disk('/usr/bin/git', '/usr/local/bin/git'))).toBe('git');
  // None at all fails by itself; elsewhere `/usr/bin/git` is git.
  expect(gitProgram({ PATH }, 'darwin', disk())).toBe('git');
  expect(gitProgram({ PATH }, 'linux', disk('/usr/bin/git'))).toBe('git');
  expect(standsInOnly('/usr/bin/git', {}, 'linux', disk())).toBe(false);
});

it('for sccode’s own stores, git itself and not the program Git for Windows has in front of it', () => {
  const itself = 'C:\\Program Files\\Git\\mingw64\\bin\\git.exe';
  const installed = disk('C:\\Program Files\\Git\\cmd\\git.exe', 'C:\\Program Files\\Git\\bin\\git.exe', itself);
  expect(gitAlone({ PATH: 'C:\\Windows;C:\\Program Files\\Git\\cmd' }, 'win32', installed)).toBe(itself);
  expect(gitAlone({ PATH: '"C:\\Program Files\\Git\\bin\\";C:\\Windows' }, 'win32', installed)).toBe(itself);
  // On the PATH itself, or brought by something else: that one.
  expect(gitAlone({ PATH: 'C:\\Program Files\\Git\\mingw64\\bin' }, 'win32', installed)).toBe(itself);
  expect(gitAlone({ PATH: 'C:\\shims' }, 'win32', disk('C:\\shims\\git.exe'))).toBe('C:\\shims\\git.exe');
  expect(gitAlone({ PATH }, 'linux', disk('/usr/bin/git'))).toBe('git');
});

it('on Windows a program is started by its whole path, never by a name, which would be looked for in the folder it is started in first', () => {
  const git = 'C:\\Program Files\\Git\\cmd\\git.exe';
  // A project with a program of that name, and PATH with entries that mean whatever folder one stands in.
  const there = disk('git.exe', '.\\git.exe', 'tools\\git.exe', '\\git.exe', 'C:git.exe', 'gh.exe', 'reg.exe', 'C:\\tools\\reg.exe', git);
  for (const entry of ['', '.', 'tools', '\\', 'C:']) {
    expect(gitProgram({ Path: `${entry};C:\\Program Files\\Git\\cmd` }, 'win32', there)).toBe(git);
    expect(gitAlone({ Path: `${entry};C:\\Program Files\\Git\\cmd` }, 'win32', there)).toBe(git);
    for (const none of [gitProgram({ Path: entry }, 'win32', there), gitAlone({ Path: entry }, 'win32', there), programAt('gh', { Path: entry }, 'win32', there)]) {
      expect(none).toMatch(/^C:\\Windows\\System32\\(?:git|gh) \(not installed\)$/);
      expect(there(none)).toBe(false);
    }
  }
  // Windows' own, from its folder, whatever stands before it on PATH.
  const env = { SYSTEMROOT: 'D:\\Win', Path: 'C:\\tools' };
  expect(programAt('reg', env, 'win32', there)).toBe('D:\\Win\\System32\\reg.exe');
  expect(programAt('powershell', env, 'win32', there)).toBe('D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  // Elsewhere a name is only looked for on PATH.
  expect(programAt('gh', { PATH }, 'linux', disk())).toBe('gh');
});

it('where a link leads is read as git keeps it: with `/` on Windows', () => {
  const folder = mkdtempSync(join(tmpdir(), 'sccode-tools-'));
  try {
    symlinkSync('docs\\a.txt', join(folder, 'link'), 'file');
    expect(linkText(join(folder, 'link'), 'win32')).toBe('docs/a.txt');
    if (process.platform !== 'win32') expect(linkText(join(folder, 'link'))).toBe('docs\\a.txt');
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
