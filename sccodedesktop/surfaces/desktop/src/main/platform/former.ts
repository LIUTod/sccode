/**
 * The app before this one (SC CODE, up to 0.22), which this version replaces: its own update puts this app where it
 * was. Two things of it are left to see to, at the start and only in a packed app:
 *
 * - macOS: its update keeps the folder's name, so this app starts as "SC Code.app". It takes its own name and opens
 * again, before there is a window.
 * - its service: started at login by the system and restarted by it, it ran the program that is gone now. What the
 * system still has of it is taken away, and one that still runs is told to end (it hands its work over as it leaves).
 * Only a service whose program is no longer there: one set up by the command line runs its own and is left alone.
 * Nothing in the old home is changed; its sessions, notes and settings are brought in when the person asks.
 */

import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { join, posix } from 'node:path';

import { programAt } from '@sccode/session/gitlook';

const OWN = 'sccode.app';
const FORMER_NAMES = ['sc code.app', 'scream.app'];

/** Where this app belongs, when it runs under the name of the one before; undefined when it does not, or cannot be moved. */
export function ownPlace(exe: string, { may, there = existsSync }: { readonly may: (path: string) => boolean; readonly there?: (path: string) => boolean }): { readonly from: string; readonly to: string } | undefined {
  const from = /^(.*\.app)\/Contents\/MacOS\/[^/]+$/.exec(exe)?.[1];
  if (from === undefined || !FORMER_NAMES.includes(posix.basename(from).toLowerCase())) return undefined;
  if (from.startsWith('/Volumes/') || from.includes('/AppTranslocation/')) return undefined;
  const beside = posix.dirname(from);
  const to = posix.join(beside, OWN);
  return there(to) || !may(beside) || !may(from) ? undefined : { from, to };
}

/** Given to an app that could not take its own name: it is not tried again at this start. */
export const AS_IT_IS = '--sccode-as-it-is';
/** $1 the process to wait for, $2 the app, $3 its place, $4 how it is opened. Not moved: opened where it is. */
const MOVE = `
n=0
while kill -0 "$1" 2>/dev/null; do
  n=$((n + 1)); [ "$n" -gt 300 ] && exit 1
  sleep 0.1
done
if mv "$2" "$3"; then "$4" "$3"; else "$4" "$2" --args ${AS_IT_IS}; fi
`;
export const moveCommand = (pid: number, { from, to }: { readonly from: string; readonly to: string }, opener = '/usr/bin/open'): { readonly command: string; readonly args: readonly string[] } => ({
  command: '/bin/sh',
  args: ['-c', MOVE, 'sccode-name', String(pid), from, to, opener],
});

// ---------- its service

export type Run = (command: string, args: readonly string[]) => Promise<string>;
const run: Run = (command, args) => new Promise((done, failed) => execFile(programAt(command), args, { encoding: 'utf8', timeout: 20_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }, (error, out) => (error === null ? done(out) : failed(error))));

export interface FormerPlace {
  readonly platform: NodeJS.Platform;
  /** The old home (`~/.scream-code`). */
  readonly home: string;
  /** macOS: the person's LaunchAgents; Linux: systemd's units of theirs. */
  readonly agents: string;
  readonly uid: number;
  readonly run: Run;
  readonly there: (path: string) => boolean;
  readonly end: (pid: number) => void;
}

/** The program the old service's launcher runs: the first quoted word of its last command. */
export function programOf(launcher: string): string | undefined {
  for (const line of launcher.split(/\r?\n/)) {
    const quoted = /^exec '((?:[^']|'\\'')*)'/.exec(line)?.[1]?.replaceAll(`'\\''`, "'") ?? /^"([^"]+)" /.exec(line)?.[1];
    if (quoted !== undefined) return quoted;
  }
  return undefined;
}

/** The program was the old app's, by where such an app is; not a Node the command line runs on. */
const oldApps = (program: string): boolean => /\/(?:SC CODE|Scream)\.app\/Contents\//i.test(program) || /[\\/](?:SC CODE|Scream)[\\/](?:SC CODE|Scream)(?:\.exe)?$/i.test(program);

/** Running services of the old app whose program is gone: `ps`, each line a process and its command. */
export function leftRunning(listed: string, there: (path: string) => boolean): number[] {
  return listed.split('\n').flatMap((line) => {
    const found = /^\s*(\d+)\s+(\/.*?\/(?:SC CODE|Scream)(?:\.app\/Contents\/(?:MacOS\/[^/]+?|Frameworks\/[^/]+\.app\/Contents\/MacOS\/[^/]+?)|\/scream)) (\/.*\/main\.mjs) host\b/i.exec(line);
    return found === null || there(found[2]!) ? [] : [Number(found[1])];
  });
}

/** Takes away what the system still has of the old app's service. What was done, for the log; empty when there is nothing. */
export async function endFormerService(place: FormerPlace): Promise<string[]> {
  const { platform, home, there } = place;
  const windows = platform === 'win32';
  const done: string[] = [];
  const tried = async (command: string, args: readonly string[]): Promise<boolean> =>
    place.run(command, args).then(
      () => true,
      () => false,
    );
  const launcher = join(home, 'bin', windows ? 'scream-host.cmd' : 'scream-host.sh');
  if (existsSync(launcher)) {
    const program = programOf(readFileSync(launcher, 'utf8'));
    if (program !== undefined && oldApps(program) && !there(program)) {
      const key = createHash('sha256').update(realpathSync.native(home)).digest('hex').slice(0, 10);
      if (platform === 'darwin') {
        const name = `dev.scream-code.host.${key}`;
        const file = join(place.agents, `${name}.plist`);
        if (existsSync(file)) {
          await tried('/bin/launchctl', ['bootout', `gui/${String(place.uid)}/${name}`]);
          rmSync(file, { force: true });
          done.push(name);
        }
      } else if (windows) {
        const name = `ScreamHost-${key}`;
        if (await tried('schtasks', ['/Query', '/TN', name])) {
          await tried('schtasks', ['/End', '/TN', name]);
          if (await tried('schtasks', ['/Delete', '/TN', name, '/F'])) done.push(name);
        }
      } else {
        const name = `scream-host-${key}.service`;
        const file = join(place.agents, name);
        if (existsSync(file)) {
          await tried('systemctl', ['--user', 'disable', '--now', name]);
          rmSync(file, { force: true });
          await tried('systemctl', ['--user', 'daemon-reload']);
          done.push(name);
        }
      }
    }
  }
  // Started by the app rather than by the system. On Windows the installer stopped what ran from the app's folder.
  if (!windows) {
    for (const pid of leftRunning(await place.run('ps', ['-axo', 'pid=,command=']).catch(() => ''), there)) {
      place.end(pid);
      done.push(`process ${String(pid)}`);
    }
  }
  return done;
}

export const formerPlace = (env: NodeJS.ProcessEnv = process.env): FormerPlace => ({
  platform: process.platform,
  home: env['SCREAM_CODE_HOME'] ?? join(homedir(), '.scream-code'),
  agents: process.platform === 'darwin' ? join(homedir(), 'Library', 'LaunchAgents') : join(env['XDG_CONFIG_HOME'] ?? join(homedir(), '.config'), 'systemd', 'user'),
  uid: process.platform === 'win32' ? 0 : userInfo().uid,
  run,
  there: existsSync,
  end: (pid) => {
    try {
      process.kill(pid, 'SIGTERM');
    } catch {
      // Gone meanwhile.
    }
  },
});
