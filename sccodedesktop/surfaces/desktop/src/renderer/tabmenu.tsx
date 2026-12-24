/**
 * What a right press on the row of tabs offers: to close this one or those beside it, to open again what was closed; and
 * to its session what is done to it most, as in the list of them (`sessionitems.ts`).
 */

import { bridge } from './bridge.ts';
import { Menu, type At, type MenuItem } from './floating.tsx';
import { t } from './i18n.ts';
import { back } from './lasttabs.ts';
import { remove } from './removing.tsx';
import { tabRenamed } from './renaming.tsx';
import { awayItems, renameItem } from './sessionitems.ts';
import { archiveSessions } from './several.ts';
import { actions, useStore } from './store.ts';
import { tabKeys } from './tabkeys.ts';
import { useTabName } from './tabnames.ts';

export const KEYS = tabKeys(bridge.platform);

/** `id`: the tab pressed on; none: the button for a new session. */
export function TabMenu({ id, at, onClose }: { readonly id: string | undefined; readonly at: At; readonly onClose: () => void }) {
  const { title } = useTabName(id ?? '');
  const tabs = useStore((state) => state.tabs);
  const again = useStore((state) => back(state.closed, state.tabs) !== undefined);
  const active = useStore((state) => state.active);
  /** A member's, or one nothing was said in, is not among the sessions: there is nothing of them to keep or put away. */
  const summary = useStore((state) => state.summaries.find((one) => one.id === id));
  const place = id === undefined ? -1 : tabs.indexOf(id);
  const others = tabs.filter((one) => one !== id);
  const after = tabs.slice(place + 1);
  const reopen: (MenuItem | null)[] = again ? [null, { id: 'reopen', icon: 'undo', name: t('重新打开关闭的标签'), key: KEYS.reopen, run: () => void actions.reopen() }] : [];
  const items: (MenuItem | null)[] =
    id === undefined || place < 0
      ? [{ id: 'new', icon: 'plus', name: t('新会话'), run: () => void actions.newSession() }, ...reopen]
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
