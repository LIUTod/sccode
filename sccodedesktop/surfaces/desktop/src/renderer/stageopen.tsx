/**
 * What a session's line on the workbench opens to (`stageall.tsx`): what is asked and its answers; its members, or where
 * it has none its latest steps, with the list and the files, while it works; what came of it once it is over. From here
 * to its conversation, to its changes, and to all that goes on in it (`stage.tsx`).
 */

import { memo, useEffect, useMemo, useRef, useState } from 'react';

import { step } from '@sccode/session/words';

import { AskBody } from './askrow.tsx';
import type { Doings, WaitingRow } from './benchrows.ts';
import { within } from './changed.ts';
import { IN_LINE, isGoing } from './crewview.ts';
import { endedWell } from './endwords.ts';
import { failureWords } from './failures.ts';
import { shownPath } from './foldername.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { MidPath } from './midpath.tsx';
import { getPrefs } from './prefs.ts';
import type { Shape } from './stagelines.ts';
import { servers, workIn } from './servers.ts';
import { Clock, goOn, openIn, OVER, Steps, useLines } from './stageparts.tsx';
import { asCall, onFile, type Mate, type SessionCard } from './stagerows.ts';
import { stateOf } from './stepview.ts';
import { actions } from './store.ts';
import type { Answers } from './wentof.ts';

/** So many steps, and so many files by their names; the others are counted. */
const [STEPS, FILES] = [5, 4];

interface File {
  readonly path: string;
  readonly added?: number | undefined;
  readonly removed?: number | undefined;
}
function Files({ files, all, project }: { readonly files: readonly File[]; readonly all: number; readonly project: string }) {
  const shown = files.slice(0, FILES);
  return (
    <ul className="st-files">
      {shown.map(({ path, added, removed }) => (
        <li key={path}>
          <Icon name="doc" />
          <MidPath path={within(path, project)} title={shownPath(path)} className="st-path" />
          {added === undefined || added === 0 ? null : <span className="add num">+{added}</span>}
          {removed === undefined || removed === 0 ? null : <span className="del num">−{removed}</span>}
        </li>
      ))}
      {all > shown.length ? <li className="more">{t('另有 {n} 个文件', { n: all - shown.length })}</li> : null}
    </ul>
  );
}

/**
 * Which of the members were given a task while the line of their session was there to be looked at, each told once: one
 * that was at work before that, or while the line was closed, is no news as it is seen.
 */
export function useFresh(mates: readonly Mate[]): ReadonlySet<string> {
  const [from] = useState(() => new Date().toISOString());
  const known = useRef(new Set<string>());
  const taskOf = ({ key, began }: Mate): string => `${key} ${began ?? ''}`;
  useEffect(() => mates.forEach((one) => known.current.add(taskOf(one))));
  return new Set(mates.filter((one) => isGoing(one) && one.began !== undefined && one.began > from && !known.current.has(taskOf(one))).map(({ key }) => key));
}

/** From the session's own sign down to each of its members, as the stage goes down to its sessions. */
const LIMBS: Shape = { lead: '.st-tile', node: 'mate', row: '.st-mate', ink: '.st-ink', glow: '.st-glow', inset: 14, bend: 8, way: 'down' };
interface MemberProps {
  readonly mate: Mate;
  readonly project: string;
}
/** What it is at, and for how long; ended, how long it took, and how it ended where that was not well. Drawn again only as that changes: they are all told of with each step of one. */
const Member = memo(function Member({ mate, project }: MemberProps) {
  const { key, name, state, dot, word, step: at, began, over } = mate;
  const going = isGoing(mate);
  const { verb, object } = at === undefined ? { verb: t('正在开始'), object: '' } : step(at, project, getPrefs().language, stateOf(at, true) !== 'running');
  return (
    <li className="st-mate" data-mate={key} data-state={state} data-slim={going ? undefined : ''}>
      <i className="st-glow" aria-hidden="true" />
      <i className={`dot ${dot}`} {...(word === undefined ? { role: 'img', 'aria-label': state === 'waiting' ? t('待处理') : going ? t('运行中') : t('已完成') } : { 'aria-hidden': true })} />
      <b className="ell" title={name}>
        {name}
      </b>
      <span className="st-does" data-how={dot}>
        {word !== undefined ? (
          <span title={state === 'line' ? t(IN_LINE) : undefined}>{word}</span>
        ) : !going ? null : (
          <>
            <span>{verb}</span>
            {object === '' ? null : (
              <>
                {' '}
                <em title={object}>{onFile(at!) ? <MidPath path={object} title={object} className="st-path" /> : object}</em>
              </>
            )}
          </>
        )}
      </span>
      {began === undefined || state === 'line' || (!going && over === undefined) ? null : <Clock since={began} over={over} />}
    </li>
  );
}, same);
function same(a: MemberProps, b: MemberProps): boolean {
  return a.project === b.project && JSON.stringify(a.mate) === JSON.stringify(b.mate);
}
/** The members, a line to each; under them what the session has done itself since. `fresh`: those that have only now come. */
function Members({ card: { key: session, mates, others, own }, fresh, project }: { readonly card: SessionCard; readonly fresh: ReadonlySet<string>; readonly project: string }) {
  const root = useRef<HTMLElement | null>(null);
  useLines(root, mates.map(({ key, sign, dot }) => ({ node: key, sign: sign ?? OVER, dot, fresh: fresh.has(key) })), LIMBS);
  return (
    <div className="st-crew">
      <canvas className="st-ink" aria-hidden="true" ref={(ink) => void (root.current = ink?.closest<HTMLElement>('.st-card') ?? root.current)} />
      <ol className="st-mates" aria-label={t('成员')}>
        {mates.map((mate) => (
          <Member key={mate.key} mate={mate} project={project} />
        ))}
        {others === undefined ? null : (
          <li className="st-mate-more">
            <button type="button" className="link" data-act="members" onClick={() => openIn(session, 'members')}>
              {[...(others.over === 0 ? [] : [t('另有 {n} 个成员已结束', { n: others.over })]), ...(others.inLine === 0 ? [] : [t('{n} 个成员排队中', { n: others.inLine })])].join(' · ')}
            </button>
          </li>
        )}
      </ol>
      {own.length === 0 ? null : <Steps steps={own} live project={project} most={Math.max(2, STEPS - mates.length)} />}
    </div>
  );
}

/** The servers a session works on stand among its members: a line to each, and the light along it as a command begins there. */
function useMachines(doing: Doings[string] | undefined): readonly Mate[] {
  const list = servers.use((now) => now.list);
  return useMemo(() => {
    const at = workIn(doing);
    return list.flatMap(({ name }): Mate[] => {
      if (doing?.servers?.includes(name) !== true) return [];
      const step = at.get(name);
      const its = { key: `server ${name}`, name, state: 'running' } as const;
      return [step === undefined ? { ...its, dot: 'ok', word: t('已接入') } : { ...its, dot: 'running', step: asCall(step), sign: step.id, ...(step.began === undefined ? {} : { began: step.began }) }];
    });
  }, [list, doing]);
}

interface InsideProps {
  readonly card: SessionCard;
  readonly fresh: ReadonlySet<string>;
  readonly doing: Doings[string] | undefined;
  readonly went: Answers | undefined;
  readonly project: string;
  readonly look: (session: string) => void;
}
export function Inside({ card, fresh, doing, went, project, look }: InsideProps) {
  const { key: session, ask, slim, steps, state } = card;
  const machines = useMachines(slim ? undefined : doing);
  const more = (
    <button type="button" className="btn plain small" data-act="look" onClick={() => look(session)}>
      {t('详情')}
    </button>
  );
  if (ask !== undefined) return <Asked ask={ask} project={project} more={more} />;
  const near = slim ? [] : (doing?.todo?.near ?? []);
  const edited: readonly File[] = slim ? (went?.files?.first ?? []) : (doing?.files ?? []).map((path) => ({ path }));
  const count = slim ? (went?.files?.count ?? 0) : edited.length;
  const files = edited.length === 0 ? null : <Files files={edited} all={count} project={project} />;
  return (
    <div className="st-open" data-kind={slim ? 'over' : 'works'}>
      {slim && card.mates.length === 0 ? (
        <Came went={went} />
      ) : card.mates.length + machines.length > 0 ? (
        <Members card={{ ...card, mates: [...card.mates, ...machines] }} fresh={fresh} project={project} />
      ) : steps.length === 0 ? (
        <p className="st-word">{card.rests}</p>
      ) : (
        <Steps steps={steps} live project={project} most={STEPS} />
      )}
      {near.length === 0 && files === null ? null : (
        <div className="st-beside">
          {near.length === 0 ? null : (
            <ul className="st-list" aria-label={t('待办')}>
              {near.map(({ text, state: how }, n) => (
                <li key={n} data-state={how}>
                  {how === 'done' ? <Icon name="check" /> : <i aria-hidden="true" />}
                  <span className="ell" title={text}>
                    {text}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {files}
        </div>
      )}
      <Keys key={state} session={session} went={slim ? went : undefined} files={count}>
        {more}
      </Keys>
    </div>
  );
}

const Asked = ({ ask, project, more }: { readonly ask: WaitingRow; readonly project: string; readonly more: React.ReactNode }) => (
  <div className="st-open" data-kind="asks">
    <AskBody key={ask.key} row={ask} project={project} stage more={more} />
  </div>
);

/** What it said at the end, or why there is none. */
function Came({ went }: { readonly went: Answers | undefined }) {
  if (went === undefined) return null;
  const failed = went.state === 'failed' ? t(failureWords(went.failure, went.error).title) : undefined;
  const words = failed ?? went.said;
  if (words !== undefined) return <p className="st-came">{words}</p>;
  return went.files === undefined && endedWell(went) ? <p className="st-came none">{t('本轮没有文字回复')}</p> : null;
}

function Keys({ session, went, files, children }: { readonly session: string; readonly went: Answers | undefined; readonly files: number; readonly children: React.ReactNode }) {
  const [busy, setBusy] = useState(false);
  useEffect(() => setBusy(false), [session]);
  const left = went?.budget === undefined ? undefined : Math.max(0, went.budget.tokens - went.budget.spent);
  const on = went !== undefined && (went.cut === true || went.state === 'stopped' || went.state === 'budget');
  return (
    <div className="st-acts">
      {!on ? null : (
        <button
          type="button"
          className="btn primary small"
          data-act="go-on"
          disabled={busy || left === 0}
          title={left === 0 ? t('已达到用量上限，提高后可继续') : undefined}
          onClick={() => {
            setBusy(true);
            void goOn(session, went.cut === true).then((done) => done || setBusy(false));
          }}
        >
          {t('继续|turn')}
        </button>
      )}
      {went?.state !== 'budget' || went.capped === true ? null : (
        <button type="button" className="btn quiet small" data-act="budget" onClick={() => openIn(session, 'budget')}>
          {t('调整上限')}
        </button>
      )}
      {files === 0 ? null : (
        <button type="button" className="btn quiet small" data-act="changes" onClick={() => (went === undefined ? openIn(session, 'changes') : void actions.openAt(session, went.turn.n).then(() => actions.showTool(session, 'changes')))}>
          {t('查看改动')}
          <span className="num">{files}</span>
        </button>
      )}
      <button type="button" className="btn quiet small" data-act="open" onClick={() => void actions.open(session)}>
        {t('打开会话')}
      </button>
      {children}
    </div>
  );
}
