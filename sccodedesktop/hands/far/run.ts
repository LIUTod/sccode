/**
 * A command on a server, as one of this computer: what it prints comes as it is printed, stopping it ends all it
 * started, and what it leaves running is known. Nothing is put on the server for that: the shell there is given what to
 * do on its input, which stays open for as long as the command runs. When that ends (sccode is closed, the connection
 * is gone), the shell ends the command by itself.
 *
 * What the shell says of the command stands between the words of the command's own errors, with a word of this run's own
 * before it: that it began, how it ended, whether something of it runs on. What stands before the first of them is not
 * the command's: a server greets who signs in, and the account's start-up files may print something too.
 */

import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';

import { standsElsewhere } from '../ending.ts';

/** How ssh is started for one server; `done`: it has ended, and may ask for a password no more; `alone`: it signs in for itself, not through a connection that is open. */
export interface Reached {
  readonly argv: readonly string[];
  readonly env: Readonly<Record<string, string | undefined>>;
  readonly done: () => void;
  readonly alone?: boolean;
}

/** What to ssh stands before and after the server's name; waits until it is connected, or throws why it is not. */
export type Reach = (before: readonly string[], after: readonly string[]) => Promise<Reached>;

/**
 * What ssh is told to run there, whatever the account's shell is: `sh`, which reads one line and does what it says. That
 * line has nothing in it a shell could take for its own, so no command is too long or has a wrong sign in it.
 */
export const FAR_SHELL = `exec /bin/sh -c 'IFS= read -r x; eval "$(printf %b "$x")"'`;
/** A script as that line. */
export const asLine = (script: string): string =>
  `${[...Buffer.from(script, 'utf8')].map((byte) => (byte >= 0x20 && byte < 0x7f && byte !== 0x5c ? String.fromCharCode(byte) : `\\0${byte.toString(8).padStart(3, '0')}`)).join('')}\n`;

export const quoted = (text: string): string => `'${text.replaceAll("'", `'\\''`)}'`;

/** Before a command in a script: what it is given on its input. An older `base64` knows only the long name of what it is asked for. */
export const given = (input: string | Buffer): string =>
  `{ d=-d; [ "$(printf YQ== | base64 -d 2>/dev/null)" = a ] || d=--decode; printf %s '${Buffer.from(input).toString('base64')}' | base64 "$d"; } | `;

/** How a shell there is asked to run one command: zsh as here (`shell.ts`, `commandLine`). */
const shellWords = (shell: string): string => [quoted(shell), ...(/(?:^|\/)zsh$/.test(shell) ? ['-o', 'NO_EQUALS', '-o', 'NO_NOMATCH'] : []), '-c'].join(' ');

export interface FarCommand {
  readonly command: string;
  readonly folder: string;
  /** The account's own shell there, and what its start-up files set. */
  readonly shell: string;
  readonly env: Readonly<Record<string, string>>;
  /** Of sccode's own, for `sh`: a system may take no argument as long as it is (128 KB on Linux), so the shell reads it from its input, and then has none. */
  readonly own?: true;
}

/**
 * What the shell there does. The command is the leader of a process group of its own: `setsid` is on every Linux, and
 * where it is not (macOS) the shell itself makes one. A command cannot be left running unseen by a broken connection:
 * beside it one waits for the end of the input.
 */
export const farScript = ({ command, folder, shell, env, own }: FarCommand, mark: string): string =>
  [
    'exec 3<&0 4>&2 </dev/null',
    `say() { printf '@${mark} %s\\n' "$1" >&4; }`,
    `cd -- ${quoted(folder)} || { say 'done 1'; exit 1; }`,
    ...Object.entries(env).map(([name, value]) => `export ${name}=${quoted(value)}`),
    `c=${quoted(command)}`,
    `printf '@${mark} began\\n'`,
    'say began',
    'if command -v setsid >/dev/null 2>&1; then',
    own === true ? `printf '%s\\n' "$c" | setsid ${shellWords(shell)} 'x=$(cat); exec </dev/null; eval "$x"' 3<&- 4>&- &` : `setsid ${shellWords(shell)} "$c" 3<&- 4>&- &`,
    'else',
    'set -m 2>/dev/null',
    `${shellWords(shell)} "$c" 3<&- 4>&- &`,
    'fi',
    'p=$!',
    'exec 2>/dev/null',
    'to() { kill "-$1" "-$p" || kill "-$1" "$p"; }',
    // Holds neither of the two that are read here open: the end of the command is the end of what it prints.
    '{ trap "" HUP; while read -r w; do case $w in term) to TERM;; kill) to KILL;; esac; done; to TERM; sleep 2; to KILL; } <&3 >/dev/null 4>&- &',
    'w=$!',
    'exec 3<&-',
    'wait "$p"; code=$?',
    // What was ended with it takes a moment to go, and longer until the system has put it away: that is nothing left.
    'n=0; while [ "$n" -lt 5 ] && kill -0 "-$p"; do sleep 0.05; n=$((n + 1)); done',
    'if kill -0 "-$p"; then say "left $code"; exec >/dev/null; while kill -0 "-$p"; do sleep 1; done; fi',
    'say "done $code"',
    'kill "$w"',
    'exit 0',
  ].join('\n');

/** What the shell there says, out of what the command wrote to its errors. */
export class Marks {
  #held: Buffer = Buffer.alloc(0);
  readonly #mark: Buffer;
  readonly #heard: (word: string, code: number) => void;
  constructor(mark: string, heard: (word: string, code: number) => void) {
    this.#mark = Buffer.from(`@${mark} `);
    this.#heard = heard;
  }
  /** Of what the last call gave back, so much stood before the first mark in it. */
  before = 0;
  /** What is the command's own of it. */
  take(chunk: Buffer): Buffer {
    this.before = 0;
    let first = true;
    let all = this.#held.length === 0 ? chunk : Buffer.concat([this.#held, chunk]);
    const own: Buffer[] = [];
    for (;;) {
      const at = all.indexOf(this.#mark);
      if (at === -1) break;
      const end = all.indexOf(0x0a, at);
      if (end === -1) {
        this.#held = Buffer.from(all.subarray(at));
        return Buffer.concat([...own, all.subarray(0, at)]);
      }
      own.push(all.subarray(0, at));
      if (first) this.before = own.reduce((sum, part) => sum + part.length, 0);
      first = false;
      const [word = '', code = '0'] = all.subarray(at + this.#mark.length, end).toString('latin1').split(' ');
      this.#heard(word, Number(code));
      all = all.subarray(end + 1);
    }
    // The beginning of one may stand at the end.
    let keep = Math.min(this.#mark.length - 1, all.length);
    while (keep > 0 && !all.subarray(all.length - keep).equals(this.#mark.subarray(0, keep))) keep -= 1;
    this.#held = Buffer.from(all.subarray(all.length - keep));
    return Buffer.concat([...own, all.subarray(0, all.length - keep)]);
  }
  /** What was kept for one that did not come. */
  rest(): Buffer {
    const its = this.#held;
    this.#held = Buffer.alloc(0);
    return its;
  }
}

/** So much of a greeting is kept. */
const GREETING = 4_000;
/** With no word from there for so long after it was told to end, the ssh here is ended (ms). */
const DEAF_MS = 3_000;

/** A command there, seen as a process of this computer. `broke`: why the connection ended before the command did; undefined while it runs, and when it did not. */
export interface FarProcess {
  readonly child: ChildProcess;
  readonly broke: () => 'before' | 'while' | undefined;
}

export function startFar(reached: Reached, what: FarCommand): FarProcess {
  const mark = `sccode${randomBytes(8).toString('hex')}`;
  const [program, ...args] = reached.argv;
  const ssh = spawn(program!, [...args, FAR_SHELL], { env: { ...reached.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdin: null, stdout, stderr, stdio: [null, stdout, stderr], pid: ssh.pid, exitCode: null as number | null, signalCode: null as NodeJS.Signals | null, spawnfile: program!, spawnargs: args, killed: false, kill: () => ssh.kill(), unref: () => ssh.unref(), ref: () => ssh.ref() }) as unknown as ChildProcess & { exitCode: number | null };
  let began = false;
  /** Printed on either before the command began: only told when it never did. */
  let greeted = '';
  let code: number | undefined;
  /** Its shell has ended, and something of it runs on. */
  let left = false;
  let over = false;
  let broke: ReturnType<FarProcess['broke']>;
  let empty!: () => void;
  const emptied = new Promise<void>((done) => (empty = done));
  const exits = (with_: number): void => {
    if (code !== undefined) return;
    code = with_;
    child.exitCode = with_;
    child.emit('exit', with_, null);
  };
  const marks = new Marks(mark, (word, its) => {
    if (word === 'began') began = true;
    else if (word === 'left') {
      left = true;
      exits(its);
    } else if (word === 'done') {
      over = true;
      left = false;
      exits(its);
      empty();
    }
  });
  /** Hands on what the command printed, at the pace it is taken. */
  const hands = (from: NodeJS.ReadableStream, to: PassThrough, own: Buffer): void => {
    if (own.length === 0 || to.write(own)) return;
    from.pause();
    to.once('drain', () => from.resume());
  };
  let prints = false;
  const first = new Marks(mark, () => (prints = true));
  ssh.stdout!.on('data', (chunk: Buffer) => {
    if (prints) return hands(ssh.stdout!, stdout, chunk);
    const own = first.take(chunk);
    // With the mark come the first words of the command itself.
    if (prints) hands(ssh.stdout!, stdout, Buffer.concat([own.subarray(first.before), first.rest()]));
  });
  ssh.stdout!.on('end', () => stdout.end());
  ssh.stderr!.on('data', (chunk: Buffer) => {
    const was = began;
    const own = marks.take(chunk);
    if (was) return hands(ssh.stderr!, stderr, own);
    greeted = (greeted + own.subarray(0, began ? marks.before : undefined).toString('utf8')).slice(-GREETING);
    if (began) hands(ssh.stderr!, stderr, own.subarray(marks.before));
  });
  ssh.stderr!.on('end', () => {
    const rest = marks.rest();
    stderr.end(began ? rest : Buffer.concat([Buffer.from(greeted), rest]));
  });
  ssh.stdin!.on('error', () => undefined);
  ssh.stdin!.write(asLine(farScript(what, mark)));
  ssh.on('error', (error) => {
    reached.done();
    child.emit('error', error);
  });
  ssh.on('close', () => {
    reached.done();
    if (!over) broke = began ? 'while' : 'before';
    left = false;
    exits(255);
    empty();
    child.emit('close', code!, null);
  });
  let deaf: ReturnType<typeof setTimeout> | undefined;
  standsElsewhere(child, {
    remains: () => left,
    emptied: () => emptied,
    end(signal) {
      if (ssh.exitCode !== null || ssh.signalCode !== null) return;
      if (signal === 'SIGTERM') return void ssh.stdin!.write('term\n');
      ssh.stdin!.end('kill\n');
      deaf ??= setTimeout(() => ssh.kill('SIGKILL'), DEAF_MS);
      deaf.unref();
      ssh.once('close', () => clearTimeout(deaf));
    },
  });
  return { child, broke: () => broke };
}

/** Of what an account's start-up files set, what is of the connection it was read through, not of the account. */
const OF_THE_CONNECTION = /^(?:SSH_.*|PWD|OLDPWD|SHLVL|_|TERM|TERM_.*|COLUMNS|LINES|XDG_SESSION_.*|XDG_RUNTIME_DIR|DBUS_.*|MAIL|DISPLAY|TTY|WINDOWID|PPID|UID|EUID|BASH_FUNC_.*|PROMPT_COMMAND|PS\d)$/;
const LIMIT_MS = 12_000;

export interface FarAccount {
  readonly shell: string;
  readonly env: Readonly<Record<string, string>>;
  readonly home: string;
  /** Whether there is a bash, for the agent's terminals. */
  readonly bash: boolean;
}

/** The shell of the account there, and its environment as a terminal has it: what version managers put on PATH is often set only for one a person types in. */
export function farAccount(reached: Reached): Promise<FarAccount> {
  const mark = `sccode${randomBytes(8).toString('hex')}`;
  const [program, ...args] = reached.argv;
  const print = `printf '\\n@${mark}\\n'; env; printf '\\n@${mark}\\n'`;
  const script = [
    's=${SHELL:-/bin/sh}',
    // A shell that reads commands otherwise, or refuses, is not what commands are written for.
    'case ${s##*/} in sh|bash|zsh|ksh|mksh|dash|ash) ;; *) s=$(command -v bash || echo /bin/sh);; esac',
    `printf '@${mark} %s\\n%s\\n%s\\n' "$s" "$HOME" "$(command -v bash)"`,
    `"$s" -i -l -c ${quoted(print)} </dev/null 2>/dev/null &`,
    'p=$!',
    '{ sleep 8; kill "$p"; } >/dev/null 2>&1 &',
    'w=$!',
    'wait "$p"',
    'kill "$w" 2>/dev/null',
    `printf '\\n@${mark} end\\n'`,
    'exit 0',
  ].join('\n');
  return new Promise((done, fail) => {
    const ssh = spawn(program!, [...args, FAR_SHELL], { env: { ...reached.env }, stdio: ['pipe', 'pipe', 'pipe'], detached: process.platform !== 'win32', windowsHide: true });
    const [out, err]: [Buffer[], Buffer[]] = [[], []];
    const timer = setTimeout(() => ssh.kill('SIGKILL'), LIMIT_MS);
    let settled = false;
    const settle = (): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reached.done();
      const said = Buffer.concat(out).toString('utf8');
      const from = said.indexOf(`@${mark} `);
      if (from === -1) return fail(new Error(Buffer.concat(err).toString('utf8').trim().split('\n').at(-1) || 'the shell there did not answer'));
      const [shell = '/bin/sh', home = '/', bash = ''] = said.slice(from + mark.length + 2).split('\n');
      const printed = said.split(`\n@${mark}\n`)[1] ?? '';
      const env: Record<string, string> = {};
      let last: string | undefined;
      for (const line of printed.split('\n')) {
        const [, name, value] = /^([A-Za-z_]\w*)=(.*)$/.exec(line) ?? [];
        if (name !== undefined) env[(last = name)] = value!;
        // The rest of a value of several lines; what it is of may be a function, whose name is none here.
        else if (last !== undefined && !/^\S+=/.test(line)) env[last] += `\n${line}`;
        else last = undefined;
      }
      const its = Object.entries(env).filter(([name]) => !OF_THE_CONNECTION.test(name)).map(([name, value]) => [name, value.replace(/\n+$/, '')] as const);
      done({ shell, home, bash: bash !== '', env: Object.fromEntries(its) });
    };
    ssh.stdout!.on('data', (chunk: Buffer) => {
      out.push(chunk);
      // What the start-up files left running may hold the connection open.
      if (chunk.includes(`@${mark} end`) || Buffer.concat(out).includes(`@${mark} end`)) {
        settle();
        ssh.stdin!.destroy();
        ssh.kill();
      }
    });
    ssh.stderr!.on('data', (chunk: Buffer) => void (err.length < 64 && err.push(chunk)));
    ssh.stdin!.on('error', () => undefined);
    ssh.stdin!.write(asLine(script));
    ssh.on('error', settle);
    ssh.on('close', settle);
  });
}
