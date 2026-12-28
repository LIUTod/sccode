/**
 * What stands around the input of a session nothing was said in yet, in the middle of the page (`fresh.ts`): over it the
 * project it works in, a word that is pressed for the others, with its branch and what is not committed; under it what
 * else there is to begin from, one key each. The page behind is left as it is. Every part has its room from the first
 * moment: what is known later comes into it, and nothing moves. Before anything was asked anywhere, one press leaves all
 * of this out (`SkipGuide`): the project, and the input.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';

import { projectOf } from './belongs.ts';
import { bench, useUnread, useWaiting } from './bench.ts';
import { BranchPlace } from './branches.tsx';
import { bridge } from './bridge.ts';
import { hasNew } from './bringchoice.ts';
import { apps } from './bringing.ts';
import { CopyChoice, workIn } from './copies.tsx';
import { Floating } from './floating.tsx';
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
import { Sentence } from './sentence.tsx';
import { actions, BENCH, getState, useStore } from './store.ts';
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

/** The projects worked in last, one of them chosen, as they open at the word that says it. This session, in which nothing was said, gives its place to one there, with what is typed. */
function Projects({ id, project, close }: { readonly id: string; readonly project: string; readonly close: () => void }) {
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
  const go = async (path: string | undefined): Promise<void> => {
    close();
    if (path !== undefined && path !== project) await workIn(id, path);
    focusInput();
  };
  return (
    <div className="n-names">
      <div
        className="n-list"
        role="radiogroup"
        aria-label={t('工作项目')}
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
            <button key={path} type="button" role="radio" data-project={path} aria-checked={path === project} tabIndex={path === project ? 0 : -1} title={path} onClick={() => void go(path)}>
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
      <button type="button" className="n-more" data-act="project-open" onClick={() => void actions.addProject().then(go)}>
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

/** The latest sessions of the project, to go on with one of them instead; where nothing was asked there yet, tasks to begin with. */
function Before({ id, project }: { readonly id: string; readonly project: string }) {
  const summaries = useStore((state) => state.summaries);
  const doing = bench.use((now) => now.doing);
  const waiting = useWaiting();
  const unread = useUnread();
  const kind = useKind(project);
  const [at, setAt] = useState<Element | undefined>();
  const [asking, waits] = useMemo(() => [askingOf(waiting), waitsOf(waiting)] as const, [waiting]);
  const { last, all } = useMemo(() => lastOf({ id, project, summaries }), [id, project, summaries]);
  const name = last.length === 0 ? t('示例任务') : t('最近的会话');
  const close = (): void => setAt(undefined);
  /** How the first of them stands that waits, runs or was not read. */
  const stands = last.map((one) => stateOf(one, asking, unread)).find((one) => one !== undefined);
  return (
    <>
      <button type="button" className="btn quiet small" data-act="before" aria-haspopup="dialog" aria-expanded={at !== undefined} onClick={(event) => setAt(at === undefined ? event.currentTarget : undefined)}>
        <Icon name={last.length === 0 ? 'doc' : 'clock'} />
        {name}
        {stands === undefined ? null : <i className={`dot ${stands.dot}`} role="img" aria-label={stands.label} title={stands.label} />}
        <Icon name="down" className="chev" />
      </button>
      {at === undefined ? null : (
        <Floating at={at} role="dialog" className="n-before" label={name} first=".n-rows li > button" onClose={close}>
          {last.length === 0 ? (
            <Lines name={name}>
              {kind === undefined ? null : EXAMPLES[kind].map((example) => <Line key={example.name} title={t(example.name)} about={t(example.words)} end={t('填入')} open={() => (close(), void fill(t(example.words)))} />)}
            </Lines>
          ) : (
            <Lines
              name={name}
              all={
                <button type="button" className="link" data-act="project-sessions" onClick={() => (close(), openSessions({ project }))}>
                  {t('全部 {n} 个会话', { n: all })}
                </button>
              }
            >
              {last.map((one) => {
                const its = stateOf(one, asking, unread);
                return (
                  <Line
                    key={one.id}
                    data={one.id}
                    title={called(one)}
                    about={lineOf(one, waits.get(one.id), doing[one.id])}
                    end={
                      <>
                        {its === undefined ? null : <i className={`dot ${its.dot}`} role="img" aria-label={its.label} title={its.label} />}
                        {stamp(one.updated)}
                      </>
                    }
                    open={() => (close(), void actions.open(one.id))}
                  />
                );
              })}
            </Lines>
          )}
        </Floating>
      )}
    </>
  );
}

/** So many other apps have something to bring in: none once a session of theirs is here. */
const appsElsewhere = async (): Promise<number> => (getState().summaries.some((one) => one.from !== undefined && 'imported' in one.from) ? 0 : (await apps()).filter(hasNew).length);

/** What else there is to begin from, and where the session writes. It comes when all of it is known, so that none of it moves. */
function Ways({ id, project, git }: { readonly id: string; readonly project: string; readonly git: Git | null | undefined }) {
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
          <CopyChoice id={id} repository={git != null} />
          <Before id={id} project={project} />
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

/** Over the input: the project, its branch and what is not committed there; where it is no repository, the folder. */
export function NewHead({ id }: { readonly id: string }) {
  const session = useStore((state) => state.sessions[id]);
  const git = useGitState(session?.project ?? '');
  const [open, setOpen] = useState(false);
  const head = useRef<HTMLDivElement>(null);
  if (session === undefined) return null;
  const project = projectOf(session);
  const name = folderNames([project]).get(project)!;
  return (
    <div className="n-part n-head" ref={head}>
      <Sentence heading label={t('工作项目')} text={t('在 {project} 中开始')} words={{ project: { label: t('工作项目'), shown: name, opens: (close) => <Projects id={id} project={project} close={close} /> } }} />
      {/* Its room is there until it is known what stands in it. */}
      <div className="n-git">
        {git === undefined ? null : git === null ? (
          <MidPath className="n-path" path={tilde(project)} title={project} />
        ) : (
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
      <FoldersLine />
    </div>
  );
}

/** Under the input: what else there is to begin from, and what was noted since. */
export function NewFoot({ id }: { readonly id: string }) {
  const session = useStore((state) => state.sessions[id]);
  const git = useGitState(session?.project ?? '');
  const { guide } = usePrefs();
  const unasked = useUnasked();
  const left = leaving.use((now) => now.now) || !guide;
  if (session === undefined) return null;
  return (
    <div className="n-part n-foot">
      {unasked && left ? null : <Ways key={session.project} id={id} project={projectOf(session)} git={git} />}
      {unasked && !left ? <SkipGuide /> : null}
      <Noted id={id} />
    </div>
  );
}
