/**
 * The line of a turn under way: one row at the end of the conversation from the moment the words are sent to the last
 * word of the answer, the same element whatever goes on. It says what is known of it now: the model is asked, thinks,
 * writes a step or answers, a step runs or several, the service is asked again; with how long, and a light that passes
 * over its words for as long as something goes on. The steps since the last words are in it, or what was thought when
 * there are none yet; opened, they stand over it, so that the line itself stays where it is. Once words come the steps
 * have a row of their own (`steps.tsx`), and the line goes on under the words.
 */

import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { CallView } from '@sccode/session/transcript';
import { duration, step } from '@sccode/session/words';

import { Waiting } from './asked.tsx';
import { clock } from './clock.ts';
import { Wave } from './controls.tsx';
import { FAILURES, shortReason } from './failures.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { answeredIn, askedAt, meanwhileOf, SLOW_MS, TIMED_MS, type Meanwhile } from './meanwhile.ts';
import { useKept } from './kept.ts';
import { getPrefs } from './prefs.ts';
import { Rolled, Rolls, shapeOf, useTurned } from './rolled.tsx';
import { Fold, LONG_MS, standsAt, StretchBody, useStretch } from './steps.tsx';
import { failuresIn, seenAs } from './stepview.ts';
import { Refused } from './stepanswer.tsx';
import { useSeconds } from './still.ts';
import { actions, getState, useStore } from './store.ts';
import type { Piece, Thinking } from './stretches.ts';
import { lastThought } from './thought.ts';
import { heardAt, retryNow, work, type Retrying } from './work.ts';

/** What the line says changes at most this often, a roll and a moment to read it: of quicker steps in a row only some are shown. */
const STEADY_MS = 180;
/** A step written faster than this is not said to be: it is there. */
const WRITING_MS = 400;
/** After a step, the wait for the next is said once it is this long; until then the line says the step. */
const BETWEEN_MS = 600;
/** So long after the words were sent the model may not have been asked yet: only then is that said. */
const READY_MS = 1000;
/** A group of steps has so many dots at most; of more steps, a dot stands for several. */
const DOTS = 60;

/** What the line goes on with: the last steps of the turn, or what was thought while no step has followed it. */
export interface Goes {
  readonly steps?: Extract<Piece, { kind: 'steps' }>;
  readonly thinking?: Thinking;
}

/** What the line says. */
interface Told extends Omit<Meanwhile, 'as'> {
  readonly as: Meanwhile['as'] | 'running' | 'retrying';
}
const same = (a: Told, b: Told): boolean => a.as === b.as && a.verb === b.verb && a.object === b.object && a.more === b.more && a.since === b.since;

/** The value, changed at most every `STEADY_MS`; the last one always arrives. `now`: it is not waited with. */
function useSteady<T>(value: T, equal: (a: T, b: T) => boolean = Object.is, now = false): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  if (now && !equal(shown, value)) setShown(value);
  useEffect(() => {
    if (now || equal(shown, value)) return;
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

/** What the model of a session is at, while `on`; undefined until it was waited for `after` ms. `handed`: so many results went to it. */
function useMeanwhile(session: string, project: string, on: boolean, after: number, handed: number): Meanwhile | undefined {
  const worded = useStore((state) => on && (state.sessions[session]?.live ?? '') !== '');
  const answering = work.use((now) => (on ? now.answering[session] : undefined));
  const writing = work.use((now) => (on ? now.writing[session] : undefined));
  const thinking = work.use((now) => (on ? now.thinking[session] : undefined));
  const thought = useStore((state) => (thinking === undefined ? '' : lastThought(state.sessions[session]?.liveThought ?? '')));
  const begun = work.use((now) => (on ? now.begun[session] : undefined));
  const asked = useStore((state) => (on ? askedAt(state.sessions[session]?.lines) : undefined));
  const answered = useStore((state) => on && answeredIn(state.sessions[session]?.lines)) && begun === undefined;
  // A turn on its way is waited for from its beginning, not from where the one before it ended.
  const went = begun ?? (asked === undefined ? undefined : Date.parse(asked));
  const written = usePast(writing?.began, WRITING_MS);
  const waited = usePast(went, after);
  const waits = !worded && writing === undefined && thinking === undefined;
  const slow = usePast(waits ? went : undefined, SLOW_MS);
  const silent = useSilent(session, writing !== undefined || thinking !== undefined || worded);
  /** What it said last. */
  const before = useRef<Meanwhile | undefined>(undefined);
  before.current = !on ? undefined : meanwhileOf({ worded, ...(answering === undefined ? {} : { answering }), answered, ...(writing === undefined ? {} : { writing }), written, ...(thinking === undefined ? {} : { thinking }), thought, went, waited, slow, silent, handed, project }, before.current);
  return before.current;
}

const time = (ms: number): string => (ms < 60_000 ? t('{n} 秒', { n: Math.max(0, Math.floor(ms / 1000)) }) : duration(ms));

/** The line's clock, drawn each second by itself: for how long what is said goes on, once that is `timed` ms; or in how many seconds the service is asked again. */
const Clock = memo(function Clock({ since, timed = 0, until }: { readonly since?: number; readonly timed?: number | undefined; readonly until?: number }) {
  useSeconds();
  if (until !== undefined) {
    const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    return left === 0 ? null : <span className="step-time">{t('{n} 秒后', { n: left })}</span>;
  }
  const ms = Date.now() - (since ?? Infinity);
  return ms < Math.max(1000, timed) ? null : <span className="step-time">{time(ms)}</span>;
});

/** How many characters the answer has so far, counted each second, and drawn by itself. */
const Count = memo(function Count({ session }: { readonly session: string }) {
  useSeconds();
  /** The words leave the stream for the record: what was counted last stands. */
  const counted = useRef(0);
  counted.current = Math.max(counted.current, getState().sessions[session]?.live.length ?? 0);
  if (counted.current === 0) return null;
  return (
    <span className="step-word">
      <Rolled text={t('{n} 字', { n: counted.current.toLocaleString('en-US') })} counts />
    </span>
  );
});

/** The words of the line at a moment. `lit`: written by the style, so that they are in the page once. */
const Said = ({ told: { as, verb, object = '', more }, lit = false, children }: { readonly told: Told; readonly lit?: boolean; readonly children?: ReactNode }) => (
  <span className="turn-said" aria-hidden={lit || undefined}>
    <span className="step-verb">
      <Rolled text={verb} counts lit={lit} />
    </span>
    {object === '' ? null : (
      <span className={as === 'thinking' ? 'object said' : 'object'}>
        <Rolled text={object} lit={lit} />
      </span>
    )}
    {more === undefined ? null : (
      <span className="step-word">
        <Rolled text={more} counts lit={lit} />
      </span>
    )}
    {children}
  </span>
);

/** The words of the line: other ones roll in as one line; what the same ones are about, and what they count, by itself. `lit`: once more, for the light alone. */
const Words = memo(function Words({ told, lit = false, count }: { readonly told: Told; readonly lit?: boolean; readonly count?: string | undefined }) {
  const { now, was, turn } = useTurned(told, (before, after) => before.as === after.as && shapeOf(before.verb) === shapeOf(after.verb));
  return (
    <Rolls turn={turn} was={was === undefined ? undefined : <Said told={was} lit />}>
      <Said told={now} lit={lit}>
        {count === undefined ? null : <Count session={count} />}
      </Said>
    </Rolls>
  );
});

/** One that is over as it is first drawn is simply lit. */
const Dot = memo(function Dot({ over, failed }: { readonly over: boolean; readonly failed: boolean }) {
  const [had] = useState(over);
  return <i className={`${over ? 'over' : ''}${over && !had ? ' now' : ''}${failed ? ' bad' : ''}`} />;
});

/** The steps of one answer while they run at once: a dot for each, lit as it is over, and how many are. */
const Group = memo(function Group({ calls }: { readonly calls: readonly CallView[] }) {
  const done = (some: readonly CallView[]): number => some.filter((call) => call.result !== undefined).length;
  const so = useSteady(done(calls));
  const each = Math.ceil(calls.length / DOTS);
  const dots = Array.from({ length: Math.ceil(calls.length / each) }, (_, n) => calls.slice(n * each, (n + 1) * each));
  return (
    <>
      <span className={`turn-dots${dots.length <= 5 ? ' one' : dots.length > 40 ? ' three' : ''}`} aria-hidden="true">
        {dots.map((its) => (
          <Dot key={its[0]!.id} over={done(its) === its.length} failed={failuresIn(its) > 0} />
        ))}
      </span>
      {/* As wide from the first as it will be at last: nothing beside it moves. */}
      <span className="step-time turn-done" data-most={t('已完成 {n}', { n: calls.length })}>
        <Rolled text={t('已完成 {n}', { n: so })} counts />
      </span>
    </>
  );
});

/** What a request asked again is waited with: ask now, or give the turn up. */
function Again({ session, retrying }: { readonly session: string; readonly retrying: Retrying }) {
  useSeconds();
  return (
    <div className="turn-acts">
      {retrying.until <= Date.now() ? null : (
        <button type="button" className="btn quiet small" data-act="retry-now" onClick={() => void retryNow(session)}>
          {t('立即重试')}
        </button>
      )}
      <button type="button" className="btn quiet small" data-act="give-up" onClick={() => void actions.stop()}>
        {t('停止')}
      </button>
    </div>
  );
}

/** Everything it has thought since the last words, as it thinks it. */
function ThinkingBody({ session, before }: { readonly session: string; readonly before: string }) {
  const now = useStore((state) => state.sessions[session]?.liveThought ?? '');
  return <div className="thought-body">{[before, now].filter((one) => one !== '').join('\n\n')}</div>;
}

interface HeadProps {
  readonly session: string;
  readonly project: string;
  readonly handoff: boolean;
  /** The turn is not in the record yet, so the model has not been asked. */
  readonly readying: boolean;
  /** The steps of the model's last answer, and those of them that run. */
  readonly latest: readonly CallView[];
  readonly running: readonly CallView[];
  /** The steps in the line, and how many of them failed. */
  readonly calls: readonly CallView[];
  readonly failures: number;
  /** So many wait for the person, and the questions among them; the others wait for a yes, or a member for an answer. */
  readonly waits: number;
  readonly asks: readonly CallView[];
  readonly answers: boolean;
  readonly open: boolean;
  /** Opened, it has more than the line says. */
  readonly more: boolean;
  readonly press: (() => void) | undefined;
  readonly children: ReactNode;
}

/** What the line says, and what is said beside it. What is in it when it is opened (`children`) is not drawn again for that. */
function TurnHead({ session, project, handoff, readying, latest, running, calls, failures, waits, asks, answers, open, more, press, children }: HeadProps) {
  const [steps, last] = [calls.length, calls.at(-1)];
  const retrying = work.use((now) => now.retrying[session]);
  const began = work.use((now) => (readying ? now.begun[session] : undefined));
  const long = usePast(began, READY_MS);
  const asked = useStore((state) => (handoff ? askedAt(state.sessions[session]?.lines) : undefined));
  const went = asked === undefined ? undefined : Date.parse(asked);
  const slow = usePast(went, SLOW_MS);
  const now = useMeanwhile(session, project, !handoff && retrying === undefined && running.length === 0, steps > 0 && latest.length < 2 ? BETWEEN_MS : 0, latest.length);
  /** Only the person can go on with it: nothing moves. */
  const still = running.length > 0 && waits === running.length;
  const yes = waits - asks.length;
  const since = (call: CallView | undefined): Pick<Told, 'since' | 'timed'> => (still || call?.began === undefined ? {} : { since: Date.parse(call.began), timed: LONG_MS });
  // Members at work have their own rows (`crewtree.tsx`): the line says what is waited for.
  const members = latest.every((call) => call.tool === 'member');
  const telling = (): Told => {
    if (retrying?.since !== undefined) return { as: 'retrying', verb: t(FAILURES[retrying.why ?? 'unreachable'].title), more: t('自 {time} 起，恢复后自动继续', { time: clock(retrying.since) }) };
    if (retrying !== undefined) return { as: 'retrying', verb: retrying.of === undefined ? t('正在重试模型请求（第 {n} 次）', { n: retrying.attempt }) : t('正在重试模型请求（{n}/{of}）', { n: retrying.attempt, of: retrying.of }), object: shortReason(retrying.reason) };
    if (handoff) return { as: 'waiting', verb: t('正在生成交接摘要'), ...(slow ? { more: t('模型服务响应较慢') } : {}), ...(went === undefined ? {} : { since: went, timed: TIMED_MS }) };
    if (still && yes > 1) return { as: 'running', verb: t('{n} 步', { n: yes }) };
    if (still) return { as: 'running', ...step(running.find((call) => yes === 0 || call.tool !== 'ask')!, project, getPrefs().language) };
    if (running.length > 1 && members) return { as: 'running', verb: t('正在等待 {n} 个成员', { n: running.length }), ...since(latest[0]) };
    const language = getPrefs().language;
    // Of several, one that runs is named: another one each time one of them is over.
    if (running.length > 1) return { as: 'running', verb: t('同时运行 {n} 步', { n: running.length }), object: step(running[(latest.length - running.length) % running.length]!, project, language).object, ...since(latest[0]) };
    if (running.length === 1) return { as: 'running', ...step(running[0]!, project, language), ...since(running[0]) };
    if (readying && long) return { as: 'waiting', verb: t('正在准备'), since: began!, timed: TIMED_MS };
    return now ?? (last === undefined ? { as: 'waiting', verb: t('正在等待模型') } : { as: 'running', ...step(last, project, language) });
  };
  const next = telling();
  // As the words come its steps have a row of their own over them: the line lets go of them in the same moment.
  const told = useSteady(next, same, next.as === 'answering');
  const { as } = told;
  /** What is said beside the words is of the same moment as they are. */
  const again = as === 'retrying' ? retrying : undefined;
  /** Until the model goes on, it is seen how many of the steps it asked for at once are over. */
  const group = latest.length > 1 && !members && !still && !handoff && (as === 'running' || as === 'waiting');
  const so = steps > 1 && again === undefined && !(still && yes > 1);
  return (
    <div className={`stretch turn-line running${open ? ' open' : ''}`} data-as={as}>
      <div className="step-row">
        <button type="button" className="stretch-line" data-more={more ? '' : undefined} aria-expanded={press === undefined ? undefined : open} tabIndex={press === undefined ? -1 : undefined} onClick={press}>
          <span className="slot">
            {still ? null : <Wave />}
            {press === undefined ? null : <Icon name="right" className="chev" />}
          </span>
          <span className="turn-words" role={again === undefined ? undefined : 'status'} title={again === undefined ? undefined : `${t(FAILURES[again.why ?? 'other'].title)}\n${again.reason}`}>
            <Words told={told} count={as === 'answering' ? session : undefined} />
            {still ? null : (
              <span className="turn-light" aria-hidden="true">
                <span className="turn-lit">
                  <Words told={told} lit />
                </span>
              </span>
            )}
          </span>
          {failures === 0 || again !== undefined ? null : <span className="step-word bad">{t('{n} 步失败', { n: failures })}</span>}
          {again !== undefined ? null : <Refused calls={calls} project={project} />}
          {group ? <Group calls={latest} /> : so ? <span className="step-time">{t('{n} 步', { n: steps })}</span> : null}
          <span className={group || so ? 'turn-clock roomy' : 'turn-clock'}>{again !== undefined ? <Clock key={again.until} until={again.until} /> : told.since === undefined ? null : <Clock key={told.since} since={told.since} timed={told.timed} />}</span>
          {yes === 0 ? null : (
            <span className={answers ? 'step-wait answer' : 'step-wait'}>
              <i className={answers ? 'dot waiting answer' : 'dot waiting'} />
              {answers ? t('待回答') : t('待批准')}
            </span>
          )}
        </button>
        {asks.length === 0 ? null : <Waiting calls={asks} session={session} />}
        {again === undefined ? null : <Again session={session} retrying={again} />}
      </div>
      {children}
    </div>
  );
}

interface TurnLineProps {
  readonly session: string;
  readonly project: string;
  /** The turn is in the record and has not ended there. Else one is on its way (`sent`: its words are), or the end of the last is being kept. */
  readonly runs: boolean;
  readonly sent: boolean;
  /** The handoff is being written: its words are set in place once it is whole. */
  readonly handoff: boolean;
  /** The session waits for a yes of the person's. */
  readonly asking: boolean;
  readonly goes: Goes | undefined;
  /** What is thought before anything else of the turn is opened by this name. */
  readonly thoughtKey: string;
  /** The steps of the model's last answer. */
  readonly latest: readonly CallView[];
}

const NO_CALLS: readonly CallView[] = [];

export const TurnLine = memo(function TurnLine({ session, project, runs, sent, handoff, asking, goes, thoughtKey, latest: made }: TurnLineProps) {
  const begun = work.use((now) => now.begun[session] !== undefined);
  const { steps, thinking } = goes ?? {};
  const of = useStretch({ session, project, live: true, asking, calls: steps?.calls ?? NO_CALLS, name: steps?.key ?? '' });
  const [thoughtOpen, setThoughtOpen] = useKept(`thought:${session}:${thinking?.key ?? thoughtKey}`, false);
  const thinks = useStore((state) => (state.sessions[session]?.liveThought ?? '') !== '' && (state.sessions[session]?.live ?? '') === '');
  const latest = useMemo(() => made.map(seenAs), [made]);
  if (!runs && !sent && !begun) return null;
  const thought = steps === undefined && !handoff && (thinks || thinking !== undefined);
  const open = steps === undefined ? thought && thoughtOpen : of.open;
  const running = latest.filter((call) => call.result === undefined);
  const asks = running.filter((call) => call.tool === 'ask');
  const press = steps !== undefined ? () => of.setOpen(!open) : thought ? () => setThoughtOpen(!open) : undefined;
  return (
    <TurnHead {...{ session, project, handoff, latest, running, open, press }} readying={!runs} calls={of.calls} failures={of.failures} {...{ asks }} waits={running.filter((call) => call.tool === 'ask' || standsAt(call, of.shared) === 'waiting').length} answers={of.shared.answers} more={steps !== undefined && of.more}>
      {steps === undefined ? <Fold open={open}>{() => <ThinkingBody session={session} before={thinking?.text ?? ''} />}</Fold> : <StretchBody of={of} thoughts={steps.thoughts} />}
    </TurnHead>
  );
});
