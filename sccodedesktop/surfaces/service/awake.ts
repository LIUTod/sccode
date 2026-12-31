/**
 * Keeps the computer from falling asleep by itself while there is work. Each system has a
 * program of its own that asks for this for as long as it runs: `caffeinate` on macOS, `systemd-inhibit` on Linux, and on
 * Windows PowerShell calling `SetThreadExecutionState`. One is started when work begins and ended soon after the last of
 * it. It watches this process and ends with it, however that ends: a service that was killed leaves nothing behind.
 *
 * Only sleep for want of use is held off. The display still turns off, and a lid closed or sleep chosen in a menu still
 * puts the computer to sleep (on Linux, sleep chosen in a menu may be refused by the desktop, which says by whom).
 */

import { execFile, spawn, type ChildProcess } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { join, win32 } from 'node:path';

/** When it is held off: on mains power, on battery too, or never. */
export type Awake = 'mains' | 'always' | 'never';

/**
 * The program that holds sleep off until it is ended, or this process (`pid`) is gone. Windows sees to the mains itself,
 * every 15 seconds (`mainsOnly`); on the others the keeper looks. `pipe`: it ends when its input closes, as it does with
 * the process that holds the other end.
 */
export function holding(platform: NodeJS.Platform, pid: number, mainsOnly: boolean, env: Readonly<Record<string, string | undefined>> = process.env): { readonly command: string; readonly args: readonly string[]; readonly pipe: boolean } | undefined {
  if (platform === 'darwin') return { command: '/usr/bin/caffeinate', args: ['-i', '-w', String(pid)], pipe: false };
  // `sleep` as well as `idle`: desktops that suspend by themselves ask the system to sleep, and only that holds them off.
  if (platform === 'linux') return { command: 'systemd-inhibit', args: ['--what=idle:sleep', '--who=sccode', '--why=Work is running', '--mode=block', 'cat'], pipe: true };
  if (platform === 'win32') {
    const script = [
      "$ErrorActionPreference='Stop'",
      // This very process, not whichever has its number later.
      `$p=Get-Process -Id ${String(pid)}`,
      "$k=Add-Type -PassThru -Namespace Sccode -Name Power -MemberDefinition '[DllImport(\"kernel32.dll\")] public static extern uint SetThreadExecutionState(uint flags);'",
      'Add-Type -AssemblyName System.Windows.Forms',
      // ES_CONTINUOUS with ES_SYSTEM_REQUIRED, or alone: nothing asked for. It ends with this program.
      `do{$on=${mainsOnly ? "[System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus -ne 'Offline'" : '$true'};if($on){[void]$k::SetThreadExecutionState([uint32]2147483649)}else{[void]$k::SetThreadExecutionState([uint32]2147483648)}}while(-not $p.WaitForExit(15000))`,
    ].join(';');
    return { ...powershell(script, env), pipe: false };
  }
  return undefined;
}

const powershell = (script: string, env: Readonly<Record<string, string | undefined>>): { readonly command: string; readonly args: readonly string[] } => ({
  command: win32.join(env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
  args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script],
});

/** Linux: on battery only when the computer has one of its own (a mouse has too) and nothing feeds it; undefined where the system does not list what feeds it. */
export function linuxOnMains(root = '/sys/class/power_supply'): boolean | undefined {
  const read = (name: string, file: string): string => {
    try {
      return readFileSync(join(root, name, file), 'utf8').trim();
    } catch {
      return '';
    }
  };
  let names: string[];
  try {
    names = readdirSync(root);
  } catch {
    return undefined;
  }
  const own = names.filter((name) => read(name, 'scope') !== 'Device');
  return !own.some((name) => read(name, 'type') === 'Battery') || own.some((name) => ['Mains', 'USB'].includes(read(name, 'type')) && read(name, 'online') === '1');
}

/** How a system is asked, where a program says it, and what its answers mean. On a battery beside it (`UPS Power`) is neither. */
const ASKED: Readonly<Partial<Record<NodeJS.Platform, { readonly ask: (env: Readonly<Record<string, string | undefined>>) => { readonly command: string; readonly args: readonly string[] }; readonly on: RegExp; readonly off: RegExp }>>> = {
  darwin: { ask: () => ({ command: '/usr/bin/pmset', args: ['-g', 'batt'] }), on: /'AC Power'/, off: /'Battery Power'/ },
  win32: { ask: (env) => powershell('Add-Type -AssemblyName System.Windows.Forms;[string][System.Windows.Forms.SystemInformation]::PowerStatus.PowerLineStatus', env), on: /^\s*Online\s*$/, off: /^\s*Offline\s*$/ },
};
/** What the program for it printed; undefined when it could not be asked. */
const printed = (command: string, args: readonly string[]): Promise<string | undefined> =>
  new Promise((done) => execFile(command, [...args], { timeout: 15_000, windowsHide: true }, (error, out) => done(error === null ? out : undefined)));

/** Whether the computer is on mains power now; undefined when it cannot be told. */
export async function mainsNow(platform: NodeJS.Platform = process.platform, env: Readonly<Record<string, string | undefined>> = process.env, ask = printed): Promise<boolean | undefined> {
  if (platform === 'linux') return linuxOnMains();
  const how = ASKED[platform];
  if (how === undefined) return undefined;
  const { command, args } = how.ask(env);
  const said = (await ask(command, args)) ?? '';
  return how.on.test(said) ? true : how.off.test(said) ? false : undefined;
}
/** The same for keeping it awake: taken to be on the mains when it cannot be told, as on Windows, where the keeper itself looks. */
export const onMains = async (platform: NodeJS.Platform = process.platform): Promise<boolean> => (platform === 'win32' ? true : ((await mainsNow(platform)) ?? true));

export interface KeeperSetup {
  /** What the person chose, when there is work now; undefined when there is none. */
  readonly wanted: () => Awake | undefined;
  readonly platform?: NodeJS.Platform;
  readonly pid?: number;
  readonly env?: Readonly<Record<string, string | undefined>>;
  readonly onMains?: () => Promise<boolean>;
  readonly start?: (command: string, args: readonly string[], pipe: boolean) => ChildProcess;
  readonly log?: (line: string) => void;
  /** How long it is held after the last of the work: a goal's next turn, or the next member, begins at once. */
  readonly lingerMs?: number;
  /** How often, at most, the power is looked at, while there is work. */
  readonly everyMs?: number;
}

export interface Keeper {
  /** Something began or ended, or the setting changed. */
  look(): void;
  readonly holds: boolean;
  close(): void;
}

export function keepAwake(setup: KeeperSetup): Keeper {
  const { wanted, platform = process.platform, pid = process.pid, env = process.env, log = () => undefined, lingerMs = 5000, everyMs = 60_000 } = setup;
  const mains = setup.onMains ?? (() => onMains(platform));
  const start = setup.start ?? ((command, args, pipe) => spawn(command, args, { stdio: [pipe ? 'pipe' : 'ignore', 'ignore', 'ignore'], windowsHide: true, env: env as NodeJS.ProcessEnv }));
  let child: ChildProcess | undefined;
  /** What the running one was started for: on Windows it sees to the mains by itself. */
  let its: Awake | undefined;
  /** It could not be done here (no such program, not allowed): not tried again until there is new work. */
  let refused = false;
  let closed = false;
  let lingering: NodeJS.Timeout | undefined;
  let looking: NodeJS.Timeout | undefined;
  /** The mains as last looked at. */
  let power: { readonly at: number; readonly on: Promise<boolean> } | undefined;
  let turn = 0;

  const release = (why: string): void => {
    const was = child;
    child = undefined;
    its = undefined;
    if (was === undefined) return;
    was.stdin?.destroy();
    // One that never started has no number: a signal to it would go to the service itself.
    if (was.pid !== undefined) was.kill();
    log(`the computer may sleep again: ${why}`);
  };
  const hold = (how: Awake): void => {
    const what = holding(platform, pid, how === 'mains', env);
    if (what === undefined) return;
    const gone = (one: ChildProcess, why: string): void => {
      if (child !== one) return;
      child = undefined;
      its = undefined;
      refused = true;
      log(`the computer cannot be kept awake here: ${why}`);
    };
    try {
      const one = start(what.command, what.args, what.pipe);
      child = one;
      its = how;
      one.on('error', (error) => gone(one, error.message));
      one.on('exit', (code, signal) => gone(one, `${what.command} ended (${signal ?? String(code)})`));
      one.stdin?.on('error', () => undefined);
      // Nothing here is a reason for this process to go on.
      one.unref();
      (one.stdin as { unref?: () => void } | null)?.unref?.();
      log('the computer is kept awake: there is work');
    } catch (error) {
      refused = true;
      log(`the computer cannot be kept awake here: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const settle = async (): Promise<void> => {
    turn += 1;
    const mine = turn;
    const how = closed ? undefined : wanted();
    clearTimeout(looking);
    looking = undefined;
    if (how === undefined) {
      refused = false;
      if (child !== undefined) lingering ??= setTimeout(() => ((lingering = undefined), wanted() === undefined ? release('nothing runs') : void settle()), lingerMs).unref();
      return;
    }
    clearTimeout(lingering);
    lingering = undefined;
    if (how === 'never') return release('set so');
    const watched = how === 'mains' && platform !== 'win32';
    if (watched && (power === undefined || Date.now() - power.at >= everyMs)) power = { at: Date.now(), on: mains() };
    const may = !watched || (await power!.on);
    // Looked at again meanwhile: that look decides.
    if (mine !== turn || closed) return;
    if (!may) release('on battery');
    else if (child !== undefined && platform === 'win32' && its !== how) {
      release('set anew');
      hold(how);
    } else if (child === undefined && !refused) hold(how);
    if (watched) looking = setTimeout(() => void settle(), Math.max(0, power!.at + everyMs - Date.now())).unref();
  };

  let soon: NodeJS.Immediate | undefined;
  return {
    // After what is happening now has happened, and once however many things did.
    look: () => void (soon ??= setImmediate(() => ((soon = undefined), void settle()))),
    get holds() {
      return child !== undefined;
    },
    close() {
      closed = true;
      clearTimeout(lingering);
      clearTimeout(looking);
      release('the service leaves');
    },
  };
}
