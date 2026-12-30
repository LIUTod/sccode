/**
 * A project's folder chosen on a server of the person's, as the system's own window chooses one here: asked for at the
 * place that was pressed, answered with the project, or with nothing when it was closed (`farchooser.tsx`).
 */

import type { FarFolder, FarNot } from '@sccode/session/requests/far';

import type { At } from './floating.tsx';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { causeOf } from './problems.ts';
import { refusalWords } from './resultwords.ts';
import { actions } from './store.ts';

export type { FarFolder, FarNot };

interface Choosing {
  /** Under what was pressed; in the middle of the window where that is gone by now. */
  readonly at: At | undefined;
  readonly server?: string | undefined;
  done(project?: string): void;
}
export const choosing = live<{ readonly now?: Choosing | undefined }>({});

/** The project, once its folder is chosen; undefined: none was. `server`: the one it begins at. */
export function chooseThere(at?: At, server?: string): Promise<string | undefined> {
  choosing.get().now?.done();
  return new Promise((answer) => {
    const mine: Choosing = {
      at: at !== undefined && 'isConnected' in at && !at.isConnected ? undefined : at,
      server,
      done(project) {
        if (choosing.get().now === mine) choosing.set({ now: undefined });
        answer(project);
      },
    };
    choosing.set({ now: mine });
  });
}
/** The same, and a session begins in it. */
export async function openThere(at?: At, server?: string): Promise<string | undefined> {
  const project = await chooseThere(at, server);
  return project === undefined || (await actions.newSession(project)) === undefined ? undefined : project;
}

/** Where each was left: another project of the same server is mostly beside the last. */
const left = new Map<string, string>();
export const leftAt = (server: string): string | undefined => left.get(server);

export async function lookThere(server: string, path?: string, make?: string): Promise<{ readonly folder: FarFolder } | { readonly not: FarNot }> {
  const answer = await actions.ask({ kind: 'far-folder', server, ...(path === undefined ? {} : { path }), ...(make === undefined ? {} : { make }) });
  if ('folder' in answer || 'not' in answer) return answer;
  return { not: { why: 'other', said: 'error' in answer ? answer.error : '' } };
}
/** The folder the window opens with: where the last was left; the account's own where that is no longer to be opened. */
export async function beginThere(server: string): ReturnType<typeof lookThere> {
  const was = leftAt(server);
  const its = await lookThere(server, was);
  if (was === undefined || !('not' in its) || its.not.why === 'other') return its;
  left.delete(server);
  return lookThere(server);
}
/** The folder is a project from now on, among the others; or why not. */
export async function takeThere(server: string, folder: FarFolder): Promise<{ readonly project: string } | { readonly not: FarNot }> {
  const answer = await actions.ask({ kind: 'far-project', server, folder: folder.path });
  if ('not' in answer) return answer;
  if (!('project' in answer) || answer.project === undefined) return { not: { why: 'other', said: 'error' in answer ? answer.error : '' } };
  left.set(server, folder.up ?? folder.path);
  await actions.addProject(answer.project);
  return { project: answer.project };
}

/** Why a folder is not opened or made, in the window's words. */
export function notWords({ why, said }: FarNot): string {
  switch (why) {
    case 'missing':
      return t('文件夹不存在：{path}', { path: said });
    case 'file':
      return t('这是一个文件，不是文件夹：{path}', { path: said });
    case 'rights':
      return t('当前账户没有权限');
    case 'there':
      return t('已有同名的文件或文件夹：{path}', { path: said });
    case 'name':
      return t('名称不能为空，也不能包含 /');
    default:
      return causeOf(refusalWords(said));
  }
}

/**
 * The folders in sight while a path is typed: with its last name begun in the folder that is open, those that have it in
 * theirs, the ones that begin with it first.
 */
export function begun(folder: FarFolder, typed: string | undefined): FarFolder['folders'] {
  const base = folder.path === '/' ? '/' : `${folder.path}/`;
  const name = typed?.startsWith(base) === true ? typed.slice(base.length).toLowerCase() : '';
  if (name === '' || name.includes('/')) return folder.folders;
  const at = folder.folders.map((one) => one.name.toLowerCase().indexOf(name));
  return [...folder.folders.filter((_, n) => at[n] === 0), ...folder.folders.filter((_, n) => at[n]! > 0)];
}
/** Where Enter goes: to the path as it is typed; with a name only begun, to the first folder in sight. */
export function goesTo(folder: FarFolder | undefined, typed: string): string {
  if (folder === undefined) return typed;
  const some = begun(folder, typed);
  const name = typed.slice(typed.lastIndexOf('/') + 1);
  if (some === folder.folders || some.length === 0 || folder.folders.some((one) => one.name === name)) return typed;
  return `${folder.path === '/' ? '' : folder.path}/${some[0]!.name}`;
}

/** What a place to begin from is called: the account's own folder by what it is, the others by their paths. */
export const startName = (path: string, home: string | undefined): string => (path === home ? t('主目录') : path);
