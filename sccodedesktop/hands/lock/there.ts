/**
 * Which of the person's servers a command goes to. A session is joined to those the person named to it (`session/servers.ts`);
 * another one is used only with their yes, which joins it. A command that only looks at one it is joined to runs in
 * every mode: `df`, `systemctl status`, a log.
 */

import { looksOnly } from './looks.ts';
import { hostAt, looksThere } from './outward.ts';
import { commandsIn, type Command, type Dialect, type Word } from './reading.ts';

export interface LockServer {
  readonly name: string;
  /** What else it is called in a command: its address, another name for it in the person's ssh settings. */
  readonly hosts: readonly string[];
  readonly joined: boolean;
}
export interface Far {
  /** Those it goes to, each once. */
  readonly servers: readonly LockServer[];
  /** Nothing on the line does more than look, there or here. */
  readonly looks: boolean;
  /** Where on the line it goes to one. */
  readonly marks: readonly { readonly start: number; readonly end: number }[];
}

const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish', 'eval']);
const programOf = (word: string): string => word.replace(/^.*[\\/]/, '').replace(/\.exe$/i, '');
/** What stands before a program and starts it. */
const BEFORE = /^(?:sudo|doas|env|nohup|time|timeout|command|exec|caffeinate|nice|-.*|\d+[smh]?|\w+=.*)$/;
const WAYS = /\b(?:ssh|scp|sftp|rsync|paramiko|asyncssh|fabric|SSHClient)\b/;

/** The host in `deploy@web-1`, `ssh://web-1:22`, `web-1:/srv`. */
const hostIn = (text: string): string => text.replace(/^(?:ssh|sftp|scp|rsync):\/\//, '').replace(/^[^@/]*@/, '').replace(/^\[([^\]]+)\].*$/, '$1');

/** The hosts one command names; none when it goes to none. */
function hostsOf(program: string, words: readonly Word[]): readonly string[] {
  if (program === 'ssh') {
    const to = words[hostAt(words)];
    return to === undefined ? [] : [hostIn(to.text).replace(/:\d+\/?$/, '')];
  }
  if (program !== 'scp' && program !== 'sftp' && program !== 'rsync') return [];
  return words.flatMap(({ text }) => (text.startsWith('-') || !(program === 'sftp' || /^[^/]*:/.test(text)) ? [] : [hostIn(text).replace(/(?:\/|:(?!.*\]$)).*$/, '')]));
}

/** The person's servers a line goes to; undefined when to none. One that cannot be read, and code of another kind, is gone by its text. */
export function farIn(line: string, servers: readonly LockServer[], shell?: { readonly dialect?: Dialect | undefined }): Far | undefined {
  if (servers.length === 0 || !WAYS.test(line)) return undefined;
  const commands = shell === undefined ? undefined : commandsIn(line, shell.dialect ?? 'posix');
  if (commands === undefined) {
    const found = servers.filter(({ name, hosts }) => [name, ...hosts].some((one) => new RegExp(`(?<![\\w.-])${one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.\\w)`).test(line)));
    return found.length === 0 ? undefined : { servers: found, looks: false, marks: [{ start: 0, end: line.length }] };
  }
  const named = (program: string, words: readonly Word[]): readonly LockServer[] => hostsOf(program, words).flatMap((host) => servers.filter((one) => one.name === host || one.hosts.includes(host)).slice(0, 1));
  const found = new Set<LockServer>();
  const marks: { start: number; end: number }[] = [];
  const go = (command: Command, range?: { readonly start: number; readonly end: number }, depth = 0): void => {
    const { words } = command;
    const at = words.findIndex(({ text }) => !BEFORE.test(text));
    if (at < 0) return;
    const program = programOf(words[at]!.text);
    const here = range ?? { start: words[at]!.start, end: command.end };
    if (SHELLS.has(program) && depth < 3) {
      const given = program === 'eval' ? words.slice(at + 1).map(({ text }) => text).join(' ') : words[words.findIndex(({ text }) => /^-[a-z]*c$/.test(text)) + 1]?.text;
      for (const one of (given === undefined ? undefined : commandsIn(given)) ?? []) go(one, here, depth + 1);
      return;
    }
    const its = named(program, words.slice(at + 1));
    for (const one of its) found.add(one);
    if (its.length > 0) marks.push(here);
  };
  for (const command of commands) go(command);
  if (found.size === 0) return undefined;
  const far = (words: readonly Word[]): boolean => named('ssh', words).length > 0 && looksThere(words);
  return { servers: [...found], looks: looksOnly(line, { cwd: '/', dialect: shell?.dialect, far })?.unnamed.length === 0, marks };
}
