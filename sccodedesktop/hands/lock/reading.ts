/**
 * A command line read into the commands it runs, each as its words. It exists so the
 * lock can tell what a command does from what it only mentions: `git commit -m "drop the push"` pushes nothing.
 *
 * Read, not run: a word whose value only the shell can know (a variable, a substitution) says so instead of guessing.
 * What cannot be read with certainty (a quote that never closes) is `undefined`.
 */

import { basename } from 'node:path';

export interface Word {
  /** The word as the program would receive it, when the shell adds nothing of its own. */
  readonly text: string;
  /** Pieces the shell fills in: their places in `text` hold what is written here, so `text` is not the value. */
  readonly open: boolean;
  /** A pattern the shell expands (`*`, `?`, `[`, `{`): `text` keeps it as written. */
  readonly pattern: boolean;
  /** It begins with an unquoted `~`. */
  readonly tilde: boolean;
  /** Variables named in it, in order (`$NAME`, `${NAME}`): the whole of what is open in it when `only` is set. */
  readonly names: readonly string[];
  /** Everything open in it is a plain variable (no substitution, no arithmetic, no default). */
  readonly only: boolean;
  /** Where it stands in the command line. */
  readonly start: number;
  readonly end: number;
  /** It is written plain: no quotes, no escapes. */
  readonly bare: boolean;
}

export interface Command {
  readonly words: readonly Word[];
  readonly start: number;
  readonly end: number;
  /** What joins it to the next: a pipe hands its output on. */
  readonly then: '' | ';' | '&&' | '||' | '|' | '&';
  /** The subshells it is in, by number, outermost first: a folder changed inside one is not changed outside it. */
  readonly within: readonly number[];
  /** Text it is given on its input by a here-document. */
  readonly input?: string;
}

export type Dialect = 'posix' | 'powershell';

/** What a command is handed by the others on its line, each of those by where it begins. */
export interface Handed {
  /** On its input: by the stage right before it in the pipe, or by a process its input comes from (`< <( … )`). What is in a loop or a group has what that is handed. */
  readonly by: readonly number[];
  /** As files: the commands of each process that stands among its words (`<( … )`), in order. */
  readonly files: readonly (readonly number[])[];
  /** The word on its input (`<<< word`). */
  readonly said?: Word;
}
/** What comes on the input of a part of a line: what that is handed itself, or else the part it is in. */
interface Source {
  own?: readonly number[];
  readonly outer?: Source;
}
/** What can be given a process: a command, or a loop or group that has just ended. */
interface Taker {
  readonly input: Source;
  readonly files: (readonly number[])[];
  readonly said?: Word;
}
/** The line itself, or a loop, a condition, a group or a shell in it, with the pipe that is being read there. */
interface Part {
  readonly input: Source;
  /** What comes out of the stage before; undefined in the first one. */
  piped?: Source | undefined;
  stage: number[];
  readonly all: number[];
  last?: Taker;
  /** It began with a parenthesis; `process`: one given to a command as a file, or read from by it (`input`). */
  readonly shell: boolean;
  readonly process?: { readonly taker: Taker | undefined; readonly input: boolean };
}
const comes = (source: Source): readonly number[] => {
  for (let one: Source | undefined = source; one !== undefined; one = one.outer) if (one.own !== undefined) return one.own;
  return [];
};

/**
 * How a shell reads a line, by its name or path. Undefined for one that reads in a way of its own (fish, cmd): its lines
 * are read as a POSIX shell's, which is near enough to notice something in them, and never enough to vouch for them.
 */
export function dialectOf(shell: string): Dialect | undefined {
  const name = (shell.split(/[\\/]/).at(-1) ?? '').replace(/\.exe$/i, '').toLowerCase();
  if (['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash'].includes(name)) return 'posix';
  return name === 'powershell' || name === 'pwsh' ? 'powershell' : undefined;
}

/** Words that begin a construct: the command proper begins after them. */
const BEFORE: ReadonlySet<string> = new Set(['if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{', 'time']);
/** Words that stand alone where a command would be. */
const ALONE: ReadonlySet<string> = new Set(['fi', 'done', 'esac', '}']);
/** Of them, those a loop, a condition or a group begins with. */
const BEGINS = /^(?:if|while|until|\{)$/;
const BEGINS_NAMED = /^(?:for|select|case)$/;

const NAME = /^[A-Za-z_][A-Za-z0-9_]*/;

/** `handed`: filled with what each command is handed, by where it begins. */
export function commandsIn(line: string, dialect: Dialect = 'posix', handed?: Map<number, Handed>): readonly Command[] | undefined {
  const escape = dialect === 'powershell' ? '`' : '\\';
  const found: Command[] = [];
  /** Here-documents whose bodies come after the next line break. */
  let awaited: { readonly mark: string; readonly tabs: boolean; readonly filled: boolean; readonly give: (body: string) => void }[] = [];
  const within: number[] = [];
  let shells = 0;
  let at = 0;
  let broken = false;

  let words: Word[] = [];
  let said: Word | undefined;

  const takers = new Map<number, Taker>();
  const parts: Part[] = [{ input: {}, stage: [], all: [], shell: false }];
  const begin = (shell = false, process?: Part['process'], input?: Source): void => {
    const top = parts.at(-1)!;
    parts.push({ input: input ?? { outer: top.piped ?? top.input }, stage: [], all: [], shell, ...(process === undefined ? {} : { process }) });
  };
  const end = (): void => {
    const { input, all, process } = parts.pop()!;
    if (process === undefined) {
      const top = parts.at(-1)!;
      for (const one of all) {
        top.stage.push(one);
        top.all.push(one);
      }
      top.last = { input, files: [] };
    } else if (process.input && process.taker !== undefined) process.taker.input.own = all;
    else process.taker?.files.push(all);
  };

  /** `opens`: a parenthesis follows, which is in the same stage of the pipe. */
  const finish = (then: Command['then'], opens = false): void => {
    for (; words.length > 0 && words[0]!.bare && BEFORE.has(words[0]!.text); words.shift()) if (BEGINS.test(words[0]!.text)) begin();
    if (words.length === 1 && words[0]!.bare && ALONE.has(words[0]!.text)) {
      words = [];
      if (parts.length > 1 && !parts.at(-1)!.shell) end();
    }
    if (words.length > 0) {
      if (words[0]!.bare && BEGINS_NAMED.test(words[0]!.text)) begin();
      const { start } = words[0]!;
      found.push({ words, start, end: words.at(-1)!.end, then, within: [...within] });
      const top = parts.at(-1)!;
      top.last = { input: { outer: top.piped ?? top.input }, files: [], ...(said === undefined ? {} : { said }) };
      takers.set(start, top.last);
      top.stage.push(start);
      top.all.push(start);
    }
    words = [];
    said = undefined;
    if (opens) return;
    const top = parts.at(-1)!;
    // A line break right after a pipe does not end it.
    if (then !== '|' && top.stage.length === 0) return;
    top.piped = then === '|' ? { own: top.stage } : undefined;
    top.stage = [];
  };

  /** Reads what is inside `$( … )` or backquotes as commands of their own; gives where it ends. It is to end before `until`. */
  const nested = (from: number, close: ')' | '`', until = line.length): number => {
    let depth = 0;
    let quote = '';
    /** Here-documents asked for on this row: what is in them is text, whatever quotes and parentheses it has. */
    let marks: { readonly mark: string; readonly tabs: boolean }[] = [];
    for (let i = from; i < until; i += 1) {
      const c = line[i]!;
      if (quote === '' && dialect === 'posix' && c === '<' && close === ')') {
        const here = /^<<(-?)(?!<)[ \t]*(?:'([^'\n]+)'|"([^"\n]+)"|\\?([\w.-]+))/.exec(line.slice(i, until));
        if (here !== null) {
          marks.push({ mark: here[2] ?? here[3] ?? here[4]!, tabs: here[1] === '-' });
          i += here[0].length - 1;
          continue;
        }
        // `<<<` hands over a word: it is no here-document.
        if (line.startsWith('<<<', i)) {
          i += 2;
          continue;
        }
      }
      if (quote === '' && c === '\n' && marks.length > 0) {
        for (const { mark, tabs } of marks) {
          for (;;) {
            const end = line.indexOf('\n', i + 1);
            const row = line.slice(i + 1, end < 0 || end > until ? until : end);
            if ((tabs ? row.replace(/^\t+/, '') : row) === mark) {
              i += row.length + 1;
              break;
            }
            if (end < 0 || end >= until) {
              broken = true;
              return until;
            }
            i = end;
          }
        }
        marks = [];
        // Stands on the line break after the last mark, or on what closes this right after it.
        i -= 1;
        continue;
      }
      if (c === escape && quote !== "'") {
        i += 1;
        continue;
      }
      if (quote !== '') {
        if (c === quote) quote = '';
        continue;
      }
      if (c === '"' || c === "'") quote = c;
      else if (close === ')' && c === '(') depth += 1;
      else if (c === close) {
        if (depth > 0) {
          depth -= 1;
          continue;
        }
        const its = handed === undefined ? undefined : new Map<number, Handed>();
        const inside = commandsIn(line.slice(from, i), dialect, its);
        if (inside === undefined) broken = true;
        if (its !== undefined) {
          // What a whole loop is handed is said of each command in it: moved once.
          const moved = new Map<readonly number[], readonly number[]>();
          const move = (all: readonly number[]): readonly number[] => {
            if (!moved.has(all)) moved.set(all, all.map((n) => n + from));
            return moved.get(all)!;
          };
          for (const [start, one] of its) handed!.set(start + from, { by: move(one.by), files: one.files.map(move), ...(one.said === undefined ? {} : { said: { ...one.said, start: one.said.start + from, end: one.said.end + from } }) });
        }
        shells += 1;
        const own = shells;
        for (const one of inside ?? []) {
          found.push({ ...one, words: one.words.map((word) => ({ ...word, start: word.start + from, end: word.end + from })), start: one.start + from, end: one.end + from, within: [...within, own, ...one.within.map((n) => n + 1_000 * own)] });
        }
        return i + 1;
      }
    }
    broken = true;
    return until;
  };

  /** Reads the commands in text where only `$( … )`, backquotes and the escape mean something; gives where it ends: at a `}` of its own (`brace`), or at `until`. */
  const filled = (from: number, until: number, brace: boolean): number => {
    let depth = 0;
    let i = from;
    while (i < until) {
      const c = line[i]!;
      if (c === escape) i += 2;
      else if (c === '$' && line[i + 1] === '(') i = nested(i + 2, ')', until);
      else if (c === '`') i = nested(i + 1, '`', until);
      else if (brace && c === '}' && depth === 0) return i;
      else {
        if (brace && c === '$' && line[i + 1] === '{') depth += 1;
        else if (brace && c === '}') depth -= 1;
        i += 1;
      }
    }
    if (brace) broken = true;
    return until;
  };

  /** One word from `at`. */
  const word = (): Word => {
    const start = at;
    let text = '';
    let open = false;
    let only = true;
    let pattern = false;
    let bare = true;
    const names: string[] = [];
    const tilde = line[at] === '~';
    const variable = (): void => {
      // At a `$`.
      const next = line[at + 1];
      if (next === '(') {
        open = true;
        only = false;
        // `$((…))` is arithmetic; read the same way, it holds no commands that matter.
        at = nested(at + 2, ')');
        return;
      }
      if (next === '{') {
        // What stands in for a value that is not there may be a command (`${A:-$(…)}`).
        const end = filled(at + 2, line.length, true);
        const inner = line.slice(at + 2, end);
        open = true;
        if (NAME.exec(inner)?.[0] === inner) names.push(inner);
        else only = false;
        text += line.slice(at, end + 1);
        at = end + 1;
        return;
      }
      const name = NAME.exec(line.slice(at + 1))?.[0];
      if (name !== undefined) {
        open = true;
        names.push(name);
        text += `\${${name}}`;
        at += 1 + name.length;
        return;
      }
      if (next !== undefined && /[0-9@*#?$!-]/.test(next)) {
        open = true;
        only = false;
        at += 2;
        return;
      }
      text += '$';
      at += 1;
    };
    while (at < line.length) {
      const c = line[at]!;
      if (/[\s;&|()<>]/.test(c)) break;
      if (c === escape) {
        bare = false;
        if (line[at + 1] !== '\n') text += line[at + 1] ?? '';
        at = Math.min(at + 2, line.length);
      } else if (c === "'") {
        bare = false;
        const end = line.indexOf("'", at + 1);
        if (end < 0) {
          broken = true;
          at = line.length;
          break;
        }
        text += line.slice(at + 1, end);
        at = end + 1;
      } else if (c === '"') {
        bare = false;
        at += 1;
        for (;;) {
          const inner = line[at];
          if (inner === undefined) {
            broken = true;
            break;
          }
          if (inner === '"') {
            at += 1;
            break;
          }
          if (inner === escape) {
            const next = line[at + 1];
            if (next === '\n') at += 2;
            else if (next !== undefined && (dialect === 'powershell' || /["\\$`]/.test(next))) {
              text += next;
              at += 2;
            } else {
              text += inner;
              at += 1;
            }
          } else if (inner === '$') variable();
          else if (inner === '`' && dialect === 'posix') {
            open = true;
            only = false;
            at = nested(at + 1, '`');
          } else {
            text += inner;
            at += 1;
          }
        }
      } else if (c === '$') {
        // `$'…'`: a quoted string with escapes; read as it is written.
        if (line[at + 1] === "'") {
          at += 1;
          continue;
        }
        variable();
      } else if (c === '`') {
        open = true;
        only = false;
        at = nested(at + 1, '`');
      } else {
        if (c === '*' || c === '?' || c === '[' || c === '{') pattern = true;
        text += c;
        at += 1;
      }
    }
    return { text, open, pattern, tilde, names, only: open && only, start, end: at, bare: bare && !open };
  };

  while (at < line.length) {
    const c = line[at]!;
    if (c === '\n') {
      finish(';');
      at += 1;
      // The bodies of here-documents asked for on the line that just ended.
      for (const { mark, tabs, filled: fills, give } of awaited) {
        const body: string[] = [];
        const from = at;
        let to = at;
        for (;;) {
          if (at >= line.length) break;
          const end = line.indexOf('\n', at);
          const row = line.slice(at, end < 0 ? line.length : end);
          at = end < 0 ? line.length : end + 1;
          if ((tabs ? row.replace(/^\t+/, '') : row) === mark) break;
          body.push(row);
          to = at;
        }
        // Its mark written plain, the shell fills the text in first, and runs the commands in it. One that is never
        // closed there fails by itself: the rest of the line runs, and is read.
        if (fills) {
          const was: boolean = broken;
          filled(from, to, false);
          broken = was;
        }
        give(body.join('\n'));
      }
      awaited = [];
    } else if (/\s/.test(c)) at += 1;
    else if (c === escape && line[at + 1] === '\n') at += 2;
    else if (c === '#' && (at === 0 || /[\s;&|(]/.test(line[at - 1]!))) {
      const end = line.indexOf('\n', at);
      at = end < 0 ? line.length : end;
    } else if (c === ';') {
      finish(';');
      at += 1;
    } else if (c === '&') {
      if (line[at + 1] === '&') {
        finish('&&');
        at += 2;
      } else if (line[at + 1] === '>') {
        // `&>file`: a redirection.
        at += line[at + 2] === '>' ? 3 : 2;
        skipBlank();
        if (at < line.length && !/[\s;&|()<>]/.test(line[at]!)) word();
      } else {
        finish('&');
        at += 1;
      }
    } else if (c === '|') {
      if (line[at + 1] === '|') {
        finish('||');
        at += 2;
      } else {
        finish('|');
        at += line[at + 1] === '&' ? 2 : 1;
      }
    } else if (c === '(') {
      finish(';', true);
      const sign = line[at - 1];
      if (sign === '<' || sign === '>') {
        let before = at - 2;
        while (before >= 0 && /[ \t]/.test(line[before]!)) before -= 1;
        const { last, stage } = parts.at(-1)!;
        // `>( … )` is handed what the command puts out.
        if (sign === '<') begin(true, { taker: last, input: line[before] === '<' }, {});
        else begin(true, { taker: undefined, input: false }, { own: stage.slice(-1) });
      } else begin(true);
      shells += 1;
      within.push(shells);
      at += 1;
    } else if (c === ')') {
      finish(';');
      if (parts.length > 1 && parts.at(-1)!.shell) end();
      within.pop();
      at += 1;
    } else if (c === '<' || c === '>') {
      const here = /^<<(-?)(?!<)/.exec(line.slice(at));
      if (here !== null) {
        at += here[0].length;
        skipBlank();
        const mark = word();
        // The command it belongs to: the one whose words are being read now.
        const its = words;
        awaited.push({
          mark: mark.text,
          tabs: here[1] === '-',
          filled: dialect === 'posix' && mark.bare,
          give: (body) => {
            const owner = found.find((one) => one.words === its) as { input?: string } | undefined;
            if (owner !== undefined) owner.input = body;
          },
        });
      } else {
        // A redirection: where the output goes or the input comes from is not a word of the command. A process given
        // as a file (`<( … )`) is read as commands.
        // The number right before it (`2>&1`) is part of it.
        const last = words.at(-1);
        if (last !== undefined && last.end === at && last.bare && /^\d$/.test(last.text)) words.pop();
        const sign = /^(?:<<<|>>|>\||>&|<&|<>|[<>])/.exec(line.slice(at))![0];
        at += sign.length;
        if (line[at] === '(') continue;
        skipBlank();
        if (at < line.length && !/[\s;&|()<>]/.test(line[at]!)) {
          const its = word();
          if (sign === '<<<') said = its;
        }
      }
    } else words.push(word());
  }
  finish('');
  if (broken || awaited.length > 0) return undefined;
  if (handed !== undefined) for (const [start, { input, files, said: its }] of takers) handed.set(start, { by: comes(input), files, ...(its === undefined ? {} : { said: its }) });
  return found.sort((a, b) => a.start - b.start);

  function skipBlank(): void {
    while (at < line.length && /[ \t]/.test(line[at]!)) at += 1;
  }
}

/** What may stand between two words of a plain line: spaces, and what joins commands. */
const JOINS = String.raw`[ \n]|&&|\|\|?|;`;
/** Output sent to the other stream, or to nowhere; written right after a word, that word may be part of it (`22>`, `{name}>`). */
const STREAMS = String.raw`[12]?>&[12](?=[ \n;|]|$)|[12]?>>? ?/dev/null(?=[ \n;|]|$)`;
const BETWEEN = new RegExp(`^(?:${JOINS})*$`);
const BETWEEN_WITH_STREAMS = new RegExp(`^(?!>)(?:${STREAMS}|${JOINS})*$`);

/**
 * The commands of a line that is nothing but plain commands, joined by `&&`, `||`, `;`, `|` or a line break: what is
 * given is all the line does, whichever POSIX shell reads it. Undefined when there is anything else in it, or it cannot
 * be told: something only the shell knows (`$…`, backquotes), a subshell or a process as a file, an assignment, a loop
 * or a condition, a brace, a line carried on with a backslash, a comment, `&`, a here-document, a redirection (with `streams`, one to the other stream or to
 * `/dev/null` may be there), quoting that shells read differently, what an interactive shell takes from its history
 * (`!`), and every shell that is not a POSIX one. Every character is accounted for, so a line read wrongly by
 * `commandsIn` is not vouched for either.
 */
export function plainly(line: string, dialect: Dialect | undefined, streams = false): readonly Command[] | undefined {
  // A control character may be a key where the line is typed in a terminal (`\r` enters it); a line carried on with a
  // backslash is not read alike by every shell (zsh: `a}\` ends the command there).
  if (dialect !== 'posix' || /[\0-\x09\x0b-\x1f\x7f]|\$'|\\(?:\n|$)/.test(line)) return undefined;
  const commands = commandsIn(line);
  if (commands === undefined || commands.length === 0) return undefined;
  const between = streams ? BETWEEN_WITH_STREAMS : BETWEEN;
  let at = 0;
  for (const { words } of commands) {
    if (/^[A-Za-z_]\w*(?:\[.*\])?\+?=/s.test(words[0]!.text)) return undefined;
    for (const { start, end } of words) {
      if (start < at || !between.test(line.slice(at, start))) return undefined;
      const written = line.slice(start, end);
      // In single quotes everything is itself.
      if (!/^'[^']*'$/.test(written) && /[$`!]/.test(written)) return undefined;
      // A brace out of quotes is written out into several words, or is taken for the end of a group.
      if (/[{}]/.test(written.replace(/'[^']*'|"(?:[^"\\]|\\.)*"|\\./gs, ''))) return undefined;
      at = end;
    }
  }
  return between.test(line.slice(at)) ? commands : undefined;
}

export const programOf = (text: string): string => basename(text.replace(/\\/g, '/')).replace(/\.(?:exe|cmd|bat|ps1)$/i, '').toLowerCase();

/** Programs that only start another: their own options, and the ones that take a value. */
export const STARTERS: Readonly<Record<string, ReadonlySet<string>>> = {
  sudo: new Set(['-u', '--user', '-g', '--group', '-h', '--host', '-p', '--prompt', '-C', '-T', '-U', '-r', '-t', '-D']),
  doas: new Set(['-u', '-C']),
  env: new Set(['-u', '--unset', '-C', '--chdir', '-S']),
  command: new Set(),
  exec: new Set(['-a']),
  nohup: new Set(),
  builtin: new Set(),
  nice: new Set(['-n', '--adjustment']),
  ionice: new Set(['-c', '-n', '-p']),
  stdbuf: new Set(['-i', '-o', '-e']),
  timeout: new Set(['-k', '--kill-after', '-s', '--signal']),
  gtimeout: new Set(['-k', '--kill-after', '-s', '--signal']),
  caffeinate: new Set(['-t', '-w']),
  time: new Set(),
  npx: new Set(['-p', '--package']),
  bunx: new Set(),
  pnpx: new Set(),
  uvx: new Set(['--from', '--with']),
  dotenv: new Set(['-e', '-c']),
};
/** On a server, one that only takes it out of the terminal as well. */
export const STARTERS_THERE: typeof STARTERS = { ...STARTERS, setsid: new Set() };
const SETS = /^[A-Za-z_][A-Za-z0-9_]*=/;

/** A command as it is written, without the assignments before it and the programs that only start it; from one that is `until`, where one of them is. */
export function startedIn(all: readonly Word[], until?: RegExp, starters = STARTERS): readonly Word[] {
  let words = all;
  while (words.length > 0 && SETS.test(words[0]!.text)) words = words.slice(1);
  for (;;) {
    const program = programOf(words[0]?.text ?? '');
    const valued = starters[program];
    if (valued === undefined || until?.test(program) === true) return words;
    let next = 1;
    while (next < words.length && (words[next]!.text.startsWith('-') || SETS.test(words[next]!.text))) next += valued.has(words[next]!.text) ? 2 : 1;
    if (/^g?timeout$/.test(program)) next += 1;
    words = words.slice(next);
  }
}
