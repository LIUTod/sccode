/** In the input's foot: the servers a session works on (`session/servers.ts`), and the way off each. */

import { useState } from 'react';

import { Menu, type MenuItem } from './floating.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { openServer } from './machines.tsx';
import { serverActions, servers } from './servers.ts';
import { useStore } from './store.ts';

const NONE: readonly string[] = [];
/** Beside the permission: which it is, or the first of them and how many more. */
export function ServerPill({ session }: { readonly session: string }) {
  const joined = useStore((state) => state.sessions[session]?.servers) ?? NONE;
  const list = servers.use((now) => now.list);
  const [at, setAt] = useState<Element | undefined>();
  const names = list.flatMap(({ name }) => (joined.includes(name) ? [name] : []));
  const [first] = names;
  if (first === undefined) return null;
  const itemsOf = (name: string): MenuItem[] => [
    { id: `look:${name}`, icon: 'gauge', name: names.length === 1 ? t('查看状态') : t('查看 {name} 的状态', { name }), run: () => openServer(name) },
    { id: `terminal:${name}`, icon: 'terminal', name: names.length === 1 ? t('打开终端') : t('打开 {name} 的终端', { name }), run: () => void serverActions.terminal(name) },
  ];
  return (
    <>
      <button type="button" className="pick server" aria-haspopup="menu" aria-expanded={at !== undefined} title={t('已接入服务器：{names}', { names: names.join(t('、')) })} onClick={(event) => setAt(at === undefined ? event.currentTarget : undefined)}>
        <Icon name="server" />
        <span className="now">{names.length === 1 ? first : `${first} +${String(names.length - 1)}`}</span>
        <Icon name="down" className="chev" />
      </button>
      {at === undefined ? null : (
        <Menu
          at={at}
          label={t('服务器')}
          items={[...names.flatMap(itemsOf), null, ...names.map((name): MenuItem => ({ id: `leave:${name}`, icon: 'x', name: names.length === 1 ? t('断开') : t('断开 {name}', { name }), note: t('此会话不再使用'), run: () => serverActions.unjoin(session, name) }))]}
          onClose={() => setAt(undefined)}
        />
      )}
    </>
  );
}
