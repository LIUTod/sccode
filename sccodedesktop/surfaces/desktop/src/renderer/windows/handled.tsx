/**
 * What is given to the agent here is shown here (`mending.ts`): the input that asks for a new one, its latest steps while
 * it is at work, what waits for the person with its answers, and what came of it. Its session is a press away.
 */

import { useEffect, useMemo, useRef } from 'react';

import { AskBody } from '../askrow.tsx';
import { waitingRows } from '../benchrows.ts';
import { extending, keyOf, type Part } from '../extending.ts';
import { skillLine } from '../extendwords.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { Lately } from '../lately.tsx';
import { beginWant, putAway, useMending, useWants, type About } from '../mending.ts';
import { cameOf, headOf, MAY } from '../mendingwords.ts';
import { iconOf, lookOf, shortLine, TONE } from '../servicechain.ts';
import { acted } from '../skillorder.ts';
import { goneOn, tookOf } from '../stepview.ts';
import { useSeconds } from '../still.ts';
import { actions, useStore } from '../store.ts';
import { Ask, Row, Sheet, Tile, useKeysAfter } from './extendparts.tsx';

export const OpenSession = ({ id }: { readonly id: string | undefined }) => (
  <button type="button" className="btn small plain" data-act="session" disabled={id === undefined} onClick={() => void (id !== undefined && actions.open(id))}>
    {t('打开会话')}
  </button>
);

/** How long it has been at it, a second at a time. */
function Gone({ since }: { readonly since: string }) {
  useSeconds();
  return <>{goneOn(Date.now() - Date.parse(since))}</>;
}

/** `broken`: what is wrong is said beside it, and what came of this with that. */
export function Handled({ of, broken = false }: { readonly of: About; readonly broken?: boolean }) {
  const mending = useMending(of);
  const session = mending?.session;
  const questions = useStore((state) => state.questions);
  const row = useMemo(() => waitingRows({ questions: questions.filter((one) => one.session === session), summaries: [], owed: [] })[0], [questions, session]);
  const card = mending?.is === 'waits' ? row?.card : undefined;
  const box = useRef<HTMLDivElement>(null);
  useKeysAfter(`${mending?.is ?? ''} ${String(card?.id)}`);
  // What waits for the person is there whole, with its keys, however little room the page has.
  useEffect(() => {
    const node = box.current;
    if (card === undefined || node === null) return undefined;
    const watch = new ResizeObserver(() => node.scrollIntoView({ block: 'nearest' }));
    watch.observe(node);
    return () => watch.disconnect();
  }, [card?.id]);
  if (mending === undefined || (mending.is === 'ended' && broken)) return null;
  const { is, behind, work, project, found } = mending;
  const ended = is === 'ended';
  const { dot, title } = headOf(mending, card?.kind);
  const count = work.count === 0 ? undefined : t('{n} 步', { n: work.count });
  const time = work.since === undefined ? null : !ended && is !== 'tries' ? <Gone since={work.since} /> : work.took === undefined ? null : tookOf(work.took);
  // A question is there whole, under what was done before it: it is no row among the steps besides.
  const steps = card?.kind === 'answer' ? work.steps.filter(({ tool, result }) => tool !== 'ask' || result !== undefined) : work.steps;
  const came = ended ? cameOf(mending) : '';
  return (
    <div ref={box} className={`ext-why ${card === undefined || card.kind === 'answer' ? 'calm' : 'ask'} whole ext-hand`} data-is={is} data-for={of.name}>
      <div className="ext-doing">
        <i className={`dot ${dot}`} />
        <b role="status">{title}</b>
        <span className="ext-meta">
          {count}
          {count === undefined || time === null ? null : ' · '}
          {time}
        </span>
        {/* A question that takes more than a yes has its own way there, beside its answers. */}
        {card === undefined || card.kind === 'key' ? <OpenSession id={session} /> : null}
        {/* Looked at, it may be put away though a command runs on: that may never end. */}
        {ended || (behind !== undefined && found !== undefined) ? (
          <button type="button" className="icon" data-act="put-away" aria-label={t('关闭')} title={t('关闭')} onClick={() => putAway(of)}>
            <Icon name="x" />
          </button>
        ) : null}
      </div>
      {of.kind !== 'want-skills' && of.kind !== 'want-services' ? null : (
        <p className="ext-asked" title={of.name}>
          {of.name}
        </p>
      )}
      {ended ? came === '' ? null : <p className="ext-said">{came}</p> : card?.kind === 'answer' && steps.length === 0 ? null : <Lately steps={steps} project={project} asking={is === 'waits'} />}
      {/* What it found stands over what it would do about that. */}
      {of.kind === 'machine' && card?.kind === 'key' && work.said !== '' ? <p className="ext-said">{work.said}</p> : null}
      {card === undefined || row === undefined ? null : <AskBody row={row} project={project} apart />}
      {of.kind === 'want-skills' ? <MadeSkills paths={found?.added} /> : of.kind === 'want-services' ? <Connected keys={found?.added} /> : null}
    </div>
  );
}

/** What there is since, as it stands now, and the way to each. */
function MadeSkills({ paths = [] }: { readonly paths: readonly string[] | undefined }) {
  const skills = extending.use((now) => now.skills?.skills);
  return (skills ?? []).filter((one) => paths.includes(one.path)).map((skill) => <Row key={skill.path} on={false} name={skill.name} words={skillLine(skill)} look={skill.problem !== undefined ? 'bad' : acted(skill) ? 'wait' : undefined} tile={<Sheet versions={1} />} data={{ 'data-added': skill.name }} onPick={() => extending.set({ open: skill.path, adding: false })} />);
}
function Connected({ keys = [] }: { readonly keys: readonly string[] | undefined }) {
  const services = extending.use((now) => now.services?.services);
  return (services ?? []).filter((one) => keys.includes(keyOf(one))).map((service) => <Row key={keyOf(service)} on={false} name={service.name} words={shortLine(service)} look={TONE[lookOf(service)]} tile={<Tile icon={iconOf(service)} />} data={{ 'data-added': service.name }} onPick={() => extending.set({ server: keyOf(service), adding: false })} />);
}

/** What the agent is to write or to connect, in the person's words; and how those asked for go on. */
export function Want({ part, label }: { readonly part: Part; readonly label: string }) {
  const want = extending.use((now) => now.want[part]);
  const wants = useWants(part);
  // With the words gone, their key cannot be pressed: what had it goes on in this window.
  useKeysAfter(want === '');
  return (
    <>
      <Ask name="want" label={label} value={want} go={t('开始')} primary onChange={(value) => extending.set((now) => ({ want: { ...now.want, [part]: value } }))} onGo={() => void beginWant(part)} />
      <p className="quiet">{t(MAY[`want-${part}`])}</p>
      {wants.map((about) => (
        <Handled key={about.name} of={about} />
      ))}
    </>
  );
}
