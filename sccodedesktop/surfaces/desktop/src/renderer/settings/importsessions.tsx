/** Conversations had elsewhere: where from, then several chosen at once, each brought in as a session of its own. */

import { useEffect, useState } from 'react';

import type { ImportEntry, ImportSource } from '@sccode/session/protocol';

import { bridge } from '../bridge.ts';
import { Waiting } from '../controls.tsx';
import { Icon } from '../icons.tsx';
import { t } from '../i18n.ts';
import { live } from '../live.ts';
import { Part } from '../sections.tsx';
import { actions, getState } from '../store.ts';
import { Windowed } from '../windowed.tsx';
import { dayAndTime } from '../when.ts';
import { folderName } from '../workbench.tsx';
import { Tick } from './parts.tsx';

interface List {
  readonly conversations: readonly ImportEntry[];
  readonly unread: number;
  readonly older: number;
}
/** While the window is open: what each source has, the one shown, and what could not be brought in, by where it is from. */
const known = live<{ readonly lists: Readonly<Record<string, List | string>>; readonly shown?: string | undefined; readonly failed: Readonly<Record<string, string>> }>({ lists: {}, failed: {} });

const ROW = 50;
/** So many are opened, each in a tab; more are found in the list and among the sessions. */
const OPENED = 5;

async function read(source: string): Promise<void> {
  const answer = await actions.ask({ kind: 'import-list', source });
  known.set((now) => ({ lists: { ...now.lists, [source]: 'conversations' in answer ? answer : answer.ok ? '' : answer.error } }));
}

export function ImportSessions({ sources }: { readonly sources: readonly ImportSource[] }) {
  const { lists, shown, failed } = known.use((now) => now);
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState<{ readonly at: number; readonly of: number } | undefined>();
  const source = sources.find((one) => one.id === shown) ?? sources[0];
  useEffect(() => {
    // One after another, so each count appears as soon as it is known; a very large one only when it is chosen.
    void (async () => {
      for (const one of sources) if (one.large !== true) await read(one.id);
    })();
  }, [sources]);
  useEffect(() => {
    if (source?.large === true && lists[source.id] === undefined) void read(source.id);
  }, [source]);

  if (source === undefined)
    return (
      <Part name={t('会话')}>
        <p className="set-hint">{t('本机未找到可导入的会话。')}</p>
      </Part>
    );
  const list = lists[source.id];
  const entries = list === undefined || typeof list === 'string' ? [] : list.conversations;
  /** Brought in, and nothing new there since. */
  const done = (entry: ImportEntry): boolean => entry.session !== undefined && entry.since !== true;
  const left = entries.filter((entry) => !done(entry));
  const picked = left.filter((entry) => chosen.has(entry.source));
  const all = picked.length === 0 ? false : picked.length === left.length ? true : 'mixed';
  const choose = (id: string): void => setChosen((was) => (was.has(id) ? new Set([...was].filter((one) => one !== id)) : new Set([...was, id])));

  const bringChosen = async (): Promise<void> => {
    const here = getState().active;
    const made: string[] = [];
    /** Where a folder that is gone is now: asked once for all that were had in it. */
    const moved = new Map<string, string | undefined>();
    const bring = async (entry: ImportEntry, project?: string): Promise<string | undefined> => {
      const answer = await actions.ask({ kind: 'import', source: source.id, key: entry.key, ...(project === undefined ? {} : { project }) });
      if ('imported' in answer) return void made.push(answer.imported);
      if (!('nowhere' in answer)) return answer.ok ? '' : answer.error;
      if (project !== undefined) return t('所选文件夹不存在');
      if (!moved.has(answer.nowhere)) {
        actions.say(answer.nowhere === '' ? t('会话未记录项目文件夹，需选择一个') : t('原项目文件夹不存在，需选择新位置'));
        moved.set(answer.nowhere, await bridge.pickFolder());
      }
      const to = moved.get(answer.nowhere);
      return to === undefined ? t('原项目文件夹不存在，未选择新位置') : bring(entry, to);
    };
    let whole = true;
    for (const [at, entry] of picked.entries()) {
      setBusy({ at: at + 1, of: picked.length });
      const why = await bring(entry);
      whole &&= why === undefined;
      known.set((now) => ({ failed: { ...Object.fromEntries(Object.entries(now.failed).filter(([id]) => id !== entry.source)), ...(why === undefined ? {} : { [entry.source]: why }) } }));
    }
    await read(source.id);
    setBusy(undefined);
    setChosen(new Set());
    if (made.length > OPENED) return;
    await Promise.all(made.map((id) => actions.open(id)));
    // One that could not be brought in says why here: stay where that can be read.
    if (!whole && made.length > 0) actions.activate(here);
  };

  return (
    <>
      <Part name={t('来源')}>
        <div className="import-from" role="radiogroup" aria-label={t('来源')}>
          {sources.map((one) => {
            const its = lists[one.id];
            return (
              <button key={one.id} type="button" role="radio" aria-checked={one === source} data-source={one.id} disabled={busy !== undefined} onClick={() => known.set({ shown: one.id })}>
                {one.mark === undefined ? <Icon name="terminal" /> : <img src={one.mark} alt="" {...(one.light === true ? { className: 'light' } : {})} />}
                <span>{one.name}</span>
                {its === undefined || typeof its === 'string' ? null : <small className="num">{its.conversations.length}</small>}
              </button>
            );
          })}
        </div>
      </Part>
      <Part name={t('会话')}>
        {list === undefined ? (
          <Waiting />
        ) : typeof list === 'string' ? (
          <p className="set-hint">{t('无法读取：{why}', { why: list })}</p>
        ) : entries.length === 0 ? (
          <p className="set-hint">{t('没有可导入的会话。')}</p>
        ) : (
          <>
            {left.length === 0 ? null : (
              <button type="button" className="imp all" data-act="all-sessions" role="checkbox" aria-checked={all} disabled={busy !== undefined} onClick={() => setChosen(all === true ? new Set() : new Set(left.map((entry) => entry.source)))}>
                <Tick on={all} />
                <span>{t('全选')}</span>
                <small className="num">{t('已选 {n} / {all}', { n: picked.length, all: left.length })}</small>
              </button>
            )}
            <div className="imps" data-import="sessions">
              <Windowed items={entries} height={() => ROW} label={t('会话')}>
                {(entry) => {
                  const there = done(entry);
                  const said = [dayAndTime(entry.updated), entry.project === '' ? undefined : folderName(entry.project), entry.there ? undefined : t('文件夹不存在')].filter((part) => part !== undefined).join(' · ');
                  return (
                    <button type="button" className="imp" {...(there ? { title: t('打开导入的会话') } : { role: 'checkbox', 'aria-checked': chosen.has(entry.source) })} disabled={busy !== undefined} onClick={() => (there ? void actions.open(entry.session!) : choose(entry.source))}>
                      {there ? <i className="dot ok still" /> : <Tick on={chosen.has(entry.source)} />}
                      <span className="set-name">
                        <span className="ell">{entry.title}</span>
                        {failed[entry.source] === undefined ? <small className="ell">{said}</small> : <small className="bad ell">{t('未能导入：{why}', { why: failed[entry.source]! })}</small>}
                      </span>
                      {entry.session === undefined ? null : <small className="num">{there ? t('已导入') : t('导入后有更新')}</small>}
                    </button>
                  );
                }}
              </Windowed>
            </div>
            {left.length === 0 ? null : (
              <div className="set-foot import-foot">
                <button type="button" className="btn primary" data-act="import-sessions" disabled={picked.length === 0 || busy !== undefined} onClick={() => void bringChosen()}>
                  {busy === undefined ? (picked.length === 0 ? t('导入所选') : t('导入所选（{n}）', { n: picked.length })) : t('正在导入 {at} / {of}', busy)}
                </button>
                <p>{t('每个会话导入为一个新会话；不超过 {n} 个时在新标签中打开', { n: OPENED })}</p>
              </div>
            )}
          </>
        )}
        {typeof list !== 'object' || list.unread === 0 ? null : <p className="set-hint">{t('{n} 个文件无法读取，未列出。', { n: list.unread })}</p>}
        {typeof list !== 'object' || list.older === 0 ? null : <p className="set-hint">{t('另有 {n} 个更早的文件未列出。', { n: list.older })}</p>}
      </Part>
    </>
  );
}
