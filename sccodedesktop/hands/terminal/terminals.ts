/**
 * The terminals of a running sccode: each a pseudo-terminal with a shell in it and the
 * screen beside it (`screen.ts`), kept here whichever session is in front and whether a window is open. The person's
 * belong to a project; the agent's to the session that opened them, and end with it. Both are numbered in one row,
 * in the order they were opened, a number never used twice, so "terminal 2" is the same one to the person and the
 * model.
 *
 * Nothing here decides what may be typed: the lock is asked by the agent's hands (`hands.ts`). What is kept here is
 * who has the keyboard: the person takes over a terminal of the agent's by typing into it, and it takes nothing from
 * the agent until they give it back.
 */

import { execFile } from 'node:child_process';
import { chmodSync, existsSync, statSync, write } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

import type { IPty } from 'node-pty';

import { endShell } from '../ending.ts';
import { firstOf } from '../output.ts';
import { Pace, SEEN, UNSEEN } from '../pace.ts';
import { Following, type Told } from './follow.ts';
import { Screen, type Colors, type Mark } from './screen.ts';
import { shellName, type Start } from './shells.ts';

export type { Told } from './follow.ts';
export type { Colors } from './screen.ts';

const require = createRequire(import.meta.url);

/** What a face is told of a terminal, and the model reads as facts. */
export interface TerminalView {
  readonly id: string;
  /** Its number in the project; never used again. */
  readonly n: number;
  readonly project: string;
  /** Who opened it. */
  readonly by: 'person' | 'agent';
  /** The session whose agent opened it. */
  readonly session?: string;
  /** What to call it: the name given to it, what runs in it, or its shell. */
  readonly name: string;
  readonly shell: string;
  /** What the program in front says it is doing (its window title). */
  readonly title?: string;
  /** The server its shell runs on, where `cwd` is; none: this computer. */
  readonly on?: string;
  readonly cwd: string;
  /** A program is in front; without one, the shell stands at its prompt. */
  readonly busy: boolean;
  /** How the last command ended, when the shell says. */
  readonly code?: number;
  /** A full-screen program has the screen. */
  readonly full: boolean;
  readonly cols: number;
  readonly rows: number;
  /** Shut in by the system's sandbox; `why` it is not. */
  readonly confined: boolean;
  readonly why?: string;
  readonly opened: string;
  /** When it last printed something (told now and then while it goes on printing). */
  readonly printed?: string;
  /** The shell itself has ended. */
  readonly exited?: { readonly code: number; readonly signal?: number };
  /** The person has the keyboard of a terminal the agent opened. */
  readonly taken: boolean;
  /** What the agent is doing with it at this moment. */
  readonly using?: Using;
}

export type Using = 'reading' | 'typing' | 'waiting';

export interface Opening {
  readonly project: string;
  readonly cwd: string;
  /** The server its shell runs on, with the project; `done`: ssh has ended, and asks for nothing any more. */
  readonly on?: { readonly server: string; readonly done?: () => void };
  readonly by: 'person' | 'agent';
  readonly session?: string;
  /** The program and its arguments as they are run (already shut in, for the agent's), and its whole environment. */
  readonly start: Start;
  /** The shell itself, by its path. */
  readonly shell: string;
  readonly name?: string;
  readonly confined: boolean;
  readonly why?: string;
  /** Opened without the lock; `agreed`: with the person's yes, not because nothing was asked then. */
  readonly unconfined?: boolean;
  readonly agreed?: boolean;
  readonly cols?: number;
  readonly rows?: number;
}

export type TerminalEvent =
  /** The list of a project's terminals, or how one of them stands, changed. */
  | { readonly kind: 'changed'; readonly project: string }
  | { readonly kind: 'took' | 'gave'; readonly terminal: Terminal }
  | { readonly kind: 'closed'; readonly terminal: Terminal; readonly by: 'person' | 'agent' | 'session' }
  /** The agent does something in one of its terminals (`acts`), or wants the person to see one. */
  | { readonly kind: 'acts' | 'show'; readonly terminal: Terminal; readonly session: string };

/** Bytes waiting to be drawn on the screen beside it at which the program is made to wait, and at which it goes on. */
const FULL = 2 * 1024 * 1024;
const ROOM = 256 * 1024;
/** After output or Enter, how soon it is looked at what runs in front; and while the name alone cannot tell a script from the shell. */
const LOOK_MS = 200;
const UNSURE_MS = 1000;
/** While a terminal goes on printing, how often that is told. */
const PRINTED_MS = 2000;
/** What the agent did stays marked this long, so a glance at the screen can be seen. */
const USED_MS = 1200;
/** Several changes within this are told as one. */
const CHANGED_MS = 40;
/** How long a shell has to end by itself, asked to. */
const GRACE_MS = 500;
/** Terminals a person can have open at once, and one session's agent. */
export const MOST_PERSON = 32;
export const MOST_AGENT = 8;
/** Terminals of the agent's whose shell ended, kept to be read, by session. */
const MOST_ENDED = 8;

const clamp = (value: number | undefined, least: number, most: number, otherwise: number): number => (value === undefined || !Number.isFinite(value) ? otherwise : Math.max(least, Math.min(most, Math.round(value))));

let library: typeof import('node-pty') | undefined;
/** The pseudo-terminal library, loaded with the first terminal. */
function pty(): typeof import('node-pty') {
  if (library !== undefined) return library;
  const found = require('node-pty') as typeof import('node-pty');
  if (process.platform === 'darwin') {
    // The helper that starts the shell comes without its execute bit in the package; packed into an app, it is set there.
    const helper = join(dirname(require.resolve('node-pty/package.json')), 'prebuilds', `darwin-${process.arch}`, 'spawn-helper').replace('app.asar/', 'app.asar.unpacked/');
    try {
      if ((statSync(helper).mode & 0o111) === 0) chmodSync(helper, 0o755);
    } catch {
      // Built from source, or a folder this user cannot change: opening a terminal says what is wrong.
    }
  }
  library = found;
  return found;
}

/** What the library has of a terminal it writes to, on macOS and Linux. */
interface Written {
  readonly _fd: number;
  readonly _writeQueue: { readonly buffer: Buffer; offset: number }[];
  write: (data: string) => void;
  _processWriteQueue: () => void;
}

/**
 * On macOS and Linux the library writes to a terminal by the number of its open file, and goes on with what is still
 * queued when the terminal is gone: the rest of a paste nobody had read then goes into the file the system gave that
 * number to next. Here nothing is written once the file is about to be closed, whoever closes it, and what the system
 * was already asked to write has come back before it is. Returns: what ends the writing now. On Windows the terminal is
 * written to through a pipe of its own, which ends with it.
 */
function writtenWhileOpen(terminal: IPty): () => void {
  const { _socket: socket, _writeStream: stream } = terminal as unknown as { readonly _socket: { destroy: (error?: Error) => unknown }; readonly _writeStream?: Written };
  if (stream === undefined) return () => undefined;
  const queue = stream._writeQueue;
  /** One is with the system, which may take its time; what waits for it to come back. */
  let [away, back]: [boolean, (() => void) | undefined] = [false, undefined];
  const next = (): void => {
    const task = queue[0];
    if (task === undefined) return;
    away = true;
    write(stream._fd, task.buffer, task.offset, null, null, (error, written) => {
      away = false;
      if (back !== undefined) return back();
      // Nothing reads it now: again in a moment.
      if (error?.code === 'EAGAIN') return void setImmediate(next);
      if (error !== null) return void (queue.length = 0);
      task.offset += written;
      if (task.offset >= task.buffer.byteLength) queue.shift();
      next();
    });
  };
  stream._processWriteQueue = next;
  const stop = (): void => {
    stream.write = () => undefined;
    queue.length = 0;
  };
  const close = socket.destroy.bind(socket);
  socket.destroy = (error) => {
    stop();
    if (!away) return close(error);
    back = () => void close(error);
    return socket;
  };
  return stop;
}

/**
 * On Windows the library has its consoles in one list: threads of its own take out of it what has ended, and nothing
 * keeps them from doing so while another is looked for in it, which ends the whole process. So one is closed after the
 * other, of all there are; the next once the one before is out of that list, which is when its exit code is known.
 */
let closing: Promise<unknown> = Promise.resolve();
function closedAlone(terminal: IPty, close: () => void | Promise<void>): Promise<void> {
  const { _agent: its } = terminal as unknown as { readonly _agent?: { readonly exitCode?: number } };
  const closed = closing.then(async () => {
    await close();
    for (const end = performance.now() + GRACE_MS; its?.exitCode === undefined && performance.now() < end; ) await new Promise((done) => setTimeout(done, 5));
  });
  closing = closed.catch(() => undefined);
  return closed;
}

/**
 * What a program of the system prints; nothing when it cannot be run. A system that refuses to start one says so either
 * way: later, to the callback, or at once, by throwing (`EPERM`, as for `ps` where it may not run).
 */
export const printedBy = (program: string, args: readonly string[]): Promise<string> =>
  new Promise((done) => {
    try {
      execFile(program, [...args], { timeout: 3000, windowsHide: true, maxBuffer: 1024 * 1024 }, (_error, out) => done(typeof out === 'string' ? out : ''));
    } catch {
      done('');
    }
  });

const SCRIPTS: ReadonlySet<string> = new Set(['node', 'deno', 'bun', 'python', 'python3', 'ruby', 'perl', 'php', 'sh', 'bash', 'zsh']);
/** Names that alone do not tell a program in front from the shell at its prompt (`sh` may be any of them); the last starts the shell. */
const SHELLS: ReadonlySet<string> = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'spawn-helper']);
/** A command as a person would name it: `pnpm dev` for `node /usr/local/bin/pnpm dev`. */
export function commandName(args: string): string {
  const [first = '', ...rest] = args.trim().split(/\s+/);
  const program = shellName(first).replace(/^-/, '');
  const [script, ...more] = rest;
  const words = SCRIPTS.has(program.replace(/[\d.]+$/, '')) && script !== undefined && !script.startsWith('-') && /[\\/]/.test(script) ? [shellName(script), ...more] : [program, ...rest];
  const name = words.join(' ');
  return name.length > 80 ? `${firstOf(name, 79)}…` : name;
}

/** Why a wait came back. */
export type Settled = 'until' | 'quiet' | 'time' | 'ended' | 'stopped';

export class Terminal {
  readonly id: string;
  readonly n: number;
  readonly project: string;
  readonly by: 'person' | 'agent';
  readonly session: string | undefined;
  readonly unconfined: boolean;
  readonly agreed: boolean;
  readonly shell: string;
  readonly screen: Screen;
  readonly opened = new Date().toISOString();
  readonly #opening: Opening;
  readonly #pty: IPty;
  readonly #writeNoMore: () => void;
  readonly #tell: (event: TerminalEvent) => void;
  /** Characters given to the screen and not yet drawn on it. */
  #undrawn = 0;
  /** Not read for now: too much waits to be drawn (`full`), or it prints without end (`pace`). */
  readonly #held = new Set<'full' | 'pace'>();
  readonly #pace = new Pace((on) => this.#hold('pace', on), () => (this.#following.size > 0 ? SEEN : UNSEEN));
  readonly #following = new Set<Following>();
  readonly #waiting = new Set<() => void>();
  /** When it last printed, or was opened, by a clock that is never set; and as told to faces. */
  #printedAt = performance.now();
  #printed: string | undefined;
  #printedTimer: ReturnType<typeof setTimeout> | undefined;
  /** What the system says runs in front; undefined at the prompt, or not looked at yet. */
  #front: string | undefined;
  #looked: string | undefined;
  #entered = false;
  /** It is being asked what runs in front; `again`: something changed since it was asked. */
  #asking: 'once' | 'again' | undefined;
  #lookTimer: ReturnType<typeof setTimeout> | undefined;
  #exited: { readonly code: number; readonly signal?: number } | undefined;
  #given: string | undefined;
  #taken = false;
  #takes = 0;
  #using: Using | undefined;
  #uses = 0;
  #usedTimer: ReturnType<typeof setTimeout> | undefined;
  #over: Promise<void> | undefined;
  #gone!: () => void;
  readonly #ending = new Promise<void>((done) => (this.#gone = done));

  constructor(id: string, n: number, opening: Opening, tell: (event: TerminalEvent) => void) {
    this.id = id;
    this.n = n;
    this.project = opening.project;
    this.by = opening.by;
    this.session = opening.session;
    this.unconfined = opening.unconfined === true;
    this.agreed = opening.agreed === true;
    this.shell = shellName(opening.shell);
    this.#opening = opening;
    this.#given = opening.name;
    this.#tell = tell;
    const cols = clamp(opening.cols, 2, 500, 120);
    const rows = clamp(opening.rows, 1, 200, 40);
    this.screen = new Screen({ cols, rows, reply: (data) => this.#send(data), ...(opening.on === undefined ? {} : { there: true }) });
    this.screen.onChange = () => this.#changed();
    const [program, ...args] = opening.start.argv;
    const env = Object.fromEntries(Object.entries(opening.start.env).filter((entry): entry is [string, string] => entry[1] !== undefined));
    this.#pty = pty().spawn(program!, args, { name: 'xterm-256color', cols, rows, cwd: opening.on === undefined ? opening.cwd : homedir(), env, ...(process.platform === 'win32' ? { useConptyDll: true } : {}) });
    this.#writeNoMore = writtenWhileOpen(this.#pty);
    this.#pty.onData((data) => this.#take(data));
    this.#pty.onExit(({ exitCode, signal }) => {
      opening.on?.done?.();
      // The last of what it printed is drawn first.
      this.screen.write('', () => {
        this.#exited = { code: exitCode, ...(signal === undefined || signal === 0 ? {} : { signal }) };
        clearTimeout(this.#lookTimer);
        this.#front = undefined;
        this.#gone();
        this.#wake();
        this.#changed();
      });
    });
    this.#lookSoon();
  }

  get exited(): { readonly code: number; readonly signal?: number } | undefined {
    return this.#exited;
  }
  /** The person has its keyboard. */
  get taken(): boolean {
    return this.#taken;
  }
  /** How often the person took it. */
  get takes(): number {
    return this.#takes;
  }
  /** Milliseconds since it last printed something; since it was opened, when it never did. */
  get quiet(): number {
    return performance.now() - this.#printedAt;
  }
  /** Whether a program is in front: by the shell's own marks when it gives them, else as the system says. */
  get busy(): boolean {
    if (this.#exited !== undefined) return false;
    return this.screen.at === 'unknown' ? this.#front !== undefined : this.screen.at === 'running';
  }
  /** What runs in front: as it was entered, when the shell says so; else as the system names it. */
  get front(): string | undefined {
    if (!this.busy) return undefined;
    return (this.screen.at === 'running' ? this.screen.command?.line : undefined) ?? this.#front;
  }

  view(): TerminalView {
    const { screen } = this;
    const command = screen.command;
    const ran = this.by === 'agent' ? command?.line.split('\n')[0] : undefined;
    const name = this.#given ?? this.front ?? ran ?? this.shell;
    const cwd = screen.cwd ?? this.#opening.cwd;
    return {
      id: this.id,
      n: this.n,
      project: this.project,
      by: this.by,
      ...(this.session === undefined ? {} : { session: this.session }),
      name: name.length > 80 ? `${firstOf(name, 79)}…` : name,
      shell: this.shell,
      ...(screen.title.trim() === '' ? {} : { title: firstOf(screen.title.trim(), 120) }),
      ...(this.#opening.on === undefined ? {} : { on: this.#opening.on.server }),
      cwd,
      busy: this.busy,
      ...(command?.code === undefined || this.busy ? {} : { code: command.code }),
      full: screen.full,
      cols: screen.cols,
      rows: screen.rows,
      confined: this.#opening.confined,
      ...(this.#opening.why === undefined ? {} : { why: this.#opening.why }),
      opened: this.opened,
      ...(this.#printed === undefined ? {} : { printed: this.#printed }),
      ...(this.#exited === undefined ? {} : { exited: this.#exited }),
      taken: this.#taken,
      ...(this.#using === undefined ? {} : { using: this.#using }),
    };
  }

  /** What the person types. Into a terminal of the agent's, it takes it over. */
  type(data: string): void {
    if (this.#exited !== undefined) return;
    if (this.by === 'agent' && !this.#taken) {
      this.#taken = true;
      this.#takes += 1;
      this.#tell({ kind: 'took', terminal: this });
      this.#changed();
    }
    this.#send(data);
  }

  /** What the agent types: the hands have asked the lock, and looked at who has the keyboard. */
  enter(data: string): void {
    this.#send(data);
  }

  giveBack(): void {
    if (!this.#taken) return;
    this.#taken = false;
    this.#tell({ kind: 'gave', terminal: this });
    this.#changed();
  }

  rename(name: string): void {
    this.#given = name.trim() === '' ? undefined : firstOf(name.trim(), 80);
    this.#changed();
  }

  resize(cols: number, rows: number): void {
    const to = { cols: clamp(cols, 2, 500, this.screen.cols), rows: clamp(rows, 1, 200, this.screen.rows) };
    if (this.#exited !== undefined || (to.cols === this.screen.cols && to.rows === this.screen.rows)) return;
    // In its place among the words, here and in every window: what was written for the old size is drawn at it.
    this.screen.write('', () => {
      this.screen.resize(to.cols, to.rows);
      for (const one of this.#following) one.control(to);
      try {
        this.#pty.resize(to.cols, to.rows);
      } catch {
        // It ended meanwhile.
      }
      this.#changed();
    });
  }

  clear(): void {
    this.screen.write('', () => {
      this.screen.clear();
      for (const one of this.#following) one.control({ cleared: true });
    });
    this.#pty.clear();
  }

  /**
   * Follows it: a picture of the screen first, then what the program writes, nothing missing and nothing twice. Gives
   * back how to say what was drawn, and how to stop.
   */
  follow(tell: (event: Told) => void): Pick<Following, 'seen' | 'close'> {
    const following = new Following({
      tell,
      picture: (whole) => ({ screen: this.screen.snapshot(whole ? undefined : 0), cols: this.screen.cols, rows: this.screen.rows, whole }),
      quietFor: () => (this.#undrawn > 0 ? 0 : this.quiet),
    });
    let closed = false;
    // Where the words given so far are drawn, and none after them.
    this.screen.write('', () => {
      if (closed) return;
      this.#following.add(following);
      following.begin();
    });
    return {
      seen: (characters) => following.seen(characters),
      close: () => {
        closed = true;
        this.#following.delete(following);
        following.close();
      },
    };
  }

  /** The agent uses it: marked while it does and for a moment after. Returns: done. */
  use(how: Using): () => void {
    this.#uses += 1;
    this.#using = how;
    clearTimeout(this.#usedTimer);
    this.#changed();
    let over = false;
    return () => {
      if (over) return;
      over = true;
      this.#uses -= 1;
      if (this.#uses > 0) return;
      this.#usedTimer = setTimeout(() => {
        this.#using = undefined;
        this.#changed();
      }, USED_MS);
      this.#usedTimer.unref();
    };
  }

  mark(): Mark {
    return this.screen.mark();
  }

  /**
   * Waits until `until` holds, or nothing was printed for `quietMs`, or the shell ended, at most `maxMs`. Looked at as
   * the program prints; no time is counted while no one waits.
   */
  settled(how: { readonly until?: () => boolean; readonly quietMs?: number; readonly maxMs: number; readonly signal?: AbortSignal }): Promise<Settled> {
    const began = performance.now();
    return new Promise((done) => {
      let quiet: ReturnType<typeof setTimeout> | undefined;
      let again: ReturnType<typeof setTimeout> | undefined;
      let lookedAt = -Infinity;
      const finish = (why: Settled): void => {
        clearTimeout(quiet);
        clearTimeout(again);
        clearTimeout(most);
        this.#waiting.delete(look);
        how.signal?.removeEventListener('abort', stopped);
        done(why);
      };
      const stopped = (): void => finish('stopped');
      const look = (): void => {
        if (this.#exited !== undefined) return finish('ended');
        if (how.until !== undefined) {
          const since = performance.now() - lookedAt;
          if (since >= 20) {
            lookedAt = performance.now();
            if (how.until()) return finish('until');
          } else again ??= setTimeout(() => ((again = undefined), look()), 20 - since);
        }
        if (how.quietMs === undefined) return;
        clearTimeout(quiet);
        const silent = Math.min(this.quiet, performance.now() - began);
        if (silent >= how.quietMs) return finish('quiet');
        quiet = setTimeout(look, how.quietMs - silent);
      };
      const most = setTimeout(() => finish('time'), how.maxMs);
      how.signal?.addEventListener('abort', stopped, { once: true });
      if (how.signal?.aborted === true) return stopped();
      this.#waiting.add(look);
      look();
    });
  }

  /** Ends the shell and what runs in it; settles once it has ended. What the person put beyond a terminal's end (nohup) is left to them. */
  end(): Promise<void> {
    this.#over ??= this.#end();
    return this.#over;
  }

  #send(data: string): void {
    if (this.#exited !== undefined || data === '') return;
    this.#pty.write(data);
    if (/[\r\n]/.test(data)) {
      this.#entered = true;
      clearTimeout(this.#lookTimer);
      this.#lookTimer = undefined;
      this.#lookSoon(LOOK_MS);
    }
  }

  #hold(why: 'full' | 'pace', on: boolean): void {
    const was = this.#held.size > 0;
    if (on) this.#held.add(why);
    else this.#held.delete(why);
    const is = this.#held.size > 0;
    if (is === was || this.#exited !== undefined) return;
    if (is) this.#pty.pause();
    else this.#pty.resume();
  }

  #take(data: string): void {
    this.#undrawn += data.length;
    if (this.#undrawn > FULL) this.#hold('full', true);
    this.screen.write(data, () => {
      this.#undrawn -= data.length;
      if (this.#undrawn < ROOM) this.#hold('full', false);
      this.#pace.took(data.length);
      this.#printedAt = performance.now();
      for (const one of this.#following) one.push(data);
      this.#wake();
      this.#lookSoon();
      // That it prints is told at the start, now and then while it goes on, and when it has stopped.
      this.#printedTimer ??= setTimeout(() => {
        this.#printedTimer = undefined;
        this.#printed = new Date(Date.now() - this.quiet).toISOString();
        this.#changed();
      }, this.#printed === undefined || Date.now() - Date.parse(this.#printed) > PRINTED_MS ? CHANGED_MS : PRINTED_MS);
    });
  }

  #wake(): void {
    for (const look of [...this.#waiting]) look();
  }

  #changed(): void {
    this.#tell({ kind: 'changed', project: this.project });
  }

  #lookSoon(after = this.#unsure ? UNSURE_MS : LOOK_MS): void {
    this.#lookTimer ??= setTimeout(() => {
      this.#lookTimer = undefined;
      void this.#look();
    }, after);
  }

  /** Of a name the shell has too, nothing more is known: a script run by the same shell, say. */
  #named(name: string): string | undefined {
    const own = shellName(name).replace(/^-/, '');
    return this.shell === own || SHELLS.has(own) ? undefined : commandName(name);
  }
  /** Something runs in front under the shell's own name: that name stays when it ends. */
  get #unsure(): boolean {
    return this.#front !== undefined && this.#looked !== undefined && this.#named(this.#looked) === undefined;
  }

  /**
   * What runs in front, asked of the system: only after something was printed or entered, and the whole answer only
   * when the program's name changed since, or tells nothing. Asked once at a time: on a busy computer an answer can take
   * longer than the program runs, and would stand for what was asked after it. On Windows the system does not say which
   * program a console waits for.
   */
  async #look(): Promise<void> {
    // What runs on a server is not among this computer's.
    if (this.#exited !== undefined || process.platform === 'win32' || this.#opening.on !== undefined) return;
    if (this.#asking !== undefined) return void (this.#asking = 'again');
    let name: string;
    try {
      name = this.#pty.process;
    } catch {
      return;
    }
    if (name === this.#looked && !this.#entered && !this.#unsure) return;
    this.#looked = name;
    this.#entered = false;
    this.#asking = 'once';
    const listed = await this.#processes();
    const again = (this.#asking as 'once' | 'again') === 'again';
    this.#asking = undefined;
    if (this.#exited !== undefined) return;
    if (again) this.#lookSoon(LOOK_MS);
    const rows = listed.map((line) => /^\s*(\d+)\s+(-?\d+)\s+(-?\d+)\s+(.*)$/.exec(line)).filter((found) => found !== null);
    const front = rows.filter((row) => row[2] === row[3]);
    const leader = front.find((row) => row[1] === row[2]) ?? front[0];
    const own = this.#opening.start.argv;
    const atShell = leader === undefined || Number(leader[1]) === this.#pty.pid || (leader[4] ?? '') === own.slice(-(own.length - own.indexOf(this.#opening.shell))).join(' ');
    // The system's list says nothing (it may not be asked here): the name alone, as the terminal has it.
    const now = listed.length === 0 ? this.#named(name) : atShell ? undefined : commandName(leader[4]!);
    if (now === this.#front) return;
    this.#front = now;
    this.#wake();
    this.#changed();
  }

  /** The processes whose terminal this is: process, group, the group in front, the command. */
  async #processes(): Promise<string[]> {
    const tty = (this.#pty as unknown as { ptsName?: string }).ptsName?.replace(/^\/dev\//, '');
    if (tty === undefined || tty === '') return [];
    return (await printedBy('ps', ['-ww', '-t', tty, '-o', 'pid=,pgid=,tpgid=,args='])).split('\n').filter((line) => line.trim() !== '');
  }

  async #end(): Promise<void> {
    this.#writeNoMore();
    clearTimeout(this.#lookTimer);
    clearTimeout(this.#printedTimer);
    clearTimeout(this.#usedTimer);
    for (const one of this.#following) one.close();
    this.#following.clear();
    this.#pace.end();
    if (this.#exited === undefined) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const over = (): Promise<unknown> => Promise.race([this.#ending, new Promise((done) => (timer = setTimeout(done, GRACE_MS)))]).finally(() => clearTimeout(timer));
      if (process.platform === 'win32') {
        await closedAlone(this.#pty, async () => {
          // A console that closes tells what runs in it. What the agent left is ended before: once the shell is gone, nothing says what it had started.
          if (this.by === 'agent' && this.#exited === undefined && this.#pty.pid > 0) await endShell(this.#pty.pid, this.#opening.shell);
          if (this.#exited === undefined) this.#pty.kill();
        });
        await over();
      } else {
        // Everything on this terminal is told it is going; what the agent left that does not listen is ended.
        const all = (await this.#processes()).map((line) => Number(/^\s*(\d+)/.exec(line)?.[1])).filter((pid) => Number.isInteger(pid) && pid > 1);
        const signal = (pids: readonly number[], how: NodeJS.Signals): void => {
          for (const pid of pids) {
            try {
              process.kill(pid, how);
            } catch {
              // Gone already.
            }
          }
        };
        signal([...new Set([...all, this.#pty.pid])], 'SIGHUP');
        await over();
        if (this.#exited === undefined) signal([this.#pty.pid], 'SIGKILL');
        if (this.by === 'agent') signal(all, 'SIGKILL');
        (this.#pty as unknown as { destroy?: () => void }).destroy?.();
      }
    }
    this.#wake();
  }
}

export class Terminals {
  readonly #all = new Map<string, Terminal>();
  /** The next number, by project. */
  readonly #next = new Map<string, number>();
  readonly #listeners = new Set<(event: TerminalEvent) => void>();
  readonly #changedNow = new Set<string>();
  #changedTimer: ReturnType<typeof setTimeout> | undefined;
  #opened = 0;

  /** Opens one; throws, saying why, when it cannot be. */
  open(opening: Opening): Terminal {
    if (opening.on === undefined && (!existsSync(opening.cwd) || !statSync(opening.cwd).isDirectory())) throw new Error(`there is no folder ${opening.cwd}`);
    const live = this.list(opening.project).filter((one) => one.exited === undefined);
    if (opening.by === 'person' && [...this.#all.values()].filter((one) => one.by === 'person' && one.exited === undefined).length >= MOST_PERSON) throw new Error(`${String(MOST_PERSON)} terminals are open, the most there can be`);
    if (opening.by === 'agent' && live.filter((one) => one.session === opening.session).length >= MOST_AGENT) throw new Error(`${String(MOST_AGENT)} of your terminals are open, the most there can be; close one`);
    const n = this.#next.get(opening.project) ?? 1;
    let made: Terminal;
    try {
      made = new Terminal(`t${String(this.#opened + 1)}`, n, opening, (event) => this.#heard(event));
    } catch (error) {
      throw new Error(`a terminal cannot be opened here: ${error instanceof Error ? error.message : String(error)}`);
    }
    this.#opened += 1;
    this.#next.set(opening.project, n + 1);
    this.#all.set(made.id, made);
    const ended = this.list(opening.project).filter((one) => one.by === 'agent' && one.session === opening.session && one.exited !== undefined);
    if (opening.by === 'agent') for (const old of ended.slice(0, Math.max(0, ended.length - MOST_ENDED))) void this.close(old.id, 'session');
    this.#heard({ kind: 'changed', project: opening.project });
    return made;
  }

  get(id: string): Terminal | undefined {
    return this.#all.get(id);
  }

  /** A project's, by number. */
  find(project: string, n: number): Terminal | undefined {
    return this.list(project).find((one) => one.n === n);
  }

  /** Every one, or a project's, in the order they were opened. */
  list(project?: string): readonly Terminal[] {
    const all = [...this.#all.values()];
    return project === undefined ? all : all.filter((one) => one.project === project);
  }

  /** Ends one and takes it out of the list; its number is not used again. */
  async close(id: string, by: 'person' | 'agent' | 'session' = 'person'): Promise<void> {
    const one = this.#all.get(id);
    if (one === undefined) return;
    this.#all.delete(id);
    this.#heard({ kind: 'closed', terminal: one, by });
    this.#heard({ kind: 'changed', project: one.project });
    await one.end();
    one.screen.dispose();
  }

  /** A session is closing: its agent's terminals end with it. */
  async endOf(session: string): Promise<void> {
    await Promise.all([...this.#all.values()].filter((one) => one.session === session).map((one) => this.close(one.id, 'session')));
  }

  on(listener: (event: TerminalEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  /** The agent does something in a terminal, or wants the person to see it. */
  tell(event: Extract<TerminalEvent, { kind: 'acts' | 'show' }>): void {
    this.#heard(event);
  }

  async closeAll(): Promise<void> {
    await Promise.all([...this.#all.keys()].map((id) => this.close(id, 'session')));
    clearTimeout(this.#changedTimer);
    this.#listeners.clear();
  }

  #heard(event: TerminalEvent): void {
    if (event.kind !== 'changed') {
      for (const listener of this.#listeners) listener(event);
      return;
    }
    this.#changedNow.add(event.project);
    this.#changedTimer ??= setTimeout(() => {
      this.#changedTimer = undefined;
      const projects = [...this.#changedNow];
      this.#changedNow.clear();
      for (const project of projects) for (const listener of this.#listeners) listener({ kind: 'changed', project });
    }, CHANGED_MS);
  }
}
