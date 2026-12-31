/**
 * Where what a command is given comes from, as far as its line says: the commands whose output comes on its input, the
 * text that stands there for it, the folders in which the names it is handed were looked for. What the line does not say
 * is left open, never guessed.
 */

import { looksAt, UNTOLD } from './looks.ts';
import { commandsIn, programOf, startedIn, type Command, type Handed, type Word } from './reading.ts';

/** Places of no one's: for what lies there for the moment only, and what is no file at all. */
export const NO_ONES = /^\/(?:(?:private\/)?(?:tmp|var\/tmp|var\/folders)|dev\/(?:null|stdin|stdout|stderr|fd|shm|tty))(?:\/|$)/;

/** A line read into its commands, with what each is handed by the others. */
export interface Line {
  readonly source: string;
  readonly all: readonly Command[];
  readonly handed: ReadonlyMap<number, Handed>;
}
export function lineOf(source: string): Line | undefined {
  const handed = new Map<number, Handed>();
  const all = commandsIn(source, 'posix', handed);
  return all === undefined ? undefined : { source, all, handed };
}

/** The most commands gone back through for one. */
const BACK = 1_000;
/** The commands whose output comes to one on its input, through every pipe before it. */
export function fedBy({ all, handed }: Line, { start: its }: Command): readonly Command[] {
  const seen = new Set<number>();
  const next = [...(handed.get(its)?.by ?? [])];
  for (let one = next.pop(); one !== undefined && seen.size < BACK; one = next.pop()) {
    if (seen.has(one)) continue;
    seen.add(one);
    next.push(...(handed.get(one)?.by ?? []));
  }
  return seen.size === 0 ? [] : all.filter(({ start }) => seen.has(start));
}

/** The commands that work out a stretch of a command's words which is nothing but one `$( … )`, in quotes or not; undefined for any other. */
export function workedOut({ source, all }: Line, { start: its, within }: Command, from: number, to: number): readonly Command[] | undefined {
  if (!/^("?)(?:\$\([^]*\)|`[^]*`)\1$/.test(source.slice(from, to))) return undefined;
  const found = all.filter(({ start }) => start > from && start < to);
  const at = (all.find(({ start }) => start === its)?.within ?? within).length;
  if (found.length === 0 || !found.every((one) => one.within[at] === found[0]!.within[at])) return undefined;
  // What works out a word of one of these is not what puts it out.
  let past = 0;
  return found.filter(({ start, end }) => start >= past && (past = end) > 0);
}

/** `open`: only the shell knows a part of it. */
export interface Text {
  readonly text: string;
  readonly open: boolean;
}
const told = (words: readonly Word[]): Text => ({ text: words.map((word) => (word.open && !word.only ? `${word.text}${UNTOLD}` : word.text)).join(' '), open: words.some(({ open }) => open) });
/** What `printf` puts out: its words in the places its form has for them, gone through again while there are more. */
function printed([form = '', ...given]: readonly string[]): string {
  const left = [...given];
  let text = '';
  let before: number;
  do {
    before = left.length;
    text += form.replace(/%(?:%|[-+ #0]*\d*(?:\.\d+)?[a-zA-Z])/g, (its) => (its === '%%' ? '%' : (left.shift() ?? '')));
  } while (left.length > 0 && left.length < before);
  return text;
}
/** What says nothing itself. */
const SILENT = /^(?:for|case|select|cd|read|set|export|local|sleep|true|test|\[|:)$/;
/** What a command puts out, where that stands on the line. */
function putsOut(line: Line, command: Command, deep: number): Text | undefined {
  const [head, ...rest] = startedIn(command.words);
  const program = programOf(head?.text ?? '');
  if (SILENT.test(program)) return { text: '', open: false };
  if (program === 'cat' && deep < 3 && rest.every(({ text }) => text.startsWith('-'))) return textFor(line, command, deep + 1);
  if (program !== 'echo' && program !== 'printf') return undefined;
  const says = program === 'printf' ? rest : rest.slice(rest.findIndex(({ text }) => !/^-[neE]+$/.test(text)));
  const { text, open } = told(says);
  return { text: (program === 'printf' ? printed(says.map((word) => told([word]).text)) : text).replace(/\\[nr0]/g, '\n').replace(/\\t/g, '\t'), open };
}
/** The text that comes on a command's input, where some of it stands on the line; for the rest something stands in it that only the shell knows. */
export function textFor(line: Line, command: Command, deep = 0): Text | undefined {
  if (command.input !== undefined) return { text: command.input, open: false };
  const { by = [], said } = line.handed.get(command.start) ?? {};
  if (said !== undefined) return told([said]);
  const parts = by.map((from) => {
    const one = line.all.find(({ start }) => start === from);
    return one === undefined ? undefined : putsOut(line, one, deep);
  });
  if (parts.every((one) => one === undefined)) return undefined;
  return { text: parts.map((one) => one?.text ?? `;${UNTOLD};`).join('\n'), open: parts.some((one) => one?.open !== false) };
}

/** Where a command looks for what it puts out. `names`: names of files it finds there, where it stands when it is told no other place. */
export interface Looked {
  readonly at: readonly Word[];
  readonly names: boolean;
}
/** Those whose first word is no file: what to look for, or what to do. */
const SAYS_FIRST = /^(?:[efz]?grep|rg|ag|ack|fd|fdfind|sed|[gm]?awk|perl|jq|yq|tr)$/;
/** Those that say where on the whole machine something is. */
const ANYWHERE = /^(?:which|whereis|locate|plocate|mdfind|dpkg|rpm)$/;
/** The names in what `echo` and `printf` say. A word may hold several; of one that a form puts together (`/etc/%s`) the beginning is known. */
function namesSaid(program: string, says: readonly Word[]): Looked {
  const apart = (word: Word): readonly Word[] => (word.open ? [word] : word.text.split(/(?:\s|\\[nrt0])+/).flatMap((text) => (text === '' ? [] : [{ ...word, text }])));
  const form = program === 'printf' ? says[0] : undefined;
  const given = program === 'printf' ? says.slice(1) : says;
  const parts = form === undefined ? [] : apart(form);
  const begins = parts.filter(({ text }) => !text.startsWith('%')).map((word) => (word.open ? word : { ...word, text: word.text.replace(/%[^]*$/, UNTOLD) }));
  const words = parts.length === 0 || parts.some(({ open, text }) => open || text.startsWith('%')) ? given : [];
  const at = [...begins, ...words.flatMap(apart)];
  const away = ({ open, text }: Word): boolean => !open && /^[/~]|(?:^|\/)\.\.(?:\/|$)/.test(text);
  // One with a blank in it may as well be a text that comes to speak of a place: where names lie is not told then.
  const isText = [...(form === undefined ? [] : [form]), ...words].some(({ text }) => /\S(?:\s|\\[nrt0])+[^\s\\]/.test(text)) && at[0] !== undefined && !away(at[0]) && at.some((one) => one.open || away(one));
  return { at, names: !isText };
}
/** `handed`: something comes on its input. */
export function looksFor(words: readonly Word[], handed: boolean): Looked {
  const [head, ...rest] = words;
  if (head === undefined) return { at: [], names: false };
  const program = programOf(head.text);
  const has = (option: RegExp): boolean => rest.some(({ text }) => option.test(text));
  if (program === 'xargs') return startsForEach(program, rest).map((its) => looksFor(its, true))[0] ?? { at: [], names: false };
  if (ANYWHERE.test(program)) return { at: [{ ...head, text: '/', open: false, tilde: false }], names: true };
  if (program === 'echo' || program === 'printf') return namesSaid(program, rest.filter(({ text }) => !/^-[neE]+$/.test(text)));
  if (program === 'find' || program === 'gfind') {
    const its = rest.filter(({ text }, n) => !(/^-(?:[HLP]|O\d)$/.test(text) && rest.slice(0, n).every((one) => one.text.startsWith('-'))));
    const to = its.findIndex(({ text }) => /^[-(!]/.test(text));
    return { at: to < 0 ? its : its.slice(0, to), names: true };
  }
  if (program === 'git') {
    const at = rest.findIndex(({ text }) => text === '-C');
    const does = rest.find(({ text }, n) => !text.startsWith('-') && (at < 0 || n !== at + 1))?.text ?? '';
    return { at: at < 0 ? [] : rest.slice(at + 1, at + 2), names: /^(?:ls-files|ls-tree|status)$/.test(does) || (/^(?:diff|log|show|stash)$/.test(does) && has(/^--name-(?:only|status)$/)) || (does === 'grep' && has(/^(?:-[A-Za-z]*[lL]|--(?:files-with|name-only).*)$/)) };
  }
  // By an option not known here, a word may be its value: only what is written as a path elsewhere is taken for one.
  const at = looksAt([{ ...head, text: program }, ...rest]) ?? rest.filter(({ text, tilde }) => !text.startsWith('-') && (tilde || /^(?:\/|\.\.(?:\/|$))/.test(text))).slice(SAYS_FIRST.test(program) && /^\//.test(rest.find(({ text }) => !text.startsWith('-'))?.text ?? '') ? 1 : 0);
  if (/^(?:fd|fdfind)$/.test(program)) return { at: at.slice(1), names: true };
  const lists = program === 'ls' || (/^(?:rg|ag)$/.test(program) ? at.length > 0 || !handed || has(/^--files$/) : /^[ef]?grep$/.test(program) && has(/^(?:-[A-Za-z]*[lLrR][A-Za-z]*|--(?:files-with.*|recursive|dereference-recursive))$/) && (at.length > 0 || has(/^(?:-[A-Za-z]*[rR][A-Za-z]*|--(?:dereference-)?recursive)$/)));
  return { at, names: lists };
}

/** What a command is handed for each of the things on its input, as if it were a variable: no line has one of this name. */
export const HANDED = '{}';
export const HANDED_NAME: Word = { text: `\${${HANDED}}`, open: true, only: true, names: [HANDED], pattern: false, tilde: false, bare: false, start: 0, end: 0 };

/** What a command starts for each thing it is handed or finds, as words; with `name`, that is where such a thing stands. */
export function startsForEach(program: string, rest: readonly Word[], name?: Word): readonly (readonly Word[])[] {
  const put = (words: readonly Word[], mark: string): readonly Word[] =>
    name === undefined ? words : words.map((word) => (word.text.includes(mark) ? { ...word, text: word.text.replaceAll(mark, () => name.text), open: word.open || name.open, only: name.open && (!word.open || word.only), names: [...word.names, ...name.names], pattern: word.pattern && /[*?[{]/.test(word.text.replaceAll(mark, '')), bare: false } : word));
  if (program === 'xargs') {
    const at = rest.findIndex(({ text }, n) => !text.startsWith('-') && !/^-[0rtpx]*[InPLsdEaJRS]$/.test(rest[n - 1]?.text ?? ''));
    if (at < 0) return [];
    const marks = rest.slice(0, at).flatMap(({ text }, n) => {
      const its = /^-[0rtpx]*([IJi])(.*)$/s.exec(text) ?? /^--(replace)(?:=(.*))?$/s.exec(text);
      if (its === null) return [];
      return [its[2] === undefined || its[2] === '' ? (/^[IJ]$/.test(its[1]!) ? (rest[n + 1]?.text ?? '') : '{}') : its[2]];
    });
    const words = rest.slice(at);
    const mark = marks.at(-1);
    return [mark !== undefined && mark !== '' ? put(words, mark) : name === undefined ? words : [...words, name]];
  }
  if (program !== 'find' && program !== 'gfind') return [];
  return rest.flatMap(({ text }, n) => {
    if (!/^-(?:exec|ok)(?:dir)?$/.test(text)) return [];
    const its = rest.slice(n + 1);
    const to = its.findIndex((word) => word.text === ';' || word.text === '+');
    return [put(to < 0 ? its : its.slice(0, to), '{}')];
  });
}

const SHELL = /^(?:sh|bash|zsh|dash|ksh|ash)$/;
const INTERPRETER = /^(?:(?:python|pypy|php)[\d.]*|node|deno|bun|perl|ruby)$/;
const FETCHES = /^(?:curl|wget)$/;
/** Whether one that runs code is told neither the code nor a file of it: what it is handed is what it runs. */
export function runsHanded(program: string, rest: readonly Word[]): boolean {
  const shell = SHELL.test(program);
  for (let n = 0; n < rest.length; n += 1) {
    const { text } = rest[n]!;
    if (/^(?:-|--|\/dev\/stdin)$/.test(text) || (shell && /^-[a-z]*s$/.test(text))) return true;
    if (/^(?:deno|bun)$/.test(program) && n === 0 && text === 'run') continue;
    if (!text.startsWith('-') && !(shell && text.startsWith('+'))) return false;
    if ((shell ? /^-[a-z]*c$/ : /^(?:-[A-Za-z]*[cmerpn]|--(?:eval|print|check|test|run)(?:=|$))/).test(text)) return false;
    // Its value is the next word.
    if ((shell ? /^[-+][a-z]*[oO]$/ : /^-[dWX]$/).test(text)) n += 1;
  }
  return true;
}
/** Whether what a command runs is fetched from another machine on the same line: through a pipe, as a file, or in a word of code. */
export function runsFetched(line: Line, command: Command): boolean {
  const [head, ...rest] = startedIn(command.words);
  const program = programOf(head?.text ?? '');
  const takes = program === '.' || program === 'source';
  if (!takes && program !== 'eval' && !SHELL.test(program) && !INTERPRETER.test(program)) return false;
  const fetched = (from: readonly { readonly start: number; readonly end: number }[]): boolean => line.all.some(({ start, words }) => from.some((one) => start >= one.start && start < one.end) && FETCHES.test(programOf(startedIn(words)[0]?.text ?? '')));
  if (fetched(rest.filter((word, n) => word.open && (program === 'eval' || (!takes && /^(?:-[A-Za-z]*[cerp]|--(?:eval|print))$/.test(rest[n - 1]?.text ?? '')))))) return true;
  if (program === 'eval' || !runsHanded(program, rest)) return false;
  const { files = [], said } = line.handed.get(command.start) ?? {};
  return fetched(said === undefined ? fedBy(line, command) : [said]) || fetched(line.all.filter(({ start }) => files[0]?.includes(start) === true));
}
