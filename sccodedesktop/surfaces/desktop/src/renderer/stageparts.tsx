/** What the two faces of the workbench's stage are made of: one session (`stage.tsx`), and all of them (`stageall.tsx`). */

import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react';

import { duration, kindOfStep, step } from '@sccode/session/words';

import { bench } from './bench.ts';
import { Icon } from './icons.tsx';
import { OUT, reducedMotion } from './motion.ts';
import { getPrefs } from './prefs.ts';
import { stageLines, type Lines } from './stagelines.ts';
import { atNow, type CardStep } from './stagerows.ts';
import { STEP_ICONS } from './stepicons.ts';
import { useSeconds } from './still.ts';
import { actions, useStore } from './store.ts';
import { stateOf } from './stepview.ts';
import { useWent } from './wentof.ts';
import { dayAndTime } from './when.ts';

/** What `stageOf` works out how a session stands from, as it changes. The last of what it did stays until how the turn went is here. */
export function useAtWork(session: string) {
  const summary = useStore((state) => state.summaries.find((one) => one.id === session));
  const now = bench.use((all) => all.doing[session]);
  const crew = useStore((state) => state.members[session]?.members);
  const last = useRef(now);
  if (now?.turn !== undefined) last.current = now;
  const { doing, live } = atNow({ now, last: last.current, ending: summary?.last?.state === 'running' });
  const went = useWent(session, summary?.last, !live);
  const crewed = now?.members !== undefined && crew === undefined;
  useEffect(() => {
    if (crewed) void actions.refreshMembers(session);
  }, [crewed, session]);
  return { summary, doing: doing ?? (went === undefined ? last.current : undefined), live, went, crew };
}

const ROW = 30;
/**
 * The latest steps, the one under way last: one that comes moves the others up by its row. Of a session with members
 * each row is a member's, under its name, and changes in its place.
 */
export function Steps({ steps, live, project, most }: { readonly steps: readonly CardStep[]; readonly live: boolean; readonly project: string; readonly most: number }) {
  const list = useRef<HTMLOListElement>(null);
  const shown = steps.slice(-most);
  const last = shown.at(-1)?.who === undefined ? shown.at(-1)?.call.id : undefined;
  const was = useRef(last);
  useLayoutEffect(() => {
    if (last !== undefined && was.current !== undefined && was.current !== last && shown.length > 1 && !reducedMotion()) list.current?.animate([{ transform: `translateY(${String(ROW)}px)` }, { transform: 'none' }], { duration: 320, easing: OUT });
    was.current = last;
  }, [last]);
  return (
    <ol className="st-steps" ref={list}>
      {shown.map(({ call, who }) => {
        const state = stateOf(call, live);
        const going = state === 'running';
        const { verb, object } = step(call, project, getPrefs().language, !going);
        return (
          <li key={who ?? call.id} data-state={state}>
            <Icon name={state === 'failed' ? 'warn' : STEP_ICONS[kindOfStep(call)]} />
            <span className="ell">{who ?? verb}</span>
            <em title={who === undefined ? object : `${verb} ${object}`}>{object === '' && who !== undefined ? verb : object}</em>
          </li>
        );
      })}
    </ol>
  );
}

/** How long it has gone on, each second, or how long it took. `before`: seconds it had gone on earlier. */
export function Clock({ since, over, before = 0 }: { readonly since: string; readonly over?: string | undefined; readonly before?: number }) {
  useSeconds(over === undefined);
  return <time className="num">{duration(before * 1000 + Math.max(0, (over === undefined ? Date.now() : Date.parse(over)) - Date.parse(since)))}</time>;
}

/** Since when nothing is under way. */
export const At = ({ at }: { readonly at: string }) => <time className="num">{dayAndTime(at)}</time>;

/** The sign of a card that is over. */
export const OVER = 'over';
/**
 * The lines from the head to the cards, and a light for what really happened since the last look: along the line of a card
 * whose sign has changed, for a step began there; back, where the sign says it is over; `ahead`: to it all the same.
 */
export function useLines(root: RefObject<HTMLElement | null>, signs: readonly { readonly node: string; readonly sign: string; readonly ahead?: boolean }[]): void {
  const lines = useRef<Lines | undefined>(undefined);
  useLayoutEffect(() => {
    const its = stageLines(root.current!);
    lines.current = its;
    return () => its.close();
  }, []);
  useLayoutEffect(() => lines.current?.draw());
  const seen = useRef<ReadonlyMap<string, string> | undefined>(undefined);
  useEffect(() => {
    const had = seen.current;
    seen.current = new Map(signs.map(({ node, sign }) => [node, sign]));
    if (had === undefined) return;
    for (const { node, sign, ahead } of signs) {
      const was = had.get(node);
      if (was === sign || sign.trim() === '') continue;
      if (sign !== OVER || ahead === true) lines.current?.light(node);
      else if (was !== undefined) lines.current?.light(node, true);
    }
  });
}
