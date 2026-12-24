/**
 * From changed files to a finished change, by the person's own presses (`repository.ts` does it):
 * what the commit takes is ticked in the list, its words are written here, and under them stands where the
 * branch goes. Everything says beforehand what it will do; what git or a hook answered is shown as it was.
 */

import { useEffect, useRef, type KeyboardEvent, type ReactNode } from 'react';

import type { Chosen, NotDone, RepositoryView } from '@sccode/session/requests/changes';

import { bridge } from './bridge.ts';
import { Choose } from './choose.tsx';
import type { Choice } from './chosen.ts';
import { Waiting } from './controls.tsx';
import { phrase, t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Incoming } from './pulling.tsx';
import { RequestDetails, RequestLines } from './requestpane.tsx';
import { useRequest } from './requests.ts';
import { change, changeRequest, check, commit, draftRequest, draftWords, lookAtRequest, openRequest, pull, push, stop, uncommit, useIts, type Act, type Ended } from './repository.ts';
import { actions } from './store.ts';
import { dayAndTime } from './when.ts';

/** In, out, or some of it; `lead`: it stands for all under it. */
export function Tick({ choice, label, onToggle, disabled = false, tabIndex }: { readonly choice: Choice; readonly label: string; readonly onToggle: () => void; readonly disabled?: boolean; readonly tabIndex?: number }) {
  return (
    <button type="button" role="checkbox" className="pick-box" aria-checked={choice === 'all' ? true : choice === 'none' ? false : 'mixed'} aria-label={label} title={label} disabled={disabled} tabIndex={tabIndex} onClick={onToggle}>
      {choice === 'all' ? <Icon name="check" /> : choice === 'none' ? null : <Icon name="minus" />}
    </button>
  );
}

const DOING: Readonly<Record<NonNullable<RepositoryView['doing']>, string>> = { merge: phrase('合并'), rebase: phrase('变基'), 'cherry-pick': phrase('拣选提交'), revert: phrase('还原提交') };
const FAILED: Readonly<Record<Act, string>> = {
  commit: phrase('未提交|act'),
  uncommit: phrase('未撤销提交'),
  push: phrase('未推送'),
  fetch: phrase('未能检查远端'),
  pull: phrase('未拉取'),
  resolve: phrase('未标记为已解决'),
  unmerge: phrase('未能放弃合并'),
  move: phrase('未切换分支'),
  draft: phrase('未能起草说明'),
  request: phrase('未创建合并请求'),
};
const WHY: Readonly<Record<Exclude<NotDone, 'name' | 'taken' | 'programs'>, string>> = {
  git: phrase('git 或钩子返回错误'),
  busy: phrase('此仓库中正在执行另一项操作'),
  stopped: phrase('已停止'),
  changed: phrase('以下文件在列出后有变化，核对后重新提交'),
  conflicts: phrase('以下文件有未解决的冲突'),
  whole: phrase('合并等操作进行中时，需提交全部改动'),
  nothing: phrase('没有可提交的内容'),
  behind: phrase('远端分支有本地没有的提交'),
  moved: phrase('分支在此期间有新的提交，核对后重试'),
  pushed: phrase('该提交已推送'),
  running: phrase('会话正在此项目中运行，结束后可继续'),
  doing: phrase('仓库中有未完成的合并等操作'),
  'in-the-way': phrase('以下文件有未提交的改动，需先提交或还原才能拉取'),
};
/** What git says of a commit it made, which is said here in other words; a hook's own output is none of these. */
const GITS_OWN = /^\[.+ [0-9a-f]{7,}\]|^ \d+ files? changed|^ (?:create|delete|rename|rewrite|copy|mode change) /;

/** How the last act ended, when there is something to read: why it was not done, what a hook wrote. */
function EndedAs({ project, ended }: { readonly project: string; readonly ended: Ended }) {
  const { act, did, requested, problem } = ended;
  const failed = problem !== undefined || did?.ok === false || requested?.ok === false;
  const said = (did?.said ?? requested?.said ?? '').split('\n').filter((line) => failed || !GITS_OWN.test(line)).join('\n').trim();
  if (!failed) {
    if (act === 'pull')
      return (
        <p className="git-last" role="status">
          <Icon name="check" />
          {t('已拉取 {n} 个提交', { n: ended.count ?? 0 })}
        </p>
      );
    if (requested !== undefined)
      return (
        <div className="git-ended" role="status">
          <p>
            {requested.by === 'tool' ? t('合并请求已创建') : t('已在浏览器中打开预填的合并请求')}
            {requested.url === undefined ? null : (
              <button type="button" className="link" onClick={() => void bridge.openExternal(requested.url!)}>
                {t('打开')}
                <Icon name="external" />
              </button>
            )}
          </p>
        </div>
      );
    return said === '' ? null : (
      <details className="git-ended">
        <summary>{t('git 与钩子的输出')}</summary>
        <pre>{said}</pre>
      </details>
    );
  }
  if (did?.why === 'stopped') return <p className="git-ended" role="status">{t('{act}：{why}', { act: t(FAILED[act]), why: t(WHY.stopped) })}</p>;
  const why = did?.why === undefined || !(did.why in WHY) ? (requested === undefined ? (problem ?? '') : t('命令行工具返回错误')) : t(WHY[did.why as keyof typeof WHY]);
  const url = requested?.url;
  return (
    <div className="git-ended failed" role="alert">
      <p>{why === '' ? t(FAILED[act]) : t('{act}：{why}', { act: t(FAILED[act]), why })}</p>
      {did?.paths === undefined ? null : (
        <ul>
          {did.paths.slice(0, 20).map((path) => (
            <li key={path}>{path}</li>
          ))}
          {did.paths.length > 20 ? <li>{t('还有 {n} 个', { n: did.paths.length - 20 })}</li> : null}
        </ul>
      )}
      {said === '' ? null : <pre tabIndex={0}>{said}</pre>}
      <div className="row">
        <button type="button" className="btn quiet small" onClick={() => change(project, { ended: undefined })}>
          {t('关闭')}
        </button>
        {url === undefined ? null : (
          <button type="button" className="btn quiet small" onClick={() => void bridge.openExternal(url)}>
            {t('打开已有的合并请求')}
          </button>
        )}
        {said === '' && did?.paths === undefined ? null : (
          <button type="button" className="btn quiet small" title={t('将以上内容放入输入框')} onClick={() => actions.putDraft(`${t('{act}：{why}', { act: t(FAILED[act]), why })}\n\n\`\`\`\n${[...(did?.paths ?? []), said].join('\n').trim().slice(-4000)}\n\`\`\`\n`)}>
            {t('交给 Agent 处理')}
          </button>
        )}
      </div>
    </div>
  );
}

const Going = ({ project, words, stops = true }: { readonly project: string; readonly words: string; readonly stops?: boolean }) => (
  <span className="git-going" role="status">
    <span className="spin" aria-hidden="true" />
    {words}
    {stops ? (
      <button type="button" className="btn quiet small" onClick={() => stop(project)}>
        {t('停止')}
      </button>
    ) : null}
  </span>
);

/** A field that ends its own Escape, and commits with the keys that send. */
const keysIn = (send: () => void) => (event: KeyboardEvent<HTMLTextAreaElement | HTMLInputElement>): void => {
  if (event.key === 'Escape') {
    event.stopPropagation();
    event.currentTarget.blur();
  }
  if (event.key === 'Enter' && (event.metaKey || event.ctrlKey) && !event.nativeEvent.isComposing) {
    event.preventDefault();
    send();
  }
};

/** The words of the next commit, and the press that makes it. `files`: what is ticked; `of`: how many there are. */
export function CommitBox({ project, files, of, busy }: { readonly project: string; readonly files: readonly Chosen[]; readonly of: number; /** The agent is at work in this project. */ readonly busy: boolean }) {
  const { repository, words, before, doing, ended } = useIts(project);
  const box = useRef<HTMLTextAreaElement>(null);
  // A merge under way has words of its own, made by git, for when nothing else is written.
  const { message, conflicts = [] } = repository ?? {};
  const ready = files.length > 0 && (words.trim() !== '' || message !== undefined) && conflicts.length === 0 && doing === undefined;
  const send = (): void => void (ready && commit(project, files));
  if (repository === undefined || repository === null) return null;
  const { last } = repository;
  return (
    <section className="commit-box" aria-label={t('提交')}>
      {of === 0 ? null : (
        <>
          <div className="commit-words">
            <textarea ref={box} rows={2} value={words} disabled={doing === 'commit'} aria-label={t('提交说明')} placeholder={message ?? t('提交说明')} spellCheck={false} onChange={(event) => change(project, { words: event.target.value, before: undefined })} onKeyDown={keysIn(send)} />
            <div className="row">
              <button type="button" className="link" disabled={files.length === 0 || doing !== undefined} title={t('由后台模型根据所选改动和以往的提交说明起草')} onClick={() => void draftWords(project, files)}>
                {doing === 'draft' ? t('正在起草…') : t('起草说明')}
              </button>
              {before === undefined ? null : (
                <button type="button" className="link quiet" onClick={() => change(project, { words: before, before: undefined })}>
                  {t('恢复原文')}
                </button>
              )}
              <span className="spacer" />
              {doing === 'commit' ? (
                <Going project={project} words={t('正在提交…')} />
              ) : (
                <button type="button" className="btn primary small" data-act="commit" disabled={!ready} onClick={send}>
                  {files.length === 0 ? t('提交') : files.length === of ? t('提交全部') : t('提交 {n} 个文件', { n: files.length })}
                </button>
              )}
            </div>
          </div>
          {repository.doing === undefined ? null : <p className="muted small">{t('仓库正在{doing}：提交将包含全部改动。', { doing: t(DOING[repository.doing]) })}</p>}
          {repository.branch === undefined ? <p className="muted small">{t('当前不在任何分支上，提交后需为其新建分支才能保留。')}</p> : null}
          {busy ? <p className="muted small">{t('会话正在运行，文件可能继续变化。')}</p> : null}
        </>
      )}
      {ended === undefined || !['commit', 'uncommit', 'draft'].includes(ended.act) ? null : <EndedAs project={project} ended={ended} />}
      {last?.undo !== true ? null : (
        <p className="git-last" data-commit={last.commit}>
          <Icon name="check" />
          <span className="grow" title={last.subject}>
            {t('已提交')} <code>{last.commit.slice(0, 7)}</code> {last.subject}
          </span>
          <button type="button" className="link quiet" disabled={doing !== undefined} title={t('改动恢复为未提交，提交说明放回上方')} onClick={() => void uncommit(project, last.commit)}>
            {t('撤销提交')}
          </button>
        </p>
      )}
    </section>
  );
}

/** The branch a request would be of, or is: at the remote, and not the one others are merged into. */
export function ofBranch(repository: RepositoryView | null | undefined): { readonly remote: string; readonly branch: string } | undefined {
  const { branch, to, pull: heard } = repository ?? {};
  // The remote has nothing of it yet: there is nothing to ask about.
  return to === undefined || heard === undefined || branch === 'main' || branch === 'master' ? undefined : to;
}

/** Where the branch stands and goes: pushing it, asking for it to be merged, and how that request stands. `apart`: the request has a place of its own beside. */
export function BranchRow({ project, apart }: { readonly project: string; readonly apart: boolean }) {
  const { repository, doing, ended, pushing, request, beside, looking, unheard } = useIts(project);
  const of = ofBranch(repository);
  const standing = useRequest(project, of)?.request;
  /** The one made from here a moment ago, whether or not how it stands can be read. */
  const made = ended?.act === 'request' && ended.requested?.ok === true ? ended.requested : undefined;
  if (repository === undefined || repository === null) return null;
  const { branch, to, follows, ahead, behind, remotes, outgoing, last, pull: from, heard } = repository;
  const into = to === undefined ? undefined : `${pushing?.remote ?? to.remote}/${to.branch}`;
  // What the remote has not heard of has to be pushed even where nothing is new.
  const unknown = follows !== true && ahead === 0 && behind === 0 && to !== undefined;
  const comes = repository.doing === undefined && from !== undefined && from.count > 0 ? from : undefined;
  const left = [ahead > 0 ? t('领先 {n} 个提交', { n: ahead }) : '', ahead === 0 && behind === 0 && follows === true ? t('与远端一致') : '', to === undefined && branch !== undefined ? t('仓库没有远端') : ''].filter((one) => one !== '').join(t('，'));
  const taken = outgoing.map((one) => one.subject).join('\n');
  const send = (follow: boolean): void => void (to !== undefined && push(project, { remote: pushing?.remote ?? to.remote, branch: to.branch }, follow));
  const trunk = branch === 'main' || branch === 'master';
  return (
    <section className="branch-box" aria-label={t('分支与推送')}>
      <div className="git-row">
        <Icon name="branch" />
        <span className="grow" title={into === undefined ? branch : `${branch ?? ''} → ${into}`}>
          <span className="way">
            {branch ?? t('不在任何分支上')}
            {into === undefined ? null : <span className="to"> → {into}</span>}
          </span>
          {left === '' && comes === undefined && unheard === undefined ? null : (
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
          )}
        </span>
        {doing === 'push' ? (
          <Going project={project} words={t('正在推送…')} />
        ) : doing === 'fetch' ? (
          <Going project={project} words={t('正在检查远端…')} />
        ) : doing === 'pull' ? (
          <Going project={project} words={t('正在拉取…')} stops={false} />
        ) : (
          <>
            {remotes.length === 0 ? null : (
              <button type="button" className="icon" data-act="check" aria-label={t('检查远端')} title={heard === undefined ? t('检查远端') : t('检查远端（上次：{time}）', { time: dayAndTime(heard) })} disabled={doing !== undefined} onClick={() => void check(project)}>
                <Icon name="refresh" />
              </button>
            )}
            {comes === undefined || looking === true ? null : (
              <button type="button" className="btn quiet small" data-act="pull" disabled={doing !== undefined} title={t('从 {from} 拉取：\n{commits}', { from: `${comes.remote}/${comes.branch}`, commits: comes.incoming.map((one) => one.subject).join('\n') })} onClick={() => void pull(project)}>
                {comes.forward ? t('拉取') : t('拉取…')}
              </button>
            )}
            {to === undefined || trunk || (request !== undefined && !(apart && beside !== true)) || standing?.state === 'open' || made?.by === 'tool' || ahead > 0 || unknown ? null : (
              <button type="button" className="btn quiet small" data-act="request" disabled={doing !== undefined} onClick={() => (request === undefined ? void lookAtRequest(project, to.remote, to.branch) : change(project, { beside: true }))}>
                {t('合并请求…')}
              </button>
            )}
            {to === undefined || last === undefined || pushing !== undefined || repository.doing !== undefined || behind > 0 || (ahead === 0 && follows === true) ? null : (
              <button type="button" className="btn quiet small" data-act="push" disabled={doing !== undefined} title={ahead > 0 ? t('推送到 {to}：\n{commits}', { to: into!, commits: taken }) : t('推送到 {to}', { to: into! })} onClick={() => (follows === true ? send(false) : change(project, { pushing: { remote: to.remote }, ended: undefined }))}>
                {follows === true ? t('推送') : t('推送…')}
              </button>
            )}
          </>
        )}
      </div>
      {comes === undefined || looking !== true ? null : <Incoming project={project} pull={comes} busy={doing !== undefined} />}
      {pushing === undefined || to === undefined ? null : (
        <div className="git-ask" role="group" aria-label={t('推送')}>
          <p>{t('分支 {branch} 没有上游分支。将推送到 {to}；设为上游后，此后的推送和拉取默认使用它。', { branch: branch ?? '', to: into! })}</p>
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
      )}
      {request === undefined || apart ? null : request === 'loading' ? <Waiting /> : <RequestBox project={project} />}
      {ended === undefined || !['push', 'fetch', 'pull', 'resolve', 'unmerge'].includes(ended.act) ? null : <EndedAs project={project} ended={ended} />}
      {/* Not made: said with the form. Made, and known: said by how it stands. */}
      {ended?.act !== 'request' || request !== undefined || standing !== undefined ? null : <EndedAs project={project} ended={ended} />}
      {of === undefined ? null : <RequestLines key={`${of.remote}/${of.branch}`} project={project} of={of} made={made !== undefined} open={beside === true && request === undefined} onOpen={(open) => change(project, { beside: open ? true : undefined })} />}
      {of === undefined || standing === undefined || apart || beside !== true || request !== undefined ? null : (
        <div className="git-ask">
          <RequestDetails project={project} of={of} />
        </div>
      )}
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

/** The request being written. */
function RequestBox({ project }: { readonly project: string }): ReactNode {
  const { request, doing, ended } = useIts(project);
  const title = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    // Its presses are at its end: in sight from the start, also in a low column.
    box.current?.scrollIntoView({ block: 'nearest' });
  }, []);
  if (request === undefined || request === 'loading') return null;
  const { by, base, bases, commits, body, host, tool, branch } = request;
  const close = (): void => change(project, { request: undefined, beside: undefined, ...(ended?.act === 'request' ? { ended: undefined } : {}) });
  const send = (): void => {
    if (request.title.trim() === '' && by === 'tool') return title.current?.focus();
    void openRequest(project).then((page) => (page === undefined ? undefined : bridge.openExternal(page)));
  };
  if (by === 'none' || commits === 0)
    return (
      <div className="git-ask" role="group" aria-label={t('合并请求')}>
        <p>{by === 'none' ? t('远端不是代码托管服务的地址，无法创建合并请求。') : t('{branch} 没有 {base} 之外的提交。', { branch, base })}</p>
        <div className="row">
          <button type="button" className="btn quiet small" onClick={close}>
            {t('关闭')}
          </button>
        </div>
      </div>
    );
  return (
    <>
      <div ref={box} className="git-ask request" role="group" aria-label={t('合并请求')}>
        <div className="row">
          <b>{t('合并请求')}</b>
          <span className="muted small">{t('{n} 个提交，合并到', { n: commits })}</span>
          <Choose small label={t('目标分支')} value={base} options={bases.map((name) => ({ value: name, name }))} onChange={(next) => changeRequest(project, { base: next })} />
        </div>
        <input ref={title} type="text" value={request.title} aria-label={t('标题')} placeholder={t('标题')} onChange={(event) => changeRequest(project, { title: event.target.value })} onKeyDown={keysIn(send)} />
        <textarea rows={3} value={body} aria-label={t('说明')} placeholder={t('说明')} onChange={(event) => changeRequest(project, { body: event.target.value })} onKeyDown={keysIn(send)} />
        <p className="muted small">{by === 'tool' ? t('将通过 {tool} 在 {host} 上创建。', { tool: tool ?? '', host: host ?? '' }) : t('本机没有已登录 {host} 的命令行工具：将在浏览器中打开预填的页面，需手动提交。', { host: host ?? '' })}</p>
        <div className="row">
          <button type="button" className="link" disabled={doing !== undefined} title={t('由后台模型根据分支上的提交和改动起草')} onClick={() => void draftRequest(project)}>
            {doing === 'draft' ? t('正在起草…') : t('起草说明')}
          </button>
          <span className="spacer" />
          <button type="button" className="btn quiet small" onClick={close}>
            {t('取消')}
          </button>
          {doing === 'request' ? (
            <Going project={project} words={t('正在创建…')} stops={false} />
          ) : (
            <button type="button" className="btn primary small" data-act="request-open" disabled={doing !== undefined || (by === 'tool' && request.title.trim() === '')} onClick={send}>
              {by === 'tool' ? t('创建合并请求') : t('在浏览器中继续')}
            </button>
          )}
        </div>
      </div>
      {ended?.act === 'request' ? <EndedAs project={project} ended={ended} /> : null}
    </>
  );
}
