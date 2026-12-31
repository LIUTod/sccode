/**
 * `web.search`: words looked for on the web, as a short list of what was found: title, address, a few lines of each.
 * An entry of the library, as `web.fetch`. The results are those of a search engine's own page, read in sccode's
 * browser (`browser.ts`) on a page of its own that no one is shown and that is closed again: asked by a program that
 * is no browser, engines answer with a check, or with results that have nothing to do with the words.
 *
 * One engine is asked, and the next only when that one asks for proof that a person is there, does not answer, or gives
 * results with none of the words in them; what kept it is said. A check is never answered here and never gone around.
 * Without a browser on this computer one engine is asked by a plain request.
 *
 * When none of them gave results about the words, and one at least could not be read, the search of the model's own
 * service is asked, where it has one (`SearchSetup.hosted`): it is a question to a model, and counted as one.
 */

import type { Hand, HandContext, HandResult } from '@sccode/kernel';
import { AGENT } from '@sccode/home/identity';

import { Browsing, type BrowsingSetup } from './browser/browsing.ts';
import type { Page } from './browser/page.ts';
import { fenced } from './fence.ts';
import { toGate } from './gate.ts';
import type { Lock } from './lock/lock.ts';
import { firstOf } from './output.ts';
import { onUnseen } from './unseen.ts';

export interface EngineSpec {
  readonly name: string;
  readonly url: string;
  /** Its own sites: what leads there is its page's, not a result. */
  readonly own: RegExp;
}
/**
 * In the order they are asked. Bing is reached from everywhere and says where its results lead; so does DuckDuckGo.
 * Google's links lead on in a browser alone.
 */
export const ENGINES = {
  bing: { name: 'Bing', url: 'https://www.bing.com/search?q=%s', own: /(?:^|\.)bing\.com$/ },
  duckduckgo: { name: 'DuckDuckGo', url: 'https://duckduckgo.com/?q=%s', own: /(?:^|\.)duckduckgo\.com$/ },
  google: { name: 'Google', url: 'https://www.google.com/search?q=%s', own: /(?:^|\.)(?:google(?:\.[a-z]{2,3}){1,2}|googleadservices\.com|gstatic\.com)$/ },
} satisfies Readonly<Record<string, EngineSpec>>;

/** DuckDuckGo's page for browsers without scripts: the one that is asked by a plain request. */
const PLAIN = 'https://html.duckduckgo.com/html/?q=%s';

export interface Found {
  readonly title: string;
  readonly url: string;
  readonly text: string;
}
/** A heading of the page that is a link, as it stands there. */
interface Heading {
  readonly title: string;
  readonly href: string;
  readonly text: string;
}

export const MOST_RESULTS = 10;
const TITLE_CHARACTERS = 160;
const TEXT_CHARACTERS = 320;
const QUERY_CHARACTERS = 400;
/** How long one engine may take, from its address to its results. */
const ENGINE_MS = 12_000;
/** The list is taken once it stays the same between two looks, or among so many while the page goes on loading. */
const LOOK_MS = 250;
const LOOKS_LOADING = 4;
/** A page that has loaded and shows no results after so many looks has none. */
const LOOKS_EMPTY = 12;
const PLAIN_MS = 15_000;
const PLAIN_BYTES = 2 * 1024 * 1024;

/**
 * Read in the page: every heading that is a link or holds one, with the longest passage of the part it heads: the
 * largest part around it with no other heading in it. Which class names an engine gives its results changes; that they
 * are headed links does not. Results headed `h2` have the links to parts of a site under them headed `h3`.
 */
const READ = `(() => {
  const linked = (names) => [...document.querySelectorAll(names)].filter((head) => (head.closest('a[href]') ?? head.querySelector('a[href]')) !== null);
  const second = linked('h2');
  const heads = (second.length >= 3 ? second : linked('h2, h3')).slice(0, 60);
  const INLINE = new Set(['A', 'ABBR', 'B', 'BDI', 'CODE', 'EM', 'FONT', 'I', 'MARK', 'SPAN', 'STRONG', 'SUB', 'SUP', 'TIME', 'U']);
  return heads.map((head) => {
    const link = head.closest('a[href]') ?? head.querySelector('a[href]');
    let part = head;
    while (part.parentElement !== null && part.parentElement !== document.body && heads.filter((one) => part.parentElement.contains(one)).length === 1) part = part.parentElement;
    const passages = new Map();
    const walk = document.createTreeWalker(part, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const its = walk.currentNode.parentElement;
      if (its === null || its.closest('h2, h3, cite, script, style, noscript, svg, button, [role="button"], [role="menu"]') !== null) continue;
      let block = its;
      while (block !== part && INLINE.has(block.tagName)) block = block.parentElement;
      passages.set(block, (passages.get(block) ?? '') + walk.currentNode.data);
    }
    const text = [...passages.values()].map((one) => one.replace(/\\s+/g, ' ').trim()).reduce((most, one) => (one.length > most.length ? one : most), '');
    return { title: (head.textContent ?? '').slice(0, 1000), href: link.href.slice(0, 4000), text: text.slice(0, 2000) };
  });
})()`;

const tidy = (words: string, most: number): string => {
  const one = words.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff\s]+/g, ' ').trim();
  return one.length <= most ? one : `${firstOf(one, most).trimEnd()}…`;
};

/** Where a result leads, out of the engine's own link to it; undefined when it leads nowhere else. */
function leadsTo(href: string, engine: EngineSpec): string | undefined {
  if (!URL.canParse(href)) return undefined;
  const link = new URL(href);
  if (!engine.own.test(link.hostname)) return link.href;
  // Google `/goto`: only the engine knows, and it leads on when it is opened.
  if (link.pathname === '/goto') return link.href;
  // Google `/url?q=`, DuckDuckGo `/l/?uddg=`: whole. Bing `/ck/a?u=a1…`: in base64.
  const plain = link.searchParams.get('uddg') ?? (link.pathname === '/url' ? (link.searchParams.get('q') ?? link.searchParams.get('url')) : null);
  const coded = /^a1([\w-]+)$/.exec(link.searchParams.get('u') ?? '')?.[1];
  const to = plain ?? (coded === undefined ? undefined : Buffer.from(coded, 'base64url').toString('utf8'));
  return to === undefined || !URL.canParse(to) || engine.own.test(new URL(to).hostname) ? undefined : new URL(to).href;
}

/** What was found, out of a page's headings: outside the engine, each address once. */
export function resultsIn(headings: readonly Heading[], engine: EngineSpec): readonly Found[] {
  const found = new Map<string, Found>();
  for (const { title, href, text } of headings) {
    const url = leadsTo(href, engine);
    if (url === undefined || title.trim() === '' || !/^https?:$/.test(new URL(url).protocol)) continue;
    const its = { title: tidy(title, TITLE_CHARACTERS), url, text: tidy(text, TEXT_CHARACTERS) };
    const same = found.get(url);
    // The same page twice (a card above the list): the one that says more, where the first stood.
    if (same === undefined || same.text.length < its.text.length) found.set(url, same === undefined ? its : { ...its, title: same.title });
  }
  return [...found.values()].slice(0, MOST_RESULTS);
}

/** What a service gave, as the list of an engine is: on one line each, each address once, no other kinds of address. */
function listed(found: readonly Found[]): readonly Found[] {
  const pages = new Map<string, Found>();
  for (const { title, url, text } of found) {
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) continue;
    const { href } = new URL(url);
    if (!pages.has(href)) pages.set(href, { title: tidy(title, TITLE_CHARACTERS) || href, url: href, text: tidy(text, TEXT_CHARACTERS) });
  }
  return [...pages.values()].slice(0, MOST_RESULTS);
}

/** The words that would be in a page about them: those of letters and numbers whole, others by twos. */
function wordsOf(query: string): readonly string[] {
  const plain = query.toLowerCase().replace(/(?:^|\s)-\S+/g, ' ').replace(/\b(?:site|filetype|intitle|inurl):/g, ' ');
  const whole = plain.match(/[\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\d][\p{Script=Latin}\p{Script=Cyrillic}\p{Script=Greek}\d_+#]*/gu) ?? [];
  const runs = plain.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]{2,}/gu) ?? [];
  return [...whole.filter((word) => word.length > 2), ...runs.flatMap((run) => Array.from({ length: [...run].length - 1 }, (_, at) => [...run].slice(at, at + 2).join('')))];
}
/** Whether the results are about the words at all: an engine that takes the asker for a program gives others. */
export function fits(query: string, found: readonly Found[]): boolean {
  const words = wordsOf(query);
  if (words.length === 0) return true;
  const about = found.filter(({ title, url, text }) => {
    const said = `${title} ${url} ${text}`.toLowerCase();
    return words.some((word) => said.includes(word));
  });
  return about.length * 4 >= found.length;
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', nbsp: ' ' };
const plainly = (html: string): string =>
  html
    .replace(/<[^<>]*>/g, '')
    .replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|([a-z]{2,6}));/gi, (whole, hex: string | undefined, number: string | undefined, name: string | undefined) => {
      if (name !== undefined) return ENTITIES[name.toLowerCase()] ?? whole;
      const point = hex === undefined ? Number(number) : parseInt(hex, 16);
      return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : '';
    });
/** The headings of DuckDuckGo's page without scripts. */
export function plainHeadings(html: string): readonly Heading[] {
  return html
    .split(/<h2\b/i)
    .slice(1, 60)
    .flatMap((part): Heading[] => {
      const link = /<a\b[^<>]*\bhref="([^"<>]+)"[^<>]*>([\s\S]{0,2000}?)<\/a>/i.exec(part);
      if (link === null) return [];
      const text = /<a\b[^<>]*\bclass="result__snippet"[^<>]*>([\s\S]{0,4000}?)<\/a>/i.exec(part)?.[1] ?? '';
      const href = plainly(link[1]!);
      return [{ title: plainly(link[2]!), href: href.startsWith('//') ? `https:${href}` : href, text: plainly(text) }];
    });
}

/** The search of a model's service, as the session's side makes it: nothing here asks a model. */
export interface HostedSearch {
  /** Whose it is, as it stands before its results. */
  readonly name: string;
  readonly url: string;
  /** `why`: said after its name. */
  ask(query: string, signal: AbortSignal): Promise<{ readonly found: readonly Found[] } | { readonly why: string }>;
}

export interface SearchSetup extends BrowsingSetup {
  /** The session's `files/`. */
  readonly files: string;
  readonly lock: Lock;
  /** The network; the global fetch by default. */
  readonly fetch?: typeof fetch;
  /** The engines asked in the browser, in order; `ENGINES` by default. */
  readonly engines?: readonly EngineSpec[];
  /** False: as where this computer has no browser. */
  readonly browser?: false;
  /** The browser it looks in, shared with what else opens pages no one is shown; one of its own without it. */
  readonly browsing?: Browsing;
  /** The search of the service the session's model is at, looked up each time it is needed; undefined: it has none. */
  readonly hosted?: () => HostedSearch | undefined;
}

/** What came of asking one engine: what it found, or what kept it from being read. */
type Came = { readonly found: readonly Found[] } | { readonly why: string };

export interface SearchHand {
  readonly hand: Hand;
  /** Ends its own browsing; one it shares is for whoever made it to end. */
  close(): Promise<void>;
}

export function webSearchHand(setup: SearchSetup): SearchHand {
  const get = setup.fetch ?? fetch;
  const engines = setup.engines ?? Object.values(ENGINES);
  /** Pages of its own: no one is shown them, and they have no numbers among the session's. */
  const browsing = setup.browsing ?? new Browsing(setup);

  const lookedAt = async (page: Page, engine: EngineSpec, address: string, ctx: HandContext): Promise<Came> => {
    try {
      const end = performance.now() + ENGINE_MS;
      const went = await page.go(address, ENGINE_MS);
      if ('why' in went) return { why: `could not be reached (${went.why})` };
      if ('download' in went) return { why: 'answered with a file' };
      let before = -1;
      let same = 0;
      let empty = 0;
      for (;;) {
        await new Promise((done) => setTimeout(done, LOOK_MS));
        if (ctx.signal.aborted || page.gone) return { why: 'its page was closed' };
        if (page.error !== undefined) return { why: `could not be read (${page.error})` };
        const read = (await page.run(READ, 3000).catch(() => [])) as readonly Heading[];
        const found = Array.isArray(read) ? resultsIn(read, engine) : [];
        same = found.length > 0 && found.length === before ? same + 1 : 0;
        if (same >= (page.loading ? LOOKS_LOADING : 1)) return { found };
        before = found.length;
        if (found.length === 0 && (await page.asks())) return { why: 'asks for proof that a person is there' };
        empty = found.length === 0 && !page.loading ? empty + 1 : 0;
        if (empty >= LOOKS_EMPTY) return { found };
        if (performance.now() < end) continue;
        if (found.length > 0) return { found };
        return page.loading ? { why: `did not answer within ${String(ENGINE_MS / 1000)} s` } : { found: [] };
      }
    } catch (error) {
      return { why: `could not be read (${error instanceof Error ? error.message : String(error)})` };
    }
  };
  const inBrowser = async (engine: EngineSpec, address: string, ctx: HandContext): Promise<Came | undefined> => {
    const came = await onUnseen(browsing, { lock: setup.lock, files: setup.files }, ctx.signal, (page) => lookedAt(page, engine, address, ctx));
    // One that does not start here: as if there were none.
    return came === 'none' ? undefined : came === 'stopped' ? { why: 'its page was closed' } : came;
  };

  const byRequest = async (query: string, ctx: HandContext): Promise<Came> => {
    try {
      const answer = await get(PLAIN.replace('%s', () => encodeURIComponent(query)), { signal: AbortSignal.any([ctx.signal, AbortSignal.timeout(PLAIN_MS)]), headers: { 'user-agent': `${AGENT} (web.search)`, accept: 'text/html' } });
      const html = (await answer.text()).slice(0, PLAIN_BYTES);
      // Its check comes with a status of its own, and the word for it in the page.
      if (answer.status === 202 || /anomaly-modal|challenge-form/.test(html)) return { why: 'asks for proof that a person is there' };
      if (!answer.ok) return { why: `answered ${String(answer.status)}` };
      return { found: resultsIn(plainHeadings(html), ENGINES.duckduckgo) };
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      return { why: `could not be reached (${cause ?? (error as Error).message})` };
    }
  };

  const allowed = async (url: string, ctx: HandContext): Promise<string | undefined> => {
    const decision = await setup.lock.check({ kind: 'fetch', url }, ctx.signal);
    await ctx.gate(toGate(decision));
    return decision.allow ? undefined : `Not searched. ${decision.note ?? 'The lock said no.'}`;
  };

  const hand: Hand = {
    name: 'web.search',
    description: 'Search the web: title, address, a few lines of each result. web.fetch or browser.open reads one whole.',
    parameters: {
      type: 'object',
      properties: { query: { type: 'string', description: 'What is looked for, as typed into a search engine.' } },
      required: ['query'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const given = (raw as { query?: unknown } | null)?.query;
      const query = typeof given === 'string' ? given.replace(/\s+/g, ' ').trim() : '';
      if (query === '') return { ok: false, text: 'Give the words to look for.' };
      if (query.length > QUERY_CHARACTERS) return { ok: false, text: `Not searched: ${String(query.length)} characters; a search takes ${String(QUERY_CHARACTERS)} at most.` };
      const kept: string[] = [];
      /** Results with none of the words in them: given when no engine has others. */
      let odd: { readonly name: string; readonly found: readonly Found[] } | undefined;
      let answered = 0;
      /** One that could not be read, or gave something else. */
      let failed = false;
      const told = (name: string, found: readonly Found[], more = ''): HandResult => {
        const goes = found.some(({ url }) => /\/goto\?/.test(url)) ? ' Its links are its own, and lead on in the browser (browser.open).' : '';
        const list = found.map(({ title, url, text }, index) => `${String(index + 1)}. ${title}\n   ${url}${text === '' ? '' : `\n   ${text}`}`).join('\n');
        return { ok: true, text: `${[...kept, `${name}: ${String(found.length)} ${found.length === 1 ? 'result' : 'results'} for ${JSON.stringify(query)}.${more}${goes}`].join('\n')}\n\n${fenced(`${name}'s results`, list)}` };
      };
      const ask = async (engine: EngineSpec, how: 'browser' | 'request'): Promise<HandResult | 'no browser' | undefined> => {
        const { name, url } = engine;
        const address = (how === 'browser' ? url : PLAIN).replace('%s', () => encodeURIComponent(query));
        const no = await allowed(address, ctx);
        if (no !== undefined) return { ok: false, text: [...kept, no].join('\n') };
        const came = how === 'browser' ? await inBrowser(engine, address, ctx) : await byRequest(query, ctx);
        if (ctx.signal.aborted) return { ok: false, text: 'Not searched: stopped.' };
        if (came === undefined) return 'no browser';
        failed ||= 'why' in came || (came.found.length > 0 && !fits(query, came.found));
        if ('why' in came) kept.push(`${name} ${came.why}.`);
        else if (came.found.length === 0) {
          answered += 1;
          kept.push(`${name}: no results on its page.`);
        } else if (!fits(query, came.found)) {
          odd ??= { name, found: came.found };
          kept.push(`${name}: results with none of the words in most of them.`);
        } else return told(name, came.found);
        return undefined;
      };

      let browser = setup.browser !== false && browsing.found() !== undefined;
      if (browser) {
        for (const engine of engines) {
          const came = await ask(engine, 'browser');
          if (came === 'no browser') {
            browser = false;
            break;
          }
          if (came !== undefined) return came;
        }
      }
      if (!browser) {
        const came = await ask(ENGINES.duckduckgo, 'request');
        if (came !== undefined && came !== 'no browser') return came;
      }
      const hosted = failed ? setup.hosted?.() : undefined;
      if (hosted !== undefined) {
        const no = await allowed(hosted.url, ctx);
        if (no !== undefined) return { ok: false, text: [...kept, no].join('\n') };
        const came = await hosted.ask(query, ctx.signal);
        if (ctx.signal.aborted) return { ok: false, text: 'Not searched: stopped.' };
        const pages = 'why' in came ? [] : listed(came.found);
        if (pages.length > 0) return told(hosted.name, pages);
        if (!('why' in came)) answered += 1;
        kept.push('why' in came ? `${hosted.name} ${came.why}.` : `${hosted.name}: no results.`);
      }
      if (odd !== undefined) return told(odd.name, odd.found, ' None of the engines asked had others.');
      const none = `No results for ${JSON.stringify(query)}.`;
      return { ok: answered > 0, text: [none, ...kept, ...(browser ? ['A search page opened with browser.open is shown to the person, who can answer what it asks of them.'] : [])].join('\n') };
    },
  };
  return { hand, close: async () => void (setup.browsing === undefined && (await browsing.end())) };
}
