/**
 * `python`: one Python session that keeps its variables, imports and loaded data between calls.
 * It runs shut in by the lock, like every command; when the table changes (read-only, say), it starts again under the
 * new one, and says so. A timeout or a stop interrupts the code and keeps the session; if the code does not stop, the
 * session is ended, and that is said too. Figures left open by matplotlib come back as pictures.
 *
 * The session runs `python-driver.py`: requests go in on descriptor 3, output comes out as it happens, and a token
 * on each stream marks the end of a request.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Writable } from 'node:stream';

import type { Part } from '@sccode/home/format';
import type { Hand, HandResult } from '@sccode/kernel';

import { Allowed } from './allowed.ts';
import { identities, readRegular, type Identity } from './disk.ts';
import type { Decoder } from './encoding.ts';
import { PICTURE_BYTES } from './files.ts';
import { findPython } from './findpython.ts';
import { toGate } from './gate.ts';
import { guarded } from './guard.ts';
import type { Library } from './library.ts';
import { keep } from './keep.ts';
import type { Lock } from './lock/lock.ts';
import type { Places } from './lock/places.ts';
import { lastOf, Output, said } from './output.ts';
import { paced } from './pace.ts';
import { endTogether, killGroup } from './ending.ts';
import { personsEnvironment, type Environment } from './shell.ts';

export interface PythonSetup {
  readonly lock: Lock;
  /** Where the session starts. */
  readonly project: string;
  /** The session's `files/`. */
  readonly files: string;
  /** The Python to run; `python3` or `python` on the person's PATH by default. */
  readonly python?: string;
  readonly env?: Environment;
  /** How long an interrupted request may take to stop before the session is ended. 3 s by default. */
  readonly grace?: number;
  /** The session's channel for `sccode` (or how to get it as it is now): the call each request runs inside is set as it starts. */
  readonly library?: Library | (() => Library | undefined);
  /** The system it interrupts Python as: by a signal, or on Windows, which has none, by a message to the driver. */
  readonly platform?: NodeJS.Platform;
}

export interface PythonHand extends Hand {
  /** The clock of the code a call runs stands still until what this returns is called. */
  hold(call: string): () => void;
  /**
   * Ends Python at once, threads and all: when the sccode session closes, or turns read-only (it was started under a
   * table that writes). With a reason, a call running now says it; a call the lock let through before does not start.
   */
  close(why?: string): void;
}

const DEFAULT_TIMEOUT_S = 120;
/** How long after an interrupt what the code waits for is woken, so that it is looked at. */
const WAKES_MS = [50, 500] as const;
const MAX_TIMEOUT_S = 3600;
const BETWEEN_CHARACTERS = 16_000;
const DRIVER = fileURLToPath(new URL('./python-driver.py', import.meta.url));

/** Text from a stream, until the token: what comes before it is output, the rest of its line is the status. */
export class Scanner {
  #held = '';
  readonly token: string;
  readonly decoder: Decoder;
  readonly text: (text: string) => void;
  readonly end: (status: string) => void;

  constructor(token: string, decoder: Decoder, text: (text: string) => void, end: (status: string) => void) {
    this.token = token;
    this.decoder = decoder;
    this.text = text;
    this.end = end;
  }

  take(chunk: Buffer): void {
    this.#held += this.decoder.write(chunk);
    for (;;) {
      const at = this.#held.indexOf(this.token);
      if (at === -1) {
        // Hold back only an end that could be the start of a token split across chunks; the rest goes on now, so
        // output is neither delayed nor overtaken by the other stream.
        let hold = Math.min(this.token.length - 1, this.#held.length);
        while (hold > 0 && !this.#held.endsWith(this.token.slice(0, hold))) hold -= 1;
        this.text(this.#held.slice(0, this.#held.length - hold));
        this.#held = this.#held.slice(this.#held.length - hold);
        return;
      }
      const lineEnd = this.#held.indexOf('\n', at);
      if (lineEnd === -1) {
        this.text(this.#held.slice(0, at));
        this.#held = this.#held.slice(at);
        return;
      }
      this.text(this.#held.slice(0, at));
      const status = this.#held.slice(at + this.token.length, lineEnd);
      this.#held = this.#held.slice(lineEnd + 1);
      this.end(status);
    }
  }

  /** What was held back, when the stream ends without a token. */
  flush(): void {
    this.text(this.#held + this.decoder.end());
    this.#held = '';
  }
}

interface Status {
  readonly ok: boolean;
  readonly figures: readonly string[];
}

interface Request {
  readonly output: Output;
  outDone: boolean;
  errDone: boolean;
  status?: Status;
  /** Ended from outside: the reason, already worded. */
  ended?: string;
  finish: () => void;
  readonly call: string;
  readonly allowed: Allowed;
}

/** One running Python, and the table it is shut in to. */
interface Running {
  readonly child: ChildProcess;
  readonly requests: Writable;
  readonly table: string;
  /** The folder the driver saves figures in, as given to it, and where it really is. */
  readonly figures: string;
  readonly figuresReal: string;
  current: Request | undefined;
  /** How many requests it was given: an interrupt names the one it is for. */
  given: number;
  /** Printed while no request was running (a thread, say): given with the next request's output. */
  between: string;
  /** It ended, and how; the next request starts a new session and says so. */
  gone?: string;
}

/** A figure's name as the driver gives it: `<request>-<index>.png`. */
const FIGURE_NAME = /^\d+-\d+\.png$/;

/**
 * The bytes of a figure the driver saved, or why it is not taken. The status line comes through the session's own
 * output, which the code it runs can write too (the end token can always be found from inside), so a path in it is
 * not trusted: only a file named as the driver names them, directly in this session's figures folder, that folder
 * still the one made for it, a regular file that is not a link and not one the lock keeps unreadable. Figures are
 * left where they are; the folder goes when the session ends.
 */
function figureBytes(path: string, running: Running, hidden: readonly Identity[]): Buffer | string {
  if (dirname(path) !== running.figures || !FIGURE_NAME.test(basename(path))) return 'not a figure this session saved';
  let folder: string;
  try {
    folder = realpathSync(running.figures);
  } catch {
    return 'the figures folder is gone';
  }
  if (folder !== running.figuresReal) return 'the figures folder was replaced';
  // No bigger than the model services take a picture.
  const opened = readRegular(path, hidden, PICTURE_BYTES);
  if (opened.kind === 'file') return opened.bytes;
  return opened.kind === 'missing' ? 'it is gone' : opened.why;
}

/** A session's figures go with it. One that something still holds open stays, in the system's folder for such files. */
function discard(figures: string): void {
  try {
    rmSync(figures, { recursive: true, force: true });
  } catch {
    // Held open: Windows does not let it go.
  }
}

export function pythonHand(setup: PythonSetup): PythonHand {
  // Where a signal does not reach it, or ends more than the code: bwrap ends when it is interrupted, and all that runs inside with it.
  const messages = (setup.platform ?? process.platform) === 'win32' || setup.lock.confinement.kind === 'bwrap';
  let running: Running | undefined;
  /** Why the last session ended, when it ended between requests: said once, with the next result. */
  let lastEnd: string | undefined;
  /** How many closes there have been, and the last one's reason: a call that began before one does not start. */
  let closes = 0;
  let closedFor = '';

  const stopRunning = (): void => {
    if (running === undefined) return;
    // Its exit is not news for the next call: once it is no longer `running`, its end is not remembered.
    void killGroup(running.child, 'SIGKILL');
    discard(running.figures);
    running = undefined;
  };

  const start = (python: string, table: Places, env: Environment): Running | string => {
    // Starts with a control character output almost never has, so nearly nothing is ever held back (see Scanner).
    const token = `\u001esccode-end-${randomBytes(12).toString('hex')}`;
    const figures = mkdtempSync(join(tmpdir(), 'sccode-figures-'));
    const figuresReal = realpathSync(figures);
    const argv = setup.lock.confinement.wrap([python, '-u', DRIVER, token, figures, ...(messages ? ['messages'] : [])], table);
    let child: ChildProcess;
    try {
      child = spawn(argv[0]!, argv.slice(1), {
        cwd: setup.project,
        env: { ...((library) => (library === undefined ? env : library.environment(env, '')))(typeof setup.library === 'function' ? setup.library() : setup.library), PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', MPLBACKEND: 'Agg' },
        stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
        detached: process.platform !== 'win32',
        windowsHide: true,
      });
    } catch (error) {
      discard(figures);
      return `Python could not start: ${error instanceof Error ? error.message : String(error)}`;
    }
    guarded(child);
    const session: Running = { child, requests: child.stdio[3] as Writable, table: JSON.stringify(table), figures, figuresReal, current: undefined, given: 0, between: '' };
    const toOutput = (text: string): void => {
      if (text === '') return;
      if (session.current !== undefined) session.current.output.take(text);
      else session.between = lastOf(session.between + text, BETWEEN_CHARACTERS);
    };
    const out = new Scanner(token, Output.decoder(), toOutput, (status) => {
      const request = session.current;
      if (request === undefined) return;
      try {
        request.status = JSON.parse(status) as Status;
      } catch {
        request.status = { ok: false, figures: [] };
      }
      request.outDone = true;
      if (request.errDone) request.finish();
    });
    const err = new Scanner(token, Output.decoder(), toOutput, () => {
      const request = session.current;
      if (request === undefined) return;
      request.errDone = true;
      if (request.outDone) request.finish();
    });
    const pace = paced([child.stdout, child.stderr]);
    for (const [stream, its] of [[child.stdout!, out], [child.stderr!, err]] as const) {
      stream.on('data', (chunk: Buffer) => {
        its.take(chunk);
        pace.took(chunk.length);
      });
    }
    // Writing to a session that has just ended fails; the end is reported by the exit below.
    session.requests.on('error', () => {});
    const ended = (code: number | null, signal: NodeJS.Signals | null, error?: Error): void => {
      if (session.gone !== undefined) return;
      out.flush();
      err.flush();
      session.gone = error !== undefined ? `Python could not start: ${error.message}` : `Python ended (${signal !== null ? `by ${signal}` : `exit code ${String(code)}`})`;
      const current = running === session;
      if (current) running = undefined;
      discard(figures);
      const request = session.current;
      if (request !== undefined) {
        request.ended ??= error !== undefined ? `(${session.gone})` : `(${session.gone}; its variables are gone, and the next call starts a new session)`;
        request.finish();
      } else if (current) lastEnd = session.gone;
    };
    // After the exit, what it printed last may still be on its way: wait for both streams to close, but not for long
    // (something it started may hold them open).
    const closed = (stream: NodeJS.ReadableStream | null): Promise<void> => new Promise((done) => (stream === null ? done() : stream.once('close', () => done())));
    const drained = Promise.all([closed(child.stdout), closed(child.stderr)]);
    child.on('error', (error) => ended(null, null, error));
    child.on('exit', (code, signal) => {
      void Promise.race([drained, new Promise((wait) => setTimeout(wait, 500))]).then(() => ended(code, signal));
    });
    return session;
  };

  return {
    name: 'python',
    description:
      'Run Python in a session that keeps its variables between calls. The value of a last expression is printed; open matplotlib figures come back as pictures. ' +
      '`sccode.call(name, args)` reaches the library and returns the result as a dict; calls from threads run at the same time. A long output is kept whole in a file.',
    parameters: {
      type: 'object',
      properties: {
        code: { type: 'string' },
        timeout: { type: 'number', description: `Seconds before it is interrupted: ${String(DEFAULT_TIMEOUT_S)} by default, at most ${String(MAX_TIMEOUT_S)}.` },
      },
      required: ['code'],
      additionalProperties: false,
    },
    concurrent: false,

    async run(raw, ctx): Promise<HandResult> {
      const args = raw as { code?: unknown; timeout?: unknown };
      if (typeof args.code !== 'string' || args.code.trim() === '') return { ok: false, text: 'Give the code to run.' };
      const code = args.code;
      const seen = closes;
      // More than there can be is mostly milliseconds.
      if (typeof args.timeout === 'number' && args.timeout > MAX_TIMEOUT_S) return { ok: false, text: `Not run: timeout is in seconds, ${String(MAX_TIMEOUT_S)} at most.` };
      const timeout = Math.max(typeof args.timeout === 'number' && Number.isFinite(args.timeout) ? args.timeout : DEFAULT_TIMEOUT_S, 1);

      const decision = await setup.lock.check({ kind: 'run', command: code, unconfined: false }, ctx.signal);
      if (ctx.signal.aborted) return { ok: false, text: 'Not run: stopped.' };
      await ctx.gate(toGate(decision));
      if (!decision.allow) return { ok: false, text: `Not run. ${decision.note ?? 'The lock said no.'}` };
      // Closed since it began (turned read-only while the person was asked, say): the decision was for before.
      if (closes !== seen) return { ok: false, text: `Not run: ${closedFor}.` };

      const notes: string[] = [];
      const table = decision.within ?? setup.lock.places;
      if (running !== undefined && running.table !== JSON.stringify(table)) {
        stopRunning();
        notes.push('(Python started again under the lock\'s new table; earlier variables are gone)');
      }
      if (lastEnd !== undefined) {
        notes.push(`(${lastEnd} after the last call; this is a new session, and earlier variables are gone)`);
        lastEnd = undefined;
      }
      if (running === undefined) {
        const env = setup.env ?? (await personsEnvironment());
        const python = setup.python ?? findPython(env);
        if (python === undefined) return { ok: false, text: 'Python was not found on this computer (no python3 or python on the PATH).' };
        const started = start(python, table, env);
        if (typeof started === 'string') return { ok: false, text: started };
        running = started;
      }
      if (closes !== seen) {
        // Closed while Python was starting: the one just started has the table from before.
        stopRunning();
        return { ok: false, text: `Not run: ${closedFor}.` };
      }
      if (ctx.signal.aborted) return { ok: false, text: 'Not run: stopped.' };
      const session = running;

      const result = await new Promise<HandResult>((done) => {
        const output = new Output(setup.files, ctx.call, ctx.live);
        let interrupted: 'timeout' | 'stopped' | undefined;
        let killer: NodeJS.Timeout | undefined;
        const wakes: NodeJS.Timeout[] = [];
        const interrupt = (why: 'timeout' | 'stopped'): void => {
          if (interrupted !== undefined || session.current !== request) return;
          interrupted = why;
          session.requests.write(`${JSON.stringify({ interrupt: session.given })}\n`);
          if (!messages) {
            void killGroup(session.child, 'SIGINT');
            // Come just as the code began to wait for something, it is noted and the wait goes on. This one, which passes
            // by every program that did not ask for it, wakes the wait for as long as Python takes to look at what was noted.
            for (const ms of WAKES_MS) wakes.push(setTimeout(() => void killGroup(session.child, 'SIGURG'), ms));
          }
          killer = setTimeout(() => {
            if (session.current !== request) return;
            request.ended = '(it did not stop when interrupted, so Python was ended; its variables are gone, and the next call starts a new session)';
            void killGroup(session.child, 'SIGKILL');
          }, setup.grace ?? 3000);
        };
        const allowed = new Allowed(timeout * 1000, () => interrupt('timeout'));
        const onAbort = (): void => interrupt('stopped');

        const request: Request = {
          output,
          outDone: false,
          errDone: false,
          call: ctx.call,
          allowed,
          finish: () => {
            if (session.current !== request) return;
            session.current = undefined;
            allowed.end();
            clearTimeout(killer);
            for (const wake of wakes) clearTimeout(wake);
            ctx.signal.removeEventListener('abort', onAbort);
            const status = request.status;
            if (interrupted === 'timeout') notes.push(`(interrupted after ${String(timeout)} s: it ran past its time${request.ended === undefined ? '; the session and its variables are kept' : ''})`);
            if (interrupted === 'stopped') notes.push(`(stopped${request.ended === undefined ? '; the session and its variables are kept' : ''})`);
            if (request.ended !== undefined) notes.push(request.ended);
            const pictures: Part[] = [];
            const hidden = identities(setup.lock.places.unreadable);
            for (const path of status?.figures ?? []) {
              const bytes = typeof path === 'string' ? figureBytes(path, session, hidden) : 'not a path';
              if (typeof bytes === 'string') {
                notes.push(`(a figure could not be kept: ${String(path)}: ${bytes})`);
                continue;
              }
              try {
                const kept = keep(setup.files, bytes, '.png');
                pictures.push({ type: 'image', path: kept.path, mime: 'image/png' });
              } catch (error) {
                notes.push(`(a figure could not be kept: ${path}: ${error instanceof Error ? error.message : String(error)})`);
              }
            }
            const ok = status?.ok === true && interrupted === undefined && request.ended === undefined;
            void output.end().then(({ body, kept }) => {
              const text = said(body, notes);
              const file = kept === undefined ? {} : { file: kept.path };
              done(pictures.length === 0 ? { ok, text, ...file } : { ok, parts: [{ type: 'text', text }, ...pictures], ...file });
            });
          },
        };
        session.current = request;
        session.given += 1;
        if (session.between !== '') {
          output.take(`(printed since the last call)\n${session.between}`);
          session.between = '';
        }
        ctx.signal.addEventListener('abort', onAbort, { once: true });
        const library = typeof setup.library === 'function' ? setup.library() : setup.library;
        session.requests.write(`${JSON.stringify({ code, call: ctx.call, ...(library === undefined ? {} : { token: library.tokenFor(ctx.call) }) })}\n`);
      });
      return result;
    },

    hold(call) {
      const request = running?.current;
      return request?.call === call ? request.allowed.hold() : () => undefined;
    },

    close(why) {
      closes += 1;
      closedFor = why ?? 'the session ended';
      const request = running?.current;
      if (why !== undefined && request !== undefined) request.ended = `(stopped: ${why}; Python was ended, its variables are gone, and the next call starts a new session)`;
      endTogether(stopRunning);
    },
  };
}
