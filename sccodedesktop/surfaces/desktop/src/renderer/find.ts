/**
 * Finding words in the conversation shown: the rules. What is on screen is counted where it is drawn;
 * what is not drawn yet (a long session draws its end first), from its words with the marks of Markdown taken off, so
 * the count hardly changes when it is. `findbar.tsx` draws the bar and the marks.
 */

/** An answer's words as they are drawn, from its Markdown: near enough to count in, not to show. */
export function plainOf(markdown: string): string {
  return markdown
    .split(/(```[\s\S]*?(?:```|$))/)
    .map((part, n) =>
      n % 2 === 1
        ? part.replace(/^```[^\n]*\n?/, '').replace(/```$/, '')
        : part
            .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
            .replace(/^\s{0,3}(?:#{1,6}\s+|>\s?)+/gm, '')
            .replace(/^(\s*)(?:[-*+]|\d+[.)])\s+(?:\[[ xX]\]\s+)?/gm, '$1')
            .replace(/(\*\*|__|~~|`)/g, '')
            .replace(/(^|[^\w*])\*(\S(?:[^*\n]*\S)?)\*/g, '$1$2'),
    )
    .join('');
}

/** What a closed part of an entry holds, by the button that opens it, or by what that button stands in: a hit there is gone to by opening that part alone. */
export const heldIn = new WeakMap<Element, () => string>();
/** For the `ref` of that element, while the part is closed. */
export const holding =
  (words: () => string) =>
  (part: Element | null): (() => void) | undefined => {
    if (part === null) return undefined;
    heldIn.set(part, words);
    return () => void heldIn.delete(part);
  };

/** A closed part among the hits of its entry: so many before it, in it by its words, and after it. */
export interface Part {
  readonly before: number;
  readonly held: number;
  readonly after: number;
}
/**
 * Opened, a part may show more of the words than it said, or fewer: which hit of the entry, now that it has `of`, the
 * `n`-th is, counted from the part's end when it was come to from there. Undefined: none is seen in it.
 */
export function inOpened({ before, held, after }: Part, n: number, of: number, back: boolean): number | undefined {
  const its = of - before - after;
  return its <= 0 ? undefined : Math.max(before, Math.min(back ? n + its - held : n, before + its - 1));
}

/** An entry of the conversation, and what is found in it, asked for only while looking: its words, in Markdown for an answer. */
export interface Findable {
  readonly key: string;
  readonly kind: string;
  readonly find?: (() => string) | undefined;
}

interface Counted {
  readonly find: Findable['find'];
  /** Its words as they are looked in, and whether whatever their case: `occurrences` (place.ts) finds the same. */
  readonly inside: string;
  readonly anyCase: boolean;
  readonly query: string;
  readonly n: number;
}

/**
 * How often words are in each entry, asked again with every key typed: an entry says what it holds, and has it made
 * ready to be looked in, once (over a long session that takes longer than a key may), and one in which the beginning
 * was not found is not looked through for the rest.
 */
export function counting(): Counting {
  const known = new Map<string, Counted>();
  /** What an entry holds, as it was last made ready; nothing counted in it yet: any words may be. */
  const holding = ({ key, kind, find }: Findable, says: () => string): Counted => {
    const had = known.get(key);
    if (had !== undefined && had.find === find) return had;
    const fresh = { find, ...lookedIn(kind === 'agent' ? plainOf(says()) : says()), query: '', n: Infinity };
    known.set(key, fresh);
    return fresh;
  };
  const count = (entry: Findable, query: string): number => {
    const { key, find } = entry;
    if (query === '' || find === undefined) return 0;
    const had = holding(entry, find);
    if (had.query === query || (had.n === 0 && query.startsWith(had.query))) return had.n;
    const { inside, anyCase } = had;
    const word = anyCase ? query.toLowerCase() : query;
    let n = 0;
    for (let at = inside.indexOf(word); at >= 0; at = inside.indexOf(word, at + word.length)) n += 1;
    known.set(key, { find, inside, anyCase, query, n });
    return n;
  };
  return Object.assign(count, {
    ready(entries: readonly Findable[], from: number, more: () => boolean): number {
      let at = from;
      for (; at < entries.length && more(); at += 1) if (entries[at]!.find !== undefined) holding(entries[at]!, entries[at]!.find!);
      return at;
    },
  });
}

export interface Counting {
  (entry: Findable, query: string): number;
  /** Makes entries ready from the `from`-th on, as long as there is time for `more`; where it stopped. */
  ready(entries: readonly Findable[], from: number, more: () => boolean): number;
}

function lookedIn(said: string): Pick<Counted, 'inside' | 'anyCase'> {
  const lower = said.toLowerCase();
  // A character whose lower case is longer would move every place after it: matched as written then.
  return lower.length === said.length ? { inside: lower, anyCase: true } : { inside: said, anyCase: false };
}

/** The hit after or before, going round at the ends. */
export const moved = (at: number, by: number, of: number): number => (of === 0 ? 0 : (((at + by) % of) + of) % of);

/** Which hit to begin at: the last one above `end` (the lower edge of what is on screen), or the first of all. */
export const nearestHit = (tops: readonly number[], end: number): number => Math.max(0, tops.findLastIndex((top) => top < end));
