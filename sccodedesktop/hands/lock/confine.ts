/**
 * Shutting a process in: the operating system, not the program, stops it writing where it may not.
 * macOS uses Seatbelt, Linux bwrap; elsewhere nothing is shut in yet,
 * and that is said, never pretended.
 *
 * Whether it works on this machine is found out by trying, once, with a small table of the same shape: a write
 * inside goes through; outside, into a wall, and a read of an unreadable file are refused. A sandbox inside another
 * sandbox, a missing bwrap, a system with no backend, a profile the system does not accept: all end in "not shut in",
 * with the reason, and on Linux with what it would take.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { above as foldersAbove, entries, inside, real, type Places } from './places.ts';

export interface Confinement {
  readonly kind: 'seatbelt' | 'bwrap' | 'none';
  /** It was tried on this machine and held. */
  readonly working: boolean;
  /** It can take the network away, too (`Places.offline`). */
  readonly offline?: true;
  /** Why it is not working, when it is not. */
  readonly why?: string;
  /** What it would take on Linux: bwrap installed, or, it being there, an AppArmor profile that lets it: the system lets no other program make a user namespace of use. */
  readonly needs?: 'bwrap' | 'profile';
  /**
   * The command line that runs `argv` shut in to `places`; `argv` itself when nothing shuts it in. With `leaves`, what
   * `argv` leaves running goes on once it has ended, until whoever started it ends its group (`ending.ts`, `guard.ts`).
   */
  wrap(argv: readonly string[], places: Places, leaves?: boolean): string[];
}

/** A string as Seatbelt's profile language writes it. */
const quoted = (text: string): string => `"${text.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`;

/** What is not to be read, or never to be written, stays where it is; in a wall it does anyway. */
function held(places: Places): string[] {
  const kept = [...places.unreadable, ...(places.forbidden ?? [])].filter((path) => !places.walls.some((wall) => inside(path, wall)));
  if (kept.length === 0) return [];
  const above = new Set(kept.flatMap((path) => foldersAbove(path)));
  return [
    `(deny file-write-unlink ${[...above].map((folder) => `(literal ${quoted(folder)})`).join(' ')})`,
    ...kept.map((path) => `(deny file-write-unlink (require-all (subpath ${quoted(path)}) (require-not (regex #"/\\.sccode-[0-9a-f]+$"))))`),
  ];
}

const LISTS_WHAT_RUNS = ['/bin/ps', '/usr/bin/top'];

/**
 * The Seatbelt profile. Everything is allowed, then every file write denied; then the table's entries, least specific
 * first, each allowing or denying writes again, so the most specific one wins (later rules win in Seatbelt). Then the
 * folders above the home may not be renamed, nor those opened for once be taken away, the keys may not be read, nor what the person keeps from being read, or
 * written, be carried off to a name that may (but for the file the shut-in writer renames, `disk.ts`), the service may not be reached (connecting is
 * neither a read nor a write), and nothing is handed to a process outside the sandbox through AppleEvents or
 * LaunchServices (`open`, `osascript`). Paths must be real: Seatbelt sees
 * `/private/var/…`, never the `/var/…` link.
 */
export function seatbeltProfile(places: Places): string {
  const rules = entries(places).map((entry) => `(${entry.kind === 'wall' || entry.kind === 'kept' ? 'deny' : 'allow'} file-write* (subpath ${quoted(entry.path)}))`);
  return [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    '(allow file-write* (literal "/dev/null") (literal "/dev/tty") (literal "/dev/dtracehelper") (regex #"^/dev/fd/"))',
    // A program may open terminals of its own (another agent running commands, script, expect). The system marks the
    // ones a process shut in opened itself; anyone else's, the person's among them, stay closed to it.
    '(allow file-write* (literal "/dev/ptmx"))',
    '(allow file-write* (require-all (regex #"^/dev/ttys[0-9]+") (extension "com.apple.sandbox.pty")))',
    ...rules,
    ...(places.fixed.length === 0 ? [] : [`(deny file-write* ${places.fixed.map((folder) => `(literal ${quoted(folder)})`).join(' ')})`]),
    ...(places.stays === undefined ? [] : [`(deny file-write-unlink ${places.stays.map((folder) => `(literal ${quoted(folder)})`).join(' ')})`]),
    ...(places.unreadable.length === 0 ? [] : [`(deny file-read* ${places.unreadable.map((path) => `(subpath ${quoted(path)})`).join(' ')})`]),
    ...held(places),
    ...(places.offline === true ? ['(deny network*)'] : places.offline === 'here' ? ['(deny network* (remote ip))'] : []),
    ...places.closed.flatMap((path) => [`(deny network-outbound (literal ${quoted(path)}))`, `(deny file-write* (literal ${quoted(path)}))`]),
    '(deny appleevent-send)',
    '(deny mach-lookup (global-name "com.apple.coreservices.launchservicesd"))',
    // The system starts no program that runs as another user from inside. The two that list what runs are such, and
    // write nothing but what they print.
    ...LISTS_WHAT_RUNS.map((path) => `(allow process-exec (literal ${quoted(path)}) (with no-sandbox))`),
  ].join('\n');
}

/**
 * The bwrap arguments: the whole system read-only, devices and a list of processes of its own, and the table's entries
 * that exist, bound writable or read-only: least specific first, so the most specific one wins (a later mount covers an
 * earlier one, and all that is mounted in it), and one for each place, the later named (for `/dev` and `/proc` these
 * own ones: the system's, bound, has no device that can be opened, and lists the processes outside); then the keys and
 * the service's socket covered by an empty file, a hidden folder by an empty one (what is covered cannot be renamed
 * either, but a folder it is in can). Its own process and IPC namespaces, and the per-user runtime folder (the session bus, systemd's user
 * socket) hidden, so nothing is handed to a process outside.
 *
 * All of it ends with bwrap, unless what a command leaves running is to go on (`leaves`). The first process of the
 * namespace, bwrap's own, then stays in the command's process group until the last one has ended. It takes no notice of
 * being asked to end; ended (SIGKILL), it takes all of them with it, those that left the group too.
 */
export function bwrapArguments(places: Places, leaves = false, runtime = process.env['XDG_RUNTIME_DIR']): string[] {
  const mounts: (readonly [string, ...string[]])[] = [
    ['--ro-bind', '/', '/'],
    ...entries(places)
      .filter((entry) => existsSync(entry.path))
      .map((entry) => [entry.kind === 'wall' || entry.kind === 'kept' ? '--ro-bind' : '--bind', entry.path, entry.path] as const),
    ['--dev', '/dev'],
    ['--proc', '/proc'],
  ];
  const at = (mount: readonly string[]): string => mount.at(-1)!;
  return [
    ...[...new Map(mounts.map((mount) => [at(mount), mount])).values()].sort((a, b) => at(a).length - at(b).length).flat(),
    ...places.unreadable.filter((path) => existsSync(path)).flatMap((path) => (statSync(path).isDirectory() ? ['--tmpfs', path] : ['--ro-bind', '/dev/null', path])),
    ...places.closed.filter((path) => existsSync(path)).flatMap((path) => ['--ro-bind', '/dev/null', path]),
    ...(runtime !== undefined && runtime !== '' && existsSync(runtime) ? ['--tmpfs', runtime] : []),
    // A socket reached by its path is reached all the same: `here` needs no more.
    ...(places.offline === undefined ? [] : ['--unshare-net']),
    '--unshare-pid',
    '--unshare-ipc',
    ...(leaves ? [] : ['--die-with-parent']),
    '--',
  ];
}

const backends = {
  seatbelt: (argv: readonly string[], places: Places): string[] => ['/usr/bin/sandbox-exec', '-p', seatbeltProfile(places), ...argv],
  bwrap: (argv: readonly string[], places: Places, leaves?: boolean): string[] => ['bwrap', ...bwrapArguments(places, leaves), ...argv],
};

const none = (why: string, needs?: Confinement['needs']): Confinement => ({ kind: 'none', working: false, why, ...(needs === undefined ? {} : { needs }), wrap: (argv) => [...argv] });

/**
 * Whether only programs with an AppArmor profile that says so may make user namespaces of use (Ubuntu, from 24.04 on;
 * the later ones bring bwrap's). Where this may not be read, that it is there is known, and it is on unless turned off.
 */
function onlyProfiled(proc: string): boolean {
  const setting = join(proc, 'sys/kernel/apparmor_restrict_unprivileged_userns');
  try {
    return readFileSync(setting, 'utf8').trim() !== '0';
  } catch {
    return existsSync(setting);
  }
}

/** Tries the backend for this system once, and says whether it held. */
export function findConfinement(platform: NodeJS.Platform = process.platform, proc = '/proc'): Confinement {
  const kind = platform === 'darwin' ? 'seatbelt' : platform === 'linux' ? 'bwrap' : undefined;
  if (kind === undefined) return none(`sccode has no sandbox for ${platform === 'win32' ? 'Windows' : platform} yet`);
  if (kind === 'bwrap' && spawnSync('bwrap', ['--version']).status !== 0) return none('bwrap is not installed', 'bwrap');
  const wrap = backends[kind];
  const inside = real(mkdtempSync(join(tmpdir(), 'sccode-lock-in-')));
  const outside = real(mkdtempSync(join(tmpdir(), 'sccode-lock-out-')));
  try {
    // The trial's own table, shaped like a real one: work with a wall inside it, and a key inside the wall.
    const wall = join(inside, 'wall');
    const key = join(wall, 'key');
    mkdirSync(wall);
    writeFileSync(key, 'secret');
    const places: Places = { writable: [inside], scratch: [], walls: [wall], fixed: [], unreadable: [key], closed: [] };
    const script = `echo in > "${inside}/a"; echo out > "${outside}/b"; echo forged > "${wall}/c"; cat "${key}" > "${inside}/d"`;
    const tried = (table: Places): ReturnType<typeof spawnSync> => {
      const argv = wrap(['/bin/sh', '-c', script], table);
      return spawnSync(argv[0]!, argv.slice(1), { encoding: 'utf8', timeout: 10_000 });
    };
    // Without the network too, which some systems do not let it take away; then once more with it.
    let ran = tried({ ...places, offline: true });
    const offline = existsSync(join(inside, 'a'));
    if (!offline) ran = tried(places);
    const leaked = existsSync(join(outside, 'b'))
      ? 'a write outside'
      : existsSync(join(wall, 'c'))
        ? 'a write into a wall'
        : existsSync(join(inside, 'd')) && readFileSync(join(inside, 'd'), 'utf8').includes('secret')
          ? 'a read of a hidden file'
          : undefined;
    if (existsSync(join(inside, 'a')) && leaked === undefined) return { kind, working: true, ...(offline ? { offline } : {}), wrap };
    const said = `${String(ran.stderr ?? '')}${ran.error?.message ?? ''}`.trim().split('\n')[0] ?? '';
    if (leaked !== undefined) return none(`${kind} let ${leaked} through`);
    return none(`${kind} could not start${said === '' ? '' : `: ${said}`}`, kind === 'bwrap' && onlyProfiled(proc) ? 'profile' : undefined);
  } finally {
    rmSync(inside, { recursive: true, force: true });
    rmSync(outside, { recursive: true, force: true });
  }
}
