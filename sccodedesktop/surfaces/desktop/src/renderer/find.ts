/**
 * Finding words in the conversation shown: the rules. What is on screen is counted where it is drawn; what is not drawn
 * yet (a long session draws its end first), or closed, from its words as they will be drawn (`drawnwords.ts`), so the
 * count is the same once it is. `findbar.tsx` draws the bar and the marks.
 */

import { drawnWords } from './drawnwords.ts';

/** What a closed part of an entry holds, by the button that opens it, or by what that button stands in: a hit there is gone to by opening that part alone. */
export const heldIn = new WeakMap<Element, () => string>();
/** The words a drawing is of (a formula, a diagram, a picture), by its element: it is found by them, whatever letters it shows. */
export const drawnOf = new WeakMap<Element, () => string>();
const saidOf =
  (kept: WeakMap<Element, () => string>) =>
  (words: () => string) =>
  (one: Element | null): (() => void) | undefined => {
    if (one === null) return undefined;
    kept.set(one, words);
    return () => void kept.delete(one);
  };
/** For the `ref` of a closed part, while it is. */
export const holding = saidOf(heldIn);
/** For the `ref` of a drawing. */
export const drawing = saidOf(drawnOf);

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

/** The words an entry is found by: those of an answer as they are drawn. */
export const wordsOf = ({ kind, find }: Pick<Findable, 'kind' | 'find'>): string => (find === undefined ? '' : kind === 'agent' ? drawnWords(find()) : find());

interface Counted {
  readonly find: Findable['find'];
  /** Its words as they are looked in, and whether whatever their case: `occurrences` (occurrences.ts) finds the same. */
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
  const holding = (entry: Findable): Counted => {
    const { key, find } = entry;
    const had = known.get(key);
    if (had !== undefined && had.find === find) return had;
    const fresh = { find, ...lookedIn(wordsOf(entry)), query: '', n: Infinity };
    known.set(key, fresh);
    return fresh;
  };
  const count = (entry: Findable, query: string): number => {
    const { key, find } = entry;
    if (query === '' || find === undefined) return 0;
    const had = holding(entry);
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
      for (; at < entries.length && more(); at += 1) if (entries[at]!.find !== undefined) holding(entries[at]!);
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
