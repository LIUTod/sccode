/** A finished file under an answer — a document, a table, a picture (`changed.ts`): a press opens it in its own program, its menu shows it in its folder or saves a copy. */

import { useEffect, useState } from 'react';

import type { DocumentKind } from '@sccode/session/documents';

import { besideName, namesIn, type Finished } from './changed.ts';
import { copyAndSay } from './copied.ts';
import { sizeOf } from './filechange.tsx';
import { Menu, type At, type MenuItem } from './floating.tsx';
import { pathThere } from './foldername.ts';
import { useFolders } from './folders.tsx';
import { t } from './i18n.ts';
import { Icon, type IconName } from './icons.tsx';
import { openInSystem, saveCopy, showInFolder } from './openers.ts';
import { isFar, sizesOf } from './reading.ts';
import { shortPath, showWords } from './saved.ts';

const ICONS: Readonly<Record<DocumentKind, IconName>> = { document: 'doc', note: 'doc', sheet: 'sheet', slides: 'monitor', page: 'browser', picture: 'image', sound: 'play', film: 'play', archive: 'archive' };

/** Sizes last read, by project and path: a card drawn again shows them at once. */
const read = new Map<string, number | null>();
const keyOf = (project: string, path: string): string => `${project}\n${path}`;

/** The size of each now; null: it is not there any more. Read when they are shown, and when the person comes back to the window. */
export function useSizes(project: string, docs: readonly Finished[]): (path: string) => number | null | undefined {
  const [, redraw] = useState(0);
  const paths = docs.map((doc) => doc.path);
  useEffect(() => {
    if (paths.length === 0) return;
    let shown = true;
    const look = (): void =>
      void sizesOf(project, paths).then(
        (sizes) => {
          for (const [at, path] of paths.entries()) read.set(keyOf(project, path), sizes?.[at] ?? null);
          if (shown) redraw((n) => n + 1);
        },
        () => undefined,
      );
    look();
    window.addEventListener('focus', look);
    return () => {
      shown = false;
      window.removeEventListener('focus', look);
    };
  }, [project, paths.join('\n')]);
  return (path) => read.get(keyOf(project, path));
}

export function FinishedRow({ project, doc, size, onChange, onPage }: { readonly project: string; readonly doc: Finished; readonly size: number | null | undefined; readonly onChange?: (() => void) | undefined; /** The turn showed it as a page: how to see that. */ readonly onPage?: (() => void) | undefined }) {
  const [menu, setMenu] = useState<At | undefined>();
  const folders = useFolders();
  const { folder, name } = namesIn(shortPath(besideName(doc.path, folders.map((one) => one.path))));
  const file = { project, path: doc.path };
  const gone = size === null;
  const items: (MenuItem | null)[] = [
    ...(isFar(project)
      ? []
      : [
          { id: 'open-system', icon: 'external' as const, name: t('用默认应用打开'), run: () => openInSystem(file) },
          null,
          { id: 'open-folder', icon: 'folder' as const, name: showWords(), run: () => showInFolder(file) },
        ]),
    { id: 'save-copy', icon: 'download', name: t('保存副本…'), run: () => saveCopy(file) },
    { id: 'open-copy', icon: 'copy', name: t('复制路径'), run: () => void copyAndSay(pathThere(doc.path), t('已复制路径')) },
    ...(onChange === undefined ? [] : [null, { id: 'see-change', icon: 'diff' as const, name: t('查看改动'), run: onChange }]),
  ];
  return (
    <li
      className={onPage === undefined || gone ? 'cc-doc' : 'cc-doc paged'}
      onContextMenu={(event) => {
        event.preventDefault();
        if (!gone) setMenu(event.clientX === 0 && event.clientY === 0 ? event.currentTarget : { x: event.clientX, y: event.clientY });
      }}
    >
      <button type="button" className={`cc-row${gone ? ' gone' : ''}`} disabled={gone} title={gone ? undefined : t('打开 {name}', { name: shortPath(doc.path) })} onClick={() => openInSystem(file)}>
        <Icon name={ICONS[doc.kind]} />
        <span className="doc-name">{name}</span>
        <span className="doc-in">{folder.replace(/(?<=.)[\\/]$/, '')}</span>
        <span className="time">{gone ? t('已移动或删除') : size === undefined ? '' : sizeOf(size)}</span>
      </button>
      {onPage === undefined || gone ? null : (
        <button type="button" className="link" onClick={onPage}>
          {t('查看网页')}
        </button>
      )}
      {gone ? null : (
        <button type="button" className="icon" aria-haspopup="menu" aria-expanded={menu !== undefined} aria-label={t('{name}：更多操作', { name })} title={t('更多操作')} onClick={(event) => setMenu(event.currentTarget)}>
          <Icon name="more" />
        </button>
      )}
      {menu === undefined ? null : <Menu at={menu} label={t('打开方式')} items={items} onClose={() => setMenu(undefined)} />}
    </li>
  );
}
