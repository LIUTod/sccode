/**
 * What the model has before it: how full its window is, as a level that rises from the left and moves while a turn
 * runs; the five kinds it is made of, each to be read as it is sent; and, where there is room, how full it stood after
 * each turn.
 */

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { Composition, Told } from '@sccode/session/requests/work';

import { CopyButton } from '../copying.tsx';
import { phrase, t } from '../i18n.ts';
import { Level } from '../level.tsx';
import { courseOf, HANDOFF, keptCourse, metersOf, nearly, percent, sharesOf, tokens, type Stood } from '../meters.ts';
import { showConversation } from '../panels.tsx';
import { transcriptOf } from '../steady.ts';
import { actions, useStore, type SessionState } from '../store.ts';
import { Instructed } from './instructed.tsx';

/** The last line that changed what the model has before it; undefined: it was not asked yet. */
const lastAsked = (lines: SessionState['lines']): number | undefined => lines.findLast((line) => line.kind === 'model' || line.kind === 'forgot' || line.kind === 'undo')?.line;

/** What the context is made of, asked again after each answer of the model's; undefined where it is not known (a session not open). */
function useComposition(session: SessionState): Composition | undefined {
  const [made, setMade] = useState<Composition | undefined>();
  const last = useMemo(() => lastAsked(session.lines), [session.lines]);
  useEffect(() => {
    let live = true;
    if (last !== undefined) void actions.ask({ kind: 'composition', session: session.id }).then((answer) => live && setMade('composition' in answer ? answer.composition : undefined));
    return () => {
      live = false;
    };
  }, [session.id, last]);
  return last === undefined ? undefined : made;
}

type Kind = 'system' | 'tools' | 'talk' | 'known' | 'files';
const KINDS: Readonly<Record<Kind, string>> = { system: phrase('系统说明'), tools: phrase('工具'), talk: phrase('对话'), known: phrase('笔记和技能'), files: phrase('附件') };
const ORDER: readonly Kind[] = ['system', 'tools', 'talk', 'known', 'files'];
/** The kinds whose words can be read here; of what was attached there are only the files themselves. */
const READ: ReadonlySet<Kind> = new Set(['system', 'tools', 'talk', 'known']);
/** A part for each kind, always the same five. */
const partsOf = (made: Composition, used: number): readonly { readonly id: Kind; readonly tokens: number; readonly share: number }[] => sharesOf(ORDER.map((id) => made[id]), used).map((part, at) => ({ ...part, id: ORDER[at]! }));
const shareSaid = (share: number): string => (share > 0 && share < 0.005 ? '<1' : String(Math.round(share * 100)));

/** What the model is told beside what was said, asked again after each answer of the model's. */
function useTold(session: SessionState): Told | undefined {
  const [told, setTold] = useState<Told | undefined>();
  const last = useMemo(() => lastAsked(session.lines), [session.lines]);
  useEffect(() => {
    let live = true;
    void actions.ask({ kind: 'told', session: session.id }).then((answer) => live && setTold('told' in answer ? answer.told : undefined));
    return () => {
      live = false;
    };
  }, [session.id, last]);
  return told;
}

/** What the model is given of one kind, as it is given: nothing goes to it that the person cannot read. */
function Given({ told, kind, id, named = false }: { readonly told: Told | undefined; readonly kind: Kind; readonly id: string; /** It stands away from its row: it says what it is of. */ readonly named?: boolean }) {
  const text = told === undefined ? undefined : kind === 'system' ? [told.system, told.here].filter((one) => one !== '').join('\n\n') : kind === 'tools' ? told.tools.map(({ name, description, parameters }) => `${name}\n${description}\n${JSON.stringify(parameters)}`).join('\n\n') : kind === 'known' ? told.known : told.words.join('\n\n');
  return (
    <div className="ctx-given" id={id}>
      <p>
        {named ? <b>{t(KINDS[kind])}</b> : null}
        <span>{kind === 'talk' ? t('对话内容见会话；以下是 sccode 附加给模型的提示') : t('发送给模型的原文')}</span>
        {text === undefined || text === '' ? null : <CopyButton text={() => text} label={t('复制')} />}
      </p>
      {text === undefined ? null : (
        <pre tabIndex={0} aria-label={t('发送给模型的原文')}>
          {text === '' ? t('无') : text}
        </pre>
      )}
    </div>
  );
}

/** The turns the model still has word for word: since the last handoff, with the steps kept beside it. */
function useTurnsHeld({ lines }: SessionState): string {
  return useMemo(() => {
    const forgot = lines.findLast((line) => line.kind === 'forgot');
    const kept = forgot?.kind === 'forgot' ? forgot.keep_from : -1;
    const from = lines.findLast((line) => line.kind === 'turn-start' && line.line <= kept);
    const held = transcriptOf(lines).turns.map((turn) => turn.n).filter((n) => from?.kind !== 'turn-start' || n >= from.n);
    const [first, last] = [held[0], held.at(-1)];
    return first === undefined || last === undefined ? '' : first === last ? t('第 {n} 轮，含命令输出', { n: first }) : t('第 {first}–{last} 轮，含命令输出', { first, last });
  }, [lines]);
}

const stood = (n: number, share: number | undefined): string => (share === undefined ? t('第 {n} 轮之后已压缩', { n }) : t('第 {n} 轮之后 {percent}%', { n, percent: percent(share) }));

/** One turn of the course; of thousands, only the one whose numbers changed is drawn again. */
const CourseTurn = memo(function CourseTurn({ session, one: { n, share, handed }, at, label, front, last, onAt }: { readonly session: string; readonly one: Stood; readonly at: number; /** Its number, where there is room for it. */ readonly label: boolean; /** The one the keys are on. */ readonly front: boolean; readonly last: boolean; readonly onAt: (at: number) => void }) {
  return (
    <li className={handed ? 'handed' : undefined}>
      {handed ? <span title={t('第 {n} 轮生成了交接摘要', { n })}>{t('交接')}</span> : null}
      <button type="button" tabIndex={front ? 0 : -1} aria-current={last ? 'true' : undefined} aria-label={stood(n, share)} title={t('在对话中查看第 {n} 轮', { n })} onPointerEnter={() => onAt(at)} onFocus={() => onAt(at)} onClick={() => (showConversation(), void actions.openAt(session, n))}>
        <span>
          <i style={{ height: `${String(Math.min(1, share ?? 0) * 100)}%` }} />
        </span>
        <small>{label ? n : ''}</small>
      </button>
    </li>
  );
});

/** How full it stood after each turn of the conversation; one is gone to by pressing it. */
const Course = memo(function Course({ session, course }: { readonly session: string; readonly course: readonly Stood[] }) {
  const [at, setAt] = useState<number | undefined>();
  const box = useRef<HTMLOListElement>(null);
  const count = course.length;
  // It is its end that is asked about, where not all of it fits.
  useLayoutEffect(() => void (box.current !== null && (box.current.scrollLeft = box.current.scrollWidth)), [count]);
  if (count < 2) return null;
  const front = Math.min(at ?? count - 1, count - 1);
  const { n, share } = course[front]!;
  // Numbers where they do not touch: every one, every fifth, tenth …
  const every = [1, 5, 10, 20, 50, 100, 200, 500].find((step) => count / step <= 24) ?? 1000;
  const to = (next: number): void => {
    const at = Math.min(count - 1, Math.max(0, next));
    setAt(at);
    box.current?.querySelectorAll<HTMLElement>('button')[at]?.focus();
  };
  return (
    <section className="ctx-course" aria-label={t('每轮之后的占用')}>
      <header className="part-head">
        <h4>{t('每轮之后的占用')}</h4>
        <span className="num">{stood(n, share)}</span>
      </header>
      <small aria-hidden="true">{percent(HANDOFF)}%</small>
      <ol
        ref={box}
        className={count > 24 ? 'many' : undefined}
        onPointerLeave={() => setAt(undefined)}
        onKeyDown={(event) => {
          const next = { ArrowLeft: front - 1, ArrowRight: front + 1, Home: 0, End: count - 1 }[event.key];
          if (next === undefined) return;
          event.preventDefault();
          to(next);
        }}
      >
        {course.map((one, index) => (
          <CourseTurn key={one.n} session={session} one={one} at={index} label={one.n % every === 0 || (every > 1 && one.n === 1)} front={index === front} last={index === count - 1} onAt={setAt} />
        ))}
      </ol>
    </section>
  );
});

/** The course of a session: the same object for as long as no turn of it says anything else, so most of what comes in draws nothing here. */
function CourseOf({ session: { id, lines, window } }: { readonly session: SessionState }) {
  const had = useRef<readonly Stood[]>([]);
  const course = useMemo(() => (had.current = keptCourse(had.current, courseOf(lines, transcriptOf(lines).turns.map((turn) => turn.n), window))), [lines, window]);
  return <Course session={id} course={course} />;
}

/** The whole of it; `wide`: beside its kinds there is room for the course of the turns, and for what is read. */
export function Context({ session, wide, under }: { readonly session: SessionState; readonly wide: boolean; /** Stands under it, in its column. */ readonly under: ReactNode }) {
  const { used, window: size, setAside, missed, estimated } = useMemo(() => metersOf(session.lines, session.window), [session.lines, session.window]).context;
  const made = useComposition(session);
  const told = useTold(session);
  const held = useTurnsHeld(session);
  const parts = useMemo(() => (made === undefined ? undefined : partsOf(made, used)), [made, used]);
  // Just set aside, it is known by its length alone until the next request is counted.
  const near = setAside === true ? parts?.reduce((sum, part) => sum + part.tokens, 0) : undefined;
  const share = (near ?? used) / size;
  const warn = share >= HANDOFF;
  const [pointed, setPointed] = useState<Kind | undefined>();
  const [reads, setReads] = useState<Kind | undefined>();
  const read = wide ? (reads ?? 'system') : reads;
  // Working, not waiting for the person.
  const flows = useStore((state) => session.running && !state.questions.some((question) => question.session === session.id));
  const pick = (kind: Kind): void => void (READ.has(kind) && setReads(reads === kind && !wide ? undefined : kind));
  const notes: Readonly<Record<Kind, string>> | undefined =
    made === undefined
      ? undefined
      : {
          system: t('基础规则、工作方式、所在环境'),
          tools: t('{n} 个工具的说明', { n: made.count.tools }),
          talk: held,
          known: t('{notes} 条笔记，{skills} 个技能', { notes: made.count.notes, skills: made.count.skills }),
          files: made.count.files === 0 ? t('无') : t('{n} 个图片和文件', { n: made.count.files }),
        };
  const said = (part: { readonly id: Kind; readonly tokens: number; readonly share: number }): string => t('{kind}：约 {n} token，占已用量 {percent}%', { kind: t(KINDS[part.id]), n: tokens(part.tokens), percent: shareSaid(part.share) });
  return (
    <>
      <div className="budget-main">
        <section className="ctx" aria-label={t('上下文')}>
          <header className="part-head">
            <h4>{t('上下文')}</h4>
            <button type="button" className="btn quiet small" data-act="compact" disabled={used === 0} title={t('压缩：用模型生成的交接摘要代替此前的对话和附件，完整记录保留。')} onClick={() => void actions.compact()}>
              {t('压缩上下文')}
            </button>
          </header>
          <p className={`ctx-now${warn ? ' warn' : ''}`}>
            <b>{near !== undefined ? t('约 {n}%', { n: percent(share) }) : setAside === true ? '—' : t('已用 {n}%', { n: percent(share) })}</b>
            <span>{setAside === true ? t('已压缩，下一次请求后更新') : t('{used} / {window} token', { used: nearly(used, estimated), window: tokens(size) })}</span>
          </p>
          <Level<Kind>
            label={t('上下文已用 {n}%', { n: percent(share) })}
            parts={parts === undefined ? [{ id: 'system', said: t('已用 {n}%', { n: percent(share) }), share }] : parts.map((part) => ({ id: part.id, said: said(part), share: part.share * Math.min(1, share) }))}
            flows={flows}
            warn={warn}
            mark={{ at: HANDOFF, said: !warn ? t('达到 {n}% 时自动压缩', { n: HANDOFF * 100 }) : missed === true ? t('已过 {n}%，上次未能压缩，稍后自动重试', { n: HANDOFF * 100 }) : t('已过 {n}%，下一次请求前压缩', { n: HANDOFF * 100 }) }}
            hot={pointed ?? reads}
            onPoint={parts === undefined ? undefined : setPointed}
            onPick={parts === undefined ? undefined : pick}
          />
          {parts === undefined || notes === undefined ? null : (
            <ul className="ctx-kinds" aria-label={t('上下文的构成')}>
              {parts.map((part) => {
                const row = (
                  <>
                    <span className="nm">
                      <i className={`sw of-${part.id}`} aria-hidden="true" />
                      {t(KINDS[part.id])}
                    </span>
                    <small>{notes[part.id]}</small>
                    <span className="num">{part.tokens === 0 ? '0' : nearly(part.tokens, true)}</span>
                  </>
                );
                const seen = { 'data-share': shareSaid(part.share), title: `${said(part)}\n${t('服务商只提供总量，各类按长度估算')}`, onPointerEnter: () => setPointed(part.id), onPointerLeave: () => setPointed(undefined) };
                return (
                  <li key={part.id} className={pointed === part.id ? 'pointed' : undefined}>
                    {READ.has(part.id) ? (
                      <button type="button" {...seen} className="ctx-kind" data-part={part.id} aria-expanded={read === part.id} aria-controls={`ctx-${part.id}`} title={`${seen.title}\n${t('查看发送给模型的原文')}`} onClick={() => pick(part.id)}>
                        {row}
                      </button>
                    ) : (
                      <div {...seen} className="ctx-kind">
                        {row}
                      </div>
                    )}
                    {part.id === 'system' && told !== undefined ? <Instructed session={session} told={told} /> : null}
                    {!wide && read === part.id ? <Given told={told} kind={part.id} id={`ctx-${part.id}`} /> : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        {under}
      </div>
      {!wide ? null : (
        <div className="budget-side">
          <CourseOf session={session} />
          {read === undefined || made === undefined ? null : <Given key={read} told={told} kind={read} id={`ctx-${read}`} named />}
        </div>
      )}
    </>
  );
}
