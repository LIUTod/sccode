/**
 * A project's files as the window reads them, wherever it lies: one on this computer through the main process
 * (`main/areas/changes.ts`), one on a server through the service, which has the way there (`session/requests/far.ts`).
 */

import type { FileSide } from '@sccode/session/fileside';
import type { GitState } from '@sccode/session/gitstate';
import type { Index } from '@sccode/session/projectfiles';
import type { FarAsked } from '@sccode/session/requests/far';
import { standIn } from '@sccode/session/standinpath';

import { pathThere } from './foldername.ts';
import { bridge } from './bridge.ts';
import { entriesIn, type Entry } from './projecttree.ts';
import { refusalWords } from './resultwords.ts';
import { actions } from './store.ts';

/** Whether it lies on a server: what only this computer can do with a file is not offered for one of its. */
export const isFar = (project: string): boolean => standIn(project) !== undefined;

/** The sign of a project: where it lies. */
export const signOf = (project: string): 'server' | 'folder' => (isFar(project) ? 'server' : 'folder');

/** Why it was not done, of an answer; '' when it was. What ssh says of a server is put into the window's words. */
export const failureOf = (project: string, answer: { readonly ok: boolean; readonly error?: string }): string => (answer.ok ? '' : isFar(project) ? refusalWords(answer.error ?? '') : (answer.error ?? ''));

async function there<T>(project: string, ask: FarAsked): Promise<T> {
  const answer = await actions.ask({ kind: 'far-files', project, ask });
  if (!answer.ok) throw new Error(refusalWords(answer.error));
  return ('read' in answer ? answer.read : undefined) as T;
}
const here = <T>(name: string, ...args: unknown[]): Promise<T> => bridge.call(name, ...args) as Promise<T>;

/** A folder of it; null where that cannot be read. */
export const listOf = async (project: string, folder: string): Promise<readonly Entry[] | null> => {
  if (isFar(project)) return (await there<readonly Entry[]>(project, { what: 'list', folder })).map(({ name, folder }) => ({ name, folder }));
  const names = await here<unknown>('changes.list', project, folder);
  return typeof names === 'string' ? entriesIn(names) : null;
};
export const fileOf = <T extends FileSide>(project: string, path: string): Promise<T> => (isFar(project) ? there(project, { what: 'read', path }) : here('changes.read', project, path));
/** Which of these are files of it. */
export const whichAre = (project: string, paths: readonly string[]): Promise<readonly boolean[] | undefined> => (isFar(project) ? there(project, { what: 'exist', paths }) : here('changes.exist', project, paths));
/** How large each is; null: it is not there. */
export const sizesOf = (project: string, paths: readonly string[]): Promise<readonly (number | null)[] | undefined> => (isFar(project) ? there(project, { what: 'sizes', paths: paths.map(pathThere) }) : here('changes.sizes', project, paths));
export const indexOf = (project: string): Promise<Index | undefined> => (isFar(project) ? there(project, { what: 'index' }) : here('changes.index', project));
/** What is not committed; undefined where it is in no repository. */
export const headOf = <T>(project: string): Promise<T | undefined> => (isFar(project) ? there(project, { what: 'head' }) : here('changes.head', project));
export const sidesOf = <T>(project: string, path: string, from?: string): Promise<T> => (isFar(project) ? there(project, { what: 'sides', path, ...(from === undefined ? {} : { from }) }) : here('changes.head-sides', project, path, from));
/** Its branch, for the title bar and the lists. `passing`: one of several looked over; no server is signed in to for that. */
export const gitOf = (project: string, passing = false): Promise<GitState | undefined> => (isFar(project) ? there(project, { what: 'state', ...(passing ? { passing } : {}) }) : bridge.gitState(project));

/** A copy on this computer, where the person chooses; its path, undefined when they did not. */
export async function copyOf(project: string, path: string): Promise<string | undefined> {
  if (!isFar(project)) return here('changes.copy', project, path);
  const to = await here<string | undefined>('changes.copy-to', path);
  if (to === undefined) return undefined;
  const answer = await actions.ask({ kind: 'far-copy', project, path: pathThere(path), to });
  if (!answer.ok) throw new Error(refusalWords(answer.error));
  return to;
}
