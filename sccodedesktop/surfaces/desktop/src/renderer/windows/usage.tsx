/**
 * Tokens spent: how many in the days chosen and how today compares, by day as columns or as a table, and what they went
 * to (the models, the projects or the sessions, one of them at a time). The days chosen hold for everything below them;
 * while others are fetched, what stands there stays. Tokens only: a model set up here has no price to go by, and what a
 * service did not report is said to be unknown.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { UsageDay, UsageView } from '@sccode/session/protocol';

import { bench } from '../bench.ts';
import { Segmented, Waiting } from '../controls.tsx';
import { folderNames, stateOf } from '../historyrows.ts';
import { phrase, sentences, t } from '../i18n.ts';
import { live } from '../live.ts';
import { percent, tokens } from '../meters.ts';
import { More, Part, Sectioned } from '../sections.tsx';
import { Stands } from '../settings/parts.tsx';
import { actions, useStore } from '../store.ts';
import { cacheShare, folded, madeOf, paceOf, scaleOf, type Kind } from '../usageview.ts';
import { weekdayOf } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { openSessions } from './sessions.tsx';

type Span = '1' | '7' | '30' | '90';
type By = 'model' | 'project' | 'session';
/** Kept while the window lives: it opens as it was left. */
const chosen = live<{ readonly span: Span; readonly as: 'chart' | 'table'; readonly by: By }>({ span: '30', as: 'chart', by: 'model' });

const KINDS: Readonly<Record<Kind, string>> = { cached: phrase('缓存读取'), kept: phrase('缓存写入'), read: phrase('输入|tokens'), written: phrase('输出') };
const SPANS: readonly { readonly value: Span; readonly name: () => string }[] = [{ value: '1', name: () => t('今天') }, ...(['7', '30', '90'] as const).map((value) => ({ value, name: () => t('{n} 天', { n: Number(value) }) }))];
const ROWS = 5;
/** The service names no more sessions than this (`session/usage.ts`). */
const MOST_SESSIONS = 20;

/** What was last answered, and for which days: opened again, the window shows it at once and is brought up to date. */
const known = live<{ readonly span?: Span; readonly usage?: UsageView; readonly failed?: boolean }>({});

/** Asked again when the days change, and when a turn that ended has moved the sums (`bench.ts`). */
function useUsage(span: Span): { readonly usage: UsageView | undefined; readonly stale: boolean; readonly failed: boolean; readonly again: () => void } {
  const held = known.use((now) => now);
  const moved = bench.use((now) => now.usage);
  const [tries, setTries] = useState(0);
  useEffect(() => {
    let wanted = true;
    void actions.ask({ kind: 'usage', span: Number(span) }).then((answer) => wanted && known.set('usage' in answer ? { span, usage: answer.usage, failed: false } : { failed: true }));
    return () => {
      wanted = false;
    };
  }, [span, moved, tries]);
  return { usage: held.usage, stale: held.span !== span, failed: held.failed === true, again: () => setTries((n) => n + 1) };
}

const share = (of: number): string => (of > 0 && of < 0.005 ? '<1%' : `${String(percent(of))}%`);

/** The columns, on a scale of their own; the day pointed at, or stepped to with the arrow keys, says its figures. */
function Days({ days }: { readonly days: readonly UsageDay[] }) {
  const [at, setAt] = useState<number | undefined>();
  const top = scaleOf(Math.max(...days.map((day) => day.tokens)));
  const last = days.length - 1;
  const step = days.length <= 7 ? 1 : days.length <= 31 ? 7 : 15;
  const across = (index: number): string => `${String(((index + 0.5) / days.length) * 100)}%`;
  const name = (index: number): string => (index === last ? t('今天') : days[index]!.day.slice(5));
  const now = at === undefined ? undefined : days[at];
  const cached = now === undefined ? undefined : cacheShare(now);
  const more = now === undefined ? [] : [`${name(at!)} ${weekdayOf(new Date(`${now.day}T12:00`))}`, t('{n} 轮', { n: now.turns }), ...(cached === undefined ? [] : [t('缓存 {n}%', { n: percent(cached) })])];
  const keys = (event: React.KeyboardEvent): void => {
    const from = at ?? last + 1;
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setAt(Math.max(0, Math.min(last, to)));
  };
  return (
    <figure className="use-days">
      <div className="use-scale" aria-hidden="true">
        <span>{tokens(top)}</span>
        <span>{tokens(top / 2)}</span>
      </div>
      <div
        className={`use-bars${days.length > 31 ? ' many' : ''}`}
        role="slider"
        tabIndex={0}
        aria-label={t('每日用量')}
        aria-valuemin={0}
        aria-valuemax={last}
        aria-valuenow={at ?? last}
        aria-valuetext={now === undefined ? undefined : `${t('{n} token', { n: tokens(now.tokens) })}, ${more.join(', ')}`}
        onKeyDown={keys}
        onBlur={() => setAt(undefined)}
        onPointerLeave={() => setAt(undefined)}
      >
        {days.map((day, index) => (
          <span key={day.day} className={index === at ? 'on' : undefined} onPointerEnter={() => setAt(index)}>
            {/* A day of use is never nothing: at least a line; a day of none draws no column. */}
            {day.tokens === 0 ? null : <i className={index === last ? 'now' : undefined} style={{ height: `max(2px, ${String((day.tokens / top) * 100)}%)` }} />}
          </span>
        ))}
        {now === undefined ? null : (
          <b className="use-tip" style={{ left: across(at!), transform: `translateX(-${across(at!)})`, bottom: `calc(${String(Math.min(82, (now.tokens / top) * 100))}% + 8px)` }}>
            <span>{t('{n} token', { n: tokens(now.tokens) })}</span>
            <small>{more.join(' · ')}</small>
          </b>
        )}
      </div>
      <figcaption aria-hidden="true">
        {days.map((day, index) => ((last - index) % step === 0 ? <span key={day.day} style={{ left: across(index), transform: `translateX(-${across(index)})` }}>{name(index)}</span> : null))}
      </figcaption>
    </figure>
  );
}

/** The same days as figures, the latest first; those nothing was spent on are left out. */
function Table({ days, total }: { readonly days: readonly UsageDay[]; readonly total: UsageView['total'] }) {
  const parts = madeOf(total).map((one) => one.part);
  return (
    <div className="use-scroll">
      <table className="use-table">
        <thead>
          <tr>
            <th scope="col">{t('日期')}</th>
            <th scope="col">{t('合计')}</th>
            {parts.map((part) => (
              <th key={part} scope="col">
                {t(KINDS[part])}
              </th>
            ))}
            <th scope="col">{t('轮数')}</th>
          </tr>
        </thead>
        <tbody>
          {days
            .filter((day) => day.tokens > 0 || day.turns > 0)
            .reverse()
            .map((day) => (
              <tr key={day.day}>
                <th scope="row">{day === days.at(-1) ? t('今天') : day.day.slice(5)}</th>
                <td>
                  <b>{tokens(day.tokens)}</b>
                </td>
                {parts.map((part) => (
                  <td key={part}>{day[part] === 0 ? '\u2014' : tokens(day[part])}</td>
                ))}
                <td>{day.turns}</td>
              </tr>
            ))}
        </tbody>
      </table>
    </div>
  );
}

interface Row {
  readonly key: string;
  readonly name: string;
  readonly title?: string;
  /** Of a session: how it stands now, and its project. */
  readonly dot?: { readonly dot: string; readonly label: string } | undefined;
  readonly under?: string;
  readonly tokens: number;
  readonly open?: () => void;
}
/** What the tokens went to, the most first: a name, a bar, its tokens and its share of all of them; of a session, its project instead of the bar. */
function Shares({ by, rows, total }: { readonly by: By; readonly rows: readonly Row[]; readonly total: number }) {
  const [all, setAll] = useState(false);
  const bars = by !== 'session';
  const { shown, rest } = folded(rows, ROWS, all);
  const line = (row: Row) => (
    <>
      {/* How a session stands comes after its name: the names begin on one line whether or not any says it. */}
      <span className="split-name">
        <span className="ell">{row.name}</span>
        {row.dot === undefined ? null : <i className={`dot ${row.dot.dot}`} role="img" aria-label={row.dot.label} title={row.dot.label} />}
      </span>
      {bars ? (
        <span className="meter thin">
          <i style={{ width: `${String((row.tokens / total) * 100)}%` }} />
        </span>
      ) : (
        <span className="split-note ell">{row.under}</span>
      )}
      <span className="num">{tokens(row.tokens)}</span>
      <span className="pct">{share(row.tokens / total)}</span>
    </>
  );
  return (
    <div className="use-shares" data-by={by}>
      <ul className={bars ? undefined : 'plain'}>
        {shown.map((row) => (
          <li key={row.key}>
            {row.open === undefined ? (
              <div className="split" title={row.title}>
                {line(row)}
              </div>
            ) : (
              <button type="button" className="split" title={row.title} onClick={row.open}>
                {line(row)}
              </button>
            )}
          </li>
        ))}
        {rest === undefined ? null : (
          <li>
            <button type="button" className="split rest" aria-expanded="false" onClick={() => setAll(true)}>
              {/* Not all sessions are named: what the others come to is not known here. */}
              {bars ? line({ key: 'rest', name: t('其余 {n} 项', { n: rest.count }), tokens: rest.tokens }) : <span className="ell">{t('显示前 {n} 个', { n: rows.length })}</span>}
            </button>
          </li>
        )}
      </ul>
      {!bars && all && rows.length >= MOST_SESSIONS ? <p className="use-only">{t('只列出用量最高的 {n} 个会话。', { n: MOST_SESSIONS })}</p> : null}
    </div>
  );
}

/** What the tokens were: read from the cache or anew, written. */
function Made({ total }: { readonly total: UsageView['total'] }) {
  return (
    <div className="use-made">
      <div className="use-parts" aria-hidden="true">
        {madeOf(total).map(({ part, share: of }) => (
          <i key={part} data-part={part} style={{ flexGrow: of }} />
        ))}
      </div>
      <ul>
        {madeOf(total).map(({ part, tokens: count, share: of }) => (
          <li key={part}>
            <i data-part={part} aria-hidden="true" />
            {t(KINDS[part])}
            <b>{tokens(count)}</b>
            <small>{share(of)}</small>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** How a session stands now, as the lists of sessions say it. */
function useStanding(): (id: string) => ReturnType<typeof stateOf> {
  const summaries = useStore((state) => state.summaries);
  const questions = useStore((state) => state.questions);
  return useMemo(() => {
    const known = new Map(summaries.map((one) => [one.id, one]));
    const waiting = new Map([...questions].reverse().flatMap((one) => (one.member === undefined ? [[one.session, one.kind] as const] : [])));
    return (id) => ((summary) => (summary === undefined ? undefined : stateOf(summary, waiting, new Set())))(known.get(id));
  }, [summaries, questions]);
}

/** The figures of the days chosen in one line: all of them, and how today compares with the days before it. */
function Numbers({ usage, today }: { readonly usage: UsageView; /** Only today is chosen. */ readonly today: boolean }) {
  const { total, days } = usage;
  const pace = paceOf(days);
  const reading = (id: string, label: string, value: string, under?: ReactNode) => (
    <div className="reading" data-reading={id}>
      <small>{label}</small>
      <b>{value}</b>
      {under === undefined ? null : <small>{under}</small>}
    </div>
  );
  return (
    <div className="use-numbers">
      {reading('total', today ? t('今天的 token') : t('近 {n} 天的 token', { n: days.length }), tokens(total.tokens), t('{n} 轮', { n: total.turns }))}
      {today || pace.mean === undefined ? null : reading('mean', t('日均'), tokens(pace.mean), t('有用量的 {n} 天', { n: pace.days }))}
      {today ? null : reading('today', t('今天'), tokens(usage.today.tokens), pace.times === undefined ? t('{n} 轮', { n: usage.today.turns }) : <span className={pace.times >= 2 ? 'warn' : undefined}>{t('日均的 {n} 倍', { n: pace.times.toFixed(1) })}</span>)}
    </div>
  );
}

/** The days, and what they were spent on. */
function Spent({ usage, today }: { readonly usage: UsageView; /** Only today is in it. */ readonly today: boolean }) {
  const as = chosen.use((now) => now.as);
  const by = chosen.use((now) => now.by);
  const models = useStore((state) => state.settings?.models);
  const standing = useStanding();
  const { total, days } = usage;
  const hit = cacheShare(total);
  const names = useMemo(() => folderNames(usage.projects.map((row) => row.project)), [usage]);
  // By the service's name for it, as everywhere; two set up for the same one are told apart by their own names.
  const modelOf = (name: string): string => {
    const model = models?.[name]?.model;
    if (model === undefined) return name;
    return Object.values(models!).filter((one) => one.model === model).length > 1 ? `${model} · ${name}` : model;
  };
  const rows: Readonly<Record<By, () => readonly Row[]>> = {
    model: () => usage.models.map((row) => ({ key: row.model, name: modelOf(row.model), title: row.model, tokens: row.tokens })),
    project: () => usage.projects.map((row) => ({ key: row.project, name: names.get(row.project)!, title: row.project, tokens: row.tokens, ...(row.project === '' ? {} : { open: () => openSessions({ project: row.project }) }) })),
    session: () => usage.sessions.map((row) => ({ key: row.id, name: row.title === '' ? t('新会话') : row.title, title: row.title, dot: standing(row.id), under: names.get(row.project) ?? folderName(row.project), tokens: row.tokens, open: () => void actions.open(row.id) })),
  };
  return (
    <>
      {today ? null : (
        <Part name={t('每天')} side={<Segmented label={t('显示为')} options={[{ value: 'chart', name: t('图表') }, { value: 'table', name: t('表格') }]} value={as} onChange={(next) => chosen.set({ as: next })} />}>
          {as === 'chart' ? <Days key={days.length} days={days} /> : <Table days={days} total={total} />}
        </Part>
      )}
      <Part
        name={t('用量分布')}
        side={<Segmented label={t('用量分布')} options={[{ value: 'model', name: t('模型') }, { value: 'project', name: t('项目|usage') }, { value: 'session', name: t('会话') }]} value={by} onChange={(next) => chosen.set({ by: next })} />}
        foot={sentences(t('按模型服务返回的 token 计，含输入、输出和缓存。'), usage.estimated === undefined ? undefined : t('其中 {n} 次请求，服务未返回用量，按文字长度估算。', { n: usage.estimated }), usage.unsaid === undefined ? undefined : t('另有 {n} 次请求，服务未返回用量，未计入。', { n: usage.unsaid }))}
      >
        <Shares key={`${by} ${String(days.length)}`} by={by} rows={rows[by]()} total={total.tokens} />
        <More name={t('构成')} {...(hit === undefined ? {} : { now: t('缓存占读取量的 {n}%', { n: percent(hit) }) })}>
          <Made total={total} />
        </More>
      </Part>
    </>
  );
}

export function Usage() {
  const span = chosen.use((now) => now.span);
  const { usage, stale, failed, again } = useUsage(span);
  return (
    <Sectioned
      label={t('用量')}
      top={
        <div className="page-top">
          <Segmented label={t('时间范围')} options={SPANS.map(({ value, name }) => ({ value, name: name() }))} value={span} onChange={(next) => chosen.set({ span: next })} />
        </div>
      }
    >
      <div className={`page-parts usage${stale ? ' stale' : ''}`} aria-busy={stale}>
        {usage === undefined ? (
          failed ? (
            <div className="page-none">
              <p>{t('无法读取用量。')}</p>
              <button type="button" className="btn primary" onClick={again}>
                {t('重试')}
              </button>
            </div>
          ) : (
            <div className="late">
              <Waiting />
            </div>
          )
        ) : usage.total.tokens === 0 ? (
          <div className="page-none">
            <p>{usage.days.length === 1 ? t('今天暂无用量。') : t('近 {n} 天没有用量。', { n: usage.days.length })}</p>
            {usage.unsaid === undefined ? null : <small>{t('有 {n} 次请求，服务未返回用量。', { n: usage.unsaid })}</small>}
            {span === '90' ? (
              <button type="button" className="btn primary" onClick={() => (actions.closePanel(), void actions.newSession())}>
                {t('新建会话')}
              </button>
            ) : (
              <button type="button" className="btn primary" onClick={() => chosen.set({ span: '90' })}>
                {t('查看近 {n} 天', { n: 90 })}
              </button>
            )}
          </div>
        ) : (
          <>
            {failed ? (
              <p className="use-failed">
                <Stands how="bad">{t('无法读取用量。')}</Stands>
                <button type="button" className="link" onClick={again}>
                  {t('重试')}
                </button>
              </p>
            ) : null}
            {/* By the days it is of: others may be chosen and not here yet. */}
            <Numbers usage={usage} today={usage.days.length === 1} />
            <Spent usage={usage} today={usage.days.length === 1} />
          </>
        )}
      </div>
    </Sectioned>
  );
}
