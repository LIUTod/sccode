/**
 * The page of a session nothing was said in yet. First where it works: the projects, one of them chosen, and whether in
 * a copy of its own. Then what there is to begin from: what the project's own state gives a reason for (`newpage.ts`), a
 * goal, and what other apps on this computer have. That is worked out once, when the page comes: it is shown when all of
 * it is known, the last on the page, and nothing moves after.
 */

import { useEffect, useMemo, useRef, useState } from 'react';

import { bridge } from './bridge.ts';
import { hasNew } from './bringchoice.ts';
import { apps } from './bringing.ts';
import { CopyChoice, workIn } from './copies.tsx';
import { FoldersLine } from './folders.tsx';
import { useGitStates } from './gitstates.ts';
import { folderNames, stateOf } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { MidPath } from './midpath.tsx';
import { EXAMPLES, kindOf, offersOf, type Example, type FolderKind, type Known, type Offer } from './newpage.ts';
import { Noted } from './noted.tsx';
import { focusInput } from './inputs.ts';
import { openSessions } from './sessionsview.ts';
import { actions, BENCH, getState, useStore } from './store.ts';
import { projectOf } from './belongs.ts';
import { stamp } from './when.ts';
import { AppMarks } from './windows/appmarks.tsx';

/** A repository that takes longer to say how it stands is left out: the page does not wait for it. */
const WAIT_MS = 500;

/** The sessions as they were listed first, or as they are once there was time enough. */
const listed = (): Promise<void> =>
  new Promise((done) => {
    const began = performance.now();
    const look = (): void => void (getState().listedOnce || performance.now() - began > WAIT_MS ? done() : setTimeout(look, 30));
    look();
  });

const inTime = <T,>(asked: Promise<T>): Promise<T | undefined> => Promise.race([asked.catch(() => undefined), new Promise<undefined>((done) => setTimeout(done, WAIT_MS, undefined))]);

/** How the folder stands, and what it holds; one that cannot be read in time is taken for a program's. */
const looked = async (project: string): Promise<{ readonly git: Known['git']; readonly kind: FolderKind }> => {
  const [git, names] = await Promise.all([inTime(bridge.gitState(project)), inTime(bridge.call('changes.list', project, ''))]);
  return { git, kind: typeof names === 'string' ? kindOf(names, git !== undefined) : 'code' };
};

interface Offers {
  readonly offers: readonly Offer[];
  /** So many other apps have something to bring in. */
  readonly apps: number;
}
function useOffers(id: string, project: string): Offers | undefined {
  const [offers, setOffers] = useState<Offers | undefined>();
  useEffect(() => {
    let live = true;
    setOffers(undefined);
    void Promise.all([looked(project), listed().then(() => inTime(appsElsewhere()))]).then(([{ git, kind }, apps = 0]) => {
      const { summaries, tabs } = getState();
      if (live) setOffers({ offers: offersOf({ id, project, summaries, tabs, git, kind }), apps });
    });
    return () => void (live = false);
  }, [id, project]);
  return offers;
}

/** Tasks to begin with in a folder: put in a session's input for the person to change or send, never sent by themselves. */
export function Examples({ project }: { readonly project: string }) {
  const [kind, setKind] = useState<FolderKind | undefined>();
  useEffect(() => {
    let live = true;
    void looked(project).then((its) => live && setKind(its.kind));
    return () => void (live = false);
  }, [project]);
  return <div className="w-tasks">{kind === undefined ? null : EXAMPLES[kind].map((example) => <Begin key={example.name} example={example} project={project} />)}</div>;
}

/** Into the input of the session in front; from the workbench and the first steps, of a new one in `project`. */
const fill = async (words: string, project?: string): Promise<void> => {
  if (getState().active === BENCH && (await actions.newSession(project)) === undefined) return;
  actions.write(words);
  focusInput();
};
const NONE = new Map<string, never>();
const NOTHING = new Set<string>();

function Row({ icon, name, about, does, marks = false, onPress }: { readonly icon: IconName; readonly name: string; readonly about: string; readonly does: string; readonly marks?: boolean; readonly onPress: () => void }) {
  return (
    <button type="button" onClick={onPress}>
      <Icon name={icon} />
      <span className="w-name">
        <span>{name}</span>
        <small className="ell" title={about}>
          {about}
        </small>
      </span>
      {marks ? <AppMarks bare /> : null}
      <span className="w-go">{does}</span>
    </button>
  );
}

function Begin({ example, project }: { readonly example: Example; readonly project?: string }) {
  const words = t(example.words);
  return <Row icon="doc" name={t(example.name)} about={words} does={t('填入')} onPress={() => void fill(words, project)} />;
}

function Offered({ offer }: { readonly offer: Offer }) {
  switch (offer.what) {
    case 'session': {
      const { summary, unfinished } = offer;
      const about = [summary.title, ...(unfinished ? [stateOf(summary, NONE, NOTHING)?.label] : []), stamp(summary.updated)].filter((part) => part !== undefined).join(' · ');
      return <Row icon="clock" name={unfinished ? t('继续未完成的会话') : t('继续上次的会话')} about={about} does={t('打开')} onPress={() => void actions.open(summary.id)} />;
    }
    case 'changes': {
      const words = t('检查未提交的改动，列出其中的错误和风险，暂不修改');
      return <Row icon="diff" name={t('检查未提交的改动')} about={t('{n} 处未提交', { n: offer.changed })} does={t('填入')} onPress={() => void fill(words)} />;
    }
    case 'example':
      return <Begin example={offer.example} />;
  }
}

/** So many other apps have something to bring in: none once a session of theirs is here. */
const appsElsewhere = async (): Promise<number> => (getState().summaries.some((one) => one.from !== undefined && 'imported' in one.from) ? 0 : (await apps()).filter(hasNew).length);

/** So many projects stand there; the others are shown when they are asked for. */
const LAST = 5;
/** The projects as they were listed last: chosen among, they stay where they are. */
let stood: readonly string[] = [];

/** Where it works: the projects worked in last, one of them chosen. This session, in which nothing was said, gives its place to one there, with what is typed. */
function Projects({ id, project }: { readonly id: string; readonly project: string }) {
  const views = useStore((state) => state.projectViews);
  const latest = useStore((state) => state.projects);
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
  const names = useMemo(() => folderNames(paths), [paths]);
  const git = useGitStates(few);
  return (
    <div
      className="w-places"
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
        return (
          <button key={path} type="button" role="radio" data-project={path} aria-checked={path === project} tabIndex={path === project ? 0 : -1} title={path} onClick={() => path !== project && void workIn(id, path)}>
            <span className="w-radio" />
            <span className="w-one">{names.get(path)}</span>
            <MidPath className="w-path" path={path} />
            {its == null ? null : <span className="w-branch ell">{its.changed === 0 ? its.branch : `${its.branch} · ${t('{n} 处未提交', { n: its.changed })}`}</span>}
          </button>
        );
      })}
      {few.length === paths.length ? null : (
        <button type="button" className="w-more" data-act="project-all" onClick={() => setAll(true)}>
          <Icon name="down" />
          <span>{t('其余 {n} 个', { n: paths.length - few.length })}</span>
        </button>
      )}
      <button type="button" className="w-more" data-act="project-open" onClick={() => void actions.addProject().then((path) => path !== undefined && path !== project && void workIn(id, path))}>
        <Icon name="folder" />
        <span>{t('打开其他文件夹')}</span>
      </button>
    </div>
  );
}

export function NewPage({ id, project }: { readonly id: string; readonly project: string }) {
  const known = useOffers(id, project);
  const session = useStore((state) => state.sessions[id]);
  const of = session === undefined ? project : projectOf(session);
  // Nothing was ever asked there: something to begin with comes first.
  const first = known?.offers.some((offer) => offer.what === 'example') === true;
  return (
    <div className="new-page">
      {session?.member !== undefined ? (
        <MidPath className="w-path" path={project} />
      ) : (
        <section>
          <h2>{t('在哪个项目中工作')}</h2>
          <Projects id={id} project={of} />
          <FoldersLine />
          <CopyChoice id={id} />
        </section>
      )}
      {/* The last on the page: it comes when all of it is known, and nothing above moves. */}
      {known === undefined ? null : (
        <section className="w-from">
          <h2>{first ? t('示例任务') : t('从已有的内容开始')}</h2>
          <div className="w-tasks">
            {known.offers.map((offer) => (
              <Offered key={offer.what === 'example' ? offer.example.name : offer.what} offer={offer} />
            ))}
            {first ? null : <Row icon="target" name={t('设定目标')} about={t('逐轮执行，直至完成、受阻或预算用完')} does={t('填写')} onPress={() => actions.setPop('goal')} />}
            {known.apps === 0 ? null : <Row icon="download" name={t('从其他平台导入')} about={t('会话、MCP 服务和技能')} marks does={t('打开')} onPress={() => openSessions({ page: {} })} />}
          </div>
        </section>
      )}
      {known === undefined ? null : <Noted id={id} />}
    </div>
  );
}
