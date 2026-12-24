/**
 * The page of a session nothing was said in yet: the project it will work in, to be changed there, what it may do, and
 * what the project's own state gives a reason to begin with (`newpage.ts`), and last a goal, which is easily missed in
 * the menus. What is offered is worked out once, when the page comes: it is shown when all of it is known, in room of its
 * own under the words, and nothing of it changes or moves after.
 */

import { useEffect, useState } from 'react';

import { bridge } from './bridge.ts';
import { CopyChoice, workIn } from './copies.tsx';
import { Menu, type At } from './floating.tsx';
import { FoldersLine } from './folders.tsx';
import { folderNames, stateOf } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { MidPath } from './midpath.tsx';
import { MODES } from './modes.ts';
import { EXAMPLES, kindOf, offersOf, type Example, type FolderKind, type Known, type Offer } from './newpage.ts';
import { Noted } from './noted.tsx';
import { focusInput } from './inputs.ts';
import { modeShort, useShutIn } from './shutin.ts';
import { actions, getState, useStore } from './store.ts';
import { toggleSmallWindow } from './panels.tsx';
import { projectOf } from './belongs.ts';
import { stamp } from './when.ts';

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

function useOffers(id: string, project: string): readonly Offer[] | undefined {
  const [offers, setOffers] = useState<readonly Offer[] | undefined>();
  useEffect(() => {
    let live = true;
    setOffers(undefined);
    void Promise.all([looked(project), listed()]).then(([{ git, kind }]) => {
      const { summaries, tabs } = getState();
      if (live) setOffers(offersOf({ id, project, summaries, tabs, git, kind }));
    });
    return () => void (live = false);
  }, [id, project]);
  return offers;
}

/** Tasks to begin with in a folder: put in the input for the person to change or send, never sent by themselves. */
export function Examples({ project }: { readonly project: string }) {
  const [kind, setKind] = useState<FolderKind | undefined>();
  useEffect(() => {
    let live = true;
    void looked(project).then((its) => live && setKind(its.kind));
    return () => void (live = false);
  }, [project]);
  return <div className="w-tasks">{kind === undefined ? null : EXAMPLES[kind].map((example) => <Begin key={example.name} example={example} />)}</div>;
}

const fill = (words: string): void => {
  actions.write(words);
  focusInput();
};
const NONE = new Map<string, never>();
const NOTHING = new Set<string>();

function Row({ name, about, does, onPress }: { readonly name: string; readonly about: string; readonly does: string; readonly onPress: () => void }) {
  return (
    <button type="button" onClick={onPress}>
      <span className="w-name">
        <span>{name}</span>
        <small className="ell" title={about}>
          {about}
        </small>
      </span>
      <span className="w-go">{does}</span>
    </button>
  );
}

function Begin({ example }: { readonly example: Example }) {
  const words = t(example.words);
  return <Row name={t(example.name)} about={words} does={t('填入')} onPress={() => fill(words)} />;
}

function Offered({ offer }: { readonly offer: Offer }) {
  switch (offer.what) {
    case 'session': {
      const { summary, unfinished } = offer;
      const about = [summary.title, ...(unfinished ? [stateOf(summary, NONE, NOTHING)?.label] : []), stamp(summary.updated)].filter((part) => part !== undefined).join(' · ');
      return <Row name={unfinished ? t('继续未完成的会话') : t('继续上次的会话')} about={about} does={t('打开')} onPress={() => void actions.open(summary.id)} />;
    }
    case 'changes': {
      const words = t('检查未提交的改动，列出其中的错误和风险，暂不修改');
      return <Row name={t('检查未提交的改动')} about={t('{n} 处未提交', { n: offer.changed })} does={t('填入')} onPress={() => fill(words)} />;
    }
    case 'example':
      return <Begin example={offer.example} />;
  }
}

/** Under an element, left edges in line. */
const under = (element: Element): At => (({ left, bottom }) => ({ x: left, y: bottom + 4 }))(element.getBoundingClientRect());

/** So many of the projects worked in last; the others are in the projects' window. */
const LAST = 6;

/** The project it works in, and where another is chosen: this session, in which nothing was said, gives its place to one there, with what is typed. */
function Project({ id, project }: { readonly id: string; readonly project: string }) {
  const [at, setAt] = useState<At | undefined>();
  const views = useStore((state) => state.projectViews);
  const latest = useStore((state) => state.projects);
  // Folders come and go outside sccode.
  useEffect(() => void actions.refreshProjects(), []);
  const there = new Set(views.flatMap((one) => (one.there ? [one.path] : [])));
  const names = folderNames([...new Set([project, ...there])]);
  const others = latest.filter((path) => path !== project && there.has(path));
  const to = (path: string): void => void workIn(id, path);
  const items = [
    ...others.slice(0, LAST).map((path) => ({ id: `project:${path}`, icon: 'folder' as const, name: names.get(path)!, run: () => to(path) })),
    ...(others.length === 0 ? [] : [null]),
    { id: 'project-open', icon: 'plus' as const, name: t('打开其他文件夹'), run: () => void actions.addProject().then((path) => path !== undefined && path !== project && to(path)) },
    ...(others.length > LAST ? [{ id: 'project-all', icon: 'list' as const, name: t('全部项目'), run: () => toggleSmallWindow('projects') }] : []),
  ];
  return (
    <>
      <button type="button" className="w-project" data-act="project" aria-haspopup="menu" aria-expanded={at !== undefined} aria-label={t('项目：{name}', { name: names.get(project)! })} title={project} onClick={(event) => setAt(at === undefined ? under(event.currentTarget) : undefined)}>
        <Icon name="folder" />
        <span className="ell">{names.get(project)}</span>
        <Icon name="down" />
      </button>
      {at === undefined ? null : <Menu label={t('选择项目')} at={at} items={items} onClose={() => setAt(undefined)} />}
    </>
  );
}

export function NewPage({ id, project }: { readonly id: string; readonly project: string }) {
  const offers = useOffers(id, project);
  const session = useStore((state) => state.sessions[id]);
  const of = session === undefined ? project : projectOf(session);
  const mode = session?.mode ?? 'careful';
  const note = modeShort(mode, useShutIn());
  return (
    <div className="new-page">
      {session?.member === undefined ? <Project id={id} project={of} /> : null}
      <MidPath className="w-path" path={project} />
      <FoldersLine />
      <span className="small">{`${t(MODES[mode].name)}${t('：')}${note}`}</span>
      <CopyChoice id={id} />
      {/* Kept from the first moment, so that nothing above moves when they come. */}
      <div className="w-tasks">
        {offers?.map((offer) => <Offered key={offer.what === 'example' ? offer.example.name : offer.what} offer={offer} />)}
        {/* Where nothing was asked yet, something to begin with comes first. */}
        {offers === undefined || offers.some((offer) => offer.what === 'example') ? null : <Row name={t('设定目标')} about={t('逐轮执行，直至完成、受阻或预算用完')} does={t('填写')} onPress={() => actions.setPop('goal')} />}
      </div>
      {offers === undefined ? null : <Noted id={id} />}
    </div>
  );
}
