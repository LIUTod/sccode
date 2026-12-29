/**
 * Why a model service could not answer, told apart by what a person can do about it,
 * from the status, the body and what the computer said when nothing was reached. The four protocols name
 * the same thing differently, and services speaking one of them each have words of their own, so a status is read
 * together with the words beside it. What no rule here knows is `other` or `request`: never a guess at a cause.
 *
 * And the service's own words, for the person who wants them: without a page's markup or a body's braces.
 */

import type { FailureKind } from '@sccode/home/format';

import { systemProxies, unusableProxy } from './proxy.ts';
import {
  APIConnectionError,
  APIContextOverflowError,
  APIFinishReasonError,
  APIStatusError,
  APIStreamFormatError,
  APITimeoutError,
  isContextOverflowErrorCode,
  isContextOverflowMessage,
  isContextOverflowStatusError,
  isRequestTooLargeError,
  isRetryableGenerateError,
} from './wire/errors.ts';

/** The longest the service's own words are kept. */
const MOST_WORDS = 600;

/** The error, and what it was made from, outermost first. */
function chainOf(error: unknown): Record<string, unknown>[] {
  const chain: Record<string, unknown>[] = [];
  for (let at = error; typeof at === 'object' && at !== null && chain.length < 8 && !chain.includes(at as Record<string, unknown>); at = (at as { cause?: unknown }).cause) chain.push(at as Record<string, unknown>);
  return chain;
}

const text = (value: unknown): string => (typeof value === 'string' ? value : typeof value === 'number' ? String(value) : '');
const asObject = (value: unknown): Record<string, unknown> | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);

interface Body {
  /** What it calls the error: a type, a code, a status word. */
  readonly name: string;
  readonly message: string;
  /** Every such name in it, for the rules. */
  readonly names: string;
}

/** The JSON in a text, from its first brace on, when it is an object. */
function objectIn(words: string): Record<string, unknown> | undefined {
  const start = words.indexOf('{');
  if (start < 0) return undefined;
  try {
    return asObject(JSON.parse(words.slice(start)));
  } catch {
    // Not a body.
    return undefined;
  }
}

/** The body of a refusal, as the libraries kept it: on the error, or as JSON in its message. */
function bodyOf(chain: readonly Record<string, unknown>[]): Body | undefined {
  for (const error of chain) {
    // Some gateways put a bare sentence where the body belongs.
    if (typeof error['error'] === 'string' && error['error'] !== '') return { name: '', message: error['error'], names: '' };
    const kept = asObject(error['error']) ?? objectIn(text(error['message']));
    const body = kept === undefined ? undefined : readBody(kept);
    if (body !== undefined) return body;
  }
  return undefined;
}

/** How many gateways, one behind another, a refusal is followed through. */
const MOST_WITHIN = 2;

function readBody(kept: Record<string, unknown>, within = 0): Body | undefined {
  // `{type: 'error', error: {…}}`, `{error: {…}}`, or the error itself.
  const inner = asObject(kept['error']) ?? kept;
  const said = text(inner['message']);
  if (said === '') return undefined;
  // Some name the parameter there, others put the whole reason in its place beside a word or two.
  const param = text(inner['param']);
  const message = /\s\S+\s/.test(param) && !said.includes(param) ? `${said}: ${param}` : said;
  const reasons = Array.isArray(inner['details']) ? inner['details'].map((detail) => text(asObject(detail)?.['reason'])) : [];
  const metadata = asObject(inner['metadata']);
  const [code, type, status, typed] = [text(inner['code']), text(inner['type']), text(inner['status']), text(metadata?.['error_type']) || text(inner['error_type'])];
  // The most telling name: a worded code, then a status word, then the type, then a gateway's name for it, then a bare number.
  const name = [code, status, type, typed].find((one) => /\D/.test(one)) ?? (code === '' ? '' : code);
  const own = { name, message, names: [code, type, status, typed, ...reasons].join(' ') };
  // A gateway that passes a refusal on has a sentence of its own there; what the service said is within, a body or words.
  const raw = within < MOST_WITHIN ? metadata?.['raw'] : undefined;
  const passed = asObject(raw) ?? (typeof raw === 'string' ? objectIn(raw) : undefined);
  const its = passed === undefined ? undefined : readBody(passed, within + 1);
  if (its !== undefined) return { name: /\D/.test(its.name) ? its.name : name, message: its.message, names: `${own.names} ${its.names}` };
  return typeof raw === 'string' && /[\p{L}\d]/u.test(raw) ? { ...own, message: /<\w+[\s>]/.test(raw) ? plain(raw) : raw } : own;
}

/** The status: of the reply, or, told inside a stream already open (whose reply was a 200), the one its body names. */
function statusOf(error: unknown, body: Body | undefined): number | undefined {
  if (error instanceof APIStatusError) return error.statusCode;
  const named = /(?:^| )([45]\d\d)(?= |$)/.exec(body?.names ?? '')?.[1];
  return named === undefined ? undefined : Number(named);
}

/** What the wire layer and the libraries put in front of a service's words. */
const IN_FRONT = /^(?:(?:Error|Anthropic error|GoogleGenAI error|OpenAI Responses (?:stream error|decode error|response\.failed)): )+/;

const plain = (html: string): string => html.replace(/<(style|script|head)[\s>][\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const cut = (words: string): string => (words.length > MOST_WORDS ? `${words.slice(0, MOST_WORDS - 1)}…` : words);

/**
 * What the service said, in its own words: the status, what it calls the error, and its message. `hide` takes out what
 * must not be told, before long words are cut: part of a key is not found again.
 */
export function wordsOf(error: unknown, hide: (words: string) => string = (words) => words): string {
  return cut(hide(allWordsOf(error)));
}

function allWordsOf(error: unknown): string {
  if (!(error instanceof Error)) return String(error);
  const chain = chainOf(error);
  if (error instanceof APIConnectionError || error instanceof APITimeoutError) {
    // What the computer said underneath: "Connection error." alone helps no one.
    const deepest = chain.slice(1).map((one) => text(one['message']) || text(one['code'])).filter((words) => words !== '' && !error.message.includes(words)).at(-1);
    const unusable = error.message.startsWith(ENDED_EARLY) ? undefined : unusableProxy();
    return `${error.message}${deepest === undefined ? '' : ` (${deepest})`}${unusable === undefined ? '' : `; the system's proxy is SOCKS (${unusable}), which sccode cannot use`}`;
  }
  const body = bodyOf(chain.slice(1));
  const status = statusOf(error, body);
  if (body !== undefined) return `${status === undefined ? '' : `${String(status)} · `}${body.name === '' || body.name === String(status) ? '' : `${body.name}: `}${body.message}`;
  if (error instanceof APIStatusError && /<\w+[\s>]/.test(error.message)) {
    const words = plain(error.message.replace(/^\d{3}\s*/, ''));
    return `${String(error.statusCode)}${words === '' ? '' : ` · ${words}`}`;
  }
  return error.message.replace(IN_FRONT, '');
}

const CERTIFICATE = /CERT_|_CERT|SELF_SIGNED|UNABLE_TO_(?:GET_ISSUER|VERIFY)|ERR_TLS|ERR_SSL|certificate|self.signed/i;
const PROXY = /\bproxy\b|HTTP Tunneling/i;
/** The account has nothing left: no money, no credits, bills not paid. */
const EMPTY = /insufficient[_ -]?(?:\w+[_ -])?(?:quota|balance|funds|credit)|exceeded[_ ](?:your[_ ])?current[_ ]quota|credit balance|available credits|payment required|spend(?:ing)? limit|usage[_ ]limits?(?:\b|_)|arrear|overdue|good standing|欠[费費]|[余餘][额額](?:不足|不[够夠]|[为為] ?0)|(?:[额額]度|配[额額])(?:不足|不[够夠]|已?用[完尽盡]|已?耗[尽盡]|已用)|资源包/i;
/** How more is had, which is also said where there is only too much at once. */
const MONEY = /billing|充值/i;
const PER_MINUTE = /per[_ ]?(?:minute|min|second)\b|perminute|\b[rt]pm\b|每(?:分[钟鐘]|秒)/i;
const KEY = /invalid[_ ](?:x-)?api[_ -]?key|api[_ ]key[_ ](?:not valid|invalid)|incorrect api key|invalid x-api-key|authentication[_ ]?(?:error|fails|failed)|unauthenticated|身份验证失败|密钥无效|无效的(?:密钥|令牌)|令牌(?:无效|已过期)/i;
const BLOCKED = /content[_ -]?(?:filter|policy|safety|management|moderation)|safety system|data_?inspection|inappropriate content|prohibited[_ ]content|moderation|sensitive|敏感|违规|不安全/i;
const FORBIDDEN = /permission|unsupported[_ ]country|(?:country|region|location)[^.]{0,40}not supported|access[_ ]denied|没有权限|无权/i;
const NO_MODEL = /model[_ ]not[_ ](?:found|exist)|(?:unknown|invalid|no such|not found the)[_ ]model|models?\b[^.]{0,120}(?:does not exist|not found|not exist|is not available)|^model:|模型(?:不存在|未找到|无效)|不存在[^，。]{0,12}模型/i;
const OVERLOADED = /overload|over capacity|server[_ ]busy|servers? (?:is|are) (?:currently )?busy|繁忙|过载|高峰/i;
const RATE = /rate[_ -]?limit|too many requests|请求(?:过于)?频繁|并发/i;
const nothingLeft = (words: string): boolean => (EMPTY.test(words) || (MONEY.test(words) && !RATE.test(words))) && !PER_MINUTE.test(words);

/** Whether a body says the request does not fit: by the name it gives that, or in its words, with a status such a refusal has or none (inside a stream). */
const saysTooLong = (body: Body, status: number | undefined): boolean =>
  (status === undefined || status === 400 || status === 413 || status === 422) && (body.names.split(' ').some(isContextOverflowErrorCode) || isContextOverflowMessage(body.message));

/** `opened`: the service had begun to answer when it broke. */
export function failureKind(error: unknown, opened = false, env: Readonly<Record<string, string | undefined>> = process.env): FailureKind {
  const chain = chainOf(error);
  if (error instanceof APIContextOverflowError || isRequestTooLargeError(error) || (error instanceof APIStatusError && isContextOverflowStatusError(error.statusCode, error.message))) return 'too-large';
  const body = bodyOf(chain.slice(1));
  const words = body === undefined ? chain.map((one) => text(one['message'])).join(' ') : `${body.message} ${body.names}`;

  const status = statusOf(error, body);
  if (body !== undefined && saysTooLong(body, status)) return 'too-large';
  if (status !== undefined) {
    if (status === 407) return 'proxy';
    if (status >= 500) return status === 503 || status === 529 || OVERLOADED.test(words) ? 'overloaded' : 'service';
    if (status === 402 || nothingLeft(words)) return 'quota';
    if (status === 429) return OVERLOADED.test(words) ? 'overloaded' : 'rate';
    if (status === 401 || KEY.test(words)) return 'key';
    if (NO_MODEL.test(body?.message ?? words) || NO_MODEL.test(body?.names ?? '')) return 'model';
    if (status === 404 || status === 405) return 'address';
    if (BLOCKED.test(words)) return 'blocked';
    if (status === 403 || FORBIDDEN.test(words)) return 'forbidden';
    return status === 408 ? 'service' : 'request';
  }
  if (error instanceof APIConnectionError || error instanceof APITimeoutError) {
    const beneath = chain.map((one) => `${text(one['code'])} ${text(one['message'])}`).join(' ');
    if (CERTIFICATE.test(beneath)) return 'certificate';
    if (PROXY.test(beneath) || chain.some((one) => proxyRefused(one, env) || systemProxies().some((url) => proxyRefused(one, { HTTPS_PROXY: url })))) return 'proxy';
    // It was reached, and what came was no answer.
    if (error.message.startsWith(ENDED_EARLY)) return 'service';
    return !opened && unusableProxy() !== undefined ? 'proxy' : 'unreachable';
  }
  if (error instanceof APIFinishReasonError || error instanceof APIStreamFormatError) return 'service';
  // No status anywhere: its words are all there is.
  if (OVERLOADED.test(words)) return 'overloaded';
  if (nothingLeft(words)) return 'quota';
  if (RATE.test(words)) return 'rate';
  if (KEY.test(words)) return 'key';
  if (NO_MODEL.test(words)) return 'model';
  if (BLOCKED.test(words)) return 'blocked';
  if (/invalid[_ ](?:request|argument)/i.test(words)) return 'request';
  // A request it had begun to answer was a good one: what broke is the service's.
  return opened || isRetryableGenerateError(error) ? 'service' : 'other';
}

/** How the words of a stream that ended with nothing in it begin (`connect.ts`). */
export const ENDED_EARLY = 'The stream ended before';

/** What stays as it is however often it is asked: only a person, or another request, changes it. */
const STAYS: ReadonlySet<FailureKind> = new Set(['key', 'forbidden', 'quota', 'model', 'address', 'too-large', 'blocked', 'request', 'certificate']);

/**
 * Whether asking again may help. Before an answer began, only what is known to pass. Once it began (`opened`), a
 * failure without a status of its own is a break on the way, whatever its words (a gateway's "Upstream HTTP/2 stream
 * failed"), unless they name something that stays.
 */
export function worthAsking(error: unknown, kind: FailureKind, opened = false): boolean {
  if (kind === 'certificate' || (kind === 'proxy' && /\b407\b/.test(wordsOf(error)))) return false;
  if (opened && !(error instanceof APIStatusError)) return !STAYS.has(kind);
  // Of an account with nothing left another try changes nothing; one that says when to come back is a limit that passes.
  if (kind === 'quota' && !(error instanceof APIStatusError && error.retryAfterMs !== undefined)) return false;
  return isRetryableGenerateError(error);
}

const LOCAL = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

/** Whether the address a connection was refused at (`address`, `port` of the system's error) is the environment's proxy. */
export function proxyRefused(refused: { readonly address?: unknown; readonly port?: unknown }, env: Readonly<Record<string, string | undefined>>): boolean {
  const { address, port } = refused;
  if (typeof address !== 'string' || typeof port !== 'number') return false;
  return ['HTTPS_PROXY', 'https_proxy', 'HTTP_PROXY', 'http_proxy', 'ALL_PROXY', 'all_proxy'].some((name) => {
    const named = env[name];
    if (named === undefined || named === '') return false;
    try {
      const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(named) ? named : `http://${named}`);
      const its = url.port === '' ? (url.protocol === 'https:' ? 443 : 80) : Number(url.port);
      return its === port && (url.hostname === address || (LOCAL.has(url.hostname) && LOCAL.has(address)));
    } catch {
      return false;
    }
  });
}
