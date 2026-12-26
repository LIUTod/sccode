/**
 * What a right press on a tab offers: to close this one or those beside it, to open again what was closed; and to its
 * session what is done to it most, as in the list of them (`sessionitems.ts`). Without a tab, what the arrow beside the
 * button for a new session opens: in which project, or from what another app has.
 */

import { bridge } from './bridge.ts';
import { Menu, type At, type MenuItem } from './floating.tsx';
import { folderNames } from './historyrows.ts';
import { t } from './i18n.ts';
import { back } from './lasttabs.ts';
import { useFolderWays } from './openin.tsx';
import { remove } from './removing.tsx';
import { tabRenamed } from './renaming.tsx';
import { awayItems, renameItem } from './sessionitems.ts';
import { archiveSessions } from './several.ts';
import { openSessions } from './sessionsview.ts';
import { actions, projectIn, useStore } from './store.ts';
import { tabKeys } from './tabkeys.ts';
import { useTabName } from './tabnames.ts';

export const KEYS = tabKeys(bridge.platform);

/** So many projects a new session can be begun in from here: the one in front, and those worked in last. */
const PROJECTS = 6;

/** `id`: the tab pressed on; none: the button for a new session. */
export function TabMenu({ id, at, onClose }: { readonly id: string | undefined; readonly at: At; readonly onClose: () => void }) {
  const { title } = useTabName(id ?? '');
  const tabs = useStore((state) => state.tabs);
  const again = useStore((state) => back(state.closed, state.tabs) !== undefined);
  const active = useStore((state) => state.active);
  /** A member's, or one nothing was said in, is not among the sessions: there is nothing of them to keep or put away. */
  const summary = useStore((state) => state.summaries.find((one) => one.id === id));
  const front = useStore((state) => projectIn(state, state.active));
  const latest = useStore((state) => state.projects);
  const views = useStore((state) => state.projectViews);
  const projects = [...new Set([...(front === undefined ? [] : [front]), ...latest.filter((path) => views.some((one) => one.path === path && one.there))])].slice(0, PROJECTS);
  const named = folderNames(projects);
  const names = projects.map((path) => named.get(path)!);
  const place = id === undefined ? -1 : tabs.indexOf(id);
  const others = tabs.filter((one) => one !== id);
  const after = tabs.slice(place + 1);
  const reopen: (MenuItem | null)[] = again ? [null, { id: 'reopen', icon: 'undo', name: t('重新打开关闭的标签'), key: KEYS.reopen, run: () => void actions.reopen() }] : [];
  const items: (MenuItem | null)[] =
    id === undefined || place < 0
      ? [
          { id: 'new', icon: 'plus', name: t('新建会话'), ...(names[0] === undefined ? {} : { note: names[0] }), run: () => void actions.newSession(projects[0]) },
          null,
          ...projects.slice(1).map((path, at): MenuItem => ({ id: `new:${path}`, icon: 'folder', name: t('在 {name} 新建会话', { name: names[at + 1]! }), hint: path, run: () => void actions.newSession(path) })),
          { id: 'open-folder', icon: 'folder', name: t('打开文件夹'), run: () => void actions.addProject().then((path) => path !== undefined && void actions.newSession(path)) },
          null,
          { id: 'import', icon: 'download', name: t('从其他平台导入'), run: () => openSessions({ page: {} }) },
          ...reopen,
        ]
      : [
          { id: 'close', icon: 'x', name: t('关闭标签'), ...(id === active ? { key: KEYS.close } : {}), run: () => actions.close(id) },
          ...(others.length === 0 ? [] : [{ id: 'close-others', icon: 'minus', name: t('关闭其他标签'), run: () => actions.close(...others) } satisfies MenuItem]),
          // Of the first one, those after it are all the others.
          ...(after.length === 0 || place === 0 ? [] : [{ id: 'close-after', icon: 'right', name: t('关闭右侧标签'), run: () => actions.close(...after) } satisfies MenuItem]),
          ...reopen,
          ...(summary === undefined
            ? []
            : [
                null,
                renameItem(() => tabRenamed.set({ id })),
                null,
                ...awayItems(
                  summary,
                  // Out of the list, it is out of the row too; taken back, it is in both again.
                  () => void archiveSessions([summary], summary.archived === undefined, undefined, () => void actions.open(id)).then((done) => done && summary.archived === undefined && actions.close(id)),
                  () => remove([summary], at),
                ),
              ]),
        ];
  return <Menu at={at} label={id === undefined ? t('会话|tabs') : title} items={items} onClose={onClose} />;
}

/** What a press on a project's name before its tabs offers. `tabs`: those after it. */
export function GroupMenu({ project, tabs, at, onClose }: { readonly project: string; readonly tabs: readonly string[]; readonly at: At; readonly onClose: () => void }) {
  const { waysOf } = useFolderWays();
  const name = folderNames([project]).get(project)!;
  const items: (MenuItem | null)[] = [
    { id: 'new', icon: 'plus', name: t('在 {name} 新建会话', { name }), hint: project, run: () => void actions.newSession(project) },
    { id: 'sessions', icon: 'list', name: t('查看此项目的会话'), run: () => openSessions({ project }) },
    null,
    ...waysOf(project),
    null,
    { id: 'close', icon: 'x', name: t('关闭此项目的标签'), note: String(tabs.length), run: () => actions.close(...tabs) },
  ];
  return <Menu label={name} at={at} items={items} begin onClose={onClose} />;
}
