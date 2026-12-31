/** The computer kept awake while there is work: when it is held, when it is let go, and that nothing is left behind. */

import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterAll, describe, expect, it } from 'vitest';

import { holding, keepAwake, linuxOnMains, mainsNow, type Awake, type KeeperSetup } from './awake.ts';

const made: string[] = [];
const folder = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-awake-'));
  made.push(dir);
  return dir;
};
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const until = async (check: () => boolean, ms = 8000): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited too long');
    await pause(20);
  }
};

/** A keeper whose programs are only noted. */
function kept(more: Partial<KeeperSetup> = {}) {
  const started: { command: string; args: readonly string[]; alive: boolean; child: ChildProcess }[] = [];
  const now: { how: Awake | undefined; mains: boolean; looked: number } = { how: undefined, mains: true, looked: 0 };
  const keeper = keepAwake({
    wanted: () => now.how,
    platform: 'darwin',
    pid: 4242,
    lingerMs: 30,
    everyMs: 40,
    onMains: async () => ((now.looked += 1), now.mains),
    start: (command, args) => {
      const child = Object.assign(new EventEmitter(), { pid: 1000, stdin: null, unref: () => undefined, kill: () => ((one.alive = false), true) }) as unknown as ChildProcess;
      const one = { command, args, alive: true, child };
      started.push(one);
      return child;
    },
    ...more,
  });
  const alive = (): number => started.filter((one) => one.alive).length;
  return { keeper, started, alive, now, set: (how: Awake | undefined) => ((now.how = how), keeper.look()) };
}

describe('the computer kept awake', () => {
  it('while there is work, once; let go soon after the last of it, and not between one turn and the next', async () => {
    const { set, started, alive, keeper } = kept();
    keeper.look();
    await pause(10);
    expect(alive()).toBe(0);
    set('mains');
    set('mains');
    await pause(10);
    expect(alive()).toBe(1);
    expect(started[0]).toMatchObject({ command: '/usr/bin/caffeinate', args: ['-i', '-w', '4242'] });
    // One turn ends and the next begins at once.
    set(undefined);
    await pause(5);
    set('mains');
    await pause(80);
    expect({ alive: alive(), started: started.length }).toEqual({ alive: 1, started: 1 });
    set(undefined);
    await until(() => alive() === 0, 1000);
    // Work again: held again.
    set('mains');
    await pause(10);
    expect(alive()).toBe(1);
    keeper.close();
    expect(alive()).toBe(0);
    set('mains');
    await pause(20);
    expect(alive()).toBe(0);
  });

  it('on battery not, unless it is to be always; the plug pulled lets it go, put back holds it', async () => {
    const { set, alive, now, keeper } = kept();
    now.mains = false;
    set('mains');
    await pause(10);
    expect(alive()).toBe(0);
    now.mains = true;
    await until(() => alive() === 1, 1000);
    now.mains = false;
    await until(() => alive() === 0, 1000);
    set('always');
    await pause(10);
    expect(alive()).toBe(1);
    set('never');
    await pause(10);
    expect(alive()).toBe(0);
    keeper.close();
  });

  it('the power is looked at now and then, not at every step of the work', async () => {
    const { set, now, keeper } = kept({ everyMs: 60_000 });
    for (let i = 0; i < 50; i += 1) set('mains');
    await pause(10);
    expect(now.looked).toBe(1);
    keeper.close();
  });

  it('where it cannot be done: tried once for each stretch of work, and said once', async () => {
    const said: string[] = [];
    const { set, started, keeper } = kept({ platform: 'linux', log: (line) => said.push(line) });
    set('always');
    await pause(5);
    started[0]!.child.emit('error', new Error('spawn systemd-inhibit ENOENT'));
    set('always');
    set('always');
    await pause(20);
    expect(started).toHaveLength(1);
    expect(said.filter((line) => line.includes('cannot be kept awake'))).toHaveLength(1);
    set(undefined);
    await pause(60);
    set('always');
    await pause(5);
    expect(started).toHaveLength(2);
    keeper.close();
  });

  it('each system by its own program; Windows sees to the mains itself, unless it is to be always', () => {
    expect(holding('linux', 7, true)).toMatchObject({ command: 'systemd-inhibit', pipe: true, args: expect.arrayContaining(['--what=idle:sleep', '--who=sccode', '--mode=block']) });
    const mains = holding('win32', 7, true, { SystemRoot: 'D:\\Win' })!;
    expect(mains.command).toBe('D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
    expect(mains.args.at(-1)).toContain('Get-Process -Id 7');
    expect(mains.args.at(-1)).toContain('PowerLineStatus');
    expect(holding('win32', 7, false)!.args.at(-1)).not.toContain('PowerLineStatus');
    expect(holding('freebsd', 7, true)).toBeUndefined();
  });

  it('Linux: a battery of its own and nothing feeding it is on battery; the battery of a mouse is not its own', () => {
    const supplies = (all: Record<string, Record<string, string>>): string => {
      const root = folder();
      for (const [name, files] of Object.entries(all)) {
        mkdirSync(join(root, name));
        for (const [file, text] of Object.entries(files)) writeFileSync(join(root, name, file), `${text}\n`);
      }
      return root;
    };
    const battery = { type: 'Battery', status: 'Discharging' };
    expect(linuxOnMains(supplies({ BAT0: battery, AC: { type: 'Mains', online: '0' } }))).toBe(false);
    expect(linuxOnMains(supplies({ BAT0: battery, AC: { type: 'Mains', online: '1' } }))).toBe(true);
    expect(linuxOnMains(supplies({ BAT0: battery, [`ucsi-source-psy-USBC000${process.platform === 'win32' ? '-' : ':'}001`]: { type: 'USB', online: '1' } }))).toBe(true);
    expect(linuxOnMains(supplies({ hidpp_battery_0: { ...battery, scope: 'Device' } }))).toBe(true);
    expect(linuxOnMains(supplies({}))).toBe(true);
    expect(linuxOnMains('/nowhere/at/all')).toBeUndefined();
  });

  it('whether it is plugged in: yes, no, or that it cannot be told', async () => {
    const said = (platform: NodeJS.Platform, out: string | undefined): Promise<boolean | undefined> => mainsNow(platform, { SystemRoot: 'D:\\Win' }, async (command) => (asked.push(command), out));
    const asked: string[] = [];
    expect(await said('darwin', "Now drawing from 'AC Power'\n")).toBe(true);
    expect(await said('darwin', "Now drawing from 'Battery Power'\n -InternalBattery-0 80%; discharging")).toBe(false);
    expect(await said('darwin', "Now drawing from 'UPS Power'\n")).toBeUndefined();
    expect(await said('win32', 'Online\r\n')).toBe(true);
    expect(await said('win32', 'Offline\r\n')).toBe(false);
    expect(await said('win32', 'Unknown\r\n')).toBeUndefined();
    for (const platform of ['darwin', 'win32'] as const) expect(await said(platform, undefined)).toBeUndefined();
    expect(await said('freebsd', 'Online')).toBeUndefined();
    expect(asked).toContain('/usr/bin/pmset');
    expect(asked).toContain('D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe');
  });

  it.skipIf(!['darwin', 'win32', 'linux'].includes(process.platform))('this computer says so itself, or that it cannot', async () => {
    expect([true, false, undefined]).toContain(await mainsNow());
  });
});

/** A process of its own that keeps the computer awake as the service does, and is then killed without a word. */
const HOLDER = `
import { keepAwake } from ${JSON.stringify(fileURLToPath(new URL('./awake.ts', import.meta.url)))};
const keeper = keepAwake({ wanted: () => 'always', platform: process.argv[1], log: (line) => console.log(line) });
keeper.look();
setInterval(() => undefined, 1000);
`;
const holder = (platform: string, env: NodeJS.ProcessEnv = process.env): ChildProcess => spawn(process.execPath, ['--input-type=module', '-e', HOLDER, platform], { env, stdio: ['ignore', 'ignore', 'inherit'] });

describe('nothing is left behind', () => {
  it.runIf(process.platform === 'darwin')('macOS: the system says it is held off, and no longer once the service is killed', async () => {
    const child = holder('darwin');
    const held = (): boolean => spawnSync('/usr/bin/pgrep', ['-f', `caffeinate -i -w ${String(child.pid)}`]).status === 0;
    await until(held);
    const itself = spawnSync('/usr/bin/pgrep', ['-f', `caffeinate -i -w ${String(child.pid)}`], { encoding: 'utf8' }).stdout.trim();
    expect(spawnSync('/usr/bin/pmset', ['-g', 'assertions'], { encoding: 'utf8' }).stdout).toMatch(new RegExp(`pid ${itself}\\(caffeinate\\).*PreventUserIdleSystemSleep`));
    child.kill('SIGKILL');
    await until(() => !held());
  });

  it.runIf(process.platform !== 'win32')('Linux: with a stand-in for the system\'s program, what it holds ends with the service that was killed', async () => {
    const dir = folder();
    // As the real one does: runs what it is given, and holds the lock for as long as that runs.
    writeFileSync(join(dir, 'systemd-inhibit'), `#!/bin/sh\nwhile [ "\${1#--}" != "$1" ]; do shift; done\n: > "${dir}/held"\n"$@"\nrm "${dir}/held"\n`, { mode: 0o755 });
    const child = holder('linux', { ...process.env, PATH: `${dir}:${process.env['PATH'] ?? ''}` });
    await until(() => existsSync(join(dir, 'held')));
    await pause(200);
    expect(existsSync(join(dir, 'held'))).toBe(true);
    child.kill('SIGKILL');
    await until(() => !existsSync(join(dir, 'held')));
  });
});
