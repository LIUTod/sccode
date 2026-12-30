/**
 * In the input's foot: the servers a session works on (`session/servers.ts`), the way off each, and the way to those its
 * project works with. The one its project lies on comes first and cannot be left; while it cannot be worked on, why
 * stands with its name, and the way to mend it comes first in the menu.
 */

import { useState } from 'react';

import { standIn } from '@sccode/session/standinpath';

import { projectOf } from './belongs.ts';
import { Menu, type MenuItem } from './floating.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useInputWords } from './inputroom.ts';
import { openServer } from './machines.tsx';
import { serverActions, servers } from './servers.ts';
import { keptBy } from './serverwords.ts';
import { useStore } from './store.ts';

const NONE: readonly string[] = [];
/**
 * Beside the permission: which it is, or the first of them and how many more. Before any is joined, those the project
 * works with are a press away: nothing goes there until the person says so.
 */
export function ServerPill({ session, row }: { readonly session: string; readonly row: HTMLElement | null }) {
  const its = useStore((state) => state.sessions[session]);
  const list = servers.use((now) => now.list);
  const [at, setAt] = useState<Element | undefined>();
  const joined = its?.servers ?? NONE;
  const project = its === undefined ? undefined : projectOf(its);
  const home = project === undefined ? undefined : standIn(project)?.server;
  const names = list.flatMap(({ name }) => (joined.includes(name) ? [name] : [])).toSorted((a, b) => Number(b === home) - Number(a === home));
  const near = list.filter((one) => !joined.includes(one.name) && one.apart !== true && project !== undefined && one.projects.includes(project));
  const [first] = names;
  const [next] = near;
  const place = list.find(({ name }) => name === home && names.includes(name));
  const kept = place === undefined ? undefined : keptBy(place);
  const join = (name: string): void => void serverActions.join(session, name);
  useInputWords(row, [...names, ...near.map(({ name }) => name), kept?.words ?? ''].join('\n'));
  if (first === undefined && next === undefined) return null;
  if (first === undefined && near.length === 1) {
    return (
      <button type="button" className="pick server" data-act="join" title={t('此项目使用的服务器，接入后会话可以在上面运行命令')} onClick={() => join(next!.name)}>
        <Icon name="server" />
        <span className="now">{t('接入 {name}', { name: next!.name })}</span>
      </button>
    );
  }
  const itemsOf = (name: string): MenuItem[] => [
    { id: `look:${name}`, icon: 'gauge', name: names.length === 1 ? t('查看状态') : t('查看 {name} 的状态', { name }), run: () => openServer(name) },
    { id: `terminal:${name}`, icon: 'terminal', name: names.length === 1 ? t('打开终端') : t('打开 {name} 的终端', { name }), run: () => void serverActions.terminal(name) },
  ];
  const joins = near.map(({ name, ip, address }): MenuItem => ({ id: `join:${name}`, icon: 'plus', name: t('接入 {name}', { name }), note: ip ?? address, run: () => join(name) }));
  const mends: MenuItem[] =
    kept === undefined ? [] : [kept.look === 'wait' ? { id: 'sign-in', icon: 'key', name: t('前往登录'), note: kept.words, run: () => openServer(home!) } : { id: 'retry', icon: 'refresh', name: t('重新连接'), note: kept.words, run: () => serverActions.act(home!, 'retry') }];
  const leaves = names.filter((name) => name !== home).map((name): MenuItem => ({ id: `leave:${name}`, icon: 'x', name: names.length === 1 ? t('断开') : t('断开 {name}', { name }), note: t('此会话不再使用'), run: () => serverActions.unjoin(session, name) }));
  const parts = [mends, names.flatMap(itemsOf), joins, leaves].filter((part) => part.length > 0);
  return (
    <>
      <button type="button" className="pick server" data-look={kept?.look} aria-haspopup="menu" aria-expanded={at !== undefined} title={first === undefined ? t('此项目使用的服务器，接入后会话可以在上面运行命令') : t('已接入服务器：{names}', { names: names.join(t('、')) })} onClick={(event) => setAt(at === undefined ? event.currentTarget : undefined)}>
        <Icon name="server" />
        <span className="now">{first === undefined ? t('接入服务器') : names.length === 1 ? first : `${first} +${String(names.length - 1)}`}</span>
        {kept === undefined ? null : <span className="why">{kept.words}</span>}
        <Icon name="down" className="chev" />
      </button>
      {at === undefined ? null : <Menu at={at} label={t('服务器')} items={parts.flatMap((part, n) => (n === 0 ? part : [null, ...part]))} onClose={() => setAt(undefined)} />}
    </>
  );
}
