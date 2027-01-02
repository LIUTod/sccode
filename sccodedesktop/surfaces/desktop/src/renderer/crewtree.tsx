/**
 * Members given tasks at the same time, in the conversation: a branch each, on one trunk. While it works, a branch
 * shows its latest steps; what waits for the person says so in place, with a way there; ended, the steps fold away and
 * one line says what it came to. A branch opens to its whole task and answer. How each stands is `crewview.ts`.
 *
 * What happens is seen on the lines, each time once: they grow to those that are given a task, a light goes to one that
 * begins a step and comes back, in the colour of how that stands, from one that waits for the person or has ended. At rest
 * nothing moves but the dots of those at work.
 */

import { memo, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';

import { lookAt } from './approve.tsx';
import { WAITING_DOTS, WAITING_TAGS } from './benchrows.ts';
import { Came } from './came.ts';
import { reportsOf, useReports } from './crewreports.ts';
import { answerIn, branchOf, dotOf, IN_LINE, isAt, isGoing, memberOf, wordOf, type Branch, type BranchState } from './crewview.ts';
import { FAILURES } from './failures.ts';
import { holding } from './find.ts';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useKept } from './kept.ts';
import { Lately } from './lately.tsx';
import { Markdown } from './markdown.tsx';
import { OUT, reducedMotion } from './motion.ts';
import { useSettles } from './settling.ts';
import type { Shape } from './stagelines.ts';
import { inTurn, OVER, useLines } from './stageparts.tsx';
import { Fold } from './steps.tsx';
import { useSeconds } from './still.ts';
import { actions, useStore, type Question } from './store.ts';
import { goneOn, textOfResult, tookOf } from './stepview.ts';
import { leadOf, toBackground } from './work.ts';

/** What words for one that has worked before are called. */
export const AGAIN = { joins: phrase('补充|member'), goesOn: phrase('继续|member') } as const;

/** How long it has run, a second at a time. */
function Clock({ began }: { readonly began: string }) {
  useSeconds();
  return <>{goneOn(Date.now() - Date.parse(began))}</>;
}

/** Two presses of a double click are no further apart than this. */
const TWICE_MS = 500;
/**
 * Has the turn go on without the members it waits for (`held`, their calls). Once pressed, its room stays while the turn
 * runs (`live`) and a moment longer: nothing else comes under a second press.
 */
function LetGo({ session, held, live }: { readonly session: string; readonly held: readonly string[]; readonly live: boolean }) {
  const [asked, setAsked] = useState<readonly string[]>([]);
  const [room, setRoom] = useState(false);
  useEffect(() => {
    if (live || !room) return;
    const timer = setTimeout(() => setRoom(false), TWICE_MS);
    return () => clearTimeout(timer);
  }, [live, room]);
  if (held.length === 0 && !room) return null;
  const left = held.filter((call) => !asked.includes(call));
  const press = (): void => {
    setRoom(true);
    setAsked([...asked, ...left]);
    // Nothing came of it (it was just ending): it can be asked again.
    for (const call of left) void toBackground(session, call).then((done) => done || setAsked((had) => had.filter((one) => one !== call)));
  };
  return (
    <button type="button" className="link crew-behind on-line" data-act="background" data-gone={held.length === 0 ? '' : undefined} aria-disabled={left.length === 0} title={`${t('转到后台')} · ${t('成员继续工作，本轮不再等待')}`} onClick={press}>
      <Icon name="suspend" />
      <span>{t('转到后台')}</span>
    </button>
  );
}

/** A count that is cut short first where its row has no room for all there is: its number stays. */
const Gives = ({ words }: { readonly words: string }) => (
  <span className="crew-count gives" title={words} style={{ '--digits': /^\d*/.exec(words)![0].length } as CSSProperties}>
    {words}
  </span>
);

const NONE: readonly MemberView[] = [];
/** A task no longer than this is whole in its row: it is not repeated under it. */
const SHORT = 40;

/** What of a member's branch, and of them all, is open is kept by these names. */
export const branchName = (session: string, call: string): string => `branch:${session}:${call}`;
export const crewName = (session: string, first: string): string => `crew:${session}:${first}`;

/** One of them: the call that gave it its task, and how that stands. */
interface Given {
  readonly call: CallView;
  readonly branch: Branch;
  readonly member: MemberView | undefined;
  readonly question: Question | undefined;
}

/** The lines are the page's own (`styles/crew.css`): only the light that runs on them is drawn. */
const TREE: Shape = { lead: '.crew-head, .crew-from', node: 'branch', row: '.branch-row', ink: '.crew-ink', glow: '.limb-glow', inset: 15, bend: 8, out: -8, into: 6, way: 'down', bare: true };
/** In points of a branch: where the trunk stands, how high its dot does, where that begins (a ring is wider), and how far over the first of them the trunk begins: under the arrow of their head, or, for one alone, at the words over it. */
const [TRUNK, MIDDLE, ROUND, DOT, RING, UNDER_HEAD, UNDER_WORDS, BETWEEN] = [15, 14, 8, 31.5, 29.5, -8, -4, -2.25];
/** From the trunk to one of them, one stroke up to its dot; and the trunk on to the next. */
function Line({ from, ring }: { readonly from: number; readonly ring: boolean }) {
  return (
    <svg className="limb-line" aria-hidden="true">
      <line className="limb-down" pathLength={1} x1={TRUNK} x2={TRUNK} y1={from} y2="100%" />
      <path className="limb-own" pathLength={1} d={`M${String(TRUNK)} ${String(from)}V${String(MIDDLE - ROUND)}a${String(ROUND)} ${String(ROUND)} 0 0 0 ${String(ROUND)} ${String(ROUND)}H${String(ring ? RING : DOT)}`} />
    </svg>
  );
}
/** The latest of its steps. One that is not waited for has its call answered before it is told of: that is no end of it. */
const signOf = (branch: Branch): string => (isGoing(branch) || branch.state === 'given' ? (branch.lately.at(-1)?.id ?? 'given') : OVER);
const dotNow = (branch: Branch, question: Question | undefined): string => (question === undefined ? dotOf(branch) : WAITING_DOTS[question.kind]);
/** `fresh`: those that have only now been given their task. */
function Lights({ limbs, fresh }: { readonly limbs: readonly Given[]; readonly fresh: ReadonlySet<string> }) {
  const root = useRef<HTMLElement | null>(null);
  useLines(root, limbs.map(({ call: { id }, branch, question }) => ({ node: id, sign: signOf(branch), dot: dotNow(branch, question), fresh: fresh.has(id) })), TREE);
  return <canvas className="crew-ink" aria-hidden="true" ref={(ink) => void (root.current = ink?.parentElement ?? root.current)} />;
}

/** From one that has just come to the next (`inTurn`). */
const APART_MS = 110;
/** What comes down from one to the next is all but there after so long. */
const DOWN_MS = 80;
/** In `after` ms the line to it grows, out of the line of the one before it, and its row comes as the line is there. */
function grows(limb: HTMLElement, after: number): void {
  const how = { duration: 200, easing: OUT, fill: 'backwards' } as const;
  const draws = (line: Element | null, delay: number): void => void line?.animate({ strokeDasharray: ['1', '1'], strokeDashoffset: [1, 0] }, { ...how, delay });
  const all = [...limb.parentElement!.children];
  const before = all[all.indexOf(limb) - 1];
  const at = before === undefined ? after : Math.max(after, DOWN_MS);
  if (before !== undefined) draws(before.querySelector('.limb-down'), at - DOWN_MS);
  draws(limb.querySelector('.limb-own'), at);
  const [, row, ...rest] = limb.children;
  const [comes, fades, moves] = [{ ...how, delay: at + 140 }, { opacity: [0, 1] }, { transform: ['translateX(-6px)', 'none'] }];
  // All of the row, also what is told of it on its way; only what is in it moves, as the light goes to where the row stands.
  row!.animate(fades, comes);
  for (const one of row!.children) if (!one.classList.contains('limb-glow')) one.animate(moves, comes);
  for (const one of rest) one.animate({ ...fades, ...moves }, comes);
}

function Limb({ session, project, call, branch, member, question, from, letGo }: Given & { readonly session: string; readonly project: string; readonly from: number; readonly letGo: ReactNode }) {
  const [open, setOpen] = useKept(branchName(session, call.id), false);
  const { state, said, steps, edited, took, began } = branch;
  const going = isGoing(branch);
  const mark = useRef<HTMLSpanElement>(null);
  useSettles(mark, dotNow(branch, question), branchName(session, call.id));
  /** Its steps as they were last, where it has been at work here: what folds away once it has ended. */
  const lately = useRef<Branch['lately'] | undefined>(undefined);
  if (going) lately.current = branch.lately;
  const word = wordOf(branch);
  const task = (call.args as { readonly task?: unknown } | null)?.task;
  const answer = answerIn(textOfResult(call.result));
  const files = member !== undefined && isAt(member, task) ? member.edited : [];
  return (
    <li className="limb" data-member={branch.name} data-state={state} data-branch={call.id}>
      <Line from={from} ring={dotNow(branch, question) === 'running'} />
      <div className="branch-row" data-step={call.id}>
        <i className="limb-glow" aria-hidden="true" />
        <button type="button" className="branch-line on-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="slot" ref={mark}>
            <i className={`dot ${dotNow(branch, question)}`} />
          </span>
          <b>{branch.name}</b>
          {branch.again === undefined ? null : <span className="branch-again">{t(AGAIN[branch.again])}</span>}
          <span className="branch-task" title={branch.task}>
            {branch.task}
          </span>
          <span className="branch-meta">
            {word === undefined ? null : (
              <span className={state === 'failed' ? 'bad' : undefined} title={state === 'line' ? t(IN_LINE) : undefined}>
                {word}
              </span>
            )}
            {steps === undefined || steps === 0 ? null : <Gives words={t('{n} 步', { n: steps })} />}
            {going || edited === undefined || edited === 0 ? null : <span className="branch-files">{t('修改 {n} 个文件', { n: edited })}</span>}
            {going ? began === undefined ? null : <span><Clock began={began} /></span> : took === undefined ? null : <span>{tookOf(took)}</span>}
          </span>
        </button>
        {question === undefined ? null : (
          <button type="button" className="link branch-ask" onClick={() => lookAt(question.question)}>
            {t(WAITING_TAGS[question.kind])}
          </button>
        )}
        {branch.session === undefined ? null : (
          <button type="button" className="link" data-act="view" onClick={() => void actions.open(branch.session!)}>
            {t('查看过程')}
          </button>
        )}
        {letGo}
      </div>
      {lately.current === undefined ? null : (
        <div className="limb-steps" data-over={going ? undefined : ''}>
          <Fold open={going}>{() => <Lately steps={lately.current!} project={project} asking={state === 'waiting'} />}</Fold>
        </div>
      )}
      <Fold open={!going && !open && said !== undefined && said !== word}>
        {() => (
          <p className={state === 'failed' ? 'branch-said bad' : 'branch-said'} title={said}>
            {branch.failure === undefined ? said : t(FAILURES[branch.failure].title)}
          </p>
        )}
      </Fold>
      <Fold open={open}>
        {() => (
          <div className="branch-whole">
            {typeof task === 'string' && (task.trim().includes('\n') || task.length > SHORT) ? <p className="branch-given">{task}</p> : null}
            {said === undefined || said === word || (branch.failure === undefined && answer !== '') ? null : <p className="branch-given">{said}</p>}
            {files.length === 0 ? null : <p className="branch-given">{t('修改：{files}', { files: files.join(', ') })}</p>}
            {answer === '' ? null : <Markdown text={answer} />}
            {going && branch.session !== undefined ? (
              <button type="button" className="btn quiet small" data-act="stop" onClick={() => void actions.stop(branch.session!)}>
                {t('停止')}
              </button>
            ) : null}
          </div>
        )}
      </Fold>
    </li>
  );
}

/** What finding looks through while they are not drawn, or closed: who was given what, and the line each came back with. */
export const wordsOfCrew = (calls: readonly CallView[], session: string): string =>
  calls
    .flatMap((call) => {
      const { name, task, said } = branchOf(call, undefined, false, false, reportsOf(session).get(call.id));
      return [name, task, said ?? ''];
    })
    .join('\n');

/** `calls`: tasks given one after another (`crewsIn`); `live`: their turn is under way. */
export const CrewTree = memo(function CrewTree({ session, project, name, calls, live }: { readonly session: string; readonly project: string; readonly name: string; readonly calls: readonly CallView[]; readonly live: boolean }) {
  const lead = leadOf(session);
  const members = useStore((state) => state.members[lead]?.members) ?? NONE;
  const questions = useStore((state) => state.questions);
  const [shut, setShut] = useKept(crewName(session, name), false);
  const reports = useReports(session, calls);
  const limbs = calls.map((call): Given => {
    const member = memberOf(members, call);
    const question = member?.working === true ? questions.find((one) => one.session === lead && one.member === member.name) : undefined;
    const branch = branchOf(call, member, question !== undefined, live, reports.get(call.id));
    return { call, member, branch, question: branch.state === 'waiting' ? question : undefined };
  });
  const count = (...states: readonly BranchState[]): number => limbs.filter(({ branch }) => states.includes(branch.state)).length;
  const [running, inLine, waiting, unfinished] = [count('running'), count('line'), count('waiting'), count('failed', 'lost', 'refused')];
  const going = running + inLine + waiting > 0;
  const longest = Math.max(0, ...limbs.map(({ branch }) => branch.took ?? 0));
  const own = useRef<HTMLDivElement>(null);
  const came = useContext(Came);
  /** The calls that stood here when it was last drawn. */
  const stood = useRef<ReadonlySet<string> | undefined>(undefined);
  const fresh = new Set(limbs.flatMap(({ call: { id }, branch }) => (live && isGoing(branch) && (stood.current === undefined ? came : !stood.current.has(id)) ? [id] : [])));
  const [next] = useState(() => inTurn(APART_MS));
  useLayoutEffect(() => {
    stood.current = new Set(calls.map(({ id }) => id));
    if (fresh.size === 0 || document.visibilityState !== 'visible' || reducedMotion()) return;
    const its = own.current!;
    // A conversation is seen at its end: of more than there is room for, the first in turn is the first that can be seen.
    const room = its.closest('.chat')?.clientHeight || Infinity;
    for (const limb of its.querySelectorAll<HTMLElement>('.limb')) if (fresh.has(limb.dataset['branch']!) && !(limb.offsetTop + room < its.offsetHeight)) grows(limb, next());
  });
  /** One of them has been at work while it was here: the last light comes back once none is. */
  const lit = useRef(false);
  lit.current ||= going;
  // One alone has nothing to be counted or folded: its branch says all of it, and its line comes down from what is over it.
  const one = calls.length === 1;
  const letGo = <LetGo session={session} held={limbs.flatMap(({ call, member }) => (live && call.result === undefined && member?.awaited === true ? [call.id] : []))} live={live} />;
  return (
    <div ref={own} className={one ? 'crew crew-one' : 'crew'} data-crew={name} data-going={going ? '' : undefined}>
      {one ? (
        <span className="crew-from" aria-hidden="true" />
      ) : (
        <button type="button" className="crew-head on-line" aria-expanded={!shut} ref={shut ? holding(() => wordsOfCrew(calls, session)) : undefined} onClick={() => setShut(!shut)}>
          <i className="limb-glow" aria-hidden="true" />
          <Icon name="right" className="crew-chev" />
          <span className="ell">{t('{n} 个成员', { n: calls.length })}</span>
          {running === 0 ? null : <Gives words={t('{n} 个运行中', { n: running })} />}
          {inLine === 0 ? null : <Gives words={t('{n} 个排队中', { n: inLine })} />}
          {waiting === 0 ? null : <span className="crew-count wait">{t('{n} 个待处理', { n: waiting })}</span>}
          {unfinished === 0 ? null : <span className="crew-count bad">{t('{n} 个未完成', { n: unfinished })}</span>}
          {going || longest === 0 ? null : <span className="crew-count">{tookOf(longest)}</span>}
        </button>
      )}
      {one ? null : letGo}
      <Fold open={one || !shut}>
        {() => (
          <ol className="branches">
            {limbs.map((limb, at) => (
              <Limb key={limb.call.id} session={session} project={project} {...limb} from={at > 0 ? BETWEEN : one ? UNDER_WORDS : UNDER_HEAD} letGo={one ? letGo : null} />
            ))}
          </ol>
        )}
      </Fold>
      {lit.current && (one || !shut) ? <Lights limbs={limbs} fresh={fresh} /> : null}
    </div>
  );
});
