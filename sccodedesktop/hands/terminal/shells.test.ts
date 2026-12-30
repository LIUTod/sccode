import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { agentsStart, personsShell, personsStart, shellsHere, terminalEnvironment } from './shells.ts';

const made: string[] = [];
afterAll(() => made.forEach((dir) => rmSync(dir, { recursive: true, force: true })));
const there = (...paths: string[]) => (path: string): boolean => paths.includes(path);

describe('the person’s shell', () => {
  it('is their login shell, and on Windows PowerShell 7, then 5.1, then cmd', () => {
    expect(personsShell('darwin', { SHELL: '/bin/zsh' }, there('/bin/zsh', '/opt/homebrew/bin/fish'), '/opt/homebrew/bin/fish')).toBe('/opt/homebrew/bin/fish');
    expect(personsShell('linux', { SHELL: '/usr/bin/bash' }, there('/usr/bin/bash'), null)).toBe('/usr/bin/bash');
    expect(personsShell('linux', {}, there('/bin/sh'), '/gone')).toBe('/bin/sh');
    const windows = { ProgramFiles: 'C:\\Program Files', SystemRoot: 'C:\\Windows', ComSpec: 'C:\\Windows\\System32\\cmd.exe' };
    const seven = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe';
    const five = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
    expect(personsShell('win32', windows, there(seven, five), null)).toBe(seven);
    expect(personsShell('win32', windows, there(five), null)).toBe(five);
    expect(personsShell('win32', windows, there(), null)).toBe('C:\\Windows\\System32\\cmd.exe');
    // From Git's bash the names come in capitals.
    expect(personsShell('win32', { PROGRAMFILES: 'D:\\Programs' }, there('D:\\Programs\\PowerShell\\7\\pwsh.exe'), null)).toBe('D:\\Programs\\PowerShell\\7\\pwsh.exe');
    expect(personsShell('win32', { COMSPEC: 'D:\\cmd.exe' }, there(), null)).toBe('D:\\cmd.exe');
  });

  it('starts as a login shell on macOS, so its PATH is the one their own terminal has', () => {
    expect(personsStart('/bin/zsh', 'darwin').argv).toEqual(['/bin/zsh', '-l']);
    expect(personsStart('/usr/bin/bash', 'linux').argv).toEqual(['/usr/bin/bash']);
    expect(personsStart('C:\\p\\pwsh.exe', 'win32').argv).toEqual(['C:\\p\\pwsh.exe', '-NoLogo']);
    expect(personsStart('C:\\Program Files\\Git\\bin\\bash.exe', 'win32').argv).toEqual(['C:\\Program Files\\Git\\bin\\bash.exe', '--login', '-i']);
  });

  it('the shells this computer has, each once, the person’s first', () => {
    const list = shellsHere('darwin', { SHELL: '/bin/zsh' }, there('/bin/zsh', '/bin/bash', '/opt/homebrew/bin/fish'), null);
    expect(list.map((shell) => shell.name)).toEqual(['zsh', 'bash', 'fish']);
    expect(list[0]!.path).toBe('/bin/zsh');
  });
});

describe('the environment of a terminal', () => {
  it('says what this terminal can do, and nothing of the program that opened it', () => {
    const env = terminalEnvironment({ PATH: '/usr/bin', ELECTRON_RUN_AS_NODE: '1', SCCODE_HOME: '/x', SCREAM_CODE_HOME: '/y', NODE_USE_ENV_PROXY: '1', TMUX: '/t,1', TERM_PROGRAM: 'Another', TERM_SESSION_ID: 'w0', COLUMNS: '80', NO_COLOR: '1', LANG: 'zh_CN.UTF-8' }, 'darwin', () => true);
    expect(env['PATH']).toBe('/usr/bin');
    expect(env['TERM']).toBe('xterm-256color');
    expect(env['COLORTERM']).toBe('truecolor');
    expect(env['TERM_PROGRAM']).toBe('sccode');
    expect(env['LANG']).toBe('zh_CN.UTF-8');
    // The person's own choice stays theirs.
    expect(env['NO_COLOR']).toBe('1');
    for (const gone of ['ELECTRON_RUN_AS_NODE', 'SCCODE_HOME', 'SCREAM_CODE_HOME', 'NODE_USE_ENV_PROXY', 'TMUX', 'TERM_SESSION_ID', 'COLUMNS']) expect(env, gone).not.toHaveProperty(gone);
  });

  it('gives a UTF-8 locale when there is none (an app opened from the Dock has none), one the system knows', () => {
    expect(terminalEnvironment({}, 'darwin', (path) => path.endsWith('/zh_CN.UTF-8'), 'zh-Hans-CN')['LANG']).toBe('zh_CN.UTF-8');
    expect(terminalEnvironment({}, 'darwin', (path) => path.endsWith('/en_US.UTF-8'), 'zh-Hans-US')['LANG']).toBe('en_US.UTF-8');
    expect(terminalEnvironment({}, 'linux', () => false, 'zh-CN')['LANG']).toBe('C.UTF-8');
    expect(terminalEnvironment({ LC_ALL: 'de_DE.UTF-8' }, 'darwin', () => true, 'en-US')).not.toHaveProperty('LANG');
    expect(terminalEnvironment({}, 'win32', () => true, 'en-US')).not.toHaveProperty('LANG');
  });
});

describe('the agent’s shell', () => {
  it('starts without the person’s start-up files, with a prompt that says where it begins and ends', () => {
    const place = mkdtempSync(join(tmpdir(), 'sccode-shells-'));
    made.push(place);
    const zsh = agentsStart('/bin/zsh', place, {}, 'darwin', () => true);
    expect(zsh.argv).toEqual(['/bin/zsh', '-d', '-i']);
    expect(zsh.env['ZDOTDIR']).toBe(place);
    expect(readFileSync(join(place, '.zshrc'), 'utf8')).toContain('133;B');
    const bash = agentsStart('/bin/bash', place, {}, 'linux', () => true);
    expect(bash.argv).toEqual(['/bin/bash', '--noprofile', '--rcfile', join(place, 'bashrc'), '-i']);
    expect(existsSync(join(place, 'bashrc'))).toBe(true);
    // What sccode puts first on PATH stands there again after a bash that put its own programs before it.
    if (existsSync('/bin/bash')) expect(execFileSync('/bin/bash', [...bash.argv.slice(1), '-c', 'echo "$PATH ${SCCODE_FIRST-none}"'], { env: { PATH: '/usr/bin:/way', SCCODE_FIRST: '/way' }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })).toContain('/way:/usr/bin:/way none');
    const pwsh = agentsStart('C:\\p\\pwsh.exe', place, {}, 'win32', () => true);
    expect(pwsh.argv.slice(0, 5)).toEqual(['C:\\p\\pwsh.exe', '-NoLogo', '-NoProfile', '-NoExit', '-EncodedCommand']);
    expect(Buffer.from(pwsh.argv[5]!, 'base64').toString('utf16le')).toContain('133;B');
  });

  it('a shell whose prompt it cannot set is not used for the agent: zsh, bash or sh is', () => {
    const place = mkdtempSync(join(tmpdir(), 'sccode-shells-'));
    made.push(place);
    expect(agentsStart('/opt/homebrew/bin/nu', place, {}, 'darwin', there('/bin/zsh', '/bin/bash')).argv[0]).toBe('/bin/zsh');
    expect(agentsStart('/usr/bin/xonsh', place, {}, 'linux', there('/bin/bash')).argv[0]).toBe('/bin/bash');
    expect(agentsStart('/usr/bin/xonsh', place, {}, 'linux', there()).argv[0]).toBe('/bin/sh');
  });
});
