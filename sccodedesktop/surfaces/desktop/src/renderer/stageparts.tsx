/** What the two faces of the workbench's stage are made of: one session (`stage.tsx`), and all of them (`stageall.tsx`). */

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

import { kindOfStep, longWords, step } from '@sccode/session/words';

import { bench } from './bench.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { AND, useGoingOn } from './justended.ts';
import { MidPath } from './midpath.tsx';
import { OUT, reducedMotion } from './motion.ts';
import { getPrefs } from './prefs.ts';
import { ServerMark } from './servermark.tsx';
import { onServer } from './servers.ts';
import { backOf, stageLines, type Lines, type Shape } from './stagelines.ts';
import { atNow, onFile, toldNext, type CardStep, type Head, type Lasted, type Said, type Told } from './stagerows.ts';
import { STEP_ICONS } from './stepicons.ts';
import { useSeconds } from './still.ts';
import { actions, useStore } from './store.ts';
import { endOf, goneOn, stateOf } from './stepview.ts';
import { useWent } from './wentof.ts';
import { dayAndTime } from './when.ts';
import { continueTurn } from './work.ts';

export const openIn = (session: string, tool: 'changes' | 'budget' | 'members' | 'jobs'): void => void actions.open(session).then(() => actions.showTool(session, tool));
/** Goes on with a turn that is over: one that was cut off as `continue-turn` does; one the person stopped, or whose budget ran out, by the word for it. */
export const goOn = (session: string, cut: boolean): Promise<boolean> => (cut ? continueTurn(session) : actions.send(t('继续|say'), [], session));

/** What `stageOf` works out how a session stands from, as it changes. The last of what it did stays until how the turn went is here. */
export function useAtWork(session: string) {
  const summary = useStore((state) => state.summaries.find((one) => one.id === session));
  const now = bench.use((all) => all.doing[session]);
  const crew = useStore((state) => state.members[session]?.members);
  const last = useRef(now);
  if (now?.turn !== undefined) last.current = now;
  const { doing, live } = atNow({ now, last: last.current, ending: summary?.last?.state === 'running' });
  const went = useWent(session, summary?.last, !live);
  const stays = useGoingOn((crew ?? []).flatMap((one) => (one.working ? [one.session] : [])).join(AND));
  const crewed = now?.members !== undefined && crew === undefined;
  useEffect(() => {
    if (crewed) void actions.refreshMembers(session);
  }, [crewed, session]);
  return { summary, doing: doing ?? (went === undefined ? last.current : undefined), live, went, crew, stays };
}

/** What the head of all the sessions says of `now`, the latest there is to say (`toldNext`). `works`: whether a session goes on. */
export function useTold(now: Head | undefined, works: (session: string) => boolean): Head | undefined {
  const [had, setHad] = useState<Told | undefined>();
  const told = toldNext(had, now, performance.now(), works);
  if (told !== had) setHad(told);
  // While another waits to be said it is looked at each second, in a window that is seen: what came meanwhile is left out.
  useSeconds(now !== undefined && told?.head.id !== now.id);
  return told?.head;
}

/** How long a step has gone on: nothing for the first second. */
export function Goes({ since }: { readonly since: string }) {
  useSeconds();
  const ms = Date.now() - Date.parse(since);
  return ms < 1000 ? null : goneOn(ms);
}
/** For how long what the head says has gone on, or how long it took. */
export const Lasts = ({ lasted }: { readonly lasted: Lasted | undefined }) => <span className="st-took num">{lasted === undefined ? null : 'since' in lasted ? <Goes since={lasted.since} /> : lasted.took}</span>;

/** What the person said last, in one line, and how much went with it; not read yet, when it will be. `asks`: a step waits for their yes. */
export function SaidLast({ said, asks = false }: { readonly said: Said | undefined; readonly asks?: boolean }) {
  const line = useRef<HTMLQuoteElement>(null);
  const was = useRef(said?.text);
  useLayoutEffect(() => {
    if (was.current !== undefined && said !== undefined && was.current !== said.text && !reducedMotion()) line.current?.animate([{ transform: 'translateY(10px)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 420, easing: OUT });
    was.current = said?.text;
  }, [said?.text]);
  if (said === undefined) return null;
  const { text, pictures = 0, files = 0 } = said;
  const withIt = (icon: 'image' | 'doc', n: number, what: string) =>
    n === 0 ? null : (
      <span className="st-with" role="img" aria-label={what} title={what}>
        <Icon name={icon} />
        {n}
      </span>
    );
  return (
    <p className="st-told" title={t('最后发送：{text}', { text })}>
      <q ref={line}>
        {withIt('image', pictures, t('{n} 张图片', { n: pictures }))}
        {withIt('doc', files, t('{n} 个文件', { n: files }))}
        {text}
      </q>
      {said.waits === true ? <small>{asks ? t('批准后发出') : t('下一步前发出')}</small> : null}
    </p>
  );
}

/**
 * The latest steps, the one under way last: one that comes moves the others up by its row. Of a session with members
 * each row is a member's, under its name, and changes in its place. At its end what a step came to, or how long it has gone on.
 */
export function Steps({ steps, live, project, most }: { readonly steps: readonly CardStep[]; readonly live: boolean; readonly project: string; readonly most: number }) {
  const list = useRef<HTMLOListElement>(null);
  const shown = steps.slice(-most);
  const last = shown.at(-1)?.who === undefined ? shown.at(-1)?.call.id : undefined;
  const was = useRef(last);
  useLayoutEffect(() => {
    // Each row by itself: the list cuts off what is not in it yet.
    if (last !== undefined && was.current !== undefined && was.current !== last && shown.length > 1 && !reducedMotion()) for (const row of list.current!.children) row.animate([{ transform: 'translateY(100%)' }, { transform: 'none' }], { duration: 320, easing: OUT });
    was.current = last;
  }, [last]);
  return (
    <ol className="st-steps" ref={list}>
      {shown.map(({ call, who }) => {
        const state = stateOf(call, live);
        const going = state === 'running';
        const { verb, object } = step(call, project, getPrefs().language, !going);
        const what = object === '' && who !== undefined ? verb : object;
        const whole = who === undefined ? object : `${verb} ${object}`;
        const far = onServer(what);
        const end = going ? call.began === undefined ? undefined : <Goes since={call.began} /> : endOf(call, state);
        return (
          <li key={who ?? call.id} data-state={state}>
            <Icon name={state === 'failed' ? 'warn' : STEP_ICONS[kindOfStep(call)]} />
            <span className="ell">{who ?? verb}</span>
            {far === undefined || far.server === who ? null : <ServerMark name={far.server} row />}
            <em title={whole}>{onFile(call) && what === object ? <MidPath path={object} title={whole} className="st-path" /> : (far?.command ?? what)}</em>
            {end === undefined ? null : (
              <small className="st-got num" data-now={going ? '' : undefined}>
                {end}
              </small>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** How long it has gone on, each second, or how long it took. `before`: seconds it had gone on earlier. */
export function Clock({ since, over, before = 0 }: { readonly since: string; readonly over?: string | undefined; readonly before?: number }) {
  useSeconds(over === undefined);
  const ms = before * 1000 + Math.max(0, (over === undefined ? Date.now() : Date.parse(over)) - Date.parse(since));
  return <time className="num">{over === undefined ? goneOn(ms) : longWords(ms, getPrefs().language)}</time>;
}

/** Since when nothing is under way. */
export const At = ({ at }: { readonly at: string }) => <time className="num">{dayAndTime(at)}</time>;

/**
 * For what comes one after another, however it is told of: in how many ms the next of them begins. The first three are
 * `apart` from each other; of more, each is half as far behind as the one before it, so that none waits for long.
 */
export function inTurn(apart: number): () => number {
  let [from, came] = [-Infinity, 0];
  return () => {
    const now = performance.now();
    const due = from + apart * (3 - 2 ** (2 - came));
    // The last of those before has begun: this is the first of others.
    if (due <= now) [from, came] = [now, 0];
    came += 1;
    return Math.max(0, due - now);
  };
}

/** The sign of a card that is over. */
export const OVER = 'over';
interface Sign {
  readonly node: string;
  readonly sign: string;
  /** How it stands: that it waits for the person, or how it ended. */
  readonly dot?: string | undefined;
  readonly ahead?: boolean;
  readonly fresh?: boolean;
}
/** From the light of one that has just come to that of the next (`inTurn`), and so of several that end at once. */
const APART_MS = 140;
/**
 * The lines from the head to the cards, and a light for what really happened since the last look: along the line of a card
 * whose sign has changed, for a step began there; back, where it has come to wait for the person, or the sign says it is
 * over; `ahead`: to it all the same.
 * `fresh`: whether one that was not there before has only now come; only then a light goes to it. Where that is not said,
 * all have that come after the first look. `shape`: what the lines go between, where that is not the stage.
 */
export function useLines(root: RefObject<HTMLElement | null>, signs: readonly Sign[], shape?: Shape): void {
  const lines = useRef<Lines | undefined>(undefined);
  useLayoutEffect(() => {
    const its = stageLines(root.current!, shape);
    lines.current = its;
    return () => its.close();
  }, []);
  useLayoutEffect(() => lines.current?.draw());
  const seen = useRef<ReadonlyMap<string, Sign> | undefined>(undefined);
  const [next] = useState(() => inTurn(APART_MS));
  useEffect(() => {
    const had = seen.current;
    seen.current = new Map(signs.map((one) => [one.node, one]));
    for (const { node, sign, dot, ahead, fresh } of signs) {
      const was = had?.get(node);
      const waits = (its: Sign['dot']): boolean => backOf(its) === 'waiting';
      if (was !== undefined && waits(dot) && !waits(was.dot)) lines.current?.light(node, 'waiting', next());
      else if (sign.trim() === '' || (was === undefined ? !(fresh ?? had !== undefined) : was.sign === sign)) continue;
      else if (sign !== OVER || ahead === true) lines.current?.light(node, undefined, was === undefined && fresh === true ? next() : 0);
      else if (was !== undefined) lines.current?.light(node, backOf(dot), next());
    }
  });
}
