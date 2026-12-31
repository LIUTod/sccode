/**
 * How a command reaches the person's servers: `ssh web-1 …`, `scp`, `sftp`, and what uses them (`rsync`, git). In a
 * folder that comes first on PATH they are the system's own programs with sccode's settings (`config.ts`): the same
 * names in a script, in Python and in a terminal, and a way through the connection that is open.
 */

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, join, win32 } from 'node:path';

import { asBash } from '../gitbash.ts';
import type { Environment } from '../shell.ts';

export interface Way {
  /** The folder. */
  readonly bin: string;
  /** The same for PowerShell, as functions: a program started by way of `cmd` is given its arguments changed. */
  readonly functions: string;
}

/** A program with what comes before the settings, when something else stands for it. */
export interface Program {
  readonly program: string;
  readonly first?: readonly string[];
}

const single = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`;
const psSingle = (text: string): string => `'${text.replaceAll("'", "''")}'`;

/**
 * A command file of Windows. cmd reads it in the system's code page and not in UTF-8: a path with other letters in it
 * (the person's name in `C:\Users`) is named from the file's own folder, which cmd knows without reading it. Started by
 * a quoted name it has that folder wrong, except inside a `call`. `set`: what the program is to have in its environment.
 */
export function commandFile(words: readonly string[], bin: string, set: Readonly<Record<string, string>> = {}): string {
  const readAlike = (text: string): boolean => /^[\x20-\x7e]*$/.test(text);
  const named = words.map((word) => {
    const way = win32.relative(bin, word);
    return readAlike(word) || win32.isAbsolute(way) || !readAlike(way) ? word.replaceAll('%', '%%') : `%here%${way.replaceAll('%', '%%')}`;
  });
  const lines = [...Object.entries(set).map(([name, value]) => `@set ${name}=${value}`), `@${named.map((word) => `"${word}"`).join(' ')} %*`];
  const all = named.some((word) => word.startsWith('%here%')) ? ['@setlocal', '@call :here', ...lines, '@exit /b %errorlevel%', ':here', '@set "here=%~dp0"', '@exit /b'] : lines;
  return all.map((line) => `${line}\r\n`).join('');
}

export function wayTo(folder: string, config: string, programs: Readonly<Record<string, Program>>): Way {
  const bin = join(folder, 'bin');
  mkdirSync(bin, { recursive: true, mode: 0o700 });
  // It is Git's bash that runs these on Windows: what looks like a path on the server stays as it is written.
  const asGiven = process.platform === 'win32' ? "export MSYS_NO_PATHCONV=1 MSYS2_ARG_CONV_EXCL='*'\n" : '';
  const functions: string[] = [];
  for (const [name, { program, first = [] }] of Object.entries(programs)) {
    const words = [program, ...first, '-F', config];
    writeFileSync(join(bin, name), `#!/bin/sh\n${asGiven}exec ${words.map(single).join(' ')} "$@"\n`);
    chmodSync(join(bin, name), 0o700);
    if (process.platform !== 'win32') continue;
    writeFileSync(join(bin, `${name}.cmd`), commandFile(words, bin));
    const call = `& ${words.map(psSingle).join(' ')} @args`;
    functions.push(`function ${name} { if ($MyInvocation.ExpectingInput) { $input | ${call} } else { ${call} } }`);
  }
  return { bin, functions: functions.join('; ') };
}

/**
 * What a shell is given before a command so that this folder is still first on PATH by then; empty for one that begins
 * with PATH as it was started with (`ahead`). zsh and fish read the person's start-up files first, which may put
 * another `ssh` before it; the `bash.exe` of Git puts its own programs first at each start, an `ssh` among them.
 */
export function firstIn(shell: string, { bin }: Way): string {
  if (/(?:^|\/)zsh$/.test(shell)) return `PATH=${single(bin)}:$PATH; `;
  if (/(?:^|[\\/])(?:ba)?sh\.exe$/i.test(shell)) return `PATH=${single(asBash(bin))}:$PATH; `;
  if (/(?:^|\/)fish$/.test(shell)) return `set -gx PATH '${bin.replace(/[\\']/g, '\\$&')}' $PATH; `;
  return '';
}

/** An environment in which a folder comes first on PATH. Windows spells it Path, and treats names without case: the one already there is the one to change. */
export function ahead(env: Environment, folder: string): Record<string, string | undefined> {
  const key = Object.keys(env).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  const path = env[key] ?? '';
  return { ...env, [key]: path === '' ? folder : `${folder}${delimiter}${path}` };
}
