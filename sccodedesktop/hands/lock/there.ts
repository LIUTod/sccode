/**
 * Which of the person's servers a command goes to. A session is joined to those the person named to it (`session/servers.ts`);
 * another one is used only with their yes, which joins it. A command that only looks at one it is joined to runs in
 * every mode: `df`, `systemctl status`, a log.
 */

import { looksOnly } from './looks.ts';
import { looksThere } from './outward.ts';
import { commandsIn, programOf, startedIn, type Command, type Dialect, type Word } from './reading.ts';
import { looksAtWindows } from './windows.ts';

export interface LockServer {
  readonly name: string;
  /** What else it is called in a command: its address, another name for it in the person's ssh settings. */
  readonly hosts: readonly string[];
  /** Where it listens there, when that is not 22. */
  readonly port?: number;
  readonly joined: boolean;
  /** The file of the key it is signed in to with, when that is one the person gave for it (`LockSetup.servers.keys`). */
  readonly key?: string;
  /** It runs Windows: what is run there is read as its shells do. */
  readonly windows?: true;
}
export interface Far {
  /** Those it goes to, each once. */
  readonly servers: readonly LockServer[];
  /** Nothing on the line does more than look, there or here. */
  readonly looks: boolean;
  /** Where on the line it goes to one. */
  readonly marks: readonly { readonly start: number; readonly end: number }[];
}

/** Programs that go to another machine: of the options before its name, those that take a value. */
const WAYS: Readonly<Record<string, string>> = { ssh: 'BbcDEeFIiJLlmOoPpQRSWw', autossh: 'BbcDEeFIiJLlMmOoPpQRSWw', mosh: 'p', 'ssh-copy-id': 'Fiopt', scp: 'cDFiJloPSX', sftp: 'BbcDFiJloPRSsX' };
const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'ash', 'fish', 'su', 'eval']);
/** What starts a program it is given after options of its own, beside those `startedIn` knows. */
const STARTS = /^(?:sshpass|setsid|xargs|parallel|watch|unbuffer|proxychains4?)$/;
/** What is given code, or a line for a terminal: gone by its text. */
const CODE = /^(?:python[\d.]*|node|bun|deno|perl|ruby|php|expect|osascript|tmux|screen)$/;
/** What goes to an address of ssh's among its words: `ssh://db/srv`; and git, where it takes `deploy@db:/srv` too. */
const BY_ADDRESS = /^(?:git|docker|podman|curl|lftp|hg|svn)$/;
const GIT_GOES = /^(?:clone|push|pull|fetch|ls-remote|remote|submodule)$/;
const SAID = /\b(?:ssh|scp|sftp|rsync|paramiko|asyncssh|fabric|SSHClient)\b/;
const MAY_GO = /\b(?:ssh|scp|sftp|rsync|autossh|mosh|git)\b/i;

interface To {
  readonly host: string;
  readonly port?: number;
}
/** The machine in `deploy@web-1`, `ssh://web-1:22/srv`, `[2001:db8::7]:/srv`; `path`: one may follow it, after a colon. */
function toIn(text: string, path = false): To {
  const [, scheme, rest = ''] = /^(?:git\+)?(\w+:\/\/)?(?:[^@/]*@)?(.*)$/s.exec(text) ?? [];
  if (scheme === undefined && !path && !rest.startsWith('[')) return { host: rest };
  const [, bracketed, plain, port] = /^(?:\[([^\]]+)\]|([^:/]*))(?::(\d+)(?![^/]))?/.exec(rest) ?? [];
  return { host: bracketed ?? plain ?? '', ...(scheme === undefined || port === undefined ? {} : { port: Number(port) }) };
}

/** What the options of one of `WAYS` say, each by its letter, and the words after them. */
function optionsOf(takes: string, words: readonly Word[]): { readonly said: readonly (readonly [letter: string, value: string])[]; readonly after: readonly Word[] } {
  const said: (readonly [string, string])[] = [];
  const option = new RegExp(`^-[A-Za-z0-9]*?([${takes}])(.*)$`, 's');
  let at = 0;
  for (; words[at]?.text.startsWith('-') === true && words[at]!.text !== '-'; at += 1) {
    const [, letter, own] = words[at]!.text.startsWith('--') ? [] : (option.exec(words[at]!.text) ?? []);
    if (letter !== undefined) said.push([letter, own === '' ? (words[(at += 1)]?.text ?? '') : own!]);
  }
  return { said, after: words.slice(at) };
}

/** The person's servers that a text names, by name or address, each as a word of its own. */
const namedIn = (text: string, servers: readonly LockServer[]): readonly LockServer[] =>
  servers.filter(({ name, hosts }) => [name, ...hosts].some((one) => new RegExp(`(?<![\\w.-])${one.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-]|\\.\\w)`, one === name ? '' : 'i').test(text)));
/** The one a machine is: by its name, or by its address, of which case is no part; of several there, the one at that port. */
function serverAt({ host, port = 22 }: To, servers: readonly LockServer[]): readonly LockServer[] {
  const named = servers.filter(({ name }) => name === host);
  if (named.length > 0) return named;
  const there = servers.filter(({ hosts }) => hosts.some((one) => one.toLowerCase() === host.toLowerCase()));
  const its = there.filter((one) => (one.port ?? 22) === port);
  const some = its.length === 0 ? there : its;
  return some.length === 0 ? [] : [some.find(({ joined }) => joined) ?? some[0]!];
}

/** The person's servers a line goes to; undefined when to none. One that cannot be read, and code of another kind, is gone by its text. */
export function farIn(line: string, servers: readonly LockServer[], shell?: { readonly dialect?: Dialect | undefined }): Far | undefined {
  if (servers.length === 0 || !(shell === undefined ? SAID : MAY_GO).test(line)) return undefined;
  const commands = shell === undefined ? undefined : commandsIn(line, shell.dialect ?? 'posix');
  if (commands === undefined) {
    const found = SAID.test(line) ? namedIn(line, servers) : [];
    return found.length === 0 ? undefined : { servers: found, looks: false, marks: [{ start: 0, end: line.length }] };
  }
  /** Where a program goes, by its words: through which machines, and to which. */
  const goes = (program: string, words: readonly Word[], depth: number): readonly LockServer[] => {
    if (program === 'rsync') return words.flatMap(({ text }) => (text.startsWith('-') || !/^(?:\[|[^/]*:)/.test(text) ? [] : serverAt(toIn(text, true), servers)));
    const { said, after } = optionsOf(WAYS[program]!, words);
    const port = Number(said.find(([letter]) => letter === (program === 'ssh' || program === 'autossh' ? 'p' : 'P'))?.[1] ?? 22);
    const through = said.flatMap(([letter, value]): readonly LockServer[] => {
      const [, name = '', its = ''] = letter === 'o' ? (/^(\w+)\s*[=\s]\s*(.*)$/s.exec(value) ?? []) : [];
      if (letter === 'J' || /^proxyjump$/i.test(name)) return (letter === 'J' ? value : its).split(',').flatMap((one) => serverAt(toIn(`ssh://${one}`), servers));
      if (/^hostname$/i.test(name)) return serverAt({ host: its, port }, servers);
      return /^proxycommand$/i.test(name) ? within(its, depth) : [];
    });
    const several = program === 'scp' || program === 'sftp';
    const to = several ? after.filter(({ text }) => program === 'sftp' || /^(?:\[|[^/]*:)/.test(text)) : after.slice(0, 1);
    // One that only the shell knows may be any that the line names.
    const open = to.some((word) => word.open || word.text.includes('{}'));
    const there = to.flatMap(({ text }) => serverAt({ port, ...toIn(text, several) }, servers));
    return [...through, ...(open ? namedIn(line, servers) : there), ...(several ? [] : within(after.slice(1).map(({ text }) => text).join(' '), depth))];
  };
  /** Where the commands go in a line that is given to a shell, here or there. */
  const within = (text: string | undefined, depth: number): readonly LockServer[] => (text === undefined || depth >= 3 || !MAY_GO.test(text) ? [] : (commandsIn(text) ?? []).flatMap((one) => of(one, depth + 1)));
  const inCode = (text: string): readonly LockServer[] => (SAID.test(text) ? namedIn(text, servers) : []);
  /** The person's servers one command goes to. */
  const of = (command: Pick<Command, 'words' | 'input'>, depth = 0): readonly LockServer[] => {
    const words = startedIn(command.words);
    const [head, ...rest] = words;
    if (head === undefined) return [];
    const program = programOf(head.text);
    if (program === 'rsync' || Object.hasOwn(WAYS, program)) return goes(program, rest, depth);
    const all = rest.map(({ text }) => text).join(' ');
    if (SHELLS.has(program)) {
      const given = rest.findIndex(({ text }) => /^-[a-z]*c$/.test(text));
      return within(program === 'eval' ? all : given < 0 ? command.input : rest[given + 1]?.text, depth);
    }
    if (STARTS.test(program)) {
      const at = rest.findIndex(({ text }) => /^(?:rsync|scp|sftp|\w*sh|mosh)$/.test(programOf(text)));
      const its = at < 0 ? within(all, depth) : depth >= 3 ? [] : of({ words: rest.slice(at) }, depth + 1);
      return its.length === 0 && /^(?:xargs|parallel)$/.test(program) ? inCode(line) : its;
    }
    if (CODE.test(program)) return inCode(`${all}\n${command.input ?? ''}`);
    if (!BY_ADDRESS.test(program)) return [];
    const does = program === 'git' ? rest.findIndex(({ text }) => GIT_GOES.test(text)) : -1;
    const operands = does < 0 ? [] : rest.slice(does + 1).filter(({ text }) => !text.startsWith('-'));
    return [
      ...command.words.flatMap(({ text }) => serverAt(toIn(/(?:^|=)((?:git\+)?(?:ssh|sftp|scp):\/\/\S+)$/.exec(text)?.[1] ?? ''), servers)),
      // `db:main` is a branch, where what is pushed to was said before it.
      ...operands.filter(({ text }, at) => (/^[^\s/@:]+@[^\s/]+:/.test(text) || (/^[^\s/:]+:(?!\/\/)/.test(text) && (at === 0 || rest[does]!.text === 'clone' || rest[does]!.text === 'remote')))).flatMap(({ text }) => serverAt(toIn(text, true), servers)),
    ];
  };
  const found = new Set<LockServer>();
  const marks: { start: number; end: number }[] = [];
  for (const command of commands) {
    const its = of(command);
    for (const one of its) found.add(one);
    if (its.length > 0) marks.push({ start: (startedIn(command.words)[0] ?? command).start, end: command.end });
  }
  if (found.size === 0) return undefined;
  const far = (words: readonly Word[]): boolean => {
    const its = goes('ssh', words, 0);
    return its.length > 0 && looksThere(words, its.some(({ windows }) => windows === true) ? looksAtWindows : undefined);
  };
  return { servers: [...found], looks: looksOnly(line, { cwd: '/', dialect: shell?.dialect, far })?.unnamed.length === 0, marks };
}

/** The programs by which a person signs in to a machine or copies to one. */
const SIGNS_IN = /^(?:ssh|autossh|mosh|scp|sftp|rsync)$/;
const HERE = /^(?:localhost|127\.[\d.]+|::1|0\.0\.0\.0)$/i;
/**
 * The machines a line signs in to that are none of these servers, each as ssh is given it. Not a place of
 * repositories (`git@…`), nor this computer, nor one that only the shell knows.
 */
export function othersIn(line: string, servers: readonly LockServer[], shell?: { readonly dialect?: Dialect | undefined }): readonly string[] {
  if (!MAY_GO.test(line)) return [];
  return [
    ...new Set(
      (commandsIn(line, shell?.dialect ?? 'posix') ?? []).flatMap((command) => {
        const words = startedIn(command.words);
        const at = STARTS.test(programOf(words[0]?.text ?? '')) ? words.findIndex(({ text }) => SIGNS_IN.test(programOf(text))) : 0;
        const program = programOf(words[at]?.text ?? '');
        if (!SIGNS_IN.test(program)) return [];
        const { said, after } = program === 'rsync' ? { said: [], after: words.slice(at + 1) } : optionsOf(WAYS[program]!, words.slice(at + 1));
        const copies = program === 'rsync' || program === 'scp' || program === 'sftp';
        const given = Number(said.find(([letter]) => letter === (copies ? 'P' : 'p'))?.[1] ?? 22);
        const to = program === 'sftp' ? after.slice(0, 1) : copies ? after.filter(({ text }) => !text.startsWith('-') && /^(?:\[|[^/]*:)/.test(text)) : after.slice(0, 1);
        return to.flatMap((word) => {
          if (word.open) return [];
          const { host, port = given } = toIn(word.text, copies);
          const user = /^(?:\w+:\/\/)?([^@/]+)@/.exec(word.text)?.[1] ?? said.find(([letter]) => letter === 'l' && program === 'ssh')?.[1];
          if (!/^[\w.:-]+$/.test(host) || HERE.test(host) || user === 'git' || serverAt({ host, port }, servers).length > 0) return [];
          const its = host.includes(':') && port !== 22 ? `[${host}]` : host;
          return [`${user === undefined ? '' : `${user}@`}${its}${port === 22 ? '' : `:${String(port)}`}`];
        });
      }),
    ),
  ];
}
