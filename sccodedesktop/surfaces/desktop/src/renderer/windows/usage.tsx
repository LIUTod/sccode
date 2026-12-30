/**
 * Tokens spent: how many in the days chosen, how today compares, and what is left with a service that says so; by day as
 * columns or as a table; and what they went to (the sessions, the projects or the models, one of them at a time). A day
 * pressed is the one that part speaks of; pressed again, all of the days are. While others are fetched, what stands
 * there stays. Tokens only: a model set up here has no price to go by, and what a service did not report is said to be
 * unknown.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { UsageDay, UsageView } from '@sccode/session/protocol';

import { useBalances } from '../balance.ts';
import { useLeft, useOnPlan } from '../settings/plan.tsx';
import { soon } from '../when.ts';
import { bench } from '../bench.ts';
import { Segmented, Waiting } from '../controls.tsx';
import { folderNames, stateOf } from '../historyrows.ts';
import { phrase, sentences, t } from '../i18n.ts';
import { live, type Live } from '../live.ts';
import { percent, tokens } from '../meters.ts';
import { balanceIn } from '../money.ts';
import { More, Part, Sectioned } from '../sections.tsx';
import { titleOf } from '../settings/known.ts';
import { Stands } from '../settings/parts.tsx';
import { modelTitle } from '../settings/whose.ts';
import { actions, useStore } from '../store.ts';
import { cacheShare, cutOf, folded, madeOf, paceOf, type Kind } from '../usageview.ts';
import { clock, weekdayOf } from '../when.ts';
import { projectName } from '../foldername.ts';
import { openSessions } from '../sessionsview.ts';

type Span = '1' | '7' | '30' | '90';
type By = 'model' | 'project' | 'session';
/** Kept while the window lives: it opens as it was left. `day`: the one looked at; `by`: what all of the days went to; `dayBy`: what that one did. */
const chosen = live<{ readonly span: Span; readonly as: 'chart' | 'table'; readonly by: By; readonly day?: string | undefined; readonly dayBy: By }>({ span: '30', as: 'chart', by: 'project', dayBy: 'session' });
const press = (day: string): void => chosen.set((now) => ({ day: now.day === day ? undefined : day }));

const KINDS: Readonly<Record<Kind, string>> = { cached: phrase('缓存读取'), kept: phrase('缓存写入'), read: phrase('输入|tokens'), written: phrase('输出') };
const SPANS: readonly { readonly value: Span; readonly name: () => string }[] = [{ value: '1', name: () => t('今天') }, ...(['7', '30', '90'] as const).map((value) => ({ value, name: () => t('{n} 天', { n: Number(value) }) }))];
const BY: readonly { readonly value: By; readonly name: () => string }[] = [{ value: 'session', name: () => t('会话') }, { value: 'project', name: () => t('项目|usage') }, { value: 'model', name: () => t('模型') }];
/** What sccode asks a model on its own (`session/usage.ts`), by the name the host has for it. */
const OWN: Readonly<Record<string, string>> = { look: phrase('查找相关会话'), message: phrase('起草提交说明'), growth: phrase('更新长期要求'), review: phrase('记录 Agent 笔记'), tidy: phrase('整理 Agent 笔记'), title: phrase('会话命名') };
const ROWS = 5;
/** The service names no more sessions than this (`session/usage.ts`). */
const MOST_SESSIONS = 20;

/** What was last answered, and for which days: opened again, the window shows it at once and is brought up to date. */
interface Held {
  readonly of?: string;
  readonly usage?: UsageView;
  /** The days that could not be read when they were last asked for. */
  readonly failed?: string | undefined;
}
const known = live<Held>({});
const knownDay = live<Held>({});

type Asked = { readonly usage?: UsageView | undefined; /** What is held is of other days: those asked for are not here yet. */ readonly stale: boolean; readonly failed: boolean; readonly again: () => void };
/** The last `span` days, or up to the day `until`; nothing is asked without a span. Asked again when those change, and when a turn that ended has moved the sums (`bench.ts`). */
function useUsage(store: Live<Held>, span: number | undefined, until?: string): Asked {
  const held = store.use((now) => now);
  const moved = bench.use((now) => now.usage);
  const [tries, setTries] = useState(0);
  const of = until ?? String(span);
  useEffect(() => {
    if (span === undefined) return;
    let wanted = true;
    void actions.ask({ kind: 'usage', span, ...(until === undefined ? {} : { until }) }).then((answer) => wanted && store.set('usage' in answer ? { of, usage: answer.usage, failed: undefined } : { failed: of }));
    return () => {
      wanted = false;
    };
  }, [of, moved, tries]);
  return { usage: held.usage, stale: held.of !== of, failed: held.failed === of, again: () => setTries((n) => n + 1) };
}

const share = (of: number): string => (of > 0 && of < 0.005 ? '<1%' : `${String(percent(of))}%`);

const dayName = (day: UsageDay, last: UsageDay | undefined): string => (day === last ? t('今天') : `${day.day.slice(5)} ${weekdayOf(new Date(`${day.day}T12:00`))}`);

/**
 * The columns, on a scale of their own; a day far above the others is cut and says its figure (`cutOf`). The day pointed
 * at, or stepped to with the arrow keys, says its own; pressed, or with Enter, it is the one looked at.
 */
function Days({ days, day: seen }: { readonly days: readonly UsageDay[]; readonly day: UsageDay | undefined }) {
  const [at, setAt] = useState<number | undefined>();
  const { top, cut } = useMemo(() => cutOf(days), [days]);
  const last = days.length - 1;
  const step = days.length <= 7 ? 1 : days.length <= 31 ? 7 : 15;
  const across = (index: number): string => `${String(((index + 0.5) / days.length) * 100)}%`;
  /** Words under or over the middle of a column; too wide for the room beside it, they end where the page does (at the left, a little into the scale's column). */
  const middle = (index: number): React.CSSProperties => {
    const at = (index + 0.5) / days.length;
    return at < 0.5 ? { left: '-8px', minWidth: `calc(${String(at * 200)}% + 16px)` } : { right: 0, minWidth: `${String((1 - at) * 200)}%` };
  };
  const name = (index: number): string => (index === last ? t('今天') : days[index]!.day.slice(5));
  const now = at === undefined ? undefined : days[at];
  const cached = now === undefined ? undefined : cacheShare(now);
  const more = now === undefined ? [] : [`${name(at!)} ${weekdayOf(new Date(`${now.day}T12:00`))}`, t('{n} 轮', { n: now.turns }), ...(cached === undefined ? [] : [t('缓存 {n}%', { n: percent(cached) })])];
  const choose = (index: number): void => void (days[index]!.tokens > 0 && press(days[index]!.day));
  const keys = (event: React.KeyboardEvent): void => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      if (!event.repeat && at !== undefined) choose(at);
      return;
    }
    const from = at ?? (seen === undefined ? last + 1 : days.indexOf(seen));
    const to = { ArrowLeft: from - 1, ArrowRight: from + 1, Home: 0, End: last }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    setAt(Math.max(0, Math.min(last, to)));
  };
  return (
    <figure className={`use-days${cut.size === 0 ? '' : [...cut.values()].some(({ high }) => high) ? ' cut two' : ' cut'}`}>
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
          <span key={day.day} className={[index === at ? 'on' : '', day === seen ? 'seen' : '', day.tokens > 0 ? 'any' : ''].filter((one) => one !== '').join(' ') || undefined} onPointerEnter={() => setAt(index)} onClick={() => choose(index)}>
            {/* A day of use is never nothing: at least a line; a day of none draws no column. */}
            {day.tokens === 0 ? null : <i className={`${index === last ? 'now' : ''}${cut.has(index) ? ' cut' : ''}`.trim() || undefined} style={cut.has(index) ? undefined : { height: `max(2px, ${String((day.tokens / top) * 100)}%)` }} />}
          </span>
        ))}
        {[...cut].map(([index, { high }]) => (
          <b key={index} className={high ? 'use-said high' : 'use-said'} style={middle(index)} aria-hidden="true">
            {tokens(days[index]!.tokens)}
          </b>
        ))}
        {now === undefined ? null : (
          <div className="use-at" style={{ gridTemplateColumns: `minmax(0, ${String(at! + 0.5)}fr) auto minmax(0, ${String(days.length - at! - 0.5)}fr)`, bottom: `calc(${String(Math.min(82, (now.tokens / top) * 100))}% + 8px)` }}>
            <b className="use-tip">
              <span>{t('{n} token', { n: tokens(now.tokens) })}</span>
              <small>{more.join(' · ')}</small>
            </b>
          </div>
        )}
      </div>
      <figcaption aria-hidden="true">
        {days.map((day, index) => ((last - index) % step === 0 ? <span key={day.day} style={middle(index)}>{name(index)}</span> : null))}
      </figcaption>
    </figure>
  );
}

/** The same days as figures, the latest first; those nothing was spent on are left out. Pressed, a day is the one looked at, as in the chart. */
function Table({ days, total, day: seen }: { readonly days: readonly UsageDay[]; readonly total: UsageView['total']; readonly day: UsageDay | undefined }) {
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
              <tr key={day.day} className={day === seen ? 'seen' : day.tokens > 0 ? 'any' : undefined} onClick={() => day.tokens > 0 && press(day.day)}>
                <th scope="row">
                  <button type="button" aria-pressed={day === seen} disabled={day.tokens === 0}>
                    {day === days.at(-1) ? t('今天') : day.day.slice(5)}
                  </button>
                </th>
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
  /** Of a session: how it stands now. */
  readonly dot?: { readonly dot: string; readonly label: string } | undefined;
  /** Beside the name: a session's project, what the background did. */
  readonly note?: string;
  readonly tokens: number;
  readonly open?: () => void;
}
/** What the tokens went to, the most first: a name, a bar, its tokens and its share of all of them. `last`: under the others, however many are shown. */
function Shares({ by, rows, last, total }: { readonly by: By; readonly rows: readonly Row[]; readonly last?: Row | undefined; readonly total: number }) {
  const [all, setAll] = useState(false);
  const { shown, rest } = folded(rows, ROWS, all);
  const line = (row: Row) => (
    <>
      {/* How a session stands comes after its name: the names begin on one line whether or not any says it. */}
      <span className="split-name">
        <span className="ell">{row.name}</span>
        {row.note === undefined ? null : <small className="ell">{row.note}</small>}
        {row.dot === undefined ? null : <i className={`dot ${row.dot.dot}`} role="img" aria-label={row.dot.label} title={row.dot.label} />}
      </span>
      <span className="meter thin">
        <i style={{ width: `${String((row.tokens / total) * 100)}%` }} />
      </span>
      <span className="num">{tokens(row.tokens)}</span>
      <span className="pct">{share(row.tokens / total)}</span>
    </>
  );
  const item = (row: Row) => (
    <li key={row.key} data-row={row.key === 'background' ? row.key : undefined}>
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
  );
  return (
    <div className="use-shares" data-by={by}>
      <ul>
        {shown.map(item)}
        {rest === undefined ? null : (
          <li>
            <button type="button" className={by === 'session' ? 'split rest alone' : 'split rest'} aria-expanded="false" onClick={() => setAll(true)}>
              {/* Not all sessions are named: what the others come to is not known here. */}
              {by === 'session' ? <span className="ell">{t('显示前 {n} 个', { n: rows.length })}</span> : line({ key: 'rest', name: t('其余 {n} 项', { n: rest.count }), tokens: rest.tokens })}
            </button>
          </li>
        )}
        {last === undefined ? null : item(last)}
      </ul>
      {by === 'session' && all && rows.length >= MOST_SESSIONS ? <p className="use-only">{t('只列出用量最高的 {n} 个会话。', { n: MOST_SESSIONS })}</p> : null}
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

/** How a session stands now, as the lists of sessions say it; and whether a scheduled task began it. */
function useStanding(): (id: string) => { readonly dot: ReturnType<typeof stateOf>; readonly scheduled: boolean } {
  const summaries = useStore((state) => state.summaries);
  const questions = useStore((state) => state.questions);
  return useMemo(() => {
    const known = new Map(summaries.map((one) => [one.id, one]));
    const waiting = new Map([...questions].reverse().flatMap((one) => (one.member === undefined ? [[one.session, one.kind] as const] : [])));
    return (id) => {
      const summary = known.get(id);
      return { dot: summary === undefined ? undefined : stateOf(summary, waiting, new Set()), scheduled: summary?.titleBy === 'schedule' };
    };
  }, [summaries, questions]);
}

/** The figures of the days chosen in one line: all of them, how today compares with the days before it, and what is left where a service says so. */
function Numbers({ usage, today }: { readonly usage: UsageView; /** Only today is chosen. */ readonly today: boolean }) {
  const { total, days } = usage;
  const models = useStore((state) => state.settings?.models);
  const left = useBalances(bench.use((now) => now.usage));
  const planned = useLeft(useOnPlan());
  const pace = paceOf(days);
  const reading = (id: string, label: string, value: string, under?: ReactNode, key = id) => (
    <div key={key} className="reading" data-reading={id}>
      <small>{label}</small>
      <b>{value}</b>
      {under === undefined ? null : <small>{under}</small>}
    </div>
  );
  return (
    <div className="use-numbers">
      {reading('total', today ? t('今天的 token') : t('近 {n} 天的 token', { n: days.length }), tokens(total.tokens), t('{n} 轮', { n: total.turns }))}
      {today || pace.mean === undefined ? null : reading('mean', t('日均'), tokens(pace.mean), t('有用量的 {n} 天', { n: pace.days }))}
      {today ? null : reading('today', t('今天'), tokens(usage.today.tokens), pace.times === undefined ? t('{n} 轮', { n: usage.today.turns }) : t('日均的 {n} 倍', { n: pace.times.toFixed(1) }))}
      {(planned?.limits ?? []).map((one) => reading('quota', `ChatGPT ${one.name}`, t('剩余 {n}%', { n: one.left }), one.resetsAt === undefined ? undefined : t('{time} 重置', { time: soon(one.resetsAt).at }), one.name))}
      {left.map(({ name, money, at }) => {
        const from = `${titleOf(models?.[name]?.service ?? name)} · ${clock(at)}`;
        return reading('balance', t('余额'), balanceIn(money), <span title={from}>{from}</span>, name);
      })}
    </div>
  );
}

/** What the tokens of all the days went to, or those of the day looked at, with the way back to all. */
function Went({ all, day, name }: { readonly all: UsageView; readonly day: UsageDay | undefined; readonly name: string }) {
  const by = chosen.use((now) => (day === undefined ? now.by : now.dayBy));
  const one = useUsage(knownDay, day === undefined ? undefined : 1, day?.day);
  const usage = day === undefined ? all : (one.usage ?? all);
  const stale = day !== undefined && one.stale;
  const models = useStore((state) => state.settings?.models);
  const standing = useStanding();
  // An older service still at work says nothing of its own.
  const { total, own = [] } = usage;
  const hit = cacheShare(total);
  const names = useMemo(() => folderNames([...new Set([...usage.projects, ...usage.sessions].map((row) => row.project))]), [usage]);
  const rows: Readonly<Record<By, () => readonly Row[]>> = {
    session: () =>
      usage.sessions.map((row) => {
        const { dot, scheduled } = standing(row.id);
        return { key: row.id, name: row.title === '' ? t('新会话') : row.title, title: row.title, dot, note: [names.get(row.project) ?? projectName(row.project), ...(scheduled ? [t('定时|usage')] : [])].join(' · '), tokens: row.tokens, open: () => void actions.open(row.id) };
      }),
    project: () => usage.projects.map((row) => ({ key: row.project, name: names.get(row.project)!, title: row.project, tokens: row.tokens, ...(row.project === '' ? {} : { open: () => openSessions({ project: row.project }) }) })),
    model: () => usage.models.map((row) => ({ key: row.model, name: modelTitle(row.model, models), title: models?.[row.model]?.model ?? row.model, tokens: row.tokens })),
  };
  // What sccode asked on its own is in no session, and some of it in no project; every model's part has it already.
  const background = own.reduce((sum, one) => sum + one.tokens, 0);
  const nowhere = total.tokens - usage.projects.reduce((sum, row) => sum + row.tokens, 0);
  const did = own.flatMap(({ what, tokens: count }) => (OWN[what] === undefined ? [] : [{ name: t(OWN[what]), count }]));
  const last: Readonly<Record<By, Row | undefined>> = {
    session: background === 0 ? undefined : { key: 'background', name: t('后台工作'), note: did.map((one) => one.name).join(t('、')), title: did.map((one) => `${one.name} ${tokens(one.count)}`).join('\n'), tokens: background },
    project: nowhere <= 0 ? undefined : { key: 'background', name: t('未归入项目'), note: t('后台工作'), tokens: nowhere },
    model: undefined,
  };
  return (
    <Part
      bare
      name={
        <span className="use-day" aria-live="polite">
          {name}
          {day === undefined ? null : <small>{`${tokens(day.tokens)} · ${t('{n} 轮', { n: day.turns })}`}</small>}
        </span>
      }
      side={
        <span className="use-side">
          {day === undefined ? null : (
            <button type="button" className="link quiet" data-act="all-days" onClick={() => chosen.set({ day: undefined })}>
              {spanName(all.days.length)}
            </button>
          )}
          <Segmented label={t('用量分布')} options={BY.map(({ value, name: said }) => ({ value, name: said() }))} value={by} onChange={(next) => chosen.set(day === undefined ? { by: next } : { dayBy: next })} />
        </span>
      }
      foot={sentences(t('按模型服务返回的 token 计，含输入、输出和缓存。'), usage.estimated === undefined ? undefined : t('其中 {n} 次请求，服务未返回用量，按文字长度估算。', { n: usage.estimated }), usage.unsaid === undefined ? undefined : t('另有 {n} 次请求，服务未返回用量，未计入。', { n: usage.unsaid }))}
    >
      {stale && one.failed ? (
        <Unread again={one.again} />
      ) : (
        <div className={stale ? 'use-went stale' : 'use-went'} aria-busy={stale}>
          <Shares key={`${by} ${usage.days[0]!.day} ${String(usage.days.length)}`} by={by} rows={rows[by]()} last={last[by]} total={total.tokens} />
          <More name={t('构成')} {...(hit === undefined ? {} : { now: t('缓存占读取量的 {n}%', { n: percent(hit) }) })}>
            <Made total={total} />
          </More>
        </div>
      )}
    </Part>
  );
}

const Unread = ({ again }: { readonly again: () => void }) => (
  <p className="use-failed">
    <Stands how="bad">{t('无法读取用量。')}</Stands>
    <button type="button" className="link" onClick={again}>
      {t('重试')}
    </button>
  </p>
);

const spanName = (days: number): string => (days === 1 ? t('今天') : t('近 {n} 天', { n: days }));

/** The days, and what they were spent on. */
function Spent({ usage, today }: { readonly usage: UsageView; /** Only today is in it. */ readonly today: boolean }) {
  const as = chosen.use((now) => now.as);
  const looked = chosen.use((now) => now.day);
  const { total, days } = usage;
  const day = today ? undefined : days.find((one) => one.day === looked && one.tokens > 0);
  return (
    <>
      {today ? null : (
        <Part bare name={t('每天')} side={<Segmented label={t('显示为')} options={[{ value: 'chart', name: t('图表') }, { value: 'table', name: t('表格') }]} value={as} onChange={(next) => chosen.set({ as: next })} />}>
          {as === 'chart' ? <Days key={days.length} days={days} day={day} /> : <Table days={days} total={total} day={day} />}
        </Part>
      )}
      <Went all={usage} day={day} name={day === undefined ? spanName(days.length) : dayName(day, days.at(-1))} />
    </>
  );
}

export function Usage() {
  const span = chosen.use((now) => now.span);
  const { usage, stale, failed, again } = useUsage(known, Number(span));
  return (
    <Sectioned
      label={t('用量')}
      top={
        <div className="page-top">
          <Segmented label={t('时间范围')} options={SPANS.map(({ value, name }) => ({ value, name: name() }))} value={span} onChange={(next) => chosen.set({ span: next, day: undefined })} />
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
            {failed ? <Unread again={again} /> : null}
            {/* By the days it is of: others may be chosen and not here yet. */}
            <Numbers usage={usage} today={usage.days.length === 1} />
            <Spent usage={usage} today={usage.days.length === 1} />
          </>
        )}
      </div>
    </Sectioned>
  );
}
