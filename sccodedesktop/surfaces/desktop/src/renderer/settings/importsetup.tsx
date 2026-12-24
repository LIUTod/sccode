/**
 * What the earlier app was set up with, one group a kind: model connections with their keys, outside services,
 * schedules. Each is listed by name, where it leads and what of it stays behind, before anything is brought in; a key
 * is never here, only that there is one. All that can come are chosen to begin with.
 */

import { useCallback, useEffect, useState } from 'react';

import type { Response } from '@sccode/session/protocol';

import { everyWords } from '../every.ts';
import { showPart } from '../extending.ts';
import { phrase, t } from '../i18n.ts';
import { live } from '../live.ts';
import { toggleSmallWindow } from '../panels.tsx';
import { Part } from '../sections.tsx';
import { actions, setSettings } from '../store.ts';
import { folderName } from '../workbench.tsx';
import { goTo } from './nav.ts';
import { Tick } from './parts.tsx';

type Setup = Extract<Response, { setup: unknown }>['setup'];
type Kind = Exclude<keyof Setup, 'problems'>;
type Item = Setup[Kind][number];

const WHY: Readonly<Record<NonNullable<Item['why']>, string>> = {
  interface: phrase('不支持此接口'),
  unfinished: phrase('配置不完整'),
  past: phrase('时间已过'),
  months: phrase('不支持按月份限定的时间'),
  'both-days': phrase('不支持同时按日期和星期的时间'),
};
const WITHOUT: Readonly<Record<NonNullable<Item['without']>[number], string>> = {
  'sign-in': phrase('需重新登录'),
  headers: phrase('不含自定义请求头'),
  'other-keys': phrase('仅导入第一个密钥'),
  tools: phrase('不含工具筛选'),
  'report-only': phrase('「仅报告」改为写入任务内容'),
  folder: phrase('项目文件夹不存在'),
};
const NAMES: Readonly<Record<Kind, string>> = { connections: phrase('模型连接'), services: phrase('MCP 服务'), schedules: phrase('定时任务') };
/** What is to be known of a kind before it is brought in, and where to look at it after. */
const ABOUT: Readonly<Record<Kind, { readonly hint: string; readonly view: string; readonly go: () => void }>> = {
  connections: { hint: phrase('密钥直接写入本机的密钥文件，不会显示'), view: phrase('查看模型'), go: () => goTo('models') },
  services: { hint: phrase('密钥直接写入本机的服务配置，不会显示'), view: phrase('查看 MCP 服务'), go: () => (showPart('services'), toggleSmallWindow('skills')) },
  schedules: { hint: phrase('导入后为停用状态，需手动启用'), view: phrase('查看定时任务'), go: () => toggleSmallWindow('tasks') },
};

/** The old setup as it stands, and what was brought in while the window is open. */
const old = live<{ readonly setup?: Setup; readonly brought: Readonly<Record<string, true>>; readonly problem?: string | undefined }>({ brought: {} });
async function read(): Promise<void> {
  const answer = await actions.ask({ kind: 'old-setup' });
  if ('setup' in answer) old.set({ setup: answer.setup });
}

export function ImportSetup() {
  const { setup, problem } = old.use((now) => now);
  useEffect(() => void read(), []);
  if (setup === undefined) return null;
  const kinds = (['connections', 'services', 'schedules'] as const).filter((kind) => setup[kind].length > 0);
  return (
    <>
      {setup.problems.length === 0 && problem === undefined ? null : (
        <div className="import-problems" role="alert">
          {setup.problems.map(({ file, line }) => (
            <p key={file} className="set-hint bad">
              {line === undefined ? t('无法读取 {file}，其中的内容未列出', { file }) : t('无法读取 {file}（第 {line} 行），其中的内容未列出', { file, line })}
            </p>
          ))}
          {problem === undefined ? null : <p className="set-hint bad">{t('未能导入：{why}', { why: problem })}</p>}
        </div>
      )}
      {kinds.map((kind) => (
        <Items key={kind} kind={kind} items={setup[kind]} />
      ))}
    </>
  );
}

function Items({ kind, items }: { readonly kind: Kind; readonly items: readonly Item[] }) {
  const brought = old.use((now) => now.brought);
  const [left, setLeft] = useState<ReadonlySet<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const can = items.filter((item) => item.state === 'new');
  const chosen = can.filter((item) => !left.has(item.id));
  const all = chosen.length === 0 ? false : chosen.length === can.length ? true : 'mixed';
  const choose = (id: string): void => setLeft((was) => (was.has(id) ? new Set([...was].filter((one) => one !== id)) : new Set([...was, id])));
  const bring = useCallback(async (ids: readonly string[]): Promise<void> => {
    setBusy(true);
    const answer = await actions.ask({ kind: 'import-setup', what: kind, ids });
    if ('took' in answer) {
      if (answer.settings !== undefined) setSettings(answer.settings);
      old.set(({ brought: before }) => ({ brought: { ...before, ...Object.fromEntries(ids.map((id) => [`${kind} ${id}`, true as const])) }, problem: undefined }));
    } else if (!answer.ok) old.set({ problem: answer.error });
    await read();
    setBusy(false);
  }, [kind]);
  const { hint, view, go } = ABOUT[kind];
  const some = items.some((item) => brought[`${kind} ${item.id}`] === true);
  return (
    <Part name={t('{name} · 共 {n} 个', { name: t(NAMES[kind]), n: items.length })}>
      <div data-import={kind} className="imp-kind">
        {can.length === 0 ? null : (
          <button type="button" className="imp all" role="checkbox" aria-checked={all} disabled={busy} onClick={() => setLeft(all === true ? new Set(can.map((item) => item.id)) : new Set())}>
            <Tick on={all} />
            <span>{t('全选')}</span>
            <small className="num">{t('已选 {n} / {all}', { n: chosen.length, all: can.length })}</small>
          </button>
        )}
        <div className="imps" role="group" aria-label={t(NAMES[kind])}>
          {items.map((item) => {
            const about = kind === 'schedules' ? item.about.map(folderName) : item.about;
            const said = [...(item.every === undefined ? [] : [everyWords(item.every)]), ...about, ...(item.key === true ? [t('含密钥')] : []), ...(item.off === true ? [t('已停用')] : []), ...(item.without ?? []).map((one) => t(WITHOUT[one]))].join(' · ');
            const lines = (
              <span className="set-name">
                <span className="ell">{item.name}</span>
                {said === '' ? null : <small title={said}>{said}</small>}
              </span>
            );
            if (item.state === 'new')
              return (
                <button key={item.id} type="button" className="imp" role="checkbox" aria-checked={!left.has(item.id)} disabled={busy} onClick={() => choose(item.id)}>
                  <Tick on={!left.has(item.id)} />
                  {lines}
                </button>
              );
            return (
              <div key={item.id} className={`imp still${item.state === 'cannot' ? ' cannot' : ''}`}>
                <i className={`dot still${item.state === 'there' ? ' ok' : ''}`} />
                {lines}
                <small className="num">{item.state === 'cannot' ? t(WHY[item.why ?? 'unfinished']) : brought[`${kind} ${item.id}`] === true ? t('已导入') : t('已存在')}</small>
              </div>
            );
          })}
        </div>
        {can.length === 0 && !some ? null : (
          <div className="set-foot">
            {can.length === 0 ? null : (
              <button type="button" className="btn primary" disabled={chosen.length === 0 || busy} onClick={() => void bring(chosen.map((item) => item.id))}>
                {busy ? t('正在导入…') : chosen.length === 0 ? t('导入所选') : t('导入所选（{n}）', { n: chosen.length })}
              </button>
            )}
            <p>{t(hint)}</p>
            {some ? (
              <button type="button" className="link" onClick={go}>
                {t(view)}
              </button>
            ) : null}
          </div>
        )}
      </div>
    </Part>
  );
}
