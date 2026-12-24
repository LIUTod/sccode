/**
 * What a turn under way is at while none of its steps runs: the model is asked and has not answered yet, it thinks, or
 * it writes its next step. Said calmly, with how long, and that the service is slow or fell silent. After a step it is
 * said in the line of the steps (`steps.tsx`), in place of what the last one did, so that nothing moves from one step
 * to the next; elsewhere in a row of its own at the end. Asked again, always that row: which time it is
 * and when, with the service's own words beside.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';

import { FAILURES, shortReason } from './failures.ts';
import { t } from './i18n.ts';
import { answeredIn, askedAt, meanwhileOf, SLOW_MS, time, TIMED_MS, type Meanwhile } from './meanwhile.ts';
import { useSeconds } from './still.ts';
import { actions, useStore } from './store.ts';
import { lastThought } from './thought.ts';
import { heardAt, retryNow, work } from './work.ts';

/** The line's words change at most this often: quick steps in a row would only flicker. */
const STEADY_MS = 150;
/** A step written faster than this is not said to be: it is there. */
const WRITING_MS = 400;
/** After a step, the wait for the next is said once it is this long; until then the line says the step. */
export const BETWEEN_MS = 600;

/** The value, changed at most every `STEADY_MS`; the last one always arrives. */
export function useSteady<T>(value: T, same: (a: T, b: T) => boolean): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    if (same(shown, value)) return;
    const timer = setTimeout(() => {
      last.current = performance.now();
      setShown(value);
    }, Math.max(0, STEADY_MS - (performance.now() - last.current)));
    return () => clearTimeout(timer);
  });
  return shown;
}

/** Whether `at` is `ms` ago or more; draws once when it becomes so. */
function usePast(at: number | undefined, ms: number): boolean {
  const [, draw] = useState(0);
  const past = at !== undefined && Date.now() - at >= ms;
  useEffect(() => {
    if (at === undefined || past) return;
    const timer = setTimeout(() => draw((n) => n + 1), ms - (Date.now() - at) + 10);
    return () => clearTimeout(timer);
  }, [at, past, ms]);
  return past;
}

/** Whether nothing has come for `SLOW_MS`, asked again only when it could have become so. */
function useSilent(session: string, on: boolean): boolean {
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    if (!on) return setSilent(false);
    let timer: ReturnType<typeof setTimeout>;
    const look = (): void => {
      const quiet = Date.now() - (heardAt(session) ?? Date.now());
      setSilent(quiet >= SLOW_MS);
      timer = setTimeout(look, quiet >= SLOW_MS ? 1000 : SLOW_MS - quiet + 20);
    };
    look();
    return () => clearTimeout(timer);
  }, [session, on]);
  return silent;
}

/**
 * What the model of a session is at, while `on`; undefined while its words stream (they show it), while it is asked
 * again (the row at the end says that), and until it was waited for `after` ms.
 */
export function useMeanwhile(session: string, project: string, on: boolean, after: number): Meanwhile | undefined {
  const off = work.use((now) => !on || now.retrying[session] !== undefined);
  const worded = useStore((state) => !off && (state.sessions[session]?.live ?? '') !== '');
  const writing = work.use((now) => (off ? undefined : now.writing[session]));
  const thinking = work.use((now) => (off ? undefined : now.thinking[session]));
  const last = useStore((state) => (thinking === undefined ? '' : lastThought(state.sessions[session]?.liveThought ?? '')));
  const begun = work.use((now) => (off ? undefined : now.begun[session]));
  const asked = useStore((state) => (off ? undefined : askedAt(state.sessions[session]?.lines)));
  const answered = useStore((state) => !off && answeredIn(state.sessions[session]?.lines)) && begun === undefined;
  // A turn on its way is waited for from its beginning, not from where the one before it ended.
  const went = begun ?? (asked === undefined ? undefined : Date.parse(asked));
  const written = usePast(writing?.began, WRITING_MS);
  const waited = usePast(went, after);
  const silent = useSilent(session, writing !== undefined || thinking !== undefined);
  useSeconds(!off && !worded);
  /** What it said last. */
  const before = useRef<Meanwhile | undefined>(undefined);
  before.current = off ? undefined : meanwhileOf({ worded, answered, ...(writing === undefined ? {} : { writing }), written, ...(thinking === undefined ? {} : { thinking }), thought: last, went, waited, silent, project }, before.current, Date.now());
  return before.current;
}

/** What the model is at, in the line of the steps before it, or of what it thinks when it has done none yet. */
export function MeanwhileLine({ now }: { readonly now: Meanwhile }) {
  const { verb, object = '' } = useSteady({ verb: now.verb, object: now.object ?? '' }, (a, b) => a.verb === b.verb && a.object === b.object);
  return (
    <span className={`step-what meanwhile ${now.as}`}>
      <span className="step-verb">{verb}</span>
      {object === '' ? null : <span className={now.as === 'thinking' ? 'object said' : 'object'}>{object}</span>}
      {now.more === undefined ? null : <span className="step-word slow-said">{now.more}</span>}
    </span>
  );
}

/** So long after the words were sent the model may not have been asked yet: only then is that said. */
const READY_MS = 1000;

/** `inLine`: the line of the steps says what the model is at; only a request asked again is said here. `readying`: the turn is not in the record yet, so the model has not been asked. */
export function Waiting({ session, project, handoff, inLine, readying = false }: { readonly session: string; readonly project: string; readonly handoff: boolean; readonly inLine: boolean; readonly readying?: boolean }) {
  const retrying = work.use((now) => now.retrying[session]);
  const asked = useStore((state) => askedAt(state.sessions[session]?.lines));
  const now = useMeanwhile(session, project, !handoff && !inLine, 0);
  const began = work.use((now) => now.begun[session]);
  const begins = began !== undefined;
  const long = usePast(readying ? began : undefined, READY_MS);
  /** What it thought first has a line of its own over this row, which goes on to say what it is at; and an answer in the record is over it, what comes of it in its place next. */
  const lined = useStore((state) => (state.sessions[session]?.liveThought ?? '') !== '' || (!begins && answeredIn(state.sessions[session]?.lines)));
  // A handoff's words are not shown as they come: they are set in place once it is whole.
  useSeconds(handoff || retrying !== undefined);
  if (retrying !== undefined) {
    const left = Math.max(0, Math.ceil((retrying.until - Date.now()) / 1000));
    const nth = retrying.of === undefined ? t('正在重试模型请求（第 {n} 次）', { n: retrying.attempt }) : t('正在重试模型请求（{n}/{of}）', { n: retrying.attempt, of: retrying.of });
    return (
      <div className="retry-row retrying" role="status">
        <i className="spin" />
        <span className="words">{left > 0 ? `${nth} · ${t('{n} 秒后', { n: left })}` : nth}</span>
        <code title={`${t(FAILURES[retrying.why ?? 'other'].title)}\n${retrying.reason}`}>{shortReason(retrying.reason)}</code>
        <span className="spacer" />
        {left > 0 ? (
          <button type="button" className="btn quiet small" data-act="retry-now" onClick={() => void retryNow(session)}>
            {t('立即重试')}
          </button>
        ) : null}
        <button type="button" className="btn quiet small" data-act="give-up" onClick={() => actions.stop()}>
          {t('停止')}
        </button>
      </div>
    );
  }
  const row = (verb: string, object: string | undefined, more: string | undefined, said: string | undefined): ReactNode => (
    <div className="waiting-row" role={more === undefined ? undefined : 'status'}>
      <i className="spin" />
      <span className="words">
        {verb}
        {object === undefined || object === '' ? null : <code>{object}</code>}
        {said === undefined ? null : <span className="step-time">{said}</span>}
        {more === undefined ? null : <span className="slow-said">{more}</span>}
      </span>
    </div>
  );
  if (handoff) {
    const ms = asked === undefined ? 0 : Date.now() - Date.parse(asked);
    return row(t('正在生成交接摘要'), undefined, ms >= SLOW_MS ? t('模型服务响应较慢') : undefined, ms >= TIMED_MS ? time(ms) : undefined);
  }
  if (inLine || lined || now === undefined) return null;
  if (readying && long) return row(t('正在准备'), undefined, undefined, now.time);
  return row(now.verb, now.object, now.as === 'writing' ? undefined : now.more, now.as === 'writing' ? [now.more, now.time].filter((part) => part !== undefined).join(' · ') : now.time);
}
