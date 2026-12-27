/**
 * What the presets are tried with against the real programs (`main.ts`): a report in which each step prints what it saw,
 * the agent's hands on the services, a session whose model says what it is told to, and programs opened and closed.
 */

import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, createReadStream, existsSync, lstatSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { homedir, tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { lockOf, openedTo, placesFor, type Confinement, type Environment } from '@sccode/hands';
import type { Home } from '@sccode/home/store';
import type { Answer, HandResult } from '@sccode/kernel';

import { openConnections, type Connections } from '../connect.ts';
import { foldersTo } from '../prompt.ts';
import { serviceHands } from '../servicehands.ts';
import { openSession } from '../session.ts';

export const WINDOWS = process.platform === 'win32';
export const MAC = process.platform === 'darwin';
export const LINUX = process.platform === 'linux';

export const pause = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
const seconds = (from: number): string => `${((Date.now() - from) / 1000).toFixed(1)} s`;

/** The beginning and the end of what is long. */
export const cut = (text: string, most = 1800): string => (text.length <= most ? text : `${text.slice(0, Math.round(most * 0.7))}\n… ${String(text.length - most)} characters more …\n${text.slice(-Math.round(most * 0.3))}`);

export interface Report {
  /** One step; what it throws is a failure of it, and the next one is taken all the same. */
  step(title: string, work: () => Promise<void>): Promise<void>;
  /** What was seen. */
  saw(what: string, text: string, most?: number): void;
  /** Whether something is as it has to be. */
  holds(what: string, is: boolean): void;
  /** Prints it all once more, a line each; whether all of it held. */
  end(): boolean;
}

export function openReport(): Report {
  const lines: string[] = [];
  let bad = 0;
  // Behind a bar, no line of a program's is read as one of the runner's own commands.
  const print = (text: string): void => void process.stdout.write(`${text.split(/\r?\n/).map((line) => `   | ${line}`).join('\n')}\n`);
  const holds = (what: string, is: boolean): void => {
    if (!is) bad += 1;
    lines.push(`${is ? 'ok    ' : 'FAILED'} ${what}`);
    process.stdout.write(`${is ? 'ok    ' : 'FAILED'} ${what}\n`);
  };
  return {
    async step(title, work) {
      const began = Date.now();
      process.stdout.write(`\n=== ${title}\n`);
      lines.push(`--- ${title}`);
      try {
        await work();
      } catch (error) {
        holds(`${title}: ${(error as Error).message.split('\n')[0]!}`, false);
        print(cut((error as Error).stack ?? String(error)));
      }
      process.stdout.write(`    (${seconds(began)})\n`);
    },
    saw(what, text, most) {
      process.stdout.write(`  ${what}:\n`);
      print(cut(text.trim() === '' ? '(nothing)' : text.trimEnd(), most));
    },
    holds,
    end() {
      process.stdout.write(`\n=== All of it, on ${process.platform}\n${lines.join('\n')}\n`);
      return bad === 0;
    },
  };
}

export interface Ran {
  readonly ok: boolean;
  readonly text: string;
}
/** A program run to its end, with all it printed. */
export function ran(argv: readonly string[], more: { readonly env?: Environment; readonly cwd?: string; readonly ms?: number } = {}): Ran {
  const run = spawnSync(argv[0]!, argv.slice(1), { encoding: 'utf8', timeout: more.ms ?? 120_000, maxBuffer: 64 * 1024 * 1024, ...(more.env === undefined ? {} : { env: more.env as NodeJS.ProcessEnv }), ...(more.cwd === undefined ? {} : { cwd: more.cwd }) });
  const how = run.error === undefined ? (run.status === 0 ? '' : `\n(exit code ${String(run.status ?? run.signal)})`) : `\n(${run.error.message})`;
  return { ok: run.status === 0, text: `${run.stdout ?? ''}${run.stderr ?? ''}${how}` };
}
export const must = (argv: readonly string[], more: Parameters<typeof ran>[1] = {}): string => {
  const { ok, text } = ran(argv, more);
  if (!ok) throw new Error(`${argv.join(' ')}\n${cut(text)}`);
  return text;
};

/** A file from one of the addresses it is at, taken only as the one it is known to be. */
export async function bring(from: readonly string[], sha256: string, to: string): Promise<void> {
  const why: string[] = [];
  for (const address of from) {
    const got = ran(['curl', '-fsSL', '--retry', '4', '--retry-all-errors', '--connect-timeout', '20', '-o', `${to}.part`, address], { ms: 15 * 60_000 });
    if (!got.ok) {
      why.push(`${address}: ${got.text.trim()}`);
      continue;
    }
    const hash = createHash('sha256');
    for await (const piece of createReadStream(`${to}.part`)) hash.update(piece as Buffer);
    const is = hash.digest('hex');
    if (is === sha256) return renameSync(`${to}.part`, to);
    why.push(`${address}: its sha256 is ${is}, not ${sha256}`);
    rmSync(`${to}.part`);
  }
  throw new Error(why.join('\n'));
}

/** What an archive holds, put into a folder, by what each system has for it. */
export function unpack(archive: string, into: string): void {
  mkdirSync(into, { recursive: true });
  if (archive.endsWith('.7z')) must(['7z', 'x', '-y', `-o${into}`, archive], { ms: 10 * 60_000 });
  else if (WINDOWS) must([join(process.env['SystemRoot'] ?? 'C:\\Windows', 'System32', 'tar.exe'), '-xf', archive, '-C', into], { ms: 15 * 60_000 });
  else if (archive.endsWith('.dmg')) {
    const at = join(tmpdir(), `volume-${basename(archive)}`);
    must(['hdiutil', 'attach', '-nobrowse', '-readonly', '-noverify', '-mountpoint', at, archive], { ms: 5 * 60_000 });
    try {
      for (const name of readdirSync(at).filter((one) => one.endsWith('.app'))) must(['ditto', join(at, name), join(into, name)], { ms: 10 * 60_000 });
    } finally {
      ran(['hdiutil', 'detach', '-force', at]);
    }
  } else if (archive.endsWith('.zip')) must(MAC ? ['ditto', '-xk', archive, into] : ['unzip', '-q', '-o', archive, '-d', into], { ms: 10 * 60_000 });
  else must(['tar', '-xf', archive, '-C', into], { ms: 15 * 60_000 });
}

/** The environment with these folders first on its PATH, or with them alone. */
export function withPath(env: Environment, folders: readonly string[], alone = false): Environment {
  const name = Object.keys(env).find((one) => one.toUpperCase() === 'PATH') ?? 'PATH';
  return { ...env, [name]: [...folders, ...(alone ? [] : [env[name] ?? ''])].join(WINDOWS ? ';' : ':') };
}

export interface Parts {
  readonly home: Home;
  readonly project: string;
  readonly confinement: Confinement;
  readonly env: Environment;
}

export type Call = (name: 'list' | 'add' | 'change' | 'test' | 'remove', args?: object) => Promise<Ran>;

/** The agent's hands on the services, on a computer that has this environment; what the person is asked is answered with yes. */
export function handsOn({ home, project, confinement, env }: Parts): { readonly call: Call; readonly connections: Connections } {
  const connections = openConnections({ home, confinement, now: () => new Date(), folders: foldersTo, running: () => [], changed: () => undefined, env });
  const places = placesFor({ project, home: home.root });
  const lock = lockOf({ places, confinement, mode: () => 'ask', ask: async () => true });
  const hands = serviceHands({ connections, project, lock, confine: (argv, writes) => confinement.wrap(argv, openedTo(places, writes)), again: () => undefined });
  return {
    connections,
    async call(name, args = {}) {
      const done: HandResult = await hands.find((one) => one.name === `service.${name}`)!.run(args, { signal: new AbortController().signal, call: 'c1.1.1', gate: () => undefined, live: () => undefined });
      return { ok: done.ok, text: done.text ?? '' };
    },
  };
}

/** `sccode call <name> '<json>'`, as the agent writes it. */
export const calling = (name: string, args: object = {}): string => {
  const json = JSON.stringify(args);
  if (json.includes("'")) throw new Error(`a single quote ends the word it is in: ${json}`);
  return `sccode call ${name} '${json}'`;
};

export interface Working {
  /** One command of the agent's, in a turn of its own. */
  run(command: string, more?: { readonly unconfined?: boolean }): Promise<Ran & { readonly pictures: readonly string[] }>;
  close(): Promise<void>;
}
/** A session with everything of its own but the model. */
export function working({ home, project, confinement, env }: Parts, connections: Connections): Working {
  let step: { readonly command: string; readonly unconfined?: boolean } | undefined;
  const cost = { in: 10, out: 1 };
  const session = openSession({
    home, project, connections, confinement, env, snapshots: false, timeZone: 'UTC', mode: 'trust', ask: async () => true,
    model: {
      ask: async (): Promise<Answer> => {
        const args = step;
        step = undefined;
        return args === undefined ? { said: [{ type: 'text', text: 'Done.' }], calls: [], cost, finish: 'end' } : { said: [], calls: [{ tool: 'shell', args }], cost, finish: 'calls' };
      },
    },
  });
  return {
    async run(command, more = {}) {
      step = { command, ...more };
      const before = session.lines().length;
      const end = await session.send('Go on.');
      if (end.reason !== 'done') throw new Error(`the turn ended with ${JSON.stringify(end)}`);
      const results = session.lines().slice(before).flatMap((line) => (line.kind === 'result' && /^c\d+\.\d+$/.test(line.call) ? [line] : []));
      if (results.length !== 1) throw new Error(`${String(results.length)} results of one command`);
      const { ok, text, parts = [] } = results[0]!;
      const words = text ?? parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('\n');
      return {
        // One that went on in the background has not been answered.
        ok: ok && !/^\(still running after /m.test(words),
        text: words,
        pictures: parts.flatMap((part) => (part.type === 'image' ? [join(session.folder.files, basename(part.path))] : [])),
      };
    },
    close: () => session.close(),
  };
}

export interface Opened {
  /** How it ended, when it has. */
  gone(): string | undefined;
  printed(): string;
  /** As the system closes a program: asked, then ended. */
  close(): Promise<void>;
}
/** A program that stays open, as the person opens it: outside sccode and its sandbox. */
export function opened(argv: readonly string[], env: Environment, cwd: string, log: string): Opened {
  const file = openSync(log, 'a');
  const child = spawn(argv[0]!, argv.slice(1), { cwd, env: env as NodeJS.ProcessEnv, stdio: ['ignore', file, file], detached: !WINDOWS });
  closeSync(file);
  let how: string | undefined;
  child.on('error', (error) => (how = error.message));
  child.on('exit', (code, signal) => (how = `exit code ${String(code ?? signal)}`));
  const over = async (ms: number): Promise<boolean> => {
    for (const end = Date.now() + ms; how === undefined && Date.now() < end; ) await pause(200);
    return how !== undefined;
  };
  const signal = (name: NodeJS.Signals): void => {
    try {
      process.kill(-child.pid!, name);
    } catch {
      // Over already.
    }
  };
  return {
    gone: () => how,
    printed: () => (existsSync(log) ? readFileSync(log, 'utf8') : ''),
    async close() {
      if (how !== undefined) return;
      if (WINDOWS) ran(['taskkill', '/PID', String(child.pid), '/T']);
      else signal('SIGTERM');
      if (await over(15_000)) return;
      if (WINDOWS) ran(['taskkill', '/PID', String(child.pid), '/T', '/F']);
      else signal('SIGKILL');
      await over(15_000);
    },
  };
}

/** Whether something listens at a port of this computer. */
export const listens = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const socket = connect({ port, host: '127.0.0.1' });
    const say = (is: boolean): void => (socket.destroy(), done(is));
    socket.setTimeout(2000, () => say(false)).once('connect', () => say(true)).once('error', () => say(false));
  });
/** Who listens at these ports, as the system says. */
export function whoListens(ports: readonly number[]): string {
  const all = WINDOWS ? ran(['netstat', '-ano', '-p', 'TCP']) : ran(MAC ? ['lsof', '-nP', '-iTCP', '-sTCP:LISTEN'] : ['ss', '-ltnp']);
  return all.text.split(/\r?\n/).filter((line) => ports.some((port) => new RegExp(`:${String(port)}\\s`).test(line)) && !/ESTABLISHED|TIME_WAIT/.test(line)).join('\n');
}

/** What a command that went on in the background printed in the end. */
export async function inTheEnd({ text }: Ran, ms: number, last = /\S/): Promise<string> {
  const file = /whole output is in (.+?\.txt)/.exec(text)?.[1];
  if (file === undefined) return text;
  const printed = (): string => (existsSync(file) ? readFileSync(file, 'utf8').trim() : '');
  const took = await until(() => last.test(printed()), ms);
  return `${took === undefined ? `not over ${String(ms / 1000)} s later` : `${took} later`}:\n${printed()}`;
}

/** Looks again until it is so; how long that took, or undefined when it never was. */
export async function until(is: () => boolean | Promise<boolean>, ms: number, every = 500): Promise<string | undefined> {
  for (const began = Date.now(); Date.now() - began < ms; await pause(every)) if (await is()) return seconds(began);
  return undefined;
}

/** What a program writes in for itself, and how deep it is looked into. */
const KEPT: readonly (readonly [string, number])[] = [
  ['', 1], ['.local', 4], ['.config', 3], ['.cache', 2],
  ['Library/Application Support', 3], ['Library/Caches', 1], ['Library/Preferences', 1],
  ['AppData/Local', 3], ['AppData/Roaming', 4],
];
/** What is new in the person's folder since then: each thing once, not what is in it. Names only. */
export function madeSince(since: number, user = homedir()): string {
  const made = new Set<string>();
  const look = (folder: string, deep: number): void => {
    let names: string[] = [];
    try {
      names = readdirSync(folder);
    } catch {
      return;
    }
    for (const name of names) {
      const path = join(folder, name);
      try {
        const found = lstatSync(path);
        if (found.birthtimeMs >= since) made.add(`${path.replace(user, '~')}${found.isDirectory() ? '/' : ''} ${(found.mode & 0o777).toString(8)}`);
        else if (found.isDirectory() && deep > 1) look(path, deep - 1);
      } catch {
        // Gone again.
      }
    }
  };
  for (const [folder, deep] of KEPT) look(join(user, folder), deep);
  return [...made].sort().slice(0, 60).join('\n');
}

/** The programs whose refusals are told of: many of the system's own live in sandboxes too. */
const OURS = /^(?:uvx?|python[\d.]*|blender|godot|git|curl|node|bash|z?sh|ditto|install_name_tool)\b/i;
/** What the sandbox refused since then: macOS keeps an account of it. */
export function refusedSince(since: number): string {
  if (!MAC) return '(no account of it is kept on this system)';
  const at = new Date(since - 1000);
  const two = (n: number): string => String(n).padStart(2, '0');
  const start = `${String(at.getFullYear())}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
  const { text } = ran(['sudo', '-n', 'log', 'show', '--start', start, '--style', 'compact', '--predicate', 'eventMessage CONTAINS "deny("'], { ms: 90_000 });
  // What is tried when the sandbox itself is looked at (`sccode-lock-`) is refused on purpose.
  const lines = [...text.matchAll(/Sandbox: (.+?)\(\d+\) (deny\(\d+\) .+)/g)].filter(([, program, what]) => OURS.test(program!) && !what!.includes('sccode-lock-')).map(([, program, what]) => `${program!}: ${what!}`);
  return [...new Set(lines)].slice(0, 40).join('\n');
}

/** What Windows noted of programs that crashed since then: which, in which of their parts, and how. */
export function crashedSince(since: number): string {
  if (!WINDOWS) return '(not asked on this system)';
  return ran(['powershell', '-NoProfile', '-Command', `Get-WinEvent -FilterHashtable @{ LogName = 'Application'; ProviderName = 'Application Error', 'Windows Error Reporting'; StartTime = [DateTimeOffset]::FromUnixTimeMilliseconds(${String(since)}).LocalDateTime } -ErrorAction SilentlyContinue | Select-Object -First 4 | ForEach-Object { $_.Message }`], { ms: 60_000 }).text;
}

/** The processes whose command line is about it, with what started each. */
export const programsOf = (about: RegExp): string =>
  ran(WINDOWS ? ['powershell', '-NoProfile', '-Command', "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $_.CommandLine }"] : ['ps', '-axww', '-o', 'pid,ppid,args']).text.split(/\r?\n/).filter((line) => about.test(line)).map((line) => line.slice(0, 400)).join('\n');

/** A picture of the whole screen, for what a program shows when it does not answer. */
export function pictured(to: string): string {
  const copy = `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b = [System.Windows.Forms.SystemInformation]::VirtualScreen; $i = New-Object System.Drawing.Bitmap $b.Width, $b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size); $i.Save('${to}')`;
  const { ok, text } = ran(WINDOWS ? ['powershell', '-NoProfile', '-Command', copy] : MAC ? ['screencapture', '-x', to] : ['import', '-window', 'root', to], { ms: 60_000 });
  return ok ? basename(to) : text;
}

/** What each part of the trial is given. */
export interface Stage extends Parts {
  readonly report: Report;
  readonly connections: Connections;
  readonly call: Call;
  /** For what is brought and unpacked; gone with the computer. */
  readonly work: string;
  /** What is kept of the run: pictures and what the programs printed. */
  readonly keep: string;
}
/** A real program: how it gets to its usual place, and what is tried with it. */
export interface Tried {
  /** Which are brought: the newest there is, and the oldest that will do. */
  readonly versions: Readonly<Record<'newest' | 'oldest', string>>;
  /** Puts it where people have it; the file it is started by. */
  readonly install: (version: string, work: string, bin: string) => Promise<string>;
  /** What the call that shows whether it answers says when it is closed. */
  readonly closed: RegExp;
  /** Before anything of it has been started here. */
  readonly first?: (stage: Stage) => Promise<void>;
  readonly tries: (stage: Stage, program: string) => Promise<void>;
}

/** Asked again until it is so, as an agent would: a service may still be starting. What came last, and how long it took. */
export async function again(ask: () => Promise<Ran>, ms: number, every = 3000): Promise<Ran & { readonly took: string }> {
  let last: Ran = { ok: false, text: '' };
  const began = Date.now();
  const took = await until(async () => (last = await ask()).ok, ms, every);
  return { ...last, took: took ?? `not in ${seconds(began)}` };
}
