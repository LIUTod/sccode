/**
 * The workbench's stage: one session at work, seen as it works. The agent at the head, a line from it to each member of
 * this turn, or, where it works alone, to each thing it reaches for; a light runs along a line as a step really begins
 * there, and back as a member has done (`stagelines.ts`). What waits for the person is answered in the card it belongs
 * to. Under it the tokens of the turn by who used them, and the end of the budget, which can be moved. Once the turn is
 * over the cards narrow to what they came to, and one opens with what came of it all.
 * What stands here is worked out in `stagerows.ts`; nothing in it moves for its own sake. Several sessions at once stand on
 * the same stage, a card each (`stageall.tsx`).
 */

import { memo, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { step } from '@sccode/session/words';

import { AskBody } from './askrow.tsx';
import { bench } from './bench.ts';
import type { WaitingRow } from './benchrows.ts';
import { within } from './changed.ts';
import { dotOf, standsOf } from './crewview.ts';
import { endedWell, endWord } from './endwords.ts';
import { failureWords } from './failures.ts';
import { projectName, shownPath } from './foldername.ts';
import { goalPill } from './goalview.ts';
import { useGitState } from './gitstates.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { cameTo, standing, stopMember, Took } from './members.tsx';
import { percent, tokens } from './meters.ts';
import { getPrefs } from './prefs.ts';
import { useWidth } from './review.ts';
import { Say, SayKey, useDropped, type Saying } from './stagesay.tsx';
import { At, Clock, goOn, Lasts, openIn, OVER, SaidLast, Steps, useAtWork, useLines } from './stageparts.tsx';
import { asksLeave, inkOf, nudged, RESULT, rounded, scaleOf, shareOf, shownOf, stageOf, wayOf, type Reach, type Stage as Standing, type StageNode } from './stagerows.ts';
import { actions, useStore } from './store.ts';
import type { BriefStep } from './stepview.ts';
import { called } from './tabwords.ts';
import type { Answers } from './wentof.ts';
import { counted, Wheel } from './wheel.tsx';

const REACH_ICONS: Readonly<Record<Reach | 'behind', IconName>> = { files: 'files', commands: 'terminal', web: 'browser', services: 'plug', behind: 'terminal' };

interface CardProps {
  readonly node: StageNode;
  readonly stage: Standing;
  readonly session: string;
  readonly project: string;
  readonly at: string | undefined;
  readonly point: (node: string | undefined) => void;
  /** Rows of steps there is room for. */
  readonly most: number;
}
const Card = memo(function Card({ node, stage, session, project, at, point, most }: CardProps) {
  const { key, kind, name, slim, busy, member, ask, steps } = node;
  const live = stage.state === 'running' || stage.state === 'waiting';
  const how = member === undefined ? undefined : standing(member, ask?.card);
  const files = member?.edited.length ?? 0;
  const share = member === undefined || stage.total === 0 ? undefined : `${String(percent(node.tokens! / stage.total))}%`;
  const dot = ask !== undefined ? 'waiting' : how?.dot;
  const done = how?.state === 'done' && how.word === undefined;
  const tile = kind === 'member' || kind === 'ask' ? slim && done ? <Icon name="check" /> : <i className={`dot ${dot ?? 'unread'}`} role="img" aria-label={how?.word} /> : <Icon name={REACH_ICONS[kind]} />;
  const show = (): void => {
    if (member !== undefined) void actions.open(member.session);
    else if (kind === 'behind') openIn(session, 'jobs');
    else if (kind === 'files' && node.counts !== undefined && steps.some((one) => one.tool === 'edit' || one.tool === 'write')) openIn(session, 'changes');
    else void actions.open(session);
  };
  const title = (sub: ReactNode): ReactNode => (
    <button type="button" className="st-name" data-act="view" title={member?.first ?? member?.task ?? node.counts ?? t('打开会话')} onClick={show}>
      <b className="ell">{name}</b>
      <small className="ell">{sub}</small>
    </button>
  );
  const said = member === undefined ? undefined : done || how?.word === undefined ? cameTo(member) : (cameTo(member) ?? lastStep(steps, project));
  return (
    <article
      className="st-card"
      data-node={key}
      data-kind={kind}
      data-leave={asksLeave(ask) ? '' : undefined}
      data-state={ask !== undefined ? 'waiting' : slim ? 'over' : busy ? 'busy' : 'idle'}
      data-slim={slim ? '' : undefined}
      data-at={at === key ? '' : undefined}
      onPointerEnter={() => point(key)}
      onPointerLeave={() => point(undefined)}
    >
      <i className="st-glow" aria-hidden="true" />
      {slim ? (
        <div className="st-slim" key="slim">
          <span className={done ? 'st-tile done' : 'st-tile'}>{tile}</span>
          {title(member === undefined ? node.counts : <>{how?.word ?? t('已完成')} · <Took member={member} /></>)}
          <span className="st-said" title={said}>
            {said}
          </span>
          {member === undefined ? null : <small className="num st-of">{[t('{n} token', { n: counted(node.tokens!) }), ...(files === 0 ? [] : [t('{n} 个文件', { n: files })])].join(' · ')}</small>}
        </div>
      ) : (
        <div className="st-full" key="full">
          <header>
            <span className="st-tile">{tile}</span>
            {title(kind === 'behind' ? <><Clock since={node.since!} />{node.counts === undefined ? null : ` · ${node.counts}`}</> : member === undefined ? (node.counts ?? ask?.title) : <>{member.model === undefined ? null : `${member.model} · `}{member.inLine === true ? t('排队中') : <Took member={member} />}</>)}
            {member === undefined ? null : (
              <span className="st-end">
                <b className="num st-n">{counted(node.tokens!)}</b>
                {member.working ? (
                  <button type="button" className="icon" data-act="stop-member" aria-label={t('停止 {name}', { name })} title={t('停止')} onClick={() => stopMember(member)}>
                    <Icon name="stop" />
                  </button>
                ) : null}
              </span>
            )}
          </header>
          {ask !== undefined ? (
            <AskBody key={ask.key} row={ask} project={project} stage />
          ) : (
            <>
              <Steps steps={steps.map((call) => ({ call }))} live={live || kind === 'behind'} project={project} most={most} />
              <footer>
                <span>{member !== undefined ? files === 0 ? t('{n} 步', { n: member.steps }) : t('修改 {n} 个文件', { n: files }) : busy ? t('进行中') : t('空闲')}</span>
                {share === undefined ? null : <span className="num">{share}</span>}
              </footer>
            </>
          )}
        </div>
      )}
    </article>
  );
});
const lastStep = (steps: readonly BriefStep[], project: string): string | undefined => {
  const last = steps.at(-1);
  if (last === undefined) return undefined;
  const { verb, object } = step(last, project, getPrefs().language, true);
  return t('最后一步：{step}', { step: `${verb} ${object}`.trim() });
};

/** What came of the turn: what it said at the end, its files, and where to look at them. */
function Result({ went, session, project }: { readonly went: Answers; readonly session: string; readonly project: string }) {
  const { files, said } = went;
  const failed = went.state === 'failed' ? t(failureWords(went.failure, went.error).title) : undefined;
  const words = failed ?? said;
  return (
    <article className="st-card" data-node="result" data-kind="result" data-state="over">
      <i className="st-glow" aria-hidden="true" />
      <div className="st-result">
        <small className={failed === undefined ? undefined : 'bad'}>{endedWell(went) ? t('结果') : endWord(went)}</small>
        {words !== undefined ? <p title={words}>{words}</p> : files === undefined ? <p className="none">{t('本轮没有文字回复')}</p> : null}
        {files === undefined ? null : (
          <ul>
            {files.first.slice(0, 3).map(({ path, added, removed }) => (
              <li key={path}>
                <span className="ell" title={shownPath(path)}>
                  {within(path, project)}
                </span>
                {added === undefined ? null : <span className="add num">+{added}</span>}
                {removed === undefined ? null : <span className="del num">−{removed}</span>}
              </li>
            ))}
          </ul>
        )}
        <div className="st-acts">
          {files === undefined ? null : (
            <button type="button" className="btn primary small" data-act="changes" onClick={() => void actions.openAt(session, went.turn.n).then(() => actions.showTool(session, 'changes'))}>
              {t('查看改动')}
              <span className="num">{files.count}</span>
            </button>
          )}
          <button type="button" className="btn quiet small" data-act="open" onClick={() => void actions.open(session)}>
            {t('打开会话')}
          </button>
        </div>
      </div>
    </article>
  );
}

/** Set with the keys, it is sent once they rest. */
const REST_MS = 500;
/** The tokens of the turn by who used them, and where the budget ends: moved, that much is left from now on. */
function Meter({ stage, session, at, point }: { readonly stage: Standing; readonly session: string; readonly at: string | undefined; readonly point: (node: string | undefined) => void }) {
  const { total, parts, left } = stage;
  const bar = useRef<HTMLDivElement>(null);
  /** Being moved: the bar keeps its scale under the hand. */
  const [held, setHeld] = useState<{ readonly max: number; readonly left: number } | undefined>();
  /** `rests`: with the keys, and not sent yet. */
  const [set, setSet] = useState<{ readonly left: number; readonly was: number | undefined; readonly rests?: true } | undefined>();
  const resting = useRef<number | undefined>(undefined);
  const due = useRef<(() => void) | undefined>(undefined);
  // Left before the keys rest, what they set is sent all the same.
  useEffect(
    () => () => {
      window.clearTimeout(resting.current);
      due.current?.();
    },
    [],
  );
  // What was set stands until the host says how much is left.
  if (set !== undefined && set.rests !== true && set.was !== left) setSet(undefined);
  const rest = held?.left ?? set?.left ?? left;
  const scale = scaleOf(total, rest);
  const max = held?.max ?? scale.max;
  const told = useRef(left);
  told.current = left;
  const send = (value: number): void => {
    setSet({ left: value, was: told.current });
    // None at all is no budget the host knows: with one token it ends before the next question.
    void actions.setBudget(session, Math.max(1, value)).then((taken) => taken || setSet(undefined));
  };
  const moved = (clientX: number, from: number): number => {
    const { left: start, width } = bar.current!.getBoundingClientRect();
    return rounded(Math.max(0, ((clientX - start) / width) * from - total));
  };
  return (
    <div className="st-meter" data-budget={rest === undefined ? undefined : ''} data-spent={rest === 0 ? '' : undefined}>
      <div className="st-bar" ref={bar}>
        {parts.map((part, n) =>
          part.tokens === 0 ? null : (
            <i
              key={part.key}
              className="st-part"
              data-part={part.key}
              data-at={at === part.key ? '' : undefined}
              title={`${part.name} · ${t('{n} token', { n: counted(part.tokens) })}`}
              style={{ flexGrow: part.tokens / max, '--ink': `${String(inkOf(n, parts.length))}%` } as CSSProperties}
              onPointerEnter={() => point(part.key)}
              onPointerLeave={() => point(undefined)}
            />
          ),
        )}
        <s style={{ flexGrow: Math.max(0, 1 - total / max) }} />
      </div>
      {rest === undefined ? null : (
        <button
          type="button"
          className="st-mark"
          role="slider"
          aria-label={t('剩余用量')}
          aria-valuemin={0}
          aria-valuemax={Math.round(max - total)}
          aria-valuenow={rest}
          aria-valuetext={t('{n} token', { n: tokens(rest) })}
          title={t('拖动设置剩余用量（token）')}
          data-held={held === undefined ? undefined : ''}
          style={{ '--at': Math.min(1, (total + rest) / max) } as CSSProperties}
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            setHeld({ max, left: rest });
          }}
          onPointerMove={(event) => held !== undefined && setHeld({ ...held, left: moved(event.clientX, held.max) })}
          onPointerUp={() => {
            if (held === undefined) return;
            setHeld(undefined);
            if (held.left !== rest || held.left !== left) send(held.left);
          }}
          onPointerCancel={() => setHeld(undefined)}
          onKeyDown={(event) => {
            const by = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
            if (by === undefined) return;
            event.preventDefault();
            const value = nudged(rest, by, max);
            setSet({ left: value, was: left, rests: true });
            window.clearTimeout(resting.current);
            due.current = () => {
              due.current = undefined;
              send(value);
            };
            resting.current = window.setTimeout(() => due.current?.(), REST_MS);
          }}
        >
          <span>{t('剩余 {n}', { n: tokens(rest) })}</span>
        </button>
      )}
    </div>
  );
}

function Foot({ stage, session, title, write }: { readonly stage: Standing; readonly session: string; readonly title: string; readonly write: (session: string) => void }) {
  const { parts, went, left } = stage;
  const now = bench.use((all) => all.doing[session]);
  const [busy, setBusy] = useState(false);
  const since = stage.since;
  // Stopped, or gone on: the next key is for the turn that is there then.
  useEffect(() => setBusy(false), [stage.state, since]);
  const crewed = stage.own !== undefined;
  const facts = [
    ...(crewed ? [[t('主会话'), stage.own!], [t('{n} 个成员', { n: parts.length - 1 }), stage.total - stage.own!]] : parts.map((part) => [part.name, part.tokens])).map(([name, n]) => (
      <span key={name} className="num">
        <b>{name}</b> {counted(n as number)}
      </span>
    )),
    ...[
      now?.goal === undefined ? undefined : goalPill({ text: now.goal.text, budget: now.goal.budget, state: now.goal.state, from: 0 }, now.goal.used),
      now?.todo === undefined ? undefined : t('待办 {done}/{all}', { done: now.todo.done, all: now.todo.all }),
      now?.jobs === undefined ? undefined : t('{n} 条后台命令', { n: now.jobs }),
    ].flatMap((fact) => (fact === undefined ? [] : [<span key={fact} className="num">{fact}</span>])),
  ];
  const act = (run: () => Promise<boolean>) => (): void => {
    setBusy(true);
    void run().then((done) => done || setBusy(false));
  };
  const on = went !== undefined && stage.state === 'over' && (went.cut === true || went.state === 'stopped' || went.state === 'budget');
  return (
    <div className="st-foot">
      <span className="st-facts">{facts}</span>
      <span className="st-acts">
        {stage.state === 'over' && went?.state === 'budget' && went.capped !== true ? (
          <button type="button" className="btn quiet small" data-act="budget" onClick={() => openIn(session, 'budget')}>
            {t('调整上限')}
          </button>
        ) : null}
        <SayKey session={session} title={title} alone onPress={() => write(session)} />
        {stage.stops ? (
          <button type="button" className="btn quiet small" data-act="stop" disabled={busy} onClick={act(() => actions.stop(session))}>
            {t('停止')}
          </button>
        ) : on ? (
          <button type="button" className="btn primary small" data-act="go-on" disabled={busy || left === 0} title={left === 0 ? t('已达到用量上限，提高后可继续') : undefined} onClick={act(() => goOn(session, went.cut === true))}>
            {t('继续|turn')}
          </button>
        ) : null}
      </span>
    </div>
  );
}

/** `rows`: what of this session waits for the person, those answered a moment ago among them while they are held (`still.ts`). */
export function Stage({ session, rows, saying }: { readonly session: string; readonly rows: readonly WaitingRow[]; readonly saying: Saying }) {
  const stage = stageOf({ ...useAtWork(session), rows });
  const summary = useStore((state) => state.summaries.find((one) => one.id === session));
  const project = summary?.project ?? '';
  const branch = useGitState(project)?.branch;
  const [measure, width] = useWidth();
  const root = useRef<HTMLDivElement>(null);
  const dropped = useDropped(session, saying.open);
  const [at, point] = useState<string | undefined>();
  const { shown, more } = shownOf(stage.nodes);
  const { went } = stage;
  const result = went !== undefined && stage.state === 'over';
  const ended = stage.over ?? summary?.last?.at;
  const way = wayOf(width, [...shown.map((node) => shareOf(node)), ...(result ? [RESULT] : [])]);
  const wide = Math.max(0, width - 32);

  /** How a card stands that waits for the person, or is over: a member by itself, what the session reached for with its turn. */
  const dotOn = ({ ask, slim, member }: StageNode): string | undefined => (ask !== undefined ? 'waiting' : !slim ? undefined : member === undefined ? stage.dot : dotOf(standsOf(member, false)));
  useLines(root, [...stage.nodes.map((node) => ({ node: node.key, sign: node.slim ? OVER : `${node.steps.at(-1)?.id ?? ''} ${node.member?.latest?.text ?? ''}`, dot: dotOn(node) })), ...(result ? [{ node: 'result', sign: OVER, ahead: true }] : [])]);

  const cards = shown.map((node) => <Card key={node.key} node={node} stage={stage} session={session} project={project} at={at} point={point} most={way === 'down' && shown.filter((one) => !one.slim).length > 4 ? 1 : 3} />);
  return (
    <section className="st-box" data-sec="stage" data-of={session} data-state={stage.state} data-to={dropped.over ? '' : undefined} aria-label={called(summary)} ref={measure} {...dropped.on}>
      <div className="st-in" data-way={way} data-many={shown.filter((one) => !one.slim).length > 4 ? '' : undefined} data-at={at === undefined ? undefined : ''} ref={root}>
        <canvas aria-hidden="true" />
        <div className="st-top">
          <div className="st-what">
            <button type="button" className="ell" data-act="open" title={t('打开会话')} onClick={() => void actions.open(session)}>
              {called(summary)}
            </button>
            <small className="ell">
              {[projectName(summary?.belongs ?? project), branch].filter((one) => one !== undefined && one !== '').join(' · ')}
              {stage.since === undefined ? null : (
                <>
                  {' · '}
                  {stage.state === 'waiting' && !stage.live && ended !== undefined ? <At at={ended} /> : <Clock since={stage.since} over={stage.live ? undefined : ended} />}
                </>
              )}
            </small>
            <SaidLast said={stage.person} asks={rows.some((one) => one.kind === 'key')} />
            <span className="sr" role="status">
              {stage.state === 'waiting' ? stage.now : stage.word}
            </span>
          </div>
          <div className="st-lead" data-at={at === 'lead' ? '' : undefined} onPointerEnter={() => point('lead')} onPointerLeave={() => point(undefined)}>
            <i className="st-glow" aria-hidden="true" />
            <span className={stage.state === 'over' && stage.dot === 'ok' ? 'st-tile done' : 'st-tile'}>{stage.state === 'over' && stage.dot === 'ok' ? <Icon name="check" /> : <i className={`dot ${stage.state === 'waiting' ? (stage.live ? 'running' : 'hold') : stage.dot}`} role="img" aria-label={stage.word} />}</span>
            <span className="st-name">
              <b>{stage.own === undefined ? t('Agent') : t('主会话')}</b>
              <small className="ell" title={stage.now}>
                {stage.now}
              </small>
            </span>
            {stage.own === undefined ? <Lasts lasted={stage.lasted} /> : <b className="num st-n">{counted(stage.own)}</b>}
          </div>
          <div className="st-sum">
            {stage.total === 0 ? null : (
              <>
                <small>{t('本轮 token')}</small>
                <Wheel n={stage.total} className="big" />
              </>
            )}
          </div>
        </div>
        <div className="st-nodes" style={{ '--wide': `${String(wide)}px` } as CSSProperties}>
          {cards}
          {result ? <Result key="result" went={went} session={session} project={project} /> : null}
        </div>
        {more === 0 ? null : (
          <button type="button" className="link st-more" data-act="members" onClick={() => openIn(session, 'members')}>
            {t('另有 {n} 个成员已结束', { n: more })}
          </button>
        )}
        <Meter stage={stage} session={session} at={at} point={point} />
        <div className="st-last" data-write={saying.on === session ? '' : undefined}>
          <Foot stage={stage} session={session} title={called(summary)} write={saying.open} />
          {saying.on === session ? <Say session={session} asks={rows[0]?.kind} leave={() => saying.leave(session)} back={() => saying.back(session)} /> : null}
        </div>
      </div>
    </section>
  );
}
