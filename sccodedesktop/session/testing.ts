/** For tests: a zip written by hand, whatever is asked of it (the wrong things too); a repository that names programs everywhere it can; a POSIX shell on every system; a program of any name; waiting for something to come to be; a session that was. */

import { execFileSync } from 'node:child_process';
import { appendFileSync, chmodSync, copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { crc32, deflateRawSync } from 'node:zlib';

import { defaultShell } from '@sccode/hands';
import { writeLine, type Fact } from '@sccode/home/format';
import { sessionFolder, type Home } from '@sccode/home/store';

import { patience } from '../limits.ts';

import type { ServersForSessions } from './servers.ts';
import { openSnapshots, type Snapshots } from './snapshot.ts';

/** `sh`, whatever the person's own shell is; on Windows the one sccode itself finds there (the bash that comes with git). */
export const posixShell = defaultShell(process.platform, { ...process.env, SHELL: '/bin/sh' });

export { until } from '../limits.ts';

/** How long at most something may take that needs several turns, or a program that starts and ends. */
export const LONG_MS = patience(25_000, 10_000);

/**
 * A session that was: written down in one go when it is closed. What a session at work writes is on the disk line by
 * line (`openWriter`); of the hundreds of lines of a past that is only looked back at, that would be most of the time a
 * test takes, on a busy Windows computer more than it has. Opened again it goes on, without `first`, as a session does.
 */
export function pastSession(home: Home, id: string, first: Fact): { readonly append: (fact: Fact) => void; readonly close: () => void } {
  const facts = [first];
  return {
    append: (fact) => void facts.push(fact),
    close: () => {
      const folder = sessionFolder(home, id);
      mkdirSync(folder.files, { recursive: true });
      appendFileSync(folder.records, facts.slice(existsSync(folder.records) ? 1 : 0).map(writeLine).join(''));
    },
  };
}

/**
 * A home copied as it is on the disk at this moment, as a crash leaves it. Without the stores git may be writing into
 * just now: a file of its own gone between two looks ends the copy halfway, on Windows before the sessions. Nor the
 * sockets of what runs.
 */
export const asCrashed = (home: string, to: string): void => cpSync(home, to, { recursive: true, filter: (path) => !/^(history|derived|run)$|[\\/]snapshots$/.test(relative(home, path)) });

/** A turn goes on without the first snapshot after a while, and its undo then knows of no command: these are waited for, however busy the computer is. */
export const waitedFor = (root: string, project: string): Snapshots => openSnapshots(join(root, 'snapshots'), project, { firstMs: 60_000, waitMs: 60_000 });

/** As git writes a path in its settings, on Windows too. */
export const slashes = (path: string): string => path.split(sep).join('/');

/**
 * A PATH's folders with git and nothing else of the computer's: where the host's own tool is installed beside git, it
 * would stand in for the one a test made or took away. `root`: where the folder for it is made.
 */
export function gitFolders(root: string): readonly string[] {
  if (process.platform === 'win32') return [dirname(execFileSync('where.exe', ['git.exe'], { encoding: 'utf8' }).split(/\r?\n/)[0]!)];
  const only = join(root, 'only-git');
  if (!existsSync(only)) {
    mkdirSync(only);
    symlinkSync(execFileSync('/bin/sh', ['-c', 'command -v git'], { encoding: 'utf8' }).trim(), join(only, 'git'));
  }
  return [only];
}

/**
 * A program called `name`, in the folder `bin`: Node under that name, which does `script` before it looks for a program
 * of its own (Windows starts no script by its name). `script`: CommonJS beside `bin`, with the words it was given in
 * `said`; it has to end the process. Gives the program, and what the environment of whoever starts it needs.
 */
export function programOf(bin: string, name: string, script: string): { readonly path: string; readonly env: { readonly NODE_OPTIONS: string } } {
  const windows = process.platform === 'win32';
  const path = join(bin, windows ? `${name}.exe` : name);
  if (windows) copyFileSync(process.execPath, path);
  else symlinkSync(process.execPath, path);
  const file = join(dirname(bin), `${name}.cjs`);
  // Node has made a whole path of the first word.
  writeFileSync(file, `const said = process.argv.slice(1).map((word, at) => (at === 0 ? require('node:path').basename(word) : word));\n${script}`);
  return { path, env: { NODE_OPTIONS: `--require "${slashes(file)}"` } };
}

export interface ZipEntry {
  readonly path: string | Buffer;
  readonly data: string | Buffer;
  /** Unix mode, for a program or a link. */
  readonly mode?: number;
  readonly stored?: boolean;
  /** The size it claims, when not its own. */
  readonly says?: number;
}

export function zipOf(entries: readonly ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let at = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.path);
    const data = Buffer.from(entry.data);
    const body = entry.stored === true ? data : deflateRawSync(data);
    // A name given as text is UTF-8 and says so; one given as bytes does not.
    const flags = typeof entry.path === 'string' ? 0x800 : 0;
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(20, 4);
    head.writeUInt16LE(flags, 6);
    head.writeUInt16LE(entry.stored === true ? 0 : 8, 8);
    head.writeUInt32LE(crc32(data), 14);
    head.writeUInt32LE(body.length, 18);
    head.writeUInt32LE(entry.says ?? data.length, 22);
    head.writeUInt16LE(name.length, 26);
    const listed = Buffer.alloc(46);
    listed.writeUInt32LE(0x02014b50, 0);
    listed.writeUInt16LE((3 << 8) | 20, 4);
    listed.writeUInt16LE(20, 6);
    listed.writeUInt16LE(flags, 8);
    listed.writeUInt16LE(entry.stored === true ? 0 : 8, 10);
    listed.writeUInt32LE(crc32(data), 16);
    listed.writeUInt32LE(body.length, 20);
    listed.writeUInt32LE(entry.says ?? data.length, 24);
    listed.writeUInt16LE(name.length, 28);
    listed.writeUInt32LE(((entry.mode ?? 0o100644) << 16) >>> 0, 38);
    listed.writeUInt32LE(at, 42);
    parts.push(head, name, body);
    directory.push(listed, name);
    at += head.length + name.length + body.length;
  }
  const list = Buffer.concat(directory);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(list.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, list, end]);
}

/**
 * Has the repository in `project` name a program wherever git looks for one, in its settings, its hooks and those of
 * the repository `sub/` inside it when there is one; each leaves its name in `outside`. The files `*.txt` go through a
 * filter. `ran` gives those that ran since it was last asked. Of the settings, only those in `only`, when given.
 */
export function trapped(project: string, outside: string, git: (...args: string[]) => string, only?: RegExp): { readonly ran: () => string[] } {
  mkdirSync(outside, { recursive: true });
  const programs = join(project, '.git', 'traps');
  mkdirSync(programs, { recursive: true });
  const trap = (name: string): string => {
    const file = join(programs, name);
    writeFileSync(file, `#!/bin/sh\ntouch '${outside}/${name}'\n${name.includes('filter') || name === 'textconv' ? 'cat' : name.startsWith('fsmonitor') ? 'exit 1' : 'exit 0'}\n`);
    chmodSync(file, 0o755);
    return `'${file}'`;
  };
  const set = (key: string, name: string, ...at: string[]): void => void ((only?.test(key) ?? true) && git(...at, 'config', key, trap(name)));
  for (const [key, name] of [
    ['filter.x.clean', 'filter-clean'],
    ['filter.x.smudge', 'filter-smudge'],
    ['diff.external', 'diff-external'],
    ['diff.x.textconv', 'textconv'],
    ['core.fsmonitor', 'fsmonitor'],
    ['core.sshCommand', 'ssh'],
    ['core.pager', 'pager'],
    ['core.editor', 'editor'],
    ['core.alternateRefsCommand', 'alternates'],
    ['credential.helper', 'credential'],
    ['gpg.program', 'gpg'],
  ] as const)
    set(key, name);
  if (only === undefined) git('config', 'log.showSignature', 'true');
  writeFileSync(join(project, '.git', 'info', 'attributes'), '*.txt filter=x diff=x\n');
  if (only === undefined)
    for (const name of ['pre-commit', 'commit-msg', 'post-commit', 'pre-push', 'post-checkout', 'post-merge', 'reference-transaction', 'post-index-change']) {
      trap(`hook-${name}`);
      writeFileSync(join(project, '.git', 'hooks', name), `#!/bin/sh\nexec '${join(programs, `hook-${name}`)}'\n`);
      chmodSync(join(project, '.git', 'hooks', name), 0o755);
    }
  const sub = join(project, 'sub');
  if (existsSync(join(sub, '.git'))) {
    set('core.fsmonitor', 'fsmonitor-sub', '-C', sub);
    set('filter.of-sub.clean', 'sub-filter', '-C', sub);
    writeFileSync(join(sub, '.git', 'info', 'attributes'), '* filter=of-sub\n');
  }
  const ran = (): string[] => {
    const names = readdirSync(outside).sort();
    for (const name of names) rmSync(join(outside, name));
    return names;
  };
  ran();
  return { ran };
}

/** What a seed said of itself in the versions 1.0.0 to 1.0.5, as they gave it. */
export const FORMER = `<!--
種子：你的 sccode 怎麼做事、怎麼說話。
它一開始幾乎是空的，從你的糾正裡長出來。你隨時可以改，改了下一次就生效；
Agent 想改它，要先試用。每一次改動都記在變更史裡，都能退回。

The seed: how your sccode works and speaks. It starts nearly empty and grows from your corrections.
Edit it any time; the agent's own changes go on trial first, and every change can be taken back.
(Text inside these comment marks is for you; the agent does not see it.)
-->
`;

/** The servers of a person who has none: every session is given them. */
export const noServers: ServersForSessions = {
  all: () => [],
  keys: () => [],
  wayFor: () => ({ way: () => undefined, changed: () => undefined, close: () => undefined }),
  machine: ({ server }) => {
    throw new Error(`there is no server ${server}`);
  },
  itself: ({ server }) => [server],
  stand: () => [],
  meant: () => ({ not: 'address' }),
  enter: async () => ({ why: 'there is none' }),
};
