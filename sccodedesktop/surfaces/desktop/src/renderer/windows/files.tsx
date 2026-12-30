/**
 * Files: the project's, as a tree and to read; and those the session's steps kept. In a small
 * window the tree, and a file in its place; where there is room, one beside the other. The file itself: `onefile.tsx`.
 */

import { useDeferredValue, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';

import { bridge } from '../bridge.ts';
import { Empty, Segmented, Waiting } from '../controls.tsx';
import { sizeOf } from '../filechange.tsx';
import { useUnsaved } from '../filedrafts.ts';
import { t } from '../i18n.ts';
import { Icon } from '../icons.tsx';
import { useKept } from '../kept.ts';
import { keptIn, shortName, type KeptFile } from '../keptfiles.ts';
import { LongList, type RowProps } from '../longlist.tsx';
import { filesFor, type Known } from '../mention.ts';
import { useSource, Viewer } from '../pictures.tsx';
import { causeOf } from '../problems.ts';
import { askNames, fileKey, namesIn, openKey, partKey, readAgain, useFolders, useUnreadWhy } from '../projectfiles.ts';
import { above, marksOf, rowsOf, type Mark, type Row } from '../projecttree.ts';
import { nameIn, useWhole, useWidth } from '../review.ts';
import { FindField } from '../sections.tsx';
import { transcriptOf } from '../steady.ts';
import { actions, useStore, type SessionState } from '../store.ts';
import { OneFile } from './onefile.tsx';

/** From this width a file stands beside the tree. */
const WIDE = 640;
const rowHeight = (): number => 28;
type Part = 'project' | 'kept';

/** Which part is shown: the project's, where there is one. */
function usePart(session: string, project: string): readonly [Part, (part: Part) => void] {
  const [part, setPart] = useKept<Part>(partKey(session), 'project');
  return [project === '' ? 'kept' : part, setPart];
}

/** In the window's head, beside its name. */
export function FilesHead({ session }: { readonly session: string }) {
  const project = useStore((state) => state.sessions[session]?.project ?? '');
  const [part, setPart] = usePart(session, project);
  if (project === '') return null;
  return (
    <Segmented<Part>
      label={t('文件分类')}
      options={[
        { value: 'project', name: t('项目') },
        { value: 'kept', name: t('生成的') },
      ]}
      value={part}
      onChange={setPart}
    />
  );
}

export function Files({ session }: { readonly session: SessionState }) {
  const [part] = usePart(session.id, session.project);
  return part === 'project' ? <ProjectFiles key={session.id} session={session} /> : <KeptFiles session={session} />;
}

// ---------- the project's

const NO_FOLDERS: ReadonlySet<string> = new Set();
const said = (mark: Mark): string => (mark === 'new' ? t('本会话新建') : mark === 'in' ? t('包含本会话修改过的文件') : t('本会话修改过'));
/** At the end of its row, in the words the changes are listed with. */
const short = (mark: Mark): string => (mark === 'new' ? t('新文件') : mark === 'in' ? t('有改动|folder') : t('已修改|file'));

function ProjectFiles({ session }: { readonly session: SessionState }) {
  const { id, project } = session;
  const [box, width] = useWidth();
  const wide = width >= WIDE;
  const name = useMemo(() => nameIn(session), [id, project]);
  const whole = useWhole(session);
  const marks = useMemo(() => marksOf(whole.value?.files ?? [], name), [whole.value, name]);
  const [open, setOpen] = useKept<ReadonlySet<string>>(openKey(project), NO_FOLDERS);
  const [picked, setPicked] = useKept<string | undefined>(fileKey(id), undefined);
  const known = useFolders(session, open);
  const unsavedPaths = useUnsaved(project);
  const unsaved = useMemo(() => new Set(unsavedPaths.split('\n').flatMap((path) => (path === '' ? [] : [path, ...above(path)]))), [unsavedPaths]);
  const [query, setQuery] = useState('');
  const wanted = useDeferredValue(query.trim());
  const [asked, setAsked] = useState<Known | undefined>();
  const index = asked ?? namesIn(project);
  const finding = wanted !== '';
  useEffect(() => {
    if (!finding) return;
    let live = true;
    void askNames(project).then((found) => live && found !== undefined && setAsked(found));
    return () => {
      live = false;
    };
  }, [finding, project]);

  // The tree by itself: what is being found leaves its rows, tens of thousands in one folder, as they are.
  const treeRows = useMemo((): readonly Row[] => rowsOf(known, open, marks), [known, open, marks]);
  const foundRows = useMemo((): readonly Row[] => {
    if (!finding || index === undefined) return [];
    return filesFor(index, wanted, 200).map(({ path, folder }): Row => {
      const mark = marks.get(path);
      return { kind: folder ? 'folder' : 'file', path, name: path.slice(path.lastIndexOf('/') + 1), depth: 0, open: false, ...(mark === undefined ? {} : { mark }) } as Row;
    });
  }, [finding, wanted, index, marks]);
  const rows = finding ? foundRows : treeRows;
  /** Where the keys are, when that is not the file shown. */
  const [stop, setStop] = useState<string | undefined>();
  const at = rows.findIndex((row) => row.path === (stop ?? picked));

  const toggle = (path: string): void => {
    const next = new Set(open);
    if (!next.delete(path)) next.add(path);
    setOpen(next);
  };
  const choose = (row: Row): void => {
    setStop(row.path);
    if (row.kind === 'file') return setPicked(row.path);
    if (row.kind === 'none') return;
    if (!finding) return toggle(row.path);
    // Found by its name: shown where it is.
    setOpen(new Set([...open, ...above(row.path), row.path]));
    setQuery('');
  };
  const list = useRef<HTMLDivElement>(null);

  const draw = (row: Row, props: RowProps) => {
    const style = { '--d': row.depth } as CSSProperties;
    if (row.kind === 'none')
      return (
        <span className="tree-none" style={style}>
          {row.unread ? t('无法读取') : t('空文件夹')}
        </span>
      );
    return (
      <button type="button" {...props} className="tree-row" role="treeitem" aria-level={row.depth + 1} style={style} title={row.path} {...(row.kind === 'folder' ? { 'aria-expanded': row.open } : { 'aria-selected': row.path === picked })} onClick={() => choose(row)}>
        {finding ? null : row.kind === 'folder' ? <Icon name="right" className="chev" /> : <span className="no-chev" />}
        <Icon name={row.kind === 'folder' ? 'folder' : 'doc'} className="ic" />
        <span className="nm">{row.name}</span>
        {finding && row.path.includes('/') ? <span className="dim ell">{row.path.slice(0, row.path.lastIndexOf('/'))}</span> : null}
        {!unsaved.has(row.path) || (row.kind === 'folder' && row.open) ? null : (
          <span className="mod unsaved" title={row.kind === 'folder' ? t('包含未保存的文件') : t('未保存')}>
            {t('未保存')}
          </span>
        )}
        {row.mark === undefined ? null : (
          <span className={`mod ${row.mark}`} title={said(row.mark)}>
            {short(row.mark)}
          </span>
        )}
      </button>
    );
  };
  const root = known('');
  const why = useUnreadWhy(project);
  const tree = (
    <div className="fs-tree" ref={list}>
      <FindField
        className="fs-find"
        label={t('按名称查找文件')}
        value={query}
        onChange={(query) => (setQuery(query), setStop(undefined))}
        field={{
          // The names are on their way before the first letter is typed.
          onFocus: () => void askNames(project),
          onKeyDown: (event) => {
            if (event.key === 'Enter' && finding && rows[0] !== undefined) choose(rows[0]);
            else if (event.key === 'ArrowDown') {
              event.preventDefault();
              list.current?.querySelector<HTMLElement>('.tree-row')?.focus();
            }
          },
        }}
      />
      {root === undefined && !finding ? (
        <Waiting />
      ) : rows.length === 0 ? (
        finding && index === undefined ? <Waiting /> : <Empty>{finding ? t('没有匹配的文件。') : t('项目文件夹中没有可显示的文件。')}</Empty>
      ) : root === null && !finding ? (
        <div className="fs-unread" role="alert">
          <p>{t('无法读取项目文件夹。')}</p>
          {why === undefined || why === '' ? null : <small>{causeOf(why)}</small>}
          <button type="button" className="btn quiet small" data-act="again" onClick={() => readAgain(project)}>
            {t('重试')}
          </button>
        </div>
      ) : (
        <LongList
          items={rows}
          keyOf={(row) => `${row.kind}:${row.path}`}
          height={rowHeight}
          row={draw}
          label={t('项目文件')}
          role="tree"
          at={at}
          onAt={(to) => {
            const row = rows[to];
            setStop(row?.path);
            // Beside it, a file is shown as the keys pass it; in a small window it would cover the tree.
            if (wide && row?.kind === 'file') setPicked(row.path);
          }}
          onKey={(event, row) => {
            if (row.kind !== 'folder' || finding || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
            event.preventDefault();
            if (row.open === (event.key === 'ArrowLeft')) toggle(row.path);
          }}
          passed={(row) => row.kind === 'none'}
        />
      )}
    </div>
  );
  const turns = picked === undefined ? undefined : whole.value?.files.find((file) => name(file.path) === picked)?.turns;
  const view = picked === undefined ? null : <OneFile key={picked} session={session} path={picked} mark={marks.get(picked)} turns={turns} onBack={wide ? undefined : () => setPicked(undefined)} />;
  return (
    <div className={`fs${wide ? ' wide' : ''}`} ref={box}>
      {wide || view === null ? tree : null}
      {wide && view === null ? (
        <div className="fs-view none">
          <Empty>{t('选择一个文件查看内容。')}</Empty>
        </div>
      ) : (
        view
      )}
    </div>
  );
}

// ---------- those the session kept

const FIRST = 24;

function KeptFiles({ session }: { readonly session: SessionState }) {
  const kept = useMemo(() => keptIn(transcriptOf(session.lines).turns), [session.lines]);
  const pictures = kept.filter((one) => one.picture);
  const files = kept.filter((one) => !one.picture);
  const sizes = useSizes(session.id, kept);
  const [picked, setPicked] = useKept<string | undefined>(`files:picture:${session.id}`, undefined);
  const [all, setAll] = useState(false);
  const [viewing, setViewing] = useState<number | undefined>();
  if (kept.length === 0) return <Empty>{t('本会话暂无生成文件。截图、生成的图片和过长的输出会保存在此。')}</Empty>;
  const front = pictures.find((one) => one.path === picked) ?? pictures[0];
  const fact = (one: KeptFile): string => [t('第 {n} 轮', { n: one.turn }), ...(sizes.get(one.path) === undefined ? [] : [sizeOf(sizes.get(one.path)!)])].join(' · ');
  const shown = all ? pictures : pictures.slice(0, FIRST);
  return (
    <div className="kept-files">
      {front === undefined ? null : (
        <div className="group">
          <span className="sub">
            {t('图片')} <b className="count">{pictures.length}</b>
          </span>
          <div className="shots">
            {shown.map((one, at) => (
              <Shot key={one.path} session={session.id} file={one} fact={fact(one)} on={one === front} onPick={() => (one === front ? setViewing(at) : setPicked(one.path))} />
            ))}
          </div>
          {pictures.length <= shown.length ? null : (
            <button type="button" className="link" onClick={() => setAll(true)}>
              {t('显示其余 {n} 张', { n: pictures.length - shown.length })}
            </button>
          )}
          <div className="picked-bar">
            <span className="grow">
              <span className="ell">
                {t(front.name)} · <span className="path">{front.from}</span>
              </span>
              <span className="path muted ell">{shortName(front.path)}</span>
            </span>
            <Acts session={session.id} path={front.path} />
          </div>
        </div>
      )}
      {files.length === 0 ? null : (
        <div className="group">
          <span className="sub">
            {t('文件')} <b className="count">{files.length}</b>
          </span>
          <ul className="list">
            {files.map((one) => (
              <li key={one.path}>
                <span className="ftype" aria-hidden="true">
                  <Icon name="doc" />
                </span>
                <span className="grow">
                  <span className="ell">
                    {t(one.name)} · <code className="c">{one.from}</code>
                  </span>
                  <span className="why ell">
                    {fact(one)} · <span className="path">{shortName(one.path).replace('files/', '')}</span>
                  </span>
                </span>
                <Acts session={session.id} path={one.path} />
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="muted small">{t('截图、生成的图片和过长的输出保存在本会话的 files/ 文件夹中，相同内容只保存一份。')}</p>
      {viewing === undefined ? null : <Viewer session={session.id} paths={pictures.map((one) => one.path)} first={viewing} onClose={() => setViewing(undefined)} />}
    </div>
  );
}

function Shot({ session, file, fact, on, onPick }: { readonly session: string; readonly file: KeptFile; readonly fact: string; readonly on: boolean; readonly onPick: () => void }) {
  const source = useSource(session, file.path);
  return (
    <button type="button" className="shot" aria-current={on} title={on ? t('查看大图') : undefined} onClick={onPick}>
      <span className="pic">{typeof source === 'string' ? <img src={source} alt="" /> : source === null ? <Icon name="image" /> : null}</span>
      <span className="name">{t(file.name)}</span>
      <span className="meta">{fact}</span>
    </button>
  );
}

function Acts({ session, path }: { readonly session: string; readonly path: string }) {
  const act = (what: 'changes.kept-open' | 'changes.kept-reveal'): void =>
    void bridge.call(what, session, path).then(
      (did) => did === 'shown' && actions.say(t('该文件打开后会作为程序运行，已改为在文件夹中显示')),
      (error: unknown) => actions.fail(t('未能打开文件'), String(error)),
    );
  return (
    <>
      <button type="button" className="btn quiet small" onClick={() => act('changes.kept-open')}>
        {t('打开')}
      </button>
      <button type="button" className="btn quiet small" onClick={() => act('changes.kept-reveal')}>
        {t('在文件夹中显示')}
      </button>
    </>
  );
}

/** How big each is on disk; one that cannot be found has no size. */
function useSizes(session: string, kept: readonly KeptFile[]): ReadonlyMap<string, number> {
  const [sizes, setSizes] = useState<ReadonlyMap<string, number>>(new Map());
  const paths = kept.map((one) => one.path);
  useEffect(() => {
    let live = true;
    void bridge.call('changes.kept-sizes', session, paths).then(
      (found) => live && Array.isArray(found) && setSizes(new Map(paths.flatMap((path, at) => (typeof found[at] === 'number' ? [[path, found[at]] as const] : [])))),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [session, paths.join('\n')]);
  return sizes;
}
