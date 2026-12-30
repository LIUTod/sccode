/**
 * The project in front and its git state: in the middle of the title bar, after the word mark in a narrow window, or at
 * the end of the sessions' row where the system draws the bar. Its name opens a menu of what is done with a project,
 * the last ones worked in, and the window that has all of them (`windows/projects.tsx`).
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { BranchPlace } from './branches.tsx';
import { bridge } from './bridge.ts';
import { CopyMark } from './copies.tsx';
import { openThere } from './farchoose.ts';
import { Menu, type At, type MenuItem } from './floating.tsx';
import { projectName, shownPath } from './foldername.ts';
import { folderItems, useFolders } from './folders.tsx';
import { folderNames, folderPieces } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Named } from './named.tsx';
import { useFolderWays } from './openin.tsx';
import { toggleSmallWindow } from './panels.tsx';
import { gitOf, signOf } from './reading.ts';
import { useMoves } from './repository.ts';
import { openTool, setView } from './review.ts';
import { openSessions } from './sessionsview.ts';
import { actions, BENCH, projectIn, useStore, type Line } from './store.ts';
import { KEYS } from './tabmenu.tsx';
import { stamp } from './when.ts';
import { openFolder, reviewChanges } from './workbench.tsx';

/** So many of the others are in the menu, those worked in last. */
const LAST = 3;

interface Git {
  readonly branch: string;
  readonly ahead: number;
  readonly changed: number;
}

/** `folder`: where the session works, which may be a copy of `project`. `toBranches` opens the branches where they are listed. */
function WhereMenu({ at, project, folder, git, managed, toBranches, onClose }: { readonly at: At; readonly project: string | undefined; readonly folder: string | undefined; readonly git: Git | undefined; /** The window of all projects is open. */ readonly managed: boolean; readonly toBranches: () => void; readonly onClose: () => void }) {
  const active = useStore((state) => state.active);
  const beside = useFolders();
  const views = useStore((state) => state.projectViews);
  const latest = useStore((state) => state.projects);
  const { waysOf } = useFolderWays();
  const others = latest.flatMap((path) => views.filter((one) => one.path === path && one.path !== project && one.there)).slice(0, LAST);
  const paths = [...(project === undefined ? [] : [project]), ...others.map((one) => one.path)];
  const [names, pieces] = [folderNames(paths), folderPieces(paths)];
  const [before, after] = t('在 {name} 新建会话', { name: '\n' }).split('\n');
  const items: (MenuItem | null)[] = [
    ...(project === undefined || folder === undefined
      ? []
      : [
          { id: 'new', icon: 'plus', name: t('在 {name} 新建会话', { name: names.get(project)! }), drawn: <Named of={pieces.get(project)!} before={before!} after={after!} />, hint: project, key: KEYS.new, run: () => void actions.newSession(project) } satisfies MenuItem,
          ...(git === undefined ? [] : [{ id: 'branches', icon: 'branch', name: t('切换分支'), note: git.branch === 'HEAD' ? t('不在任何分支上') : git.branch, ...(git.branch === 'HEAD' ? {} : { hint: git.branch }), run: toBranches } satisfies MenuItem]),
          ...(git === undefined || git.changed === 0
            ? []
            : [{ id: 'changes', icon: 'diff', name: t('查看未提交的改动'), note: String(git.changed), run: () => (active === BENCH ? void reviewChanges(project) : (setView(active, { scope: 'head' }), openTool('changes'))) } satisfies MenuItem]),
          { id: 'sessions', icon: 'list', name: t('查看此项目的会话'), run: () => openSessions({ project }) } satisfies MenuItem,
          null,
          ...waysOf(folder),
          null,
          ...((its) => (its.length === 0 ? [] : [...its, null]))(folderItems(active, beside)),
        ]),
    ...others.map((one): MenuItem => ({ id: `go:${one.path}`, icon: signOf(one.path), name: names.get(one.path)!, drawn: <Named of={pieces.get(one.path)!} />, ...(one.last === undefined ? {} : { note: stamp(one.last) }), hint: `${t('在 {name} 新建会话', { name: names.get(one.path)! })}\n${one.path}`, run: () => void actions.newSession(one.path) })),
    { id: 'open-folder', icon: 'plus', name: t('打开文件夹'), run: () => void openFolder() },
    { id: 'open-there', icon: 'server', name: t('打开服务器上的文件夹'), run: () => void openThere(at) },
    { id: 'projects', icon: 'list', name: t('管理项目'), run: () => managed || toggleSmallWindow('projects') },
  ];
  return <Menu label={project === undefined ? t('项目') : projectName(project)} at={at} items={items} begin onClose={onClose} />;
}

const lastRead: { lines?: readonly Line[] | undefined; at: number } = { at: -1 };
/** The place in the record of the last turn taken back or brought again, or file changed by hand. */
function backAt(lines: readonly Line[] | undefined): number {
  if (lines !== lastRead.lines) Object.assign(lastRead, { lines, at: lines?.findLastIndex(({ kind }) => kind === 'undo' || kind === 'restore' || kind === 'edit') ?? -1 });
  return lastRead.at;
}

export function Where() {
  const folder = useStore((state) => (state.active === BENCH ? state.projects[0] : state.sessions[state.active]?.project));
  const project = useStore((state) => (folder === undefined ? undefined : projectIn(state, state.active)));
  const active = useStore((state) => state.active);
  const beside = useFolders();
  const open = useStore((state) => state.panels[state.active]?.tool === 'projects');
  const [menu, setMenu] = useState(false);
  const [branches, setBranches] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  // Read again when a turn ends anywhere (it may have changed files) and when the window comes back to the front.
  const working = useStore((state) => Object.values(state.sessions).filter((session) => session.running).length);
  const moves = useMoves();
  // Files put back, or brought again, count as well.
  const back = useStore((state) => backAt(state.sessions[state.active]?.lines));
  const [git, setGit] = useState<Git | undefined>();
  useEffect(() => {
    if (folder === undefined) return setGit(undefined);
    let live = true;
    const read = (): void => void gitOf(folder).then((state) => live && setGit(state), () => undefined);
    read();
    window.addEventListener('focus', read);
    return () => {
      live = false;
      window.removeEventListener('focus', read);
    };
  }, [folder, working, moves, back]);
  return (
    <div className={`where${git === undefined || folder === undefined ? '' : ' branched'}`}>
      <button
        ref={button}
        type="button"
        className={open || menu ? 'on-line on' : 'on-line'}
        data-tool="projects"
        aria-haspopup="menu"
        aria-expanded={menu}
        title={t('项目')}
        onClick={() => setMenu(!menu)}
        onContextMenu={(event) => (event.preventDefault(), setMenu(true))}
      >
        <Icon name={project === undefined ? 'folder' : signOf(project)} />
        <span title={project === undefined ? undefined : [project, ...beside.map((one) => one.path)].map(shownPath).join('\n')}>{project === undefined ? t('未选择项目') : projectName(project)}</span>
        {beside.length === 0 ? null : <small className="folders-count">+{beside.length}</small>}
        <Icon name="down" />
      </button>
      {active === BENCH ? null : <CopyMark key={active} id={active} />}
      {git === undefined || folder === undefined ? null : <BranchPlace project={folder} git={git} open={branches} setOpen={setBranches} beside={button} />}
      {/* Beside the page: the title is where the window is dragged by, and its buttons are drawn otherwise. */}
      {menu && button.current !== null ? createPortal(<WhereMenu at={button.current} project={project} folder={folder} git={git} managed={open} toBranches={() => setBranches(true)} onClose={() => setMenu(false)} />, document.body) : null}
    </div>
  );
}
