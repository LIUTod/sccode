/**
 * Members given tasks at the same time, in the conversation: a branch each, on one trunk. While it works, a branch
 * shows its latest steps; what waits for the person says so in place, with a way there; ended, the steps fold away and
 * one line says what it came to. A branch opens to its whole task and answer. How each stands is `crewview.ts`.
 */

import { memo, useEffect, useState, type CSSProperties, type ReactNode } from 'react';

import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';

import { lookAt } from './approve.tsx';
import { WAITING_TAGS } from './benchrows.ts';
import { reportsOf, useReports } from './crewreports.ts';
import { answerIn, branchOf, IN_LINE, isAt, memberOf, type Branch, type BranchState } from './crewview.ts';
import { endWord } from './endwords.ts';
import { FAILURES } from './failures.ts';
import { holding } from './find.ts';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useKept } from './kept.ts';
import { Lately } from './lately.tsx';
import { Markdown } from './markdown.tsx';
import { Fold } from './steps.tsx';
import { useSeconds } from './still.ts';
import { actions, useStore, type Question } from './store.ts';
import { goneOn, textOfResult, tookOf } from './stepview.ts';
import { leadOf, toBackground } from './work.ts';

const DOTS: Readonly<Record<BranchState, string>> = { running: 'dot running', line: 'dot unread', waiting: 'dot waiting', done: 'dot ok', given: 'dot unread', stopped: 'dot unread', budget: 'dot unread', failed: 'dot bad', refused: 'dot unread', lost: 'dot unread' };

const wordOf = ({ state, behind }: Branch): string | undefined => {
  if (state === 'stopped') return t('已停止');
  if (state === 'budget') return t('预算已用完');
  if (state === 'failed') return t('未完成');
  if (state === 'refused') return t('未获批准');
  if (state === 'lost') return t('已中断');
  if (state === 'given' || (state === 'running' && behind === true)) return t('在后台运行');
  if (state === 'line') return t('排队中');
  return undefined;
};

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

function Limb({ session, project, call, branch, member, question, letGo }: { readonly session: string; readonly project: string; readonly call: CallView; readonly branch: Branch; readonly member: MemberView | undefined; readonly question: Question | undefined; readonly letGo: ReactNode }) {
  const [open, setOpen] = useKept(branchName(session, call.id), false);
  const { state, said, steps, edited, took, began } = branch;
  const going = state === 'running' || state === 'line' || state === 'waiting';
  const word = branch.left === undefined ? wordOf(branch) : endWord(branch.left === 'limit' ? { state: 'cut' } : { left: branch.left });
  const task = (call.args as { readonly task?: unknown } | null)?.task;
  const answer = answerIn(textOfResult(call.result));
  const files = member !== undefined && isAt(member, task) ? member.edited : [];
  return (
    <li className="limb" data-member={branch.name} data-state={state}>
      <div className="branch-row" data-step={call.id}>
        <button type="button" className="branch-line on-line" aria-expanded={open} onClick={() => setOpen(!open)}>
          <span className="slot">
            <i className={state === 'waiting' && question?.kind === 'answer' ? 'dot waiting answer' : branch.left === undefined ? DOTS[state] : 'dot unread'} />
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
      <Fold open={going}>{() => <Lately steps={branch.lately} project={project} asking={state === 'waiting'} />}</Fold>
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
  const limbs = calls.map((call) => {
    const member = memberOf(members, call);
    const question = member?.working === true ? questions.find((one) => one.session === lead && one.member === member.name) : undefined;
    const branch = branchOf(call, member, question !== undefined, live, reports.get(call.id));
    return { call, member, branch, question: branch.state === 'waiting' ? question : undefined };
  });
  const count = (...states: readonly BranchState[]): number => limbs.filter(({ branch }) => states.includes(branch.state)).length;
  const [running, inLine, waiting, unfinished] = [count('running'), count('line'), count('waiting'), count('failed', 'lost', 'refused')];
  const going = running + inLine + waiting > 0;
  const longest = Math.max(0, ...limbs.map(({ branch }) => branch.took ?? 0));
  const one = calls.length === 1;
  const letGo = <LetGo session={session} held={limbs.flatMap(({ call, member }) => (live && call.result === undefined && member?.awaited === true ? [call.id] : []))} live={live} />;
  const rows = limbs.map(({ call, member, branch, question }) => <Limb key={call.id} session={session} project={project} call={call} branch={branch} member={member} question={question} letGo={one ? letGo : null} />);
  // One alone has nothing to be counted or folded: its branch says all of it.
  if (one)
    return (
      <div className="crew crew-one" data-crew={name} data-going={going ? '' : undefined}>
        <ol className="branches">{rows}</ol>
      </div>
    );
  return (
    <div className="crew" data-crew={name} data-going={going ? '' : undefined}>
      <button type="button" className="crew-head on-line" aria-expanded={!shut} ref={shut ? holding(() => wordsOfCrew(calls, session)) : undefined} onClick={() => setShut(!shut)}>
        <Icon name="right" className="crew-chev" />
        <span className="ell">{t('{n} 个成员', { n: calls.length })}</span>
        {running === 0 ? null : <Gives words={t('{n} 个运行中', { n: running })} />}
        {inLine === 0 ? null : <Gives words={t('{n} 个排队中', { n: inLine })} />}
        {waiting === 0 ? null : <span className="crew-count wait">{t('{n} 个待处理', { n: waiting })}</span>}
        {unfinished === 0 ? null : <span className="crew-count bad">{t('{n} 个未完成', { n: unfinished })}</span>}
        {going || longest === 0 ? null : <span className="crew-count">{tookOf(longest)}</span>}
      </button>
      {letGo}
      <Fold open={!shut}>
        {() => (
          <ol className="branches">
            {rows}
          </ol>
        )}
      </Fold>
    </div>
  );
});
