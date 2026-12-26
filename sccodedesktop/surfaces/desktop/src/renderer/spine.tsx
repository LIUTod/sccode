/**
 * The directory of a session, in the empty room left of the conversation: a square for each turn, with its words where
 * the room is wide enough for them. The turn being read is the dark one, and pressing one goes to it. It takes no room
 * of its own: how much is free beside the conversation decides what is shown (`styles/spine.css`), and the conversation
 * stands where it stood; the room beside and under the rows is the conversation's, for the wheel and for a press. Only the rows in
 * view are drawn, again only when a turn begins or ends or another is read, not with the words of an answer; and
 * nothing here runs while nothing is scrolled or pointed at.
 */

import type { TurnView } from '@sccode/session/transcript';
import { memo, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject, type WheelEvent } from 'react';

import { clock } from './clock.ts';
import { t } from './i18n.ts';
import { reducedMotion } from './motion.ts';
import { goneTo } from './place.ts';
import { beginsIn, factsOf, lineAt, restsAt, sameBegins, sameRows, spineRows, turnAt, turnsShown, type Begin, type Rests, type SpineRow } from './spinerows.ts';
import { transcriptOf } from './steady.ts';
import { actions, useStore, type Place, type SessionState } from './store.ts';
import { Windowed, type WindowedHandle } from './windowed.tsx';
import type { Rows } from './windowing.ts';

/** With fewer turns, the last ones are a turn of the wheel away. */
const LEAST = 4;
/** Said on the conversation's box when rows of it have been measured. */
export const MEASURED = 'rows-measured';
/** While the conversation is scrolled, the turn being read is told no more often than this: each time the list may move on, which costs the frame about as much as the conversation itself. Dragged along, a view and more at a time, nothing is read: seldom, until it rests. */
const TELLS_MS = 100;
const FLIES_MS = 600;
/** Turns of the wheel closer to each other than this are one: what it began to scroll, it goes on with. */
const ONE_TURN_MS = 150;
/** So far apart and by so much: a wheel with notches, whose steps glide; a touchpad's are many and small. */
const NOTCH_MS = 40;
const NOTCH = 40;

interface SpineProps {
  readonly session: string;
  readonly lines: SessionState['lines'];
  /** The conversation's rows, each turn's first saying which it begins, and where they stand. */
  readonly entries: readonly { readonly key: string; readonly turn?: number | undefined }[];
  readonly rows: Rows;
  readonly chat: RefObject<HTMLElement | null>;
}
interface TurnsProps {
  readonly session: string;
  readonly items: readonly SpineRow[];
  readonly turns: RefObject<readonly TurnView[]>;
  readonly begins: readonly Begin[];
  readonly rows: RefObject<Rows>;
  readonly chat: RefObject<HTMLElement | null>;
}

/** The one there was, while the new one says the same. */
function useSame<T>(now: T, same: (was: T, now: T) => boolean): T {
  const had = useRef(now);
  if (had.current !== now && !same(had.current, now)) had.current = now;
  return had.current;
}

/** The turn being read, followed as the conversation is scrolled. */
function useReadNow({ session, begins, rows, chat }: Pick<TurnsProps, 'session' | 'begins' | 'rows' | 'chat'>): number | undefined {
  const [here, setHere] = useState<number | undefined>(undefined);
  /** Gone to, from here or from anywhere (`place.ts`), and where it came to rest. */
  const asked = useRef<{ readonly place: Place; readonly rests?: Rests } | undefined>(undefined);
  const place = useStore((state) => (state.place?.session === session ? state.place : undefined));
  useLayoutEffect(() => {
    if (place === undefined || goneTo(place)) return;
    asked.current = { place };
    // What came before any turn has no row here: where that is read from is worked out as it comes into view.
    if (begins.some((one) => one.turn === place.turn)) setHere(place.turn);
  }, [place]);
  useLayoutEffect(() => {
    const box = chat.current;
    if (box === null) return;
    let [told, before, due]: [number, number, number | undefined] = [-Infinity, box.scrollTop, undefined];
    const look = (event?: Event): void => {
      const now = performance.now();
      const { scrollTop: top, clientHeight: view, scrollHeight: tall } = box;
      const flies = Math.abs(top - before) > view;
      before = top;
      window.clearTimeout(due);
      const rest = told + (flies ? FLIES_MS : TELLS_MS) - now;
      if (event !== undefined && asked.current === undefined && rest > 0) {
        due = window.setTimeout(look, Math.min(rest, TELLS_MS));
        return;
      }
      told = now;
      const went = asked.current;
      const its = went === undefined ? undefined : begins.find((one) => one.turn === went.place.turn);
      if (went !== undefined && its !== undefined) {
        // On its way there.
        if (!goneTo(went.place)) return;
        const rests = restsAt(went.rests, { at: rows.current.topOf(its.row) - top, view, now, measured: event?.type === MEASURED });
        if (rests !== undefined) {
          asked.current = { place: went.place, rests };
          return setHere(went.place.turn);
        }
      }
      asked.current = undefined;
      setHere(turnAt(begins, Math.min(rows.current.begunBy(lineAt({ top, view, tall })), rows.current.count - 1)));
    };
    look();
    box.addEventListener('scroll', look, { passive: true });
    box.addEventListener(MEASURED, look);
    return () => {
      window.clearTimeout(due);
      box.removeEventListener('scroll', look);
      box.removeEventListener(MEASURED, look);
    };
  }, [begins, rows, chat]);
  return here;
}

/** The heights the style gives a row and a time for the width there is: 0 while there is no room for any. */
function useHeights(list: RefObject<HTMLElement | null>): { readonly turn: number; readonly when: number } {
  const [heights, setHeights] = useState({ turn: 0, when: 0 });
  useLayoutEffect(() => {
    const box = list.current;
    if (box === null) return;
    const read = (): void => {
      const style = getComputedStyle(box);
      const [turn, when] = [style.getPropertyValue('--spine-row'), style.getPropertyValue('--spine-when')].map((one) => (box.offsetWidth === 0 ? 0 : parseFloat(one) || 0)) as [number, number];
      setHeights((now) => (now.turn === turn && now.when === when ? now : { turn, when }));
    };
    read();
    const watcher = new ResizeObserver(read);
    watcher.observe(box);
    return () => watcher.disconnect();
  }, [list]);
  return heights;
}

/**
 * The wheel over a row is the list's, while there is more of it that way. Where there is not, it is the conversation's,
 * which lies beside the list and not around it: it is scrolled here, as the wheel would.
 */
function useWheel(list: RefObject<HTMLElement | null>, chat: RefObject<HTMLElement | null>): (event: WheelEvent) => void {
  const went = useRef({ at: -Infinity, down: false, on: false, to: 0 });
  return ({ deltaY, deltaMode, timeStamp: now, ctrlKey }) => {
    const [its, talk] = [list.current, chat.current];
    if (its === null || talk === null || deltaY === 0 || ctrlKey) return;
    // A system set to turn a page at a time says pages.
    const by = deltaY * (deltaMode === 2 ? talk.clientHeight : 1);
    const { at, down, on, to: before } = went.current;
    const goesOn = now - at < ONE_TURN_MS && down === by > 0;
    const passes = goesOn ? on : (by < 0 ? its.scrollTop : its.scrollHeight - its.clientHeight - its.scrollTop) < 1;
    const to = Math.min(talk.scrollHeight - talk.clientHeight, Math.max(0, (goesOn && on ? before : talk.scrollTop) + by));
    went.current = { at: now, down: by > 0, on: passes, to };
    if (passes) talk.scrollTo({ top: to, behavior: now - at > NOTCH_MS && Math.abs(by) >= NOTCH && !reducedMotion() ? 'smooth' : 'instant' });
  };
}

export function Spine({ session, lines, entries, rows, chat }: SpineProps) {
  const { turns } = transcriptOf(lines);
  /** As they are now, for what is asked of them later: a new one of these draws nothing. */
  const [latest, standing] = [useRef(turns), useRef(rows)];
  latest.current = turns;
  standing.current = rows;
  const begins = useSame(useMemo(() => beginsIn(entries), [entries]), sameBegins);
  const items = useSame(useMemo(() => spineRows(turnsShown(turns, begins)), [turns, begins]), sameRows);
  return begins.length < LEAST ? null : <Turns session={session} items={items} turns={latest} begins={begins} rows={standing} chat={chat} />;
}

const Turns = memo(function Turns({ session, items: every, turns, begins, rows, chat }: TurnsProps) {
  const list = useRef<HTMLElement>(null);
  const box = useRef<HTMLDivElement>(null);
  const windowed = useRef<WindowedHandle>(null);
  const heights = useHeights(list);
  const here = useReadNow({ session, begins, rows, chat });
  const wheel = useWheel(list, chat);
  /** Other heights are another list: where each row stands is worked out again. */
  const items = useMemo(() => (heights.turn === 0 ? [] : [...every]), [every, heights]);
  const at = items.findIndex((row) => row.kind === 'turn' && row.n === here);
  const [pointed, setPointed] = useState<{ readonly said: string; readonly facts: string; readonly y: number } | undefined>(undefined);

  // The one being read stays in view here too, but for a list the person is in.
  useLayoutEffect(() => {
    const scroller = list.current;
    if (scroller === null || at < 0 || scroller.matches(':hover')) return;
    const top = items.slice(0, at).reduce((sum, row) => sum + heights[row.kind], 0);
    if (top < scroller.scrollTop + 48 || top > scroller.scrollTop + scroller.clientHeight - 96) scroller.scrollTop = top - scroller.clientHeight / 2;
  }, [at, items]);

  const go = (row: SpineRow | undefined): void => {
    if (row?.kind === 'turn') void actions.openAt(session, row.n);
  };
  const along = (event: KeyboardEvent): void => {
    const by = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
    if (by === undefined) return;
    event.preventDefault();
    const [from, step] = Number.isFinite(by) ? [at + by, by] : by < 0 ? [0, 1] : [items.length - 1, -1];
    let next = from;
    while (items[next]?.kind === 'when') next += step;
    if (items[next] === undefined) return;
    go(items[next]);
    requestAnimationFrame(() => windowed.current?.show(next)?.querySelector('button')?.focus());
  };
  return (
    <div className="spine" ref={box}>
      <nav className="spine-list" ref={list} aria-label={t('本会话的各轮')} onKeyDown={along} onWheel={wheel} onScroll={() => setPointed(undefined)}>
        {items.length === 0 ? null : (
          <Windowed items={items} height={(row) => heights[row.kind]} keep={at} handle={windowed}>
            {(row) =>
              row.kind === 'when' ? (
                <time className="spine-when" dateTime={row.at}>{clock(row.at)}</time>
              ) : (
                <button
                  type="button"
                  className={`spine-row ${row.came}`}
                  data-turn={row.n}
                  aria-current={row.n === here || undefined}
                  // What it came to once it is over: until then it is drawn again only as its square changes.
                  aria-label={row.turn.state === 'running' ? row.said : `${row.said}\n${factsOf(row.turn)}`}
                  tabIndex={row.n === here ? 0 : -1}
                  onClick={() => go(row)}
                  onPointerEnter={(event) => {
                    const [its, all] = [event.currentTarget.getBoundingClientRect(), box.current!.getBoundingClientRect()];
                    setPointed({ said: row.said, facts: factsOf(turns.current.find((one) => one.n === row.n) ?? row.turn), y: its.top + its.height / 2 - all.top });
                  }}
                  onPointerLeave={() => setPointed(undefined)}
                >
                  <i />
                  <span>{row.said}</span>
                </button>
              )
            }
          </Windowed>
        )}
      </nav>
      {pointed === undefined ? null : (
        <div className="spine-tip" style={{ '--y': `${String(pointed.y)}px` } as CSSProperties} aria-hidden="true">
          <b>{pointed.said}</b>
          <span>{pointed.facts}</span>
        </div>
      )}
    </div>
  );
});
