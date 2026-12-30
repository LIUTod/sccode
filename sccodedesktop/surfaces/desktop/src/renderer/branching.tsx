/**
 * The branch: where the remote has it, what comes from there, what was made here and is not pushed. Where the files
 * stand beside the difference it is drawn as the line it is, the commit being written at its end; in a small window it
 * is one row. Each thing to do stands at the point it is done to.
 */

import { useState, type ReactNode } from 'react';

import type { CommitView, RepositoryView } from '@sccode/session/requests/changes';

import { Choose } from './choose.tsx';
import { Waiting } from './controls.tsx';
import { CommitEnded, CommitWords, EndedAs, Going, RequestBox, toCommit, Uncommit, type Next } from './committing.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Incoming } from './pulling.tsx';
import { change, check, lookAtRequest, pull, push, useIts, type Ended } from './repository.ts';
import { RequestDetails, RequestLines } from './requestpane.tsx';
import { useRequest } from './requests.ts';
import { dayAndTime } from './when.ts';

/** The branch a request would be of, or is: at the remote, and not the one others are merged into. */
export function ofBranch(repository: RepositoryView | null | undefined): { readonly remote: string; readonly branch: string } | undefined {
  const { branch, to, pull: heard } = repository ?? {};
  // The remote has nothing of it yet: there is nothing to ask about.
  return to === undefined || heard === undefined || branch === 'main' || branch === 'master' ? undefined : to;
}

/** What stands between the branch and its remote, and what can be done about it now. */
function useBranch(project: string, apart: boolean) {
  const its = useIts(project);
  const { repository, ended, pushing, request, beside } = its;
  const of = ofBranch(repository);
  const standing = useRequest(project, of)?.request;
  if (repository === undefined || repository === null) return undefined;
  /** The one made from here a moment ago, whether or not how it stands can be read. */
  const made = ended?.act === 'request' && ended.requested?.ok === true ? ended.requested : undefined;
  const { branch, to, follows, ahead, behind, last, pull: from } = repository;
  const into = to === undefined ? undefined : `${pushing?.remote ?? to.remote}/${to.branch}`;
  // What the remote has not heard of has to be pushed even where nothing is new.
  const unknown = follows !== true && ahead === 0 && behind === 0 && to !== undefined;
  return {
    ...its,
    repository,
    of,
    standing,
    made,
    into,
    comes: repository.doing === undefined && from !== undefined && from.count > 0 ? from : undefined,
    pushes: to !== undefined && last !== undefined && pushing === undefined && repository.doing === undefined && behind === 0 && (ahead > 0 || follows !== true),
    asks: to !== undefined && branch !== 'main' && branch !== 'master' && (request === undefined || (apart && beside !== true)) && standing?.state !== 'open' && made?.by !== 'tool' && ahead === 0 && !unknown,
  };
}
type Branch = NonNullable<ReturnType<typeof useBranch>>;
interface Of {
  readonly project: string;
  readonly its: Branch;
}

const PushKey = ({ project, its: { repository, into, doing } }: Of) => {
  const { to, follows, ahead, outgoing } = repository;
  if (to === undefined || into === undefined) return null;
  const press = (): void => (follows === true ? void push(project, to, false) : change(project, { pushing: { remote: to.remote }, ended: undefined }));
  return (
    <button type="button" className="btn quiet small" data-act="push" disabled={doing !== undefined} title={ahead > 0 ? t('推送到 {to}：\n{commits}', { to: into, commits: outgoing.map((one) => one.subject).join('\n') }) : t('推送到 {to}', { to: into })} onClick={press}>
      {ahead > 0 ? (follows === true ? t('推送 {n} 个', { n: ahead }) : t('推送 {n} 个…', { n: ahead })) : follows === true ? t('推送') : t('推送…')}
    </button>
  );
};
const PullKey = ({ project, its: { comes, doing } }: Of) =>
  comes === undefined ? null : (
    <button type="button" className="btn quiet small" data-act="pull" disabled={doing !== undefined} title={t('从 {from} 拉取：\n{commits}', { from: `${comes.remote}/${comes.branch}`, commits: comes.incoming.map((one) => one.subject).join('\n') })} onClick={() => void pull(project)}>
      {comes.forward ? t('拉取') : t('拉取…')}
    </button>
  );
const RequestKey = ({ project, its: { repository, asks, request, doing } }: Of) =>
  !asks || repository.to === undefined ? null : (
    <button type="button" className="btn quiet small" data-act="request" disabled={doing !== undefined} onClick={() => (request === undefined ? void lookAtRequest(project, repository.to!.remote, repository.to!.branch) : change(project, { beside: true }))}>
      {t('合并请求…')}
    </button>
  );
const CheckKey = ({ project, its: { repository, doing } }: Of) => {
  const { remotes, heard } = repository;
  return remotes.length === 0 ? null : (
    <button type="button" className="icon" data-act="check" aria-label={t('检查远端')} title={heard === undefined ? t('检查远端') : t('检查远端（上次：{time}）', { time: dayAndTime(heard) })} disabled={doing !== undefined} onClick={() => void check(project)}>
      <Icon name="refresh" />
    </button>
  );
};

/** How far the two are apart, in words; what comes can be looked at from here. */
function Apart({ project, its: { repository, comes, looking, unheard } }: Of) {
  const { branch, to, follows, ahead, behind } = repository;
  const left = [ahead > 0 ? t('领先 {n} 个提交', { n: ahead }) : '', ahead === 0 && behind === 0 && follows === true ? t('与远端一致') : '', to === undefined && branch !== undefined ? t('仓库没有远端') : ''].filter((one) => one !== '').join(t('，'));
  if (left === '' && comes === undefined && unheard === undefined) return null;
  return (
    <small>
      {left}
      {comes === undefined ? null : (
        <>
          {left === '' ? '' : t('，')}
          <button type="button" className="link" data-act="incoming" aria-expanded={looking === true} title={t('查看 {from} 的新提交', { from: `${comes.remote}/${comes.branch}` })} onClick={() => change(project, { looking: looking === true ? undefined : true, ended: undefined })}>
            {t('落后 {n} 个提交', { n: comes.count })}
          </button>
        </>
      )}
      {unheard === undefined ? null : <span title={unheard}>{`${left === '' && comes === undefined ? '' : ' · '}${t('未能检查远端')}`}</span>}
    </small>
  );
}

/** Where a first push goes, and whether the branch follows it from then on. */
function PushAsk({ project, its: { repository, pushing, into } }: Of) {
  const { branch, to, remotes } = repository;
  if (pushing === undefined || to === undefined) return null;
  const send = (follow: boolean): void => void push(project, { remote: pushing.remote, branch: to.branch }, follow);
  return (
    <div className="git-ask" role="group" aria-label={t('推送')}>
      <p>{t('分支 {branch} 没有上游分支。将推送到 {to}；设为上游后，此后的推送和拉取默认使用该分支。', { branch: branch ?? '', to: into! })}</p>
      {remotes.length < 2 ? null : <Choose small label={t('远端')} value={pushing.remote} options={remotes.map((name) => ({ value: name, name }))} onChange={(remote) => change(project, { pushing: { remote } })} />}
      <div className="row">
        <button type="button" className="btn quiet small" onClick={() => change(project, { pushing: undefined })}>
          {t('取消')}
        </button>
        <button type="button" className="btn quiet small" onClick={() => send(false)}>
          {t('仅推送')}
        </button>
        <button type="button" className="btn primary small" data-act="push-follow" onClick={() => send(true)}>
          {t('推送并设为上游')}
        </button>
      </div>
    </div>
  );
}

/** How the last act with the remote ended, where that has to be read: a request not made is said with its form; one made and known, by how it stands. */
const endedOf = ({ ended, request, standing }: Branch): Ended | undefined => (ended !== undefined && (['push', 'fetch', 'pull', 'resolve', 'unmerge'].includes(ended.act) || (ended.act === 'request' && request === undefined && standing === undefined)) ? ended : undefined);

const Asked = ({ project, its: { of, made, beside, request } }: Of) =>
  of === undefined ? null : <RequestLines key={`${of.remote}/${of.branch}`} project={project} of={of} made={made !== undefined} open={beside === true && request === undefined} onOpen={(open) => change(project, { beside: open ? true : undefined })} />;

const name = ({ repository: { branch }, into }: Branch): string => (into === undefined ? (branch ?? t('不在任何分支上')) : `${branch ?? ''} → ${into}`);

/** In a small window: the branch in one row, and under it what was asked for. */
export function BranchRow({ project }: { readonly project: string }) {
  const its = useBranch(project, false);
  if (its === undefined) return null;
  const { repository, into, doing, looking, comes, pushes, request, beside, standing, of } = its;
  const ended = endedOf(its);
  return (
    <section className="branch-box" aria-label={t('分支与推送')}>
      <div className="git-row">
        <Icon name="branch" />
        <span className="grow" title={name(its)}>
          <span className="bl-names">
            {repository.branch ?? t('不在任何分支上')}
            {into === undefined ? null : <span className="to"> → {into}</span>}
          </span>
          <Apart project={project} its={its} />
        </span>
        {doing === 'push' ? (
          <Going project={project} words={t('正在推送…')} />
        ) : doing === 'fetch' ? (
          <Going project={project} words={t('正在检查远端…')} />
        ) : doing === 'pull' ? (
          <Going project={project} words={t('正在拉取…')} stops={false} />
        ) : (
          <>
            <CheckKey project={project} its={its} />
            {looking === true ? null : <PullKey project={project} its={its} />}
            <RequestKey project={project} its={its} />
            {pushes ? <PushKey project={project} its={its} /> : null}
          </>
        )}
      </div>
      {comes === undefined || looking !== true ? null : <Incoming project={project} pull={comes} busy={doing !== undefined} />}
      <PushAsk project={project} its={its} />
      {request === undefined ? null : request === 'loading' ? <Waiting /> : <RequestBox project={project} />}
      {ended === undefined ? null : <EndedAs project={project} ended={ended} />}
      <Asked project={project} its={its} />
      {of === undefined || standing === undefined || beside !== true || request !== undefined ? null : (
        <div className="git-ask">
          <RequestDetails project={project} of={of} />
        </div>
      )}
    </section>
  );
}

/** Of the commits on either side this many are named; more, and the last two are, the rest behind one press. */
const NAMED = 3;

const Commit = ({ commit, subject, by }: CommitView): ReactNode => (
  <span className="grow" title={`${commit.slice(0, 7)} ${subject}${by === undefined ? '' : `\n${by}`}`}>
    <code>{commit.slice(0, 7)}</code> {subject}
  </span>
);

/** Where there is room: from what the remote has, over what is made here, to the commit being written. */
export function BranchLine(next: Next) {
  const { project } = next;
  const its = useBranch(project, true);
  const [every, setEvery] = useState(false);
  if (its === undefined) return null;
  const { repository, into, doing, looking, comes, pushes } = its;
  const { branch, to, ahead, outgoing, last, conflicts } = repository;
  const ended = endedOf(its);
  // With nowhere to push to, the one made here last can still be taken back.
  const own = outgoing.length > 0 ? [...outgoing].reverse() : last?.undo === true ? [last] : [];
  const named = every || own.length <= NAMED ? own : own.slice(-2);
  const more = Math.max(ahead, own.length) - named.length;
  const incoming = comes === undefined || looking === true ? [] : comes.incoming.slice(0, comes.count <= NAMED ? NAMED : 2).reverse();
  return (
    <section className="branch-box" aria-label={t('分支与推送')}>
      <Asked project={project} its={its} />
      <ol className="git-line">
        <li className="bl-far git-row">
          <i className="bl-dot" />
          <span className="grow" title={name(its)}>
            {/* Under another name there, or nowhere: its own is said. */}
            <span className="bl-names">{to === undefined || into === undefined ? (branch ?? t('不在任何分支上')) : to.branch === branch ? into : name(its)}</span>
            <Apart project={project} its={its} />
          </span>
          {doing === 'fetch' ? (
            <Going project={project} words={t('正在检查远端…')} />
          ) : doing === 'pull' && incoming.length === 0 ? (
            <Going project={project} words={t('正在拉取…')} stops={false} />
          ) : doing === 'push' && own.length === 0 ? (
            <Going project={project} words={t('正在推送…')} />
          ) : (
            <>
              <CheckKey project={project} its={its} />
              <RequestKey project={project} its={its} />
              {pushes && own.length === 0 ? <PushKey project={project} its={its} /> : null}
            </>
          )}
        </li>
        {ended === undefined ? null : (
          <li className="bl-open">
            <EndedAs project={project} ended={ended} />
          </li>
        )}
        {comes === undefined || looking !== true ? null : (
          <li className="bl-open">
            <Incoming project={project} pull={comes} busy={doing !== undefined} />
          </li>
        )}
        {incoming.map((one, at) => (
          <li key={one.commit} className="bl-come">
            <i className="bl-dot" />
            <Commit {...one} />
            {at < incoming.length - 1 ? null : doing === 'pull' ? <Going project={project} words={t('正在拉取…')} stops={false} /> : <PullKey project={project} its={its} />}
          </li>
        ))}
        {more === 0 ? null : (
          <li className="bl-more">
            {own.length > named.length ? (
              <button type="button" className="link" data-act="own-commits" onClick={() => setEvery(true)}>
                {t('还有 {n} 个提交', { n: more })}
              </button>
            ) : (
              <small>{t('还有 {n} 个提交', { n: more })}</small>
            )}
          </li>
        )}
        {named.map((one, at) => {
          const latest = at === named.length - 1;
          return (
            <li key={one.commit} className="bl-own">
              <i className="bl-dot" />
              <Commit {...one} />
              {!latest ? null : doing === 'push' ? <Going project={project} words={t('正在推送…')} /> : pushes ? <PushKey project={project} its={its} /> : null}
              {latest && last?.undo === true && last.commit === one.commit ? (
                <p className="git-last" data-commit={last.commit}>
                  {t('已提交')}
                  <Uncommit project={project} commit={last.commit} />
                </p>
              ) : null}
            </li>
          );
        })}
        {its.pushing === undefined ? null : (
          <li className="bl-open">
            <PushAsk project={project} its={its} />
          </li>
        )}
        {!toCommit(next, repository) ? null : (
          <li className={`bl-new${conflicts.length > 0 ? ' stopped' : ''}`}>
            <i className="bl-dot" />
            <div className="commit-box">
              <CommitWords {...next} />
            </div>
          </li>
        )}
      </ol>
      <CommitEnded project={project} />
    </section>
  );
}

/** The request in the place of a file's difference: the one being written, else the one there is. */
export function RequestApart({ project }: { readonly project: string }) {
  const { repository, request } = useIts(project);
  const of = ofBranch(repository);
  if (request !== undefined) return <div className="diff-col request-form">{request === 'loading' ? <Waiting /> : <RequestBox project={project} />}</div>;
  if (of === undefined) return null;
  return (
    <div className="diff-col" role="region" aria-label={t('合并请求')}>
      <RequestDetails
        project={project}
        of={of}
        head={(title) => (
          <div className="file-head">
            {title}
            <button type="button" className="icon" data-act="request-close" aria-label={t('返回文件差异')} title={t('返回文件差异')} onClick={() => change(project, { beside: undefined })}>
              <Icon name="x" />
            </button>
          </div>
        )}
      />
    </div>
  );
}

