/**
 * The folders a session works in beside its project (`session/folders.ts`), in the window: how many there are beside the
 * project's name in the title bar, each by its name in that button's menu and with the projects, where one is added or
 * taken away. A member works in its lead's, and is asked about them there.
 */

import type { FolderNow, FolderWhy } from '@sccode/session/requests/folders';

import { bridge } from './bridge.ts';
import { failure } from './client.ts';
import type { MenuItem } from './floating.tsx';
import { shownPath } from './foldername.ts';
import { folderNames } from './historyrows.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { isFar } from './reading.ts';
import { Path } from './settings/parts.tsx';
import { actions, getState, useStore } from './store.ts';

const NONE: readonly FolderNow[] = [];
/** Those of the session in front. */
export const useFolders = (): readonly FolderNow[] => useStore((state) => state.sessions[state.active]?.folders ?? NONE);

const whyNot = (why: FolderWhy): string => {
  switch (why) {
    case 'missing':
      return t('文件夹不存在。');
    case 'root':
      return t('不能添加整个磁盘。');
    case 'person':
      return t('不能添加个人文件夹或其上级文件夹，可添加其中的文件夹。');
    case 'home':
      return t('此文件夹包含 sccode 的数据，不能添加。');
    case 'around':
      return t('此文件夹包含当前项目，不能添加。');
    case 'inside':
      return t('此文件夹已在当前项目中。');
    case 'there':
      return t('此文件夹已添加，或在已添加的文件夹中。');
  }
};

/** One chosen now, for this session to work in as well. */
export async function addFolder(session: string): Promise<void> {
  const add = await bridge.pickFolder();
  if (add === undefined) return;
  const answer = await actions.ask({ kind: 'folders', session, add });
  const problem = 'notAdded' in answer && answer.notAdded !== undefined ? whyNot(answer.notAdded) : failure(answer);
  if (problem !== undefined) actions.fail(t('未能添加文件夹'), problem);
}
async function removeFolder(session: string, remove: string): Promise<void> {
  const problem = failure(await actions.ask({ kind: 'folders', session, remove }));
  if (problem !== undefined) actions.fail(t('未能移除文件夹'), problem);
}

const namesOf = (folders: readonly FolderNow[]): ReadonlyMap<string, string> => folderNames(folders.map((one) => one.path));

/** For the menu of the project's button. */
export function folderItems(session: string, folders: readonly FolderNow[]): MenuItem[] {
  const its = getState().sessions[session];
  if (its === undefined || its.member !== undefined || isFar(its.project)) return [];
  const names = namesOf(folders);
  return [
    { id: 'folder-add', icon: 'plus', name: t('添加文件夹'), run: () => void addFolder(session) },
    ...folders.map(({ path }): MenuItem => ({ id: `folder-remove:${path}`, icon: 'x', name: t('移除 {name}', { name: names.get(path)! }), run: () => void removeFolder(session, path) })),
  ];
}

/** On a new session's page: those it begins with. */
export function FoldersLine() {
  const folders = useFolders();
  if (folders.length === 0) return null;
  const names = namesOf(folders);
  return (
    <small className="w-folders" title={folders.map((one) => shownPath(one.path)).join('\n')}>
      {t('同时使用：{names}', { names: folders.map((one) => names.get(one.path)!).join(t('、')) })}
    </small>
  );
}

/** With the project in front: those the session has beside it, and the way to add one. */
export function FolderList() {
  const id = useStore((state) => (state.sessions[state.active]?.member === undefined ? state.sessions[state.active]?.id : undefined));
  const copied = useStore((state) => state.sessions[state.active]?.copy !== undefined);
  // A project on a server has none beside it: what is written there is written on that server alone.
  const far = useStore((state) => isFar(state.sessions[state.active]?.project ?? ''));
  const folders = useFolders();
  if (id === undefined || far) return null;
  const names = namesOf(folders);
  return (
    <div className="folders-beside">
      <div className="set-row">
        <div className="set-name">
          <span>{t('本会话的其他文件夹')}</span>
          <small>{folders.length === 0 ? t('添加后，Agent 可像在项目内一样读写文件和运行命令。') : copied ? t('不创建副本，直接修改原文件，改动可撤销。') : t('Agent 可像在项目内一样读写文件和运行命令，新会话沿用。')}</small>
        </div>
        <div className="set-control">
          <button type="button" className="btn quiet small" data-act="folder-add" title={t('本会话同时在另一个文件夹中读写和执行命令')} onClick={() => void addFolder(id)}>
            {t('添加文件夹')}
          </button>
        </div>
      </div>
      {folders.length === 0 ? null : (
        <ul className="folder-list" aria-label={t('本会话的其他文件夹')}>
          {folders.map(({ path, gone }) => (
            <li key={path} className={gone === true ? 'folder-gone' : undefined} data-folder={path}>
              <Icon name="folder" />
              <span className="folder-text" title={path}>
                <b>{names.get(path)}</b>
                <Path path={path} />
              </span>
              {gone === true ? <span className="folder-state">{t('文件夹不存在')}</span> : null}
              <button type="button" className="btn quiet small" data-act="folder-remove" aria-label={t('移除 {name}', { name: names.get(path)! })} onClick={() => void removeFolder(id, path)}>
                {t('移除')}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
