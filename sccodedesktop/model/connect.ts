/**
 * The kernel's model on top of the wire layer: it answers, or it fails honestly. Retrying a broken
 * connection is done here and nowhere else; the kernel only ever sees an answer or a failure.
 */

import { randomUUID } from 'node:crypto';

import { bothUsed, type AskedBefore, type ContextCall, type Message as Said, type Part } from '@sccode/home/format';
import { AGENT } from '@sccode/home/identity';
import type { Answer, Cost, Failure, Model, ModelLive, ProposedCall, Request } from '@sccode/kernel';

import { openLength, ownLength, passesByItself, refusesLength, type Length } from './answer-length.ts';
import { addressFor } from './catalog.ts';
import { composing } from './composing.ts';
import { levelsBetween, noneRefused, openDepth, type Between, type Depth, type Refused } from './depth.ts';
import { ENDED_EARLY, failureKind, wordsOf, worthAsking } from './failures.ts';
import { openSight, type Prepared, type Sight } from './pictures.ts';
import { onThisNetwork, unreached } from './proxy.ts';
import { extrasOf, noExtras, openBeside, type Extras, type Service } from './beside.ts';
import { fieldOf, givenBack, saidOfThinking, wantedBy, wantsOtherwise, type Wanted } from './thinking-back.ts';
import { APIConnectionError, APIFinishReasonError, APIProviderRateLimitError, APIStatusError } from './wire/errors.ts';
import { generate, type GenerateResult } from './wire/generate.ts';
import { mergeInPlace, type ContentPart, type Message } from './wire/message.ts';
import type { ChatProvider, StreamedMessage, ThinkingEffort } from './wire/provider.ts';
import { waysByName, type ThinkingWays } from './wire/thinking.ts';
import { resolveDefaultMaxTokens } from './wire/providers/anthropic.ts';
import { createProvider, type ProviderConfig } from './wire/providers/index.ts';
import type { Tool } from './wire/tool.ts';
import { forgetSearches } from './web-search.ts';
import { withoutWritten } from './written.ts';

/** One model service, as the person configured it. Which protocol, which model, where, with which key. */
export interface Connection {
  readonly protocol: 'anthropic' | 'openai' | 'openai_responses' | 'google-genai';
  readonly model: string;
  readonly baseUrl?: string;
  /** One key, or several the wire layer rotates through when one is rate limited. */
  readonly key?: string | readonly string[];
  /** In place of a key: what to ask with now, from a sign-in that is renewed; `fresh`: the last one was refused. None: that is over. */
  readonly token?: (fresh?: boolean) => Promise<string | undefined>;
  /** How hard it is to think: one of its levels, the nearest of them when it does not have this one, or, when none was chosen, its usual one. */
  readonly thinking?: ThinkingEffort;
  /** What it takes, as the catalogue says; absent: told from its name, or the chosen level is sent as it is. */
  readonly ways?: ThinkingWays;
  /** It does not think: nothing is said of it. */
  readonly thinks?: false;
  /** Whether it takes pictures, as the person or the catalogue says; absent: they are sent, and its service says. */
  readonly pictures?: boolean;
  /** The context window in tokens, when the person or the service's catalog knows it. */
  readonly window?: number;
  /** The longest answer it writes, in tokens, when the person or the catalogue knows it. */
  readonly output?: number;
}

export interface Connected {
  readonly model: Model;
  /** The context window, for the session to decide when to make room; undefined when unknown. */
  readonly window: number | undefined;
}

export interface RetryPolicy {
  /** Attempts after the first. */
  readonly retries: number;
  /** Waits `ms`, or less when `signal` stops it. */
  readonly sleep: (ms: number, signal: AbortSignal) => Promise<void>;
  /** From 0 to 1, another each time: by how much a wait for a busy service is longer, so that several sessions do not all ask again at one moment. None: by nothing. */
  readonly spread?: () => number;
}

const sleep = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise((done) => {
    if (signal.aborted) return done();
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', () => {
      clearTimeout(timer);
      done();
    }, { once: true });
  });

export const DEFAULT_RETRY: RetryPolicy = { retries: 5, sleep, spread: Math.random };

export function connect(connection: Connection, retry: RetryPolicy = DEFAULT_RETRY): Connected {
  const options = {
    model: connection.model,
    // Not the name of the library the request is made with, which a packed program has in a shortened form at that.
    // A sign-in's questions have a name each; those of a conversation have its own instead (`beside.ts`).
    defaultHeaders: { 'User-Agent': AGENT, ...(connection.token === undefined ? {} : { 'session-id': randomUUID() }) },
    ...(connection.token === undefined ? {} : { packs: true }),
    ...(connection.baseUrl === undefined ? {} : { baseUrl: addressFor(connection.protocol, connection.baseUrl) }),
    ...(connection.key === undefined ? {} : { apiKey: typeof connection.key === 'string' ? connection.key : [...connection.key] }),
    ...(claudes(connection) ? { defaultMaxTokens: connection.output } : {}),
  };
  const provider = createProvider({ type: connection.protocol, ...options } as ProviderConfig);
  const ways = connection.ways ?? waysByName(connection.model);
  const depth = connection.thinks === false ? undefined : openDepth(connection.thinking, ways, connection.protocol, refusedBy(connection));
  const window = connection.window ?? provider.getContextSizeLimit?.();
  return { model: modelOf(provider, retry, (words) => withoutKey(words, connection.key), sightOf(connection), lengthOf(connection, window), depth, backTo(connection), endOf(connection), connection.token, extrasFor(connection, connection.token !== undefined)), window };
}

/** What each connection's service refused of thinking, kept as `sights` are. */
const refusals = new Map<string, Refused>();
export function refusedBy({ protocol, baseUrl, model }: { readonly protocol: string; readonly baseUrl?: string | undefined; readonly model: string }): Refused {
  const name = JSON.stringify([protocol, baseUrl, model]);
  const had = refusals.get(name) ?? noneRefused();
  refusals.set(name, had);
  return had;
}

/** How each connection's service wants thinking back, kept as `sights` are. */
const backs = new Map<string, Wanted>();
function backTo({ protocol, baseUrl, model }: Connection): Wanted {
  const name = JSON.stringify([protocol, baseUrl, model]);
  const had = backs.get(name) ?? wantedBy({ protocol, baseUrl, model });
  backs.set(name, had);
  return had;
}

/** What each connection's service takes beside a question, kept as `sights` are. A sign-in's service is another than that a key is for. */
const extras = new Map<string, Extras>();
function extrasFor({ protocol, baseUrl, model }: Pick<Service, 'protocol' | 'baseUrl' | 'model'>, signedIn: boolean): Extras {
  const name = JSON.stringify([protocol, baseUrl, model, signedIn]);
  const had = extras.get(name) ?? extrasOf({ protocol, baseUrl, model, signedIn });
  extras.set(name, had);
  return had;
}

/** Whether what its service has read holds when the level is changed: it is told between the messages there, and did not refuse that. */
export function keepsReading(connection: Pick<Service, 'protocol' | 'baseUrl' | 'model'>, signedIn: boolean): boolean {
  const { between, takes } = extrasFor(connection, signedIn);
  return between && takes.get('level') !== false;
}

/** How long an answer each connection's service was found to give, kept as `sights` are. */
const lengths = new Map<string, Length>();
function lengthOf(connection: Connection, window: number | undefined): Length {
  const { protocol, baseUrl, model, output } = connection;
  const name = JSON.stringify([protocol, baseUrl, model, output, window]);
  const had = lengths.get(name) ?? (claudes(connection) ? ownLength(resolveDefaultMaxTokens(model, output)) : openLength(output, window, protocol === 'anthropic' ? resolveDefaultMaxTokens(model) : undefined));
  lengths.set(name, had);
  return had;
}
/** Claude over its own protocol, which has a length with every question: how much each of them writes is known by name, unless its service or the person gives it less. */
const claudes = ({ protocol, model }: Connection): boolean => protocol === 'anthropic' && model.toLowerCase().includes('claude');

/** What each connection's service answered to pictures, kept while the program runs: a model is connected anew for each session. */
const sights = new Map<string, Sight>();
function sightOf({ protocol, baseUrl, model, pictures }: Pick<Connection, 'protocol' | 'baseUrl' | 'model' | 'pictures'>): Sight {
  const name = JSON.stringify([protocol, baseUrl, model, pictures]);
  const had = sights.get(name) ?? openSight(pictures);
  sights.set(name, had);
  return had;
}
/** Whether a connection takes pictures, as far as is known: its settings, or its service since the program started. */
export const takesPictures = (connection: Pick<Connection, 'protocol' | 'baseUrl' | 'model' | 'pictures'>): boolean | undefined => sightOf(connection).takes();

/**
 * Whether a service marks where an answer ends, from what it has done: a stream without the mark is an answer cut on
 * the way, except from a service that never sends one. Which it is, is not known before the first is seen: an answer
 * without is then asked for once more, and the service taken for one of those when that one has none either.
 */
interface End {
  marked: boolean | undefined;
}
/** Of each connection's service, kept as `sights` are. */
const ends = new Map<string, End>();
function endOf({ protocol, baseUrl, model }: Connection): End {
  const name = JSON.stringify([protocol, baseUrl, model]);
  const had = ends.get(name) ?? { marked: undefined };
  ends.set(name, had);
  return had;
}

/** Forgets what the services answered: each is sent pictures, the level chosen, the length known, the thinking it is taken to want and what goes beside the question again, and answers anew. */
export const forgetAnswered = (): void => (sights.clear(), refusals.clear(), lengths.clear(), backs.clear(), ends.clear(), extras.clear(), forgetSearches());

/** What a service said, without the key: some say back the one they were given, and what failed is shown and recorded. */
export function withoutKey(words: string, key: string | readonly string[] | undefined): string {
  return (typeof key === 'string' ? [key] : (key ?? [])).reduce((text, one) => (one.length < 6 ? text : text.replaceAll(one, '····')), words);
}

/** The kernel's model over any wire-layer provider (also how tests give it a scripted one). `hide`: takes out of a failure's words what must not be told. */
export function modelOf(provider: ChatProvider, retry: RetryPolicy = DEFAULT_RETRY, hide: (words: string) => string = (words) => words, sight: Sight = openSight(), length: Length = openLength(), depth?: Depth, back: Wanted = wantedBy({ protocol: '', model: '' }), end: End = { marked: undefined }, token?: Connection['token'], known: Extras = noExtras()): Model {
  return {
    async ask(request: Request, signal: AbortSignal, live: (event: ModelLive) => void, waiting?: (askNow: () => void) => void): Promise<Answer | Failure> {
      let pictures = sight.prepare(request.messages);
      // First what holds here, after a system text that is the same everywhere (`kernel/types.ts`).
      const opening: Message[] = request.here === undefined || request.here === '' ? [] : [{ role: 'user', content: wrap([{ type: 'text', text: request.here }], 'sccode'), toolCalls: [] }];
      const field = fieldOf(request.messages);
      const levels = (): Between | undefined => levelsBetween(request.thought, depth?.level, request.messages);
      const beside = openBeside(known, request.conversation, request.messages, levels() !== undefined);
      /** How the thinking of earlier answers went back in the last request. */
      let how = back.how;
      /** The changes of the level that are told between the messages of the last request. */
      let between: Between | undefined;
      /** Asked without thinking, this question alone: its service does not take an earlier answer without any. */
      let unthinking = false;
      const wired = (): Message[] => {
        how = back.how;
        between = beside.between() && !unthinking ? levels() : undefined;
        const said = request.messages.flatMap((message, at) => {
          if (!saysSomething(message)) return [];
          const thinks = between?.before.get(at);
          return [{ ...toWire(message.role === 'assistant' ? { ...message, parts: beside.given(givenBack(message, back, how, field)) } : message, pictures), ...(thinks === undefined ? {} : { thinks }) }];
        });
        return [...opening, ...said].map(inWhole);
      };
      let history = wired();
      const system = whole(request.system);
      const tools: Tool[] = request.tools.map((tool) => ({ name: tool.name, description: whole(tool.description), parameters: tool.parameters as Tool['parameters'] }));
      let unmarked = 0;
      let asked = length.ask(request);
      let lengthsRefused = 0;
      /** The sign-in's key was refused, and a new one asked for: once in a question. */
      let renewed = false;
      const began = Date.now();
      let before: Omit<AskedBefore, 'ms'> | undefined;
      /** What the last attempt that got to write anything had written: on the screen until another one writes. */
      let shown: readonly Part[] = [];
      /** Attempts that came to nothing, but for those that did not reach the service or found it busy. */
      let tries = 0;
      /** Not reached, or busy, time after time: since when, how often, and how long it was tried and waited for. */
      let away: { readonly since: string; readonly tries: number; ms: number } | undefined;
      /** So many keys may still be tried without a wait between; after each wait one more, for its limit may be over by then. */
      let turns = retry.retries;
      for (;;) {
        // Each attempt starts empty: nothing of a retried attempt is kept, and what it used is told apart from the next one's (`before`).
        const written: ContentPart[] = [];
        onThisNetwork();
        const started = Date.now();
        let first: number | undefined;
        const writes = composing();
        let opened: StreamedMessage | undefined;
        // Refused, and with that known to take none: said as that.
        const unseen = () => (sight.takes() === false ? pictures.unseen.map((one) => ({ ...one, why: 'model' as const })) : pictures.unseen);
        const level = unthinking ? 'off' : depth?.level;
        const spent = (): Cost => ({ ...costOf(opened, Date.now() - started, first, writes.thought(Date.now())), ...(level === undefined ? {} : { thinking: level }), ...(before === undefined ? {} : { before: { ...before, ms: started - began } }), ...(pictures.unseen.length === 0 ? {} : { unseen: unseen() }) });
        const signed = token === undefined ? undefined : await token(renewed);
        if (token !== undefined && signed === undefined) return { failure: 'unavailable', kind: 'key', message: SIGN_IN_OVER, ...(before === undefined ? {} : { cost: { before: { ...before, ms: started - began } } }) };
        const naming = beside.naming();
        const auth = { ...(signed === undefined ? {} : { apiKey: signed }), ...(naming?.headers === undefined ? {} : { headers: { ...naming.headers } }) };
        try {
          const thinking = unthinking ? provider.withThinking('off') : (depth?.of(provider, between?.whole) ?? provider);
          const result = await generate(asked === undefined ? thinking : (thinking.withMaxCompletionTokens?.(asked) ?? thinking), system, tools, history, {
            onMessagePart: (part) => {
              first ??= Date.now() - started;
              const writing = writes.heard(part, Date.now());
              if (writing !== undefined) return live(writing);
              if (part.type !== 'text' && part.type !== 'think') return;
              const piece = fromContent(part)!;
              const spoke = written.some((one) => one.type === 'text' && one.text !== '');
              // Joined as the finished answer will hold them. A thinking block's signature comes as a later piece with no
              // words, and ends the block: what follows is another one, signed by itself.
              const last = written.at(-1);
              const joined = last !== undefined && mergeInPlace(last, part);
              if (!joined) written.push(part);
              // Another message of the same answer: apart from the last one on the screen as well.
              live({ kind: 'delta', part: !joined && spoke && piece.type === 'text' ? { type: 'text', text: `\n\n${piece.text}` } : piece });
            },
          }, { signal, onStream: (stream) => { opened = stream; }, ...(Object.keys(auth).length === 0 ? {} : { auth }), ...(naming === undefined ? {} : { body: naming.body }) });
          sight.took(pictures);
          beside.took();
          if (signal.aborted) return stopped(partsOf(written), spent());
          if (result.finishReason !== null) end.marked = true;
          else {
            const last = tries >= retry.retries;
            if (end.marked ?? (unmarked === 0 && !last)) {
              unmarked += 1;
              // Without the mark every time, where there was one before: what stands there now is another, and found out anew.
              if (last && unmarked > retry.retries) end.marked = undefined;
              throw new APIConnectionError(`${ENDED_EARLY} the service said the answer was complete (no finish reason).`);
            }
            if (unmarked > 0) end.marked = false;
          }
          const outcome = outcomeOf(result, spent(), request.tools.map((tool) => tool.name));
          if (result.finishReason === 'truncated' && !('failure' in outcome)) length.cut(asked);
          return outcome;
        } catch (error) {
          const ended = spent();
          if (written.length > 0) shown = partsOf(written);
          if (first === undefined) beside.other();
          else beside.took();
          if (signal.aborted) return stopped(shown, ended);
          // A request the service answered counts what the service reported, however it ended.
          const cost = opened !== undefined ? { cost: ended } : ended.before === undefined ? {} : { cost: { before: ended.before } };
          const kind = failureKind(error, opened !== undefined);
          const reason = wordsOf(error, signed === undefined ? hide : (words) => withoutKey(words, signed));
          if (kind === 'unreachable' || kind === 'proxy') unreached();
          // What the next attempt, if there is one, is told to come after.
          before = { ...bothUsed(ended, before), tries: (before?.tries ?? 0) + 1, why: kind };
          if (token !== undefined && !renewed && first === undefined && error instanceof APIStatusError && error.statusCode === 401) {
            renewed = true;
            continue;
          }
          // Refused for the thinking of earlier answers: the same question with it given back the other way, at once, and
          // when there is none, without thinking. Not for how hard it is to think, though the words are much the same.
          // Some gateways pass a refusal on as a failure of their own.
          const ofThinking = (kind === 'request' || kind === 'service') && first === undefined && error instanceof APIStatusError ? saidOfThinking(reason) : undefined;
          const otherwise = ofThinking !== undefined && wantsOtherwise(back, ofThinking, how, request.messages);
          if (otherwise || (ofThinking === 'missing' && !unthinking)) {
            unthinking ||= !otherwise;
            history = wired();
            continue;
          }
          // Refused for what goes beside the question, and the refusal names it: the same question without it, at once.
          const refused = first === undefined && (kind === 'request' || kind === 'service');
          if (refused && beside.named(reason)) {
            history = wired();
            continue;
          }
          // Refused for its pictures: the same question without them, at once. Each time there are fewer.
          const fewer = first === undefined ? sight.lesser(request.messages, pictures, error, reason) : undefined;
          if (fewer !== undefined) {
            pictures = fewer;
            history = wired();
            continue;
          }
          // Refused for the length asked for, or too long only together with it: the same question with another or none, at once.
          // Not for the tokens of a minute gone: that is waited for below, and says nothing of the length.
          const passes = passesByItself(reason) && worthAsking(error, kind, opened !== undefined);
          if (first === undefined && error instanceof APIStatusError && !passes && (kind === 'too-large' ? asked !== undefined : refusesLength(reason) && length.refused(asked, reason, lengthsRefused))) {
            lengthsRefused += 1;
            asked = kind === 'too-large' ? (asked === undefined ? undefined : length.smaller(request, asked)) : length.ask(request);
            continue;
          }
          // Refused for how hard it was to think: the same question with the nearest level left, at once.
          if (kind === 'request' && ofThinking === undefined && first === undefined && error instanceof APIStatusError && depth?.refused(reason) === true) {
            history = wired();
            continue;
          }
          // Refused, and nothing says for what: without what this service has never answered with, at once.
          if (refused && kind === 'request' && beside.unsure(false)) {
            // Pictures left out before this, to see: it may not have been they.
            if (pictures.trial?.about === false) pictures = sight.prepare(request.messages);
            history = wired();
            continue;
          }
          if (kind === 'too-large') return { failure: 'full', kind, message: reason, ...cost };
          const again = worthAsking(error, kind, opened !== undefined);
          // Nothing of it got there, or the service has no room for it now: no attempt at an answer, but something to wait
          // for, where someone waits beside it. A limit by the minute, or a rush, is not over within the retries.
          const took = Math.max(0, Date.now() - started);
          const busy = kind === 'overloaded' || kind === 'rate';
          const notYet = waiting !== undefined && again && opened === undefined && (busy || ((kind === 'unreachable' || kind === 'proxy') && took < STOOD_MS));
          if (notYet) away = { since: away?.since ?? new Date(started).toISOString(), tries: (away?.tries ?? 0) + 1, ms: (away?.ms ?? 0) + took };
          else [away, tries] = [undefined, tries + 1];
          const left = away === undefined ? again && tries <= retry.retries : away.ms < AWAY_MS;
          const told = { kind: 'retry', ...(away === undefined ? { attempt: tries, of: retry.retries } : { attempt: away.tries, since: away.since }), why: kind } as const;
          // A key with a limit reached, or nothing left, gives way to the next one at once; otherwise wait, longer each time.
          if (turns > 0 && (away !== undefined || tries <= retry.retries) && error instanceof APIProviderRateLimitError && provider.rotateApiKey?.() === true) {
            turns -= 1;
            live({ ...told, inMs: 0, reason: 'rate limited: next key' });
            continue;
          }
          const asksFor = error instanceof APIStatusError ? (error.retryAfterMs ?? 0) : 0;
          // Out of retries on one worth retrying, or told to wait longer than all of them would: of the kind that may
          // pass later, said so (work no one watches tries again then), with when the service said it does.
          if (!left || asksFor > retry.retries * LONGEST_WAIT_MS) {
            const until = asksFor > LONGEST_WAIT_MS ? { until: new Date(Date.now() + asksFor).toISOString() } : {};
            return { failure: failureOf(error), kind, message: reason, ...(again ? { transient: true as const } : {}), ...until, ...(away === undefined ? {} : { since: away.since }), ...(shown.length === 0 ? {} : { said: shown }), ...cost };
          }
          // Some gateways pass a refusal on as a failure of their own: asked again, it is without that as well.
          if (refused && beside.unsure(true)) history = wired();
          const inMs = Math.round(waitFor(error, told.attempt - 1) * (1 + (busy ? (retry.spread?.() ?? 0) / 4 : 0)));
          live({ ...told, inMs, reason });
          const now = new AbortController();
          waiting?.(() => now.abort());
          await retry.sleep(inMs, AbortSignal.any([signal, now.signal]));
          if (signal.aborted) return stopped(shown, ended);
          turns = Math.max(turns, 1);
          // By what was to be waited, not by the clock: a computer asleep uses up none of it, nor does the person who has it asked now.
          if (away !== undefined && !now.signal.aborted) away.ms += inMs;
        }
      }
    },
  };
}

/** What is said when a sign-in in place of a key is over. */
const SIGN_IN_OVER = 'The sign-in to this service has ended.';

/** The longest one attempt waits, whatever the service asks for. */
const LONGEST_WAIT_MS = 60_000;

/**
 * A service that cannot be reached, or is busy, is waited for this long in all, asked every half a minute: a router that
 * starts again, a train out of reach, another network; a rush, a limit by the minute. What is not back by then is no
 * short loss, and the person has the turn to go on with.
 */
const AWAY_MS = 10 * 60_000;
/** A request cut off after this long had reached something, which may have worked at it and is paid for each time. */
const STOOD_MS = 30_000;

/** How long before the next attempt: what the service asked for, else 1, 2, 4, 8, 16 s, at most 30 s. */
function waitFor(error: unknown, attempt: number): number {
  if (error instanceof APIStatusError && error.retryAfterMs !== undefined) return Math.min(error.retryAfterMs, LONGEST_WAIT_MS);
  return Math.min(1000 * 2 ** attempt, 30_000);
}

function failureOf(error: unknown): Failure['failure'] {
  if (error instanceof APIStatusError && (error.statusCode === 401 || error.statusCode === 403 || error.statusCode === 404)) return 'unavailable';
  if (error instanceof APIStatusError && error.statusCode === 400) return 'refused';
  return 'other';
}

function stopped(written: readonly Part[], cost: Cost): Answer {
  return { said: written, calls: [], cost, finish: 'stopped' };
}

/**
 * What one request cost: the serving model and the tokens when the service reported them (also for a request that
 * failed or was stopped after the service answered), the time of the whole request and to the first thing streamed.
 */
function costOf(stream: StreamedMessage | undefined, ms: number, firstMs: number | undefined, thinkMs: number | undefined): Cost {
  const usage = stream?.usage ?? null;
  const model = stream?.model;
  return {
    ...(model === null || model === undefined ? {} : { model }),
    ...(usage === null ? {} : { in: usage.inputOther, out: usage.output, cacheRead: usage.inputCacheRead, cacheWrite: usage.inputCacheCreation }),
    ms,
    ...(firstMs === undefined ? {} : { firstMs }),
    ...(thinkMs === undefined ? {} : { thinkMs }),
  };
}

/** A question so large that ends without a word at the length limit filled the model's window; a smaller one was cut for another reason. */
const FILLED = 16_000;

/**
 * A finished stream as the kernel's answer or failure, by how the service said it ended. Those that are worth
 * repeating (no finish reason at all; the service's own failure; a call it could not read, which the model may write well
 * another time) are thrown as retryable errors, so they take the same path as a broken connection. An answer with no words and no calls stands as what it is: cut, withheld, or empty. `tools`: the names of those it was asked with.
 */
function outcomeOf(result: GenerateResult, cost: Cost, tools: readonly string[]): Answer | Failure {
  const came = partsOf(result.message.content);
  const { said, written } = withoutWritten(came, tools);
  const calls: ProposedCall[] = result.message.toolCalls.map((call) => {
    const text = call.arguments ?? '';
    const given = call.given === undefined ? {} : { given: call.given };
    try {
      return { tool: call.name, args: text.trim() === '' ? {} : (JSON.parse(text) as unknown), ...given };
    } catch {
      return { tool: call.name, argsText: text, ...given };
    }
  });
  const raw = result.rawFinishReason ?? result.finishReason ?? '';
  const something = came.length > 0 || calls.length > 0;
  const answer = { said, calls, cost, ...(written ? { written: true as const } : {}) };
  switch (result.finishReason) {
    case null:
      // Nothing came and nothing said it was done: a broken stream, tried again. Words or calls that reach here come
      // from a service that never marks an end (`End`), and every answer from it would fail otherwise.
      if (!something) throw new APIConnectionError(`${ENDED_EARLY} the service said the answer was complete (no finish reason).`);
      return { ...answer, finish: calls.length > 0 ? 'calls' : 'end' };
    case 'failed':
      throw new APIFinishReasonError(`The service ended the answer with finish reason "${raw}": a failure of its own, not a stop.`, raw);
    case 'completed':
    case 'tool_calls':
      return { ...answer, finish: calls.length > 0 ? 'calls' : 'end' };
    case 'truncated':
      // Some services cut a question down to what the model takes, and nothing is left for the answer: it did not fit.
      if (!something && cost.out === 0 && (cost.in ?? 0) + (cost.cacheRead ?? 0) + (cost.cacheWrite ?? 0) >= FILLED) return { failure: 'full', kind: 'too-large', message: `The context was full: the service had no room left for an answer (finish reason "${raw}").`, cost };
      return { ...answer, finish: 'cut' };
    case 'paused':
      // Cut by the output limit, or a long turn the service paused: whether to go on is the session's choice.
      return { ...answer, finish: 'cut' };
    case 'filtered':
      return { failure: 'refused', kind: 'blocked', message: `The model service withheld the answer (its content filter: finish reason "${raw}").`, cost };
    case 'overflow':
      return { failure: 'full', kind: 'too-large', message: `The context window ran out while the model wrote (finish reason "${raw}").`, cost };
    case 'malformed_call':
      throw new APIFinishReasonError(`The model wrote a tool call the service could not read (finish reason "${raw}").`, raw);
    case 'other':
      // A reason no table here knows: the ones that mean a failure are mapped above, so this is taken as the end of an
      // answer, not a failure (a service with a reason of its own for a normal end would otherwise fail every answer).
      return { ...answer, finish: calls.length > 0 ? 'calls' : 'end' };
  }
}

/**
 * A text without half characters: one that was cut (a long output, a long line) can end in half of one, and services
 * refuse a request with a half in it, and with it every later question of that conversation.
 */
const whole = (text: string): string => (text as string & { toWellFormed(): string }).toWellFormed();
const inWhole = (message: Message): Message => ({
  ...message,
  content: message.content.map((part) => (part.type === 'text' ? { ...part, text: whole(part.text) } : part.type === 'think' ? { ...part, think: whole(part.think) } : part)),
});

/** A message the record holds, as the wire layer sends it. Words not the person's are marked with who said them. */
function toWire(message: Said, pictures: Prepared): Message {
  const toContent = (part: Part): ContentPart[] => contentOf(part, pictures);
  switch (message.role) {
    case 'user': {
      const content = message.parts.flatMap(toContent);
      const tag = message.who === 'app' ? 'sccode' : message.who === 'lead' ? 'lead' : undefined;
      return { role: 'user', content: tag === undefined ? content : wrap(content, tag), toolCalls: [] };
    }
    case 'assistant':
      return {
        role: 'assistant',
        content: message.parts.flatMap(toContent),
        toolCalls: message.calls.map((call) => ({ type: 'function', id: call.id, name: nameOf(call.tool), arguments: argumentsOf(call), ...(call.given === undefined ? {} : { given: call.given }) })),
      };
    case 'tool':
      return { role: 'tool', content: message.parts.flatMap(toContent), toolCalls: [], toolCallId: message.call };
  }
}

/**
 * A call's name as every service takes one: letters, digits, `_` and `-`, at most 64. A model may call by a name that is
 * none (`browser.open`); services that check refuse it in an earlier answer too, and with it every later question.
 */
function nameOf(tool: string): string {
  const clean = tool.replace(/[^\w-]/g, '_');
  return (/^[a-z_]/i.test(clean) ? clean : `tool_${clean}`).slice(0, 64);
}

/**
 * A call's arguments as JSON that every service reads: two protocols have an object there and nothing else, and some
 * services of the others refuse a text that is none. One cut off or written wrongly goes back inside an object, so that
 * the model sees what it wrote.
 */
function argumentsOf({ args, argsText }: ContextCall): string {
  if (argsText === undefined && (args === undefined || args === null)) return '{}';
  const sent = argsText === undefined && typeof args === 'object' && !Array.isArray(args) ? args : { as_written: argsText ?? JSON.stringify(args) };
  return JSON.stringify(sent, (_name, value: unknown) => (typeof value === 'string' ? whole(value) : value));
}

/**
 * An answer that came to nothing but thinking (stopped, or cut off, before a word or a call): what would go back is a
 * message with nothing in it, or one that ends with its thinking. Services refuse either, and with it every later
 * question, so it stays in the record and is not sent.
 */
const saysSomething = (message: Said): boolean => message.role !== 'assistant' || message.calls.length > 0 || message.parts.some((part) => part.type !== 'think' && !(part.type === 'text' && part.text.trim() === ''));

/** `<sccode>…</sccode>` around the words the app said, `<lead>…</lead>` around the lead's: the person's words stay bare. */
function wrap(content: ContentPart[], tag: string): ContentPart[] {
  return [{ type: 'text', text: `<${tag}>` }, ...content, { type: 'text', text: `</${tag}>` }];
}

function contentOf(part: Part, pictures: Prepared): ContentPart[] {
  switch (part.type) {
    case 'text':
      return part.text === '' ? [] : [{ type: 'text', text: part.text, ...(part.phase === undefined ? {} : { phase: part.phase }), ...(part.after === undefined ? {} : { after: part.after }) }];
    case 'think':
      return [{ type: 'think', think: part.text, ...(part.opaque === undefined ? {} : { encrypted: part.opaque }), ...(part.field === undefined ? {} : { field: part.field }), ...(part.after === undefined ? {} : { after: part.after }) }];
    case 'image':
      // A file is read and goes with the question; the session gives absolute paths. Words stand for one that does not go.
      return [pictures.contentOf(part)];
    case 'file':
      // Only where it is: the model reads it with its own hands if it needs to.
      return [{ type: 'text', text: `(file${part.name === undefined ? '' : ` "${part.name}"`}: ${part.path})` }];
  }
}

function fromContent(part: ContentPart): Part | undefined {
  if (part.type === 'text') return { type: 'text', text: part.text, ...(part.phase === undefined ? {} : { phase: part.phase }), ...(part.after === undefined ? {} : { after: part.after }) };
  if (part.type === 'think') return { type: 'think', text: part.think, ...(part.encrypted === undefined ? {} : { opaque: part.encrypted }), ...(part.field === undefined ? {} : { field: part.field }), ...(part.after === undefined ? {} : { after: part.after }) };
  return undefined;
}
const partsOf = (content: readonly ContentPart[]): Part[] => content.flatMap((part) => fromContent(part) ?? []);
