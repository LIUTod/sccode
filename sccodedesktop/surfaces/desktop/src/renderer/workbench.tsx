/**
 * The workbench: the first thing seen, and where work is set going again. What waits for the person is answered here
 * (`askrow.tsx`), what is at work can be stopped here, and each project opens to its sessions, its changes and a new
 * session: beside these in a wide window, under them in another. In the last column what has ended, what runs next, what
 * is suggested, and in the first days something to begin with.
 * Each session stands once. Nothing is written here: words go to a session, whose page says which project it is in. It
 * changes as things happen, and nothing moves under the pointer. Only what the host says: no zeros, and no place held for
 * what there is none of. Before the first task, the three steps to begin (`welcome.tsx`).
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import type { ComputerView, SessionSummary } from '@sccode/session/protocol';
import { longWords } from '@sccode/session/words';

import { AskRow } from './askrow.tsx';
import { bench, coming, lateOf, markRead, taskName, useUnread, useWaiting } from './bench.ts';
import { apart, atWork, awayRows, endedRows, glance, projectRows, type AwayRow, type ProjectRow, type WaitingRow, type WorkRow } from './benchrows.ts';
import { projectOf } from './belongs.ts';
import { failure } from './client.ts';
import { everyWords } from './every.ts';
import { useGitStates } from './gitstates.ts';
import { askingOf, folderNames, projectsStand } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { live } from './live.ts';
import { Examples } from './newpage.tsx';
import { GrowthOffers } from './offers.tsx';
import { toggleSmallWindow } from './panels.tsx';
import { setView } from './review.ts';
import { Ring } from './ring.tsx';
import { openSettings } from './settings/nav.ts';
import { getPrefs } from './prefs.ts';
import { useInside, useMinute, useSeconds, useStill, type Held } from './still.ts';
import { actions, useStore } from './store.ts';
import { called } from './tabwords.ts';
import { openTasks } from './taskview.ts';
import { Welcome, useFirstRun } from './welcome.tsx';
import { between, soon, stamp } from './when.ts';
import { openSessions } from './sessionsview.ts';
import { tilde } from './windows/projects.tsx';

export const folderName = (path: string): string => path.split(/[\\/]/).filter((part) => part !== '').at(-1) ?? path;

/** What a session changed, in its own window beside it. */
async function showChanges(session: string, turn?: number): Promise<void> {
  await (turn === undefined ? actions.open(session) : actions.openAt(session, turn));
  actions.showTool(session, 'changes');
}
/** What is not committed in a project, in a new session: there it can be looked through, and asked about. */
export async function reviewChanges(project: string): Promise<void> {
  const id = await actions.newSession(project);
  if (id === undefined) return;
  setView(id, { scope: 'head' });
  actions.showTool(id, 'changes');
}

export async function openFolder(): Promise<void> {
  const path = await actions.addProject();
  if (path !== undefined) await actions.newSession(path);
}

/** Of the groups below: also drawn in the small window of the system's bar (`small.tsx`), which `leave`s for what opens in this one. */
type Leaves = { readonly leave?: (() => void) | undefined };

/** One row: a dot, what it is and a line about it, all of it the button that opens it; at its end what is said, or done, there. `about`: told on pointing at it. `after`: the dot stands after the name, where not every row has one: the names stay in line. */
export function Row({ of, dot, after = false, label, title, why, about = why, end, act, open, gone = false }: { /** The session it is of. */ readonly of?: string | undefined; readonly dot?: string | undefined; readonly after?: boolean; readonly label?: string | undefined; readonly title: string; readonly why?: string | undefined; readonly about?: string | undefined; readonly end?: ReactNode; readonly act?: ReactNode; readonly open: () => void; readonly gone?: boolean }) {
  const state = dot === undefined ? null : <i className={`dot ${dot}`} role={label === undefined ? undefined : 'img'} aria-label={label} />;
  return (
    <li className={gone ? 'gone' : undefined} data-of={of}>
      <button type="button" className="bench-row" title={about === undefined ? title : `${title}\n${about}`} onClick={open}>
        {after ? null : state}
        <span className="grow">
          <span>
            {after ? <span className="ell">{title}</span> : title}
            {after ? state : null}
          </span>
          {why === undefined ? null : <span className="why">{why}</span>}
        </span>
        {end === undefined ? null : <span className="time">{end}</span>}
      </button>
      {act}
    </li>
  );
}

export function Waiting({ held, leave }: { readonly held: Held<WaitingRow> } & Leaves) {
  const summaries = useStore((state) => state.summaries);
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
      <ul className="b-sheet">
        {held.rows.map((row) => {
          const its = summaries.find((one) => one.id === row.session);
          return <AskRow key={row.key} leave={leave} row={row} gone={held.gone(row)} project={its?.project ?? ''} where={its === undefined ? undefined : folderName(projectOf(its))} />;
        })}
      </ul>
    </section>
  );
}

/** `page`: the other window it is drawn in, where each second counts. */
export function AtWork({ held, page, leave }: { readonly held: Held<WorkRow>; readonly page?: Window } & Leaves) {
  const counts = held.rows.some((row) => row.since !== undefined);
  const minute = useMinute(counts && page === undefined);
  const second = useSeconds(counts && page !== undefined, page);
  const long = (since: string): string => (page === undefined ? between(Math.max(0, minute.getTime() - Date.parse(since))) : longWords(second.getTime() - Date.parse(since), getPrefs().language));
  const [stopping, setStopping] = useState<ReadonlySet<string>>(new Set());
  if (held.rows.length === 0) return null;
  const stop = (session: string, since: string): void => {
    setStopping((had) => new Set([...had, session + since]));
    // Not told, as when the way to the service fell meanwhile: the button is there again.
    void actions.ask({ kind: 'stop', session }).then((answer) => failure(answer) !== undefined && setStopping((had) => new Set([...had].filter((one) => one !== session + since))));
  };
  return (
    <section className="sec" data-sec="work">
      <h3>{t('进行中')}</h3>
      <ul className="b-sheet">
        {held.rows.map((row) => {
          const gone = held.gone(row);
          const { since } = row;
          return (
            <Row
              key={row.key}
              of={row.session}
              dot={gone ? 'ok' : row.waits === true ? 'hold' : 'running'}
              label={gone ? t('已结束') : row.waits === true ? t('等待中') : t('运行中')}
              title={row.title}
              why={(page === undefined ? [...row.facts, row.where] : [row.where, ...row.facts]).filter((fact) => fact !== undefined).join(' · ')}
              gone={gone}
              end={
                gone ? (
                  t('已结束')
                ) : (
                  <>
                    {row.share === undefined ? null : <Ring share={row.share} />}
                    {since === undefined ? null : long(since)}
                  </>
                )
              }
              act={
                gone || since === undefined ? null : (
                  <button type="button" className="icon" data-act="stop" disabled={stopping.has(row.session + since)} aria-label={t('停止 {name}', { name: row.title })} title={t('停止')} onClick={() => stop(row.session, since)}>
                    <Icon name="stop" />
                  </button>
                )
              }
              open={() => {
                leave?.();
                void actions.open(row.session);
              }}
            />
          );
        })}
      </ul>
    </section>
  );
}

/** So many projects, those pinned first, then the latest; the others are in the projects' window. */
const PROJECTS = 6;
/** So many of the latest sessions in one that is open. */
const LATEST = 4;
/** The project whose sessions are shown: one at a time, the first until another is chosen; '': none. */
const opened = live<{ readonly path?: string }>({});

function Projects({ held }: { readonly held: Held<ProjectRow> }) {
  const views = useStore((state) => state.projectViews);
  const summaries = useStore((state) => state.summaries);
  const chosen = opened.use((now) => now.path);
  // Folders come and go outside sccode.
  useEffect(() => void actions.refreshProjects(), []);
  const paths = useMemo(() => held.rows.map((row) => row.key), [held.rows]);
  const git = useGitStates(paths);
  const names = folderNames(paths);
  const waiting = useWaiting();
  const unread = useUnread();
  const stands = useMemo(() => projectsStand(summaries, askingOf(waiting), unread), [summaries, waiting, unread]);
  const open = chosen !== undefined && (chosen === '' || paths.includes(chosen)) ? chosen : paths[0];
  const more = views.filter((one) => one.there).length > held.rows.length;
  return (
    <section className="sec" data-sec="projects">
      <h3>
        {t('项目')}
        <span className="links">
          {more ? (
            <button type="button" className="link" data-tool="projects" onClick={() => toggleSmallWindow('projects')}>
              {t('全部')}
            </button>
          ) : null}
          <button type="button" className="link" data-act="open-folder" onClick={() => void openFolder()}>
            {t('打开文件夹')}
          </button>
        </span>
      </h3>
      {held.rows.length === 0 ? null : (
        <ul className="b-sheet">
          {held.rows.map(({ key: path, sessions, all }) => {
            const its = git[path] ?? undefined;
            const state = its === undefined ? undefined : [its.branch, ...(its.changed > 0 ? [t('{n} 处未提交', { n: its.changed })] : [])].join(' · ');
            const name = names.get(path)!;
            const on = path === open;
            const now = stands.get(path);
            return (
              <li key={path} className="b-proj" data-project={path}>
                <div className="b-line">
                  <button type="button" className="b-name" aria-expanded={on} title={path} onClick={() => opened.set({ path: on ? '' : path })}>
                    <Icon name="right" />
                    <span className="grow">
                      <span>
                        <b className="ell">{name}</b>
                        {now === undefined ? null : <i className={`dot ${now.dot}`} role="img" aria-label={now.label} title={now.label} />}
                      </span>
                      {/* Its room is there before it is known; where it is no repository, the folder it is in. */}
                      <span className="why">{git[path] === undefined ? '\u00a0' : (state ?? tilde(path))}</span>
                    </span>
                  </button>
                  {its === undefined || its.changed === 0 ? null : (
                    <button type="button" className="btn plain small" data-act="changes" title={t('在新会话中查看未提交的改动')} onClick={() => void reviewChanges(path)}>
                      {t('改动')}
                    </button>
                  )}
                  <button type="button" className="btn quiet small" data-act="new" aria-label={t('在 {name} 新建会话', { name })} onClick={() => void actions.newSession(path)}>
                    <Icon name="plus" />
                    {t('新会话')}
                  </button>
                </div>
                {!on ? null : (
                  <ul className="b-in">
                    {sessions.map((one) => (
                      <Row key={one.id} of={one.id} title={called(one)} end={stamp(one.updated)} open={() => void actions.open(one.id)} />
                    ))}
                    {all > sessions.length ? (
                      <li>
                        <button type="button" className="bench-row all" data-act="all" onClick={() => openSessions({ project: path })}>
                          {t('全部 {n} 个会话', { n: all })}
                        </button>
                      </li>
                    ) : all === 0 ? (
                      <li className="none">{t('暂无会话')}</li>
                    ) : null}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

const ENDED_LABELS: Readonly<Record<AwayRow['dot'], () => string>> = { ok: () => t('已完成，未读'), bad: () => t('失败，未读'), missed: () => t('错过'), unread: () => t('已停止，未读') };
/** As many as a glance takes in; the rest are in the sessions' window. */
const ENDED = 5;

function Ended({ rows, told }: { readonly rows: readonly AwayRow[]; /** Some of them are from a time away, to be read as a whole. */ readonly told: boolean }) {
  const summaries = useStore((state) => state.summaries);
  const several = useStore((state) => state.projects.length > 1);
  if (rows.length === 0) return null;
  /** The project of one, where there are others. */
  const of = (session: string | undefined): string | undefined => {
    const its = several && session !== undefined ? summaries.find((one) => one.id === session) : undefined;
    return its === undefined ? undefined : folderName(projectOf(its));
  };
  return (
    <section className="sec" data-sec="ended">
      <h3>
        {t('最近结束')}
        <span className="links">
          {told ? (
            <button type="button" className="link" data-act="away-read" onClick={markRead}>
              {t('全部标为已读')}
            </button>
          ) : null}
          <button type="button" className="link" data-tool="sessions" onClick={() => toggleSmallWindow('sessions')}>
            {t('全部')}
          </button>
        </span>
      </h3>
      <ul className="rows">
        {rows.map((row) => (
          <Row
            key={row.key}
            of={row.session}
            dot={row.fresh === true ? row.dot : undefined}
            after
            label={ENDED_LABELS[row.dot]()}
            title={row.title}
            why={[stamp(row.at), of(row.session), row.why].filter((part) => part !== undefined).join(' · ')}
            act={
              row.changed === undefined ? null : (
                <button type="button" className="icon" data-act="changes" aria-label={t('查看 {name} 的改动', { name: row.title })} title={t('查看改动')} onClick={() => void showChanges(row.session!, row.turn)}>
                  <Icon name="diff" />
                </button>
              )
            }
            open={() => (row.session === undefined ? openTasks({ page: 'one', id: row.schedule! }) : void actions.openAt(row.session, row.turn!))}
          />
        ))}
      </ul>
    </section>
  );
}

/** The next few scheduled runs, the soonest first. */
function Next() {
  const schedules = bench.use((now) => now.schedules);
  const next = coming(schedules);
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
            return <Row key={one.id} title={taskName(one)} why={`${at} · ${left}`} about={`${everyWords(one.every)} · ${folderName(one.project)}`} open={() => openTasks({ page: 'one', id: one.id })} />;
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

/** What is to be done and where, in their order: in a wide window the projects have a column of their own. */
const GROUPS = ['waiting', 'work', 'projects'] as const;
type Group = { readonly key: (typeof GROUPS)[number] };

/** The projects there are: those pinned first, then those worked in last. */
export function usePaths(most = PROJECTS): readonly string[] {
  const views = useStore((state) => state.projectViews);
  const latest = useStore((state) => state.projects);
  return useMemo(() => {
    const its = new Map(views.map((one) => [one.path, one]));
    // Until they are listed, those known from before.
    const all = views.length === 0 ? latest : latest.filter((path) => its.get(path)?.there === true);
    const pinned = (path: string): boolean => its.get(path)?.pinned !== undefined;
    return [...all.filter(pinned), ...all.filter((path) => !pinned(path))].slice(0, most);
  }, [views, latest, most]);
}

function Bench() {
  // Nothing moves in a column the pointer or the keyboard is in: rows keep their places, a group that comes is last.
  const { inside, on } = useInside();
  const beside = useInside();
  const waiting = useStill(useWaiting(), inside);
  const doing = bench.use((now) => now.doing);
  const summaries = useStore((state) => state.summaries);
  const questions = useStore((state) => state.questions);
  const report = bench.use((now) => now.report);
  const missed = bench.use((now) => now.missed);
  const been = bench.use((now) => now.been);
  const schedules = bench.use((now) => now.schedules);
  const unread = useUnread();
  const going = useMemo(() => atWork(doing, summaries, questions), [doing, summaries, questions]);
  const work = useStill(useMemo(() => apart(going, waiting.rows), [going, waiting.rows]), inside);
  const away = useMemo(() => awayRows(report, missed, summaries, lateOf(schedules)), [report, missed, summaries, schedules]);
  const over = useMemo(() => glance(apart(endedRows(away, summaries, unread, been), waiting.rows, work.rows), ENDED), [away, summaries, unread, been, waiting.rows, work.rows]);
  const ended = useStill(over, beside.inside).rows.slice(0, ENDED);
  const paths = usePaths();
  const placed = useMemo(() => new Set([...waiting.rows, ...work.rows, ...over].flatMap((row) => row.session ?? [])), [waiting.rows, work.rows, over]);
  const projects = useStill(useMemo(() => projectRows(paths, summaries, placed, LATEST), [paths, summaries, placed]), inside);
  const [some, busy] = [waiting.rows.length > 0, work.rows.length > 0];
  const groups = useStill(useMemo((): readonly Group[] => GROUPS.filter((key) => key === 'projects' || (key === 'waiting' ? some : busy)).map((key) => ({ key })), [some, busy]), inside);
  // A wide window has a column for what is to be done: it comes and goes while nobody is in any of them.
  const column = useRef(false);
  if (!inside && !beside.inside) column.current = some || busy;
  const from = groups.rows.findIndex(({ key }) => key === 'projects');
  const kept = summaries.filter((one: SessionSummary) => one.archived === undefined).length;
  return (
    <div className="bench">
      <div className="bench-grid" data-doing={column.current || undefined}>
        <div className="b-doing" {...on}>
          {/* One that comes while the pointer is in here stands after the projects until it has gone, so they stay where they are. */}
          {[groups.rows.slice(0, from), groups.rows.slice(from)].map((its, at) => (
            <div key={at} className="stack">
              {its.map(({ key }) => (key === 'waiting' ? <Waiting key={key} held={waiting} /> : key === 'work' ? <AtWork key={key} held={work} /> : <Projects key={key} held={projects} />))}
            </div>
          ))}
        </div>
        <div className="stack" {...beside.on}>
          <Ended rows={ended} told={away.some((row) => row.session === undefined || row.turn! > (been[row.session] ?? 0))} />
          <Next />
          <GrowthOffers />
          {kept < BEGUN ? <Begin /> : null}
        </div>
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
