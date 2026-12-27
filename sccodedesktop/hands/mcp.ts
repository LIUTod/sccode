/**
 * Outside services (MCP): those the person connects and those a project's own file names, each a process or an address
 * it is reached at, each of its tools an entry of the library (`mcp.<service>.<tool>`), reached from code through the
 * `sccode` command — never a longer list of tools in front of the model. How it is spoken to is in `mcp-wire.ts`.
 *
 * The lock holds here too, and the person's rules for every tool. One its server says only reads is allowed; one that
 * says so only by its name (`looksByName`) in ask mode too; any other may change things beyond this computer, so it
 * needs the person's yes (trust lets it, read-only does not). A process is shut in like any command (`confine`), with
 * the folders its settings name (`writes`) open to it besides, unless the person set it `unconfined`.
 *
 * It never holds a turn: starting is waited for a moment and goes on meanwhile; a call has a limit; a service that
 * ended is started again when it is next called, and a call that only read is done again once by itself. What it says of
 * how it is used, and what its program printed, are kept for whoever looks: the model, and the person.
 */

import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import type { Hand, HandResult } from '@sccode/kernel';
import type { Part } from '@sccode/home/format';
import { VERSION } from '@sccode/home/identity';

import { fenced } from './fence.ts';
import { keep } from './keep.ts';
import type { Decision, Lock } from './lock/lock.ts';
import { lastWords, overEvents, overHttp, overStdio, Trouble, type Auth, type TroubleKind, type Wire } from './mcp-wire.ts';
import { firstOf } from './output.ts';
import { personsEnvironment, type Environment } from './shell.ts';

export { type Auth, type TroubleKind } from './mcp-wire.ts';

export type ServerSettings =
  | { readonly command: string; readonly args?: readonly string[]; readonly env?: Readonly<Record<string, string>>; readonly cwd?: string; readonly unconfined?: boolean; readonly writes?: readonly string[] }
  | { readonly url: string; readonly headers?: Readonly<Record<string, string>>; /** The older way, over one event stream. */ readonly events?: boolean };

export interface McpSetup {
  readonly lock: Lock;
  /** Where a server process starts. */
  readonly cwd: string;
  /** The session's `files/`, for pictures a tool returns. */
  readonly files: string;
  /** The person's login environment by default: what a window started from the dock was given has no `npx` on its PATH. */
  readonly env?: Environment;
  /** How long it may take to start, a call to answer, and a caller to wait for a start. */
  readonly startMs?: number;
  readonly callMs?: number;
  readonly waitMs?: number;
  /** How long its program stays without a call. */
  readonly restMs?: number;
  /** Shuts a server process in, as commands are (the lock's table), with the folders its settings open to it besides; absent, it starts as it is. */
  readonly confine?: (argv: readonly string[], writes: readonly string[]) => string[];
  /** How HTTP is spoken; the platform's own by default. */
  readonly fetch?: typeof fetch;
  /** The key of a service signed in to. */
  readonly auth?: Auth;
  /** What code calls it; its name by default, as far as code can write it. */
  readonly called?: string;
  /** What the lock and the person's rules call it, when not by its name (a project's own service). */
  readonly ruleName?: string;
  /** Tells a key by its form, whatever it is named: taken out of what is said of the service. */
  readonly isKey?: (word: string) => boolean;
  /** Hears when its state changes. */
  readonly changed?: () => void;
  /** Hears when its program prints something besides its answers. */
  readonly printed?: () => void;
}

/** What a tool is, as its server says. */
export interface Offer {
  readonly name: string;
  readonly description: string;
  readonly readsOnly: boolean;
}

/** Why it is not there: its kind, in words, and the particulars. */
export interface Why {
  readonly kind: TroubleKind;
  readonly text: string;
  readonly detail?: string;
  /** The last its program printed, where it says more than that. */
  readonly said?: string;
}

/** `idle`: not started, or ended and started again when next called. */
export type ServerState = 'idle' | 'starting' | 'connected' | 'failed' | 'sign-in';

export interface Server {
  readonly name: string;
  /** Its tools as hands, started if it is not, waited for a moment (`waitMs`); empty, with `why`, when they are not there. */
  tools(waitMs?: number): Promise<readonly Hand[]>;
  /** The tools it offered when it was last there. */
  offers(): readonly Offer[];
  state(): ServerState;
  why(): Why | undefined;
  /** How it is used, as it said when it was last connected to. */
  instructions(): string | undefined;
  /** The last its program printed besides its answers, now or before it ended; without the keys it was given. */
  said(): string;
  /** One that failed may be tried again now (it was changed, or signed in to). */
  again(): void;
  /** Its settings are others now: it takes nothing new, and is closed once what it has in hand is over (a call has its time, `callMs`). */
  retire(over: () => void): void;
  close(): void;
}

/** What a service's answer holds besides: its data, for code (never recorded, never the model's words). */
export interface ServiceResult extends HandResult {
  readonly data?: unknown;
}

interface Tool {
  readonly name: string;
  readonly description?: string;
  readonly inputSchema?: Record<string, unknown>;
  readonly annotations?: { readonly readOnlyHint?: boolean; readonly destructiveHint?: boolean };
}

const PROTOCOL = '2025-06-18';
/** What an address of the older way answers to a request sent straight to it. */
const OLDER: ReadonlySet<string> = new Set(['400', '404', '405']);
/**
 * Starting may bring the service from the network first (`npx -y …`, `uvx …`), over a slow line some hundred megabytes:
 * whoever waits is told how it goes meanwhile (`WAIT_MS`). An address has nothing to bring.
 */
export const START_MS = 15 * 60_000;
const REACH_MS = 120_000;
/**
 * Only for a call nobody waits for any more: a picture rendered or a project built takes as long as it takes. A command
 * that calls one goes on in the background by itself, and can be stopped.
 */
export const CALL_MS = 30 * 60_000;
/** What one caller waits for a start: past it the caller is told, and the start goes on. */
export const WAIT_MS = 25_000;
/** One that failed is not tried again for each call of a loop. */
const AGAIN_MS = 30_000;
/** A program nobody has asked for this long is ended, as each session has its own of every service; it is started again when it is next called. */
export const REST_MS = 30 * 60_000;
/** `name` as code can write it; where another has that already (`taken`), with a number after it. */
export function callable(name: string, taken?: { has(name: string): boolean }): string {
  const base = name.replace(/[^A-Za-z0-9_-]/g, '_');
  let called = base;
  for (let more = 2; taken?.has(called) === true; more += 1) called = `${base}_${String(more)}`;
  return called;
}

/** What a tool's name begins with when it only reads; and what says, anywhere in it, that it does more. */
const READS = /^(?:get|list|search|find|read|fetch|describe|show|view|lookup|count)$/;
const DOES_MORE = /^(?:and|or|then|create|add|update|set|upsert|insert|edit|write|replace|rename|move|delete|remove|clear|reset|send|save|store|mark|close|run|execute|exec|call|invoke|click|tap|fill|submit|upload|drag|drop|apply|install|uninstall|publish|deploy|approve|cancel|kill|purge|enable|disable)$/;
/** Many services leave out whether a tool only reads: its name tells, unless they say that it does not. The service's own name may stand first. */
export function looksByName(service: string, { name, annotations }: Pick<Tool, 'name' | 'annotations'>): boolean {
  if (annotations?.readOnlyHint === false || annotations?.destructiveHint === true) return false;
  const wordsOf = (text: string): string[] => text.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter((word) => word !== '');
  const words = wordsOf(name);
  const its = wordsOf(service);
  while (words.length > 1 && !READS.test(words[0]!) && its.includes(words[0]!)) words.shift();
  return words[0] !== undefined && READS.test(words[0]) && !words.some((word) => DOES_MORE.test(word));
}

/** Its arguments as they are declared; what a careless server writes amiss in them is left out. */
function schemaOf(tool: Tool): Record<string, unknown> {
  const { required, properties, ...rest } = tool.inputSchema ?? { type: 'object' };
  return { ...rest, ...(typeof properties === 'object' && properties !== null ? { properties } : {}), ...(Array.isArray(required) ? { required } : {}) };
}

/** What comes of `work`, waited for so long, or until it is stopped. */
const within = async <T>(work: Promise<T>, ms: number, signal?: AbortSignal): Promise<T | undefined> => {
  let give: () => void = () => undefined;
  const enough = new Promise<undefined>((done) => (give = () => done(undefined)));
  const timer = setTimeout(give, ms);
  signal?.addEventListener('abort', give, { once: true });
  if (signal?.aborted === true) give();
  try {
    return await Promise.race([work, enough]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', give);
  }
};

/** The name of a variable or a header that holds a key. */
const HOLDS_KEY = /key|token|secret|pass(?:w|phrase|[_-]|$)|pwd|auth|credential|cookie|(?:^|[_-])pat(?:[_-]|$)/i;
/** A piece of an address's path no one would write by hand: some services put the key there (`/s/<key>/mcp`). */
const DRAWN = /^(?=[^\d]*\d)(?=[\d\W_]*[A-Za-z])[\w~+=%-]{20,}$/;
/**
 * The keys written into one word of a command, or into an address: `--token=…`, `Authorization: Bearer …`,
 * `?api_key=…`, `user:…@`, and those told by their form (`isKey`). One word each: what has a space in it may be a
 * command, and is not hidden.
 */
function keysInWord(word: string, isKey: (word: string) => boolean): string[] {
  const named = /^-*([\w-]+)(?:=|:\s*(?:\w+\s+)?)(\S+)$/.exec(word);
  const inAddress = [...word.matchAll(/[?&]([\w.-]+)=([^&#\s]+)/g)].flatMap(([, name, value]) => (HOLDS_KEY.test(name!) || isKey(value!) ? [value!] : []));
  const [, path] = /^[a-z][\w+.-]*:\/\/[^/\s?#]+([^\s?#]*)/i.exec(word) ?? [];
  const inPath = (path ?? '').split('/').filter((piece) => DRAWN.test(piece) || isKey(piece));
  const formed = !/\s|:\/\//.test(word) && isKey(word) ? [word] : [];
  return [...(named !== null && HOLDS_KEY.test(named[1]!) ? [named[2]!] : []), ...inAddress, ...inPath, ...[...word.matchAll(/:\/\/[^\s/:@]*:([^\s/@]+)@/g)].map((found) => found[1]!), ...formed];
}
/** Those in a command's arguments: named in the word itself, or by the option before it. */
const keysInArguments = (args: readonly string[], isKey: (word: string) => boolean): string[] => args.flatMap((arg, at) => [...keysInWord(arg, isKey), ...(/^-+[\w-]+$/.test(args[at - 1] ?? '') && HOLDS_KEY.test(args[at - 1]!) && !/^-|\s/.test(arg) ? [arg] : [])]);
/**
 * Takes the keys a service was given out of a text: a program may print what it was started with. Not the names they
 * are read by (`${NAME}`), nor where a file with one is. `isKey` tells one by its form, whatever it is named.
 */
export function withoutKeys(settings: ServerSettings, isKey: (word: string) => boolean = () => false): (text: string) => string {
  const given =
    'url' in settings
      ? [...Object.values(settings.headers ?? {}).flatMap((one) => [one, one.replace(/^\w+\s+/, '')]), ...keysInWord(settings.url, isKey)]
      : [...Object.entries(settings.env ?? {}).flatMap(([name, value]) => (HOLDS_KEY.test(name) ? [value] : keysInArguments(value.split(/\s+/), isKey))), ...keysInArguments(settings.args ?? [], isKey)];
  const keys = [...new Set(given)].filter((one) => one.length >= 6 && !one.includes('${') && !/^(?:[~.]*\/|[A-Za-z]:\\)/.test(one)).sort((a, b) => b.length - a.length);
  return (text) => keys.reduce((rest, key) => rest.replaceAll(key, '•••'), text);
}

/** `~/…` as a whole path, from the person's folder. */
const fromHome = (path: string, env: Environment): string => (/^~(?=[\\/]|$)/.test(path) ? join(env['HOME'] ?? env['USERPROFILE'] ?? homedir(), path.slice(1)) : path);

const EXTENSIONS: Readonly<Record<string, string>> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp', 'image/svg+xml': '.svg', 'audio/wav': '.wav', 'audio/mpeg': '.mp3', 'audio/ogg': '.ogg', 'application/pdf': '.pdf', 'application/json': '.json', 'text/plain': '.txt', 'text/html': '.html', 'text/csv': '.csv' };

interface Content {
  readonly type: string;
  readonly text?: string;
  readonly data?: string;
  readonly mimeType?: string;
  readonly uri?: string;
  readonly name?: string;
  readonly description?: string;
  readonly resource?: { readonly text?: string; readonly uri?: string; readonly blob?: string; readonly mimeType?: string };
}

/** The data in an answer, for code: what the service gives as such, or its one text when that is JSON. */
function dataOf(result: { readonly content?: readonly Content[]; readonly structuredContent?: unknown }): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const [only, ...more] = result.content ?? [];
  if (only?.type !== 'text' || more.length > 0 || !/^\s*[[{]/.test(only.text ?? '')) return undefined;
  try {
    return JSON.parse(only.text!) as unknown;
  } catch {
    return undefined;
  }
}

export function connectServer(name: string, settings: ServerSettings, setup: McpSetup): Server {
  const startMs = setup.startMs ?? ('url' in settings ? REACH_MS : START_MS);
  const callMs = setup.callMs ?? CALL_MS;
  const waitMs = setup.waitMs ?? WAIT_MS;
  const restMs = setup.restMs ?? REST_MS;

  /** One life of the service: from starting it until it ends or is closed. */
  interface Life {
    readonly began: number;
    wire?: Wire;
    connected: boolean;
    /** Its tools, once it is there; undefined when it could not be. */
    ready: Promise<readonly Hand[] | undefined>;
  }
  let life: Life | undefined;
  let trouble: Why | undefined;
  let failed: number | undefined;
  let offered: readonly Offer[] = [];
  let instructions: string | undefined;
  /** What the life now, or the last one, printed. */
  let printed: () => string = () => '';
  const clean = withoutKeys(settings, setup.isKey);
  const said = (): string => stripVTControlCharacters(printed()).trim();
  /** Every text in an answer without them. */
  const cleaned = <T>(value: T): T => (typeof value === 'string' ? clean(value) : Array.isArray(value) ? value.map(cleaned) : typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).map(([key, one]) => [key, cleaned(one)])) : value) as T;
  let closed = false;
  /** It is to end once nothing is under way, and who is told then. */
  let retired: (() => void) | undefined;
  /** Requests under way, and what ends it when no more come. */
  let asking = 0;
  let resting: ReturnType<typeof setTimeout> | undefined;
  /** It was ended unused, and what it kept in memory went with it: said with the next answer. */
  let rested = false;
  const changed = (): void => setup.changed?.();
  const rest = (): void => {
    clearTimeout(resting);
    if (asking > 0 || !('command' in settings)) return;
    resting = setTimeout(() => {
      if (life?.connected !== true) return;
      const { wire } = life;
      life = undefined;
      rested = true;
      wire?.close();
      changed();
    }, restMs);
    resting.unref();
  };

  const whyOf = (error: unknown): Why => {
    const printedNow = said();
    const message = clean((error as Error).message);
    if (!(error instanceof Trouble)) return { kind: 'failed', text: `${name} could not be reached: ${message}`, detail: message };
    return { kind: error.kind, text: error.kind === 'ended' ? `${name} ended: ${message}` : error.kind === 'too-long' ? `${name} sent ${message}, and the connection was ended` : `${name} could not be reached: ${message}`, ...(error.detail === undefined ? {} : { detail: clean(error.detail) }), ...(printedNow === '' || printedNow === clean(error.detail ?? '') ? {} : { said: printedNow }) };
  };

  const open = async (mine: Life, older = false): Promise<Wire> => {
    /** It ended by itself: gone, and started again when next called. While starting, the handshake says so. */
    const ended = (): void => {
      if (life !== mine || !mine.connected) return;
      life = undefined;
      changed();
    };
    // Its tools changed: asked for again when next needed.
    const told = (method: string): void => {
      if (method !== 'notifications/tools/list_changed' || life !== mine || !mine.connected || mine.wire === undefined) return;
      const had = mine.ready;
      mine.ready = listed(mine.wire).catch(() => had);
    };
    if ('url' in settings) {
      const http = { url: settings.url, headers: settings.headers, fetch: setup.fetch ?? fetch, auth: setup.auth };
      return settings.events === true || older ? overEvents(http, startMs, ended, told) : overHttp(http);
    }
    const env = { ...(setup.env ?? (await personsEnvironment())), ...(settings.env ?? {}) };
    const writes = (settings.writes ?? []).map((path) => resolve(setup.cwd, fromHome(path, env)));
    // Made before it starts: a folder that is not there cannot be opened to what is shut in (Linux). For the person alone:
    // some keep nothing in one that others can write in, as new folders are on many a Linux.
    for (const path of writes) mkdirSync(path, { recursive: true, mode: 0o700 });
    const { confine } = setup;
    return overStdio({ command: settings.command, args: settings.args, env, cwd: settings.cwd === undefined ? setup.cwd : resolve(setup.cwd, settings.cwd), confine: settings.unconfined === true || confine === undefined ? undefined : (argv) => confine(argv, writes), clean }, ended, told, setup.printed);
  };

  const listed = async (wire: Wire): Promise<readonly Hand[]> => {
    const tools: Tool[] = [];
    let cursor: string | undefined;
    for (let more = true; more; ) {
      const page = (await wire.request('tools/list', cursor === undefined ? {} : { cursor }, startMs)) as { tools?: Tool[]; nextCursor?: string | null } | undefined;
      tools.push(...(page?.tools ?? []));
      // No next page may be said as null or as nothing, and one asked for already would come for ever.
      const next = page?.nextCursor;
      more = typeof next === 'string' && next !== '' && next !== cursor && tools.length < 10_000;
      cursor = next ?? undefined;
    }
    offered = tools.map((tool) => ({ name: tool.name, description: (tool.description ?? '').replace(/\s+/g, ' ').trim(), readsOnly: tool.annotations?.readOnlyHint === true }));
    const taken = new Set<string>();
    return tools.map((tool) => {
      const called = callable(tool.name, taken);
      taken.add(called);
      return handFor(tool, called);
    });
  };

  const begin = (): Life => {
    trouble = undefined;
    failed = undefined;
    const mine: Life = { began: performance.now(), connected: false, ready: Promise.resolve(undefined) };
    mine.ready = (async () => {
      try {
        let wire = await open(mine);
        mine.wire = wire;
        printed = wire.said;
        if (life !== mine) {
          wire.close();
          return undefined;
        }
        const greet = (): Promise<unknown> => wire.request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'sccode', version: VERSION } }, startMs);
        let hello: { protocolVersion?: unknown; instructions?: unknown } | undefined;
        try {
          hello = (await greet()) as typeof hello;
        } catch (error) {
          // An address that takes nothing sent to it may speak the older way, which many settings do not say: tried once,
          // as the protocol asks of a client. What it said at first is what is said of it when that is not it either.
          if (!('url' in settings) || settings.events === true || !(error instanceof Trouble) || !OLDER.has(error.detail ?? '')) throw error;
          wire.close();
          wire = await open(mine, true).catch(() => Promise.reject(error));
          mine.wire = wire;
          if (life !== mine) {
            wire.close();
            return undefined;
          }
          hello = (await greet()) as typeof hello;
        }
        if (typeof hello?.protocolVersion === 'string') wire.agreed(hello.protocolVersion);
        instructions = typeof hello?.instructions === 'string' && hello.instructions.trim() !== '' ? hello.instructions.trim() : undefined;
        wire.notify('notifications/initialized');
        const hands = await listed(wire);
        mine.connected = true;
        rest();
        changed();
        return hands;
      } catch (error) {
        mine.wire?.close();
        if (life !== mine) return undefined;
        life = undefined;
        trouble = whyOf(error);
        failed = performance.now();
        changed();
        return undefined;
      }
    })();
    return mine;
  };

  const close = (): void => {
    closed = true;
    clearTimeout(resting);
    const mine = life;
    life = undefined;
    mine?.wire?.close();
    retired?.();
  };
  /** The life it has, or a new one; none while it is closed or on its way out, or failed a moment ago. */
  const alive = (): Life | undefined => {
    if (life !== undefined || closed || retired !== undefined) return life;
    if (failed !== undefined && performance.now() - failed < AGAIN_MS) return undefined;
    life = begin();
    changed();
    return life;
  };

  const why = (): Why | undefined => {
    if (life === undefined || life.connected) return trouble;
    const last = lastWords(said());
    return { kind: 'starting', text: `${name} is still starting (${String(Math.round((performance.now() - life.began) / 1000))} s so far${last === '' ? '' : `; its last words: ${last}`})`, ...(last === '' ? {} : { detail: last }) };
  };

  /** One request to it, started if it is not there. */
  const ask = async (method: string, params: Record<string, unknown>, signal: AbortSignal): Promise<unknown> => {
    const mine = alive();
    if (mine !== undefined) await within(mine.ready, waitMs, signal);
    if (retired !== undefined) throw new Trouble('starting', `the settings of ${name} were changed meanwhile. Called again, it is reached as they are now.`);
    if (mine?.connected !== true) throw new Trouble('starting', why()?.text ?? `${name} is not there`);
    asking += 1;
    clearTimeout(resting);
    return mine
      .wire!.request(method, params, callMs, signal)
      .catch((error: unknown) => {
        // It is begun again by whoever asks next: once, though several calls that were out are told the same.
        if (error instanceof Trouble && error.kind === 'session' && life === mine) life = undefined;
        throw error;
      })
      .finally(() => {
        asking -= 1;
        if (retired === undefined) rest();
        else if (asking === 0) close();
      });
  };

  const handFor = (tool: Tool, called: string): Hand => {
    // Called by another name than its own, it says its own first.
    const what = [...(called === tool.name || tool.description === undefined ? [] : [tool.name]), tool.description ?? tool.name].join(': ');
    const readsOnly = tool.annotations?.readOnlyHint === true;
    const looks = !readsOnly && looksByName(name, tool);
    return {
      name: `mcp.${setup.called ?? callable(name)}.${called}`,
      description: `${what.replace(/\s+/g, ' ').trim()}${readsOnly || looks ? '' : ' (may change things beyond this computer: needs the person\'s yes)'}`,
      parameters: schemaOf(tool),
      concurrent: readsOnly,
      async run(args, ctx): Promise<ServiceResult> {
        const decision: Decision = await setup.lock.check({ kind: 'service', server: setup.ruleName ?? name, tool: tool.name, what: `${name}: ${tool.name} ${firstOf(JSON.stringify(args), 300)}`, ...(readsOnly ? { reads: readsOnly } : looks ? { looks } : {}) }, ctx.signal);
        if (ctx.signal.aborted) return { ok: false, text: 'Not called: stopped.' };
        await ctx.gate({ allow: decision.allow, by: decision.by, ...(decision.rule === undefined ? {} : { rule: decision.rule }), ...(decision.note === undefined ? {} : { note: decision.note }) });
        if (!decision.allow) return { ok: false, text: `Not called. ${decision.note ?? 'The lock said no.'}` };
        const call = (): Promise<unknown> => ask('tools/call', { name: tool.name, arguments: args ?? {} }, ctx.signal);
        let result: { content?: readonly Content[]; structuredContent?: unknown; isError?: boolean };
        try {
          result = ((await call().catch((error: unknown) => {
            if (ctx.signal.aborted || !(error instanceof Trouble)) throw error;
            // A session it forgot was never begun with this call in it; one that ended may have done it already, which
            // matters only when it changes something.
            if (error.kind !== 'session' && (error.kind !== 'ended' || !readsOnly)) throw error;
            return call();
          })) ?? {}) as typeof result;
        } catch (error) {
          if (ctx.signal.aborted) return { ok: false, text: `${name}: stopped.` };
          const message = clean((error as Error).message);
          if (!(error instanceof Trouble)) return { ok: false, text: `${name} failed: ${message}` };
          if (error.kind === 'ended') return { ok: false, text: `${name} ended while it ran ${tool.name} (${message}): ${readsOnly ? 'twice, the second time after it was started again' : 'whether it was done is not known'}. It is started again when it is next called.` };
          if (error.kind === 'too-long') return { ok: false, text: `${name} sent ${message} while ${tool.name} ran, and the connection was ended${readsOnly ? '' : ': whether it was done is not known'}.` };
          if (error.kind === 'slow') return { ok: false, text: `${name} gave ${message.replace('no answer', `no answer to ${tool.name}`)}; it was told to stop.` };
          return { ok: false, text: error.kind === 'starting' ? `Not called: ${message}` : whyOf(error).text };
        }
        // What went wrong is often said with the whole of a refused request. What a tool gives otherwise is left as it is: a file it read may be written again.
        if (result.isError === true) result = cleaned(result);
        const words: string[] = [];
        const kept: string[] = [];
        const pictures: Part[] = [];
        const store = (what: string, data: string, mime: string | undefined): void => {
          const file = keep(setup.files, Buffer.from(data, 'base64'), EXTENSIONS[mime ?? ''] ?? (what === 'picture' ? '.png' : ''));
          if (what === 'picture') pictures.push({ type: 'image', path: file.path, ...(mime === undefined ? {} : { mime }) });
          kept.push(`(a ${what}: ${file.absolute})`);
        };
        for (const item of result.content ?? []) {
          if (item.type === 'text' && item.text !== undefined) words.push(item.text);
          else if (item.type === 'image' && item.data !== undefined) store('picture', item.data, item.mimeType);
          else if (item.type === 'audio' && item.data !== undefined) store('sound', item.data, item.mimeType);
          else if (item.type === 'resource_link' && item.uri !== undefined) words.push(`(a link: ${[item.uri, item.name].filter((one) => one !== undefined).join(' ')}${item.description === undefined ? '' : `: ${item.description}`})`);
          else if (item.type === 'resource' && item.resource?.text !== undefined) words.push(item.resource.text);
          else if (item.type === 'resource' && item.resource?.blob !== undefined) store('file', item.resource.blob, item.resource.mimeType);
          else if (item.type === 'resource' && item.resource?.uri !== undefined) words.push(`(a resource: ${item.resource.uri})`);
        }
        if (words.length === 0 && result.structuredContent !== undefined) words.push(JSON.stringify(result.structuredContent));
        // The service's words, framed as its own (`fence.ts`); where its pictures are kept is sccode's word, outside them.
        const again = rested ? [`(${name} had been ended after ${String(Math.round(restMs / 60_000))} minutes without a call, and was started again for this one: what it held in memory is gone.)`] : [];
        rested = false;
        const text = [...(words.length === 0 && kept.length > 0 ? [] : [fenced(`the outside service ${name}`, words.join('\n') || '(no output)')]), ...kept, ...again].join('\n');
        const data = dataOf(result);
        return { ok: result.isError !== true, ...(pictures.length === 0 ? { text } : { parts: [{ type: 'text', text }, ...pictures] }), ...(data === undefined ? {} : { data }) };
      },
    };
  };

  return {
    name,
    async tools(wait = waitMs) {
      const mine = alive();
      return mine === undefined ? [] : ((await within(mine.ready, wait)) ?? []);
    },
    offers: () => offered,
    instructions: () => instructions,
    said,
    state: () => (life !== undefined ? (life.connected ? 'connected' : 'starting') : trouble === undefined ? 'idle' : trouble.kind === 'sign-in' ? 'sign-in' : 'failed'),
    why,
    again() {
      trouble = undefined;
      failed = undefined;
    },
    retire(over) {
      retired = over;
      if (asking === 0) close();
    },
    close,
  };
}
