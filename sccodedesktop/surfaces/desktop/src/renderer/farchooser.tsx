/**
 * The window that chooses a folder on a server (`farchoose.ts`). At the left the servers and where to begin on the one
 * chosen, at the right the folder that is open, with its path to type; a press on a folder opens it, and what stands at
 * the foot is the one that is taken. What cannot be opened says why, and leaves the last one open.
 */

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';

import { beginThere, begun, choosing, goesTo, lookThere, notWords, startName, takeThere, type FarFolder, type FarNot } from './farchoose.ts';
import { Floating } from './floating.tsx';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { LongList } from './longlist.tsx';
import { MidPath } from './midpath.tsx';
import { toggleSmallWindow } from './panels.tsx';
import { DOT, loadServers, lookOf, servers } from './servers.ts';
import { getState } from './store.ts';

const ROW = 32;
const rowHeight = (): number => ROW;
/** A folder that comes sooner than this takes the place of the last without a sign in between. */
const SOON_MS = 250;

export function FarChooser() {
  const now = choosing.use((state) => state.now);
  if (now === undefined) return null;
  const at = now.at ?? { x: Math.max(8, (window.innerWidth - 600) / 2), y: Math.max(48, (window.innerHeight - 440) / 2) };
  return (
    <Floating key={now.server ?? ''} at={at} role="dialog" className="far-choose" label={t('选择服务器上的文件夹')} first=".fc-path input, .fc-none .btn" onClose={() => now.done()}>
      <Choose first={now.server} done={now.done} />
    </Floating>
  );
}

function Choose({ first, done }: { readonly first: string | undefined; readonly done: (project?: string) => void }) {
  const { list } = servers.use((state) => state);
  const [name, setName] = useState(first);
  const one = list.find((its) => its.name === name) ?? list[0];
  useEffect(() => void loadServers(), []);
  const toServers = (server?: string): void => {
    done();
    servers.set(server === undefined ? { adding: true, notAdded: undefined } : { open: server, adding: false });
    const { active, panels } = getState();
    if (panels[active]?.tool !== 'servers') toggleSmallWindow('servers');
  };
  if (one === undefined)
    return (
      <div className="fc-none">
        <p>{t('暂无服务器。')}</p>
        <small>{t('通过 SSH 连接，在服务器上的文件夹中开发。')}</small>
        <button type="button" className="btn primary" data-act="add-server" onClick={() => toServers()}>
          {t('添加服务器')}
        </button>
      </div>
    );
  return <There key={one.name} server={one.name} done={done} toServers={toServers} pick={setName} />;
}

function There({ server, done, toServers, pick }: { readonly server: string; readonly done: (project?: string) => void; readonly toServers: (server?: string) => void; readonly pick: (server: string) => void }) {
  const { list } = servers.use((state) => state);
  const one = list.find(({ name }) => name === server)!;
  const [folder, setFolder] = useState<FarFolder | undefined>();
  const [not, setNot] = useState<FarNot | undefined>();
  const [typed, type] = useState<string | undefined>();
  const [making, setMaking] = useState<string | undefined>();
  /** `late`: it takes long enough to be said. */
  const [busy, setBusy] = useState<'open' | 'late' | 'take' | undefined>();
  const [at, setAt] = useState(0);
  const last = useRef(0);
  const box = useRef<HTMLDivElement>(null);

  /** Without a path: where it begins. */
  const go = async (path?: string, make?: string, from?: string): Promise<void> => {
    const mine = (last.current += 1);
    setBusy('open');
    const timer = setTimeout(() => last.current === mine && setBusy('late'), SOON_MS);
    const its = await (path === undefined ? beginThere(server) : lookThere(server, path, make));
    clearTimeout(timer);
    if (last.current !== mine) return;
    setBusy(undefined);
    if ('not' in its) return setNot(its.not);
    setNot(undefined);
    setFolder(its.folder);
    type(undefined);
    setMaking(undefined);
    // Out of a folder, the keys stand on it.
    const came = from === undefined ? -1 : its.folder.folders.findIndex((other) => other.name === from);
    setAt(Math.max(0, came));
  };
  useEffect(() => {
    void go();
    return () => void (last.current += 1);
  }, []);
  const take = async (): Promise<void> => {
    if (folder === undefined || busy !== undefined) return;
    const mine = (last.current += 1);
    setBusy('take');
    const its = await takeThere(server, folder);
    if (last.current !== mine) return;
    setBusy(undefined);
    if ('project' in its) done(its.project);
    else setNot(its.not);
  };
  const up = (): void => {
    if (folder?.up !== undefined) void go(folder.up, undefined, folder.path.slice(folder.path.lastIndexOf('/') + 1));
  };
  const into = (name: string): void => void go(`${folder!.path === '/' ? '' : folder!.path}/${name}`);
  const toList = (event: KeyboardEvent): void => {
    if (event.key !== 'ArrowDown') return;
    event.preventDefault();
    box.current?.querySelector<HTMLElement>('.fc-row[tabindex="0"]')?.focus();
  };

  const asks = one.asks !== undefined;
  // Where nothing was opened yet, all of its room says why.
  const away = folder === undefined && (asks || not !== undefined);
  const home = folder?.starts[0];
  // Where the path led nowhere, all of them are in sight again.
  const rows = useMemo(() => (folder === undefined ? [] : begun(folder, not === undefined ? typed : undefined)), [folder, typed, not]);
  // The root is no project: what is done in one without asking would hold for the whole server.
  const able = folder !== undefined && folder.path !== '/';
  const inside = folder?.repository !== undefined && folder.repository !== folder.path;
  return (
    <div className="fc" ref={box} aria-busy={busy !== undefined}>
      <nav className="fc-side">
        <h5>{t('服务器')}</h5>
        <ul>
          {list.map((its) => (
            <li key={its.name}>
              <button type="button" data-server={its.name} aria-current={its.name === server} title={its.address} onClick={() => its.name !== server && pick(its.name)}>
                <i className={`dot ${DOT[lookOf(its)]}`} aria-hidden="true" />
                <span className="ell">{its.name}</span>
              </button>
            </li>
          ))}
          <li>
            <button type="button" className="add" data-act="add-server" onClick={() => toServers()}>
              <Icon name="plus" />
              <span>{t('添加服务器')}</span>
            </button>
          </li>
        </ul>
        {folder === undefined ? null : (
          <>
            <h5>{t('常用位置')}</h5>
            <ul>
              {folder.starts.map((path) => (
                <li key={path}>
                  <button type="button" data-start={path} aria-current={path === folder.path} title={path} onClick={() => void go(path)}>
                    <Icon name="folder" />
                    <span className="ell">{startName(path, home)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </nav>
      <div className="fc-main">
        <form
          className="fc-path"
          onSubmit={(event) => {
            event.preventDefault();
            void go(typed === undefined ? folder?.path : goesTo(folder, typed));
          }}
        >
          <button type="button" className="icon" data-act="up" disabled={folder?.up === undefined} aria-label={t('上一级')} title={t('上一级')} onClick={up}>
            <Icon name="up" />
          </button>
          <input type="text" spellCheck={false} autoComplete="off" aria-label={t('服务器上的路径')} placeholder={t('服务器上的路径')} value={typed ?? folder?.path ?? ''} onChange={(event) => (type(event.target.value), setAt(0), setNot(undefined))} onKeyDown={toList} />
          <button type="button" className="icon" data-act="new-folder" disabled={folder === undefined} aria-pressed={making !== undefined} aria-label={t('新建文件夹')} title={t('新建文件夹')} onClick={() => setMaking(making === undefined ? '' : undefined)}>
            <Icon name="plus" />
          </button>
        </form>
        {making === undefined ? null : (
          <form
            className="fc-new"
            onSubmit={(event) => {
              event.preventDefault();
              void go(folder!.path, making);
            }}
          >
            <Icon name="folder" />
            <input type="text" autoFocus spellCheck={false} aria-label={t('新文件夹的名称')} placeholder={t('新文件夹的名称')} value={making} onChange={(event) => setMaking(event.target.value)} />
            <button type="submit" className="btn quiet small" disabled={making.trim() === '' || busy !== undefined}>
              {t('创建')}
            </button>
          </form>
        )}
        {not === undefined || away ? null : (
          <p className="fc-not" role="alert">
            {notWords(not)}
          </p>
        )}
        {away ? (
          <div className="fc-away" role="alert">
            <p>{asks ? t('{name} 需要登录信息。', { name: server }) : notWords(not!)}</p>
            <button type="button" className="btn quiet small" data-act={asks ? 'sign-in' : 'again'} onClick={() => (asks ? toServers(server) : void go(typed))}>
              {asks ? t('前往登录') : t('重试')}
            </button>
          </div>
        ) : folder === undefined ? (
          <p className="fc-away muted">{busy === 'late' ? t('正在连接 {name}…', { name: server }) : ''}</p>
        ) : rows.length === 0 && folder.folders.length > 0 ? (
          <p className="fc-away muted">{t('没有匹配的文件夹。')}</p>
        ) : folder.folders.length === 0 ? (
          <p className="fc-away muted">{folder.files === 0 ? t('空文件夹') : t('没有子文件夹，有 {n} 个文件。', { n: folder.files })}</p>
        ) : (
          <LongList
            className={`fc-list${busy === 'late' ? ' late' : ''}`}
            items={rows}
            keyOf={(row) => row.name}
            height={rowHeight}
            label={folder.path}
            at={at}
            onAt={setAt}
            onKey={(event, row) => {
              if (event.key === 'ArrowRight') (event.preventDefault(), into(row.name));
              else if (event.key === 'ArrowLeft' || event.key === 'Backspace') (event.preventDefault(), up());
            }}
            row={(row, props) => (
              <button type="button" {...props} className="fc-row" data-folder={row.name} onClick={() => into(row.name)}>
                <Icon name="folder" />
                <span className="ell">{row.name}</span>
                {row.repository === undefined ? null : (
                  <small title={t('Git 仓库')}>
                    <Icon name="branch" />
                  </small>
                )}
                <Icon name="right" className="chev" />
              </button>
            )}
          />
        )}
        {folder?.cut === true ? <p className="fc-cut">{t('仅列出前 {n} 个文件夹，可输入完整路径。', { n: folder.folders.length })}</p> : null}
        <div className="fc-foot">
          <span className="fc-taken">
            {folder === undefined ? null : (
              <>
                <MidPath className="fc-at" path={`${server}:${folder.path}`} />
                <small className="ell">{!able ? t('根目录不能作为项目') : inside ? t('位于 Git 仓库 {path} 中', { path: folder.repository! }) : folder.repository === undefined ? '' : t('Git 仓库')}</small>
              </>
            )}
          </span>
          <button type="button" className="btn quiet" onClick={() => done()}>
            {t('取消')}
          </button>
          <button type="button" className="btn primary" data-act="take" disabled={!able || busy !== undefined} onClick={() => void take()}>
            {t('使用此文件夹')}
          </button>
        </div>
      </div>
    </div>
  );
}
