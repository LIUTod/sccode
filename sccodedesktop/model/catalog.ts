/**
 * The public model catalogue: providers, their address, the SDK they are written for, and
 * each model's window, output limit, thinking and pictures. Read here as what this layer can reach: a provider whose
 * protocol cannot be told from its SDK is left out rather than guessed at. Prices are not read: the purse counts tokens.
 */

import { readWays, type ThinkingWays } from './wire/thinking.ts';

/** Where the catalogue is published; the earlier product read the same one. */
export const CATALOG_URL = 'https://models.dev/api.json';

export type CatalogProtocol = 'anthropic' | 'openai' | 'openai_responses' | 'google-genai';

export interface CatalogModel {
  readonly id: string;
  readonly name?: string;
  /** Context window, in tokens. */
  readonly window?: number;
  /** Longest answer, in tokens. */
  readonly output?: number;
  readonly thinking: boolean;
  /** How hard it can be told to think. Absent: it does not, or the catalogue does not say. */
  readonly ways?: ThinkingWays;
  readonly pictures: boolean;
  /** It can call tools; an agent's work needs that. Absent: the catalogue does not say. */
  readonly tools?: boolean;
  /** When it came out (`2026-08-26`). */
  readonly released?: string;
  /** Its service is taking it away. */
  readonly deprecated?: true;
  /** Reached another way than the provider's other models. */
  readonly protocol?: CatalogProtocol;
  readonly baseUrl?: string;
}

export interface CatalogProvider {
  readonly id: string;
  readonly name: string;
  readonly protocol: CatalogProtocol;
  /** Absent: the protocol's own default address. */
  readonly baseUrl?: string;
  /** The names its key usually goes by, as a hint for the person. */
  readonly keyNames?: readonly string[];
  /** Its own page about its models and keys. */
  readonly doc?: string;
  readonly models: readonly CatalogModel[];
}

/** SDKs whose protocol is known: anything else is left out. Those speaking OpenAI's chat API are `openai`. Last: the address an SDK goes to when the catalogue names none. */
const PROTOCOLS: readonly (readonly [string, CatalogProtocol, string?])[] = [
  ['@ai-sdk/anthropic', 'anthropic'],
  ['@ai-sdk/google', 'google-genai'],
  ['@ai-sdk/openai', 'openai_responses'],
  ['@ai-sdk/openai-compatible', 'openai'],
  ['@ai-sdk/deepseek', 'openai'],
  ['@ai-sdk/xai', 'openai', 'https://api.x.ai/v1'],
  ['@ai-sdk/groq', 'openai', 'https://api.groq.com/openai/v1'],
  ['@openrouter/ai-sdk-provider', 'openai'],
];
const protocolOf = (sdk: unknown): CatalogProtocol | undefined => PROTOCOLS.find(([known]) => sdk === known)?.[1];
const ownAddress = (sdk: unknown): string | undefined => PROTOCOLS.find(([known]) => sdk === known)?.[2];
/** An address without the version at its end, for Anthropic's and Google's protocols: their clients add it themselves. The catalogue writes it, and so do people. */
export const addressFor = <T extends string | undefined>(protocol: string, address: T): T => (address === undefined ? address : protocol === 'anthropic' ? address.replace(/\/v1\/*$/, '') : protocol === 'google-genai' ? address.replace(/\/v1(?:beta)?\/*$/, '') : address) as T;

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined);
const count = (value: unknown): number | undefined => (typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : undefined);

/** The catalogue (as parsed JSON) as providers this layer can reach, by name; nothing when it is not one. */
export function readCatalog(json: unknown): CatalogProvider[] {
  if (!isRecord(json)) return [];
  const found: CatalogProvider[] = [];
  for (const [key, entry] of Object.entries(json)) {
    if (!isRecord(entry)) continue;
    const protocol = protocolOf(entry['npm']);
    if (protocol === undefined) continue;
    const baseUrl = addressFor(protocol, text(entry['api']) ?? ownAddress(entry['npm']));
    // Compatible ones have no default address of their own: without one, nothing reaches them.
    if (baseUrl === undefined && protocol === 'openai') continue;
    const models: CatalogModel[] = [];
    const listed = entry['models'];
    if (isRecord(listed)) {
      for (const [modelKey, model] of Object.entries(listed)) {
        if (!isRecord(model)) continue;
        const limit = isRecord(model['limit']) ? model['limit'] : {};
        const { input, output: gives } = (isRecord(model['modalities']) ? model['modalities'] : {}) as { input?: unknown; output?: unknown };
        // One that answers in pictures, sound or vectors alone is not a model to talk with.
        if (Array.isArray(gives) && !gives.includes('text')) continue;
        if (['embedding', 'reranking', 'transcription'].some((kind) => kind === model['type'])) continue;
        // A model its provider serves another way: that way when this layer knows it, else it is left out.
        const other = isRecord(model['provider']) ? model['provider'] : {};
        const way = other['npm'] === undefined ? protocol : protocolOf(other['npm']);
        if (way === undefined) continue;
        const speaks = way === 'openai_responses' && other['shape'] === 'completions' ? 'openai' : way;
        const at = text(other['api']) === undefined ? (speaks === protocol ? undefined : addressFor(speaks, text(entry['api']))) : addressFor(speaks, text(other['api']));
        const name = text(model['name']);
        const window = count(limit['context']);
        const output = count(limit['output']);
        const released = text(model['release_date']);
        const ways = model['reasoning'] === true ? readWays(model['reasoning_options']) : undefined;
        models.push({
          id: text(model['id']) ?? modelKey,
          ...(name === undefined ? {} : { name }),
          ...(window === undefined ? {} : { window }),
          ...(output === undefined ? {} : { output }),
          thinking: model['reasoning'] === true,
          ...(ways === undefined ? {} : { ways }),
          pictures: Array.isArray(input) && input.includes('image'),
          ...(typeof model['tool_call'] === 'boolean' ? { tools: model['tool_call'] } : {}),
          ...(released === undefined ? {} : { released }),
          ...(model['status'] === 'deprecated' ? { deprecated: true as const } : {}),
          ...(speaks === protocol ? {} : { protocol: speaks }),
          ...(at === undefined || at === baseUrl ? {} : { baseUrl: at }),
        });
      }
    }
    const doc = text(entry['doc']);
    const keyNames = Array.isArray(entry['env']) ? entry['env'].filter((one): one is string => typeof one === 'string') : [];
    found.push({
      id: text(entry['id']) ?? key,
      name: text(entry['name']) ?? key,
      protocol,
      ...(baseUrl === undefined ? {} : { baseUrl }),
      ...(keyNames.length === 0 ? {} : { keyNames }),
      ...(doc !== undefined && /^https?:\/\//.test(doc) ? { doc } : {}),
      models,
    });
  }
  return found.sort((a, b) => a.id.localeCompare(b.id));
}

const only = (from: Record<string, unknown>, names: readonly string[]): Record<string, unknown> => Object.fromEntries(names.flatMap((name) => (from[name] === undefined ? [] : [[name, from[name]]])));
const SERVICE = ['id', 'name', 'npm', 'api', 'env', 'doc'];
const MODEL = ['id', 'name', 'type', 'reasoning', 'reasoning_options', 'tool_call', 'release_date', 'status'];

/**
 * The catalogue as it is kept, on the person's computer and with the program: in its own shape, with only the services
 * and the fields `readCatalog` reads: about a third of the whole, read that much sooner.
 */
export function trimCatalog(json: unknown): unknown {
  if (!isRecord(json)) return json;
  return Object.fromEntries(
    Object.entries(json).flatMap(([key, entry]) => {
      if (!isRecord(entry) || protocolOf(entry['npm']) === undefined) return [];
      const models = isRecord(entry['models'])
        ? Object.fromEntries(
            Object.entries(entry['models']).flatMap(([id, model]) =>
              isRecord(model)
                ? [[id, { ...only(model, MODEL), ...(isRecord(model['limit']) ? { limit: only(model['limit'], ['context', 'output']) } : {}), ...(isRecord(model['modalities']) ? { modalities: only(model['modalities'], ['input', 'output']) } : {}), ...(isRecord(model['provider']) ? { provider: only(model['provider'], ['npm', 'api', 'shape']) } : {}) }]]
                : [],
            ),
          )
        : {};
      return [[key, { ...only(entry, SERVICE), models }]];
    }),
  );
}
