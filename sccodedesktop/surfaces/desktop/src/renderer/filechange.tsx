/** One changed file, as every view of changes shows it: its name, its lines added and removed, its two sides. */

import type { ReactNode } from 'react';

import type { FileChange, FileSide } from '@sccode/session/requests/changes';

import { besideName, kindOf, namesIn, shareOf } from './changed.ts';
import { Empty } from './controls.tsx';
import { Difference, type DifferenceProps } from './difference.tsx';
import { shownPath } from './foldername.ts';
import { useFolders } from './folders.tsx';
import { phrase, t } from './i18n.ts';
import type { Sides } from './review.ts';

const KINDS = { new: phrase('新文件'), gone: phrase('删除|file'), renamed: phrase('重命名|file'), mode: phrase('仅文件权限') } as const;

/** Lines added and removed; a count of nothing is quiet. */
export const Counts = ({ added, removed }: { readonly added: number; readonly removed: number }) => (
  <>
    <span className={`plus n-add${added === 0 ? ' zero' : ''}`}>+{added}</span>
    <span className={`minus n-del${removed === 0 ? ' zero' : ''}`}>−{removed}</span>
  </>
);

export function Ratio({ added, removed }: { readonly added: number; readonly removed: number }) {
  const share = shareOf(added, removed);
  return (
    <i className="ratio" aria-hidden="true">
      <i className="a" style={{ width: `${String(share.added)}%` }} />
      <i className="d" style={{ width: `${String(share.removed)}%` }} />
    </i>
  );
}

/** What happened to the file beyond its lines: new, deleted, renamed. */
export function Kind({ file }: { readonly file: FileChange }) {
  const kind = kindOf(file);
  return kind === undefined ? null : <span className="kind">{t(KINDS[kind])}</span>;
}

/** A file's lines, or what stands in for them when they are not counted; none for one that was only renamed or given other rights. */
export const Lines = ({ file }: { readonly file: FileChange }) => (file.added === 0 && file.removed === 0 && kindOf(file) !== undefined ? null : file.binary === true ? <span className="time n-word">{t('二进制')}</span> : file.added === undefined && file.removed === undefined ? <span className="time n-word">—</span> : <Counts added={file.added ?? 0} removed={file.removed ?? 0} />);

/** A path on one line: when there is no room for all of it the folder gives way at its end, and `/name` stays: `src/comp…/name.ts`. */
export function PathName({ path }: { readonly path: string }) {
  const folders = useFolders();
  const shown = besideName(path, folders.map((one) => one.path));
  const { folder, name } = namesIn(shownPath(shown));
  return (
    <span className="path-name" title={shown === path ? undefined : shownPath(path)}>
      {folder.length < 2 ? null : <span className="dir"><bdi>{folder.slice(0, -1)}</bdi></span>}
      <span className="base">
        {folder === '' ? null : <i>{folder.at(-1)}</i>}
        {name}
      </span>
    </span>
  );
}

/** Bytes as people read them. */
export function sizeOf(bytes: number): string {
  if (bytes < 1000) return `${String(bytes)} B`;
  const units = ['KB', 'MB', 'GB'];
  let size = bytes;
  let unit = -1;
  while (size >= 1000 && unit < units.length - 1) {
    size /= 1000;
    unit += 1;
  }
  return `${size < 10 ? size.toFixed(1) : String(Math.round(size))} ${units[unit]!}`;
}

const TYPES: Readonly<Record<string, string>> = { jpg: 'jpeg', ico: 'x-icon' };
/** A picture held as base64, for an `img`. */
export function pictureOf(side: FileSide, path: string): string {
  const ending = path.split('.').at(-1)?.toLowerCase() ?? 'png';
  return `data:image/${TYPES[ending] ?? ending};base64,${side.base64 ?? ''}`;
}

const Picture = ({ side, path, said }: { readonly side: FileSide | undefined; readonly path: string; readonly said: string }) =>
  side?.base64 === undefined ? null : (
    <figure>
      <img src={pictureOf(side, path)} alt={said} />
      <figcaption>
        {said} · {sizeOf(side.bytes)}
      </figcaption>
    </figure>
  );

/** The two sides of a file: its difference, its two pictures, or why there is nothing to read. */
export function FileSides({ sides, file, ...rest }: { readonly sides: Sides; readonly file: FileChange } & Omit<DifferenceProps, 'before' | 'after' | 'path'>): ReactNode {
  const { before, after } = sides;
  if (before?.base64 !== undefined || after?.base64 !== undefined)
    return (
      <div className={`pictures${rest.compact === true ? ' compact' : ''}`}>
        <Picture side={before} path={file.path} said={t('修改前')} />
        <Picture side={after} path={file.path} said={t('修改后')} />
      </div>
    );
  const long = [before, after].filter((side) => side?.big === true).map((side) => side!.bytes);
  if (long.length > 0) return <Empty>{t('文件过大（{size}），不显示差异。', { size: sizeOf(Math.max(...long)) })}</Empty>;
  const other = [before, after].find((side) => side !== undefined && side.text === undefined);
  if (other !== undefined)
    return <Empty>{before === undefined || after === undefined ? t('二进制文件，{size}。', { size: sizeOf(other.bytes) }) : t('二进制文件：{was} → {is}。', { was: sizeOf(before.bytes), is: sizeOf(after.bytes) })}</Empty>;
  if (before === undefined && after === undefined) return <Empty>{t('该文件的内容已不可读取。')}</Empty>;
  return <Difference {...rest} before={before?.text} after={after?.text} path={file.path} />;
}
