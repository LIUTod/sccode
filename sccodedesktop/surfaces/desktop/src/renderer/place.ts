/**
 * Opening a session at one of its turns (`actions.openAt`): from a search result, a note's source, a row of the
 * workbench. The conversation draws the rows around that turn, brings its beginning under the tools, and marks
 * the words looked for, if any, until the person does something else. It is gone to once: a tab in front again is where
 * it was left. The marks are the browser's own highlights: the page's elements stay as they are.
 */

import { useLayoutEffect, useState, type RefObject } from 'react';

import type { Place } from './store.ts';
import type { Span } from './windowing.ts';

/**
 * Which entry to bring into view: where turn `turn` begins, or, when it is not shown (it was undone), where the last
 * turn before it begins; undefined when there is none.
 */
export function entryOfTurn(entries: readonly { readonly turn?: number | undefined }[], turn: number): number | undefined {
  let found: { at: number; turn: number } | undefined;
  for (const [at, entry] of entries.entries()) {
    if (entry.turn === undefined || entry.turn > turn) continue;
    if (found === undefined || entry.turn > found.turn) found = { at, turn: entry.turn };
  }
  return found?.at;
}

/** Where each of `words` is in `text`, whatever its case: `[from, to)`, in order, none over another. */
export function occurrences(text: string, words: readonly string[]): [number, number][] {
  const lower = text.toLowerCase();
  // A character whose lower case is longer would move every place after it: matched as written then.
  const inside = lower.length === text.length ? lower : text;
  const found: [number, number][] = [];
  for (const word of new Set(words.map((one) => (inside === text ? one : one.toLowerCase())))) {
    if (word === '') continue;
    for (let at = inside.indexOf(word); at >= 0; at = inside.indexOf(word, at + word.length)) found.push([at, at + word.length]);
  }
  found.sort((a, b) => a[0] - b[0] || b[1] - a[1]);
  let end = 0;
  return found.filter(([from, to]) => {
    if (from < end) return false;
    end = to;
    return true;
  });
}

/** The first entry of the turn that begins at `at` that says one of `words`; undefined when none does. */
export function entrySaying(entries: Setup['entries'], at: number, words: readonly string[]): number | undefined {
  for (let n = at; n < entries.length && (n === at || entries[n]!.turn === undefined); n += 1) if (occurrences(entries[n]!.find?.() ?? '', words).length > 0) return n;
  return undefined;
}

/** The highlight the words found carry (`::highlight(found)`, sessions.css). */
const NAME = 'found';

/** The most places marked: enough for a long turn. */
const MOST = 400;

function mark(within: readonly Element[], words: readonly string[]): Range | undefined {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return undefined;
  const ranges: Range[] = [];
  for (const element of within) {
    const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node !== null && ranges.length < MOST; node = walker.nextNode()) {
      for (const [from, to] of occurrences(node.nodeValue ?? '', words)) {
        const range = document.createRange();
        range.setStart(node, from);
        range.setEnd(node, to);
        ranges.push(range);
      }
    }
  }
  if (ranges.length === 0) CSS.highlights.delete(NAME);
  else CSS.highlights.set(NAME, new Highlight(...ranges));
  return ranges[0];
}

export const unmark = (): void => {
  if (typeof CSS !== 'undefined' && 'highlights' in CSS) CSS.highlights.delete(NAME);
};

interface Setup {
  readonly place: Place | undefined;
  readonly chat: RefObject<HTMLElement | null>;
  /** Every entry of the conversation, each turn's first saying which it begins. */
  readonly entries: readonly { readonly key: string; readonly turn?: number | undefined; /** Its words, asked for only when some are looked for. */ readonly find?: (() => string) | undefined; /** Opens what in it is closed over the words for which `says` holds; whether anything was. */ readonly open?: ((says: (text: string) => boolean) => boolean) | undefined }[];
  /** The rows drawn now; the one wanted is asked for when it is not among them. */
  readonly drawn: Span;
  readonly draw: (at: number) => void;
  /** Where the view is now: at the conversation's end (it goes on following it) or somewhere before. */
  readonly arrived: (atEnd: boolean) => void;
}

/** The last asking that was gone to: not the conversation's own, which is drawn anew each time its tab is in front again. */
let gone = 0;
export const goneTo = ({ asked }: Place): boolean => asked <= gone;

/** Brings the turn asked for into view, once for each asking. */
export function usePlace({ place, chat, entries, drawn, draw, arrived }: Setup): void {
  const [opened, setOpened] = useState(0);
  useLayoutEffect(() => {
    if (place === undefined || goneTo(place) || entries.length === 0) return;
    // Before any turn: a conversation brought in, which the session begins with.
    const at = place.turn === 0 ? 0 : entryOfTurn(entries, place.turn);
    if (at === undefined) {
      gone = place.asked;
      return;
    }
    // The words may stand far down in the turn, in rows not drawn with its beginning.
    const wanted = (place.words === undefined ? undefined : entrySaying(entries, at, place.words)) ?? at;
    if (wanted < drawn.from || wanted >= drawn.to) return draw(wanted);
    const box = chat.current;
    const rows = box === null ? [] : [...box.querySelectorAll<HTMLElement>('[data-entry]')];
    const rowOf = (n: number): HTMLElement | undefined => rows.find((one) => one.dataset['entry'] === entries[n]!.key);
    const row = rowOf(at) ?? rowOf(wanted);
    if (box === null || row === undefined) return;
    const { words } = place;
    if (words !== undefined && entries[wanted]!.open?.((text) => occurrences(text, words).length > 0) === true) return setOpened((n) => n + 1);
    // What was opened for them is as tall as it will be at once.
    if (opened > 0) for (const one of rowOf(wanted)?.getAnimations({ subtree: true }) ?? []) if (one.playState === 'running') one.finish();
    gone = place.asked;
    const from = rows.indexOf(row);
    let to = rows.findIndex((one, index) => index > from && one.dataset['turn'] !== undefined);
    if (to < 0) to = rows.length;
    const first = place.words === undefined || place.words.length === 0 ? undefined : mark(rows.slice(from, to), place.words);
    const top = box.getBoundingClientRect().top;
    const room = parseFloat(getComputedStyle(box).getPropertyValue('--tools-h')) + 14;
    let scroll = box.scrollTop + row.getBoundingClientRect().top - top - room;
    // The words are further down than the page shows: they come first, a third of the way down.
    if (first !== undefined) {
      const seen = first.getBoundingClientRect();
      if (seen.top - row.getBoundingClientRect().top > box.clientHeight * 0.5) scroll = box.scrollTop + seen.top - top - box.clientHeight / 3;
    }
    box.scrollTo({ top: scroll, behavior: 'instant' });
    arrived(box.scrollHeight - box.scrollTop - box.clientHeight < 4);
    row.classList.remove('arrived');
    void row.offsetWidth;
    row.classList.add('arrived');
  }, [place, entries, drawn.from, drawn.to, opened]);

  // The marks go when the person does something else: types, or presses anywhere.
  useLayoutEffect(() => {
    if (place?.words === undefined) return;
    const timer = window.setTimeout(() => {
      window.addEventListener('pointerdown', unmark, { once: true });
      window.addEventListener('keydown', unmark, { once: true });
    }, 400);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', unmark);
      window.removeEventListener('keydown', unmark);
      unmark();
    };
  }, [place]);
}
