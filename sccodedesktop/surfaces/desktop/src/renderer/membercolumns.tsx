/**
 * Members side by side, each at its own record: what it said, its steps as they are made, what a command prints, and a
 * field to say more to it. Those at work have a column each; the others stand in one list, those in line first, and a press
 * gives one of them a column too. One that ends keeps its column until another begins and takes the place.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';

import type { MemberView } from '@sccode/session/protocol';

import type { Card } from './answering.ts';
import { AgentWords } from './conversation.tsx';
import { Waiting } from './controls.tsx';
import { PathName } from './filechange.tsx';
import { keepAtEnd } from './follow.ts';
import type { MemberRecord } from './followed.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useKept } from './kept.ts';
import { useMemberRecord } from './memberrecord.ts';
import { comingKey, placesOf, rowsOf } from './memberrows.ts';
import { cameTo, factsOf, madeFor, standing, stopMember, Tell, ToCard, Took } from './members.tsx';
import { causeOf } from './problems.ts';
import { transcriptOf, turnsNow } from './steady.ts';
import { StepRow } from './steps.tsx';
import { useModelTitle } from './modeltitle.ts';
import { actions, type SessionState } from './store.ts';

/** This many rows of a record are drawn at first, and as many more each time its beginning is scrolled to. */
const ROWS = 60;
/** With none at work and none chosen, this many of the last that ended are open. */
const LAST = 2;
/** Files of one that ended, listed under what it said. */
const FILES = 3;

/** One answer of its, from the first words that come in to its place in the record. */
const Said = memo(function Said({ text, streaming }: { readonly text: string; readonly streaming: boolean }) {
  return (
    <li>
      <AgentWords text={text} streaming={streaming} />
    </li>
  );
});

/** Its record, followed; the columns beside it and the field under it are not drawn for what comes in. */
function Recorded({ session, project, asking }: { readonly session: string; readonly project: string; readonly asking: Card | undefined }) {
  const { record, problem } = useMemberRecord(session);
  if (record !== undefined) return <Rows session={session} project={project} record={record} asks={asking !== undefined} answers={asking !== undefined && asking.kind !== 'key'} />;
  return problem !== undefined ? (
    <p className="mc-note" role="alert">
      {t('未能打开会话：{error}', { error: causeOf(problem) })}
    </p>
  ) : (
    <div className="mc-record">
      <Waiting />
    </div>
  );
}

function Rows({ session, project, record, asks, answers }: { readonly session: string; readonly project: string; readonly record: MemberRecord; /** It waits for the person: for a yes, or an answer. */ readonly asks: boolean; readonly answers: boolean }) {
  const { lines, running, words, thinking, unsaved } = record;
  const { turns } = transcriptOf(lines);
  const rows = useMemo(() => rowsOf(turnsNow(turns, running, unsaved), unsaved), [turns, running, unsaved]);
  const [shown, setShown] = useState(ROWS);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => (box.current === null ? undefined : keepAtEnd(box.current)), []);
  // The same elements while words come in: none of what is before them is even looked at.
  const before = useMemo(
    () =>
      rows.slice(-shown).map((row) =>
        row.kind === 'step' ? (
          <StepRow key={row.key} call={row.call} session={session} project={project} live={row.live} asking={asks} awaited="" answers={answers} prints />
        ) : row.kind === 'said' ? (
          <Said key={row.key} text={row.text} streaming={false} />
        ) : (
          <li key={row.key} className={row.kind === 'note' ? `mc-note${row.bad ? ' bad' : ''}` : 'mc-told'} title={row.kind === 'told' ? row.text : undefined}>
            {row.kind === 'told' ? <><b>{row.who === 'lead' ? t('主会话') : t('用户|said')}</b> </> : null}
            {row.text}
          </li>
        ),
      ),
    [rows, shown, session, project, asks, answers],
  );
  const last = rows.at(-1);
  const now =
    words.trim() !== '' ? (
      <Said key={comingKey(turns)} text={words.trimStart()} streaming />
    ) : running && !(last?.kind === 'step' && last.call.result === undefined) ? (
      <li key="now" className="mc-note">
        <i className="spin" />
        {thinking ? t('思考中') : t('正在等待模型')}
      </li>
    ) : null;
  return (
    <div className="mc-record" ref={box} role="log" aria-live="off" aria-label={t('过程')} tabIndex={0} onScroll={(event) => shown < rows.length && event.currentTarget.scrollTop < 240 && setShown(shown + ROWS)}>
      <ol className="stretch">{[...before, now]}</ol>
    </div>
  );
}

function Column({ session, member, asking, onAway }: { readonly session: SessionState; readonly member: MemberView; readonly asking: Card | undefined; /** It can be put away: it has ended. */ readonly onAway: (() => void) | undefined }) {
  const titled = useModelTitle();
  const { state, dot, word, why } = standing(member, asking);
  return (
    <section className="mc" data-member={member.name} data-session={member.session} data-state={state} aria-label={member.name}>
      <header>
        <span className="slot">
          <i className={`dot ${dot}`} />
        </span>
        <button type="button" className="mb-name" data-act="view" title={t('在标签中打开')} onClick={() => void actions.open(member.session)}>
          {member.name}
        </button>
        <span className="mb-end">
          {asking === undefined ? null : <ToCard asking={asking} />}
          {word === undefined ? null : (
            <span className={state === 'failed' ? 'bad' : undefined} title={why}>
              {word}
            </span>
          )}
          <Took member={member} />
        </span>
        {member.working ? (
          <button type="button" className="btn quiet small" data-act="stop" onClick={() => stopMember(member)}>
            {t('停止')}
          </button>
        ) : (
          <button type="button" className="icon" data-act="away" aria-label={t('收起 {name}', { name: member.name })} title={t('收起')} onClick={onAway}>
            <Icon name="x" />
          </button>
        )}
        <p className="mb-task" title={madeFor(member)}>
          {madeFor(member).trim().split('\n')[0]}
        </p>
        <p className="mc-facts" title={member.edited.join('\n')}>
          {[...factsOf(member, titled), ...(member.edited.length === 0 ? [] : [t('修改 {n} 个文件', { n: member.edited.length })])].join(' · ')}
        </p>
      </header>
      <Recorded session={member.session} project={session.project} asking={asking} />
      <Tell lead={session.id} member={member} always />
    </section>
  );
}

/** Those without work in hand, one kind of them: a press gives one a column, or takes it away. */
function Others({ title, members, open, onPick }: { readonly title: string; readonly members: readonly MemberView[]; readonly open: ReadonlySet<string>; readonly onPick: (session: string) => void }) {
  const titled = useModelTitle();
  if (members.length === 0) return null;
  return (
    <section aria-label={title}>
      <header>
        <b>{title}</b>
        <span className="mb-end">{members.length}</span>
      </header>
      <ul>
        {members.map((member) => {
          const { state, dot, word } = standing(member, undefined);
          const said = cameTo(member);
          return (
            <li key={member.session}>
              <button type="button" data-member={member.name} data-state={state} aria-pressed={open.has(member.session)} onClick={() => onPick(member.session)}>
                <span className="slot">
                  <i className={`dot ${dot}`} />
                </span>
                <b>{member.name}</b>
                <span className="mb-end">
                  {word === undefined || state === 'line' ? null : <span className={state === 'failed' ? 'bad' : undefined}>{word}</span>}
                  <Took member={member} />
                </span>
                <span className="mc-task">{madeFor(member).trim().split('\n')[0]}</span>
                {said === undefined ? null : <span className="mc-said">{said}</span>}
                {member.edited.slice(0, FILES).map((path) => (
                  <span key={path} className="mc-file">
                    <PathName path={path} />
                  </span>
                ))}
                {member.edited.length <= FILES ? null : <span className="mc-task">{t('还有 {n} 个', { n: member.edited.length - FILES })}</span>}
                {state === 'line' ? null : <span className="mc-task">{factsOf(member, titled).join(' · ')}</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

interface Places {
  /** Whose the columns are, in their order. */
  readonly places: readonly string[];
  /** Those a press gave one: it is taken away by a press too. */
  readonly chosen: readonly string[];
}
const EMPTY: Places = { places: [], chosen: [] };

export function MemberColumns({ session, members, asking }: { readonly session: SessionState; readonly members: readonly MemberView[]; readonly asking: (name: string) => Card | undefined }) {
  const [kept, setKept] = useKept<Places | undefined>(`columns:${session.id}`, undefined);
  const box = useRef<HTMLDivElement>(null);
  const working = members.filter((one) => one.working && one.inLine !== true).map((one) => one.session);
  const [inLine, ended] = [members.filter((one) => one.working && one.inLine === true), members.filter((one) => !one.working)];
  const { places, chosen } = kept ?? (working.length > 0 ? EMPTY : { places: ended.slice(-LAST).map((one) => one.session), chosen: [] });
  const next = placesOf(places, working, (one) => chosen.includes(one) || box.current?.querySelector(`.mc[data-session="${CSS.escape(one)}"]:is(:hover, :focus-within)`) != null);
  // Whose place it is stays decided: another reading, with the pointer elsewhere, does not move it.
  useLayoutEffect(() => {
    if (next !== places) setKept({ places: next, chosen });
  });
  const open = new Set(next);
  const pick = (one: string): void => setKept(open.has(one) ? { places: next.filter((other) => other !== one), chosen: chosen.filter((other) => other !== one) } : { places: [...next, one], chosen: [...chosen, one] });
  return (
    <div className="mcs" ref={box}>
      {next.flatMap((one) => {
        const member = members.find((other) => other.session === one);
        return member === undefined ? [] : [<Column key={one} session={session} member={member} asking={asking(member.name)} onAway={working.includes(one) ? undefined : () => pick(one)} />];
      })}
      {inLine.length + ended.length === 0 ? null : (
        <div className="mc-over">
          <Others title={t('排队中')} members={inLine} open={open} onPick={pick} />
          <Others title={t('已结束')} members={ended} open={open} onPick={pick} />
        </div>
      )}
    </div>
  );
}
