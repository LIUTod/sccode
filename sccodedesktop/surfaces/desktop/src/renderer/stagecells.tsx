/**
 * The cells of the sessions' lines (`stagetrack.ts`) and the hours over them. While something goes on all of it is drawn
 * once a minute, and moved to the left in between by the compositor alone, as one: what is new in a line is drawn where
 * it belongs, and nothing else is. The moment they are full they are drawn longer, and what stands there goes to its new
 * width by the compositor too.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useReducer, useRef, type PointerEvent, type RefObject } from 'react';

import type { TrackTurn } from '@sccode/session/track';
import { step } from '@sccode/session/words';

import { t } from './i18n.ts';
import { OUT, reducedMotion } from './motion.ts';
import { getPrefs, usePref } from './prefs.ts';
import { aboutOf, cellsOf, drawnFor, failsOf, marksOf, MINUTE, spanOf, waitingOf, type Cell, type Span, type Waiting } from './stagetrack.ts';
import { goneOn, tookOf } from './stepview.ts';
import { clock } from './when.ts';

const timeOf = (time: string | undefined): number | undefined => (time === undefined ? undefined : Date.parse(time));

/** `at`: when it was drawn. `moves`: it ends now, and goes on to. */
export interface Drawn extends Span {
  readonly at: number;
  readonly moves: boolean;
}
/** Where nothing moves by itself the lines are drawn anew instead, this often. */
const STILL_MS = 5000;
/** The clock on the wall and the time things move by are so far apart from what they were: the computer slept, or its clock was set. */
const APART_MS = 5000;

/** `since`: when the eldest turn that goes on began. `turns`: what was done, where none does. */
export function useDrawn(since: string | undefined, turns: readonly TrackTurn[]): Drawn | undefined {
  usePref('still');
  const still = reducedMotion();
  const [again, anew] = useReducer((n: number) => n + 1, 0);
  const apart = Date.now() - performance.now();
  const clocks = useRef(apart);
  if (Math.abs(apart - clocks.current) > APART_MS) clocks.current = apart;
  const drawn = useMemo(() => {
    const span = spanOf(Date.now(), timeOf(since), turns);
    return span === undefined ? undefined : { ...span, at: performance.now(), moves: since !== undefined && !still };
  }, [again, clocks.current, since, turns, still]);
  // Not where the window cannot be seen: its timers are slowed.
  useEffect(() => {
    if (since === undefined || drawn === undefined) return undefined;
    const seen = (): boolean => document.visibilityState === 'visible';
    const timer = seen() ? window.setTimeout(anew, still ? STILL_MS : drawnFor(Date.now(), Date.parse(since), drawn)) : undefined;
    const changed = (): void => (seen() ? anew() : window.clearTimeout(timer));
    document.addEventListener('visibilitychange', changed);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', changed);
    };
  }, [drawn, since, still]);
  return drawn;
}

/** Moves what is drawn as time goes on; each begun at another moment is where the others are. */
function useMoves(box: RefObject<HTMLElement | null>, drawn: Drawn, each: number): void {
  useLayoutEffect(() => {
    if (!drawn.moves || each === 0) return undefined;
    const its = box.current!.animate([{ transform: 'none' }, { transform: `translateX(${String(-each * MINUTE)}px)` }], { duration: MINUTE, fill: 'forwards' });
    its.startTime = drawn.at;
    return () => its.cancel();
  }, [drawn, each]);
}

const GROWS: KeyframeAnimationOptions = { duration: 200, easing: OUT };
/** The lines are of another length: `grows` moves what stands there from where it was, `by` so many times as far from the end they have in common. */
function useGrows(drawn: Drawn, grows: (by: number) => void): void {
  const had = useRef(drawn);
  useLayoutEffect(() => {
    const was = had.current;
    had.current = drawn;
    if (was.moves && drawn.moves && was.long !== drawn.long) grows(drawn.long / was.long);
  }, [drawn]);
}

/** What a cell says when it is pointed at: what was done and for how long, one said of the other. */
function saidOf(cell: Cell, project: string, asks: string | undefined): string {
  const { ink, from, to, steps } = cell;
  const { step: one, ms } = aboutOf(cell, Date.now());
  const verb = ink === 'waits' ? (asks ?? t('待批准')) : one === undefined ? t('思考') : step({ id: one.id, tool: one.tool, args: {}, nested: [] }, project, getPrefs().language, to !== undefined).verb;
  const others = one === undefined ? 0 : steps.length - 1;
  const bad = steps.filter(({ failed }) => failed === true).length;
  return [
    [`${verb} ${one?.what ?? ''}`.trim(), ...(others > 0 ? [t('另有 {n} 步', { n: others })] : [])].join(' · '),
    [to === undefined ? goneOn(ms) : tookOf(ms), ...(one === undefined && steps.length > 0 ? [t('{n} 步', { n: steps.length })] : []), ...(bad > 0 ? [t('{n} 步失败', { n: bad })] : [])].join(' · '),
    `${clock(new Date(from).toISOString())}${to === undefined ? '' : `–${clock(new Date(to).toISOString())}`}`,
  ].join('\n');
}

/** Narrower than this by themselves they are drawn together; what parts two; what a failure is marked with. */
const [LEAST, GAP, MARK] = [6, 2, 4];

interface CellsProps {
  readonly turns: readonly TrackTurn[] | undefined;
  readonly drawn: Drawn;
  /** How wide the lines are. */
  readonly width: number;
  readonly project: string;
  /** Nothing goes on in it: since then. */
  readonly over?: string | undefined;
  /** It waits for the person since then. */
  readonly waits?: string | undefined;
  /** For what, in a word. */
  readonly asks?: string | undefined;
}
export const Cells = memo(function Cells({ turns, drawn, width, project, over, waits, asks }: CellsProps) {
  const box = useRef<HTMLSpanElement>(null);
  const each = width / drawn.long;
  useMoves(box, drawn, each);
  useGrows(drawn, (by) => void box.current!.animate([{ scale: `${String(by)} 1` }, { scale: '1 1' }], GROWS));
  const waiting = useRef<Waiting | undefined>(undefined);
  waiting.current = waitingOf(turns ?? [], timeOf(waits), waiting.current);
  const asked = waiting.current?.since;
  const [cells, fails] = useMemo(() => {
    if (turns === undefined || each === 0) return [[], []];
    return [cellsOf(turns, { since: drawn.from, least: LEAST / each, now: Date.now(), over: timeOf(over), waits: asked }), failsOf(turns, drawn.from, (MARK + GAP) / each)];
  }, [turns, drawn, each, over, asked]);
  const x = (time: number): number => (time - drawn.from) * each;
  /** Said only of the one that is pointed at. */
  const tell = ({ target }: PointerEvent): void => {
    const cell = target instanceof HTMLElement ? cells[Number(target.dataset['cell'])] : undefined;
    if (cell !== undefined) (target as HTMLElement).title = saidOf(cell, project, asks);
  };
  return (
    <span className="st-track" aria-hidden="true" onPointerOver={tell}>
      <span className="st-moves" ref={box} style={{ transformOrigin: '100% 50%' }}>
        {cells.map(({ ink, from, to }, n) => (
          // What goes on reaches as far as the lines move before they are drawn anew.
          <i key={from} data-cell={n} data-ink={ink} data-now={to === undefined ? '' : undefined} style={{ left: x(from), width: to === undefined ? width + each * MINUTE - x(from) : Math.max(GAP, x(to) - x(from) - GAP) }} />
        ))}
        {fails.map((time) => (
          <s key={time} style={{ left: Math.max(0, x(time) - GAP - MARK) }} />
        ))}
      </span>
    </span>
  );
});

/** The hours over the lines. */
export const Hours = memo(function Hours({ drawn, width }: { readonly drawn: Drawn; readonly width: number }) {
  const box = useRef<HTMLSpanElement>(null);
  const each = width / drawn.long;
  useMoves(box, drawn, each);
  const marks = marksOf(drawn, width);
  // Each by itself: words are not stretched.
  useGrows(drawn, (by) => marks.forEach((time, n) => box.current!.children[n]!.animate([{ translate: `${String((width - (time - drawn.from) * each) * (1 - by))}px` }, { translate: '0px' }], GROWS)));
  return (
    <span className="st-moves" ref={box}>
      {marks.map((time) => (
        <time key={time} style={{ left: (time - drawn.from) * each }}>
          {clock(new Date(time).toISOString())}
        </time>
      ))}
    </span>
  );
});
