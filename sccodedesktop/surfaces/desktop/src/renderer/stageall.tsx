/**
 * The workbench's stage with several sessions on it: all that go on at once, whoever began them, a card each on one tree,
 * with what each was told last, what it is at, how far it is and what it has used, and what waits for the person answered
 * in it. At the head the one thing most worth knowing of all of them (`headOf`), and a press away the card it is about. A
 * light runs to the card in which a step really begins. One that begins comes beside the others, which keep their places;
 * one that is over narrows to what it came to. A card opens on what goes on in that session (`stage.tsx`).
 */

import { memo, useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { flushSync } from 'react-dom';

import { AskBody } from './askrow.tsx';
import { foot } from './benchbar.ts';
import type { WaitingRow } from './benchrows.ts';
import { BrandMark } from './brand.tsx';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useFiles } from './inputs.ts';
import { useWidth } from './review.ts';
import { Rolled } from './rolled.tsx';
import { At, Clock, Lasts, OVER, SaidLast, Steps, useAtWork, useLines, useTold } from './stageparts.tsx';
import { Say, SayKey, useDropped, type Saying } from './stagesay.tsx';
import { asksLeave, BESIDE, cardOf, headOf, inkOf, ROOMY, shareOf, SLIM_SESSION, wayOf, type SessionCard } from './stagerows.ts';
import { actions, useStore } from './store.ts';
import { counted, Wheel } from './wheel.tsx';

/** What one session says on its card, as it changes; told on to the stage, which sums them up. */
function useCard(session: string, rows: readonly WaitingRow[]): SessionCard {
  return cardOf({ session, ...useAtWork(session), rows });
}

/** How a session stands, as they are counted at the top; each count shows only those. */
const KINDS = [
  ['busy', phrase('运行中')],
  ['waiting', phrase('待处理')],
  ['later', phrase('等待中')],
  ['over', phrase('已结束')],
] as const;
type Kind = (typeof KINDS)[number][0];
/** One that goes on in the background is counted among those at work. */
const kindOf = ({ state, dot }: SessionCard): Kind => (state === 'running' || (state === 'later' && dot === 'running') ? 'busy' : state);

const cardAt = (at: Element): string | undefined => at.closest<HTMLElement>('.st-card')?.dataset['node'];

interface CardProps {
  readonly session: string;
  readonly rows: readonly WaitingRow[];
  readonly at: boolean;
  /** The head says what goes on here. */
  readonly named: boolean;
  readonly point: (session: string | undefined) => void;
  readonly most: number;
  readonly look: (session: string) => void;
  readonly tell: (card: SessionCard) => void;
  /** Words are written to it here. */
  readonly writes: boolean;
  readonly saying: Saying;
  /** Only others are looked at (`KINDS`). */
  readonly out: boolean;
}
const One = memo(function One({ session, rows, at, named, point, most, look, tell, writes, saying, out }: CardProps) {
  const card = useCard(session, rows);
  const { title, where, state, dot, word, slim, steps, rests, person, ask, crew, fact, share, since, before, over, at: stood, stops, said, files } = card;
  const project = useStore((all) => all.summaries.find((one) => one.id === session)?.project ?? '');
  useEffect(() => tell(card));
  /** Words written at the foot go here. */
  const to = foot.use((now) => now.on && now.ids.includes(session));
  const dropped = useDropped(session, saying.open);
  /** Files wait with what is written to it. */
  const adds = useFiles(session).length > 0;
  const [stopping, setStopping] = useState(false);
  useEffect(() => setStopping(false), [state, since]);
  const clock = stood !== undefined ? <At at={stood} /> : since === undefined ? null : <Clock since={since} over={over} before={before} />;
  const line = (first: string | undefined) => (
    <>
      {first === undefined ? null : <span className="st-first">{clock === null ? first : `${first} · `}</span>}
      {clock}
    </>
  );
  const tile = <span className={slim && dot === 'ok' ? 'st-tile done' : 'st-tile'}>{slim && dot === 'ok' ? <Icon name="check" /> : <i className={`dot ${dot}`} role="img" aria-label={word} />}</span>;
  const name = (sub: ReturnType<typeof line>) => (
    <button type="button" className="st-name" data-act="look" title={title} onClick={() => look(session)}>
      <b className="ell">{title}</b>
      <small className="ell">{sub}</small>
    </button>
  );
  const member = ask?.card?.questions[0].member;
  return (
    <article
      className="st-card"
      data-node={session}
      hidden={out}
      data-kind="session"
      data-leave={asksLeave(ask) ? '' : undefined}
      data-state={ask !== undefined ? 'waiting' : slim ? 'over' : state === 'later' ? 'idle' : 'busy'}
      data-slim={slim ? '' : undefined}
      data-at={at ? '' : undefined}
      data-named={named ? '' : undefined}
      data-to={to || dropped.over ? '' : undefined}
      data-write={writes ? '' : undefined}
      data-with={writes && adds ? '' : undefined}
      {...dropped.on}
      onPointerEnter={() => point(session)}
      onPointerLeave={() => point(undefined)}
      // Pressed anywhere but on a key, in what is asked or where words are written, it opens as its name does.
      onClick={(event) => event.currentTarget.contains(event.target as Element) && (event.target as Element).closest('button, .st-asked, .st-say') === null && look(session)}
    >
      <i className="st-glow" aria-hidden="true" />
      {slim ? (
        <div className="st-slim" key="slim">
          {tile}
          {name(line(word))}
          <div className="st-mid">
            <SaidLast said={person} />
            <span className="st-said" title={said}>
              {said}
            </span>
          </div>
          <small className="num st-of">{[...(card.tokens === 0 ? [] : [t('{n} token', { n: counted(card.tokens) })]), ...(files === 0 ? [] : [t('{n} 个文件', { n: files })])].join(' · ')}</small>
        </div>
      ) : (
        <div className="st-full" key="full">
          <header>
            {tile}
            {name(line(member === undefined ? where : t('成员 {name}', { name: member })))}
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
          </header>
          {ask !== undefined ? (
            <AskBody key={ask.key} row={ask} project={project} stage />
          ) : (
            <div className="st-mid">
              <SaidLast said={person} />
              {steps.length === 0 ? <p className="st-word">{rests}</p> : <Steps steps={steps} live project={project} most={writes ? 1 : most} />}
            </div>
          )}
          <footer>
            {share === undefined ? null : (
              <span className="st-share" aria-hidden="true">
                <i style={{ transform: `scaleX(${String(share)})` }} />
              </span>
            )}
            {ask === undefined ? null : <SaidLast said={person} asks={ask.kind === 'key'} />}
            {fact === undefined && crew === undefined ? null : (
              <span className="num ell st-far">
                {crew === undefined ? null : <span>{crew}</span>}
                {fact === undefined ? null : <span>{crew === undefined ? fact : ` · ${fact}`}</span>}
              </span>
            )}
            {card.tokens === 0 ? null : <Wheel n={card.tokens} />}
          </footer>
        </div>
      )}
      {writes ? <Say key="say" session={session} asks={ask?.kind} leave={() => saying.leave(session)} back={() => saying.back(session)} /> : <SayKey key="key" session={session} title={title} onPress={() => saying.open(session)} />}
    </article>
  );
});

const NONE: readonly WaitingRow[] = [];
/** The head is pointed at: so is the card it is about. */
const LEAD = ' ';
/** `sessions`: those on it, in their places. `waiting`: all that waits for the person. */
export function StageAll({ sessions, waiting, look, saying }: { readonly sessions: readonly string[]; readonly waiting: readonly WaitingRow[]; readonly look: (session: string) => void; readonly saying: Saying }) {
  const [measure, width] = useWidth();
  const root = useRef<HTMLDivElement>(null);
  const [on, point] = useState<string | undefined>();
  // Each card knows its own session, and is drawn alone when that changes; what they come to together is told here.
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
  const way = sessions.length > BESIDE ? 'down' : wayOf(width, sessions.map((session) => shareOf(told[session] ?? { slim: false }, SLIM_SESSION)));
  const many = way === 'down' && sessions.length > 4;
  const head = useTold(headOf(cards, waiting), (session) => told[session]?.now !== undefined);
  const at = on === LEAD ? head?.session : on;
  /** Only these are looked at, until there are none of them. */
  const [only, setOnly] = useState<Kind | undefined>();
  const goTo = (): void => {
    if (head?.session !== undefined && isOut(head.session)) flushSync(() => setOnly(undefined));
    const card = head?.session === undefined ? null : (root.current?.querySelector<HTMLElement>(`[data-node="${CSS.escape(head.session)}"]`) ?? null);
    card?.scrollIntoView({ block: 'nearest' });
    card?.querySelector<HTMLElement>('.st-name')?.focus({ preventScroll: true });
  };
  /** The card that has the keys. Read before each drawing too: a window behind others is told of no focus. */
  const held = useRef<string | undefined>(undefined);
  if (document.activeElement !== null && document.activeElement !== document.body) held.current = cardAt(document.activeElement);
  // What had them is gone: they stay on that card, or, where it is not among those looked at any more, go to the next that is, or to the count that is pressed.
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
  useLines(root, cards.map((card) => ({ node: card.key, sign: card.slim ? OVER : card.sign })));

  const counts = KINDS.map(([kind, name]) => ({ kind, name: t(name), n: cards.filter((card) => kindOf(card) === kind).length })).filter(({ n }) => n > 0);
  if (only !== undefined && !counts.some(({ kind }) => kind === only)) setOnly(undefined);
  // The one words are being written on stays, however it stands by then.
  const isOut = (session: string): boolean => only !== undefined && saying.on !== session && told[session] !== undefined && kindOf(told[session]) !== only;
  const total = cards.reduce((sum, one) => sum + one.tokens, 0);
  const projects = new Set(cards.flatMap((one) => one.where ?? [])).size;
  return (
    <section className="st-box" data-sec="stage" data-of="all" aria-label={t('全部会话')} ref={measure}>
      <div className="st-in" data-all="" data-way={way} data-many={many ? '' : undefined} data-dense={many && sessions.length > ROOMY ? '' : undefined} data-at={at === undefined ? undefined : ''} ref={root}>
        <canvas aria-hidden="true" />
        <div className="st-top">
          <div className="st-what">
            <b className="num">{t('{n} 个会话', { n: sessions.length })}</b>
            <span className="sr" role="status">
              {counts.map(({ name, n }) => `${name} ${String(n)}`).join(t('、'))}
            </span>
            <div className="st-sifts num">
              {counts.map(({ kind, name, n }) => (
                <button key={kind} type="button" data-act="sift" data-kind={kind} aria-pressed={only === kind} title={only === kind ? t('显示全部会话') : t('只看{state}的会话', { state: name })} onClick={() => setOnly(only === kind ? undefined : kind)}>
                  {name} {n}
                </button>
              ))}
              {projects === 0 ? null : <span>{t('{n} 个项目', { n: projects })}</span>}
            </div>
          </div>
          <div className="st-lead" data-state={head?.kind} onPointerEnter={() => point(LEAD)} onPointerLeave={() => point(undefined)}>
            <i className="st-glow" aria-hidden="true" />
            <span className="st-tile">
              <BrandMark className="st-brand" />
            </span>
            <button type="button" className="st-name" data-act="go-to" title={head?.whole} aria-disabled={head?.session === undefined} aria-description={head?.session === undefined ? undefined : t('转到该会话的卡片')} onClick={goTo}>
              <b>sccode</b>
              <small className="st-now">{head === undefined ? null : <Rolled text={head.words} />}</small>
            </button>
            <Lasts lasted={head?.lasted} />
          </div>
          <div className="st-sum">
            {total === 0 ? null : (
              <>
                <small>{t('合计 token')}</small>
                <Wheel n={total} className="big" />
              </>
            )}
          </div>
        </div>
        <div className="st-nodes" data-writes={saying.on !== undefined && sessions.includes(saying.on) ? '' : undefined} onFocus={(event) => (held.current = cardAt(event.target))} onBlur={() => document.hasFocus() && (held.current = undefined)}>
          {sessions.map((session) => (
            <One key={session} session={session} rows={rowsOf(session)} at={at === session} named={head?.kind === 'busy' && head.session === session} point={point} most={many ? 1 : 3} look={look} tell={tell} writes={saying.on === session} saying={saying} out={isOut(session)} />
          ))}
        </div>
        {total === 0 ? null : (
          <div className="st-meter">
            <div className="st-bar">
              {cards.map((card, n) =>
                card.tokens === 0 ? null : (
                  <i
                    key={card.key}
                    className="st-part"
                    data-part={card.key}
                    data-at={at === card.key ? '' : undefined}
                    title={`${card.title} · ${t('{n} token', { n: counted(card.tokens) })}`}
                    style={{ flexGrow: card.tokens / total, '--ink': `${String(inkOf(n, cards.length))}%` } as CSSProperties}
                    onPointerEnter={() => point(card.key)}
                    onPointerLeave={() => point(undefined)}
                  />
                ),
              )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
