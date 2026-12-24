/**
 * The workbench: the first thing seen — what waits for the person, what is at work now, what happened while they were
 * away, then the latest sessions, each session once; beside them what runs next, what is suggested, and in the first days
 * something to begin with; last the tokens used and what this computer lacks. Every row opens the place it is about, at
 * its turn. It changes as things happen, and nothing moves under the pointer. Only what the host says: nothing made up,
 * no zeros, and no place held for what there is none of. Before the first task, the three steps to begin (`welcome.tsx`).
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';

import type { ComputerView, SessionSummary } from '@sccode/session/protocol';

import { bench, lateOf, markRead, useWaiting } from './bench.ts';
import { apart, atWork, awayRows, glance, WAITING_DOTS, WAITING_TAGS, type AwayRow, type WaitingRow, type WorkRow } from './benchrows.ts';
import { everyWords } from './every.ts';
import { t } from './i18n.ts';
import { tokens } from './meters.ts';
import { Examples } from './newpage.tsx';
import { GrowthOffers } from './offers.tsx';
import { toggleSmallWindow } from './panels.tsx';
import { Ring } from './ring.tsx';
import { openSettings } from './settings/nav.ts';
import { useInside, useMinute, useStill, type Held } from './still.ts';
import { actions, useStore } from './store.ts';
import { called } from './tabwords.ts';
import { openTasks } from './taskview.ts';
import { Welcome, useFirstRun } from './welcome.tsx';
import { amid, between, dayAndTime, soon, stamp } from './when.ts';

export const folderName = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? path;

/** One row: a dot, what it is, a line about it, and what is said at its end. The whole of it is the button. `about`: told on pointing at it, where no line says it. */
function Row({ of, dot, label, title, why, about = why, end, open, gone = false, urgent = false, act }: { /** The session it is of. */ readonly of?: string | undefined; readonly about?: string | undefined; readonly dot?: string | undefined; readonly label?: string | undefined; readonly title: string; readonly why?: string | undefined; readonly end?: ReactNode; readonly open: () => void; readonly gone?: boolean; readonly urgent?: boolean; readonly act?: string | undefined }) {
  return (
    <li className={gone ? 'gone' : undefined}>
      <button type="button" className="bench-row" data-act={act} data-of={of} title={about === undefined ? title : `${title}\n${about}`} onClick={open}>
        <span className="slot">{dot === undefined ? null : <i className={`dot ${dot}`} role={label === undefined ? undefined : 'img'} aria-label={label} />}</span>
        <span className="grow">
          <span>{title}</span>
          {why === undefined ? null : <span className="why">{why}</span>}
        </span>
        {end === undefined ? null : <span className={urgent ? 'tag' : 'time'}>{end}</span>}
      </button>
    </li>
  );
}

function Waiting({ held }: { readonly held: Held<WaitingRow> }) {
  if (held.rows.length === 0) return null;
  const left = held.rows.filter((row) => !held.gone(row)).length;
  return (
    <section className="sec" data-sec="waiting">
      <h3>
        <span>
          {t('待处理')}
          {left > 0 ? <b className="count wait">{left}</b> : null}
        </span>
      </h3>
      <ul className="rows">
        {held.rows.map((row) => (
          <Row
            key={row.key}
            of={row.session}
            dot={held.gone(row) ? 'ok' : WAITING_DOTS[row.kind]}
            label={t(WAITING_TAGS[row.kind])}
            title={row.title}
            why={row.why}
            end={held.gone(row) ? t('已处理') : t(WAITING_TAGS[row.kind])}
            urgent={!held.gone(row)}
            gone={held.gone(row)}
            open={() => void (row.turn === undefined ? actions.open(row.session) : actions.openAt(row.session, row.turn))}
          />
        ))}
      </ul>
    </section>
  );
}

function AtWork({ held }: { readonly held: Held<WorkRow> }) {
  const now = useMinute(held.rows.some((row) => row.since !== undefined));
  if (held.rows.length === 0) return null;
  return (
    <section className="sec" data-sec="work">
      <h3>{t('进行中')}</h3>
      <ul className="rows">
        {held.rows.map((row) => {
          const gone = held.gone(row);
          const ms = row.since === undefined ? undefined : Math.max(0, now.getTime() - Date.parse(row.since));
          return (
            <Row
              key={row.key}
              of={row.session}
              dot={gone ? 'ok' : row.waits === true ? 'hold' : 'running'}
              label={gone ? t('已结束') : row.waits === true ? t('等待中') : t('运行中')}
              title={row.title}
              why={row.facts.join(' · ')}
              gone={gone}
              end={
                gone ? (
                  t('已结束')
                ) : (
                  <>
                    {row.share === undefined ? null : <Ring share={row.share} />}
                    {ms === undefined ? null : between(ms)}
                  </>
                )
              }
              open={() => void actions.open(row.session)}
            />
          );
        })}
      </ul>
    </section>
  );
}

const AWAY_LABELS: Readonly<Record<AwayRow['dot'], () => string>> = { ok: () => t('已完成'), bad: () => t('失败'), missed: () => t('错过'), unread: () => t('已停止') };
/** As many as a glance takes in; the rest on asking. */
const AWAY_SHOWN = 6;

function Away({ rows, since }: { readonly rows: readonly AwayRow[]; readonly since: string }) {
  const been = bench.use((now) => now.been);
  const [all, setAll] = useState(false);
  const shown = all ? rows : glance(rows, AWAY_SHOWN);
  return (
    <section className="sec" data-sec="away">
      <h3>
        <span>
          {t('离开期间')} <span className="time">{t('{when} 起', { when: amid(dayAndTime(since)) })}</span>
        </span>
        <button type="button" className="link" data-act="away-read" onClick={markRead}>
          {t('全部标为已读')}
        </button>
      </h3>
      <ul className="rows">
        {shown.map((row) => (
          <Row
            key={row.key}
            of={row.session}
            dot={row.dot}
            label={AWAY_LABELS[row.dot]()}
            title={row.title}
            why={row.why}
            end={stamp(row.at)}
            gone={row.session !== undefined && row.turn! <= (been[row.session] ?? 0)}
            open={() => (row.session === undefined ? openTasks({ page: 'one', id: row.schedule! }) : void actions.openAt(row.session, row.turn!))}
          />
        ))}
      </ul>
      {rows.length > AWAY_SHOWN ? (
        <button type="button" className="link" onClick={() => setAll(!all)}>
          {all ? t('收起') : t('其余 {n} 项', { n: rows.length - AWAY_SHOWN })}
        </button>
      ) : null}
    </section>
  );
}

/** So many of the latest sessions; all of them are in the history. */
const RECENT = 6;
type Latest = SessionSummary & { readonly key: string; readonly session: string };

/** The latest that stand nowhere above: none of them waits for the person, and one at work is there only until the column is let go. */
function Recent({ rows }: { readonly rows: readonly Latest[] }) {
  const unread = useStore((state) =>
    Object.values(state.sessions)
      .filter((session) => session.unread && !session.running)
      .map((session) => session.id)
      .join(' '),
  );
  if (rows.length === 0) return null;
  // Which project, only where they are of more than one.
  const several = new Set(rows.map((one) => one.project)).size > 1;
  return (
    <section className="sec" data-sec="recent">
      <h3>
        {t('最近会话')}
        <button type="button" className="link" data-tool="sessions" onClick={() => toggleSmallWindow('sessions')}>
          {t('全部')}
        </button>
      </h3>
      <ul className="rows">
        {rows.map((one) => {
          const [dot, label] = one.running ? ['running', t('运行中')] : unread.split(' ').includes(one.id) ? ['unread', t('已完成，未查看')] : [];
          return (
            <Row
              key={one.id}
              of={one.id}
              dot={dot}
              label={label}
              title={called(one)}
              about={one.project}
              end={
                <>
                  {several ? <span className="ell">{folderName(one.project)}</span> : null}
                  {stamp(one.updated)}
                </>
              }
              open={() => void actions.open(one.id)}
            />
          );
        })}
      </ul>
    </section>
  );
}

/** The next few scheduled runs, the soonest first. */
function Next() {
  const schedules = bench.use((now) => now.schedules);
  const next = schedules.flatMap((one) => (one.next === undefined ? [] : [{ ...one, next: one.next }])).sort((a, b) => (a.next < b.next ? -1 : 1));
  const now = useMinute(next.length > 0);
  if (schedules.length === 0) return null;
  return (
    <section className="sec" data-sec="next">
      <h3>
        {t('接下来')}
        <button type="button" className="link" data-tool="tasks" onClick={() => openTasks({ page: 'list' })}>
          {t('全部')}
        </button>
      </h3>
      {next.length === 0 ? (
        <p>{t('定时任务均已暂停。')}</p>
      ) : (
        <ul className="rows">
          {next.slice(0, 4).map((one) => {
            const { at, left } = soon(one.next, now);
            return <Row key={one.id} title={one.name ?? one.task.split('\n')[0]!} why={`${everyWords(one.every)} · ${folderName(one.project)}`} end={`${at} · ${left}`} open={() => openTasks({ page: 'one', id: one.id })} />;
          })}
        </ul>
      )}
    </section>
  );
}

/** What this computer lacks, when that changes what sccode does. */
function Lacking() {
  const connected = useStore((state) => state.connected);
  const [computer, setComputer] = useState<ComputerView | undefined>();
  useEffect(() => {
    if (connected) void actions.ask({ kind: 'computer' }).then((answer) => 'computer' in answer && setComputer(answer.computer));
  }, [connected]);
  // That commands are not shut in is said where a permission is chosen (`shutin.ts`).
  if (computer === undefined || computer.git) return null;
  return (
    <p className="bench-lacks" data-sec="computer">
      {t('未安装 git：撤销仅还原文件工具修改的文件')}
      <button type="button" className="link" onClick={() => openSettings('computer')}>
        {t('详情')}
      </button>
    </p>
  );
}

/** The tokens used, a day a bar, once there are any: the way to the whole of it. */
function Used() {
  const usage = bench.use((now) => now.usage);
  const days = usage?.days.slice(-14) ?? [];
  const most = Math.max(0, ...days.map((day) => day.tokens));
  if (usage === undefined || most === 0) return null;
  return (
    <button type="button" className="bench-used" data-tool="usage" onClick={() => toggleSmallWindow('usage')}>
      <span>{t('用量')}</span>
      <span className="mini-days" role="img" aria-label={t('近 14 天每日用量')}>
        {days.map((day, at) => (
          // A day of use is never nothing: at least a line; a day of none draws no bar.
          <i key={day.day} className={at === days.length - 1 ? 'now' : undefined} style={{ height: day.tokens === 0 ? '0' : `${String(Math.max(8, (day.tokens / most) * 100))}%` }} />
        ))}
      </span>
      {usage.today.tokens === 0 ? null : <small>{t('今天 {n} token', { n: tokens(usage.today.tokens) })}</small>}
    </button>
  );
}

/** The first days: tasks to begin with, until so many sessions were begun. */
const BEGUN = 3;
function Begin() {
  const project = useStore((state) => state.projects[0]);
  if (project === undefined) return null;
  return (
    <section className="sec" data-sec="begin">
      <h3>{t('示例任务')}</h3>
      <Examples project={project} />
    </section>
  );
}

/** The groups of the first column, in their order. */
const GROUPS = ['waiting', 'work', 'away', 'recent'] as const;
type Group = { readonly key: (typeof GROUPS)[number] };

function Bench() {
  // Nothing moves in the column the pointer or the keyboard is in: rows keep their places, a group that comes is last.
  const { inside, on } = useInside();
  const waiting = useStill(useWaiting(), inside);
  const doing = bench.use((now) => now.doing);
  const summaries = useStore((state) => state.summaries);
  const questions = useStore((state) => state.questions);
  const report = bench.use((now) => now.report);
  const missed = bench.use((now) => now.missed);
  const since = bench.use((now) => now.since);
  const schedules = bench.use((now) => now.schedules);
  const going = useMemo(() => atWork(doing, summaries, questions), [doing, summaries, questions]);
  const work = useStill(useMemo(() => apart(going, waiting.rows), [going, waiting.rows]), inside);
  const moved = useMemo(() => awayRows(report, missed, summaries, lateOf(schedules)), [report, missed, summaries, schedules]);
  const away = useMemo(() => apart(moved, waiting.rows, work.rows), [moved, waiting.rows, work.rows]);
  const kept = useMemo(() => summaries.flatMap((one): readonly Latest[] => (one.archived === undefined ? [{ ...one, key: one.id, session: one.id }] : [])), [summaries]);
  const latest = useMemo(() => apart(kept, waiting.rows, work.rows, away).slice(0, RECENT), [kept, waiting.rows, work.rows, away]);
  const recent = useStill(latest, inside).rows.slice(0, RECENT);
  const has: Readonly<Record<Group['key'], boolean>> = { waiting: waiting.rows.length > 0, work: work.rows.length > 0, away: away.length > 0, recent: recent.length > 0 };
  const groups = useStill(useMemo((): readonly Group[] => GROUPS.filter((key) => has[key]).map((key) => ({ key })), [has.waiting, has.work, has.away, has.recent]), inside);
  return (
    <div className="bench">
      <div className="bench-grid">
        <div className="stack" {...on}>
          {groups.rows.map(({ key }) =>
            key === 'waiting' ? (
              <Waiting key={key} held={waiting} />
            ) : key === 'work' ? (
              <AtWork key={key} held={work} />
            ) : key === 'away' ? (
              away.length === 0 || since === undefined ? null : <Away key={key} rows={away} since={since} />
            ) : (
              <Recent key={key} rows={recent} />
            ),
          )}
          {groups.rows.length === 0 ? <p className="muted">{t('暂无会话。在下方输入任务，开始新会话。')}</p> : null}
        </div>
        <div className="stack">
          <Next />
          <GrowthOffers />
          {kept.length < BEGUN ? <Begin /> : null}
        </div>
        <Used />
      </div>
      <Lacking />
    </div>
  );
}

export function Workbench() {
  const first = useFirstRun();
  const listed = useStore((state) => state.settings !== undefined && state.listedOnce);
  // What is at work has a group above others: drawn with them, not into them a moment later.
  const ready = bench.use((now) => now.known) && listed;
  if (!ready)
    return (
      <div className="overview center">
        <span className="slow">{t('加载中…')}</span>
      </div>
    );
  if (first !== undefined) return <Welcome {...first} />;
  return (
    <div className="overview">
      <Bench />
    </div>
  );
}
