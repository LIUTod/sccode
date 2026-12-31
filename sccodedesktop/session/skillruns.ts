/**
 * When a skill's scripts ran and how that ended, read from the record: the command as the shell reads it, the folder it
 * was in, its exit code and what it printed.
 *
 * Not every failing end is the script's. A script that runs the tests ends with their exit code, one that cannot reach
 * a server ends badly and is sound; and behind a pipe the exit code is another program's. So an end is told by what can
 * be told apart:
 * - `broke`: the error names a line of the skill's own files (every interpreter does, in whatever language), or the
 *   script could not be started at all;
 * - `failed`: it ended with an error of its own, and nothing says whose doing that was;
 * - `worked`: it ended well, or its exit code is hidden and no error of its own is the last thing printed.
 * An end that says nothing about the script has none of these: it was stopped, refused, ran past its time, went on in
 * the background, or reports what it was made to report (tests that failed, places in the project's files).
 */

import { posix } from 'node:path';

import type { Line, ResultFact } from '@sccode/home/format';
import { commandsIn, type Command } from '@sccode/hands';

export interface SkillRun {
  readonly skill: string;
  readonly turn: number;
  readonly at: string;
  readonly went: 'worked' | 'failed' | 'broke';
  /** The error, as it was printed. */
  readonly said?: string;
}

type Ended = Pick<SkillRun, 'went' | 'said'>;

const slashes = (text: string): string => text.replaceAll('\\\\', '/').replaceAll('\\', '/');
const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const INTERPRETER = /^(?:sh|bash|zsh|dash|ksh|ash|fish|pwsh|powershell|source|\.|(?:python|pypy|node|nodejs|deno|bun|ruby|perl|php|lua|tclsh|osascript|rscript|tsx|ts-node)[\d.]*)$/;
/** What only starts another program, with its options and numbers. */
const STARTER = /^(?:env|nohup|time|command|exec|nice|caffeinate|timeout|gtimeout|sudo|stdbuf|uv|uvx|poetry|pipenv|npx|&)$/;
/** An interpreter given the code itself, or a module by its name. */
const NO_FILE = /^-(?:[a-zA-Z]*[cem]|-eval|-print|-command|-check)$/i;
const FOLDERS: ReadonlySet<string> = new Set(['cd', 'pushd', 'set-location', 'sl']);
/** What fails only for a reason of its own, and prints nothing that is taken for an error. */
const QUIET: ReadonlySet<string> = new Set([...FOLDERS, 'export', 'set', 'mkdir', 'echo', 'printf', 'true', ':', 'date', 'source', '.', 'ls', 'pwd']);
/** Never what is run, though it is in the skill's folder. */
const READ = /\.(?:md|mdx|markdown|txt|json|jsonl|ya?ml|toml|csv|tsv|log)$/i;

const programOf = (word: string): string => (slashes(word).split('/').at(-1) ?? '').replace(/\.(?:exe|cmd)$/i, '').toLowerCase();

interface Ran {
  readonly skill: string;
  /** Inside the skill's folder. */
  readonly file: string;
  /** The exit code of the whole is this script's. */
  readonly own: boolean;
}

/** The last script of a skill's that a command line runs. `marker`: where the skills are, as any path to them says it (`.sccode/skills/`). */
function ranIn(line: string, cwd: string | undefined, marker: string): Ran | undefined {
  const root = marker.slice(0, -1);
  /** Where in the skills a path leads, from `/`; undefined when elsewhere. */
  const placed = (text: string, from: string | undefined): string | undefined => {
    const path = slashes(text);
    const at = path.lastIndexOf(marker);
    if (at === 0 || path[at - 1] === '/') return posix.normalize(`/${path.slice(at + marker.length)}`);
    if (path === root || path.endsWith(`/${root}`)) return '/';
    if (/^(?:[/~$]|[A-Za-z]:)/.test(path) || from === undefined) return undefined;
    return posix.normalize(`${from}/${path}`);
  };
  // Backslashes in a path to the skills: they are the path's, not the shell's.
  const commands = commandsIn(line, slashes(line) !== line && line.includes(`${root.replaceAll('/', '\\')}\\`) ? 'powershell' : 'posix');
  if (commands === undefined) return undefined;
  const values = new Map<string, string>();
  /** The folder the shell is in, by the subshells around it. */
  const folders = new Map<string, string | undefined>([['', cwd === undefined ? undefined : placed(cwd, undefined)]]);
  const folderOf = ({ within }: Command): string | undefined => {
    for (let depth = within.length; depth >= 0; depth -= 1) if (folders.has(within.slice(0, depth).join())) return folders.get(within.slice(0, depth).join());
    return undefined;
  };
  const programs: string[] = [];
  let found: { readonly skill: string; readonly file: string; readonly at: number } | undefined;
  for (const [at, command] of commands.entries()) {
    const words = command.words.map((word) => word.names.reduce((text, name) => text.replace(`\${${name}}`, () => values.get(name) ?? `\${${name}}`), word.text));
    if (/^export$/.test(words[0] ?? '')) words.shift();
    for (let set; (set = /^([A-Za-z_]\w*)=(.*)$/s.exec(words[0] ?? '')) !== null; words.shift()) values.set(set[1]!, set[2]!);
    while (words.length > 0 && STARTER.test(programOf(words[0]!))) {
      words.shift();
      while (words[0] !== undefined && /^(?:-.*|\d+[smh]?|run|[A-Za-z_]\w*=.*)$/s.test(words[0])) words.shift();
    }
    const [first = '', ...rest] = words;
    const program = programOf(first);
    programs.push(program);
    const from = folderOf(command);
    if (FOLDERS.has(program)) {
      folders.set(command.within.join(), rest[0] === undefined ? undefined : placed(rest[0], from));
      continue;
    }
    const script = /[/\\]/.test(first) ? first : INTERPRETER.test(program) && !rest.some((word) => NO_FILE.test(word)) ? rest.find((word) => !word.startsWith('-') && word !== 'run') : undefined;
    const [, skill, ...file] = (script === undefined ? undefined : placed(script, from))?.split('/') ?? [];
    if (skill !== undefined && skill !== '' && file.length > 0 && file.at(-1) !== '' && !READ.test(file.at(-1)!)) found = { skill, file: file.join('/'), at };
  }
  if (found === undefined || commands[found.at]!.then === '&') return undefined;
  const { skill, file, at: its } = found;
  const quiet = (at: number): boolean => programs[at] === '' || QUIET.has(programs[at]!);
  // Before it, what could have failed instead of it; after it, what the exit code could be of.
  const own = commands[its]!.within.length === 0 && commands.every(({ then }, at) => (at < its ? then !== '&&' || quiet(at) : at === its || (quiet(at) && commands[at - 1]!.then === '&&')));
  return { skill, file, own };
}

/** An error as programs name it, at the beginning of a line. */
const ERROR = /^\s*(?:Uncaught\s+)?(?:[\w$]+\.)*[\w$]*(?:Error|Exception|Interrupt|Exit)\b.*$/;
const COULD_NOT_START = /can't open file|cannot open|could not open|cannot find module|no such file|permission denied|command not found|not found|cannot be loaded|is not recognized/i;
/** Another program's failure handed on. */
const HANDED_ON = /CalledProcessError|Command failed|exited with (?:code|status)|returned non-zero/i;
/** What a check prints about what it checked: that is its work done. */
export const REPORTS = /\b\d+\s+(?:\w+\s+)?(?:failed|failing|failures?|errors?|problems?|warnings?|issues?)\b|\b(?:FAIL|FAILED|AssertionError)\b|[✗✖✘]/;
/** Another file named with a line. */
export const ELSEWHERE = /[\w./-]+\.\w{1,5}[:(]\d+/;
const SAID = 200;

/** How the run of a skill's script ended, by what the call gave back; undefined when that says nothing about the script. */
function endOf({ skill, file, own }: Ran, asked: string, result: ResultFact): Ended | undefined {
  const text = slashes(result.text ?? (result.parts ?? []).flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n'));
  if (result.stopped !== undefined || result.lost === true || /^Not run\b|\((?:stopped|could not run|ended by|the person moved it|still running)\b/.test(text)) return undefined;
  const code = result.ok ? 0 : Number(/\(exit code (\d+)\)\s*$/.exec(text)?.[1] ?? 1);
  const rows = text.split('\n').filter((row) => row.trim() !== '' && !/^\(exit code \d+\)$/.test(row.trim()));
  const printed = /\$(?:\?|LASTEXITCODE)/.test(asked) ? rows.slice(-3).map((row) => /(?:exit|code|status|rc|码)\D{0,12}(\d{1,3})\s*$/i.exec(row)?.[1]).findLast((one) => one !== undefined) : undefined;
  const its = own ? code : printed === undefined ? undefined : Number(printed);
  if (its === 0) return { went: 'worked' };

  const named = `(?:skills/${escaped(skill)}/[^\\s"':(),]+|(?:^|[\\s"'(/])${escaped(posix.basename(file))})["'”]?`;
  const line = new RegExp(`${named}(?:(?:[,:：]\\s*|\\s+)(?:on\\s+)?(?:line|行|第|ligne|Zeile|línea|linha|riga|строка)\\s*\\d+|:\\d+(?=[:)\\s]|$)|:\\s\\d+:)`, 'i');
  const mentioned = new RegExp(named, 'i');
  const points = rows.findLastIndex((row) => line.test(row) || (mentioned.test(row) && COULD_NOT_START.test(row)));
  const error = rows.findLastIndex((row) => ERROR.test(row));
  const told = error >= 0 && points >= 0 && !COULD_NOT_START.test(rows[points]!) ? rows[error]! : rows[points >= 0 ? points : rows.length - 1];
  const said = told?.trim().replace(new RegExp(`\\S*skills/${escaped(skill)}/`, 'g'), '').slice(0, SAID);
  const ended = (went: Ended['went']): Ended => ({ went, ...(said === undefined || said === '' ? {} : { said }) });

  if (its === undefined) {
    // The last thing printed; a warning in the middle of what went on after it is not an end.
    const last = Math.max(points, points >= 0 ? error : -1);
    if (points >= 0 && !HANDED_ON.test(said ?? '') && rows.slice(last + 1).every((row) => /^\s+at |^\s*$|^Node\.js v|^\s*[}^~]/.test(row))) return ended('broke');
    return code !== 0 || (rows.length > 0 && (ERROR.test(rows.at(-1)!) || COULD_NOT_START.test(rows.at(-1)!))) ? undefined : { went: 'worked' };
  }
  if (its === 126 || its === 127 || (points >= 0 && !HANDED_ON.test(said ?? ''))) return ended('broke');
  return REPORTS.test(text) || rows.some((row) => ELSEWHERE.test(row) && !line.test(row)) ? undefined : ended('failed');
}

/** The script of a skill's that code given to `python` runs, when it names one and starts something. */
function ranFrom(code: string, marker: string): Ran | undefined {
  if (!/\b(?:subprocess|os\.system|popen|runpy|exec|import|check_output)\b/i.test(code)) return undefined;
  const text = slashes(code);
  for (let at = text.lastIndexOf(marker); at >= 0; at = at === 0 ? -1 : text.lastIndexOf(marker, at - 1)) {
    const [, skill, file] = /^([^/\n"'`;&|<>()]{1,120})\/([^\s"'`;|&)]+)/.exec(text.slice(at + marker.length)) ?? [];
    if (skill !== undefined && !READ.test(file!)) return { skill, file: file!, own: false };
  }
  return undefined;
}

/** Every run of a skill's script in a record whose end says something about it, in order. */
export function skillRuns(lines: readonly Line[], marker: string): SkillRun[] {
  const found: SkillRun[] = [];
  const waiting = new Map<string, { readonly ran: Ran; readonly asked: string; readonly at: string; readonly turn: number }>();
  let turn = 0;
  for (const line of lines) {
    if (line.kind === 'turn-start') turn = line.n;
    else if (line.kind === 'call' && (line.tool === 'shell' || line.tool === 'python')) {
      const args = (line.args ?? {}) as { readonly command?: unknown; readonly code?: unknown; readonly cwd?: unknown };
      const asked = line.tool === 'shell' ? args.command : args.code;
      const cwd = typeof args.cwd === 'string' ? args.cwd : undefined;
      if (typeof asked !== 'string' || !slashes(`${asked}\n${cwd ?? ''}/`).includes(marker.slice(0, -1))) continue;
      const ran = line.tool === 'shell' ? ranIn(asked, cwd, marker) : ranFrom(asked, marker);
      if (ran !== undefined) waiting.set(line.id, { ran, asked, at: line.at, turn });
    } else if (line.kind === 'result') {
      const its = waiting.get(line.call);
      if (its === undefined) continue;
      waiting.delete(line.call);
      const ended = endOf(its.ran, its.asked, line);
      if (ended !== undefined) found.push({ skill: its.ran.skill, turn: its.turn, at: its.at, ...ended });
    }
  }
  return found;
}
