/** The folders a session works in beside its project (`folders.ts`): the person adds one, or takes one away. */

import type { FolderNow, FolderWhy } from '../folders.ts';
import type { HostArea, HostParts } from './kit.ts';

export type { FolderNow, FolderWhy } from '../folders.ts';

export type Requests =
  /** Those of a session as they stand, after one was added or taken away: by its whole path. */
  { readonly kind: 'folders'; readonly session: string; readonly add?: string; readonly remove?: string };
export type Answers =
  /** `notAdded`: why the one to add was not. */
  { readonly folders: readonly FolderNow[]; readonly notAdded?: FolderWhy };
export type Notices =
  /** They changed, while a turn runs too: the record says so only once it is over. */
  { readonly notice: 'folders'; readonly session: string; readonly folders: readonly FolderNow[] };

export const folders = (parts: HostParts): HostArea<Requests, Answers> => ({
  kinds: ['folders'],
  async handle({ session: id, add, remove }) {
    const session = parts.known(id);
    if (remove !== undefined) session.removeFolder(remove);
    const notAdded = add === undefined ? undefined : await session.addFolder(add);
    return { folders: session.folders(), ...(notAdded === undefined ? {} : { notAdded }) };
  },
  heard(session, event) {
    if (event.kind === 'folders') parts.tell({ notice: 'folders', session: session.id, folders: event.folders });
  },
});
