/**
 * The page of a session nothing was said in yet: the project it works in, itself, on one sheet over the input and as
 * wide. At the left the projects there are, each with its branch, what is not committed and how its sessions stand; at
 * the right the one chosen: where it lies, its branch, whether the session works in a copy, and its latest sessions to
 * go on with, or tasks to begin with where nothing was asked before. Under it what else there is to begin from. Every
 * part has its room from the first moment: what is known later comes into it, and nothing moves. Before anything was
 * asked anywhere, one press leaves all of this out (`SkipGuide`): the project, and the input.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { projectOf } from './belongs.ts';
import { bench, useUnread, useWaiting } from './bench.ts';
import { BranchPlace } from './branches.tsx';
import { bridge } from './bridge.ts';
import { hasNew } from './bringchoice.ts';
import { apps } from './bringing.ts';
import { CopyChoice, workIn } from './copies.tsx';
import { FoldersLine } from './folders.tsx';
import { NEW_GOAL } from './goaldraft.ts';
import { useGitState, useGitStates } from './gitstates.ts';
import { askingOf, folderNames, folderPieces, lineOf, projectsStand, stateOf, waitsOf } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { focusInput, keepDraft } from './inputs.ts';
import { live } from './live.ts';
import { MidPath } from './midpath.tsx';
import { Named } from './named.tsx';
import { EXAMPLES, kindOf, lastOf, type Example, type FolderKind } from './newpage.ts';
import { Noted } from './noted.tsx';
import { setPrefs, usePrefs } from './prefs.ts';
import { setView } from './review.ts';
import { openSessions } from './sessionsview.ts';
import { actions, BENCH, getState, useStore, type SessionState } from './store.ts';
import { called } from './tabwords.ts';
import { stamp } from './when.ts';
import { AppMarks } from './windows/appmarks.tsx';
import { tilde } from './windows/projects.tsx';

type Git = NonNullable<Awaited<ReturnType<typeof bridge.gitState>>>;

/** What takes longer to say how it stands is left out: the page does not wait for it. */
const WAIT_MS = 500;

const inTime = <T,>(asked: Promise<T>): Promise<T | undefined> => Promise.race([asked.catch(() => undefined), new Promise<undefined>((done) => setTimeout(done, WAIT_MS, undefined))]);

/** The sessions as they were listed first, or as they are once there was time enough. */
const listed = (): Promise<void> =>
  new Promise((done) => {
    const began = performance.now();
    const look = (): void => void (getState().listedOnce || performance.now() - began > WAIT_MS ? done() : setTimeout(look, 30));
    look();
  });

/** What the folder holds; one that cannot be read in time is taken for a program's. */
const looked = async (project: string): Promise<FolderKind> => {
  const [git, names] = await Promise.all([inTime(bridge.gitState(project)), inTime(bridge.call('changes.list', project, ''))]);
  return typeof names === 'string' ? kindOf(names, git !== undefined) : 'code';
};
function useKind(project: string): FolderKind | undefined {
  const [found, setFound] = useState<{ readonly project: string; readonly kind: FolderKind } | undefined>();
  useEffect(() => {
    let live = true;
    void looked(project).then((kind) => live && setFound({ project, kind }));
    return () => void (live = false);
  }, [project]);
  return found?.project === project ? found.kind : undefined;
}

/** Tasks to begin with in a folder: put in a session's input for the person to change or send, never sent by themselves. */
export function Examples({ project }: { readonly project: string }) {
  const kind = useKind(project);
  return <div className="w-tasks">{kind === undefined ? null : EXAMPLES[kind].map((example) => <Begin key={example.name} example={example} project={project} />)}</div>;
}

/** Into the input of the session in front; from the workbench and the first steps, of a new one in `project`. */
const fill = async (words: string, project?: string): Promise<void> => {
  if (getState().active === BENCH && (await actions.newSession(project)) === undefined) return;
  actions.putDraft(words);
  focusInput();
};

function Begin({ example, project }: { readonly example: Example; readonly project: string }) {
  const words = t(example.words);
  return (
    <button type="button" onClick={() => void fill(words, project)}>
      <Icon name="doc" />
      <span className="w-name">
        <span>{t(example.name)}</span>
        <small className="ell" title={words}>
          {words}
        </small>
      </span>
      <span className="w-go">{t('填入')}</span>
    </button>
  );
}

/** So many projects stand there; the others are shown when they are asked for. */
const LAST = 5;
/** The projects as they were listed last: chosen among, they stay where they are. */
let stood: readonly string[] = [];

/** The projects worked in last, one of them chosen. This session, in which nothing was said, gives its place to one there, with what is typed. */
function Projects({ id, project }: { readonly id: string; readonly project: string }) {
  const views = useStore((state) => state.projectViews);
  const latest = useStore((state) => state.projects);
  const summaries = useStore((state) => state.summaries);
  const waiting = useWaiting();
  const unread = useUnread();
  const [all, setAll] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  // Folders come and go outside sccode.
  useEffect(() => void actions.refreshProjects(), []);
  const paths = useMemo(() => {
    const there = new Set([project, ...views.flatMap((one) => (one.there ? [one.path] : []))]);
    const known = [project, ...latest.filter((path) => path !== project)].filter((path) => there.has(path));
    return known.length === stood.length && known.every((path) => stood.includes(path)) ? stood : (stood = known);
  }, [project, views, latest]);
  const few = all || paths.length <= LAST + 1 ? paths : paths.filter((path, at) => at < LAST || path === project);
  const names = useMemo(() => folderPieces(paths), [paths]);
  const stands = useMemo(() => projectsStand(summaries, askingOf(waiting), unread), [summaries, waiting, unread]);
  const git = useGitStates(few);
  return (
    <div className="n-names">
      <div
        className="n-list"
        role="radiogroup"
        aria-label={t('在哪个项目中工作')}
        ref={list}
        onKeyDown={(event) => {
          const its = [...(list.current?.querySelectorAll<HTMLElement>('[role="radio"]') ?? [])];
          const to = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[event.key];
          const from = its.indexOf(event.target as HTMLElement);
          if (to === undefined || from < 0) return;
          event.preventDefault();
          its[(from + to + its.length) % its.length]?.focus();
        }}
      >
        {few.map((path) => {
          const its = git[path];
          const now = stands.get(path);
          return (
            <button key={path} type="button" role="radio" data-project={path} aria-checked={path === project} tabIndex={path === project ? 0 : -1} title={path} onClick={() => path !== project && void workIn(id, path)}>
              <Named className="n-name" of={names.get(path)!} />
              {now === undefined ? null : <i className={`dot ${now.dot}`} role="img" aria-label={now.label} title={now.label} />}
              {/* Its room is there before what it says: where it is no repository, the folder it is in. */}
              <small className="ell">{its === undefined ? '\u00a0' : its === null ? tilde(path) : its.changed === 0 ? its.branch : `${its.branch} · ${t('{n} 处未提交', { n: its.changed })}`}</small>
            </button>
          );
        })}
      </div>
      {few.length === paths.length ? null : (
        <button type="button" className="n-more" data-act="project-all" onClick={() => setAll(true)}>
          <Icon name="down" />
          <span>{t('其余 {n} 个', { n: paths.length - few.length })}</span>
        </button>
      )}
      <button type="button" className="n-more" data-act="project-open" onClick={() => void actions.addProject().then((path) => path !== undefined && path !== project && void workIn(id, path))}>
        <Icon name="folder" />
        <span>{t('打开其他文件夹')}</span>
      </button>
    </div>
  );
}

/** What can be gone on with there, or begun with: one line each, all of them in the same columns. */
function Lines({ name, all, children }: { readonly name: string; readonly all?: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="n-rows">
      <h3>
        {name}
        {all}
      </h3>
      <ul>{children}</ul>
    </section>
  );
}
function Line({ title, about, end, data, open }: { readonly title: string; readonly about: string; readonly end: ReactNode; readonly data?: string; readonly open: () => void }) {
  return (
    <li>
      <button type="button" title={about === '' ? title : `${title}\n${about}`} data-session={data} onClick={open}>
        <span className="ell">{title}</span>
        <small className="ell">{about}</small>
        <span className="n-end on-line">{end}</span>
      </button>
    </li>
  );
}

/** The latest sessions of the project: one press goes on with one of them instead. */
function Latest({ id, project, none }: { readonly id: string; readonly project: string; /** Where nothing was asked there yet. */ readonly none: ReactNode }) {
  const summaries = useStore((state) => state.summaries);
  const doing = bench.use((now) => now.doing);
  const waiting = useWaiting();
  const unread = useUnread();
  const [asking, waits] = useMemo(() => [askingOf(waiting), waitsOf(waiting)] as const, [waiting]);
  const { last, all } = useMemo(() => lastOf({ id, project, summaries }), [id, project, summaries]);
  if (last.length === 0) return none;
  return (
    <Lines
      name={t('最近的会话')}
      all={
        <button type="button" className="link" data-act="project-sessions" onClick={() => openSessions({ project })}>
          {t('全部 {n} 个会话', { n: all })}
        </button>
      }
    >
      {last.map((one) => {
        const stands = stateOf(one, asking, unread);
        return (
          <Line
            key={one.id}
            data={one.id}
            title={called(one)}
            about={lineOf(one, waits.get(one.id), doing[one.id])}
            end={
              <>
                {stands === undefined ? null : <i className={`dot ${stands.dot}`} role="img" aria-label={stands.label} title={stands.label} />}
                {stamp(one.updated)}
              </>
            }
            open={() => void actions.open(one.id)}
          />
        );
      })}
    </Lines>
  );
}
function First({ project }: { readonly project: string }) {
  const kind = useKind(project);
  return (
    <Lines name={t('示例任务')}>
      {kind === undefined ? null : EXAMPLES[kind].map((example) => <Line key={example.name} title={t(example.name)} about={t(example.words)} end={t('填入')} open={() => void fill(t(example.words))} />)}
    </Lines>
  );
}

/** The project chosen: where it lies, its branch and whether the session works in a copy; then its sessions. */
function There({ session, project, git }: { readonly session: SessionState; readonly project: string; readonly git: Git | null | undefined }) {
  const { id } = session;
  const names = folderNames([project]);
  const [open, setOpen] = useState(false);
  const head = useRef<HTMLHeadingElement>(null);
  return (
    <div className="n-there">
      <header>
        <h2 ref={head}>{names.get(project)}</h2>
        <MidPath className="n-path" path={tilde(project)} title={project} />
      </header>
      {/* Its room is there until it is known that there is no repository. */}
      {git === null ? null : (
        <div className="n-git">
          {git === undefined ? null : (
            <>
              <BranchPlace project={session.project} git={git} counted open={open} setOpen={setOpen} beside={head} />
              {git.changed === 0 ? null : (
                <button type="button" className="n-changed on-line" data-act="changes" title={t('查看未提交的改动')} onClick={() => (setView(id, { scope: 'head' }), actions.showTool(id, 'changes'))}>
                  {t('{n} 处未提交', { n: git.changed })}
                </button>
              )}
            </>
          )}
        </div>
      )}
      <CopyChoice id={id} repository={git === undefined ? undefined : git !== null} />
      <FoldersLine />
      <Latest key={project} id={id} project={project} none={<First project={project} />} />
    </div>
  );
}

/** So many other apps have something to bring in: none once a session of theirs is here. */
const appsElsewhere = async (): Promise<number> => (getState().summaries.some((one) => one.from !== undefined && 'imported' in one.from) ? 0 : (await apps()).filter(hasNew).length);

/** What else there is to begin from. It comes when all of it is known, so that none of it moves. */
function Ways({ id, git }: { readonly id: string; readonly git: Git | null | undefined }) {
  const [others, setOthers] = useState<number | undefined>();
  const [late, setLate] = useState(false);
  useEffect(() => {
    let live = true;
    void listed().then(() => inTime(appsElsewhere())).then((n = 0) => live && setOthers(n));
    const timer = setTimeout(() => setLate(true), WAIT_MS);
    return () => ((live = false), clearTimeout(timer));
  }, []);
  const ready = others !== undefined && (git !== undefined || late);
  const way = (icon: IconName, act: string, name: string, about: string, press: () => void, marks?: ReactNode): ReactNode => (
    <button type="button" className="btn quiet small" data-act={act} title={about} onClick={press}>
      <Icon name={icon} />
      {name}
      {marks}
    </button>
  );
  return (
    <div className="n-ways">
      {!ready ? null : (
        <>
          {git == null || git.changed === 0 ? null : way('diff', 'look-through', t('检查未提交的改动'), t('检查未提交的改动，列出其中的错误和风险，暂不修改'), () => void fill(t('检查未提交的改动，列出其中的错误和风险，暂不修改')))}
          {way('target', 'goal', t('设定目标'), t('逐轮执行，直至完成、受阻或预算用完'), () => (keepDraft(id, { chip: { kind: 'goal', name: '', goal: NEW_GOAL } }), focusInput()))}
          {others === 0 ? null : way('download', 'bring-in', t('从其他平台导入'), t('会话、MCP 服务和技能'), () => openSessions({ page: {} }), <AppMarks bare />)}
        </>
      )}
    </div>
  );
}

/** All there is to ask with is there, and nothing was asked yet, in any session. */
const useUnasked = (): boolean => useStore((state) => state.listedOnce && state.settings !== undefined && state.settings.problem === undefined && state.summaries.length === 0);

/** Pressed on the workbench: the steps stay there until the session is, and it comes with its input alone. */
const leaving = live<{ readonly now: boolean }>({ now: false });
/** Leaves the first steps: to a new session in `project`, or, already in one, to its input alone. */
export function SkipGuide({ project }: { readonly project?: string }) {
  const skip = async (): Promise<void> => {
    // Pressed twice, it is one session.
    if (leaving.get().now) return;
    leaving.set({ now: true });
    const there = project === undefined || (await actions.newSession(project)) !== undefined;
    if (there) setPrefs({ guide: false });
    leaving.set({ now: false });
    if (there) focusInput();
  };
  return (
    <button type="button" className="btn primary n-skip" data-act="skip-guide" onClick={() => void skip()}>
      {t('跳过引导，开启新会话')}
    </button>
  );
}

export function NewPage({ id }: { readonly id: string }) {
  const session = useStore((state) => state.sessions[id]);
  if (session === undefined) return null;
  return <Page session={session} />;
}
function Page({ session }: { readonly session: SessionState }) {
  const { id, project } = session;
  const of = projectOf(session);
  const git = useGitState(project);
  const { guide } = usePrefs();
  const unasked = useUnasked();
  const left = leaving.use((now) => now.now) || !guide;
  const alone = unasked && left;
  return (
    <div className="new-page">
      <Noted id={id} />
      {session.member !== undefined || alone ? (
        <MidPath className="n-path" path={tilde(project)} title={project} />
      ) : (
        <div className="n-sheet">
          <Projects id={id} project={of} />
          <There session={session} project={of} git={git} />
        </div>
      )}
      {unasked && !left && session.member === undefined ? <SkipGuide /> : null}
      {alone ? null : <Ways key={project} id={id} git={git} />}
    </div>
  );
}
