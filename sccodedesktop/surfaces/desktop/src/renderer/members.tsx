/**
 * The members of the session in front: agents its model made for a task. Each at work with its latest steps, the one
 * under way last and how long it takes; each that ended with what it came to. A press opens its whole process; more can
 * be said to it (into the turn it is at, or a new one), and it can be stopped. Where there is room they stand side by
 * side, each at its own record (`membercolumns.tsx`). How they stand comes from the host as it changes (`members` notices).
 */

import { useEffect, useMemo, useRef } from 'react';

import type { MemberView } from '@sccode/session/protocol';
import { plainLine } from '@sccode/session/titles';

import { askedWords, cardsOf, type Card } from './answering.ts';
import { lookAt } from './approve.tsx';
import { askedFor, KEY_WHAT } from './approving.ts';
import { WAITING_DOTS, WAITING_TAGS } from './benchrows.ts';
import { within } from './changed.ts';
import { Empty } from './controls.tsx';
import { IN_LINE } from './crewview.ts';
import { endedWell, endWord } from './endwords.ts';
import { FAILURES } from './failures.ts';
import { AGAIN } from './crewtree.tsx';
import { t } from './i18n.ts';
import { keep, keptAt, useKept } from './kept.ts';
import { askedLine } from './keyed.ts';
import { Lately } from './lately.tsx';
import { MemberColumns } from './membercolumns.tsx';
import { NEARLY, percent, tokens } from './meters.ts';
import { MODES } from './modes.ts';
import { toggleSmallWindow } from './panels.tsx';
import { usePurse } from './purse.ts';
import { useWidth } from './review.ts';
import { useInside, useSeconds, useStill } from './still.ts';
import { goneOn, tookOf } from './stepview.ts';
import { useModelTitle } from './modeltitle.ts';
import { actions, useStore, type SessionState } from './store.ts';

const NONE: readonly MemberView[] = [];
/** More than this many at work: two steps of each instead of three, so that all of them stay in view. */
const FEW = 4;
/** From here two of them stand beside each other. */
const WIDE = 640;

/** Those at work first, then those in line, then those that ended. */
const rank = (member: MemberView): number => (!member.working ? 2 : member.inLine === true ? 1 : 0);

export type Standing = { readonly state: 'running' | 'line' | 'waiting' | 'done' | 'stopped' | 'budget' | 'failed' | 'new'; readonly dot: string; /** Said where the dot and the time do not say it. */ readonly word?: string; readonly why?: string };

export function standing(member: MemberView, asking: Card | undefined): Standing {
  if (asking !== undefined) return { state: 'waiting', dot: WAITING_DOTS[asking.kind] };
  if (member.inLine === true) return { state: 'line', dot: 'unread', word: t('排队中'), why: t(IN_LINE) };
  if (member.working) return { state: 'running', dot: 'running' };
  if (member.ended === 'done' || member.ended === 'cut') {
    const end = { state: member.ended, left: member.left };
    return endedWell(end) ? { state: 'done', dot: 'ok' } : { state: 'done', dot: 'unread', word: endWord(end) };
  }
  if (member.ended === 'stopped') return { state: 'stopped', dot: 'unread', word: t('已停止') };
  if (member.ended === 'budget') return { state: 'budget', dot: 'unread', word: t('预算已用完') };
  if (member.ended === 'lost') return { state: 'stopped', dot: 'unread', word: t('已中断') };
  return member.ended === undefined ? { state: 'new', dot: 'unread', word: t('未开始') } : { state: 'failed', dot: 'bad', word: t('未完成') };
}

/** What it was made for: what the row is of, whatever it was told since. */
export const madeFor = (member: MemberView): string => member.first ?? member.task;
/** What it was told last, after that, and by whom. */
export function ToldLast({ member: { latest } }: { readonly member: MemberView }) {
  if (latest === undefined) return null;
  return (
    <p className="mb-said" data-told={latest.who}>
      <span title={latest.text}>
        <b>{latest.who === 'lead' ? t('主会话') : t('你|said')}</b> {t(AGAIN[latest.joins ? 'joins' : 'goesOn'])}{t('：')}{latest.text.split('\n')[0]}
      </span>
    </p>
  );
}

/** What it came to, in a line. */
export const cameTo = (member: MemberView): string | undefined => (member.failure === undefined ? (member.last === undefined ? undefined : plainLine(member.last, 200) || undefined) : t(FAILURES[member.failure].title));

/** By what it works, how far it is and what it spent. */
export const factsOf = (member: MemberView, titled: (name: string) => string): readonly string[] =>
  [
    member.model === undefined ? undefined : titled(member.model),
    member.folder === undefined ? undefined : t('文件夹 {folder}', { folder: member.folder }),
    t('{n} 步', { n: member.steps }),
    t('{n} token', { n: tokens(member.tokens) }),
    // What each step reads again is most of it: without that said, it reads as so much work done.
    member.cached === 0 ? undefined : t('缓存 {n}%', { n: percent(member.cached / member.tokens) }),
  ].filter((fact) => fact !== undefined);

/** How long it has been at it, each second; how long it took. */
export function Took({ member }: { readonly member: MemberView }) {
  const { began, over, working, inLine } = member;
  const goes = working && inLine !== true && began !== undefined;
  useSeconds(goes);
  if (goes) return <time>{goneOn(Date.now() - Date.parse(began))}</time>;
  return began === undefined || over === undefined || working ? null : <time>{tookOf(Date.parse(over) - Date.parse(began))}</time>;
}

function For({ began }: { readonly began: string | undefined }) {
  useSeconds();
  if (began === undefined) return null;
  return <span className="mb-for">{goneOn(Date.now() - Date.parse(began))}</span>;
}

/** It waits for the person: to the card over the input. */
export const ToCard = ({ asking }: { readonly asking: Card }) => (
  <button type="button" className="link mb-ask" onClick={() => lookAt(asking.questions[0].question)}>
    {t(WAITING_TAGS[asking.kind])}
  </button>
);

/** What it waits for, where none of its steps says so: the thing a key is asked for, or the question itself. */
export function Awaited({ asking, project }: { readonly asking: Card; readonly project: string }) {
  if (asking.kind !== 'key') return <>{askedWords(asking)}</>;
  const { text, change } = asking.questions[0];
  const { what, subject } = askedFor(text);
  const thing = change === undefined ? askedLine({ what, subject }) : within(change.path, project);
  return (
    <>
      {t(KEY_WHAT[what])} {thing === '' ? null : <code>{thing}</code>}
    </>
  );
}

export const stopMember = (member: MemberView): void => void actions.stop(member.session);

/** What is said to it: the words stay while they are written, wherever its row goes meanwhile. `always`: the field is there without being asked for. */
export function Tell({ lead, member, always = false }: { readonly lead: string; readonly member: MemberView; readonly always?: boolean }) {
  const field = `tell:${member.session}`;
  const [telling, setTelling] = useKept<string | undefined>(field, undefined);
  const words = useRef<HTMLTextAreaElement>(null);
  const stood = useRef(false);
  const written = telling ?? '';
  useEffect(() => {
    const box = words.current;
    // Asked for, it takes the keys; put in another place as it ended, it had them and they are nowhere.
    const nowhere = document.activeElement === null || document.activeElement === document.body;
    if (always || box === null || !(nowhere || (!stood.current && telling === ''))) return void (stood.current = true);
    stood.current = true;
    box.focus({ preventScroll: true });
    box.setSelectionRange(box.value.length, box.value.length);
  }, [member.working]);
  const close = (): void => {
    setTelling(undefined);
    if (always) words.current?.blur();
  };
  const send = (): void => {
    const said = written.trim();
    if (said === '') return;
    close();
    void actions.tellMember(lead, member.session, said).then((told) => {
      if (told) return;
      // Not taken: in the field again, after what has been written there since.
      const now = keptAt<string>(field)?.trimEnd() ?? '';
      keep(field, now === '' ? said : `${now}\n${said}`);
    });
  };
  return (
    <div className="mb-tell">
      <textarea
        ref={words}
        rows={1}
        value={written}
        onInput={(event) => setTelling(event.currentTarget.value)}
        aria-label={t('向 {name} 补充说明', { name: member.name })}
        placeholder={always ? t('向 {name} 补充说明', { name: member.name }) : member.working ? t('在下一步之前加入') : t('成员据此继续，此前的过程保留')}
        title={member.working ? t('在下一步之前加入') : t('成员据此继续，此前的过程保留')}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && !event.nativeEvent.isComposing) {
            event.stopPropagation();
            // What is written stays; it is put away with its own key.
            if (always || written !== '') event.currentTarget.blur();
            else close();
          } else if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
            event.preventDefault();
            send();
          }
        }}
      />
      {always && written === '' ? null : (
        <>
          <button type="button" className="btn quiet small" onClick={close}>
            {t('取消')}
          </button>
          <button type="button" className="btn primary small" disabled={written.trim() === ''} onClick={send}>
            {t('发送')}
          </button>
        </>
      )}
    </div>
  );
}

function Row({ member, lead, project, asking, steps }: { readonly member: MemberView; readonly lead: string; readonly project: string; readonly asking: Card | undefined; /** This many of its latest are shown. */ readonly steps: number }) {
  const [telling, setTelling] = useKept<string | undefined>(`tell:${member.session}`, undefined);
  const titled = useModelTitle();
  const { state, dot, word, why } = standing(member, asking);
  const last = member.lately.at(-1);
  /** The step it waits at is among those shown. */
  const onStep = asking !== undefined && last !== undefined && last.result === undefined;
  const said = cameTo(member);
  const files = member.edited.length;
  return (
    <li className="mb" data-member={member.name} data-state={state} data-over={member.working ? undefined : ''}>
      <span className="slot">
        <i className={`dot ${dot}`} />
      </span>
      <button type="button" className="mb-name" data-act="view" title={t('查看过程')} onClick={() => void actions.open(member.session)}>
        {member.name}
      </button>
      <span className="mb-task" title={madeFor(member)}>
        {madeFor(member).trim().split('\n')[0]}
      </span>
      <span className="mb-end">
        {word === undefined ? null : (
          <span className={state === 'failed' ? 'bad' : undefined} title={why}>
            {word}
          </span>
        )}
        <Took member={member} />
      </span>
      <ToldLast member={member} />
      {member.working && last === undefined ? null : member.working ? (
        <Lately steps={member.lately.slice(-steps)} project={project} asking={asking !== undefined} after={(call) => (asking === undefined ? <For began={call.began} /> : <ToCard asking={asking} />)} />
      ) : said === undefined && files === 0 ? null : (
        <p className="mb-said">
          <span className={member.failure === undefined ? undefined : 'bad'} title={member.last}>
            {said}
          </span>
          {files === 0 ? null : <small title={member.edited.join('\n')}>{t('修改 {n} 个文件', { n: files })}</small>}
        </p>
      )}
      {asking === undefined || onStep ? null : (
        <p className="mb-said">
          <span>
            <Awaited asking={asking} project={project} />
          </span>
          <ToCard asking={asking} />
        </p>
      )}
      <p className="mb-facts">{factsOf(member, titled).join(' · ')}</p>
      <span className="mb-keys">
        <button type="button" className="btn quiet small" data-act="tell" aria-expanded={telling !== undefined} onClick={() => setTelling(telling === undefined ? '' : undefined)}>
          {t('补充')}
        </button>
        {member.working ? (
          <button type="button" className="btn quiet small" data-act="stop" onClick={() => stopMember(member)}>
            {t('停止')}
          </button>
        ) : null}
      </span>
      {telling === undefined ? null : <Tell lead={lead} member={member} />}
    </li>
  );
}

/** What they share with the session: by whose leave they act, and out of which budget. */
function Shared({ session }: { readonly session: SessionState }) {
  const { limit, spent } = usePurse(session.id, session.lines, true);
  const share = limit === undefined ? 0 : Math.min(1, spent / limit);
  return (
    <p className="mbs-shared">
      <span title={t('{mode} · 与本会话相同，本会话已批准的规则同样适用', { mode: t(MODES[session.mode].name) })}>
        {t('权限')} <b>{t(MODES[session.mode].name)}</b>
      </span>
      <button type="button" className="link" data-act="budget" title={t('与本会话共用。停止本会话时，成员一并停止。')} onClick={() => toggleSmallWindow('budget')}>
        {t('预算')} <b>{tokens(spent)}</b> {limit === undefined ? t('token，未设上限') : t('/ {limit} token', { limit: tokens(limit) })}
      </button>
      {limit === undefined ? null : (
        <span className={share >= NEARLY ? 'meter warn' : 'meter'} role="img" aria-label={`${String(Math.round(share * 100))}%`}>
          <i style={{ width: `${String(Math.round(share * 100))}%` }} />
        </span>
      )}
    </p>
  );
}

export function Members({ session }: { readonly session: SessionState }) {
  const members = useStore((state) => state.members[session.id]?.members) ?? NONE;
  const questions = useStore((state) => state.questions);
  const [box, width] = useWidth();
  useEffect(() => void actions.refreshMembers(session.id), [session.id]);
  const cards = useMemo(() => cardsOf(questions), [questions]);
  const asking = (name: string): Card | undefined => cards.find(({ questions: [one] }) => one.session === session.id && one.member === name);
  const { inside, on } = useInside();
  /** Those at work first; while the pointer or the keyboard is among them, none goes to another place. */
  const many = members.filter((one) => rank(one) === 0).length > FEW;
  const { rows } = useStill(useMemo(() => [...members].sort((a, b) => rank(a) - rank(b)).map((member) => ({ key: member.session, member })), [members]), inside);
  if (members.length === 0) return <Empty>{t('本会话没有成员。任务可拆分给多个成员并行执行。')}</Empty>;
  return (
    <div className="members" ref={box}>
      {width >= WIDE ? (
        <MemberColumns session={session} members={members} asking={asking} />
      ) : (
        <ul className="mbs" aria-label={t('成员')} {...on}>
          {rows.map(({ key, member }) => (
            <Row key={key} member={member} lead={session.id} project={session.project} asking={asking(member.name)} steps={many ? 2 : 3} />
          ))}
        </ul>
      )}
      <Shared session={session} />
    </div>
  );
}
