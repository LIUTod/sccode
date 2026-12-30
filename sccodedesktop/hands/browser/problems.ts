/**
 * What went wrong on a page since it was loaded, as the browser tells of it: exceptions nothing caught, what was
 * written to its console as an error or a warning, requests that nobody answered or that were answered with 400 or
 * more. Frames and workers of the page are part of it. The same thing again is counted, not kept again, and what is
 * kept is bounded in number and in length.
 *
 * Requests themselves are not looked at here: no header, cookie or body of one is kept. Of an address, a name and
 * password and every value of its query are left out, and in what a page writes to its console what stands for a key.
 */

import type { Params } from './cdp.ts';

type Kind = 'uncaught' | 'error' | 'request' | 'warning';
export type Counts = Readonly<Record<Kind, number>>;

const NONE: Counts = { uncaught: 0, error: 0, request: 0, warning: 0 };
const KINDS: readonly (readonly [Kind, string])[] = [
  ['uncaught', 'uncaught exception'],
  ['error', 'console error'],
  ['request', 'failed request'],
  ['warning', 'warning'],
];
const LABEL: Readonly<Record<Kind, string>> = { uncaught: 'uncaught', error: 'error', request: 'request failed', warning: 'warning' };

/** How many are kept: the first, which often cause the rest, and the last, which what was just done caused. */
const FIRST = 15;
const LAST = 25;
/** How long each may be: its words, an address, and how many places of its stack. */
const WORDS = 500;
const ADDRESS = 200;
const PLACES = 4;

/** A value of a page's script, as the browser describes it. */
interface Value {
  readonly type: string;
  readonly subtype?: string;
  readonly value?: unknown;
  readonly unserializableValue?: string;
  readonly description?: string;
  readonly preview?: { readonly subtype?: string; readonly description?: string; readonly overflow: boolean; readonly properties: readonly { readonly name: string; readonly type: string; readonly value?: string }[] };
}
interface Stack {
  readonly callFrames: readonly { readonly url: string; readonly lineNumber: number; readonly columnNumber: number }[];
}

const cut = (text: string, most: number): string => (text.length > most ? `${text.slice(0, most)}…` : text);

/** `a=1&b=2` as `a=…&b=…`. */
const valuesOut = (query: string): string =>
  query
    .split('&')
    .map((one) => (one.includes('=') ? `${cut(one.slice(0, one.indexOf('=')), 40)}=…` : '…'))
    .join('&');

/** An address without its name and password and the values of its query; a place in a file after it (`:12:3`) stays. */
function addressOf(url: string): string {
  if (/^data:/i.test(url)) return `${/^data:[^,;]{0,60}/i.exec(url)![0]},…`;
  const [, whole, place = ''] = /^(.*?)((?::\d+){1,2})?$/s.exec(url)!;
  const [, before, query, hash] = /^([^?#]*)(?:\?([^#]*))?(#.*)?$/s.exec(whole!)!;
  const inside = hash?.indexOf('?') ?? -1;
  const after = hash === undefined ? '' : inside >= 0 ? `${hash.slice(0, inside)}?${valuesOut(hash.slice(inside + 1))}` : hash.includes('=') ? `#${valuesOut(hash.slice(1))}` : hash;
  return `${cut(`${before!.replace(/^([a-z][\w+.-]*:\/\/)[^/@]*@/i, '$1')}${query === undefined || query === '' ? '' : `?${valuesOut(query)}`}${after}`, ADDRESS)}${place}`;
}

const ADDRESSES = /\b(?:https?|wss?|file|ftp):\/\/(?:[^\s"'<>`)]|\)(?![\s.,;]|$))+/gim;
/**
 * What a header, a cookie or a field holds that is there to keep others out, by its name; and keys by the forms
 * services give them. Each looks ahead a little way only: a page may repeat a name as often as it likes.
 */
const HELD: readonly (readonly [RegExp, string])[] = [
  [/(\bauthorization["']?\s*[:=]\s*)(?:"[^"]*"?|'[^']*'?|[^\n"'},]+)/gi, '$1…'],
  [/(\bcookie["']?\s*[:=]\s*)(?:"[^"]*"?|'[^']*'?|(?=[^\n"'}]{0,200}=)[^\n"'}]+)/gi, '$1…'],
  [/((?:password|passwd|secret|token|api[-_]?key|access[-_]?key|session[-_]?id)["']?\s*[:=]\s*)(?:"[^"]*"?|'[^']*'?|(?=[^\s,;&}]{0,80}\d)[^\s,;&}"']{4,})/gi, '$1…'],
  [/\b(Bearer|Basic)\s+(?=\S{0,80}[\d=])[\w.~+/=-]{6,}/gi, '$1 …'],
  [/\b(?:[spr]k[-_]|gh[opsur]_|github_pat_|glpat-|xox[a-z]-|AKIA|ASIA|AIza|ya29\.|eyJ)(?=[\w.-]{0,80}\d)[\w.-]{12,}/g, '…'],
];

/** Text of a page as it is written down: without colours and other control characters, and without what stands for a key. */
export function plain(text: string): string {
  // eslint-disable-next-line no-control-regex
  let clean = text.replace(/\u001b\[[\d;]*[A-Za-z]/g, '').replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g, '').replace(ADDRESSES, addressOf);
  for (const [held, instead] of HELD) clean = clean.replace(held, instead);
  return clean;
}

/** A value as a console shows it: an error with its stack, an object with what is directly in it. */
function shown(value: Value): string {
  if (value.type === 'string') return String(value.value);
  if (value.subtype === 'null') return 'null';
  const { preview } = value;
  const list = preview?.subtype === 'array';
  if (preview !== undefined && (list || (preview.subtype === undefined && value.type === 'object'))) {
    const inside = preview.properties.map((one) => {
      const its = one.type === 'string' ? JSON.stringify(one.value ?? '') : (one.value ?? one.type);
      return list ? its : `${one.name}: ${its}`;
    });
    if (preview.overflow) inside.push('…');
    const named = preview.description === undefined || preview.description === 'Object' || list ? '' : `${preview.description} `;
    return list ? `[${inside.join(', ')}]` : `${named}{${inside.join(', ')}}`;
  }
  return value.description ?? value.unserializableValue ?? (value.value === undefined ? value.type : String(value.value));
}

/** What was written to the console: a first text's `%s` and the like filled in, the rest one after another. */
function written(values: readonly Value[]): string {
  const [first, ...rest] = values;
  if (first?.type !== 'string') return values.map(shown).join(' ');
  const text = String(first.value).replace(/%([sdifoOc%])/g, (as: string, what: string) => {
    if (what === '%') return '%';
    const next = rest.shift();
    if (next === undefined) return as;
    return what === 'c' ? '' : shown(next);
  });
  return [text, ...rest.map(shown)].join(' ');
}

const placeOf = (url: string | undefined, line?: number, column?: number): string | undefined =>
  url === undefined || url === '' ? undefined : `${addressOf(url)}${line === undefined ? '' : `:${String(line + 1)}${column === undefined ? '' : `:${String(column + 1)}`}`}`;
const topOf = (stack: Stack | undefined): string | undefined => {
  const at = stack?.callFrames[0];
  return at === undefined ? undefined : placeOf(at.url, at.lineNumber, at.columnNumber);
};

/** The words of one, then where: the first places of the stack it came with, or the place the browser gives. */
function told(text: string, place: string | undefined): string {
  // Enough for what is kept of it: a text may be as long as a page likes.
  const lines = plain(text.slice(0, 8 * WORDS)).split('\n');
  const isPlace = (line: string): boolean => /^\s+at \S/.test(line);
  const words = cut(lines.filter((line) => !isPlace(line)).join('\n').trim(), WORDS);
  const places = lines.filter(isPlace).slice(0, PLACES).map((line) => cut(line.trim(), ADDRESS + 50));
  if (places.length === 0 && place !== undefined && !words.includes(place)) places.push(`at ${place}`);
  return [words, ...places.map((line) => `    ${line}`)].join('\n');
}

interface Problem {
  readonly kind: Kind;
  readonly text: string;
  times: number;
}

/** What is kept of one document. */
class Kept {
  readonly first = new Map<string, Problem>();
  readonly last = new Map<string, Problem>();
  /** How many different ones there were, kept or not. */
  counts: Counts = NONE;
  /** How many between the first and the last are not kept. */
  between = 0;

  /** Whether it is one not seen before. */
  add(kind: Kind, text: string, counted: boolean): void {
    const key = `${kind}: ${text}`;
    const known = this.first.get(key) ?? this.last.get(key);
    if (known !== undefined) {
      known.times += 1;
      return;
    }
    if (counted) this.counts = { ...this.counts, [kind]: this.counts[kind] + 1 };
    const one = { kind, text, times: 1 };
    if (this.first.size < FIRST) return void this.first.set(key, one);
    this.last.set(key, one);
    if (this.last.size <= LAST) return;
    this.last.delete(this.last.keys().next().value!);
    this.between += 1;
  }

  /** It did not happen after all: an exception that was handled late. */
  back(kind: Kind, text: string): void {
    const key = `${kind}: ${text}`;
    const among = this.first.has(key) ? this.first : this.last;
    const known = among.get(key);
    if (known === undefined) return;
    known.times -= 1;
    if (known.times > 0) return;
    among.delete(key);
    this.counts = { ...this.counts, [kind]: this.counts[kind] - 1 };
  }
}

export class Problems {
  readonly #meant: (url: string, why: string) => string;
  /** `meant`: what the browser says of a request that came to nothing, as it is to be told. */
  constructor(meant: (url: string, why: string) => string = (_url, why) => why) {
    this.#meant = meant;
  }
  #now = new Kept();
  /** Since the page began to load anew: what the browser tells again of a page it kept, before that page is there. */
  #next: Kept | undefined;
  /** Exceptions that may still be handled, by the frame's session and their number there. */
  readonly #open = new Map<string, string>();
  /** The request the document itself came with. */
  #loader: string | undefined;

  heard(session: string, method: string, params: Params): void {
    switch (method) {
      case 'Runtime.consoleAPICalled': {
        const { type, args, stackTrace } = params as { type: string; args: readonly Value[]; stackTrace?: Stack };
        const kind = type === 'error' || type === 'assert' ? 'error' : type === 'warning' ? 'warning' : undefined;
        if (kind === undefined) return;
        const words = written(args);
        return this.#add(kind, told(type === 'assert' ? `Assertion failed${words === '' || words === 'console.assert' ? '' : `: ${words}`}` : words, topOf(stackTrace)));
      }
      case 'Runtime.exceptionThrown': {
        const { exceptionId, text, exception, url, lineNumber, columnNumber, stackTrace } = (params as { exceptionDetails: { exceptionId: number; text: string; exception?: Value; url?: string; lineNumber: number; columnNumber: number; stackTrace?: Stack } }).exceptionDetails;
        const said = told(exception === undefined ? text : shown(exception), topOf(stackTrace) ?? placeOf(url, lineNumber, columnNumber));
        this.#open.set(`${session} ${String(exceptionId)}`, said);
        if (this.#open.size > 200) this.#open.delete(this.#open.keys().next().value!);
        return this.#add('uncaught', said);
      }
      case 'Runtime.exceptionRevoked': {
        const id = `${session} ${String(params['exceptionId'])}`;
        const said = this.#open.get(id);
        this.#open.delete(id);
        if (said === undefined) return;
        this.#now.back('uncaught', said);
        this.#next?.back('uncaught', said);
        return;
      }
      case 'Log.entryAdded': {
        const { source, level, text, url, lineNumber, networkRequestId } = (params as { entry: { source: string; level: string; text: string; url?: string; lineNumber?: number; networkRequestId?: string } }).entry;
        const lost = source === 'network' && url !== undefined ? /^Failed to load resource: (?:the server responded with a status of (\d+) \((.*)\)|(.*))$/s.exec(text) : null;
        if (lost !== null) {
          // Asked for by the browser itself, not by the page.
          if (/^https?:\/\/[^/]+\/favicon\.ico$/.test(url!)) return;
          const why = lost[1] === undefined ? this.#meant(url!, lost[3]!) : `${lost[1]} ${lost[2]!}`.trim();
          return this.lost(url!, why, networkRequestId !== undefined && networkRequestId === this.#loader);
        }
        if (level === 'error' || level === 'warning') this.#add(level, told(text, placeOf(url, lineNumber)));
        return;
      }
      default:
    }
  }

  /** A request that failed; `own`: the page's document itself, whose status is said with its address. */
  lost(url: string, why: string, own = false): void {
    this.#add('request', `(${cut(why, ADDRESS)}): ${addressOf(url)}${own ? ' (the page itself)' : ''}`, !own);
  }

  #add(kind: Kind, text: string, counted = true): void {
    this.#now.add(kind, text, counted);
    this.#next?.add(kind, text, counted);
  }

  /** The page begins to load: what is there stays until another document stands in its place. */
  starts(): void {
    this.#next = new Kept();
  }

  /** Another document stands there; `back`: one the browser had kept, of which it told everything again just before. */
  came(back: boolean, loader: string): void {
    this.#now = back && this.#next !== undefined ? this.#next : new Kept();
    this.#next = undefined;
    this.#loader = loader;
  }

  /** How many different ones there are, by kind; `seen`: only those since then. */
  since(seen: Seen | undefined): Counts {
    const { counts } = this.#now;
    if (seen?.of !== this.#now) return counts;
    return Object.fromEntries(KINDS.map(([kind]) => [kind, Math.max(0, counts[kind] - seen.counts[kind])])) as Record<Kind, number>;
  }

  /** What there is now, to ask later what is new since. */
  get seen(): Seen {
    return { of: this.#now, counts: this.#now.counts };
  }

  /** Every one as text, in the order they first came. */
  read(): string {
    const lines = (kept: ReadonlyMap<string, Problem>): string[] =>
      [...kept.values()].map(({ kind, text, times }) => `${LABEL[kind]}${times === 1 ? '' : ` (×${String(times)})`}${kind === 'request' ? ' ' : ': '}${text}`);
    const { first, last, between } = this.#now;
    return [...lines(first), ...(between === 0 ? [] : [`[… ${String(between)} more in between]`]), ...lines(last)].join('\n');
  }
}

export interface Seen {
  readonly of: unknown;
  readonly counts: Counts;
}

/** `1 uncaught exception, 2 failed requests`; empty when there is none. */
export const countsSaid = (counts: Counts): string =>
  KINDS.flatMap(([kind, name]) => (counts[kind] === 0 ? [] : [`${String(counts[kind])} ${name}${counts[kind] === 1 ? '' : 's'}`])).join(', ');
