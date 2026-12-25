/** What an undo will do to the files, counted for its heading: put back, deleted, left as they are. Pure. */

import type { PlannedFile } from '@sccode/session/requests/changes';

import { t } from './i18n.ts';

type Chosen = ReadonlySet<string>;

/** `force`: those taken back though the plan leaves them; `keep`: those the person leaves as they are. A file made again is one put back. */
export function whatHappens(files: readonly PlannedFile[], force: Chosen, keep: Chosen): { readonly back: number; readonly deleted: number; readonly left: number } {
  const done = files.filter((file) => (file.kept === undefined ? !keep.has(file.path) : force.has(file.path)));
  const deleted = done.filter((file) => file.does === 'remove').length;
  return { back: done.length - deleted, deleted, left: files.length - done.length };
}

export function filesSaid(files: readonly PlannedFile[], force: Chosen, keep: Chosen): string {
  const { back, deleted } = whatHappens(files, force, keep);
  const said = [...(back > 0 ? [t('将还原 {n} 个文件', { n: back })] : []), ...(deleted > 0 ? [t('将删除 {n} 个文件', { n: deleted })] : [])];
  return said.length === 0 ? t('没有需要还原的文件。') : said.join(t('，'));
}
