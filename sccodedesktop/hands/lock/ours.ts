/**
 * Where a command names something in sccode's own home. Where the system shuts commands in, the home is closed to them
 * and nothing here is asked; elsewhere a command could write the record, the settings and the keys like any other file,
 * so the person is asked first (`lock.ts`). It goes by what the line names, so it is a rule and not a wall: a program
 * that finds its own way there is not noticed.
 */

import { homedir } from 'node:os';
import { join, relative, sep } from 'node:path';

import { GOES } from './danger.ts';
import { looksOnly } from './looks.ts';
import { inside, readable, real, writeVerdict, type Places } from './places.ts';
import { commandsIn, programOf, startedIn, type Dialect, type Word } from './reading.ts';
import { pathOf } from './secrets.ts';

interface Named {
  readonly path: string;
  readonly start: number;
  readonly end: number;
}

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Between the parts of a path, as shells and programs write it; a quote may end or begin there. */
const STEP = String.raw`["']?[\\/]+["']?`;
/** The person's folder, as shells name it. */
const USER = String.raw`(?<![\w.~\\/-])~|\$\{?HOME\}?|%USERPROFILE%|\$\{?(?:env:)?USERPROFILE\}?`;
/** Where a file goes that a command's output is sent to. */
const INTO = />{1,2}[|&]?[ \t]*(?:'([^'\n]+)'|"([^"$`\n]+)"|([^\s;&|<>()'"$`]+))/g;

/** A whole path as it may be written: a drive also as Git's bash (`/c/…`) names it. */
const written = (path: string): string => {
  const [root = '', ...parts] = path.split(sep);
  const drive = /^([A-Za-z]):$/.exec(root)?.[1];
  return [drive === undefined ? escape(root) : `(?:${drive}:|/${drive}(?=/))`, ...parts.filter((part) => part !== '').map(escape)].join(STEP);
};

/** The places of the home named in a text, whichever language it is in: written whole, or from the person's folder. */
function inText(text: string, wall: string, user: string, code: boolean): readonly Named[] {
  const from = [user, real(user)].map((one) => ({ one, to: relative(one, wall) })).find(({ one }) => inside(wall, one));
  const forms = [written(wall), ...(from === undefined || from.to === '' ? [] : [`(?:${USER}|${written(user)})${STEP}${from.to.split(sep).map(escape).join(STEP)}`])];
  const name = wall.slice(wall.lastIndexOf(sep) + 1);
  // Code puts a path together from its parts (`home / ".sccode"`).
  if (code && name.startsWith('.')) forms.push(`(?<=["'])${escape(name)}(?=["'\\\\/])`);
  const all = new RegExp(`(?:${forms.join('|')})(?![\\w.-])((?:${STEP}[^\\s"'\`;|&<>()$,\\\\/]+)*)`, process.platform === 'linux' ? 'g' : 'gi');
  return [...text.matchAll(all)].map((one) => ({ path: join(wall, ...one[1]!.split(/["'\\/]+/)), start: one.index, end: one.index + one[0].length }));
}

/** The names that lead there from where the command stands, or where it goes on the way (`cd`). */
function inWords(line: string, shell: { readonly cwd: string; readonly dialect?: Dialect }, user: string): readonly Named[] {
  const named: Named[] = [];
  const stood = [shell.cwd];
  const look = (word: Pick<Word, 'text' | 'open' | 'tilde' | 'start' | 'end'>): void => {
    // An option may have the path in it (`--output=…`), and so may a variable set for the command.
    const value = /^[\w-]+=(.*)$/s.exec(word.text)?.[1];
    for (const text of value === undefined ? [word.text] : [word.text, value]) {
      for (const cwd of stood) {
        const path = text.includes('\0') ? undefined : pathOf({ text, open: word.open, tilde: word.tilde || (text === value && text.startsWith('~')) }, cwd, user);
        if (path !== undefined) named.push({ path, start: word.start, end: word.end });
      }
    }
  };
  for (const { words } of commandsIn(line, shell.dialect) ?? []) {
    words.forEach(look);
    const [first, ...more] = startedIn(words);
    const to = first !== undefined && GOES.test(programOf(first.text)) && more.length > 0 ? pathOf(more.at(-1)!, stood.at(-1)!, user) : undefined;
    if (to !== undefined) stood.push(to);
  }
  for (const one of line.matchAll(INTO)) {
    const text = one[1] ?? one[2] ?? one[3]!;
    look({ text, open: false, tilde: one[3]?.startsWith('~') === true, start: one.index, end: one.index + one[0].length });
  }
  return named;
}

/** A part of a path as a shell's pattern takes it. */
function taken(part: string): RegExp {
  const all = part.replace(/[.+^$()|\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.').replace(/\[!/g, '[^').replace(/\{([^{}]*)\}/g, (_, some: string) => `(?:${some.split(',').join('|')})`);
  try {
    return new RegExp(`^${all}$`, process.platform === 'linux' ? '' : 'i');
  } catch {
    // No pattern after all: the brackets are its own.
    return new RegExp(`^${escape(part)}$`, process.platform === 'linux' ? '' : 'i');
  }
}

/**
 * Whether a command names one of these places or something in it, by its path or by a pattern that takes it. Not one that
 * goes through a folder it is in: that is for the system to stop, or to be told by what came back.
 */
export function shutNamed(text: string, shell: { readonly cwd: string; readonly dialect?: Dialect } | undefined, shut: readonly string[], user = homedir()): boolean {
  if (shut.some((place) => inText(text, place, user, false).length > 0)) return true;
  const parts = shut.map((place) => place.split(sep));
  // In code a path is a string, and in a command that has code in it too.
  const strings = [...text.matchAll(/(["'])([^"'\n]*[\\/][^"'\n]*)\1/g)].flatMap(([, , one]) => pathOf({ text: one!, open: false, tilde: one!.startsWith('~') }, shell?.cwd ?? sep, user) ?? []);
  return [...strings, ...(shell === undefined ? [] : inWords(text, shell, user).map(({ path }) => path))].some((path) => {
    const named = real(path).split(sep);
    return parts.some((its) => named.length >= its.length && its.every((part, n) => taken(named[n]!).test(part)));
  });
}

/** What a line of PowerShell may begin with that only looks, and what may come after it (`|`): of the last, one finds text in what it is given. */
const PS_FIRST = /^(?:get-content|gc|cat|type|select-string|sls|get-childitem|gci|ls|dir|get-item|gi|test-path|resolve-path)$/i;
const PS_LISTS = /^(?:get-childitem|gci|ls|dir|get-item|gi|resolve-path)$/i;
const PS_AFTER = /^(?:select-object|select|measure-object|measure|sort-object|sort|out-string|convertfrom-json|select-string|sls)$/i;
const PS_FINDS = /^(?:select-string|sls)$/i;
/** PowerShell that only looks at what it names: nothing in it is worked out, run or written, no pattern stands for files, and none listed are read. */
function psLooks(text: string): boolean {
  const bare = text.trim().replace(/\$(?:env:\w+|HOME)\b/gi, '').replace(/'[^'*?[]*'|"[^"$`*?[]*"/g, "''");
  if (/[$(){}[\];<>&@`*?%\n\r]/.test(bare)) return false;
  const commands = bare.split('|').map((one) => one.trim().split(/\s+/)[0]!);
  return PS_FIRST.test(commands[0]!) && commands.slice(1).every((one) => PS_AFTER.test(one) && !(PS_FINDS.test(one) && PS_LISTS.test(commands[0]!)));
}

/**
 * Where a command names a path in the home that no tool writes to; none for a command that only looks, at what the read
 * hand would give too. `shell`: absent for code of another kind (Python).
 */
export function homeNamed(text: string, shell: { readonly cwd: string; readonly dialect?: Dialect } | undefined, places: Places, user = homedir()): readonly { readonly start: number; readonly end: number }[] {
  const found = [...(shell === undefined ? [] : inWords(text, shell, user)), ...places.walls.flatMap((wall) => inText(text, wall, user, shell === undefined))]
    .map((one) => ({ ...one, path: real(one.path) }))
    .filter(({ path }) => places.walls.some((wall) => inside(path, wall)) && writeVerdict(path, places) === 'wall');
  if (found.length === 0) return [];
  const looks = shell === undefined ? undefined : shell.dialect === 'powershell' ? (psLooks(text) ? { unnamed: [] } : undefined) : looksOnly(text, { ...shell, user });
  const mayRead = (path: string): boolean => readable(path, places) && !places.unreadable.some((one) => inside(one, path));
  if (looks !== undefined && [...found.map(({ path }) => path), ...looks.unnamed.map(real)].every(mayRead)) return [];
  const marks: { start: number; end: number }[] = [];
  for (const { start, end } of [...found].sort((a, b) => a.start - b.start || b.end - a.end)) if (start >= (marks.at(-1)?.end ?? 0)) marks.push({ start, end });
  return marks;
}
