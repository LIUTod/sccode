/**
 * Taking in what others pushed (`repository.ts` does it): the commits are listed before anything is taken, and it is
 * said whether the branch moves on to them or the two are merged. A merge that stops at conflicts stays in sight until
 * it is ended: handed to the agent, or taken back to how it was before.
 */

import { useState } from 'react';

import type { RepositoryView } from '@sccode/session/requests/changes';

import { inProject } from './changed.ts';
import { Confirm } from './floating.tsx';
import { t } from './i18n.ts';
import { change, pull, resolve, unmerge, useIts } from './repository.ts';
import { actions, useStore } from './store.ts';

/** What a pull would bring, and what it would do. */
export function Incoming({ project, pull: { remote, branch, incoming, count, forward }, busy }: { readonly project: string; readonly pull: NonNullable<RepositoryView['pull']>; /** Another act is going on. */ readonly busy: boolean }) {
  return (
    <div className="git-ask" role="group" aria-label={t('拉取')}>
      <p>{t('{from} 有 {n} 个新提交：', { from: `${remote}/${branch}`, n: count })}</p>
      <ul className="git-commits" tabIndex={0} aria-label={t('新提交')}>
        {incoming.map((one) => (
          <li key={one.commit}>
            <span className="grow" title={one.subject}>
              {one.subject}
            </span>
            <small>{one.by}</small>
            <code>{one.commit.slice(0, 7)}</code>
          </li>
        ))}
        {count > incoming.length ? <li>{t('还有 {n} 个', { n: count - incoming.length })}</li> : null}
      </ul>
      <p>{forward ? t('本地没有其他提交，分支将前进到最新的提交。') : t('本地和远端都有新提交，拉取后会生成一个合并提交。')}</p>
      <div className="row">
        <button type="button" className="btn quiet small" onClick={() => change(project, { looking: undefined })}>
          {t('取消')}
        </button>
        <button type="button" className="btn primary small" data-act="pull-now" disabled={busy} onClick={() => void pull(project, true)}>
          {t('拉取')}
        </button>
      </div>
    </div>
  );
}

/** A merge under way, and the ways on. Its conflicts stand at their files; `listed`: those that have a row there. */
export function Merging({ project, listed }: { readonly project: string; readonly listed: (path: string) => boolean }) {
  const { repository, doing } = useIts(project);
  const busy = useStore((state) => Object.values(state.sessions).some((one) => one.running && one.project === project));
  const [leaving, setLeaving] = useState<Element | undefined>();
  if (repository?.doing !== 'merge') return null;
  const { conflicts, unmarked = [], under } = repository;
  const elsewhere = conflicts.filter((path) => !listed(inProject(path, under)));
  const hand = (): void => actions.putDraft(`${t('仓库正在合并，以下文件有冲突：')}\n${conflicts.map((path) => `- ${inProject(path, under)}`).join('\n')}\n\n${t('请解决冲突，保留两边的修改意图，并用 git add 标记为已解决。先不要提交。')}\n`);
  return (
    <div className={`git-ask merging${conflicts.length > 0 ? ' stopped' : ''}`} role="group" aria-label={t('合并未完成')}>
      <p>{conflicts.length > 0 ? t('合并未完成，{n} 个文件有冲突', { n: conflicts.length }) : t('冲突均已解决，提交后合并完成。')}</p>
      {elsewhere.length === 0 ? null : (
        <ul>
          {elsewhere.slice(0, 20).map((path) => (
            <li key={path}>
              <span>{inProject(path, under)}</span>
              {unmarked.includes(path) ? (
                <button type="button" className="link" data-act="resolve" disabled={doing !== undefined || busy} title={t('按文件当前内容标记（git add）')} onClick={() => void resolve(project, path)}>
                  {t('标记为已解决')}
                </button>
              ) : null}
            </li>
          ))}
          {elsewhere.length > 20 ? <li>{t('还有 {n} 个', { n: elsewhere.length - 20 })}</li> : null}
        </ul>
      )}
      {busy ? <p className="muted">{t('会话正在此项目中运行。')}</p> : null}
      <div className="row">
        <button type="button" className="btn quiet small" data-act="unmerge-ask" disabled={doing !== undefined || busy} aria-haspopup="dialog" onClick={(event) => setLeaving(event.currentTarget)}>
          {t('放弃合并…')}
        </button>
        {conflicts.length === 0 ? null : (
          <button type="button" className="btn primary small" data-act="hand-conflicts" title={t('将以上内容放入输入框')} disabled={busy} onClick={hand}>
            {t('交给 Agent 处理')}
          </button>
        )}
      </div>
      {leaving === undefined ? null : (
        <Confirm at={leaving} title={t('放弃合并？')} text={t('分支和文件将回到合并之前。已解决的冲突会丢失；合并之前未提交的改动保留。')} yes={t('放弃合并')} onClose={() => setLeaving(undefined)} onYes={() => void unmerge(project)} />
      )}
    </div>
  );
}
