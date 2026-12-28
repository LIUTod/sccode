/**
 * The cells of the sessions' lines (`stagetrack.ts`) and the hours over them. While something goes on all of it is drawn
 * once a minute, and moved to the left in between by the compositor alone, as one: what is new in a line is drawn where
 * it belongs, and nothing else is.
 */

import { memo, useLayoutEffect, useMemo, useRef, type PointerEvent, type RefObject } from 'react';

import type { TrackTurn } from '@sccode/session/track';
import { step } from '@sccode/session/words';

import { t } from './i18n.ts';
import { reducedMotion } from './motion.ts';
import { getPrefs, usePref } from './prefs.ts';
import { aboutOf, cellsOf, failsOf, marksOf, MINUTE, spanOf, waitingOf, type Cell, type Span, type Waiting } from './stagetrack.ts';
import { goneOn, tookOf } from './stepview.ts';
import { useEvery } from './still.ts';
import { clock } from './when.ts';

/** `at`: when it was drawn. `moves`: it ends now, and goes on to. */
export interface Drawn extends Span {
  readonly at: number;
  readonly moves: boolean;
}
/** Where nothing moves by itself the lines are drawn anew instead, this often. */
const STILL_MS = 5000;

/** `since`: when the eldest turn that goes on began. `turns`: what was done, where none does. */
export function useDrawn(since: string | undefined, turns: readonly TrackTurn[]): Drawn | undefined {
  usePref('still');
  const still = reducedMotion();
  const again = useEvery(since !== undefined, still ? STILL_MS : MINUTE);
  return useMemo(() => {
    const span = spanOf(Date.now(), since === undefined ? undefined : Date.parse(since), turns);
    return span === undefined ? undefined : { ...span, at: performance.now(), moves: since !== undefined && !still };
  }, [again, since, turns, still]);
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

const timeOf = (time: string | undefined): number | undefined => (time === undefined ? undefined : Date.parse(time));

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
      <span className="st-moves" ref={box}>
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
  return (
    <span className="st-moves" ref={box}>
      {marksOf(drawn, width).map((time) => (
        <time key={time} style={{ left: (time - drawn.from) * each }}>
          {clock(new Date(time).toISOString())}
        </time>
      ))}
    </span>
  );
});
