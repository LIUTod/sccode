/**
 * The workbench's stage: all the sessions that go on at once, whoever began them, a line each on one tree, with what each
 * is at, how far it is, what it has used, and when it did what as cells over time (`stagecells.tsx`), under the same hours
 * for all. One line is open (`stageopen.tsx`): what waits for the person is answered there; at rest it is what they have
 * not read yet. At the head the one thing most worth knowing of all of them (`headOf`), and a press away the line it is
 * about. A light runs to the line in which a step really begins. One that begins comes after the others, which keep their
 * places; one that is over stays with what it came to. All that goes on in one of them is a press further (`stage.tsx`).
 */

import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { foot } from './benchbar.ts';
import { useUnread } from './bench.ts';
import { WAITING_TAGS, type WaitingRow } from './benchrows.ts';
import { BrandMark } from './brand.tsx';
import { endedWell, endWord } from './endwords.ts';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useFiles } from './inputs.ts';
import { useWidth } from './review.ts';
import { Rolled } from './rolled.tsx';
import { Cells, Hours, useDrawn, type Drawn } from './stagecells.tsx';
import { byItself, staged, type ByItself } from './staged.ts';
import { Inside, useFresh } from './stageopen.tsx';
import { At, Clock, Lasts, OVER, SaidLast, Steps, useAtWork, useLines, useTold } from './stageparts.tsx';
import { Say, SayKey, useDropped, type Saying } from './stagesay.tsx';
import { cardOf, headOf, headsOf, openNow, openOf, type SessionCard } from './stagerows.ts';
import { actions, useStore } from './store.ts';
import { useTrack, useTracks } from './tracks.ts';
import { counted, Wheel } from './wheel.tsx';

/** How a session stands, as they are counted at the top; each count shows only those. */
const KINDS = [
  ['busy', phrase('运行中')],
  ['waiting', phrase('待处理')],
  ['later', phrase('等待中')],
  ['over', phrase('已结束')],
] as const;
/** With all of them over they are counted by how they ended. */
const ENDS = [
  ['ok', phrase('已完成')],
  ['bad', phrase('失败')],
  ['unread', phrase('已停止')],
] as const;
type Kind = (typeof KINDS)[number][0] | (typeof ENDS)[number][0];
/** One that goes on in the background is counted among those at work. */
const kindOf = ({ state, dot }: SessionCard, rests: boolean): Kind => (rests ? (dot as Kind) : state === 'running' || (state === 'later' && dot === 'running') ? 'busy' : state);

const cardAt = (at: Element): string | undefined => at.closest<HTMLElement>('.st-card')?.dataset['node'];

interface LineProps {
  readonly session: string;
  readonly rows: readonly WaitingRow[];
  readonly at: boolean;
  /** The head says what goes on here. */
  readonly named: boolean;
  readonly open: boolean;
  /** What came of it has not been read. */
  readonly unread: boolean;
  readonly drawn: Drawn | undefined;
  /** How wide the cells' room is. */
  readonly width: number;
  readonly point: (session: string | undefined) => void;
  readonly fold: (session: string, open: boolean) => void;
  readonly look: (session: string) => void;
  /** What it says is told on to the stage, which sums them up. */
  readonly tell: (card: SessionCard) => void;
  /** Words are written to it here. */
  readonly writes: boolean;
  readonly saying: Saying;
  /** Only others are looked at (`KINDS`). */
  readonly out: boolean;
}
const Line = memo(function Line({ session, rows, at, named, open, unread, drawn, width, point, fold, look, tell, writes, saying, out }: LineProps) {
  const work = useAtWork(session);
  const card = cardOf({ session, ...work, rows });
  const { title, where, state, dot, word, slim, steps, rests, person, ask, crew, fact, since, before, over, at: stood, stops, said } = card;
  const { summary, went } = work;
  const project = summary?.project ?? '';
  const fresh = useFresh(card.mates);
  useEffect(() => tell(card));
  const track = useTrack(session, work.live, summary?.last?.at);
  /** Words written at the foot go here. */
  const to = foot.use((now) => now.on && now.ids.includes(session));
  const dropped = useDropped(session, saying.open);
  /** Files wait with what is written to it. */
  const adds = useFiles(session).length > 0;
  const [stopping, setStopping] = useState(false);
  useEffect(() => setStopping(false), [state, since]);
  const clock = stood !== undefined ? <At at={stood} /> : since === undefined ? null : <Clock since={since} over={over} before={before} />;
  const member = ask?.card?.questions[0].member;
  const first = member === undefined ? where : t('成员 {name}', { name: member });
  const end = went ?? summary?.last;
  const well = end === undefined || endedWell(end);
  return (
    <article
      className="st-card"
      data-node={session}
      hidden={out}
      data-kind="session"
      data-state={ask !== undefined ? 'waiting' : slim ? 'over' : state === 'later' ? 'idle' : 'busy'}
      data-slim={slim ? '' : undefined}
      data-open={open ? '' : undefined}
      data-at={at ? '' : undefined}
      data-named={named ? '' : undefined}
      data-to={to || dropped.over ? '' : undefined}
      data-write={writes ? '' : undefined}
      data-with={writes && adds ? '' : undefined}
      {...dropped.on}
      onPointerEnter={() => point(session)}
      onPointerLeave={() => point(undefined)}
      // Pressed anywhere in its line but on a key or where words are written, it opens or closes as its name does.
      onClick={(event) => (event.target as Element).closest('.st-row') !== null && (event.target as Element).closest('button, .st-say') === null && fold(session, !open)}
    >
      <div className="st-row">
        <span className={slim && dot === 'ok' ? 'st-tile done' : 'st-tile'}>
          {slim && dot === 'ok' ? <Icon name="check" /> : <i className={`dot ${dot}`} role="img" aria-label={word} />}
          <i className="st-glow" aria-hidden="true" />
        </span>
        <button type="button" className="st-name" data-act="fold" aria-expanded={open} title={title} onClick={() => fold(session, !open)}>
          <b>
            <span className="ell">{title}</span>
            {unread ? <i className="dot unread" role="img" aria-label={t('未读')} /> : null}
          </b>
          <small className="ell">
            {first === undefined ? null : <span className="st-first">{clock === null ? first : `${first} · `}</span>}
            {clock}
          </small>
        </button>
        <div className="st-mid">
          <div className="st-says">
            {ask !== undefined ? (
              <>
                <b data-how="waits">{t(WAITING_TAGS[ask.kind])}</b>
                {open ? null : <span className="ell">{ask.why}</span>}
              </>
            ) : slim ? (
              <>
                {open || !well ? <b data-how={dot}>{end === undefined ? word : endWord(end)}</b> : null}
                {open ? null : (
                  <span className="st-said ell" title={said}>
                    {said}
                  </span>
                )}
              </>
            ) : open ? null : steps.length === 0 ? (
              <span className="st-word">{rests}</span>
            ) : (
              <Steps steps={steps} live project={project} most={1} />
            )}
            {/* Closed, it says what was sent only until that is read. */}
            {/* A new session is named by what was said first. */}
            {(open && person?.text !== title) || person?.waits === true ? <SaidLast said={person} asks={ask?.kind === 'key'} /> : null}
          </div>
          {drawn === undefined ? <span className="st-track" /> : <Cells turns={track} drawn={drawn} width={width} project={project} over={work.live ? undefined : (over ?? stood ?? summary?.last?.at)} waits={card.asked} asks={ask === undefined ? undefined : t(WAITING_TAGS[ask.kind])} />}
        </div>
        <span className="st-tools">
          {!stops ? null : (
            <button
              type="button"
              className="icon"
              data-act="stop"
              disabled={stopping}
              aria-label={t('停止 {name}', { name: title })}
              title={t('停止')}
              onClick={() => {
                setStopping(true);
                void actions.stop(session).then((told) => told || setStopping(false));
              }}
            >
              <Icon name="stop" />
            </button>
          )}
          {writes ? null : <SayKey key="key" session={session} title={title} onPress={() => saying.open(session)} />}
        </span>
        <footer>
          {fact === undefined && crew === undefined ? null : (
            <span className="num ell st-far">
              {open || fact !== undefined ? null : (
                <span className="st-heads" aria-hidden="true">
                  {headsOf(card.mates).map(({ key, dot: its }) => (
                    <i key={key} className={`dot ${its} still`} />
                  ))}
                </span>
              )}
              {fact === undefined ? null : <span>{fact}</span>}
              {crew === undefined ? null : <span>{fact === undefined ? crew : ` · ${crew}`}</span>}
            </span>
          )}
          {/* Only the sum over the lines turns its figures: so many at once would be all that is seen. */}
          {card.tokens === 0 ? null : <b className="num st-n">{counted(card.tokens)}</b>}
        </footer>
        {writes ? <Say key="say" session={session} asks={ask?.kind} leave={() => saying.leave(session)} back={() => saying.back(session)} /> : null}
      </div>
      {open ? <Inside card={card} fresh={fresh} doing={work.doing} went={went} project={project} look={look} /> : null}
    </article>
  );
});

const NONE: readonly WaitingRow[] = [];
/** More than so many stand closer. */
const ROOMY = 8;
/** The head is pointed at: so is the line it is about. */
const LEAD = ' ';
interface AllProps {
  /** Those on it, in their places. */
  readonly sessions: readonly string[];
  /** All that waits for the person. */
  readonly waiting: readonly WaitingRow[];
  /** Somebody is in it: which line is open by itself does not change under them, but for one that waits. */
  readonly held: boolean;
  readonly look: (session: string) => void;
  readonly saying: Saying;
}
export function StageAll({ sessions, waiting, held: inside, look, saying }: AllProps) {
  const [measure, width] = useWidth();
  const root = useRef<HTMLDivElement>(null);
  const [on, point] = useState<string | undefined>();
  // Each line knows its own session, and is drawn alone when that changes; what they come to together is told here.
  const [told, setTold] = useState<Readonly<Record<string, SessionCard>>>({});
  const tell = useCallback((card: SessionCard) => setTold((had) => (JSON.stringify(had[card.key]) === JSON.stringify(card) ? had : { ...had, [card.key]: card })), []);
  const cards = sessions.flatMap((session) => told[session] ?? []);
  const asked = useRef(new Map<string, readonly WaitingRow[]>());
  const rowsOf = (session: string): readonly WaitingRow[] => {
    const rows = waiting.filter((row) => row.session === session);
    const had = asked.current.get(session) ?? NONE;
    if (rows.length === had.length && rows.every((row, n) => row === had[n])) return had;
    asked.current.set(session, rows);
    return rows;
  };
  const rests = cards.length > 0 && cards.length === sessions.length && cards.every((card) => card.slim);

  // ---------- which line is open
  const unread = useUnread();
  const chosen = staged.use((now) => now.open);
  const by = useRef<ByItself | undefined>(undefined);
  const next = openOf(cards, (session) => unread.has(session));
  if (cards.length === sessions.length) by.current = byItself(by.current, next, { inside, asks: told[next ?? '']?.ask !== undefined, sessions });
  const auto = by.current?.session;
  const open = openNow(chosen, auto, sessions);
  const fold = useCallback((session: string, opens: boolean): void => staged.set({ open: { session: opens ? session : undefined, by: by.current?.session } }), []);
  // Where none goes on, the one that is open is the one meant at the foot (`benchbar.ts`).
  const meant = sessions.length === 1 ? sessions[0] : rests ? open : undefined;
  useEffect(() => {
    if (staged.get().on !== meant) staged.set({ on: meant });
  });

  // ---------- the hours
  const eldest = cards.reduce<string | undefined>((least, { slim, since, state }) => (slim || since === undefined || state === 'later' || (least !== undefined && least <= since) ? least : since), undefined);
  // With no turn under way, what was done last, also in one that waits for the person or has left a command running.
  const drawn = useDrawn(eldest, useTracks(sessions, eldest === undefined && cards.length === sessions.length));

  const head = useTold(headOf(cards, waiting), (session) => told[session]?.now !== undefined);
  const at = on === LEAD ? head?.session : on;
  /** Only these are looked at, until there are none of them. */
  const [only, setOnly] = useState<Kind | undefined>();
  const goTo = (): void => {
    const session = head?.session;
    if (session === undefined) return;
    if (isOut(session)) flushSync(() => setOnly(undefined));
    if (told[session]?.ask !== undefined) flushSync(() => fold(session, true));
    const card = root.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(session)}"]`);
    card?.scrollIntoView({ block: 'nearest' });
    card?.querySelector<HTMLElement>('.st-name')?.focus({ preventScroll: true });
  };
  /** The line that has the keys. Read before each drawing too: a window behind others is told of no focus. */
  const held = useRef<string | undefined>(undefined);
  if (document.activeElement !== null && document.activeElement !== document.body) held.current = cardAt(document.activeElement);
  // What had them is gone: they stay on that line, or, where it is not among those looked at any more, go to the next that is, or to the count that is pressed.
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (held.current === undefined || (now !== null && now !== document.body && now.closest('[hidden]') === null)) return;
    const all = [...root.current!.querySelectorAll<HTMLElement>('.st-card')];
    const at = all.findIndex((one) => one.dataset['node'] === held.current);
    if (at < 0) return;
    const next = [...all.slice(at), ...all.slice(0, at).reverse()].find((one) => !one.hasAttribute('hidden'));
    // The page stays where it is read.
    (next?.querySelector<HTMLElement>('.st-name') ?? root.current!.querySelector<HTMLElement>('.st-sifts [aria-pressed="true"]'))?.focus({ preventScroll: true });
  });
  useLines(root, cards.map((card) => ({ node: card.key, sign: card.slim ? OVER : card.sign, dot: card.dot })));

  const counts = (rests ? ENDS : KINDS).map(([kind, name]) => ({ kind, name: t(name), n: cards.filter((card) => kindOf(card, rests) === kind).length })).filter(({ n }) => n > 0);
  if (only !== undefined && !counts.some(({ kind }) => kind === only)) setOnly(undefined);
  // The one words are being written on stays, however it stands by then.
  const isOut = (session: string): boolean => only !== undefined && saying.on !== session && told[session] !== undefined && kindOf(told[session], rests) !== only;
  const total = cards.reduce((sum, one) => sum + one.tokens, 0);
  const projects = new Set(cards.flatMap((one) => one.where ?? [])).size;
  const alone = sessions.length === 1 ? cards[0] : undefined;
  const summed = useMemo(() => counted(total), [total]);
  return (
    <section className="st-box" data-sec="stage" data-of="all" aria-label={t('全部会话')}>
      <div className="st-in" data-all="" data-way="down" data-many={sessions.length > ROOMY ? '' : undefined} data-moves={drawn?.moves === true ? '' : undefined} data-at={at === undefined ? undefined : ''} ref={root}>
        <canvas aria-hidden="true" />
        <div className="st-top">
          <div className="st-what">
            <b className="num ell">{alone === undefined ? t('{n} 个会话', { n: sessions.length }) : alone.title}</b>
            <span className="sr" role="status">
              {counts.map(({ name, n }) => `${name} ${String(n)}`).join(t('、'))}
            </span>
            {alone !== undefined ? (
              <small className="ell">{alone.where}</small>
            ) : (
              <div className="st-sifts num">
                {counts.map(({ kind, name, n }) => (
                  <button key={kind} type="button" data-act="sift" data-kind={kind} aria-pressed={only === kind} title={only === kind ? t('显示全部会话') : t('只看{state}的会话', { state: name })} onClick={() => setOnly(only === kind ? undefined : kind)}>
                    {name} {n}
                  </button>
                ))}
                {projects === 0 ? null : <span>{t('{n} 个项目', { n: projects })}</span>}
              </div>
            )}
          </div>
          <div className="st-lead" data-state={head?.kind} onPointerEnter={() => point(LEAD)} onPointerLeave={() => point(undefined)}>
            <i className="st-glow" aria-hidden="true" />
            <span className="st-tile">
              <BrandMark className="st-brand" />
            </span>
            <button type="button" className="st-name" data-act="go-to" title={head?.whole} aria-disabled={head?.session === undefined} aria-description={head?.session === undefined ? undefined : t('转到该会话所在的行')} onClick={goTo}>
              <b>sccode</b>
              <small className="st-now">{head === undefined ? null : <Rolled text={head.words} />}</small>
            </button>
            <Lasts lasted={head?.lasted} />
          </div>
          <div className="st-sum" title={total === 0 ? undefined : t('{n} token', { n: summed })}>
            {total === 0 ? null : (
              <>
                <small>{t('合计 token')}</small>
                <Wheel n={total} className="big" />
              </>
            )}
          </div>
        </div>
        <div className="st-hours" aria-hidden="true">
          <span ref={measure}>{drawn === undefined ? null : <Hours drawn={drawn} width={width} />}</span>
        </div>
        <div className="st-nodes" onFocus={(event) => (held.current = cardAt(event.target))} onBlur={() => document.hasFocus() && (held.current = undefined)}>
          {sessions.map((session) => (
            <Line
              key={session}
              session={session}
              rows={rowsOf(session)}
              at={at === session}
              named={head?.kind === 'busy' && head.session === session}
              open={open === session}
              unread={unread.has(session) && told[session]?.slim === true}
              drawn={drawn}
              width={width}
              point={point}
              fold={fold}
              look={look}
              tell={tell}
              writes={saying.on === session}
              saying={saying}
              out={isOut(session)}
            />
          ))}
        </div>
      </div>
    </section>
  );
}
