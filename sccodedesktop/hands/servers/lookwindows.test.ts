/** The script for Windows on a real one, begun by either shell a server there may give: only where the tests run on Windows. */

import { spawn } from 'node:child_process';
import { createServer, type AddressInfo } from 'node:net';

import { afterAll, describe, expect, test } from 'vitest';

import { patience, until } from '../../limits.ts';
import { greetingOf, readLook } from './look.ts';
import { lookOnWindows, WINDOWS_READER, windowsScript } from './lookwindows.ts';

describe.runIf(process.platform === 'win32')('a real Windows', () => {
  const all: (() => void)[] = [];
  afterAll(() => {
    for (const end of all) end();
  });
  test.each([
    ['cmd', 'cmd.exe', ['/c', WINDOWS_READER]],
    ['powershell', 'powershell.exe', ['-NoProfile', '-Command', WINDOWS_READER]],
  ] as const)('%s begins it: what it is, and how it stands', { timeout: patience(120_000, 240_000) }, async (shell, program, args) => {
    const child = spawn(program, args, { env: { ...process.env, SSH_CONNECTION: '192.0.2.1 50000 192.0.2.9 22' }, stdio: 'pipe', windowsVerbatimArguments: shell === 'cmd' });
    all.push(() => child.kill());
    let [out, bad] = ['', ''];
    child.stdout.setEncoding('utf8').on('data', (text: string) => (out += text));
    child.stderr.setEncoding('utf8').on('data', (text: string) => (bad += text));
    /** The lines before one of its marks; those are taken away. */
    const before = async (mark: string): Promise<readonly string[]> => {
      await until(() => new RegExp(`^@m1 ${mark}\\r?$`, 'm').test(out) || child.exitCode !== null, patience(90_000, 180_000));
      const at = out.search(new RegExp(`^@m1 ${mark}\\r?$`, 'm'));
      expect(at, `${out}\n${bad}`).toBeGreaterThanOrEqual(0);
      const lines = out.slice(0, at).split(/\r?\n/).filter((line) => line !== '');
      out = out.slice(out.indexOf('\n', at) + 1);
      return lines;
    };
    child.stdin.write(windowsScript('m1'));
    expect(greetingOf(await before('ready')), bad).toMatchObject({ system: expect.stringMatching(/^Windows/) as string, ip: '192.0.2.9', shell });
    // One of this very program, at a number a person might have chosen or not: with a name, either is told.
    const door = createServer().listen(0, '127.0.0.1');
    all.push(() => door.close());
    await until(() => door.listening);
    child.stdin.write(lookOnWindows(['o', 'p', 's']));
    await before('begin');
    const look = readLook(await before('end'));
    expect(look, bad).toBeDefined();
    expect(look!.cores).toBeGreaterThan(0);
    for (const { used, all: whole } of [look!.memory, look!.disk]) expect(used > 0 && used <= whole).toBe(true);
    expect(look!.listens?.find(({ port }) => port === (door.address() as AddressInfo).port)?.by, JSON.stringify(look!.listens)).toMatch(/node/i);
    expect((look!.services?.list.length ?? 0) + (look!.services?.others ?? 0)).toBeGreaterThan(0);
    child.stdin.end();
    await until(() => child.exitCode !== null, patience(30_000, 60_000));
  });
});
