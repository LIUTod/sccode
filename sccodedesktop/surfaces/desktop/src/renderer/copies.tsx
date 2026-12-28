/**
 * Copies of a project for sessions to work in (`session/copies.ts`), in the window: chosen on a new session's page, off
 * unless chosen; marked in the title bar; brought to the project, kept as a branch or taken away from the box that opens
 * there or from the list with the projects. What a copy has not is said before the first words.
 */

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';

import type { CopyAct, CopyDone, CopyFile, CopyView, OnlyHere } from '@sccode/session/requests/copies';

import { projectOf } from './belongs.ts';
import { bridge } from './bridge.ts';
import { failure } from './client.ts';
import { Empty, Segmented, Waiting } from './controls.tsx';
import type { At } from './floating.tsx';
import { nameOf } from './found.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { live } from './live.ts';
import { causeOf } from './problems.ts';
import { pressed } from './programs.tsx';
import { moved } from './repository.ts';
import { Part } from './sections.tsx';
import { carryOn } from './sessionacts.ts';
import { actions, BENCH, getState, useStore, type SessionState } from './store.ts';
import { dayAndTime } from './when.ts';

type Listed = CopyView & { readonly sessions: readonly string[]; readonly problem?: string };
interface Area {
  /** By the folder worked in. `null`: taken away. */
  readonly views: Readonly<Record<string, CopyView | null>>;
  readonly problems: Readonly<Record<string, string>>;
  readonly all?: readonly Listed[];
  /** What is being done, by the project or the copy it is done to. */
  readonly doing: Readonly<Record<string, 'make' | CopyAct['what']>>;
}
const area = live<Area>({ views: {}, problems: {}, doing: {} });
const without = <T,>(all: Readonly<Record<string, T>>, key: string): Readonly<Record<string, T>> => Object.fromEntries(Object.entries(all).filter(([one]) => one !== key));

async function look(project: string): Promise<void> {
  const answer = await actions.ask({ kind: 'copy', project });
  const problem = failure(answer);
  area.set((now) => ({
    ...(problem === undefined ? { views: { ...now.views, [project]: 'copy' in answer && answer.copy?.there === true ? answer.copy : null } } : {}),
    problems: problem === undefined ? without(now.problems, project) : { ...now.problems, [project]: problem },
  }));
}
async function lookAll(): Promise<void> {
  const answer = await actions.ask({ kind: 'copies' });
  if ('copies' in answer) area.set((now) => ({ all: answer.copies, views: { ...now.views, ...Object.fromEntries(answer.copies.map((one) => [one.project, one.there ? one : null])) } }));
}
async function act(project: string, what: CopyAct): Promise<CopyDone | string> {
  area.set((now) => ({ doing: { ...now.doing, [project]: what.what } }));
  try {
    const answer = await pressed({ kind: 'copy-do', project, act: what });
    if (!('copyDid' in answer)) return failure(answer) ?? '';
    if (answer.copyDid.ok) {
      moved(project);
      const of = area.get().views[project]?.of;
      if (of !== undefined) moved(of);
      await look(project);
      // Closed with its copy: read again as a record, so that words sent there are answered with why.
      if (what.what === 'remove') for (const id of getState().tabs) if (getState().sessions[id]?.project === project) void actions.ask({ kind: 'open', session: id });
      if (area.get().all !== undefined) void lookAll();
    }
    return answer.copyDid;
  } finally {
    area.set((now) => ({ doing: without(now.doing, project) }));
  }
}
const whyNot = (did: CopyDone | string, name = ''): string => {
  if (typeof did === 'string') return causeOf(did);
  switch (did.why) {
    case 'repository':
      return t('此文件夹不是 git 仓库，无法创建副本。');
    case 'commit':
      return t('仓库中暂无提交，无法创建副本。');
    case 'gone':
      return t('副本已不存在。');
    case 'nothing':
      return t('副本中暂无改动。');
    case 'conflicts':
      return t('以下文件在项目中另有改动，无法合并，未带回任何文件。可先存为分支，再在项目中合并。');
    case 'name':
      return t('「{name}」不能用作分支名称。', { name });
    case 'taken':
      return t('分支 {branch} 已存在。', { branch: name });
    case 'running':
      return t('会话正在运行，结束后可操作。');
    case 'held':
      return t('其他程序正在使用副本中的文件，未移除。');
    case 'busy':
      return t('此仓库中正在执行另一项操作');
    default:
      return did.said ?? '';
  }
};

/** A new session in a copy of this project: in a tab of its own, or in place of one in which nothing was said. */
export async function beginInCopy(project: string, instead?: string): Promise<void> {
  if (area.get().doing[project] !== undefined) return;
  area.set((now) => ({ doing: { ...now.doing, [project]: 'make' } }));
  try {
    const answer = await pressed({ kind: 'copy-make', project });
    const made = 'copyDid' in answer ? answer.copyDid : undefined;
    if (made?.why === 'programs') return;
    if (made?.project === undefined) return actions.fail(t('未能创建副本'), made === undefined ? failure(answer) : whyNot(made));
    await look(made.project);
    if (instead === undefined || !getState().tabs.includes(instead)) await actions.newSession(made.project);
    else await actions.startOver(instead, made.project);
  } finally {
    area.set((now) => ({ doing: without(now.doing, project) }));
  }
}
/** Back to the project itself, or to another one, before anything was said; the copy goes, unless something was put in it meanwhile. */
async function leaveCopy(session: SessionState, to = projectOf(session)): Promise<void> {
  if ((await actions.startOver(session.id, to)) !== undefined) await act(session.project, { what: 'remove' });
}
/** Another project for a session nothing was said in. */
export async function workIn(id: string, project: string): Promise<void> {
  const session = getState().sessions[id];
  if (session?.copy !== undefined) await leaveCopy(session, project);
  else await actions.startOver(id, project);
}
/** The conversation goes on in the project, its copy having been taken away. */
async function goOn(session: SessionState): Promise<void> {
  const last = session.lines.findLast((line) => line.kind === 'turn-start');
  if (last?.kind === 'turn-start') await carryOn(session.id, last.n);
  else await actions.startOver(session.id, projectOf(session));
}

/** What a copy began without: said, so nobody looks for it. */
function lacking(copy: { readonly left?: readonly string[] | undefined; readonly more?: number | undefined; readonly waiting?: number | undefined }): string[] {
  const { left = [], more = 0, waiting = 0 } = copy;
  return [
    ...(left.length === 0 ? [] : [more === 0 ? t('不包含 git 忽略的内容：{names}', { names: left.join(t('、')) }) : t('不包含 git 忽略的内容：{names} 等 {n} 项', { names: left.join(t('、')), n: left.length + more })]),
    ...(waiting === 0 ? [] : [t('不包含创建时项目中未提交的 {n} 个文件', { n: waiting })]),
  ];
}

/** What stayed in the copy as the rest was brought over. */
const notBrought = ({ paths, more = 0, unsure }: OnlyHere): string[] => [
  ...(paths.length === 0 ? [] : [more === 0 ? t('未带回 git 忽略的内容：{names}', { names: paths.join(t('、')) }) : t('未带回 git 忽略的内容：{names} 等 {n} 项', { names: paths.join(t('、')), n: paths.length + more })]),
  ...(unsure === true ? [t('git 忽略的内容未能完整核对。')] : []),
];

/** On a new session's page: where it writes, the project's folder or a copy of its own, which only a repository has. */
export function CopyChoice({ id, repository }: { readonly id: string; readonly repository: boolean }) {
  const session = useStore((state) => state.sessions[id]);
  const project = session === undefined ? '' : projectOf(session);
  const doing = area.use((now) => now.doing[project] ?? (session === undefined ? undefined : now.doing[session.project]));
  if (session === undefined || session.member !== undefined) return null;
  const { copy } = session;
  const change = (on: boolean): void => {
    if (doing === undefined) void (on ? beginInCopy(project, id) : leaveCopy(session));
  };
  return (
    <div className="copy-choice" data-on={copy !== undefined} aria-busy={doing !== undefined} title={copy === undefined ? t('独立副本：在单独的文件夹和分支中修改，不影响项目文件；完成后可带回项目。') : undefined}>
      {!repository && copy === undefined ? null : (
        <Segmented
          label={t('修改位置')}
          options={[
            { value: 'project', name: t('项目文件夹') },
            { value: 'copy', name: t('独立副本|one') },
          ]}
          value={(copy !== undefined) !== (doing !== undefined) ? 'copy' : 'project'}
          onChange={(to) => change(to === 'copy')}
        />
      )}
      {doing === 'make' ? (
        <div className="copy-said">
          <div>
            <p>
              <span className="spin" aria-hidden="true" />
              {t('正在创建副本…')}
            </p>
          </div>
        </div>
      ) : copy === undefined ? null : (
        <div className="copy-said">
          <div>
            <p>{t('从最近一次提交开始，位于分支 {branch}。', { branch: copy.branch })}</p>
            {lacking(copy).map((line) => (
              <p key={line}>{line}</p>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** In the title bar, after the project: this session works in a copy of it. */
export function CopyMark({ id }: { readonly id: string }) {
  const copy = useStore((state) => state.sessions[id]?.copy);
  const project = useStore((state) => state.sessions[id]?.project ?? '');
  const [at, setAt] = useState<Element | undefined>();
  if (copy === undefined) return null;
  return (
    <>
      <button type="button" className={`copy-mark on-line${at === undefined ? '' : ' on'}`} data-act="copy" aria-haspopup="dialog" aria-expanded={at !== undefined} title={t('此会话在项目的独立副本中工作')} onClick={(event) => setAt(at === undefined ? event.currentTarget : undefined)}>
        <span>
          <small>{t('副本')}</small>
        </span>
      </button>
      {at === undefined ? null : <CopyBox project={project} at={at} onClose={() => setAt(undefined)} />}
    </>
  );
}

/** Over the input of a session whose copy was taken away: the way on. */
export function CopyLine({ session: id }: { readonly session: string }) {
  // Not the session itself: that is another object with every word that streams in.
  const folder = useStore((state) => ((session) => (session?.copy === undefined || session.member !== undefined ? undefined : session.project))(state.sessions[id]));
  const gone = area.use((now) => folder !== undefined && now.views[folder] === null);
  useEffect(() => {
    if (folder !== undefined) void look(folder);
  }, [folder, id]);
  const [going, setGoing] = useState(false);
  if (!gone) return null;
  const go = (): void => {
    const session = getState().sessions[id];
    if (session === undefined) return;
    setGoing(true);
    void goOn(session).finally(() => setGoing(false));
  };
  return (
    <button type="button" className="alongside on-line copy-gone" disabled={going} onClick={go}>
      <span className="slot">{going ? <span className="spin" aria-hidden="true" /> : <Icon name="branch" />}</span>
      <span className="ell">{t('副本已移除，此会话保留为记录。在项目中继续')}</span>
      <Icon name="right" />
    </button>
  );
}

const HOW: Readonly<Record<CopyFile['how'], () => string>> = { new: () => t('新增'), changed: () => t('修改|file'), deleted: () => t('删除|file'), merged: () => t('修改|file') };
/** `only`: what git ignores and only the copy has. `work`: changes of it are not in the project. */
type Page = { readonly is: 'view'; readonly only?: OnlyHere | undefined } | { readonly is: 'branch' } | { readonly is: 'remove'; readonly work: boolean; readonly only?: OnlyHere | undefined } | { readonly is: 'stopped'; readonly words: string; readonly paths?: readonly string[] };

/** What a copy holds, and what can be done with it. */
function CopyBox({ project, at, sessions = [], onClose }: { readonly project: string; readonly at: At; readonly sessions?: readonly string[]; readonly onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  const view = area.use((now) => now.views[project]);
  const problem = area.use((now) => now.problems[project]);
  const doing = area.use((now) => now.doing[project]);
  const busy = useStore((state) => Object.values(state.sessions).some((one) => one.running && one.project === project));
  const title = useStore((state) => state.summaries.find((one) => one.project === project)?.title ?? '');
  const active = useStore((state) => state.active);
  const [page, setPage] = useState<Page>({ is: 'view' });
  useEffect(() => void look(project), [project, busy]);
  useLayoutEffect(() => {
    box.current?.showPopover();
    const away = (): void => onClose();
    window.addEventListener('resize', away);
    return () => {
      window.removeEventListener('resize', away);
      if (at instanceof HTMLElement && at.isConnected && (document.activeElement === document.body || document.activeElement === null)) at.focus({ preventScroll: true });
    };
  }, []);
  // Placed again as what is in it changes: under what opened it, or over it where there is more room.
  useLayoutEffect(() => {
    const element = box.current;
    if (element === null) return;
    const from = at instanceof Element ? at.getBoundingClientRect() : new DOMRect(at.x, at.y, 0, 0);
    const [under, over] = [window.innerHeight - from.bottom - 14, from.top - 14];
    const below = under >= Math.min(element.scrollHeight, 420) || under >= over;
    element.style.maxHeight = `${String(Math.min(460, below ? under : over))}px`;
    element.style.left = `${String(Math.max(8, Math.min(from.left, window.innerWidth - element.offsetWidth - 8)))}px`;
    element.style.top = `${String(below ? from.bottom + 6 : from.top - 6 - element.offsetHeight)}px`;
  });
  // The focus stays in it from page to page.
  useLayoutEffect(() => {
    const element = box.current;
    if (element !== null && !(element.contains(document.activeElement) && document.activeElement !== element)) (element.querySelector<HTMLElement>('[data-first]') ?? element).focus({ preventScroll: true });
  }, [page.is, view === undefined]);

  const does = async (what: CopyAct): Promise<void> => {
    const did = await act(project, what);
    const name = what.what === 'branch' ? what.name : '';
    if (typeof did !== 'string' && did.why === 'programs') return;
    if (typeof did === 'string' || !did.ok) return typeof did !== 'string' && did.why === 'work' ? setPage({ is: 'remove', work: did.files !== undefined || did.only === undefined, only: did.only }) : setPage({ is: 'stopped', words: whyNot(did, name), ...(typeof did === 'string' || did.paths === undefined ? {} : { paths: did.paths }) });
    if (what.what === 'bring') actions.done(did.files === undefined || did.files.length === 0 ? t('项目中已有副本的全部改动') : t('已带回 {n} 个文件，尚未提交', { n: did.files.length }));
    else if (what.what === 'branch') actions.done(t('已存为分支'), { path: name });
    else {
      onClose();
      return actions.done(did.branch === undefined ? t('副本已移除') : t('副本已移除，其中的提交保留在分支'), did.branch === undefined ? undefined : { path: did.branch });
    }
    setPage({ is: 'view', only: did.only });
  };
  const held = view === undefined || view === null ? 0 : view.count + view.commits;
  const last = sessions.find((one) => one !== active);
  const shell = (children: ReactNode): ReactNode => (
    <div
      ref={box}
      popover="auto"
      className="floating copy-box"
      role="dialog"
      aria-label={t('独立副本')}
      tabIndex={-1}
      onToggle={(event) => event.newState === 'closed' && onClose()}
      onKeyDown={(event) => {
        event.stopPropagation();
        event.nativeEvent.stopImmediatePropagation();
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return;
        event.preventDefault();
        if (page.is === 'view') onClose();
        else setPage({ is: 'view' });
      }}
    >
      {children}
    </div>
  );
  const back = (
    <button type="button" className="btn quiet small" data-act="back" {...(page.is === 'branch' ? {} : { 'data-first': true })} onClick={() => setPage({ is: 'view' })}>
      {page.is === 'stopped' ? t('返回') : t('取消')}
    </button>
  );

  if (view === undefined || view === null) return shell(problem !== undefined ? <p role="alert">{t('无法读取副本：{error}', { error: causeOf(problem) })}</p> : view === null ? <p>{t('副本已不存在。')}</p> : <Waiting />);
  if (page.is === 'stopped')
    return shell(
      <div className="copy-page" role="alert">
        <p>{page.words}</p>
        {page.paths === undefined ? null : (
          <ul className="copy-files">
            {page.paths.map((path) => (
              <li key={path}>
                <span>{path}</span>
              </li>
            ))}
          </ul>
        )}
        <div className="row">{back}</div>
      </div>,
    );
  if (page.is === 'remove')
    return shell(
      <div className="copy-page">
        <b>{t('移除此副本？')}</b>
        {page.work ? <p>{t('副本中的改动尚未带回项目，未提交的部分移除后无法恢复。')}</p> : null}
        {page.only === undefined ? null : (
          <>
            {page.only.paths.length === 0 ? null : (
              <>
                <p>{t('以下内容被 git 忽略，仅存在于副本中，移除后无法恢复：')}</p>
                <ul className="copy-files" data-only>
                  {page.only.paths.map((path) => (
                    <li key={path}>
                      <span title={path}>{path}</span>
                    </li>
                  ))}
                  {page.only.more === undefined ? null : <li className="rest">{t('另有 {n} 项', { n: page.only.more })}</li>}
                </ul>
              </>
            )}
            {page.only.unsure === true ? <p className="copy-note">{t('git 忽略的内容未能完整核对。')}</p> : null}
          </>
        )}
        {!page.work || view.commits === 0 ? null : <p>{t('已有的 {n} 个提交保留在分支 {branch} 上。', { n: view.commits, branch: view.branch })}</p>}
        <div className="row">
          {back}
          <button type="button" className="btn quiet small danger" data-act="copy-remove-yes" disabled={doing !== undefined} onClick={() => void does({ what: 'remove', force: true })}>
            {doing === 'remove' ? <span className="spin" aria-hidden="true" /> : null}
            {t('移除')}
          </button>
        </div>
      </div>,
    );
  if (page.is === 'branch') return shell(<BranchForm commit={view.uncommitted === true} title={title} busy={doing !== undefined} back={back} onSave={(name, message) => void does({ what: 'branch', name, message })} />);
  return shell(
    <div className="copy-page">
      <div className="copy-head">
        <b className="ell" title={view.of}>
          {t('{name} 的副本', { name: nameOf(view.of) })}
        </b>
        <span className="ell mono" title={view.branch}>
          {view.branch}
        </span>
      </div>
      <p>
        {held === 0
          ? t('暂无改动。')
          : [t('{n} 个文件有改动', { n: view.count }), ...(view.commits === 0 ? [] : [t('{n} 个提交', { n: view.commits })]), ...(view.kept === true ? [t('已存为分支')] : []), ...(view.brought === true ? [t('已带回项目')] : [])].join(' · ')}
      </p>
      {view.files.length === 0 ? null : (
        <ul className="copy-files" tabIndex={0} aria-label={t('改动的文件')}>
          {view.files.map((file) => (
            <li key={file.path}>
              <span title={file.path}>{file.path}</span>
              <small>{HOW[file.how]()}</small>
            </li>
          ))}
          {view.count > view.files.length ? <li className="rest">{t('另有 {n} 个文件', { n: view.count - view.files.length })}</li> : null}
        </ul>
      )}
      {[...(page.only === undefined ? [] : notBrought(page.only)), ...lacking(view)].map((line) => (
        <p key={line} className="copy-note">
          {line}
        </p>
      ))}
      {busy ? <p className="copy-note">{t('会话正在运行，结束后可操作。')}</p> : null}
      <div className="row">
        {last === undefined ? null : (
          <button type="button" className="btn quiet small" data-act="copy-open" onClick={() => (onClose(), actions.closePanel(), void actions.open(last))}>
            {t('打开会话')}
          </button>
        )}
        <span className="spacer" />
        <button type="button" className="btn quiet small danger" data-act="copy-remove" disabled={busy || doing !== undefined} onClick={() => void does({ what: 'remove' })}>
          {doing === 'remove' ? <span className="spin" aria-hidden="true" /> : null}
          {t('移除副本')}
        </button>
        <button type="button" className="btn quiet small" data-act="copy-branch" disabled={busy || doing !== undefined || held === 0 || view.kept === true} onClick={() => setPage({ is: 'branch' })}>
          {t('存为分支…')}
        </button>
        <button type="button" className="btn primary small" data-act="copy-bring" data-first disabled={busy || doing !== undefined || view.count === 0 || view.brought === true} onClick={() => void does({ what: 'bring' })}>
          {doing === 'bring' ? <span className="spin" aria-hidden="true" /> : null}
          {t('带回项目')}
        </button>
      </div>
    </div>,
  );
}

function BranchForm({ commit, title, busy, back, onSave }: { /** Something in it is not committed. */ readonly commit: boolean; readonly title: string; readonly busy: boolean; readonly back: ReactNode; readonly onSave: (name: string, message: string) => void }) {
  const [name, setName] = useState('');
  const [message, setMessage] = useState(title);
  const ready = name.trim() !== '' && (!commit || message.trim() !== '') && !busy;
  const save = (event: FormEvent): void => {
    event.preventDefault();
    if (ready) onSave(name.trim(), message.trim());
  };
  return (
    <form className="copy-page" onSubmit={save}>
      <b>{t('存为分支')}</b>
      <label className="field">
        {t('分支名称')}
        <input type="text" data-first data-field="branch" spellCheck={false} autoCapitalize="off" value={name} onChange={(event) => setName(event.target.value)} />
      </label>
      {commit ? (
        <label className="field">
          {t('提交说明')}
          <input type="text" data-field="message" value={message} onChange={(event) => setMessage(event.target.value)} />
        </label>
      ) : null}
      <p>{commit ? t('未提交的改动以此说明提交到该分支，项目不受影响。') : t('项目不受影响。')}</p>
      <div className="row">
        {back}
        <button type="submit" className="btn primary small" data-act="copy-branch-yes" disabled={!ready}>
          {busy ? <span className="spin" aria-hidden="true" /> : null}
          {t('保存')}
        </button>
      </div>
    </form>
  );
}

/** With the projects: every copy there is. */
export function CopyList() {
  const all = area.use((now) => now.all);
  const [open, setOpen] = useState<{ readonly project: string; readonly at: Element } | undefined>();
  useEffect(() => void lookAll(), []);
  if (all === undefined || all.length === 0) return null;
  const chosen = all.find((one) => one.project === open?.project);
  return (
    <Part name={t('独立副本')} count={all.length}>
      <ul className="projects copies" aria-label={t('独立副本')}>
        {all.map((one) => (
          <li key={one.project}>
            <div className={`project-row${open?.project === one.project ? ' hot' : ''}`} data-copy={one.project}>
              <span className="slot">
                <Icon name="branch" />
              </span>
              <button type="button" className="proj-name" aria-haspopup="dialog" title={`${one.of}\n${one.branch}`} onClick={(event) => setOpen({ project: one.project, at: event.currentTarget })}>
                <b>{nameOf(one.of)}</b>
                <span className="path">
                  <bdi>{one.branch}</bdi>
                </span>
              </button>
              <span className="end">
                <span className="time">
                  {one.problem !== undefined ? t('无法读取') : !one.there ? t('文件夹不存在') : one.count + one.commits === 0 ? t('暂无改动') : one.brought === true ? t('已带回项目') : one.kept === true ? t('已存为分支') : t('{n} 个文件未带回', { n: one.count })}
                  <small>{dayAndTime(one.made)}</small>
                </span>
              </span>
            </div>
          </li>
        ))}
      </ul>
      {open === undefined || chosen === undefined ? null : <CopyBox key={open.project} project={open.project} at={open.at} sessions={chosen.sessions} onClose={() => setOpen((now) => (now === open ? undefined : now))} />}
    </Part>
  );
}
