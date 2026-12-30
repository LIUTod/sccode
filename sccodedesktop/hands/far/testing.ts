/**
 * For trying what is done with the files and commands of a server without one. It stands on this computer's own disk,
 * under a folder that is told as the server's root: files go by the ssh service's own program for them, commands by a
 * shell of this computer, both started as ssh would start them. No ssh, no connection.
 */

import { spawnSync } from 'node:child_process';
import { accessSync, constants, existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { placeFar, type FarPlace, type Home } from '@sccode/home/store';

import { FILE_SERVICE } from '../servers/testing.ts';
import { farMachine, type FarMachine } from './machine.ts';

/** Whether such a server can be made up here. */
export const canBeFar = process.platform !== 'win32' && FILE_SERVICE !== undefined;

export interface MadeUpMachine {
  readonly machine: FarMachine;
  /** The project's folder there, and the account's own. */
  readonly folder: string;
  readonly user: string;
  /** What ssh was started with, each once. */
  readonly started: string[];
  /** From now on it cannot be reached, for this reason; undefined: it can again. */
  down(why: string | undefined): void;
  /** Every connection there is ends at once. */
  cut(): void;
  /** What takes connections at its ports: a socket of this computer in place of each. */
  readonly ports: Map<number, string>;
}
/** Where its folders are made: not under `/tmp`, which on a server is free to be written in. Linux has its temporary files there. */
const apart = (): string => {
  if (process.platform !== 'linux') return tmpdir();
  try {
    accessSync('/dev/shm', constants.W_OK);
    return '/dev/shm';
  } catch {
    return tmpdir();
  }
};
/** An ssh with `-W`: joined to that socket, or refused. */
const JOINS = `const its = process.argv[1] === undefined ? undefined : require('net').connect(process.argv[1]);
if (its === undefined) { process.stderr.write('channel 0: open failed: connect failed: Connection refused\\nstdio forwarding failed\\n'); process.exitCode = 255; }
else { process.stdin.pipe(its); its.pipe(process.stdout); its.on('close', () => process.exit(0)); }`;

export function madeUpMachine(name = 'web-1', idle?: number): MadeUpMachine {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-farhost-')));
  const its = realpathSync.native(mkdtempSync(join(apart(), 'sccode-farplace-')));
  const [folder, user] = [join(its, 'srv', 'shop'), join(its, 'home', 'deploy')];
  for (const one of [folder, user]) mkdirSync(one, { recursive: true });
  const pids = join(root, 'pids');
  // What ssh leads to there: it notes its number, so that a connection can be broken from outside.
  const door = join(root, 'door');
  writeFileSync(door, `#!/bin/sh\necho $$ >> '${pids}'\nif [ "$1" = sftp ]; then exec '${FILE_SERVICE ?? ''}'; fi\nexec /bin/sh -c "$1"\n`, { mode: 0o700 });
  let why: string | undefined;
  const started: string[] = [];
  const ports = new Map<number, string>();
  const machine = farMachine(
    name,
    async (before, after) => {
      started.push([...before, name, ...after].join(' '));
      const env = { HOME: user, SHELL: '/bin/sh', PATH: process.env['PATH'], SSH_CONNECTION: '192.0.2.1 50000 192.0.2.9 22' };
      if (why !== undefined) return { argv: ['/bin/sh', '-c', `echo '${why}' >&2; exit 255`, 'ssh'], env, done: () => undefined };
      if (before[0] === '-W') return { argv: [process.execPath, '-e', JOINS, ...[ports.get(Number(before[1]!.replace(/^.*:/, ''))) ?? []].flat()], env, done: () => undefined };
      return { argv: [door, ...after], env, done: () => undefined };
    },
    idle,
  );
  return {
    machine,
    folder,
    user,
    started,
    ports,
    down: (reason) => void (why = reason),
    cut: () => void spawnSync('/bin/sh', ['-c', `for p in $(cat '${pids}' 2>/dev/null); do kill -9 $p; done; : > '${pids}'`], { stdio: 'ignore' }),
  };
}

/** The project on it, as the home knows it. */
export const madeUpPlace = (home: Home, { machine, folder }: MadeUpMachine): FarPlace => placeFar(home, { server: machine.name, added: '2026-12-30T10:00:00.000Z', to: 'deploy@192.0.2.9' }, folder);
