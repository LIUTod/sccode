/** The command files of Windows: read in the system's code page, they name a path with other letters in it from where they lie. */

import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { ahead, commandFile, wayTo } from './way.ts';

const SSH = 'C:\\Windows\\System32\\OpenSSH\\ssh.exe';
const NAMED_FROM_HERE = (line: string): string => `@setlocal\r\n@call :here\r\n${line}\r\n@exit /b %errorlevel%\r\n:here\r\n@set "here=%~dp0"\r\n@exit /b\r\n`;

describe('a command file of Windows', () => {
  it('names what every code page reads alike as it is, a per cent sign doubled', () => {
    expect(commandFile([SSH, '-F', 'C:\\Users\\ann\\.sccode\\run\\w\\config'], 'C:\\Users\\ann\\.sccode\\run\\w\\bin')).toBe(`@"${SSH}" "-F" "C:\\Users\\ann\\.sccode\\run\\w\\config" %*\r\n`);
    expect(commandFile(['C:\\100% mine\\ssh.exe'], 'C:\\t\\bin', { ELECTRON_RUN_AS_NODE: '1' })).toBe('@set ELECTRON_RUN_AS_NODE=1\r\n@"C:\\100%% mine\\ssh.exe" %*\r\n');
  });

  it('names a path with other letters in it from its own folder; on another drive it cannot', () => {
    expect(commandFile([SSH, '-F', 'C:\\Users\\張三\\.sccode\\run\\w\\config'], 'C:\\Users\\張三\\.sccode\\run\\w\\bin')).toBe(NAMED_FROM_HERE(`@"${SSH}" "-F" "%here%..\\config" %*`));
    expect(commandFile(['C:\\Users\\張三\\AppData\\Local\\Programs\\sccode\\sccode.exe'], 'C:\\Users\\張三\\AppData\\Local\\Temp\\s\\bin')).toBe(NAMED_FROM_HERE('@"%here%..\\..\\..\\Programs\\sccode\\sccode.exe" %*'));
    expect(commandFile(['D:\\軟件\\sccode.exe'], 'C:\\t\\bin')).toBe('@"D:\\軟件\\sccode.exe" %*\r\n');
  });
});

describe.skipIf(process.platform !== 'win32')('run by cmd', () => {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-way-')));
  afterAll(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));

  it.each(['ann', '張三 的'])('from a folder called %s: the settings and the arguments arrive whole, and so does how it ended', (name) => {
    const folder = join(root, name);
    mkdirSync(folder);
    const [stand, config] = [join(folder, 'stand.cjs'), join(folder, 'config')];
    writeFileSync(stand, "process.stdout.write(JSON.stringify(process.argv.slice(2))); process.exit(3);\n");
    const { bin } = wayTo(folder, config, { ssh: { program: process.execPath, first: [stand] } });
    for (const line of ['ssh web-1 "a b"', '"ssh" web-1 "a b"']) {
      const ran = spawnSync(process.env['ComSpec'] ?? 'cmd.exe', ['/d', '/s', '/c', `"${line}"`], { cwd: root, env: ahead(process.env, bin), windowsVerbatimArguments: true, windowsHide: true, encoding: 'utf8' });
      // Named from its own folder where the path has other letters in it: `bin\..\config` is that file.
      const words = (JSON.parse(ran.stdout || '[]') as string[]).map((word, at) => (at === 1 ? resolve(word) : word));
      expect([words, ran.status, ran.stderr]).toEqual([['-F', config, 'web-1', 'a b'], 3, '']);
    }
  });
});
