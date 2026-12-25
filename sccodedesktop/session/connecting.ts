/**
 * Seeing whether a model service answers: one short question, asked once, with why not in
 * a word the window can turn into what to do; and which models an address offers, this computer's usual ones included
 * when the person asks for that. Nothing here is kept.
 */

import type { FailureKind } from '@sccode/home/format';
import { AGENT } from '@sccode/home/identity';
import type { ModelSettings } from '@sccode/home/store';
import type { Model } from '@sccode/kernel';
import { addressFor, withoutKey } from '@sccode/model';

/** A name a connection can go by: the record writes `name (model)`, and JSON puts names of digits alone out of order. */
export const goodName = (name: string): boolean => name.trim() === name && /^[^()\n\r\t]{1,60}$/.test(name) && !/^\d+$/.test(name) && name !== '__proto__';

/** Why a service did not answer, told apart by what the person would do about it. */
export type WhyNot =
  /** The key is not taken. */
  | 'key'
  /** The key is taken, and not allowed this. */
  | 'forbidden'
  /** Nothing left to spend. */
  | 'credit'
  /** The service has no such model. */
  | 'model'
  /** Something answers there, and it is not this interface. */
  | 'address'
  /** Nothing answers there. */
  | 'unreachable'
  /** Something answers there and cannot show who it is, or another in its place does. */
  | 'certificate'
  /** The proxy on the way does not take the connection. */
  | 'proxy'
  | 'timeout'
  /** Too many requests just now. */
  | 'limit'
  /** The service's own fault. */
  | 'server'
  /** It would not take the question. */
  | 'refused'
  | 'other';

export type Tried = { readonly answered: true; readonly ms: number; readonly firstMs?: number; readonly said: string } | { readonly answered: false; readonly why: WhyNot; readonly detail: string };

/** The status a failure's words carry: at their start (`401 …`), or in the service's own JSON (`"code":400`). */
function statusIn(message: string): number | undefined {
  const found = /^\D{0,24}\b([45]\d\d)\b/.exec(message) ?? /"(?:code|status)"\s*:\s*"?([45]\d\d)\b/.exec(message);
  return found === null ? undefined : Number(found[1]);
}

/** Why, from the words of a failure as the model's side gives them (`model/connect.ts`). */
export function whyNot(message: string): WhyNot {
  const said = message.toLowerCase();
  const status = statusIn(message);
  if (/insufficient[_ ](?:quota|balance|credit|funds)|exceeded your current quota|credit balance|payment required|余额|欠费/.test(said) || status === 402) return 'credit';
  if (status === 401 || /(?:invalid|incorrect|wrong|missing).{0,24}(?:api[ _-]?key|credential|token|x-api-key)|api[ _-]?key not valid|(?:api[ _-]?key|authentication|认证|鉴权).{0,24}(?:invalid|failed|失败)|unauthorized/.test(said)) return 'key';
  if (/model.{0,80}(?:not (?:found|exist|supported|available)|does not exist|no such|unknown)|(?:no such|unknown|invalid) model|模型.{0,12}不存在/.test(said)) return 'model';
  if (status === 403) return 'forbidden';
  if (status === 404 || status === 405) return 'address';
  if (status === 429 || /rate limit|too many requests/.test(said)) return 'limit';
  if (status !== undefined && status >= 500) return 'server';
  if (/timed? ?out|timeout/.test(said)) return 'timeout';
  // A page of the web, or nothing at all, where an answer should stream from.
  if (/unexpected token|not valid json|<!doctype|<html|no finish reason|stream ended before/.test(said)) return 'address';
  if (/connection error|connect|enotfound|econnrefused|econnreset|network|fetch failed|getaddrinfo|socket|certificate|invalid url/.test(said)) return 'unreachable';
  if (status !== undefined) return 'refused';
  return 'other';
}

/** What the model's side told apart by more than the words (`model/failures.ts`): the status, the body, the system's own error. */
const KNOWN: Partial<Record<FailureKind, WhyNot>> = { key: 'key', forbidden: 'forbidden', quota: 'credit', model: 'model', address: 'address', rate: 'limit', certificate: 'certificate', proxy: 'proxy' };

/** How long a service may take over the one question. */
export const TRY_MS = 30_000;

/** Asks a model one short question; a failure is told apart, the service's own words with it (cut short). */
export async function tryModel(model: Model, ms: number = TRY_MS): Promise<Tried> {
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), ms);
  const started = Date.now();
  const not = (why: WhyNot, detail: string): Tried => ({ answered: false, why, detail: detail.replace(/\s+/g, ' ').trim().slice(0, 300) });
  try {
    const answer = await model.ask({ system: 'Answer with one word.', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Say OK.' }], source: { session: 'test', line: 0 } }] }, stop.signal, () => undefined);
    if (stop.signal.aborted) return not('timeout', `no answer in ${String(Math.round(ms / 1000))} seconds`);
    if ('failure' in answer) return not(answer.failure === 'full' ? 'refused' : ((answer.kind === undefined ? undefined : KNOWN[answer.kind]) ?? whyNot(answer.message)), answer.message);
    const said = answer.said.flatMap((part) => (part.type === 'text' ? [part.text] : [])).join('').trim();
    return { answered: true, ms: answer.cost.ms ?? Date.now() - started, ...(answer.cost.firstMs === undefined ? {} : { firstMs: answer.cost.firstMs }), said: said.slice(0, 80) };
  } catch (error) {
    // Settings that cannot become a connection at all (an address that is not one).
    const message = error instanceof Error ? error.message : String(error);
    return not(whyNot(message), message);
  } finally {
    clearTimeout(timer);
  }
}

/** Whether an address is this computer's, or one of the network it stands in: what is sent there goes no further. */
export function isNear(address: string | undefined): boolean {
  const host = address === undefined || !URL.canParse(address) ? '' : new URL(address).hostname.replace(/^\[|\]$/g, '');
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) return /^(?:127|10|192\.168|172\.(?:1[6-9]|2\d|3[01]))\./.test(host);
  return /^(?:::1|f[cd][0-9a-f]{2}:.*|(?:.*\.)?(?:localhost|local))$/i.test(host);
}

/** Where model servers on a person's own computer usually listen, spoken to in the widely compatible interface. */
export const LOCAL_ADDRESSES: readonly string[] = [11434, 1234, 8000, 8080, 1337].map((port) => `http://127.0.0.1:${String(port)}/v1`);

/** Fetches JSON; throws, with the status in its words, when it is not given. */
export type FetchJson = (url: string, headers: Readonly<Record<string, string>>, ms: number) => Promise<unknown>;

export const fetchJson: FetchJson = async (url, headers, ms) => {
  const response = await fetch(url, { headers: { 'user-agent': AGENT, ...headers }, signal: AbortSignal.timeout(ms) });
  if (!response.ok) throw new Error(`${String(response.status)} ${(await response.text().catch(() => '')).slice(0, 300)}`);
  return JSON.parse(await response.text()) as unknown;
};

const trimmed = (address: string): string => address.replace(/\/+$/, '');

/** What an address lists: the names of its models and, for those it says so of, how many tokens each can hold. */
export interface Listed {
  readonly models: readonly string[];
  readonly windows?: Readonly<Record<string, number>>;
}

/** The names services have for a model's window in their lists. How much a model was trained with is another thing: it may run with less. */
const WINDOW_FIELDS = ['context_length', 'context_window', 'max_context_length', 'max_model_len', 'max_input_tokens', 'inputTokenLimit'];
const windowIn = (entry: object): number | undefined => WINDOW_FIELDS.map((field) => (entry as Record<string, unknown>)[field]).find((size): size is number => Number.isSafeInteger(size) && (size as number) > 0);

/** The models an address lists, by the names it goes by; at most 500. Why it gave none never says the key back. */
export async function modelsAt(settings: Pick<ModelSettings, 'protocol' | 'baseUrl' | 'key'>, get: FetchJson = fetchJson, ms = 10_000): Promise<Listed> {
  const { key } = settings;
  const at = (own: string): string => trimmed(addressFor(settings.protocol, settings.baseUrl ?? own));
  const [url, headers] =
    settings.protocol === 'anthropic'
      ? [`${at('https://api.anthropic.com')}/v1/models?limit=500`, { 'anthropic-version': '2023-06-01', ...(key === undefined ? {} : { 'x-api-key': key }) }]
      : settings.protocol === 'google-genai'
        ? [`${at('https://generativelanguage.googleapis.com')}/v1beta/models?pageSize=500`, key === undefined ? {} : { 'x-goog-api-key': key }]
        : [`${at('https://api.openai.com/v1')}/models`, key === undefined ? {} : { authorization: `Bearer ${key}` }];
  const listed = (await get(url, headers as Record<string, string>, ms).catch((error: unknown) => {
    throw new Error(withoutKey(error instanceof Error ? error.message : String(error), key));
  })) as { data?: unknown; models?: unknown } | null;
  const entries = Array.isArray(listed?.data) ? listed.data : Array.isArray(listed?.models) ? listed.models : [];
  const sizes = new Map<string, number | undefined>();
  for (const entry of entries as unknown[]) {
    const one = (entry ?? {}) as { id?: unknown; name?: unknown };
    const name = typeof one.id === 'string' ? one.id : typeof one.name === 'string' ? one.name.replace(/^models\//, '') : '';
    if (name !== '' && !sizes.has(name) && sizes.size < 500) sizes.set(name, windowIn(one));
  }
  const said = [...sizes].filter((one): one is [string, number] => one[1] !== undefined);
  return { models: [...sizes.keys()], ...(said.length === 0 ? {} : { windows: Object.fromEntries(said) }) };
}

/** This computer's usual addresses, tried at the same time, briefly: those that answer with at least one model. */
export async function localModels(get: FetchJson = fetchJson): Promise<(Listed & { readonly baseUrl: string })[]> {
  const answers = await Promise.all(LOCAL_ADDRESSES.map(async (baseUrl) => ({ baseUrl, ...(await modelsAt({ protocol: 'openai', baseUrl }, get, 1500).catch((): Listed => ({ models: [] }))) })));
  return answers.filter((one) => one.models.length > 0);
}
