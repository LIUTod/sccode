/**
 * `web.fetch`: a page from the web as text a model can read — the headings, paragraphs, lists, code and links of
 * its main part, without the scripts, styles and navigation `curl` would bring along. An entry of the library: code
 * calls it with `sccode call web.fetch '{"url": …}'`. Reading the web is allowed by rule; the person's network
 * settings (a proxy) apply as they do to everything sccode sends.
 *
 * Asked for plainly first: that takes a moment, and most pages are read so. Many sites turn away what is no browser,
 * and some pages are written by their scripts: those are read in the browser, on a page no one is shown. Of the 50
 * pages five searches gave, a plain request read 32 and the two together 45. What asks for proof that a person is
 * there is not answered: it is said, and what came is given.
 */

import type { Hand, HandResult } from '@sccode/kernel';
import { AGENT } from '@sccode/home/identity';

import type { Browsing } from './browser/browsing.ts';
import type { Page } from './browser/page.ts';
import { fenced } from './fence.ts';
import { toGate } from './gate.ts';
import { keep } from './keep.ts';
import type { Lock } from './lock/lock.ts';
import { firstOf } from './output.ts';
import { onUnseen } from './unseen.ts';

export interface WebSetup {
  /** The session's `files/`: a long page is kept whole here. */
  readonly files: string;
  /** The network; the global fetch by default. */
  readonly fetch?: typeof fetch;
  /** Asked before an address is reached (careful asks; the other modes read). Without one, reading is allowed by rule. */
  readonly lock?: Pick<Lock, 'check'>;
  /** The browser, for a page a plain request is not given; read by the request alone without it. */
  readonly browsing?: Browsing;
}

export const PAGE_BYTES = 5 * 1024 * 1024;
export const PAGE_CHARACTERS = 40_000;
const TIMEOUT_MS = 30_000;
/** How long the browser may take over a page, from when it has one for it. */
const BROWSER_MS = 25_000;
/** How long a page that is refused, asks for a person or has next to no words is looked at once it is loaded: some let a browser on after a moment. */
const LOOKS_MS = 8_000;
const LOOK_MS = 400;
/**
 * The words of a page are all there once none has come for so long, whatever else of it is still on its way: pictures,
 * advertising, counting. A page no one is shown has its timers held to one a second.
 */
const WORDS_MS = 1_500;
/** Next to none are taken for all of them only then: what says it is loading, or looks at the browser, goes on. */
const STANDS_MS = 3_000;
/** Pages read in the browser at once: one takes far more of the computer than a request does. */
const AT_ONCE = 3;
/** With fewer characters than this beside its title, and scripts in it, a page has its words still to come. */
const NEXT_TO_NOTHING = 120;
/**
 * What is answered to a program and not to a browser, as sites and what guards them use it: 403 mostly; 401, 405, 406,
 * 429 and 503 for the same; 520 to 529 and 999, their own. That something is not there (404, 410) or failed (500, 502) is so for both.
 */
const turnedAway = (status: number): boolean => [401, 403, 405, 406, 429, 503, 999].includes(status) || (status >= 520 && status <= 529);
/**
 * How far into an HTML page its `<meta>` character set is looked for. The HTML standard looks at the first 1 KB;
 * pages with a long head (comments, inline styles) put it later, and browsers keep looking.
 */
const SNIFF_BYTES = 8 * 1024;

/** The decoder's own name for a character set, or nothing when the label is not one it knows. */
function known(label: string | undefined): string | undefined {
  if (label === undefined || label.trim() === '') return undefined;
  try {
    return new TextDecoder(label.trim()).encoding;
  } catch {
    return undefined;
  }
}

/**
 * The character set a page is in, in the order browsers take it: a byte-order mark; what the server said (quoted or
 * not); for an HTML page, a `<meta charset>` or `<meta http-equiv="Content-Type">` near its start. A name the decoder
 * does not know is passed over; with none known, UTF-8.
 */
export function charsetOf(bytes: Uint8Array, type: string, html: boolean): string {
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return 'utf-8';
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return 'utf-16be';
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return 'utf-16le';
  const said = known(type.match(/;\s*charset\s*=\s*["']?([^"';,\s]+)/i)?.[1]);
  if (said !== undefined) return said;
  if (html) {
    // The start as bytes, one character each: the names and markup looked for are ASCII in every set a page can declare.
    const start = Buffer.from(bytes.subarray(0, SNIFF_BYTES)).toString('latin1');
    const declared = known(start.match(/<meta\s[^>]*?\bcharset\s*=\s*["']?\s*([^"'\s;/>]+)/i)?.[1]);
    // A page that can say this in ASCII is not in UTF-16, whatever it says (the HTML standard reads it as UTF-8).
    if (declared !== undefined) return declared.startsWith('utf-16') ? 'utf-8' : declared;
  }
  return 'utf-8';
}

const ENTITIES: Readonly<Record<string, string>> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', mdash: '—', ndash: '–', hellip: '…', copy: '©', reg: '®', laquo: '«', raquo: '»', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“' };

const decode = (text: string): string =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, name: string) => {
    if (name.startsWith('#')) {
      const point = name[1] === 'x' || name[1] === 'X' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10);
      // A number that is no character (none, too big, half of a pair) is shown as the replacement character.
      return point > 0 && point <= 0x10ffff && !(point >= 0xd800 && point <= 0xdfff) ? String.fromCodePoint(point) : '\ufffd';
    }
    return ENTITIES[name.toLowerCase()] ?? whole;
  });

/** The body, unless it is longer than `limit` bytes, whether or not the server said how long it is. */
async function bodyUpTo(response: Response, limit: number): Promise<Buffer | undefined> {
  if (response.body === null) return Buffer.alloc(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return Buffer.concat(chunks);
    size += value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(value);
  }
}

interface Pair {
  readonly name: string;
  /** `<name …>` as it stands, and what is between it and its `</name>`. */
  readonly tag: string;
  readonly inner: string;
  readonly start: number;
  readonly end: number;
}
/**
 * Each of these elements that is closed, one after another; `wanted` by its tag. A page is gone through once: one that
 * leaves many open would otherwise be read to its end for each, and nothing else runs meanwhile.
 */
function* pairs(html: string, names: readonly string[], wanted: (tag: string) => boolean = () => true): Generator<Pair> {
  const open = new RegExp(`<(${names.join('|')})(?=[\\s/>])`, 'gi');
  const closes = new Map(names.map((name) => [name, new RegExp(`</${name}>`, 'gi')]));
  for (let found = open.exec(html); found !== null; found = open.exec(html)) {
    const name = found[1]!.toLowerCase();
    const close = closes.get(name);
    // None of this name is closed from here on.
    if (close === undefined) continue;
    const begins = html.indexOf('>', open.lastIndex) + 1;
    if (begins === 0) return;
    const tag = html.slice(found.index, begins);
    if (!wanted(tag)) {
      open.lastIndex = begins;
      continue;
    }
    close.lastIndex = begins;
    const closed = close.exec(html);
    if (closed === null) {
      closes.delete(name);
      continue;
    }
    const end = closed.index + closed[0].length;
    yield { name, tag, inner: html.slice(begins, closed.index), start: found.index, end };
    open.lastIndex = end;
  }
}
function putting(html: string, names: readonly string[], put: (pair: Pair) => string, wanted?: (tag: string) => boolean): string {
  let out = '';
  let from = 0;
  for (const pair of pairs(html, names, wanted)) {
    out += html.slice(from, pair.start) + put(pair);
    from = pair.end;
  }
  return out + html.slice(from);
}
const innerOf = (html: string, name: string): string | undefined => pairs(html, [name]).next().value?.inner;
/** Works on a text up to the last of these: what a pattern looks for is there from wherever it begins, and what comes after has none. */
function upTo(text: string, last: string, work: (text: string) => string): string {
  const end = text.lastIndexOf(last) + last.length;
  return end < last.length ? text : work(text.slice(0, end)) + text.slice(end);
}
const untagged = (html: string): string => upTo(html, '>', (text) => text.replace(/<[^>]+>/g, ''));

const HREF = /\shref\s*=\s*["']([^"']+)["']/i;

/** The readable text of an HTML page, in Markdown's shape. */
export function readableText(html: string, base: string): string {
  // Not text; and the marks of what is set aside below.
  html = html.replaceAll('\u0000', '');
  const title = decode(innerOf(html, 'title')?.trim() ?? '');
  let body = upTo(html, '-->', (text) => text.replace(/<!--[\s\S]*?-->/g, ''));
  // The main part, when the page says which it is: several articles are each a part of it.
  body = innerOf(body, 'main') ?? (body.match(/<article(?=[\s/>])/gi)?.length === 1 ? innerOf(body, 'article') : undefined) ?? body;
  body = putting(body, ['script', 'style', 'noscript', 'svg', 'template', 'iframe', 'head', 'nav', 'footer'], () => '');
  // A form may hold the whole page: only what is filled in or pressed is no text of it.
  body = putting(body, ['form'], ({ inner }) => `\n${putting(inner, ['select', 'textarea', 'button'], () => '')}\n`);
  // Code keeps its own spacing: taken out first, put back at the end.
  const blocks: string[] = [];
  body = putting(body, ['pre'], ({ inner }) => {
    const lines = decode(untagged(inner)).split('\n');
    while (lines.length > 1 && lines.at(-1) === '') lines.pop();
    blocks.push(lines.join('\n'));
    return `\n\u0000${String(blocks.length - 1)}\u0000\n`;
  });
  body = putting(body, ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'], ({ name, inner }) => `\n\n${'#'.repeat(Number(name[1]))} ${untagged(inner).trim()}\n\n`);
  body = putting(
    body,
    ['a'],
    ({ tag, inner }) => {
      const text = untagged(inner).trim();
      if (text === '') return '';
      try {
        return `[${text}](${new URL(decode(HREF.exec(tag)![1]!), base).href})`;
      } catch {
        return text;
      }
    },
    (tag) => HREF.test(tag),
  );
  body = putting(body, ['code'], ({ inner }) => `\`${untagged(inner)}\``);
  body = upTo(body, '>', (part) =>
    part
      .replace(/<li[^>]*>/gi, '\n- ')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|section|ul|ol|tr|table|blockquote|h[1-6]|dl|dt|dd)>/gi, '\n')
      .replace(/<(p|div|section|ul|ol|tr|table|blockquote|dl)[^>]*>/gi, '\n')
      .replace(/<\/t[dh]>/gi, ' | ')
      .replace(/<[^>]+>/g, ''),
  );
  const text = decode(body)
    .split('\n')
    .map((line) => line.replace(/[ \t ]+/g, ' ').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\u0000(\d+)\u0000/g, (_whole, k: string) => `\`\`\`\n${blocks[Number(k)]!}\n\`\`\``)
    .trim();
  return title === '' ? text : `# ${title}\n\n${text}`;
}

/** How much there is to read beside the title. */
const wordsIn = (text: string): number => text.replace(/^# .*\n*/, '').trim().length;

/** At most so many at a time: the others wait, each until it is given a place or is stopped; undefined for one stopped meanwhile. */
function atMost(many: number): <T>(signal: AbortSignal, work: () => Promise<T>) => Promise<T | undefined> {
  let free = many;
  const waiting: (() => void)[] = [];
  return async (signal, work) => {
    if (free > 0) free -= 1;
    else {
      const given = await new Promise<boolean>((done) => {
        const place = (): void => (signal.removeEventListener('abort', stop), done(true));
        const stop = (): void => (waiting.splice(waiting.indexOf(place), 1), done(false));
        waiting.push(place);
        signal.addEventListener('abort', stop, { once: true });
        if (signal.aborted) stop();
      });
      if (!given) return undefined;
    }
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next === undefined) free += 1;
      else next();
    }
  };
}

type Read = { readonly url: string; readonly text: string } | { readonly why?: string };

/** The page as the browser has it, once it is there; else why it could not be read, or nothing when it has no more words than `had`. */
async function readIn(page: Page, address: string, had: number): Promise<Read> {
  const end = performance.now() + BROWSER_MS;
  const left = (): number => Math.max(0, end - performance.now());
  const went = await page.go(address, BROWSER_MS);
  if ('why' in went) return { why: `the browser could not reach it: ${went.why}` };
  if ('download' in went) return {};
  // Its load is over; again for a page it goes on to by itself.
  let over = end;
  let of: number | undefined;
  const loads = (): void => {
    const its = (of = page.document);
    over = end;
    void page.settle(left()).then(() => void (its === of && (over = Math.min(end, performance.now() + LOOKS_MS))), () => undefined);
  };
  let stood = { text: '', since: performance.now() };
  for (;;) {
    if (page.error !== undefined) return { why: `the browser could not read it: ${page.error}` };
    if (page.gone || page.dialog !== undefined) return {};
    if (of !== page.document) loads();
    const asks = await page.asks();
    const status = await page.status();
    const refused = status >= 400;
    const last = performance.now() >= over;
    if (!asks && !refused) {
      const html = String((await page.run(`document.documentElement.outerHTML.slice(0, ${String(PAGE_BYTES)})`, Math.max(2000, left())).catch(() => '')) ?? '');
      const text = readableText(html, page.url);
      const words = wordsIn(text);
      if (text !== stood.text) stood = { text, since: performance.now() };
      const enough = words >= NEXT_TO_NOTHING;
      if ((enough || words > had) && (last || performance.now() - stood.since >= (enough ? WORDS_MS : STANDS_MS))) return { url: page.url, text };
    }
    if (last) return asks ? { why: 'in the browser it asks for proof that a person is there' } : refused ? { why: `the browser was answered ${String(status)}` } : {};
    await new Promise((done) => setTimeout(done, LOOK_MS));
  }
}

/** Kinds that are text by their name. */
const TEXTS = /^(text\/|application\/(json|xml|javascript|(x-)?yaml|(x-)?ndjson|x-sh)|[^;]*\+(json|xml))/i;
/** Whether what came under another name is text all the same (`application/octet-stream` is what many servers call a file they do not know). */
function reads(bytes: Uint8Array): boolean {
  if (bytes.length === 0 || Buffer.from(bytes.subarray(0, 5)).toString('latin1') === '%PDF-') return false;
  try {
    return !/[\0-\x08\x0e-\x1a\x1c-\x1f]/.test(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return false;
  }
}

export function webFetchHand(setup: WebSetup): Hand {
  const get = setup.fetch ?? fetch;
  const inTurn = atMost(AT_ONCE);
  return {
    name: 'web.fetch',
    description: `Fetch a web page or file over http(s). A page comes back as its readable text (headings, paragraphs, lists, code, links); plain text and JSON as they are. More than ${String(PAGE_CHARACTERS)} characters: the whole is kept in a file and the start comes back.`,
    parameters: {
      type: 'object',
      properties: { url: { type: 'string', description: 'An http or https address.' } },
      required: ['url'],
      additionalProperties: false,
    },
    concurrent: true,
    async run(raw, ctx): Promise<HandResult> {
      const url = (raw as { url?: unknown }).url;
      let address: URL;
      try {
        address = new URL(typeof url === 'string' ? url : '');
      } catch {
        return { ok: false, text: 'Give an http or https address.' };
      }
      if (address.protocol !== 'http:' && address.protocol !== 'https:') return { ok: false, text: `Only http and https addresses: ${address.protocol} is not one.` };
      if (setup.lock === undefined) await ctx.gate({ allow: true, by: 'rule', rule: 'reads' });
      else {
        const decision = await setup.lock.check({ kind: 'fetch', url: address.href }, ctx.signal);
        await ctx.gate(toGate(decision));
        if (!decision.allow) return { ok: false, text: `Not fetched. ${decision.note ?? 'The lock said no.'}` };
      }
      const timeout = AbortSignal.timeout(TIMEOUT_MS);
      let response: Response;
      try {
        response = await get(address.href, { signal: AbortSignal.any([ctx.signal, timeout]), redirect: 'follow', headers: { 'user-agent': `${AGENT} (web.fetch)`, accept: 'text/html,text/plain,application/json,*/*;q=0.5' } });
      } catch (error) {
        if (ctx.signal.aborted) return { ok: false, text: 'Not fetched: stopped.' };
        if (timeout.aborted) return { ok: false, text: `Not fetched: no answer within ${String(TIMEOUT_MS / 1000)} s.` };
        const cause = (error as { cause?: { code?: string; message?: string } }).cause;
        return { ok: false, text: `Not fetched: ${cause?.code ?? cause?.message ?? (error as Error).message}.` };
      }
      const type = response.headers.get('content-type') ?? '';
      const length = Number(response.headers.get('content-length') ?? '0');
      if (length > PAGE_BYTES) return { ok: false, text: `Not fetched: ${String(length)} bytes, more than this reads (${String(PAGE_BYTES)}).` };
      const bytes = await bodyUpTo(response, PAGE_BYTES).catch(() => null);
      if (bytes === null) return { ok: false, text: ctx.signal.aborted ? 'Not fetched: stopped.' : 'Not fetched: the page broke off while it was read.' };
      if (bytes === undefined) return { ok: false, text: `Not fetched: more than this reads (${String(PAGE_BYTES)} bytes).` };
      const answered = `${String(response.status)} ${response.statusText}`.trim();
      const status = response.ok ? '' : ` (the server answered ${answered})`;
      const where = response.url !== '' && response.url !== address.href ? `${response.url} (from ${address.href})` : address.href;
      if (type !== '' && !TEXTS.test(type) && !reads(bytes)) {
        const said = `${where}: ${type}, ${String(bytes.length)} bytes, not text${status}`;
        if (!response.ok || bytes.length === 0) return { ok: response.ok, text: `${said}.` };
        const kept = keep(setup.files, bytes, /\.\w{1,8}$/.exec(new URL(response.url || address.href).pathname)?.[0] ?? '');
        return { ok: true, text: `${said}; it is kept in ${kept.absolute}`, file: kept.path };
      }
      // A page: the server says so, or it begins like one.
      const begins = (start: string): boolean => /^\s*<(!doctype html|html)/i.test(start);
      const page = /html/i.test(type) || begins(bytes.subarray(0, 1024).toString('latin1'));
      const body = new TextDecoder(charsetOf(bytes, type, page)).decode(bytes);
      const isPage = page || begins(body) || bytes.length === 0;
      const text = isPage ? readableText(body, response.url || address.href) : body;
      // The page's words, framed as the page's (`fence.ts`); where it came from, before the frame.
      const told = (ok: boolean, from: string, how: string, words: string): HandResult => {
        if (words.length <= PAGE_CHARACTERS) return { ok, text: `${from}${how}\n\n${fenced(`the page ${from}`, words)}` };
        const kept = keep(setup.files, words, '.md');
        const start = firstOf(words, PAGE_CHARACTERS);
        return { ok, text: `${from}${how}\n\n${fenced(`the page ${from}`, start)}\n\n[… ${String(words.length - start.length)} more characters; the whole page is in ${kept.absolute}]`, file: kept.path };
      };
      const had = wordsIn(text);
      const why = !isPage ? undefined : turnedAway(response.status) ? `a plain request was answered ${answered}` : response.ok && had < NEXT_TO_NOTHING && /<script\b/i.test(body) ? 'its scripts write it' : undefined;
      const { browsing } = setup;
      if (why === undefined || browsing?.found() === undefined) return told(response.ok, where, status, text);
      const read = await inTurn(ctx.signal, () => onUnseen(browsing, { files: setup.files, lock: setup.lock as Lock }, ctx.signal, (shown) => readIn(shown, address.href, response.ok ? had : 0)));
      if (ctx.signal.aborted || read === undefined || read === 'stopped') return { ok: false, text: 'Not fetched: stopped.' };
      if (read === 'none') return told(response.ok, where, status, text);
      if ('text' in read) return told(true, read.url === address.href ? address.href : `${read.url} (from ${address.href})`, ` (read in the browser; ${why})`, read.text);
      const said = [...(response.ok ? [] : [`the server answered ${answered}`]), ...(read.why === undefined ? [] : [read.why])];
      return told(response.ok, where, said.length === 0 ? '' : ` (${said.join('; ')})`, text);
    },
  };
}
