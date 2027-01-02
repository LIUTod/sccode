/**
 * The line of a turn under way: one row under the person's words, over all that is said to them, from the moment they are
 * sent to the last word of the answer, the same element whatever goes on and always as tall. It says what is known of it now: the model is
 * asked, thinks, writes a step or answers, a step runs or several, the service is asked again; the last line a command
 * printed; with how long, and a light that passes over its words for as long as something goes on. Every step of the turn
 * is a square in it, and what can be done to the one that runs has its room at the end. Nothing opens by itself; opened by
 * hand, the steps and what was thought stand under it, so that the line stays where it is. It needs only the session, so it
 * can stand outside the conversation too (`SessionLine`): over the top of the view once a long answer has taken it out.
 */

import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { handoffFrom, type CallView, type TurnView } from '@sccode/session/transcript';
import { joined, step } from '@sccode/session/words';

import { plainText } from './ansi.ts';
import { Waiting } from './asked.tsx';
import { clock } from './clock.ts';
import { Wave } from './controls.tsx';
import { squaresOf } from './course.ts';
import { courseName } from './course.tsx';
import { memberOf } from './crewview.ts';
import { FAILURES, shortReason } from './failures.ts';
import { useGivesWay } from './giving.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { keep, useKept } from './kept.ts';
import { Lit } from './lit.tsx';
import { answeredIn, askedAt, lastCallsIn, meanwhileOf, SLOW_MS, TIMED_MS, type Meanwhile } from './meanwhile.ts';
import { getPrefs } from './prefs.ts';
import { Rolled, Rolls, shapeOf, useTurned } from './rolled.tsx';
import { ServerMark } from './servermark.tsx';
import { onServer } from './servers.ts';
import { ofTurn, transcriptOf, turnsNow } from './steady.ts';
import { Refused } from './stepanswer.tsx';
import { Acts, Fold, standsAt, StepsNow, ThoughtBody, useShared } from './steps.tsx';
import { failuresIn, goneOn, seenAs } from './stepview.ts';
import { useSeconds } from './still.ts';
import { actions, getState, useStore, waitsForYes, type SessionState } from './store.ts';
import { keysOf, liveKey } from './stream.ts';
import { NO_WORK, workOf, type Work } from './stretches.ts';
import { lastThought } from './thought.ts';
import { heardAt, leadOf, retryNow, work, type Retrying } from './work.ts';

/** What the line says changes at most this often, a roll and a moment to read it: of quicker steps in a row only some are shown. */
const STEADY_MS = 180;
/** A step written faster than this is not said to be: it is there. */
const WRITING_MS = 400;
/** After a step, the wait for the next is said once it is this long; until then the line says the step. */
const BETWEEN_MS = 600;
/** So long after the words were sent the model may not have been asked yet: only then is that said. */
const READY_MS = 1000;
/** A step says how long it has run once it is this long. */
const LONG_MS = 1000;
/** The last so many steps have a square each; of more that run at once, a square stands for several. */
const CELLS = 12;

/** What the line says. */
interface Told extends Omit<Meanwhile, 'as'> {
  readonly as: Meanwhile['as'] | 'running' | 'retrying';
}
const same = (a: Told, b: Told): boolean => a.as === b.as && a.verb === b.verb && a.object === b.object && a.more === b.more && a.since === b.since;

/** The value, changed at most every `STEADY_MS`; the last one always arrives. */
function useSteady<T>(value: T, equal: (a: T, b: T) => boolean = Object.is): T {
  const [shown, setShown] = useState(value);
  const last = useRef(0);
  useEffect(() => {
    if (equal(shown, value)) return;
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

/** What the model of a session is at, while `on`; undefined until it was waited for `after` ms. */
function useMeanwhile(session: string, project: string, on: boolean, after: number): Meanwhile | undefined {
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
  before.current = !on ? undefined : meanwhileOf({ worded, ...(answering === undefined ? {} : { answering }), answered, ...(writing === undefined ? {} : { writing }), written, ...(thinking === undefined ? {} : { thinking }), thought, went, waited, slow, silent, project }, before.current);
  return before.current;
}

/** The line's clock, drawn each second by itself: for how long what is said goes on, once that is `timed` ms; or in how many seconds the service is asked again. */
const Clock = memo(function Clock({ since, timed = 0, until }: { readonly since?: number; readonly timed?: number | undefined; readonly until?: number }) {
  useSeconds();
  if (until !== undefined) {
    const left = Math.max(0, Math.ceil((until - Date.now()) / 1000));
    return left === 0 ? null : <span className="step-time">{t('{n} 秒后', { n: left })}</span>;
  }
  const ms = Date.now() - (since ?? Infinity);
  return ms < Math.max(1000, timed) ? null : <span className="step-time">{goneOn(ms)}</span>;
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

/** So much of the end of what was printed holds its last line, but for one that is longer than the row anyway. */
const LAST = 1200;
const lastLine = (tail: string | undefined): string => (tail === undefined ? '' : (plainText(tail.slice(-LAST)).trimEnd().split('\n').at(-1) ?? '').trim());
/** What comes of the step that runs: the last line a command printed, the step a member is at. */
const Prints = memo(function Prints({ session, project, call, lit }: { readonly session: string; readonly project: string; readonly call: CallView; readonly lit: boolean }) {
  const printed = work.use(({ tails }) => lastLine(tails[`${session}:${call.id}`]));
  const its = useStore((state) => (call.tool === 'member' ? memberOf(state.members[leadOf(session)]?.members, call)?.lately.at(-1) : undefined));
  const { verb, object } = its === undefined ? { verb: '', object: '' } : step(its, project, getPrefs().language, its.result !== undefined);
  const text = useSteady(its === undefined ? printed : `${verb} ${object}`);
  return text === '' ? null : lit ? <span className="prints" data-said={text} /> : <span className="prints" aria-hidden="true">{text}</span>;
});

/** The words of the line at a moment. `lit`: written by the style, so that they are in the page once. */
const Said = ({ told: { as, verb, object = '', more }, lit = false, children }: { readonly told: Told; readonly lit?: boolean; readonly children?: ReactNode }) => (
  <span className="turn-said" aria-hidden={lit || undefined}>
    <span className="step-verb">
      <Rolled text={verb} counts lit={lit} />
    </span>
    {object === '' ? null : (
      <>
        {onServer(object) === undefined ? null : <ServerMark name={onServer(object)!.server} />}
        <span className={as === 'thinking' ? 'object said' : 'object'}>
          <Rolled text={onServer(object)?.command ?? object} lit={lit} />
        </span>
      </>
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
const Words = memo(function Words({ told, lit = false, count, children }: { readonly told: Told; readonly lit?: boolean; readonly count?: string | undefined; readonly children?: ReactNode }) {
  const { now, was, turn } = useTurned(told, (before, after) => before.as === after.as && shapeOf(before.verb) === shapeOf(after.verb));
  return (
    <Rolls turn={turn} was={was === undefined ? undefined : <Said told={was} lit />}>
      <Said told={now} lit={lit}>
        {count === undefined ? null : <Count session={count} />}
        {children}
      </Said>
    </Rolls>
  );
});

/** The steps of the turn, a square each as in its line once it is over (`course.tsx`): the one that runs in the colour of what moves, one that waits for the person in that of what waits. */
const Cells = memo(function Cells({ calls, latest, waits }: { readonly calls: readonly CallView[]; readonly latest: number; readonly waits: ReadonlySet<string> }) {
  const [squares = []] = squaresOf([{ calls: calls.slice(-Math.max(CELLS, latest)) }], CELLS);
  return (
    <span className="course-now" aria-hidden="true">
      {squares.map(({ calls: its, tone }) => {
        const going = its.filter((call) => call.result === undefined);
        return <i key={its[0]!.id} className={`course-cell ${going.length === 0 || tone === 'bad' ? tone : going.every((call) => waits.has(call.id)) ? 'pends' : 'now'}`} />;
      })}
    </span>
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
      <button type="button" className="btn quiet small" data-act="give-up" onClick={() => void actions.stop(session)}>
        {t('停止')}
      </button>
    </div>
  );
}

/** Everything it has thought while no step has followed, as it thinks it. */
function ThinkingBody({ session, before }: { readonly session: string; readonly before: string }) {
  const now = useStore((state) => state.sessions[session]?.liveThought ?? '');
  return <ThoughtBody text={[before, now].filter((one) => one !== '').join('\n\n')} now={now !== ''} />;
}

interface HeadProps {
  readonly session: string;
  readonly project: string;
  readonly handoff: boolean;
  /** The turn is not in the record yet, so the model has not been asked. */
  readonly readying: boolean;
  /** How the turn ended: the line stands as it was, and says that the answer comes for as long as its last words do. */
  readonly over: LineProps['over'];
  /** The steps of the model's last answer, and those of them that run. */
  readonly latest: readonly CallView[];
  readonly running: readonly CallView[];
  /** The steps of the turn. */
  readonly calls: readonly CallView[];
  /** Those that wait for the person, and the questions among them; the others wait for a yes, or a member for an answer. */
  readonly waits: ReadonlySet<string>;
  readonly asks: readonly CallView[];
  readonly answers: boolean;
  readonly open: boolean;
  readonly press: (() => void) | undefined;
  readonly children: ReactNode;
}

/** What stands at the line's right end, and moves as one more step or another word comes there. */
const AT_END = '.stretch-line > :is(.step-word, .step-time, .course-now, .step-wait)';
/** What the line says, and what is said beside it. What is in it when it is opened (`children`) is not drawn again for that. */
function TurnHead({ session, project, handoff, readying, over, latest, running, calls, waits, asks, answers, open, press, children }: HeadProps) {
  const [steps, last] = [calls.length, calls.at(-1)];
  const retrying = work.use((now) => now.retrying[session]);
  const began = work.use((now) => (readying ? now.begun[session] : undefined));
  const long = usePast(began, READY_MS);
  const asked = useStore((state) => (handoff ? askedAt(state.sessions[session]?.lines) : undefined));
  const went = asked === undefined ? undefined : Date.parse(asked);
  const slow = usePast(went, SLOW_MS);
  const now = useMeanwhile(session, project, !handoff && over === undefined && retrying === undefined && running.length === 0, steps > 0 && latest.length < 2 ? BETWEEN_MS : 0);
  /** Only the person can go on with it: nothing moves. */
  const still = running.length > 0 && waits.size === running.length;
  const yes = waits.size - asks.length;
  const since = (call: CallView | undefined): Pick<Told, 'since' | 'timed'> => (still || call?.began === undefined ? {} : { since: Date.parse(call.began), timed: LONG_MS });
  // Members at work have their own rows (`crewtree.tsx`): the line says what is waited for.
  const members = latest.every((call) => call.tool === 'member');
  const telling = (): Told => {
    if (retrying?.since !== undefined) return { as: 'retrying', verb: t(FAILURES[retrying.why ?? 'unreachable'].title), more: t('自 {time} 起，恢复后自动继续', { time: clock(retrying.since) }) };
    if (retrying !== undefined) return { as: 'retrying', verb: retrying.of === undefined ? t('正在重试（第 {n} 次）', { n: retrying.attempt }) : t('正在重试（{n}/{of}）', { n: retrying.attempt, of: retrying.of }), object: shortReason(retrying.reason) };
    if (handoff) return { as: 'waiting', verb: t('压缩上下文'), ...(slow ? { more: t('响应较慢') } : {}), ...(went === undefined ? {} : { since: went, timed: TIMED_MS }) };
    if (still && yes > 1) return { as: 'running', verb: t('{n} 步', { n: yes }) };
    if (still) return { as: 'running', ...step(running.find((call) => yes === 0 || call.tool !== 'ask')!, project, getPrefs().language) };
    if (running.length > 0 && members && running.every((call) => !joined(call))) return { as: 'running', verb: t('正在等待 {n} 个成员', { n: running.length }), ...since(latest[0]) };
    const language = getPrefs().language;
    // Of several, one that runs is named: another one each time one of them is over.
    if (running.length > 1) return { as: 'running', verb: t('同时运行 {n} 步', { n: running.length }), object: step(running[(latest.length - running.length) % running.length]!, project, language).object, ...since(latest[0]) };
    if (running.length === 1) return { as: 'running', ...step(running[0]!, project, language), ...since(running[0]) };
    if (readying && long) return { as: 'waiting', verb: t('正在准备'), since: began!, timed: TIMED_MS };
    return now ?? (last === undefined ? { as: 'waiting', verb: t('正在等待模型') } : { as: 'running', ...step(last, project, language) });
  };
  const said = useRef<Told | undefined>(undefined);
  if (over === undefined || said.current === undefined) said.current = telling();
  // An answer that came all at once was never seen to come.
  else if (over === 'done' && said.current.as !== 'answering') said.current = { as: 'answering', verb: t('正在回答') };
  const told = useSteady(said.current, same);
  const { as } = told;
  /** What is said beside the words is of the same moment as they are. */
  const again = as === 'retrying' ? retrying : undefined;
  const failures = failuresIn(calls);
  /** The one step that runs: what it prints is said, and it can be stopped by itself. */
  const one = running.length === 1 && !still && over === undefined ? running[0] : undefined;
  const prints = one === undefined || as !== 'running' || again !== undefined ? undefined : one;
  const words = (lit: boolean): ReactNode => (
    <Words told={told} lit={lit} count={!lit && as === 'answering' ? session : undefined}>
      {prints === undefined ? null : <Prints key={prints.id} session={session} project={project} call={prints} lit={lit} />}
    </Words>
  );
  const line = useRef<HTMLDivElement>(null);
  useGivesWay(line, AT_END, session, AT_END);
  return (
    <div ref={line} className={`stretch turn-line running${open ? ' open' : ''}`} data-as={as}>
      <div className="step-row">
        <button type="button" className="stretch-line" data-more={press !== undefined && steps > 0 ? '' : undefined} aria-expanded={press === undefined ? undefined : open} tabIndex={press === undefined ? -1 : undefined} title={again === undefined ? undefined : `${t(FAILURES[again.why ?? 'other'].title)}\n${again.reason}`} onClick={press}>
          <span className="slot">
            {still ? null : <Wave />}
            {press === undefined ? null : <Icon name="right" className="chev" />}
          </span>
          <span className={prints === undefined ? 'turn-words' : 'turn-words printing'} role={again === undefined ? undefined : 'status'}>
            <Lit still={still}>{words}</Lit>
          </span>
          {failures === 0 ? null : <span className="step-word bad">{t('{n} 步失败', { n: failures })}</span>}
          <Refused calls={calls} project={project} />
          {steps <= CELLS ? null : <span className="step-time">{t('{n} 步', { n: steps })}</span>}
          {steps === 0 ? null : <Cells calls={calls} latest={running.length === 0 ? 0 : latest.length} waits={waits} />}
          {still ? null : <span className="turn-clock">{again !== undefined ? <Clock key={again.until} until={again.until} /> : told.since === undefined || over !== undefined ? null : <Clock key={told.since} since={told.since} timed={told.timed} />}</span>}
          {yes === 0 ? null : (
            <span className={answers ? 'step-wait answer' : 'step-wait'}>
              <i className={answers ? 'dot waiting answer' : 'dot waiting'} />
              {answers ? t('待回答') : t('待批准')}
            </span>
          )}
        </button>
        {asks.length === 0 ? null : <Waiting calls={asks} session={session} />}
        {again === undefined ? <Acts session={session} call={one} /> : <Again session={session} retrying={again} />}
      </div>
      {children}
    </div>
  );
}

export interface LineProps {
  /** What of it is open is kept by this name, while the turn runs and after. */
  readonly name: string;
  /** The turn is in the record and has not ended there; or it is on its way there. */
  readonly runs: boolean;
  readonly going: boolean;
  /** How the last one ended, where it is neither: its last words may still come out, and the end of it be kept. */
  readonly over: TurnView['state'] | undefined;
  /** The handoff is being written: its words are set in place once it is whole. */
  readonly handoff: boolean;
  readonly work: Work;
  /** The words that stream, and what is thought before them, have this key. */
  readonly speaks: string;
  /** The steps of the model's last answer. */
  readonly latest: readonly CallView[];
}

/** How the key of the line of a turn that is over begins, and what of a turn's line is open is named. */
export const LINE = 'line:';
export const lineName = (turn: number): string => `${LINE}${String(turn)}`;
const workIn = ofTurn((turn) => workOf(turn.items, keysOf(turn)));
const NO_CALLS: readonly CallView[] = [];

/** A turn of the session was begun and is not in the record yet. */
export const useBegun = (session: string): boolean => work.use((now) => now.begun[session] !== undefined);

/** What the line of a session says, from its turns as they stand (`turnsNow`). `begins`: the next one was begun, or words of it are on their way into the record. */
export function lineOf(lines: SessionState['lines'], turns: readonly TurnView[], begins: boolean): LineProps {
  const last = turns.at(-1);
  const runs = last?.state === 'running';
  const going = !runs && begins;
  const over = runs || going ? undefined : last?.state;
  const its = going ? undefined : last;
  const made = its?.items.findLast((item) => item.kind === 'work')?.calls ?? NO_CALLS;
  const now = made.length === 0 ? undefined : lastCallsIn(lines);
  return {
    name: lineName((last?.n ?? 0) + (going ? 1 : 0)),
    runs,
    going,
    over,
    handoff: last !== undefined && handoffFrom(last.items, last.items.length - 1) !== undefined,
    work: its === undefined ? NO_WORK : workIn(its),
    speaks: last === undefined ? 'live' : liveKey(last.n, last.items),
    latest: made.filter((call) => now!.has(call.id)),
  };
}

/** The line of a turn that is over is open: so is what stands in its place where that is a step alone, or only what was thought. */
export function keepOpen(session: string, turn: TurnView): void {
  const { calls, thoughts } = workIn(turn);
  if (calls.length === 1) keep(`step:${session}:${calls[0]!.id}`, true);
  else if (calls.length === 0 && thoughts.has('')) keep(`thought:${session}:${thoughts.get('')!.key}`, true);
}

interface TurnLineProps extends LineProps {
  readonly session: string;
  readonly project: string;
  /** The session waits for a yes of the person's. */
  readonly asking: boolean;
  /** Where it is not opened in place: what pressing it does instead. */
  readonly onPress?: (() => void) | undefined;
}

export const TurnLine = memo(function TurnLine({ session, project, name, going, over, handoff, asking, work: { calls: all, thoughts, news }, speaks, latest: made, onPress }: TurnLineProps) {
  const shared = useShared({ session, project, asking });
  const [kept, setOpen] = useKept(courseName(session, name), false);
  const thinks = useStore((state) => (state.sessions[session]?.liveThought ?? '') !== '');
  const calls = useMemo(() => all.map(seenAs), [all]);
  const latest = useMemo(() => made.map(seenAs), [made]);
  const holds = calls.length + news.size > 0 || (!handoff && (thinks || thoughts.size > 0));
  const open = onPress === undefined && holds && kept;
  const running = over !== undefined ? NO_CALLS : latest.filter((call) => call.result === undefined);
  const asks = running.filter((call) => call.tool === 'ask');
  const waits = new Set(running.filter((call) => call.tool === 'ask' || standsAt(call, shared) === 'waiting').map((call) => call.id));
  return (
    <TurnHead {...{ session, project, handoff, over, latest, running, calls, waits, asks, open }} readying={going} answers={shared.answers} press={onPress ?? (holds ? () => setOpen(!open) : undefined)}>
      <Fold open={open}>{() => (calls.length + news.size === 0 ? <ThinkingBody session={session} before={thoughts.get('')?.text ?? ''} /> : <StepsNow name={courseName(session, name)} shared={shared} calls={calls} thoughts={thoughts} news={news} thinks={speaks} />)}</Fold>
    </TurnHead>
  );
});

/** The line of the turn a session is at, where the conversation is not: all of it is read from the session. Nothing while none is under way. */
export function SessionLine({ session, onPress }: { readonly session: string; readonly onPress?: () => void }) {
  const lines = useStore((state) => state.sessions[session]?.lines);
  const project = useStore((state) => state.sessions[session]?.project ?? '');
  const running = useStore((state) => state.sessions[session]?.running === true);
  const unsaved = useStore((state) => state.sessions[session]?.unsaved);
  const sent = useStore((state) => state.sessions[session]?.spoken.some((one) => !one.joins) === true);
  const begun = useBegun(session);
  const asking = useStore((state) => waitsForYes(state, session));
  const line = useMemo(() => (lines === undefined || !running ? undefined : lineOf(lines, turnsNow(transcriptOf(lines).turns, running, unsaved), sent || begun)), [lines, running, unsaved, sent, begun]);
  return line === undefined ? null : <TurnLine session={session} project={project} asking={asking} {...line} {...(onPress === undefined ? {} : { onPress })} />;
}
