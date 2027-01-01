/**
 * Opening a session at one of its turns (`actions.openAt`): from a search result, a note's source, a row of the
 * workbench. The conversation draws the rows around that turn, brings its beginning under the tools, and marks
 * the words looked for, if any, until the person does something else. It is gone to once: a tab in front again is where
 * it was left. The marks are the browser's own highlights: the page's elements stay as they are.
 */

import { useLayoutEffect, useState, type RefObject } from 'react';

import { wordsOf, type Findable } from './find.ts';
import { showWithin } from './follow.ts';
import { occurrences } from './occurrences.ts';
import { wordsOn } from './onpage.ts';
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

/** The first entry of the turn that begins at `at` that says one of `words`, as it is drawn or else as it is written (a link's address); undefined when none does. */
export function entrySaying(entries: Setup['entries'], at: number, words: readonly string[]): number | undefined {
  const next = entries.findIndex((entry, n) => n > at && entry.turn !== undefined);
  const its = entries.slice(at, next < 0 ? undefined : next);
  for (const said of [wordsOf, (entry: Setup['entries'][number]) => entry.find?.() ?? '']) {
    const n = its.findIndex((entry) => occurrences(said(entry), words).length > 0);
    if (n >= 0) return at + n;
  }
  return undefined;
}

/** The highlight the words found carry (`::highlight(found)`, sessions.css). */
const NAME = 'found';

/** The most places marked: enough for a long turn. */
const MOST = 400;

/** Marks the words in these rows; which of them to bring into view: one that stands whole, not the beginning a line shows of it. */
function mark(within: readonly Element[], words: readonly string[]): Range | undefined {
  if (typeof CSS === 'undefined' || !('highlights' in CSS)) return undefined;
  const ranges: Range[] = [];
  let first: Range | undefined;
  for (const row of within) {
    if (ranges.length >= MOST) break;
    const its = wordsOn(row, words);
    ranges.push(...its.ranges);
    first ??= its.places.find((one) => !(one instanceof Element)) as Range | undefined;
  }
  if (ranges.length === 0) CSS.highlights.delete(NAME);
  else CSS.highlights.set(NAME, new Highlight(...ranges.slice(0, MOST)));
  return first ?? ranges[0];
}

export const unmark = (): void => {
  if (typeof CSS !== 'undefined' && 'highlights' in CSS) CSS.highlights.delete(NAME);
};

interface Setup {
  readonly place: Place | undefined;
  readonly chat: RefObject<HTMLElement | null>;
  /** Every entry of the conversation, each turn's first saying which it begins. */
  readonly entries: readonly (Findable & { readonly turn?: number | undefined; /** Opens what in it is closed over the words for which `says` holds; whether anything was. */ readonly open?: ((says: (text: string) => boolean) => boolean) | undefined })[];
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
      showWithin(box, first);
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
