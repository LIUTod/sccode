/**
 * `shell`: this computer's command line. Each call starts a new shell — nothing carries over, so
 * a command says where it runs — in the person's login environment, shut in by the lock. The output comes back as it
 * was; when it is long, all of it is kept in a file and the start and end come back with where the rest is.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

import { programAt } from '@sccode/home/store';
import type { Hand, HandResult } from '@sccode/kernel';

import { Allowed } from './allowed.ts';
import { emptied, endTogether, killGroup, leaves, noteGroup, remains } from './ending.ts';
import { fromLogin, fromRegistry, keptEnvironment, NOT_FOUND, ownEnvironment, type Environment } from './environment.ts';
import { toGate } from './gate.ts';
import { asWindows, bashOnWindows, withItsTools } from './gitbash.ts';
import { guarded } from './guard.ts';
import { Jobs, type JobHook, type Moving } from './jobs.ts';
import type { Library } from './library.ts';
import { KEEP_HEAD, lastOf, Output, said } from './output.ts';
import type { Action, Decision, Lock } from './lock/lock.ts';
import { foldersNamed, madeFor, refusedSaid } from './lock/opened.ts';
import { fromHome, writeVerdict } from './lock/places.ts';
import { dialectOf } from './lock/reading.ts';
import { paced } from './pace.ts';

export { killGroup };

export type { Environment };

export interface ShellSetup {
  readonly lock: Lock;
  /** Where a command runs when it names no folder. */
  readonly project: string;
  /** Where a long output is kept whole: the session's `files/`. */
  readonly files: string;
  /** The shell; the person's login shell by default. */
  readonly shell?: string;
  /** The environment; the person's login environment by default. */
  readonly env?: Environment;
  /** How long a shell that has exited may keep its output open before the call comes back. 1.5 s by default. */
  readonly linger?: number;
  /** The session's channel for `sccode` (or how to get it as it is now); without it, the command is not there. */
  readonly library?: Library | (() => Library | undefined);
  /** Seconds a command runs, when the model gives no timeout, before it goes on in the background. 120 by default. */
  readonly defaultTimeout?: number;
}

const DEFAULT_TIMEOUT_S = 120;
const MAX_TIMEOUT_S = 3600;

const parameters = {
  type: 'object',
  properties: {
    command: { type: 'string' },
    cwd: { type: 'string', description: 'Where it starts.' },
    timeout: { type: 'number', description: `Seconds before it is stopped, at most ${String(MAX_TIMEOUT_S)}. Without one, it goes on in the background after ${String(DEFAULT_TIMEOUT_S)} s.` },
    background: { type: 'boolean', description: 'For what runs long (a server): returns at once with a job id and its output\'s file; you are told when it ends.' },
    wake: { type: 'boolean', description: 'With background: a turn begins to tell you when it ends.' },
    writable: { type: 'array', items: { type: 'string' }, description: 'Folders outside the project it writes in. Asks the person.' },
    unconfined: { type: 'boolean', description: 'Outside the sandbox. Asks the person.' },
  },
  required: ['command'],
  additionalProperties: false,
} as const;

/**
 * The shell commands run in. Elsewhere, the person's own. On Windows, never cmd.exe by default: models write POSIX
 * shell, so Git for Windows' bash when it is there (`gitbash.ts`), otherwise PowerShell, which at least knows ls, cd
 * and pipes.
 */
export function defaultShell(platform: string = process.platform, env: Readonly<Record<string, string | undefined>> = process.env, exists: (path: string) => boolean = existsSync): string {
  if (platform === 'win32') return bashOnWindows(env, exists) ?? programAt('powershell', env, 'win32');
  const own = env['SHELL'];
  return own !== undefined && exists(own) ? own : '/bin/sh';
}

/**
 * PowerShell prints in the system's code page (936 in China) and hands other programs' input over in ASCII unless told
 * otherwise. Told on a line of its own; where there is no console to tell, the command runs all the same.
 */
const IN_UTF8 = 'try { [Console]::OutputEncoding = $OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch {}';
/**
 * PowerShell 5.1 gives a program its arguments without the quotes in them, and cmd.exe, which reads `sccode.cmd`, takes
 * an `&`, a `%` and the end of a line in them for its own. `sccode` is given JSON, so there it is this function: it
 * hands the arguments over whole in the environment (`sccode.mjs`), and what is piped to it as it comes; one that
 * failed is a failure to PowerShell too.
 */
const SCCODE = [
  'function sccode {',
  '[CmdletBinding(PositionalBinding = $false)]',
  'param([Parameter(ValueFromRemainingArguments = $true)] $Given, [Parameter(ValueFromPipeline = $true)] $Piped)',
  'begin { $all = @() }',
  'process { if ($MyInvocation.ExpectingInput) { $all += $Piped } }',
  'end {',
  '$env:SCCODE_ARGV = @($Given) -join [char]31;',
  'try { if ($MyInvocation.ExpectingInput) { $all | & sccode.cmd } else { & sccode.cmd } } finally { $env:SCCODE_ARGV = $null };',
  "if ($LASTEXITCODE -ne 0) { $ErrorActionPreference = 'SilentlyContinue'; $PSCmdlet.WriteError((New-Object System.Management.Automation.ErrorRecord (New-Object System.Exception 'not done'), 'sccode', 'NotSpecified', $null)) }",
  '} }',
].join(' ');
/**
 * A command that may leave something running: an `&` at a word's edge that is no `&&`, `|&`, `>&` or `&>`. Asked before a program is started
 * to look, so one too many (an `&` in quotes) costs a moment; one missed would run on unseen.
 */
export const LEAVES = /(?:(?<=\s)&|(?<![&<>|\\])&(?=[\s)}]|$))(?![&>])/;
/** `using` and `param` have to come before any other statement. */
const MUST_BE_FIRST = /^(?:\s|#[^\n]*\n)*(?:using\s|param\s*\(|\[CmdletBinding\b)/i;

/**
 * A command for Git's bash on Windows, so that it runs what was written. Started by a program of Windows, that bash
 * takes its arguments apart by rules of its own: of two strokes side by side (`\\`) it leaves one, and in a command that
 * begins with a drive it ends the argument at the first quote. What quotes it on the way there doubles only the strokes
 * before a quote and at the end, so all others are doubled here; the space in front has it quoted whatever it holds, and
 * is no drive.
 */
const forGitBash = (command: string): string => ` ${command.replace(/\\+(?![\\"]|$)/g, '$&$&')}`;

/**
 * How a shell is asked to run one command. zsh is asked to take two things as other shells do: a word that begins with
 * `=` (`echo ====`) and a pattern that matches nothing (`--include=*.ts`) stand as written, instead of ending the command.
 * `calls`: `sccode` is in reach, as the `sccode.cmd` it is on Windows.
 */
export function commandLine(shell: string, command: string, calls = false): { argv: string[]; verbatim: boolean } {
  if (/(?:^|[\\/])cmd(?:\.exe)?$/i.test(shell)) return { argv: [shell, '/d', '/s', '/c', `"${command}"`], verbatim: true };
  if (/(?:^|[\\/])(?:powershell|pwsh)(?:\.exe)?$/i.test(shell)) return { argv: [shell, '-NoProfile', '-Command', MUST_BE_FIRST.test(command) ? command : `${IN_UTF8}${calls ? `; ${SCCODE}` : ''}\n${command}`], verbatim: false };
  if (/(?:^|\/)zsh$/.test(shell)) return { argv: [shell, '-o', 'NO_EQUALS', '-o', 'NO_NOMATCH', '-c', command], verbatim: false };
  return { argv: [shell, '-c', /(?:^|[\\/])(?:ba)?sh\.exe$/i.test(shell) ? forGitBash(command) : command], verbatim: false };
}

const kept = keptEnvironment(ownEnvironment);
/** What this computer adds to it, as it is at each start of a program (`session/systemproxy.ts`: the system's proxy). */
let over: (env: Environment) => Environment = (env) => env;
export const layOver = (what: typeof over): void => void (over = what);

/** The person's environment as their own terminal has it (`environment.ts`). */
export const personsEnvironment = async (shell = defaultShell()): Promise<Environment> => over(await kept.now(() => (process.platform === 'win32' ? fromRegistry() : fromLogin(shell))));

/** A program was not found where the person's environment says to look: read again when it is next asked for, as it may have been installed since. */
export const programMissed = (): void => kept.missed();

/** For a command just started: it stands to the rest of the computer as `guard.ts` says, and one that found no program of its name has the environment read again. */
function begun(child: ChildProcess): void {
  guarded(child);
  child.once('exit', (code) => void (code === NOT_FOUND && kept.missed()));
}

export interface ShellHand extends Hand {
  /** This session's background jobs. */
  readonly jobs: Jobs;
  /** The person moves the command a call runs to the background: the call comes back, the command goes on as a job. False when none runs there. */
  background(call: string): boolean;
  /**
   * When the command a call runs began (`performance.now()`), and how to let it go on as a job for something else that
   * is to be heard: a time the model gave it stays its time. Undefined when none runs there, or it waits for the person.
   */
  letGo(call: string): LetGo | undefined;
  /** The clock of the command a call runs stands still until what this returns is called. */
  hold(call: string): () => void;
  /**
   * Ends everything commands are running: the ones running now (their results say why), jobs, and what they left in
   * the background; a command the lock let through before it does not start. When the session closes, or turns
   * read-only.
   */
  close(why?: string): void;
}

export function shellHand(setup: ShellSetup): ShellHand {
  const shell = setup.shell ?? defaultShell();
  const dialect = dialectOf(shell);
  const jobs = new Jobs(setup.files, killGroup);
  /** Commands running now, by the call that runs each. */
  const running = new Map<string, Held>();
  /** How many closes there have been, and the last one's reason: a call that began before one does not start. */
  let closes = 0;
  let closedFor = '';
  return {
    name: 'shell',
    description:
      'Run a command in a new shell in the project; no state is kept, and calls in one answer run in parallel. Long output comes back as start and end, in full in a file. ' +
      'The call returns when the shell exits; output of what it leaves running with & is lost.',
    parameters,
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { command?: unknown; cwd?: unknown; timeout?: unknown; writable?: unknown; unconfined?: unknown; background?: unknown; wake?: unknown };
      if (typeof args.command !== 'string' || args.command.trim() === '') return { ok: false, text: 'Give the command to run.' };
      const command = args.command;
      const seen = closes;
      const cwd = typeof args.cwd === 'string' ? resolve(setup.project, asWindows(fromHome(args.cwd))) : setup.project;
      if (!existsSync(cwd) || !statSync(cwd).isDirectory()) return { ok: false, text: `There is no folder ${cwd}.` };
      // A timeout the model gave is its decision: the command is stopped then. Without one, past the default it goes on as a job.
      const own = typeof args.timeout === 'number' && Number.isFinite(args.timeout);
      // More than there can be is mostly milliseconds: a command that hangs would hold the turn for an hour.
      if (own && (args.timeout as number) > MAX_TIMEOUT_S) return { ok: false, text: `Not run: timeout is in seconds, ${String(MAX_TIMEOUT_S)} at most.` };
      const timeout = own ? Math.max(args.timeout as number, 1) : (setup.defaultTimeout ?? DEFAULT_TIMEOUT_S);
      const wake = args.wake === true;
      if (args.background === true && jobs.running() >= MOST_JOBS) return { ok: false, text: `Not started: ${String(MOST_JOBS)} commands of this session run in the background, the most there can be at once. jobs.list shows them, jobs.stop ends one.` };

      const library = typeof setup.library === 'function' ? setup.library() : setup.library;
      const unconfined = args.unconfined === true;
      const named = foldersNamed(args.writable, setup.project);
      if ('not' in named) return { ok: false, text: `Not run: ${named.not}` };
      const opens = unconfined ? [] : named.folders;
      const steps: Action[] = [
        ...opens.filter((folder) => !['writable', 'scratch'].includes(writeVerdict(folder, setup.lock.places))).map((path) => ({ kind: 'write', path, folder: true }) as const),
        { kind: 'run', command, unconfined, shell: { cwd, ...(dialect === undefined ? {} : { dialect }) }, ...(library === undefined ? {} : { library: true as const }), ...(opens.length === 0 ? {} : { opens }) },
      ];
      // One decision is recorded for the call: the refusal, or the person's word when they were asked, or the rule.
      let decision!: Decision;
      let within: Decision['within'];
      for (const step of steps) {
        const its = await setup.lock.check(step, ctx.signal);
        // Stopped while the person was being asked: no decision was made, so none is recorded.
        if (ctx.signal.aborted) return { ok: false, text: 'Not run: stopped.' };
        if ((decision as Decision | undefined)?.by !== 'person' || !its.allow) decision = its;
        if (!its.allow) break;
        within = its.within;
      }
      await ctx.gate(toGate(decision));
      if (!decision.allow) return { ok: false, text: `Not run. ${decision.note ?? 'The lock said no.'}` };

      const line = commandLine(shell, command, library !== undefined && process.platform === 'win32');
      const table = within ?? setup.lock.places;
      if (opens.length > 0) madeFor(opens);
      const argv = setup.lock.confinement.wrap(line.argv, table, true);
      /** What of its output says that the lock refused it; nothing does where nothing shuts it in. */
      const refused = unconfined || !setup.lock.confinement.working ? undefined : (text: string) => refusedSaid(text, table);
      const base = withItsTools(shell, setup.env ?? (await personsEnvironment(shell)));
      // The first call may wait for the person's environment; a stop meanwhile means it never starts.
      if (ctx.signal.aborted) return { ok: false, text: 'Not run: stopped.' };
      // Closed since it began (turned read-only while the person was asked, say): the decision was for before.
      if (closes !== seen) return { ok: false, text: `Not run: ${closedFor}.` };
      const env = library === undefined ? base : library.environment(base, ctx.call);
      if (args.background === true) return startJob(argv, { cwd, env, verbatim: line.verbatim, signal: ctx.signal, ...(refused === undefined ? {} : { refused }), ...(own ? { late: { after: timeout, stop: () => void jobs.stop(ctx.call, 'it ran past its time') } } : {}) }, (child) => jobs.adopt(ctx.call, command, child, wake));
      return run(argv, {
        cwd,
        env,
        verbatim: line.verbatim,
        timeout,
        // The model waited for this one, and had no say in `wake`: its end is what it waits for.
        adopt: (child, moving) => jobs.adopt(ctx.call, command, child, true, moving),
        stops: own,
        late: () => void jobs.stop(ctx.call, 'it ran past its time'),
        linger: setup.linger ?? 1500,
        signal: ctx.signal,
        files: setup.files,
        call: ctx.call,
        live: ctx.live,
        ...(refused === undefined ? {} : { refused }),
        // On Windows a program is started to look: only for a command that says it leaves something (`&`).
        mayLeave: process.platform !== 'win32' || LEAVES.test(command),
        left: (child, began) => {
          if (closes !== seen) return void killGroup(child, 'SIGKILL');
          const job = jobs.adopt(ctx.call, command, child, false, { began, moved: 'left' });
          void emptied(child).then(() => job.end(null, null));
        },
        running: (held) => {
          running.set(ctx.call, held);
          return () => void running.delete(ctx.call);
        },
      });
    },

    jobs,

    background(call) {
      const held = running.get(call);
      held?.move();
      return held !== undefined;
    },

    letGo: (call) => running.get(call)?.letGo(),

    hold: (call) => running.get(call)?.hold() ?? ((): void => undefined),

    close(why = 'the session ended') {
      closes += 1;
      closedFor = why;
      endTogether(() => {
        for (const { end } of [...running.values()]) end(why);
        jobs.stopAll(why);
      });
    },
  };
}

/** Something a call waits for: since when (`performance.now()`), and how to have the call come back while it goes on. */
export interface LetGo {
  readonly began: number;
  readonly go: () => void;
}

/** A command while it runs as its call: how to end it (with the reason its result gives), to move it to the background, and to hold its clock. */
interface Held {
  readonly end: (why: string) => void;
  readonly move: () => void;
  readonly letGo: () => LetGo | undefined;
  readonly hold: () => () => void;
}

interface Running {
  readonly cwd: string;
  readonly env: Environment;
  readonly verbatim: boolean;
  /** Seconds it may take; absent: as long as it takes. */
  readonly timeout?: number;
  readonly linger: number;
  readonly signal: AbortSignal;
  /** Where the whole output is kept when it is long: the session's `files/`. */
  readonly files: string;
  readonly call: string;
  readonly live: (text: string) => void;
  /** Told of a shell that exited while something in its group kept running, and when the command began: before the call comes back, for what was left may make calls of its own. */
  readonly left?: (child: ChildProcess, began: Date) => void;
  /** What is said of an output in which the lock's refusal shows. */
  readonly refused?: (text: string) => string | undefined;
  /** Whether what it left is looked for when nothing holds its output open. */
  readonly mayLeave?: boolean;
  /** Makes it a job: moved to the background, the call comes back with what it printed so far. Absent: it stays. */
  readonly adopt?: (child: ChildProcess, moving: Moving) => JobHook;
  /** Past its time it is stopped (the time is the model's own); otherwise it goes on as a job. Stopped, when it cannot be one. */
  readonly stops?: boolean;
  /** Stops the job it became, when a time of the model's own is over. */
  readonly late?: () => void;
  /** Given the command while it runs as this call; returns how to forget it. */
  readonly running?: (held: Held) => () => void;
}

/** How long the call that starts a job stays for its first output at most, and for how long nothing more is printed then (ms). */
const FIRST_MS = 1500;
const FIRST_QUIET_MS = 200;
/** So many of a session's commands may be started in the background beside each other: each stays until it ends. */
const MOST_JOBS = 16;

/**
 * Starts `argv` as a background job: the call comes back with the job's id, where its output goes, and what it printed
 * in its first moment — the address a server listens on, or why it did not start — so that no step is spent on looking.
 */
function startJob(argv: readonly string[], how: { readonly cwd: string; readonly env: Environment; readonly verbatim: boolean; readonly signal: AbortSignal; readonly refused?: Running['refused']; /** The seconds the model gave it, and how it is stopped when they are over. */ readonly late?: { readonly after: number; readonly stop: () => void } }, adopt: (child: ChildProcess) => JobHook): Promise<HandResult> {
  const noted = noteGroup(argv[0]!, how.env);
  const child = spawn(argv[0]!, argv.slice(1), {
    cwd: how.cwd,
    env: noted.env,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: process.platform !== 'win32',
    windowsHide: true,
    windowsVerbatimArguments: how.verbatim,
  });
  noted.of(child);
  begun(child);
  const job = adopt(child);
  const late = how.late === undefined ? undefined : setTimeout(how.late.stop, how.late.after * 1000);
  const out = Output.decoder();
  const err = Output.decoder();
  return new Promise((done) => {
    let printed = '';
    let ended = false;
    let over = false;
    let quiet: ReturnType<typeof setTimeout> | undefined;
    const back = (): void => {
      if (over) return;
      over = true;
      clearTimeout(quiet);
      clearTimeout(most);
      how.signal.removeEventListener('abort', back);
      const began = `Running in the background as job ${job.id}. What it prints goes to ${job.output}; `;
      // Told of as every job that ends is, before the next question: with how it ended, and its last lines.
      if (ended) return done({ ok: true, text: `${began}it has ended since, as told next.` });
      done({ ok: true, text: `${began}${how.late === undefined ? '' : `it is stopped after ${String(how.late.after)} s, and `}you are told when it ends.${printed.trim() === '' ? '' : `\nSo far it printed:\n${said(lastOf(printed.trimEnd(), KEEP_HEAD), [how.refused?.(printed) ?? ''])}`}` });
    };
    const most = setTimeout(back, FIRST_MS);
    how.signal.addEventListener('abort', back, { once: true });
    const pace = paced([child.stdout, child.stderr]);
    const take = (text: string): void => {
      job.take(text);
      pace.took(text.length);
      if (over || text === '') return;
      printed += text;
      clearTimeout(quiet);
      quiet = setTimeout(back, FIRST_QUIET_MS);
    };
    child.stdout!.on('data', (chunk: Buffer) => take(out.write(chunk)));
    child.stderr!.on('data', (chunk: Buffer) => take(err.write(chunk)));
    child.on('error', (error) => {
      clearTimeout(late);
      job.end(null, null, error.message);
      ended = true;
      back();
    });
    child.on('close', (code, signal) => {
      clearTimeout(late);
      job.take(out.end());
      job.take(err.end());
      void endJob(job, child, code, signal).then(() => {
        ended = true;
        back();
      });
    });
  });
}

/** The shell of a job has ended, and its output with it: the job's end is told. What it left running stays in its place until that has ended too. */
async function endJob(job: JobHook, child: ChildProcess, code: number | null, signal: NodeJS.Signals | null): Promise<void> {
  if (!(await leaves(child))) return job.end(code, signal);
  job.leave(code, signal);
  void emptied(child).then(() => job.end(null, null));
}

/** Runs `argv`, and comes back with its output as it was: whole when short; start, end and a file when long. */
export function run(argv: readonly string[], how: Running): Promise<HandResult> {
  return new Promise((done) => {
    const noted = noteGroup(argv[0]!, how.env);
    const child = spawn(argv[0]!, argv.slice(1), {
      cwd: how.cwd,
      env: noted.env,
      stdio: ['ignore', 'pipe', 'pipe'],
      // Its own process group, so a stop ends everything it started.
      detached: process.platform !== 'win32',
      windowsHide: true,
      windowsVerbatimArguments: how.verbatim,
    });
    noted.of(child);
    begun(child);
    const output = new Output(how.files, how.call, how.live);
    const began = new Date();
    const since = performance.now();
    /** The job it became, when it ran past its time with no timeout of the model's own, the person moved it, or it was let go of. */
    let moved: JobHook | undefined;
    let movedBy: 'time' | 'person' | 'heard' = 'time';
    let ended: 'timeout' | 'stopped' | undefined;
    /** Why it was ended from outside the call (the session turned read-only, say). */
    let because: string | undefined;
    let lingering = false;
    let settled = false;
    const out = Output.decoder();
    const err = Output.decoder();
    const pace = paced([child.stdout, child.stderr]);
    const toOutput = (decoder: ReturnType<typeof Output.decoder>) => (chunk: Buffer): void => {
      output.take(decoder.write(chunk));
      pace.took(chunk.length);
    };
    child.stdout!.on('data', toOutput(out));
    child.stderr!.on('data', toOutput(err));

    /** Being ended: what still holds its output open once that is done is what was left running. */
    let ending = Promise.resolve();
    /** Ends the command and everything it started. */
    const stop = (why: 'timeout' | 'stopped', reason?: string): void => {
      if (ended !== undefined || settled) return;
      ended = why;
      because = reason;
      ending = killGroup(child, 'SIGTERM');
      setTimeout(() => void killGroup(child, 'SIGKILL'), 2000).unref();
    };
    /** It goes on as a job, and the call comes back with what it printed so far. */
    const toBackground = (by: typeof movedBy): void => {
      if (ended !== undefined || settled || how.adopt === undefined) return;
      const whole = output.end();
      if (by === 'heard' && how.stops === true && how.late !== undefined && allowed !== undefined) setTimeout(how.late, allowed.left()).unref();
      const job = how.adopt(child, { began, moved: by, before: whole.then(({ body, kept }) => (kept === undefined ? { text: body } : { file: kept.absolute })) });
      moved = job;
      movedBy = by;
      forget();
      how.signal.removeEventListener('abort', onAbort);
      for (const [stream, decoder] of [[child.stdout!, out], [child.stderr!, err]] as const) {
        stream.removeAllListeners('data');
        stream.on('data', (chunk: Buffer) => {
          job.take(decoder.write(chunk));
          pace.took(chunk.length);
        });
      }
      finish(null, null, undefined, whole);
    };
    const allowed = how.timeout === undefined ? undefined : new Allowed(how.timeout * 1000, () => (how.stops === true || how.adopt === undefined ? stop('timeout') : toBackground('time')));
    const onAbort = (): void => stop('stopped');
    how.signal.addEventListener('abort', onAbort, { once: true });
    if (how.signal.aborted) onAbort();
    // As a job it is the jobs' to end; until then, a close ends it here.
    const forget = how.running?.({ end: (reason) => stop('stopped', reason), move: () => toBackground('person'), letGo: () => (settled || ended !== undefined || how.adopt === undefined || allowed?.held === true ? undefined : { began: since, go: () => toBackground('heard') }), hold: () => allowed?.hold() ?? ((): void => undefined) }) ?? ((): void => undefined);

    const finish = (code: number | null, signal: NodeJS.Signals | null, error?: Error, whole?: ReturnType<Output['end']>): void => {
      if (settled) return;
      settled = true;
      allowed?.end();
      forget();
      how.signal.removeEventListener('abort', onAbort);
      if (moved === undefined) {
        output.take(out.end());
        output.take(err.end());
      }
      const notes: string[] = [];
      if (moved !== undefined) {
        const after = movedBy === 'time' ? String(how.timeout) : String(Math.round((Date.now() - began.getTime()) / 1000));
        const where = movedBy === 'person' ? `the person moved it to the background after ${after} s: it goes on as job ${moved.id}` : `still running after ${after} s: it goes on in the background as job ${moved.id}`;
        const until = movedBy === 'heard' && how.stops === true ? ` it is stopped after ${String(how.timeout)} s,` : '';
        notes.push(`(${where}; its whole output is in ${moved.output},${until} and you are told when it ends, by a turn of its own if none runs then)`);
      }
      else if (error !== undefined) notes.push(`(could not run: ${error.message})`);
      else if (ended === 'timeout') notes.push(`(stopped after ${String(how.timeout)} s: it ran past its time)`);
      else if (ended === 'stopped') notes.push(because === undefined ? '(stopped)' : `(stopped: ${because})`);
      else if (signal !== null) notes.push(`(ended by ${signal})`);
      else if (code !== 0) notes.push(`(exit code ${String(code)})`);
      if (lingering) notes.push('(the shell exited; something it started is still running, and what it prints from now on is not collected)');
      const ok = moved !== undefined || (error === undefined && ended === undefined && signal === null && code === 0);
      void (whole ?? output.end()).then(({ body, kept }) => done({ ok, text: said(body, [...notes, how.refused?.(body) ?? '']), ...(kept === undefined ? {} : { file: kept.path }) }));
    };

    child.on('error', (error) => (moved === undefined ? finish(null, null, error) : moved.end(null, null, error.message)));
    /** Something it started runs on. What is left of one that was ended is ended with it, and is not handed on. */
    const leave = (its: boolean): void => {
      lingering = true;
      if (its && ended === undefined) how.left?.(child, began);
    };
    const itself = (): boolean => moved === undefined && ended === undefined && !settled;
    const close = async (code: number | null, signal: NodeJS.Signals | null): Promise<void> => {
      if (itself() && how.mayLeave === true && (await leaves(child)) && itself()) leave(true);
      if (moved === undefined) return finish(code, signal);
      moved.take(out.end());
      moved.take(err.end());
      void endJob(moved, child, code, signal);
    };
    child.on('close', (code, signal) => void close(code, signal));
    // The shell exited but something it started still holds the output open: come back after a moment, and let it run.
    child.on('exit', (code, signal) => {
      const comeBack = async (): Promise<void> => {
        if (settled) return;
        // What holds the output open may be in no group of the command's: it runs on, and cannot be followed.
        const its = await remains(child);
        if (settled) return;
        leave(its);
        for (const stream of [child.stdout, child.stderr]) {
          stream?.removeAllListeners('data');
          stream?.resume();
          (stream as unknown as { unref?: () => void } | null)?.unref?.();
        }
        finish(code, signal);
      };
      const after = async (): Promise<void> => {
        await ending;
        // A program the shell was starting at the moment it was ended may have missed it: once more, for what is still there.
        if (ended !== undefined) await new Promise((wait) => setTimeout(wait, 50));
        if (ended !== undefined && !settled) await killGroup(child, 'SIGTERM');
        setTimeout(() => void comeBack(), how.linger).unref();
      };
      void after();
    });
  });
}

/**
 * A command the person runs themselves (`session/byhand.ts`): the shell and the environment the model's commands run in,
 * so both find the same programs, but not shut in, and with no time after which it is stopped. Its output is kept as any
 * other's.
 */
export async function personsCommand(
  command: string,
  how: { readonly cwd: string; readonly files: string; readonly shell: string; readonly env?: Environment; /** Names its unfinished output. */ readonly name: string; readonly live: (text: string) => void; readonly signal: AbortSignal },
): Promise<HandResult> {
  const line = commandLine(how.shell, command);
  const env = withItsTools(how.shell, how.env ?? (await personsEnvironment(how.shell)));
  return run(line.argv, { cwd: how.cwd, env, verbatim: line.verbatim, linger: 1500, signal: how.signal, files: how.files, call: how.name, live: how.live });
}
