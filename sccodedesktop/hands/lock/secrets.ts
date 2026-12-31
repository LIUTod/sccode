/**
 * Files that by custom hold keys: a project's `.env`, private keys, what command-line tools keep to sign in with.
 * Reading any file is free, but these are the person's to hand over, since what is read goes to the model service: the
 * lock asks first (`lock.ts`). They are known by name and folder, and a command by the files it names, so this is a
 * rule and not a wall: a program that opens one by itself is not noticed.
 */

import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, posix, resolve } from 'node:path';

import { asWindows } from '../gitbash.ts';
import { real } from './places.ts';
import { commandsIn, type Command, type Dialect, type Word } from './reading.ts';

/** By the name of the file alone. */
const NAMES = /^(?:\.env(?:\..+)?|(?:id_(?:rsa|dsa|ecdsa|ed25519)(?:_sk)?)(?:[-_.].*)?|credentials(?:\.json)?|[._]netrc|\.git-credentials|\.pgpass|\.pypirc|.+\.(?:p12|pfx|ppk)|(?:.*[-_.])?(?:private|priv|secret)[-_.]?key(?:[-_.].*)?\.pem)$/;
/** Names like those that hold none: an example, the public half. */
const NOT_NAMES = /^\.env\.(?:example|sample|template|dist|defaults|schema)$|\.pub$/;
/** By where it is. */
const PLACES = /\/(?:\.ssh\/(?!(?:config|known_hosts|authorized_keys|environment)(?:\.|$)|[^/]*\.pub$)[^/]+|\.aws\/sso\/cache\/[^/]+|\.kube\/config|\.docker\/config\.json|\.config\/gh\/hosts\.yml|\.config\/gcloud\/(?:.*credentials.*|access_tokens\.db)|\.azure\/(?:accesstokens\.json|msal_token_cache.*)|\.gnupg\/private-keys-v1\.d\/.+|\.terraform\.d\/credentials\.tfrc\.json)$/;

/** Whether a file is one that holds keys, by its path. */
export function holdsKeys(path: string): boolean {
  const whole = path.replaceAll('\\', '/').toLowerCase();
  const name = whole.slice(whole.lastIndexOf('/') + 1);
  return (NAMES.test(name) && !NOT_NAMES.test(name)) || PLACES.test(whole);
}

/** Whether a path is a file that holds keys, by its own name or by that of what it leads to. */
export const holding = (path: string): boolean => holdsKeys(path) || holdsKeys(real(path));

/** Folders with nothing of the person's own in them. */
const NOT_THEIRS: ReadonlySet<string> = new Set(['node_modules', '.git', '.venv', 'venv', '__pycache__']);
/** How many files and folders are looked through for them. */
const LOOKED_THROUGH = 30_000;

/** The files that hold keys in a folder and the folders in it, by their real paths; undefined when there is too much there to look through. */
export async function keysUnder(folder: string, most = LOOKED_THROUGH): Promise<readonly string[] | undefined> {
  const found = new Set<string>();
  let left = most;
  let level = [folder];
  while (level.length > 0) {
    const next: string[] = [];
    // Some at a time: each open folder is a file handle.
    for (let at = 0; at < level.length; at += 32) {
      const read = await Promise.all(level.slice(at, at + 32).map(async (one) => ({ one, entries: await readdir(one, { withFileTypes: true }).catch(() => []) })));
      for (const { one, entries } of read) {
        left -= entries.length;
        if (left < 0) return undefined;
        for (const entry of entries) {
          const path = join(one, entry.name);
          if (entry.isDirectory()) {
            if (!NOT_THEIRS.has(entry.name)) next.push(path);
          } else if (holdsKeys(path)) found.add(real(path));
          else if (entry.isSymbolicLink()) {
            const to = real(path);
            if (holdsKeys(to)) found.add(to);
          }
        }
      }
    }
    level = next;
  }
  return [...found];
}

export interface KeysNamed {
  /** The file, by its real path. */
  readonly path: string;
  readonly start: number;
  readonly end: number;
}

/** Programs that print what is in the files they are given; and how many words come before the files (a pattern, a program). */
export const PRINTS: Readonly<Record<string, number>> = {
  cat: 0, head: 0, tail: 0, less: 0, more: 0, bat: 0, nl: 0, tac: 0, rev: 0, cut: 0, sort: 0, uniq: 0, paste: 0, fold: 0, column: 0, strings: 0, xxd: 0, od: 0, hexdump: 0, base64: 0, diff: 0, cmp: 0, comm: 0,
  grep: 1, egrep: 1, fgrep: 1, rg: 1, ag: 1, sed: 1, awk: 1, gawk: 1, mawk: 1, jq: 1, yq: 1,
};
/** Files that hold keys on a server, and that no one can read or has here: the passwords of its accounts and its database, the private keys of its sites, and what each program was started with. */
export const THEIR_KEYS = /(?:^|\/)(?:g?shadow-?|\.my\.cnf)$|^\/etc\/(?:mysql\/debian\.cnf|ssl\/private\/[^/]+)$|^\/proc\/.*\/environ$/;
/** What of git prints what is in a file, now or as it was. */
const GIT_PRINTS: ReadonlySet<string> = new Set(['show', 'diff', 'log', 'blame', 'cat-file', 'grep']);

/** Where a word leads, from `cwd`; undefined when only the shell knows. */
export function pathOf(word: Pick<Word, 'text' | 'open' | 'tilde'>, cwd: string, user = homedir(), there = false): string | undefined {
  if (word.open) return undefined;
  if (there) return !word.tilde ? posix.resolve(cwd, word.text) : word.text === '~' || word.text.startsWith('~/') ? posix.join(user, word.text.slice(1)) : undefined;
  // On Windows a POSIX line is Git's bash's, which writes drives its own way.
  if (!word.tilde) return resolve(cwd, asWindows(word.text));
  return word.text === '~' || word.text.startsWith('~/') ? join(user, word.text.slice(1)) : undefined;
}

/** The files holding keys that a command line would print by naming them; found where it can be told, and none where it cannot. `there`: it runs on a server, where nothing is looked up. */
export function keysNamed(line: string, shell: { readonly cwd: string; readonly dialect?: Dialect | undefined; readonly user?: string; readonly there?: true }): readonly KeysNamed[] {
  // Most lines name none: seen before anything is read.
  const commands = commandsIn(line, shell.dialect) ?? [];
  const found: KeysNamed[] = [];
  let cwd = shell.cwd;
  const look = (word: Pick<Word, 'text' | 'open' | 'tilde' | 'start' | 'end'>, now: boolean): void => {
    const path = pathOf(word, cwd, shell.user, shell.there);
    if (path === undefined || (now && shell.there !== true && !existsSync(path))) return;
    const itself = shell.there === true ? path : real(path);
    // Which files a pattern takes is not looked up there: `.env*` is taken to be one.
    if (holdsKeys(path) || holdsKeys(itself) || (shell.there === true && [path, path.replace(/[*?[\]]/g, '')].some((one) => holdsKeys(one) || THEIR_KEYS.test(one)))) found.push({ path: itself, start: word.start, end: word.end });
  };
  for (const command of commands) {
    const program = nameOf(command);
    if (program === 'cd' && command.words.length === 2 && command.within.length === 0) cwd = pathOf(command.words[1]!, cwd, shell.user, shell.there) ?? cwd;
    const given = command.words.slice(1).filter(({ text, bare }) => !(bare && text.startsWith('-')));
    if (program === 'git') {
      const at = given.findIndex(({ text }) => GIT_PRINTS.has(text));
      // `HEAD:web/.env` is the file as it was; it need not be there now.
      if (at >= 0) for (const word of given.slice(at + 1)) look({ ...word, text: word.text.slice(word.text.lastIndexOf(':') + 1) }, !word.text.includes(':'));
    } else if (Object.hasOwn(PRINTS, program)) {
      const said = command.words.some(({ text, bare }) => bare && /^-(?:e|f|-regexp|-expression|-file)$/.test(text));
      for (const word of given.slice(said ? 0 : PRINTS[program])) look(word, true);
    }
  }
  // What a program is given on its input.
  for (const one of line.matchAll(/(?<![<&])<(?![<(&])[ \t]*(?:'([^'\n]+)'|"([^"$`\n]+)"|([^\s;&|<>()'"$`]+))/g)) {
    const text = one[1] ?? one[2] ?? one[3]!;
    look({ text, open: false, tilde: text.startsWith('~'), start: one.index, end: one.index + one[0].length }, true);
  }
  return found.sort((a, b) => a.start - b.start);
}

/** The program of a command, without its folder and ending. */
export const nameOf = ({ words }: Command): string => (words[0]!.text.split(/[\\/]/).at(-1) ?? '').replace(/\.exe$/i, '').toLowerCase();
