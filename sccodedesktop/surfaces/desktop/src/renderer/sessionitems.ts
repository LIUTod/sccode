/** What can be done to one session, as items of a menu: the same words in the same order in the list and on a tab. */

import type { SessionSummary } from '@sccode/session/protocol';

import type { MenuItem } from './floating.tsx';
import { t } from './i18n.ts';
import { copyOne, exportOne, keep } from './sessionacts.ts';

export const renameItem = (run: () => void): MenuItem => ({ id: 'rename', icon: 'rename', name: t('重命名'), run });

/** Its own things: its name, its place at the top, what was said in it taken elsewhere. */
export function ownItems({ id, title, pinned, archived }: SessionSummary, rename: () => void): MenuItem[] {
  return [
    renameItem(rename),
    ...(archived === undefined ? [{ id: 'pin', icon: 'pin', name: pinned === undefined ? t('置顶|act') : t('取消置顶'), run: () => void keep(id, { pinned: pinned === undefined }) } satisfies MenuItem] : []),
    { id: 'export', icon: 'export', name: t('导出…'), note: 'Markdown', hint: t('当前对话的文字和每一步的结果；不含已撤销的轮次和思考过程'), run: () => void exportOne(id, title === '' ? t('新会话') : title) },
    { id: 'copy', icon: 'copy', name: t('复制为 Markdown'), run: () => void copyOne(id) },
  ];
}

/** Out of the list: put away, or deleted. */
export function awayItems({ archived }: SessionSummary, archive: () => void, remove: () => void): MenuItem[] {
  return [
    { id: 'archive', icon: 'archive', name: archived === undefined ? t('归档') : t('取消归档'), ...(archived === undefined ? { note: t('可恢复') } : {}), run: archive },
    { id: 'delete', icon: 'trash', name: t('删除'), note: t('30 天内可恢复'), danger: true, run: remove },
  ];
}
