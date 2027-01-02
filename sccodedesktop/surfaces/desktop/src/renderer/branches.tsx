/**
 * The project's branch in the title bar, and going from there to another one or a new one. What is not
 * committed goes along, as git does it; where it would be written over nothing is done, and the files are named.
 */

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from 'react';

import type { BranchView } from '@sccode/session/requests/changes';

import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { useLeaving } from './leaving.ts';
import { causeOf } from './problems.ts';
import { branchesOf, move } from './repository.ts';
import { openTool, setView } from './review.ts';
import { actions, BENCH, getState, useStore } from './store.ts';
import { stamp } from './when.ts';

type Row = { readonly kind: 'branch'; readonly branch: BranchView } | { readonly kind: 'new'; readonly name: string };
/** Why it could not be done: what is said, and the files it is about. */
interface Stopped {
  readonly to: string;
  readonly words: string;
  readonly paths?: readonly string[];
}

/** `beside`: what the branches open under where the branch itself is not shown, in a narrow window. `counted`: how much is not committed is said by what it stands in. */
export function BranchPlace({ project, git, counted = false, open, setOpen, beside }: { readonly project: string; readonly git: { readonly branch: string; readonly ahead: number; readonly changed: number }; readonly counted?: boolean; readonly open: boolean; readonly setOpen: (open: boolean) => void; readonly beside: RefObject<HTMLElement | null> }) {
  const button = useRef<HTMLButtonElement>(null);
  const shown = (): HTMLElement | null => (button.current?.getClientRects().length === 0 ? beside.current : button.current);
  const said = git.branch === 'HEAD' ? t('不在任何分支上') : git.branch;
  return (
    <>
      <button ref={button} type="button" className={`branch on-line${open ? ' on' : ''}`} data-act="branches" aria-haspopup="dialog" aria-expanded={open} title={git.ahead > 0 ? t('分支 {branch}，领先 {n} 个提交', { branch: said, n: git.ahead }) : t('分支 {branch}', { branch: said })} onClick={() => setOpen(!open)}>
        <Icon name="branch" />
        <code>{said}</code>
        {git.changed > 0 && !counted ? <i className="dirty">{t('{n} 处未提交', { n: git.changed })}</i> : null}
        <Icon name="down" />
      </button>
      {open ? <Branches key={project} project={project} changed={git.changed} under={shown} onClose={() => (setOpen(false), shown()?.focus({ preventScroll: true }))} /> : null}
    </>
  );
}

function Branches({ project, changed, under, onClose }: { readonly project: string; readonly changed: number; readonly under: () => HTMLElement | null; readonly onClose: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useLeaving(box);
  const [found, setFound] = useState<readonly BranchView[] | string | undefined>();
  const [query, setQuery] = useState('');
  const [at, setAt] = useState(0);
  const [going, setGoing] = useState<string | undefined>();
  const [stopped, setStopped] = useState<Stopped | undefined>();
  const busy = useStore((state) => Object.values(state.sessions).some((one) => one.running && one.project === project));

  useEffect(() => void branchesOf(project).then(setFound), [project]);
  const branches = typeof found === 'object' ? found : [];
  const words = query.trim();
  const rows = useMemo((): readonly Row[] => {
    const some = branches.filter((one) => one.name.toLowerCase().includes(words.toLowerCase()));
    return [...some.map((branch): Row => ({ kind: 'branch', branch })), ...(words === '' || branches.some((one) => one.name === words) ? [] : [{ kind: 'new', name: words } satisfies Row])];
  }, [branches, words]);

  useLayoutEffect(() => {
    const element = box.current;
    const from = under()?.getBoundingClientRect();
    if (element === null || from === undefined) return;
    element.showPopover();
    element.style.left = `${String(Math.max(8, Math.min(from.left, window.innerWidth - element.offsetWidth - 8)))}px`;
    element.style.top = `${String(from.bottom + 6)}px`;
    element.style.maxHeight = `${String(Math.min(420, window.innerHeight - from.bottom - 18))}px`;
    element.querySelector('input')?.focus({ preventScroll: true });
    const away = (): void => onClose();
    window.addEventListener('resize', away);
    return () => window.removeEventListener('resize', away);
  }, []);
  useLayoutEffect(() => {
    // In a block: scrolling may answer with a promise, which is no way to clean up.
    box.current?.querySelector('[data-at="true"]')?.scrollIntoView({ block: 'nearest' });
  }, [at, rows]);

  const go = async (row: Row | undefined): Promise<void> => {
    if (row === undefined || going !== undefined || busy) return;
    const name = row.kind === 'new' ? row.name : row.branch.name;
    if (row.kind === 'branch' && (row.branch.current === true || row.branch.elsewhere !== undefined)) return row.branch.current === true ? onClose() : undefined;
    setGoing(name);
    const did = await move(project, row.kind === 'new' ? { branch: name, create: true } : { branch: name, ...(row.branch.remote === undefined ? {} : { remote: row.branch.remote }) });
    setGoing(undefined);
    if (typeof did !== 'string' && did.ok) {
      onClose();
      return actions.done(row.kind === 'new' ? t('已新建并切换到') : t('已切换到'), { path: name });
    }
    if (typeof did === 'string') return setStopped({ to: name, words: causeOf(did) });
    if (did.why === 'programs') return;
    const why = did.why === 'in-the-way' ? t('未切换到 {branch}：以下文件有未提交的改动，切换会覆盖这些改动。', { branch: name }) : did.why === 'name' ? t('「{name}」不能用作分支名称。', { name }) : did.why === 'taken' ? t('分支 {branch} 已存在。', { branch: name }) : did.why === 'busy' ? t('此仓库中正在执行另一项操作') : did.why === 'running' ? t('会话正在运行，结束后可切换。') : did.said;
    setStopped({ to: name, words: why, ...(did.paths === undefined ? {} : { paths: did.paths }) });
  };
  const toCommit = (): void => {
    onClose();
    const { active } = getState();
    if (active === BENCH) return;
    setView(active, { scope: 'head' });
    openTool('changes');
  };
  const keys = (event: KeyboardEvent): void => {
    event.stopPropagation();
    event.nativeEvent.stopImmediatePropagation();
    if (event.nativeEvent.isComposing) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      return stopped === undefined ? onClose() : setStopped(undefined);
    }
    if (stopped !== undefined) return;
    const last = rows.length - 1;
    const to = { ArrowDown: at >= last ? 0 : at + 1, ArrowUp: at <= 0 ? last : at - 1, PageDown: Math.min(last, at + 8), PageUp: Math.max(0, at - 8) }[event.key];
    if (to !== undefined) setAt(to);
    else if (event.key === 'Enter') void go(rows[at]);
    else return;
    event.preventDefault();
  };
  const inFront = useStore((state) => state.active !== BENCH);

  return (
    <div ref={box} popover="auto" className="floating choices branch-menu" role="dialog" aria-label={t('分支')} tabIndex={-1} onKeyDown={keys} onToggle={(event) => event.newState === 'closed' && onClose()}>
      {stopped === undefined ? (
        <>
          <input
            className="search"
            type="text"
            role="combobox"
            aria-expanded="true"
            aria-controls="branch-list"
            aria-activedescendant={rows.length === 0 ? undefined : `branch-${String(at)}`}
            aria-label={t('查找分支，或输入新分支的名称')}
            placeholder={t('查找分支，或输入新分支的名称')}
            spellCheck={false}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setAt(0);
            }}
          />
          <div className="choice-list" role="listbox" id="branch-list" aria-label={t('分支')}>
            {rows.map((row, index) => {
              const own = { id: `branch-${String(index)}`, role: 'option' as const, 'data-at': index === at, onPointerMove: () => index !== at && setAt(index), onClick: () => void go(row) };
              if (row.kind === 'new')
                return (
                  <div key="new" {...own} aria-selected={false} className="choice new" data-value={row.name}>
                    <span className="ell">{t('新建分支 {name}', { name: row.name })}</span>
                    {going === row.name ? <span className="spin" aria-hidden="true" /> : <Icon name="plus" />}
                    <small className="ell">{t('从当前提交开始')}</small>
                  </div>
                );
              const { name, at: when, subject, current, remote, elsewhere } = row.branch;
              return (
                <div key={name} {...own} aria-selected={current === true} aria-disabled={elsewhere !== undefined} className="choice" data-value={name} title={subject}>
                  <span className="ell name">{name}</span>
                  {going === name ? <span className="spin" aria-hidden="true" /> : current === true ? <Icon name="check" /> : null}
                  <small className="ell">{elsewhere !== undefined ? t('已在 {folder} 中检出', { folder: elsewhere }) : `${stamp(when)} · ${remote === undefined ? subject : t('仅在 {remote} 上', { remote })}`}</small>
                </div>
              );
            })}
            {found === undefined ? <p className="find-none late">{t('加载中…')}</p> : typeof found === 'string' ? <p className="find-none">{causeOf(found)}</p> : rows.length === 0 ? <p className="find-none">{t('暂无分支')}</p> : null}
          </div>
          {busy ? <p className="branch-foot">{t('会话正在运行，结束后可切换。')}</p> : changed === 0 ? null : <p className="branch-foot">{t('{n} 处未提交的改动将带到目标分支；会被覆盖时不切换。', { n: changed })}</p>}
        </>
      ) : (
        <div className="branch-stopped" role="alert">
          <p>{stopped.words}</p>
          {stopped.paths === undefined ? null : (
            <ul>
              {stopped.paths.map((path) => (
                <li key={path}>{path}</li>
              ))}
            </ul>
          )}
          <div className="row">
            <button type="button" className="btn quiet small" autoFocus onClick={() => setStopped(undefined)}>
              {t('返回')}
            </button>
            {stopped.paths === undefined || !inFront ? null : (
              <button type="button" className="btn primary small" onClick={toCommit}>
                {t('先提交…')}
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
