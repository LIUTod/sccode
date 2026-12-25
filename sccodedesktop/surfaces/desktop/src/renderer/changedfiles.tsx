/** The files of a change, to choose one: a list or a tree, one line each in a narrow window, two in a wide one. */

import { useEffect, useMemo, useState, type CSSProperties } from 'react';

import type { FileChange } from '@sccode/session/requests/changes';

import { kindOf, namesIn, ofTurns } from './changed.ts';
import type { Choice } from './chosen.ts';
import { Tick } from './committing.tsx';
import { Kind, Lines, PathName } from './filechange.tsx';
import { treeRows, type TreeRow } from './filetree.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { LongList, type RowProps } from './longlist.tsx';

type Row = TreeRow<FileChange> | { readonly kind: 'head'; readonly path: string; readonly files: number; readonly open: boolean };

export interface ChangedFilesProps {
  readonly files: readonly FileChange[];
  readonly name: (path: string) => string;
  readonly picked: string | undefined;
  /** `pressed`: with the pointer or Enter, to read it; not by going through the list with the arrows. */
  readonly onPick: (file: FileChange, pressed: boolean) => void;
  readonly wide: boolean;
  readonly tree: boolean;
  /** By the file's name: comments waiting on it. */
  readonly noted: ReadonlyMap<string, number>;
  /** Each file, and each folder for all in it, is taken into the next commit or left out. */
  readonly ticks?: Ticks | undefined;
}
export interface Ticks {
  /** How much of these files is taken. */
  readonly of: (paths: readonly string[]) => Choice;
  readonly toggle: (paths: readonly string[]) => void;
  readonly disabled: boolean;
}

/** More than this changed outside the session's turns (a branch switched, a formatter run) begin folded. */
const MANY = 12;

/** A row's height: a file's folder stands under its name where there is room for it. */
const oneLine = (): number => 28;
const twoLines = (row: Row): number => (row.kind === 'file' ? 44 : 28);

export function ChangedFiles({ files, name, picked, onPick, wide, tree, noted, ticks }: ChangedFilesProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const [outside, setOutside] = useState<boolean | undefined>();
  const others = useMemo(() => files.filter((file) => file.turns?.length === 0), [files]);
  const mine = useMemo(() => (others.length === 0 ? files : files.filter((file) => file.turns?.length !== 0)), [files, others]);
  const showOthers = outside ?? (others.length <= MANY || mine.length === 0);
  const rows = useMemo((): readonly Row[] => {
    const laid = (some: readonly FileChange[]): readonly Row[] => (tree ? treeRows(some, (file) => name(file.path), closed) : some.map((file) => ({ kind: 'file', path: name(file.path), name: namesIn(name(file.path)).name, depth: 0, file })));
    return [...laid(mine), ...(others.length === 0 ? [] : [{ kind: 'head' as const, path: '', files: others.length, open: showOthers }, ...(showOthers ? laid(others) : [])])];
  }, [mine, others, tree, closed, showOthers, name]);
  /** Where the keys are, when that is not the file in front (a folder's row). */
  const [stop, setStop] = useState(-1);
  useEffect(() => setStop(-1), [picked, tree]);
  const chosen = rows.findIndex((row) => row.kind === 'file' && row.file.path === picked);
  const at = stop >= 0 && stop < rows.length ? stop : chosen;

  const toggle = (row: Row): void => {
    if (row.kind === 'head') return setOutside(!row.open);
    if (row.kind !== 'folder') return;
    const next = new Set(closed);
    if (!next.delete(row.path)) next.add(row.path);
    setClosed(next);
  };
  const go = (index: number, pressed = false): void => {
    setStop(index);
    const row = rows[index];
    if (row?.kind === 'file') onPick(row.file, pressed);
  };
  const widest = Math.max(1, ...files.map((file) => String(file.added ?? 0).length));
  const widestGone = Math.max(1, ...files.map((file) => String(file.removed ?? 0).length));

  /** The files a row stands for. */
  const under = (row: Row): readonly string[] => (row.kind === 'file' ? [row.file.path] : row.kind === 'folder' ? files.filter((file) => name(file.path).startsWith(`${row.path}/`)).map((file) => file.path) : []);
  const draw = (row: Row, props: RowProps) => {
    if (ticks === undefined) return drawn(row, props);
    const paths = under(row);
    const what = row.kind === 'folder' ? `${row.path}/` : row.path;
    return (
      <div className="pick-row">
        <Tick choice={ticks.of(paths)} disabled={ticks.disabled} tabIndex={-1} label={ticks.of(paths) === 'staged' ? t('{path}：提交已暂存的部分', { path: what }) : t('提交 {path}', { path: what })} onToggle={() => ticks.toggle(paths)} />
        {drawn(row, props)}
      </div>
    );
  };
  const drawn = (row: Row, props: RowProps) => {
    if (row.kind === 'head')
      return (
        <button type="button" {...props} className="files-head" aria-expanded={row.open} title={t('不是由本会话的轮次修改：手动修改、切换分支等')} onClick={() => toggle(row)}>
          <Icon name="right" />
          <span>{t('轮次之外的改动')}</span>
          <span className="time">{row.files}</span>
        </button>
      );
    // A file in a folder begins where the folder's name does: past its arrow (12) and the gap after it (4).
    const inset = { paddingLeft: 8 + row.depth * 16 } satisfies CSSProperties;
    if (row.kind === 'folder')
      return (
        <button type="button" {...props} className="file-row folder" style={inset} aria-expanded={row.open} onClick={() => (setStop(props['data-at']), toggle(row))}>
          <Icon name="right" className="turn" />
          <span className="name">{row.name}</span>
          {row.open ? null : <span className="time">{row.files}</span>}
        </button>
      );
    const { file } = row;
    const count = noted.get(row.path) ?? 0;
    const marks = (
      <>
        {count === 0 ? null : (
          <span className="noted" title={t('{n} 条意见', { n: count })}>
            <Icon name="comment" />
            {count}
          </span>
        )}
        <Kind file={file} />
      </>
    );
    return (
      <button type="button" {...props} className={`file-row${kindOf(file) === 'gone' ? ' gone' : ''}`} style={tree ? inset : undefined} title={file.from === undefined ? row.path : `${name(file.from)} → ${row.path}`} aria-current={file.path === picked} onClick={() => go(props['data-at'], true)}>
        {wide && !tree ? (
          <span className="t">
            <span>
              <span className="name">{row.name}</span>
              {marks}
            </span>
            <span className="dir">{namesIn(row.path).folder === '' ? t('项目根目录') : namesIn(row.path).folder}</span>
          </span>
        ) : (
          <>
            {tree ? <span className="name">{row.name}</span> : <PathName path={row.path} />}
            {marks}
          </>
        )}
        {!wide && file.turns !== undefined && file.turns.length > 0 ? <span className="time n-turn">{t('第 {turns} 轮', { turns: ofTurns(file.turns, t('、')) })}</span> : null}
        <Lines file={file} />
      </button>
    );
  };
  return (
    <div className={`changed-files${wide ? ' wide' : ''}`} style={{ '--add': `${String(widest + 1)}ch`, '--del': `${String(widestGone + 1)}ch` } as CSSProperties}>
      <LongList
        items={rows}
        keyOf={(row) => `${row.kind}:${row.path}`}
        height={wide && !tree ? twoLines : oneLine}
        row={draw}
        label={t('改动的文件')}
        at={at}
        onAt={(index) => go(index)}
        onKey={(event, row) => {
          if (event.key === ' ' && ticks !== undefined && !ticks.disabled) {
            event.preventDefault();
            return ticks.toggle(under(row));
          }
          if (row.kind === 'file' || (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight')) return;
          event.preventDefault();
          if (row.open === (event.key === 'ArrowLeft')) toggle(row);
        }}
      />
    </div>
  );
}
