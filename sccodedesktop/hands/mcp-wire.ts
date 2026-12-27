/**
 * How an outside service is spoken to (`mcp.ts`): JSON-RPC over a process's stdin and stdout, over HTTP (MCP's
 * streamable HTTP: each request a POST, its answer JSON or an event stream), or the older way over HTTP (one event
 * stream for all answers, and an address it names for what is sent). No dependency. What goes wrong is a `Trouble`:
 * its kind, for a face to say what can be done, and its words, for the model.
 */

import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readlinkSync, statSync } from 'node:fs';
import { delimiter, extname, isAbsolute, join, resolve } from 'node:path';

import { AGENT } from '@sccode/home/identity';
import { NOT_FROM_HERE, programAt } from '@sccode/home/store';

import { decoderFor } from './encoding.ts';
import { askToEnd } from './ending.ts';
import { valueOf } from './gitbash.ts';
import { guarded } from './guard.ts';
import { firstOf } from './output.ts';
import type { Environment } from './shell.ts';

export type TroubleKind =
  /** Not a failure: it has not answered its handshake yet. */
  | 'starting'
  /** Its command is not on this computer; the particulars are the command. */
  | 'no-command'
  /** The folder it starts in is not there. */
  | 'no-folder'
  /** Its process ended; the particulars are its last words. */
  | 'ended'
  /** No answer in time. */
  | 'slow'
  | 'unreachable'
  /** It answered with an HTTP status that is no answer; the particulars are the status. */
  | 'status'
  /** What answers does not speak MCP. */
  | 'not-mcp'
  /** It asks for a sign-in; the particulars are its `WWW-Authenticate`. */
  | 'sign-in'
  /** Variables of the environment it needs are not set; the particulars are their names. */
  | 'variables'
  /** It sent a message longer than is taken. */
  | 'too-long'
  /** It no longer knows this session: to begin again. */
  | 'session'
  | 'failed';

export class Trouble extends Error {
  readonly kind: TroubleKind;
  readonly detail: string | undefined;
  constructor(kind: TroubleKind, message: string, detail?: string) {
    super(message);
    this.kind = kind;
    this.detail = detail;
  }
}

/** The most one message of a service may be, in bytes: it is held whole until it ends. */
const LONGEST = 32 * 1024 * 1024;
const tooLong = (): Trouble => new Trouble('too-long', 'a message of over 32 MiB', '32 MiB');

export interface Wire {
  request(method: string, params: Record<string, unknown>, ms: number, signal?: AbortSignal): Promise<unknown>;
  notify(method: string, params?: Record<string, unknown>): void;
  /** The protocol's version both sides speak, once agreed. */
  agreed(version: string): void;
  /** The last its program printed besides its messages: what it is doing, or what went wrong. None of an address. */
  said(): string;
  close(): void;
}

/** The keys to a service that asks for a sign-in: the one there is, or (`fresh`) a new one when that is refused. */
export interface Auth {
  token(fresh?: boolean): Promise<string | undefined>;
}

/** What a client that offers nothing answers the server's own questions with. */
const reply = (message: { readonly id?: unknown; readonly method?: string }): Record<string, unknown> => (message.method === 'ping' ? { id: message.id, result: {} } : { id: message.id, error: { code: -32601, message: 'not supported by sccode' } });

interface Message {
  readonly id?: number | string;
  readonly method?: string;
  readonly result?: unknown;
  readonly error?: { readonly message?: string };
}

const seconds = (ms: number): string => String(Math.round(ms / 100) / 10);
const late = (ms: number): Trouble => new Trouble('slow', `no answer within ${seconds(ms)} s`);

/** Requests out on one channel, each answered by its id, withdrawn when stopped, given up when late. */
function exchange(send: (message: Record<string, unknown>) => void, told: (method: string) => void): { readonly request: Wire['request']; receive(message: Message): void; refused(id: unknown, error: Error): void; fail(trouble: Trouble): void } {
  const waiting = new Map<number, { done: (value: unknown) => void; fail: (error: Error) => void }>();
  let next = 0;
  let over: Trouble | undefined;
  return {
    request: (method, params, ms, signal) =>
      new Promise((done, fail) => {
        if (over !== undefined) return fail(over);
        if (signal?.aborted === true) return fail(new Error('stopped'));
        const id = (next += 1);
        const settle = (how: () => void): void => {
          clearTimeout(timer);
          signal?.removeEventListener('abort', withdraw);
          waiting.delete(id);
          how();
        };
        // The server is told, and its answer no longer waited for.
        const cancel = (reason: string, error: Error): void =>
          settle(() => {
            send({ method: 'notifications/cancelled', params: { requestId: id, reason } });
            fail(error);
          });
        const withdraw = (): void => cancel('stopped', new Error('stopped'));
        const timer = setTimeout(() => cancel('no answer in time', late(ms)), ms);
        signal?.addEventListener('abort', withdraw, { once: true });
        waiting.set(id, { done: (value) => settle(() => done(value)), fail: (error) => settle(() => fail(error)) });
        send({ id, method, params });
      }),
    receive(message) {
      if (message.method !== undefined) {
        // The server asks something of the client (sampling, roots, …): not offered. Or it tells something.
        if (message.id !== undefined) send(reply(message));
        else told(message.method);
        return;
      }
      // Some servers give the number back as text.
      const entry = waiting.get(Number(message.id));
      if (message.error !== undefined) entry?.fail(new Error(message.error.message ?? 'the server answered with an error'));
      else entry?.done(message.result);
    },
    /** A request that did not reach the server, or that it did not take: no answer to it comes. */
    refused(id, error) {
      if (typeof id === 'number') waiting.get(id)?.fail(error);
    },
    fail(trouble) {
      over = trouble;
      for (const entry of [...waiting.values()]) entry.fail(trouble);
    },
  };
}

/** Where a command is on this computer, as its system finds it: a path, or on the PATH of `env`. */
export function commandPath(command: string, env: Environment, cwd: string, platform: string = process.platform): string | undefined {
  const isFile = (path: string): boolean => {
    try {
      return statSync(path).isFile();
    } catch (error) {
      if (platform !== 'win32' || (error as NodeJS.ErrnoException).code === 'ENOENT') return false;
    }
    // The name Windows keeps for a program of its store starts it, and cannot be looked at. `python` has one also where there is no Python: it leads to the store.
    try {
      return !/[\\/]AppInstallerPythonRedirector\.exe$/i.test(readlinkSync(path));
    } catch {
      return false;
    }
  };
  const endings = platform !== 'win32' || extname(command) !== '' ? [''] : [...(valueOf(env, 'PATHEXT') ?? '.COM;.EXE;.BAT;.CMD').split(';').filter((one) => one !== ''), ''];
  const at = isAbsolute(command) || /[\\/]/.test(command) ? [resolve(cwd, command)] : (env['PATH'] ?? env['Path'] ?? '').split(delimiter).filter((one) => isAbsolute(one)).map((folder) => join(folder, command));
  for (const path of at) for (const ending of endings) if (isFile(path + ending)) return path + ending;
  return undefined;
}

/**
 * How Windows runs a .cmd (what `npx` is there): through cmd.exe, every argument quoted, nothing in it read as cmd's. A
 * .cmd hands them on in a line of its own (`%*`), which is read again: there a quote within one ends the quoting for all
 * that follows, and `&` begins a command. So with one in them, they are written to be read twice.
 */
export function throughCmd(path: string, args: readonly string[]): string[] {
  const plain = (text: string): string => text.replace(/[()[\]%!^"`<>&|;, *?]/g, '^$&');
  const quoted = (text: string): string => plain(`"${text.replace(/(\\*)"/g, '$1$1\\"').replace(/(\\*)$/, '$1$1')}"`);
  const twice = args.some((arg) => arg.includes('"'));
  return ['/d', '/s', '/c', `"${[plain(path), ...args.map((arg) => (twice ? plain(quoted(arg)) : quoted(arg)))].join(' ')}"`];
}

/** The line of a process's last words that says most: one naming an error, else the last that is no stack. */
export function lastWords(text: string): string {
  const lines = text.split('\n').map((line) => line.trim()).filter((line) => line !== '' && !/^at .*[:)]/.test(line) && !/^Node\.js v/.test(line));
  return firstOf(lines.findLast((line) => /error|exception|required|missing|not found|cannot|denied|invalid|fatal/i.test(line)) ?? lines.at(-1) ?? '', 300);
}

/**
 * A message now and then while a call is out: soon, then ever more rarely, the next only once the last was answered.
 *
 * On Windows a program that looks at its stdin stands still while another reads from the same pipe. What a server
 * starts without giving it a stdin has the server's own, from which our next message is being read: it began only with
 * that message, and the server's answer, which waited for it, never came.
 */
export function nowAndThen(ping: () => Promise<unknown>, first = 500, most = 30_000): { begin(): void; end(): void } {
  let calls = 0;
  let out = false;
  let wait = first;
  let timer: NodeJS.Timeout | undefined;
  const later = (): void => {
    timer = setTimeout(() => {
      wait = Math.min(2 * wait, most);
      out = true;
      const answered = (): void => {
        out = false;
        if (calls > 0) later();
      };
      void ping().then(answered, answered);
    }, wait);
  };
  return {
    begin() {
      calls += 1;
      wait = first;
      clearTimeout(timer);
      if (!out) later();
    },
    end() {
      calls -= 1;
      if (calls === 0) clearTimeout(timer);
    },
  };
}

export interface StdioSettings {
  readonly command: string;
  readonly args?: readonly string[] | undefined;
  readonly env: Environment;
  readonly cwd: string;
  /** Shuts the process in. */
  readonly confine?: ((argv: readonly string[]) => string[]) | undefined;
  /** Takes the keys it was given out of what it prints. */
  readonly clean?: (text: string) => string;
}

/** How much of the end of what a program prints is told; twice that is kept, so that a key in it is whole, or cut away. */
const TOLD = 4000;
const endOf = (text: string): string => (text.length <= 2 * TOLD ? text : text.slice(-2 * TOLD).replace(/^\S{1,4000}/, ''));

/** A process, over its stdin and stdout. `ended` when it ends by itself; `told` what it says unasked. */
export function overStdio(settings: StdioSettings, ended: (trouble: Trouble) => void, told: (method: string) => void, printed?: () => void): Wire {
  if (!existsSync(settings.cwd)) throw new Trouble('no-folder', `the folder it starts in is not there: ${settings.cwd}`, settings.cwd);
  const path = commandPath(settings.command, settings.env, settings.cwd);
  if (path === undefined) throw new Trouble('no-command', `there is no command ${settings.command} on this computer`, settings.command);
  const cmd = process.platform === 'win32' && /\.(?:cmd|bat)$/i.test(path);
  const argv = cmd ? [programAt('cmd', settings.env), ...throughCmd(path, settings.args ?? [])] : [path, ...(settings.args ?? [])];
  const run = settings.confine === undefined ? argv : settings.confine(argv);
  // A group of its own, so what it starts (npx starts the server) ends with it.
  const child: ChildProcess = spawn(run[0]!, run.slice(1), { cwd: settings.cwd, env: { ...settings.env, ...NOT_FROM_HERE }, stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true, detached: process.platform !== 'win32', windowsVerbatimArguments: cmd });
  guarded(child);
  let stderr = '';
  /** The pieces of the message that has not ended, each looked through once. */
  let held: Buffer[] = [];
  let size = 0;
  let closing = false;
  const channel = exchange((message) => {
    if (child.stdin?.writable === true) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);
  }, told);
  // Its messages are UTF-8, as the protocol says; what it says besides them comes through cmd.exe on Windows.
  const err = decoderFor();
  child.stdout?.on('data', (chunk: Buffer) => {
    let from = 0;
    for (let end = chunk.indexOf('\n'); end !== -1; end = chunk.indexOf('\n', from)) {
      // Read as text when whole: a character split across two chunks is joined, not garbled.
      const line = Buffer.concat([...held, chunk.subarray(from, end)]).toString('utf8').trim();
      held = [];
      size = 0;
      from = end + 1;
      if (line === '') continue;
      try {
        channel.receive(JSON.parse(line) as Message);
      } catch {
        // Not a message (a server printing to its stdout): passed over.
      }
    }
    if (from === chunk.length) return;
    held.push(chunk.subarray(from));
    size += chunk.length - from;
    if (size <= LONGEST) return;
    held = [];
    child.stdout?.destroy();
    broken(tooLong());
    end();
  });
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr = endOf(stderr + err.write(chunk));
    printed?.();
  });
  child.stdin?.on('error', () => {});
  // Without its keys before anything of it is cut off: a piece of one is not told for one.
  const said = (): string => (settings.clean?.(stderr) ?? stderr).slice(-TOLD);
  let gone = false;
  const broken = (trouble: Trouble): void => {
    if (gone) return;
    gone = true;
    channel.fail(trouble);
    if (!closing) ended(trouble);
  };
  const over = (how: string, kind: TroubleKind = 'ended'): void => {
    const words = lastWords(said());
    broken(new Trouble(kind, `${how}${words === '' ? '' : ` (${words})`}`, words === '' ? how : words));
  };
  /** Asked to end by its stdin closing, as the protocol has it, and by its signal; then ended. */
  const end = (): void => {
    child.stdin?.end();
    askToEnd(child);
  };
  child.on('error', (error) => over(error.message, 'failed'));
  const how = (code: number | null, signal: NodeJS.Signals | null): string => (signal !== null ? `by ${signal}` : `exit code ${String(code)}`);
  child.on('close', (code, signal) => over(how(code, signal)));
  // Its last words may still be on their way; something it started may keep them open for ever.
  child.on('exit', (code, signal) => void setTimeout(() => over(how(code, signal)), 200));
  /** A server that is busy answers a ping with the rest; how long that takes says nothing. */
  const pings = nowAndThen(() => channel.request('ping', {}, 24 * 60 * 60 * 1000));
  return {
    request(method, params, ms, signal) {
      if (process.platform !== 'win32' || method !== 'tools/call') return channel.request(method, params, ms, signal);
      pings.begin();
      return channel.request(method, params, ms, signal).finally(() => pings.end());
    },
    notify(method, params) {
      if (child.stdin?.writable === true) child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method, ...(params === undefined ? {} : { params }) })}\n`);
    },
    agreed: () => undefined,
    said,
    close() {
      if (closing || gone) return;
      closing = true;
      channel.fail(new Trouble('ended', 'closed'));
      end();
    },
  };
}

/** All that is answered, as text. */
async function textOf(response: Response): Promise<string> {
  const pieces: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > LONGEST) throw tooLong();
    pieces.push(chunk);
  }
  return new TextDecoder().decode(Buffer.concat(pieces));
}

/** The messages of an event stream as they come: each event's name and data. */
async function* eventsOf(body: ReadableStream<Uint8Array>): AsyncGenerator<{ readonly event: string; readonly data: string }> {
  const decoder = new TextDecoder();
  /** The lines of the event being read, and the pieces of the line that has not ended: each looked at once, however long an answer is. */
  let lines: string[] = [];
  let line: string[] = [];
  let size = 0;
  /** The last piece ended with \r: a \n that comes first in the next is of the same line's end. */
  let half = false;
  for await (const chunk of body) {
    const text = decoder.decode(chunk, { stream: true });
    if (text === '') continue;
    const parts = (half && text.startsWith('\n') ? text.slice(1) : text).split(/\r\n|\r|\n/);
    half = text.endsWith('\r');
    for (const [at, part] of parts.entries()) {
      line.push(part);
      size += Buffer.byteLength(part);
      if (size > LONGEST) throw tooLong();
      if (at === parts.length - 1) break;
      const whole = line.join('');
      line = [];
      if (whole !== '') {
        lines.push(whole);
        continue;
      }
      const field = (name: string): string[] => lines.filter((one) => one.startsWith(`${name}:`)).map((one) => one.slice(name.length + 1).replace(/^ /, ''));
      const data = field('data').join('\n');
      const event = field('event')[0] ?? 'message';
      lines = [];
      size = 0;
      if (data !== '') yield { event, data };
    }
  }
}

const messageOf = (data: string): Message | undefined => {
  try {
    return JSON.parse(data) as Message;
  } catch {
    return undefined;
  }
};

export interface HttpSettings {
  readonly url: string;
  readonly headers?: Readonly<Record<string, string>> | undefined;
  readonly fetch: typeof fetch;
  readonly auth?: Auth | undefined;
}

/** Where `fetch` looks for what sends a request. */
const GLOBAL = Symbol.for('undici.globalDispatcher.1');
/**
 * As every request is sent, but for one thing: Node's `fetch` gives an answer five minutes to begin, and as long between
 * two pieces of it. A tool may work longer than that and say nothing meanwhile; how long it is given is said by who asks.
 */
const UNHURRIED = {
  dispatcher: { dispatch: (options: object, handler: unknown): boolean => (globalThis as unknown as Record<symbol, { dispatch(options: object, handler: unknown): boolean }>)[GLOBAL]!.dispatch({ ...options, headersTimeout: 0, bodyTimeout: 0 }, handler) },
} as unknown as RequestInit;

/** Sends with the person's headers and the service's key; asks for a new key once when it is refused. */
function sender(settings: HttpSettings): (init: RequestInit & { readonly headers: Record<string, string> }, url?: string) => Promise<Response> {
  const own = Object.keys(settings.headers ?? {}).some((name) => name.toLowerCase() === 'authorization');
  return async (init, url = settings.url) => {
    const go = async (fresh: boolean): Promise<Response> => {
      const token = own ? undefined : await settings.auth?.token(fresh);
      try {
        return await settings.fetch(url, { ...init, ...UNHURRIED, headers: { 'user-agent': AGENT, ...init.headers, ...(settings.headers ?? {}), ...(token === undefined ? {} : { authorization: `Bearer ${token}` }) } });
      } catch (error) {
        if (init.signal?.aborted === true) throw error;
        const cause = (error as { cause?: { message?: string; code?: string } }).cause;
        const why = cause?.message !== undefined && cause.message !== '' ? cause.message : (cause?.code ?? (error as Error).message);
        throw new Trouble('unreachable', why, why);
      }
    };
    let response = await go(false);
    if (response.status === 401 && !own && settings.auth !== undefined) {
      await response.body?.cancel();
      response = await go(true);
    }
    const asks = response.headers.get('www-authenticate');
    if (response.status === 401 || (response.status === 403 && asks !== null && /^bearer/i.test(asks))) throw new Trouble('sign-in', own ? `it answered ${String(response.status)}: the key given is not accepted` : 'it asks for a sign-in', asks ?? '');
    return response;
  };
}

/** An address, over HTTP: each request a POST; the server's session kept, and the version agreed on. */
export function overHttp(settings: HttpSettings): Wire {
  const send = sender(settings);
  let next = 0;
  let session: string | undefined;
  let version: string | undefined;
  const headers = (): Record<string, string> => ({
    'content-type': 'application/json',
    accept: 'application/json, text/event-stream',
    ...(session === undefined ? {} : { 'mcp-session-id': session }),
    ...(version === undefined ? {} : { 'mcp-protocol-version': version }),
  });
  /** Said, and nothing waited for. */
  const tell = (message: Record<string, unknown>): void => {
    void send({ method: 'POST', headers: headers(), body: JSON.stringify({ jsonrpc: '2.0', ...message }), signal: AbortSignal.timeout(20_000) }).then((response) => response.body?.cancel(), () => undefined);
  };
  return {
    async request(method, params, ms, signal) {
      // Read each time: the person may stop it while the request is out.
      const stopped = (): boolean => signal?.aborted === true;
      if (stopped()) throw new Error('stopped');
      const id = (next += 1);
      const limit = AbortSignal.timeout(ms);
      const both = signal === undefined ? limit : AbortSignal.any([signal, limit]);
      const answered = (message: Message | undefined): unknown => {
        if (message === undefined) throw new Trouble('not-mcp', 'it gave no answer to the request');
        if (message.error !== undefined) throw new Error(message.error.message ?? 'the server answered with an error');
        return message.result;
      };
      try {
        const response = await send({ method: 'POST', headers: headers(), body: JSON.stringify({ jsonrpc: '2.0', id, method, params }), signal: both });
        if (!response.ok) {
          // The protocol asks for 404 when a session is not known; many answer 400, and say so in words.
          const held = session !== undefined && method !== 'initialize';
          const unknown = held && (response.status === 404 || (response.status === 400 && /\bsession\b/i.test(await textOf(response))));
          if (!response.bodyUsed) await response.body?.cancel();
          if (unknown) throw new Trouble('session', 'it no longer knows this session');
          throw new Trouble('status', `it answered ${String(response.status)}`, String(response.status));
        }
        session = response.headers.get('mcp-session-id') ?? session;
        const kind = response.headers.get('content-type') ?? '';
        if (kind.includes('text/event-stream') && response.body !== null) {
          // The answer as soon as it is there: some servers leave the stream open after it.
          for await (const { data } of eventsOf(response.body)) {
            const message = messageOf(data);
            if (message !== undefined && Number(message.id) === id && message.method === undefined) return answered(message);
            if (message?.method !== undefined && message.id !== undefined) tell(reply(message));
          }
          return answered(undefined);
        }
        const text = await textOf(response);
        const messages = [messageOf(text) as Message | readonly Message[] | undefined].flat();
        if (messages[0] === undefined) throw new Trouble('not-mcp', `what answers there does not speak MCP (${kind === '' ? 'no kind given' : kind.split(';')[0]!})`);
        return answered(messages.find((message) => Number(message?.id) === id));
      } catch (error) {
        if (stopped()) {
          // Withdrawn: the server is told.
          tell({ method: 'notifications/cancelled', params: { requestId: id, reason: 'stopped' } });
          throw new Error('stopped');
        }
        if (limit.aborted) {
          if (method !== 'initialize') tell({ method: 'notifications/cancelled', params: { requestId: id, reason: 'no answer in time' } });
          throw late(ms);
        }
        throw error;
      }
    },
    notify: (method, params) => tell({ method, ...(params === undefined ? {} : { params }) }),
    said: () => '',
    agreed(spoken) {
      version = spoken;
    },
    close() {
      // The server's session ended, as the protocol asks; whether it listens is the server's.
      if (session !== undefined) void send({ method: 'DELETE', headers: headers(), signal: AbortSignal.timeout(5_000) }).then((response) => response.body?.cancel(), () => undefined);
    },
  };
}

/** An address that speaks the older way: one stream carries every answer, and says first where to send. */
export async function overEvents(settings: HttpSettings, ms: number, ended: (trouble: Trouble) => void, told: (method: string) => void): Promise<Wire> {
  const send = sender(settings);
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  let to: string | undefined;
  const post = (message: Record<string, unknown>): void => {
    void send({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', ...message }), signal: stop.signal }, to).then(
      (response) => {
        if (!response.ok) channel.refused(message['id'], new Trouble('status', `it answered ${String(response.status)}`, String(response.status)));
        return response.body?.cancel();
      },
      (error: Error) => {
        if (!stop.signal.aborted) channel.refused(message['id'], error);
      },
    );
  };
  const channel = exchange(post, told);
  let response: Response;
  try {
    response = await send({ method: 'GET', headers: { accept: 'text/event-stream' }, signal: stop.signal });
    if (!response.ok) throw new Trouble('status', `it answered ${String(response.status)}`, String(response.status));
    if (response.body === null || !(response.headers.get('content-type') ?? '').includes('text/event-stream')) throw new Trouble('not-mcp', 'what answers there does not speak MCP');
  } catch (error) {
    clearTimeout(timer);
    if (stop.signal.aborted) throw late(ms);
    throw error;
  }
  const events = eventsOf(response.body);
  let closing = false;
  await new Promise<void>((done, fail) => {
    void (async () => {
      let why = new Trouble('ended', 'its stream ended', 'its stream ended');
      try {
        for await (const { event, data } of events) {
          if (event === 'endpoint' && to === undefined) {
            const where = new URL(data, settings.url);
            // Only where the service itself is: what is sent carries the person's key.
            if (where.origin !== new URL(settings.url).origin) return fail(new Trouble('not-mcp', 'it names another place to send to'));
            to = where.href;
            clearTimeout(timer);
            done();
          } else {
            const message = messageOf(data);
            if (message !== undefined) channel.receive(message);
          }
        }
      } catch (error) {
        // Broken off otherwise: as it ending.
        if (error instanceof Trouble) why = error;
      }
      clearTimeout(timer);
      const trouble = stop.signal.aborted && !closing ? late(ms) : why;
      fail(trouble);
      channel.fail(trouble);
      if (!closing) ended(trouble);
    })();
  });
  return {
    request: channel.request,
    notify: (method, params) => post({ method, ...(params === undefined ? {} : { params }) }),
    agreed: () => undefined,
    said: () => '',
    close() {
      closing = true;
      stop.abort();
    },
  };
}
