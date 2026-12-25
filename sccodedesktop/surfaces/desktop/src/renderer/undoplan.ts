/** What an undo will do to the files, counted: put back, deleted, left as they are. Pure. */

import type { PlannedFile } from '@sccode/session/requests/changes';

type Chosen = ReadonlySet<string>;

/** `force`: those taken back though the plan leaves them; `keep`: those the person leaves as they are. A file made again is one put back. */
export function whatHappens(files: readonly PlannedFile[], force: Chosen, keep: Chosen): { readonly back: number; readonly deleted: number; readonly left: number } {
  const done = files.filter((file) => (file.kept === undefined ? !keep.has(file.path) : force.has(file.path)));
  const deleted = done.filter((file) => file.does === 'remove').length;
  return { back: done.length - deleted, deleted, left: files.length - done.length };
}
