/**
 * Finding words in the conversation shown: a bar at its upper right, the count, the next and the one
 * before; every hit marked, the one it is at more strongly. The marks are the browser's own highlights, so the page's
 * elements stay as they are. An entry not drawn yet is counted from its words and drawn when gone to; a folded one that
 * holds a hit is opened then. Only while the bar is open is the page watched, and only what changed is read again.
 */

import { useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';

import { counting, heldIn, moved, nearestHit, type Findable } from './find.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { live } from './live.ts';
import { focusInput } from './inputs.ts';
import { occurrences } from './place.ts';
import { useStore } from './store.ts';
import type { Span } from './windowing.ts';

/** By session: whether the bar is open, and the words last looked for in it. */
const bars = live<{ readonly open: Readonly<Record<string, boolean | undefined>>; readonly words: string; readonly asked: number }>({ open: {}, words: '', asked: 0 });
export const openFind = (session: string, words?: string): void => bars.set((now) => ({ open: { ...now.open, [session]: true }, words: words === undefined || words === '' ? now.words : words, asked: now.asked + 1 }));
export function closeFind(session: string): boolean {
  if (bars.get().open[session] !== true) return false;
  bars.set((now) => ({ open: { ...now.open, [session]: false } }));
  return true;
}

/** The value, at most this often: words streaming in do not have the whole conversation counted again for each. */
function useSettled<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  const latest = useRef(value);
  latest.current = value;
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    timer.current ??= window.setTimeout(() => {
      timer.current = undefined;
      setSettled(latest.current);
    }, ms);
  }, [value, ms]);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return settled;
}

/** What is read of an entry on screen. */
interface Read {
  readonly ranges: readonly Range[];
  /** Something in it is folded: it may hold more than is seen. */
  readonly folded: boolean;
}
/** What opens the first part of an entry that is folded and may hold `query`: a stretch of work, a step with steps of its own, a long piece of code. */
const opener = (row: Element, query: string): HTMLButtonElement | undefined =>
  [...row.querySelectorAll<HTMLButtonElement>('.stretch-line[data-more][aria-expanded="false"], .step-line[data-more][aria-expanded="false"], .brought-tool[data-more][aria-expanded="false"], .codeblock.folded .unfold button')].find((one) => {
    const words = heldIn.get(one)?.();
    return words === undefined || occurrences(words, [query]).length > 0;
  });
/** What unfolds a long message the place is in, while it shows its beginning only. */
const unfolder = (place: Range): HTMLButtonElement | null => place.startContainer.parentElement?.closest('.said-words.folded')?.parentElement?.querySelector<HTMLButtonElement>('.unfold-words') ?? null;

interface Setup {
  readonly session: string;
  readonly chat: RefObject<HTMLElement | null>;
  readonly entries: readonly Findable[];
  /** The rows drawn now; the one a hit is in is asked for when it is not among them. */
  readonly drawn: Span;
  readonly draw: (at: number) => void;
  /** The view stops following the end: the person is somewhere else in it now. */
  readonly leaveEnd: () => void;
}

const ALL = 'find';
const NOW = 'find-now';
/** The most places marked at once. */
const MOST = 2000;
const canMark = (): boolean => typeof CSS !== 'undefined' && 'highlights' in CSS;

function rangesIn(element: Element, query: string): Range[] {
  const ranges: Range[] = [];
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, (node) => (node.parentElement?.closest('.acts, .selbar, .code-head, .unfold') === null ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT));
  for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
    for (const [from, to] of occurrences(node.nodeValue ?? '', [query])) {
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      ranges.push(range);
    }
  }
  return ranges;
}

function FindIn({ session, chat, entries: now, drawn, draw, leaveEnd }: Setup) {
  const entries = useSettled(now, 250);
  const asked = bars.use((now) => now.asked);
  const [query, setQuery] = useState(() => bars.get().words);
  /** The hit it is at: which entry, and which one in it. */
  const [at, setAt] = useState<{ readonly key: string; readonly n: number } | undefined>();
  const [seen, setSeen] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const ranges = useRef(new Map<string, Read>());
  const [countIn] = useState(() => counting());
  /** A hit gone to whose entry is to be drawn, or opened, first. */
  const going = useRef<{ readonly key: string; readonly n: number } | undefined>(undefined);

  useEffect(() => {
    setQuery(bars.get().words);
    input.current?.focus();
    input.current?.select();
  }, [asked]);
  useEffect(() => void bars.set({ words: query }), [query]);

  // The key typed is on screen first; what it finds comes after it.
  const wanted = useDeferredValue(query.trim());
  // What each entry holds by its words, drawn or not: counted once for each entry and query.
  const held = useMemo(() => {
    const found = new Map<string, number>();
    if (wanted === '') return found;
    for (const entry of entries) {
      const n = countIn(entry, wanted);
      if (n > 0) found.set(entry.key, n);
    }
    return found;
  }, [entries, wanted]);

  // Made ready while the person has yet to type: over a long session that is more than one key's time.
  useEffect(() => {
    let at = 0;
    const go = (time: IdleDeadline): void => {
      at = countIn.ready(entries, at, () => time.timeRemaining() > 1);
      if (at < entries.length) waiting = requestIdleCallback(go);
    };
    let waiting = requestIdleCallback(go);
    return () => cancelIdleCallback(waiting);
  }, [entries]);

  // The entries on screen are read where they are drawn; afterwards only those that change.
  useLayoutEffect(() => {
    const box = chat.current;
    if (box === null) return;
    const known = ranges.current;
    known.clear();
    const read = (row: HTMLElement): void => {
      const key = row.dataset['entry']!;
      if (wanted === '') known.delete(key);
      else known.set(key, { ranges: rangesIn(row, wanted), folded: opener(row, wanted) !== undefined });
    };
    for (const row of box.querySelectorAll<HTMLElement>('[data-entry]')) read(row);
    setSeen((n) => n + 1);
    if (wanted === '') return;
    let changed = new Set<HTMLElement>();
    let timer: number | undefined;
    const watcher = new MutationObserver((records) => {
      for (const record of records) {
        const row = (record.target instanceof Element ? record.target : record.target.parentElement)?.closest<HTMLElement>('[data-entry]');
        if (row !== null && row !== undefined) changed.add(row);
        for (const node of record.addedNodes) if (node instanceof HTMLElement && node.dataset['entry'] !== undefined) changed.add(node);
        for (const node of record.removedNodes) if (node instanceof HTMLElement && node.dataset['entry'] !== undefined) known.delete(node.dataset['entry']);
      }
      timer ??= window.setTimeout(() => {
        timer = undefined;
        for (const row of changed) if (row.isConnected) read(row);
        changed = new Set();
        setSeen((n) => n + 1);
      }, 60);
    });
    watcher.observe(box, { subtree: true, childList: true, characterData: true });
    return () => {
      window.clearTimeout(timer);
      watcher.disconnect();
    };
  }, [chat, wanted]);

  // Every hit, in the order of the conversation: as seen where it is drawn whole, else by the entry's words too.
  const hits = useMemo(
    () =>
      entries.flatMap((entry) => {
        const read = ranges.current.get(entry.key);
        const its = held.get(entry.key) ?? 0;
        return Array.from({ length: read === undefined ? its : read.folded ? Math.max(read.ranges.length, its) : read.ranges.length }, (_, n) => ({ key: entry.key, n }));
      }),
    [entries, held, seen],
  );
  const index = at === undefined ? -1 : hits.findIndex((hit) => hit.key === at.key && hit.n === at.n);
  const place = index >= 0 ? index : at === undefined ? -1 : hits.findIndex((hit) => hit.key === at.key);

  const goTo = (hit: { readonly key: string; readonly n: number } | undefined): void => {
    setAt(hit);
    going.current = hit;
    if (hit === undefined) return;
    leaveEnd();
    const at = now.findIndex((entry) => entry.key === hit.key);
    if (at >= 0 && (at < drawn.from || at >= drawn.to)) draw(at);
    else setSeen((n) => n + 1);
  };

  // The first hit for new words: the one nearest to what is being read.
  useLayoutEffect(() => {
    const box = chat.current;
    if (wanted === '' || box === null) return setAt(undefined);
    const end = box.getBoundingClientRect().bottom;
    const all = entries.flatMap((entry) => (ranges.current.get(entry.key)?.ranges ?? []).map((range, n) => ({ key: entry.key, n, top: range.getBoundingClientRect().top })));
    const first = all[nearestHit(all.map((one) => one.top), end - box.clientHeight * 0.3)] ?? [...held.keys()].map((key) => ({ key, n: 0 })).at(-1);
    goTo(first === undefined ? undefined : { key: first.key, n: first.n });
  }, [wanted]);

  // Goes to a hit once its entry is drawn, opening what is folded over it; marks them all.
  useLayoutEffect(() => {
    const box = chat.current;
    const hit = going.current;
    if (box !== null && hit !== undefined) {
      const row = [...box.querySelectorAll<HTMLElement>('[data-entry]')].find((one) => one.dataset['entry'] === hit.key);
      const range = ranges.current.get(hit.key)?.ranges[hit.n];
      const folded = range === undefined ? null : unfolder(range);
      if (folded !== null) folded.click();
      else if (range !== undefined) {
        going.current = undefined;
        const view = box.getBoundingClientRect();
        const { top, bottom } = range.getBoundingClientRect();
        const style = getComputedStyle(box);
        const roof = view.top + (parseFloat(style.getPropertyValue('--tools-h')) || 0) + 56;
        const floor = view.bottom - (parseFloat(style.getPropertyValue('--composer-h')) || 0) - (parseFloat(style.getPropertyValue('--over-h')) || 0) - 24;
        if (top < roof || bottom > floor) box.scrollTo({ top: box.scrollTop + top - roof - (floor - roof) / 3, behavior: 'instant' });
      } else if (row !== undefined) {
        // It is in this entry, and not on screen: a stretch of work closed, or a long piece of code folded.
        const closed = opener(row, wanted);
        if (closed === undefined) going.current = undefined;
        else closed.click();
      }
    }
    if (!canMark()) return;
    const here = at === undefined ? undefined : ranges.current.get(at.key)?.ranges[at.n];
    const all = [...ranges.current.values()].flatMap((read) => read.ranges).slice(0, MOST);
    CSS.highlights.set(ALL, new Highlight(...all));
    if (here === undefined) CSS.highlights.delete(NOW);
    else {
      const mark = new Highlight(here);
      mark.priority = 1;
      CSS.highlights.set(NOW, mark);
    }
  }, [at, seen, chat]);
  useEffect(
    () => () => {
      if (!canMark()) return;
      CSS.highlights.delete(ALL);
      CSS.highlights.delete(NOW);
    },
    [],
  );

  const step = (by: number): void => goTo(hits[place < 0 ? (by > 0 ? 0 : hits.length - 1) : moved(place, by, hits.length)]);
  // Where the small window sits in the same corner, the bar goes to the other one.
  const covered = useStore((state) => state.panels[session] !== undefined && state.corner === 'tr');
  return (
    <div
      className={`findbar${covered ? ' left' : ''}`}
      role="search"
      aria-label={t('查找本会话')}
      onKeyDown={(event) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key === 'Escape') {
          event.stopPropagation();
          event.preventDefault();
          closeFind(session);
          focusInput();
        } else if (event.target === input.current && (event.key === 'Enter' || event.key === 'ArrowDown' || event.key === 'ArrowUp')) {
          event.preventDefault();
          step(event.key === 'ArrowUp' || (event.key === 'Enter' && event.shiftKey) ? -1 : 1);
        }
      }}
    >
      <Icon name="search" />
      <input ref={input} type="text" value={query} aria-label={t('查找本会话')} placeholder={t('查找本会话')} spellCheck={false} onChange={(event) => setQuery(event.target.value)} />
      <span className="cnt" role="status">
        {wanted === '' ? '' : hits.length === 0 ? t('无结果') : `${String(place + 1)}/${String(hits.length)}`}
      </span>
      <button type="button" className="icon" aria-label={t('上一处')} title={t('上一处（Shift+Enter）')} disabled={hits.length === 0} onClick={() => step(-1)}>
        <Icon name="up" />
      </button>
      <button type="button" className="icon" aria-label={t('下一处')} title={t('下一处（Enter）')} disabled={hits.length === 0} onClick={() => step(1)}>
        <Icon name="down" />
      </button>
      <button type="button" className="icon" aria-label={t('关闭（Esc）')} title={t('关闭（Esc）')} onClick={() => closeFind(session)}>
        <Icon name="x" />
      </button>
    </div>
  );
}

export function FindBar(setup: Setup) {
  const open = bars.use((now) => now.open[setup.session] === true);
  return open ? <FindIn {...setup} /> : null;
}
