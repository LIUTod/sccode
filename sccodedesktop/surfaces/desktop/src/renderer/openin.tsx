/**
 * Opens a file of the project outside of this window, at the line where there is one: a button for the person's editor
 * with the other ways beside it (`OpenIn`), or the same ways in a menu where a file is only named (`useOpenMenu`). A
 * project's folder opens in the same ones (`useFolderWays`), those that take a folder.
 */

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { bridge } from './bridge.ts';
import { copyAndSay } from './copied.ts';
import { Menu, type At, type MenuItem } from './floating.tsx';
import { pathThere } from './foldername.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { favourite, forFolders, type FileAt, type Opener } from './openchoice.ts';
import { openers, openInSystem, openNow, openWith, saveCopy, showInFolder, showProject, wantOpeners } from './openers.ts';
import { setPrefs, usePrefs } from './prefs.ts';
import { isFar } from './reading.ts';
import { showWords } from './saved.ts';

const inWords = (best: Opener | undefined): string => (best === undefined ? t('用默认应用打开') : t('在 {app} 中打开', { app: best.name }));

function useBest(): Opener | undefined {
  const { openWith: chosen } = usePrefs();
  useEffect(wantOpeners, []);
  return openers.use((now) => favourite(now.all, chosen));
}

/** `first`: what else can be done with it here in the window, said first. `closed`: there is nothing to open. */
function Ways({ at, file, first = [], closed = false, onClose }: { readonly at: At; readonly file: FileAt; readonly first?: readonly MenuItem[] | undefined; readonly closed?: boolean; readonly onClose: () => void }) {
  const all = openers.use((now) => now.all);
  const ways = (kind: Opener['kind']): MenuItem[] =>
    all.flatMap((one) => (one.kind === kind ? [{ id: `open-${one.id}`, icon: kind === 'editor' ? ('external' as const) : ('terminal' as const), name: kind === 'editor' ? inWords(one) : t('在 {app} 中打开所在文件夹', { app: one.name }), run: () => openWith(one, file) }] : []));
  const terminals = ways('terminal');
  const opens: (MenuItem | null)[] = [
    ...ways('editor'),
    { id: 'open-system', icon: 'external', name: t('用默认应用打开'), run: () => (setPrefs({ openWith: 'system' }), openInSystem(file)) },
    null,
    ...(terminals.length === 0 ? [] : [...terminals, null]),
    { id: 'open-folder', icon: 'folder', name: showWords(), run: () => showInFolder(file) },
  ];
  // No program of this computer reaches a file of a server's: it is copied here first.
  const far: MenuItem = { id: 'save-copy', icon: 'download', name: t('保存副本…'), run: () => saveCopy(file) };
  const items: (MenuItem | null)[] = [
    ...(first.length === 0 ? [] : [...first, null]),
    ...(closed ? [] : isFar(file.project) ? [far] : opens),
    { id: 'open-copy', icon: 'copy', name: t('复制路径'), run: () => copyPath(file.path) },
  ];
  return <Menu at={at} label={t('打开方式')} items={items} onClose={onClose} />;
}

const copyPath = (path: string): void => void copyAndSay(path, t('已复制路径'));

/** The ways a project's folder opens outside of this window, as a menu's entries; `best`: the editor a single press opens it in. */
export function useFolderWays(): { readonly best: Opener | undefined; readonly waysOf: (project: string) => (MenuItem | null)[] } {
  const { openWith: chosen } = usePrefs();
  useEffect(wantOpeners, []);
  const all = openers.use((now) => now.all);
  const able = forFolders(all);
  const way = (project: string, kind: Opener['kind']): MenuItem[] =>
    able.flatMap((one) => (one.kind === kind ? [{ id: `open-${one.id}`, icon: kind === 'editor' ? ('external' as const) : ('terminal' as const), name: t('在 {app} 中打开', { app: one.name }), run: () => openWith(one, { project, path: '' }) }] : []));
  return {
    best: favourite(able, chosen === 'system' ? '' : chosen),
    waysOf: (project) => [
      ...(isFar(project) ? [] : [...way(project, 'editor'), ...way(project, 'terminal'), { id: 'folder', icon: 'folder' as const, name: showWords(), run: () => showProject(project) }]),
      { id: 'open-copy', icon: 'copy', name: t('复制路径'), run: () => copyPath(pathThere(project)) },
    ],
  };
}

const OUTSIDE = /^(?:\/|~|[A-Za-z]:|\.\.(?:\/|$))/;

/** `line`: where to, asked for when it is pressed. `compact`: an icon among others in a head. */
export function OpenIn({ project, path, line, compact = false }: { readonly project: string; readonly path: string; readonly line?: number | undefined | (() => number | undefined); readonly compact?: boolean }) {
  const best = useBest();
  const [at, setAt] = useState<{ readonly under: Element; readonly file: FileAt } | undefined>();
  const file = (): FileAt => ({ project, path, line: typeof line === 'function' ? line() : line });
  const words = inWords(best);
  // One of another folder is not this project's to open.
  if (OUTSIDE.test(path)) return null;
  if (isFar(project))
    return (
      <button type="button" className={compact ? 'icon' : 'btn quiet small'} data-act="save-copy" {...(compact ? { 'aria-label': t('保存副本…'), title: t('保存副本…') } : {})} onClick={() => saveCopy({ project, path })}>
        {compact ? <Icon name="download" /> : t('保存副本…')}
      </button>
    );
  return (
    <span className={`open-in${compact ? ' compact' : ''}`} role="group" aria-label={t('打开方式')}>
      <button type="button" className={compact ? 'icon' : 'btn quiet small'} data-act="open-in" {...(compact ? { 'aria-label': words, title: words } : {})} onClick={() => openNow(file())}>
        {compact ? <Icon name="external" /> : words}
      </button>
      <button type="button" className="open-in-more" data-act="open-ways" aria-haspopup="menu" aria-expanded={at !== undefined} aria-label={t('选择打开方式')} title={t('选择打开方式')} onClick={(event) => setAt({ under: event.currentTarget.parentElement!, file: file() })}>
        <Icon name="down" />
      </button>
      {at === undefined ? null : <Ways at={at.under} file={at.file} onClose={() => setAt(undefined)} />}
    </span>
  );
}

/** What else can be done with a file where there is little room: `first`, the ways it opens, its path to copy, behind one key. `gone`: it is not there to be opened. */
export function MoreOfFile({ project, path, line, first, gone }: { readonly project: string; readonly path: string; readonly line: () => number | undefined; readonly first: readonly MenuItem[]; readonly gone: boolean }) {
  useEffect(wantOpeners, []);
  const [at, setAt] = useState<{ readonly under: Element; readonly file: FileAt } | undefined>();
  return (
    <>
      <button type="button" className="icon" data-act="file-more" aria-haspopup="menu" aria-expanded={at !== undefined} aria-label={t('更多操作')} title={t('更多操作')} onClick={(event) => setAt({ under: event.currentTarget, file: { project, path, line: line() } })}>
        <Icon name="more" />
      </button>
      {at === undefined ? null : <Ways at={at.under} file={at.file} first={first} closed={gone || OUTSIDE.test(path)} onClose={() => setAt(undefined)} />}
    </>
  );
}

const command = (event: MouseEvent): boolean => (bridge.platform === 'darwin' ? event.metaKey : event.ctrlKey);

/** What is pressed in a menu is not pressed in the row that names the file. */
const stop = (event: MouseEvent): void => event.stopPropagation();

/**
 * For a name of a file in the words, or a list of them (`of`: which one was pressed): with the command key it opens in
 * the person's editor, with the other button there is a menu of the ways. `hint`: for its title, none of a file on a
 * server (`far`), which opens in no editor here. The menu stands
 * wherever it is put.
 */
export function useOpenMenu(of: (event: MouseEvent) => FileAt | undefined, first?: MenuItem, far = false): { readonly hint: string; readonly pressed: (event: MouseEvent) => boolean; readonly onContextMenu: (event: MouseEvent) => void; readonly menu: ReactNode } {
  const best = useBest();
  const [open, setOpen] = useState<{ readonly at: At; readonly file: FileAt } | undefined>();
  return {
    hint: far ? '' : `${bridge.platform === 'darwin' ? '⌘' : 'Ctrl'} + ${t('点击：{what}', { what: inWords(best) })}`,
    pressed: (event) => {
      const file = command(event) ? of(event) : undefined;
      if (file === undefined || OUTSIDE.test(file.path) || isFar(file.project)) return false;
      event.preventDefault();
      event.stopPropagation();
      openNow(file);
      return true;
    },
    onContextMenu: (event) => {
      const file = of(event);
      if (file === undefined || OUTSIDE.test(file.path)) return;
      event.preventDefault();
      event.stopPropagation();
      // By the key for it there is no pointer: under the name itself.
      setOpen({ at: event.clientX === 0 && event.clientY === 0 ? (event.target as Element) : { x: event.clientX, y: event.clientY, of: event.target as Element }, file });
    },
    // Beside the page, not in the name: a name may stand in a button or a paragraph, which hold no menu.
    menu:
      open === undefined
        ? null
        : createPortal(
            <div role="none" onClick={stop} onContextMenu={stop}>
              <Ways {...open} first={first === undefined ? [] : [first]} onClose={() => setOpen(undefined)} />
            </div>,
            document.body,
          ),
  };
}
