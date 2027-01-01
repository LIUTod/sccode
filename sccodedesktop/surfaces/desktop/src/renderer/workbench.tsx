/**
 * The workbench: the first thing seen, and where work is set going again. Above, the stage: every session that goes on,
 * whoever began it, a line each, one of them open (`stageall.tsx`), and all that goes on in one, the others over it, a press
 * further (`stage.tsx`); with nothing under way, what ended last. What waits for the person is answered there. Below,
 * the projects, each open to its sessions, its changes and a new session, with what is suggested; what today used; what
 * has ended and what runs next. In the first days something to begin with.
 * Each session stands once. At the foot words are written for one of them or for several (`benchbar.tsx`), without going
 * there. It changes as things happen, and nothing moves under the pointer. Only what the host says: no zeros, and no place held for
 * what there is none of. Before the first task, the three steps to begin (`welcome.tsx`).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

import type { ComputerView, SessionSummary } from '@sccode/session/protocol';
import { taskName } from '@sccode/session/titles';

import { pointed } from './askrow.tsx';
import { BenchBar } from './benchbar.tsx';
import { aim, chosenBy } from './benchbar.ts';
import { bench, coming, markRead, useUnread, useWaiting } from './bench.ts';
import { Row } from './benchlist.tsx';
import { apart, atWork, awayRows, endedRows, glance, projectRows, WAITING_DOTS, WAITING_TAGS, type AwayRow, type ProjectRow } from './benchrows.ts';
import { projectOf } from './belongs.ts';
import { Switch } from './controls.tsx';
import { endedWell, endWord } from './endwords.ts';
import { everyWords } from './every.ts';
import { openThere } from './farchoose.ts';
import { folderName, projectName, shownPath } from './foldername.ts';
import { useGitStates } from './gitstates.ts';
import { askingOf, folderNames, folderPieces, projectsStand } from './historyrows.ts';
import { Gauges } from './gauges.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { live } from './live.ts';
import { Named } from './named.tsx';
import { Examples } from './newpage.tsx';
import { GrowthOffers } from './offers.tsx';
import { toggleSmallWindow } from './panels.tsx';
import { setView } from './review.ts';
import { openSettings } from './settings/nav.ts';
import { staged } from './staged.ts';
import { Stage } from './stage.tsx';
import { StageAll } from './stageall.tsx';
import { useSaying } from './stagesay.tsx';
import { Clock } from './stageparts.tsx';
import { restsOn, stoodOn, viewOf, type Going } from './stagerows.ts';
import { useInside, useMinute, useStays, useStill, type Held } from './still.ts';
import { actions, useStore } from './store.ts';
import { called } from './tabwords.ts';
import { openTasks } from './taskview.ts';
import { Today } from './today.tsx';
import { Welcome, useFirstRun } from './welcome.tsx';
import { soon, stamp } from './when.ts';
import { openSessions } from './sessionsview.ts';
import { tilde } from './windows/projects.tsx';

export { folderName };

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
  const [names, pieces] = [folderNames(paths), folderPieces(paths)];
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
          <button type="button" className="link" data-act="open-there" onClick={(event) => void openThere(event.currentTarget)}>
            {t('服务器上的文件夹')}
          </button>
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
                  <button type="button" className="b-name" aria-expanded={on} title={shownPath(path)} onClick={() => opened.set({ path: on ? '' : path })}>
                    <Icon name="right" />
                    <span className="grow">
                      <span>
                        <Named of={pieces.get(path)!} />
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
    return its === undefined ? undefined : projectName(projectOf(its));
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

/** So many of the runs to come. */
const COMING = 4;
/** Paused here, with the time it would have run: it keeps its place, to be set going again, until the workbench is left. */
const paused = live<Readonly<Record<string, string | undefined>>>({});

/** The next few scheduled runs, the soonest first, each with its switch. */
function Next() {
  const schedules = bench.use((now) => now.schedules);
  const all = bench.use((now) => now.together.paused !== undefined);
  const here = paused.use((now) => now);
  const next = coming(schedules);
  const now = useMinute(next.length > 0);
  const [busy, setBusy] = useState<string | undefined>();
  useEffect(() => () => paused.set((had) => Object.fromEntries(Object.keys(had).map((id) => [id, undefined]))), []);
  if (schedules.length === 0) return null;
  const rows = [...next, ...schedules.flatMap((one) => (one.next === undefined && one.paused !== undefined && here[one.id] !== undefined ? [{ ...one, next: here[one.id]! }] : []))].sort((a, b) => (a.next < b.next ? -1 : 1)).slice(0, COMING);
  const set = async (one: (typeof rows)[number], on: boolean): Promise<void> => {
    setBusy(one.id);
    if (!on) paused.set({ [one.id]: one.next });
    const answer = await actions.ask({ kind: 'save-schedule', schedule: one.id, set: { paused: !on } });
    actions.fail(on ? t('未能启用定时任务') : t('未能停用定时任务'), 'error' in answer ? answer.error : undefined);
    setBusy(undefined);
  };
  return (
    <section className="sec" data-sec="next">
      <h3>
        {t('接下来')}
        <button type="button" className="link" data-tool="tasks" onClick={() => openTasks({ page: 'list' })}>
          {t('全部')}
        </button>
      </h3>
      {rows.length === 0 ? (
        <p>{all ? t('全部定时任务已暂停') : t('定时任务均已停用')}</p>
      ) : (
        <ul className="rows">
          {rows.map((one) => {
            const { at, left } = soon(one.next, now);
            const on = one.paused === undefined;
            return (
              <Row
                key={one.id}
                gone={!on}
                title={taskName(one)}
                why={on ? `${at} · ${left}` : t('已停用')}
                about={`${everyWords(one.every)} · ${projectName(one.project)}`}
                act={all ? undefined : <Switch label={t('按时运行 {name}', { name: taskName(one) })} on={on} disabled={busy === one.id} onChange={(to) => void set(one, to)} />}
                open={() => openTasks({ page: 'one', id: one.id })}
              />
            );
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
      {t('未安装 git：命令修改的文件无法撤销')}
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

/** One of the others on the stage, while it shows one of them. */
interface Other {
  readonly session: string;
  readonly title: string;
  readonly dot: string;
  readonly word: string;
  readonly about?: string | undefined;
  readonly since?: string | undefined;
}

/** So many stand over the stage; the rest behind their number, until it is pressed. */
const OTHERS = 4;
function Others({ rows, look }: { readonly rows: readonly Other[]; readonly look: (session: string) => void }) {
  const [all, setAll] = useState(false);
  if (rows.length === 0) return null;
  // One that waits for the person is never behind the number.
  const waits = rows.filter((row) => row.dot.startsWith('waiting'));
  const first = new Set([...waits, ...rows.filter((row) => !waits.includes(row)).slice(0, Math.max(0, OTHERS - waits.length))]);
  const more = rows.length - first.size;
  const shown = all || more === 0 ? rows : rows.filter((row) => first.has(row));
  return (
    <ul className="b-others" aria-label={t('其他会话')}>
      {shown.map(({ session, title, dot, word, about, since }) => (
        <li key={session} data-of={session} data-waits={dot.startsWith('waiting') ? '' : undefined}>
          <button type="button" className="on-line" title={[title, about ?? word].join('\n')} onClick={() => look(session)}>
            <i className={`dot ${dot}`} aria-hidden="true" />
            <span className="ell">{title}</span>
            <small>{dot === 'running' && since !== undefined ? <Clock since={since} /> : word}</small>
          </button>
        </li>
      ))}
      {more === 0 ? null : (
        <li>
          <button type="button" className="on-line" aria-expanded={all} onClick={() => setAll(!all)}>
            {all ? t('收起') : `+${String(more)}`}
          </button>
        </li>
      )}
    </ul>
  );
}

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

/** By then a workbench just opened has been told what goes on, also in a session that was begun right before. */
const SETTLES_MS = 1000;
function Bench() {
  // Nothing moves in a place the pointer or the keyboard is in: rows keep theirs, and the stage its session.
  const above = useInside();
  const below = useInside();
  const waiting = useWaiting();
  const doing = bench.use((now) => now.doing);
  const summaries = useStore((state) => state.summaries);
  const questions = useStore((state) => state.questions);
  const report = bench.use((now) => now.report);
  const missed = bench.use((now) => now.missed);
  const been = bench.use((now) => now.been);
  const unread = useUnread();
  const work = useMemo(() => atWork(doing, summaries, questions), [doing, summaries, questions]);
  const away = useMemo(() => awayRows(report, missed, summaries), [report, missed, summaries]);
  const all = useMemo(() => endedRows(away, summaries, unread, been), [away, summaries, unread, been]);

  const going: readonly Going[] = [...new Set([...waiting, ...work].map(({ session }) => session))].map((session) => ({ session, since: doing[session]?.turn?.since ?? doing[session]?.behind?.began }));
  // Opened again, the workbench begins with what goes on now; while it is open, one that has ended keeps its place.
  const had = staged.use((now) => now);
  const opened = useRef(false);
  const goes = (id: string | undefined): id is string => going.some((one) => one.session === id);
  // An archived one that still works, or asks, is there as long as it does.
  const known = (id: string): boolean => summaries.some((one) => one.id === id && (one.archived === undefined || goes(id)));
  // Just opened it may not have been told yet what goes on: what ended last, shown until then, does not stay beside it.
  const mounted = useRef(performance.now());
  const settled = useRef(false);
  const told = bench.use((now) => now.known);
  const kept = stoodOn(settled.current || (told && performance.now() - mounted.current > SETTLES_MS) ? had.stood : [], going, known);
  // With nothing under way, and nothing that stood there before, what ended last.
  const rest = useMemo(() => (kept.length > 0 ? kept : restsOn(summaries.flatMap(({ id, last, archived }) => (last === undefined || last.state === 'running' || archived !== undefined ? [] : [{ session: id, at: last.at }])))), [kept, summaries]);
  const before = useRef(rest);
  const stood = rest.length === before.current.length && rest.every((one, n) => one === before.current[n]) ? before.current : rest;
  before.current = stood;
  const into = opened.current || goes(had.into) ? had.into : undefined;
  const place = useRef<HTMLDivElement>(null);
  const under = useRef<HTMLDivElement>(null);
  useStays(below.inside, '.overview', place, under);
  // Kept here, it goes on in whichever of the two stages the session stands.
  const saying = useSaying(place);
  const view = viewOf({ into, stood, known });
  const on = view === undefined || view === 'all' ? undefined : view.session;
  useEffect(() => {
    opened.current = true;
    if (going.length > 0) settled.current = true;
    // Of all of them, which is meant is said there (`stageall.tsx`).
    if (stood !== had.stood || into !== had.into || (on !== undefined && on !== had.on)) staged.set({ stood, into, ...(on === undefined ? {} : { on }) });
  });
  const look = useCallback((session: string | undefined): void => staged.set({ into: session }), []);
  // What had the keys may go with the press: they go to the card of the session looked at before, else to the name at the top.
  const keys = useRef<Element | null>(null);
  const looked = useRef(on);
  // Read before each drawing too: a window behind others is told of no focus.
  if (place.current?.contains(document.activeElement) === true) keys.current = document.activeElement;
  useEffect(() => {
    const had = keys.current;
    if (had !== null && !had.isConnected) {
      keys.current = null;
      if (document.activeElement === document.body) (place.current?.querySelector<HTMLElement>(`.st-card[data-node="${looked.current ?? ''}"] .st-name`) ?? place.current?.querySelector<HTMLElement>('.st-what > button, .st-card button.st-name'))?.focus({ preventScroll: true });
    }
    looked.current = on;
  });

  const stands = useMemo(() => [...new Set([...stood, ...(on === undefined ? [] : [on])])].map((session) => ({ session })), [stood, on]);
  const others = on === undefined ? [] : stood.flatMap((session): Other[] => {
    if (session === on) return [];
    const [asks, runs, summary] = [waiting.find((row) => row.session === session), work.find((row) => row.session === session), summaries.find((one) => one.id === session)];
    const title = called(summary);
    if (asks !== undefined) return [{ session, title, dot: WAITING_DOTS[asks.kind], word: t(WAITING_TAGS[asks.kind]), about: asks.why }];
    if (runs !== undefined) return [{ session, title, dot: runs.waits === true ? 'hold' : 'running', word: runs.waits === true ? t('等待中') : t('运行中'), about: [...runs.facts, runs.where].filter((one) => one !== undefined).join(' · '), since: runs.since ?? doing[session]?.behind?.began }];
    const end = summary?.last;
    return [{ session, title, dot: end === undefined || end.state === 'running' ? 'unread' : endedWell(end) ? 'ok' : end.state === 'failed' || end.state === 'lost' ? 'bad' : 'unread', word: end === undefined || end.state === 'running' ? t('已结束') : endWord(end) }];
  });
  const over = useMemo(() => glance(apart(all, waiting, work, stands), ENDED), [all, waiting, work, stands]);
  const rows = useStill(over, below.inside).rows.slice(0, ENDED);
  const paths = usePaths();
  const placed = useMemo(() => new Set([...waiting, ...work, ...over, ...stands].flatMap((row) => row.session ?? [])), [waiting, work, over, stands]);
  const projects = useStill(useMemo(() => projectRows(paths, summaries, placed, LATEST), [paths, summaries, placed]), below.inside);
  const its = useMemo(() => waiting.filter((row) => row.session === on), [waiting, on]);
  const begun = summaries.filter((one) => one.archived === undefined).length;
  const heading = its.length > 0 ? t('待处理') : goes(on) ? t('进行中') : t('已结束');
  return (
    <div className="bench">
      <Gauges />
      {view === undefined ? null : (
        <div
          className="b-above"
          ref={place}
          {...above.on}
          onFocus={(event) => {
            keys.current = event.target;
            above.on.onFocus(event);
          }}
          onBlur={(event) => {
            keys.current = null;
            above.on.onBlur(event);
          }}
          onPointerMove={pointed}
          // While words are written at the foot, a card pressed is one more session they go to, and they keep the keys.
          onMouseDownCapture={(event) => chosenBy(event.target) !== undefined && event.preventDefault()}
          onClickCapture={(event) => {
            const chosen = chosenBy(event.target);
            if (chosen === undefined) return;
            event.stopPropagation();
            aim(chosen);
          }}
        >
          {on === undefined ? (
            <StageAll sessions={stood} waiting={waiting} held={above.inside} look={look} saying={saying} />
          ) : (
            <>
              <div className="b-over">
                <button type="button" className="btn quiet small on-line b-back" data-act="all" onClick={() => look(undefined)}>
                  <Icon name="left" />
                  {t('全部会话')}
                </button>
                <h3>{heading}</h3>
                <Others rows={others} look={look} />
              </div>
              <Stage key={on} session={on} rows={its} saying={saying} />
            </>
          )}
        </div>
      )}
      <div className="b-below" ref={under} {...below.on}>
        <div className="b-box">
          <Projects held={projects} />
          <GrowthOffers />
          {begun < BEGUN ? <Begin /> : null}
        </div>
        <div className="b-box">
          <Today />
        </div>
        <div className="b-box">
          <Ended rows={rows} told={away.some((row) => row.session === undefined || row.turn! > (been[row.session] ?? 0))} />
          <Next />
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
    <>
      <div className="overview">
        <Bench />
      </div>
      <BenchBar />
    </>
  );
}
