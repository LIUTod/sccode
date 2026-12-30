/**
 * The projects: folders worked in or chosen. The one in front first, with the folders added beside it; then the others,
 * the pinned ones first, then the latest. A session begins in one from its row; its folder opens in the person's own
 * editor or terminal, or the file manager; one is taken off the list without touching its files or its sessions. A folder
 * that is not there now says so, and what can be done.
 */

import { useEffect, useMemo, useState } from 'react';

import { standIn } from '@sccode/session/standinpath';

import { projectOf } from '../belongs.ts';
import { bridge } from '../bridge.ts';
import { beginInCopy, CopyList } from '../copies.tsx';
import { chooseThere, openThere } from '../farchoose.ts';
import { Menu, type At, type MenuItem } from '../floating.tsx';
import { shownPath } from '../foldername.ts';
import { FolderList } from '../folders.tsx';
import { nameOf } from '../found.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { openWith } from '../openers.ts';
import { useFolderWays } from '../openin.tsx';
import { isFar, signOf } from '../reading.ts';
import { Part, Sectioned } from '../sections.tsx';
import { Path } from '../settings/parts.tsx';
import { actions, BENCH, useStore, type ProjectView } from '../store.ts';
import { dayAndTime } from '../when.ts';
import { FirstRows } from '../windowed.tsx';
import { openSessions } from '../sessionsview.ts';

/** From this many on, a field to find one by name. */
const MANY = 9;

/** The person's own folder as `~`, where it can be told from where the data is. */
export function tilde(path: string, home = bridge.about.home): string {
  if (isFar(path)) return shownPath(path);
  const own = /^(.+)[\\/]\.sccode$/.exec(home ?? '')?.[1];
  return own !== undefined && (path === own || path.startsWith(`${own}/`) || path.startsWith(`${own}\\`)) ? `~${path.slice(own.length)}` : path;
}

/** So many of the others stand there at first. */
const FIRST = 8;
/** The height of a row (`.project-row`). */
const ROW = 56;

/** One chosen now, and a session begun in it. */
async function openFolder(choose: () => Promise<string | undefined> = () => actions.addProject()): Promise<string | undefined> {
  const path = await choose();
  if (path === undefined) return undefined;
  actions.closePanel();
  return (await actions.newSession(path)) === undefined ? undefined : path;
}
/**
 * Where one that is not there any more is now: a session begins there, and what is known of it by its old path is its own
 * again (`session/moved.ts`). The old path leaves the list; its sessions stay in the history.
 */
async function foundAgain(project: ProjectView): Promise<void> {
  // One on a server is looked for there.
  const path = await openFolder(isFar(project.path) ? () => chooseThere(undefined, standIn(project.path)?.server) : undefined);
  if (path === undefined || path === project.path) return;
  if (project.pinned !== undefined) await actions.keepProject(path, { pinned: true });
  await actions.keepProject(project.path, { removed: true });
}

export function Projects() {
  const projects = useStore((state) => state.projectViews);
  const current = useStore((state) => (state.active === BENCH ? state.projects[0] : state.sessions[state.active] === undefined ? undefined : projectOf(state.sessions[state.active]!)));
  const { best, waysOf } = useFolderWays();
  const [query, setQuery] = useState('');
  const [menu, setMenu] = useState<{ readonly project: ProjectView; readonly at: At } | undefined>();
  // Folders come and go outside sccode: looked at again each time it opens.
  useEffect(() => void actions.refreshProjects(), []);
  const word = query.trim().toLowerCase();
  const others = useMemo(() => projects.filter((one) => one.path !== current && one.path.toLowerCase().includes(word)).map((project) => ({ key: project.path, project })), [projects, current, word]);
  // Taken off the list, it is still the one in front.
  const front = current === undefined || !current.toLowerCase().includes(word) ? undefined : (projects.find((one) => one.path === current) ?? { path: current, there: true, sessions: 0 });

  const begin = (project: ProjectView): void => {
    if (!project.there) return;
    actions.closePanel();
    void actions.newSession(project.path);
  };
  const itemsFor = (project: ProjectView): (MenuItem | null)[] => [
    ...(project.there
      ? ([
          { id: 'new', icon: 'plus', name: t('新建会话'), run: () => begin(project) },
          ...(isFar(project.path) ? [] : [{ id: 'copy', icon: 'branch' as const, name: t('在独立副本中新建会话'), run: () => (actions.closePanel(), void beginInCopy(project.path)) }]),
          null,
          ...waysOf(project.path),
          null,
        ] satisfies (MenuItem | null)[])
      : ([{ id: 'found', icon: 'folder', name: t('重新选择文件夹'), run: () => void foundAgain(project) }] satisfies MenuItem[])),
    ...(project.sessions === 0 ? [] : [{ id: 'sessions', icon: 'clock', name: t('查看会话'), run: () => openSessions({ project: project.path }) } satisfies MenuItem]),
    { id: 'pin', icon: 'pin', name: project.pinned === undefined ? t('置顶|act') : t('取消置顶'), run: () => void actions.keepProject(project.path, { pinned: project.pinned === undefined }) },
    null,
    { id: 'remove', icon: 'x', name: t('从列表中移除'), run: () => void actions.keepProject(project.path, { removed: true }) },
  ];

  const row = (project: ProjectView) => {
    const { path, there, pinned, last, sessions, folders } = project;
    const name = nameOf(path);
    const used = last === undefined ? t('暂无会话') : t('{n} 个会话', { n: sessions });
    return (
      <div
        className={`project-row${menu?.project.path === path ? ' hot' : ''}${there ? '' : ' missing'}`}
        data-project={path}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenu({ project, at: { x: event.clientX, y: event.clientY } });
        }}
      >
        <span className="slot">
          <Icon name={pinned === undefined ? signOf(path) : 'pin'} />
        </span>
        <button type="button" className="proj-name" disabled={!there} title={[path, ...(folders ?? [])].map(shownPath).join('\n')} aria-label={t('在 {name} 新建会话', { name })} {...(path === current ? { 'aria-current': 'true' as const } : {})} onClick={() => begin(project)}>
          <b>{folders === undefined ? name : `${name} +${String(folders.length)}`}</b>
          {there ? (
            <Path path={tilde(path)} />
          ) : (
            <small className="ell wait">{t('文件夹不存在：{path}', { path: tilde(path) })}</small>
          )}
        </button>
        <span className="end">
          {there ? (
            <>
              <span className="time">
                {last === undefined ? null : dayAndTime(last)}
                <small>{used}</small>
              </span>
              <span className="more-acts">
                <button type="button" className="btn quiet small" {...(path === current ? {} : { tabIndex: -1, 'aria-hidden': true })} onClick={() => begin(project)}>
                  {t('新建会话')}
                </button>
                {best === undefined || isFar(path) ? null : (
                  <button type="button" className="icon" data-act="open-folder-in" aria-label={t('在 {app} 中打开 {name}', { app: best.name, name })} title={t('在 {app} 中打开', { app: best.name })} onClick={() => openWith(best, { project: path, path: '' })}>
                    <Icon name="external" />
                  </button>
                )}
                <button type="button" className="icon more" aria-label={t('{name}：更多操作', { name })} aria-haspopup="menu" title={t('更多操作')} onClick={(event) => setMenu({ project, at: event.currentTarget })}>
                  <Icon name="more" />
                </button>
              </span>
            </>
          ) : (
            <>
              <button type="button" className="btn quiet small" data-act="found" title={t('选择新的位置')} onClick={() => void foundAgain(project)}>
                {t('重新选择')}
              </button>
              <button type="button" className="btn quiet small" data-act="remove" title={t('从列表中移除')} onClick={() => void actions.keepProject(path, { removed: true })}>
                {t('移除')}
              </button>
            </>
          )}
        </span>
      </div>
    );
  };
  const open = (
    <span className="pj-open">
      <button type="button" className="btn quiet" data-act="open-there" onClick={(event) => ((at) => void openFolder(() => chooseThere(at)))(event.currentTarget)}>
        {t('服务器上的文件夹')}
      </button>
      <button type="button" className="btn primary" data-act="open-folder" onClick={() => void openFolder()}>
        {t('打开文件夹')}
      </button>
    </span>
  );
  const none = projects.length === 0 && front === undefined;
  return (
    <Sectioned
      label={t('项目')}
      top={
        none ? undefined : (
          <div className="page-top">
            {projects.length < MANY ? null : <input className="search" type="search" placeholder={t('搜索项目')} aria-label={t('搜索项目')} value={query} onChange={(event) => setQuery(event.target.value)} />}
            <span className="grow" />
            {open}
          </div>
        )
      }
    >
      <div className="page-parts">
        {none ? (
          <div className="page-none">
            <p>{t('暂无项目。')}</p>
            {open}
            <small>{t('项目是本机或服务器上的一个文件夹，读写和命令在其中执行。')}</small>
          </div>
        ) : null}
        {front === undefined ? null : (
          <Part name={t('当前项目')}>
            <ul className="projects now" aria-label={t('当前项目')}>
              <li>{row(front)}</li>
            </ul>
            <FolderList />
          </Part>
        )}
        {others.length === 0 ? (
          word !== '' && front === undefined ? <p className="part-none">{t('没有匹配的项目。')}</p> : null
        ) : (
          <Part name={t('其他项目')} count={others.length} foot={t('从列表中移除时，文件和会话保留。')}>
            <FirstRows key={word} items={others} first={FIRST} height={ROW} label={t('其他项目')} className="projects others">
              {({ project }) => row(project)}
            </FirstRows>
          </Part>
        )}
        {word === '' ? <CopyList /> : null}
      </div>
      {menu === undefined ? null : <Menu label={nameOf(menu.project.path)} at={menu.at} items={itemsFor(menu.project)} onClose={() => setMenu(undefined)} />}
    </Sectioned>
  );
}
