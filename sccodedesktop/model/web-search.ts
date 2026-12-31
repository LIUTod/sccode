/**
 * The web searched by a model's own service: one question of its own, with that service's search as its only tool, and
 * the pages it names as a list. For when no search page can be read (`hands/search.ts`).
 *
 * Two of the interfaces have a search that goes with a question, as their own pages describe it: `anthropic` (the tool
 * `web_search_20250305`) and `openai_responses` (`web_search`). The widely compatible one has it with a few models made
 * for searching alone. Google's asks that its suggestions be shown to the person with every answer, which a list for a
 * model does not do: it is left out. So are the models of a plan the person signed in to: nothing is written on it.
 *
 * A relay may pass the search on or not, which only asking tells: one that refuses it, or answers without having
 * searched, is not asked again while the program runs.
 */

import { AGENT } from '@sccode/home/identity';
import type { Cost } from '@sccode/kernel';

import { addressFor } from './catalog.ts';
import type { Connection } from './connect.ts';

export interface WebFound {
  readonly title: string;
  readonly url: string;
  /** What the service cites of it, or says of it; often nothing. */
  readonly text: string;
}
/** What was found; or why nothing came, said after the service's name. */
export type WebSearched = ({ readonly found: readonly WebFound[] } | { readonly why: string }) & { readonly cost?: Cost };
export interface WebSearch {
  readonly url: string;
  readonly host: string;
  ask(query: string, signal: AbortSignal): Promise<WebSearched>;
}

type Raw = Readonly<Record<string, unknown>>;
const raw = (value: unknown): Raw => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Raw) : {});
const list = (value: unknown): readonly Raw[] => (Array.isArray(value) ? value.map(raw) : []);
const words = (value: unknown): string => (typeof value === 'string' ? value : '');
const count = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** How often it may search for one question. */
const SEARCHES = 2;
/** The longest answer: what a model thinks before it searches is part of it. */
const LONGEST = 4096;
const SEARCH_MS = 60_000;

const asking = (query: string): string =>
  `Search the web for the words between the lines, as they stand.\n---\n${query}\n---\nThen name the pages found that are about them, the closest first, ten at most: a line for each, with what it says about them, citing it. Nothing else.`;

interface Shape {
  readonly at: string;
  /** Whose models it is for. */
  readonly models: RegExp;
  readonly path: string;
  headers(key: string): Readonly<Record<string, string>>;
  body(model: string, query: string): Raw;
  /** Undefined: it did not search. */
  read(answer: Raw): { readonly found: readonly WebFound[] } | { readonly why: string } | undefined;
  cost(usage: Raw): Cost;
}

/** Each page once, where it first stood, with all that was said of it. */
function collected() {
  const pages = new Map<string, { title: string; url: string; text: string }>();
  return {
    add(url: string, title: string, text = ''): void {
      const had = pages.get(url);
      if (url === '') return;
      if (had === undefined) pages.set(url, { title, url, text });
      else if (text !== '' && !had.text.includes(text)) had.text = `${had.text} ${text}`.trim();
    },
    all: (): readonly WebFound[] => [...pages.values()],
  };
}

const SHAPES: Partial<Record<Connection['protocol'], Shape>> = {
  anthropic: {
    at: 'https://api.anthropic.com',
    models: /claude/i,
    path: '/v1/messages',
    headers: (key) => ({ 'x-api-key': key, 'anthropic-version': '2023-06-01' }),
    body: (model, query) => ({ model, max_tokens: LONGEST, messages: [{ role: 'user', content: asking(query) }], tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: SEARCHES }] }),
    read(answer) {
      const blocks = list(answer['content']);
      const results = blocks.filter(({ type }) => type === 'web_search_tool_result').map(({ content }) => content);
      if (results.length === 0) return undefined;
      const pages = collected();
      const cited = blocks.flatMap(({ citations }) => list(citations)).filter(({ type }) => type === 'web_search_result_location');
      // Those it found worth citing come first, as it was asked; a failure inside comes with the status of a success.
      for (const one of cited) pages.add(words(one['url']), words(one['title']), words(one['cited_text']));
      for (const one of results.flatMap(list)) pages.add(words(one['url']), words(one['title']));
      const failed = results.map((one) => words(raw(one)['error_code'])).find((code) => code !== '');
      return pages.all().length === 0 && failed !== undefined ? { why: `could not search (${failed})` } : { found: pages.all() };
    },
    cost: (usage) => ({ in: count(usage['input_tokens']), out: count(usage['output_tokens']), cacheRead: count(usage['cache_read_input_tokens']), cacheWrite: count(usage['cache_creation_input_tokens']) }),
  },
  openai_responses: {
    at: 'https://api.openai.com/v1',
    models: /^(?:gpt-|o\d)/i,
    path: '/responses',
    headers: (key) => ({ authorization: `Bearer ${key}` }),
    body: (model, query) => ({ model, input: asking(query), tools: [{ type: 'web_search', search_context_size: 'low' }], tool_choice: 'required', max_tool_calls: SEARCHES, include: ['web_search_call.action.sources'], store: false }),
    read(answer) {
      const items = list(answer['output']);
      const searches = items.filter(({ type }) => type === 'web_search_call');
      if (searches.length === 0) return undefined;
      const pages = collected();
      for (const part of items.filter(({ type }) => type === 'message').flatMap(({ content }) => list(content))) {
        for (const one of list(part['annotations'])) if (one['type'] === 'url_citation') pages.add(unmarked(words(one['url'])), words(one['title']), lineAt(words(part['text']), count(one['start_index'])));
      }
      // What it looked at and did not cite has an address alone.
      for (const one of searches.flatMap(({ action }) => list(raw(action)['sources']))) {
        const url = unmarked(words(one['url']));
        if (URL.canParse(url)) pages.add(url, url.replace(/^https?:\/\/(?:www\.)?/, '').replace(/[?#].*$|\/$/g, ''));
      }
      return { found: pages.all() };
    },
    cost(usage) {
      const details = raw(usage['input_tokens_details']);
      const cached = count(details['cached_tokens']);
      const anew = Math.max(0, count(usage['input_tokens']) - cached);
      const kept = Math.min(anew, count(details['cache_write_tokens']));
      return { in: anew - kept, out: count(usage['output_tokens']), cacheRead: cached, cacheWrite: kept };
    },
  },
};

/** The address without the service's note of itself in it: the same page is named with it and without. */
const unmarked = (url: string): string => url.replace(/([?&])utm_source=openai(&|(?=#|$))/, (_, before: string, after: string) => (after === '&' ? before : ''));

/** What the line a citation stands in says, up to it: without the links of its own, and what marks it as one of a list. */
function lineAt(text: string, at: number): string {
  const begins = text.lastIndexOf('\n', Math.max(0, at - 1)) + 1;
  return text
    .slice(begins, at)
    .replace(/\(\[[^\]]*\]\([^)]*\)\)/g, '')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/\*\*|`/g, '')
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, '')
    .replace(/[\s(]+$/, '')
    .trim();
}

/** Services found not to search, kept while the program runs. */
const without = new Set<string>();
export const forgetSearches = (): void => without.clear();
const nameOf = ({ protocol, baseUrl, model }: Connection): string => JSON.stringify([protocol, baseUrl, model]);

/** The search of a connection's service; undefined when it has none, as far as is known. `get`: the network, the global fetch by default. */
export function webSearchOf(connection: Connection, get?: typeof fetch): WebSearch | undefined {
  const shape = SHAPES[connection.protocol];
  const keys = typeof connection.key === 'string' ? [connection.key] : (connection.key ?? []);
  if (shape === undefined || connection.token !== undefined || keys.length === 0 || !shape.models.test(connection.model) || without.has(nameOf(connection))) return undefined;
  const url = `${(addressFor(connection.protocol, connection.baseUrl) ?? shape.at).replace(/\/+$/, '')}${shape.path}`;
  if (!URL.canParse(url)) return undefined;

  const ask = async (query: string, signal: AbortSignal): Promise<WebSearched> => {
    const began = Date.now();
    const time = AbortSignal.timeout(SEARCH_MS);
    try {
      for (const [at, key] of keys.entries()) {
        const answer = await (get ?? fetch)(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', 'user-agent': AGENT, ...shape.headers(key) },
          body: JSON.stringify(shape.body(connection.model, query)),
          signal: AbortSignal.any([signal, time]),
        });
        const text = await answer.text();
        if (!answer.ok) {
          if ([401, 403, 429].includes(answer.status) && at + 1 < keys.length) continue;
          // Its words are not passed on: some say back the key they were given.
          if (answer.status >= 500 || !/web[ _-]?search|\btools?\b/i.test(text)) return { why: `answered ${String(answer.status)}` };
          without.add(nameOf(connection));
          return { why: `does not take a search (${String(answer.status)})` };
        }
        let given: Raw;
        try {
          given = raw(JSON.parse(text));
        } catch {
          return { why: 'gave an answer that could not be read' };
        }
        const model = words(given['model']);
        const cost: Cost = { model: model === '' ? connection.model : model, ...shape.cost(raw(given['usage'])), ms: Date.now() - began };
        const read = shape.read(given);
        if (read !== undefined) return { ...read, cost };
        without.add(nameOf(connection));
        return { why: 'answered without searching', cost };
      }
      return { why: 'has no key' };
    } catch (error) {
      if (signal.aborted) return { why: 'was stopped' };
      if (time.aborted) return { why: `did not answer within ${String(SEARCH_MS / 1000)} s` };
      return { why: `could not be reached (${(error as { cause?: { code?: string } }).cause?.code ?? 'no connection'})` };
    }
  };
  return { url, host: new URL(url).host, ask };
}
