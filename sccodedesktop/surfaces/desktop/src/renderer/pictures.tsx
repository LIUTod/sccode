/**
 * Pictures a session kept: those the person sent, and those a step looked at or took. Several stand in a row; one
 * opens over the window, and the arrow keys go through the others.
 */

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

import { pictures } from './attachments.ts';
import { bridge } from './bridge.ts';
import { shownPath } from './foldername.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { actions } from './store.ts';

/** Fetched from the host once for the window's life. */
export const picture = pictures(async (session, path) => {
  const answer = await actions.ask({ kind: 'kept', session, path });
  return 'base64' in answer ? { ...(answer.base64 === undefined ? {} : { base64: answer.base64 }) } : {};
});

/** A picture's address in the page; undefined while it is fetched, null when it cannot be shown. */
export function useSource(session: string, path: string | undefined): string | null | undefined {
  const [found, setFound] = useState<{ readonly path: string; readonly source: string | null } | undefined>();
  useEffect(() => {
    if (path === undefined) return;
    let live = true;
    void picture(session, path).then((source) => live && setFound({ path, source: source ?? null }));
    return () => {
      live = false;
    };
  }, [session, path]);
  return found?.path === path ? found?.source : undefined;
}

/** One in its place: kept while it is fetched, a word when it cannot be shown. */
function Thumb({ session, path, onOpen }: { readonly session: string; readonly path: string; readonly onOpen: () => void }) {
  const source = useSource(session, path);
  if (source === undefined) return <span className="picture-box" aria-label={t('图片')} />;
  if (source === null)
    return (
      <span className="picture-box failed" title={shownPath(path)}>
        <Icon name="image" />
        <small>{t('图片无法显示')}</small>
      </span>
    );
  return (
    <button type="button" className="picture-open" aria-label={t('查看大图')} title={t('查看大图')} onClick={onOpen}>
      <img className="picture" src={source} alt="" />
    </button>
  );
}

/** Saves the picture where the person chooses: one pasted into a message is in no file of theirs. */
function Save({ source }: { readonly source: string }) {
  const [saved, setSaved] = useState<string | undefined>();
  useEffect(() => setSaved(undefined), [source]);
  const save = async (): Promise<void> => {
    const now = new Date();
    const two = (n: number): string => String(n).padStart(2, '0');
    const name = `${t('图片')} ${String(now.getFullYear())}-${two(now.getMonth() + 1)}-${two(now.getDate())} ${two(now.getHours())}.${two(now.getMinutes())}.${two(now.getSeconds())}`;
    try {
      const path = await bridge.call('changes.save-picture', name, source);
      if (typeof path === 'string') setSaved(path);
    } catch (error) {
      actions.fail(t('未能保存图片'), error instanceof Error ? error.message : String(error));
    }
  };
  return (
    <button type="button" className="picture-save" data-act="save-picture" title={saved} onClick={(event) => (event.stopPropagation(), void save())}>
      <Icon name={saved === undefined ? 'download' : 'check'} />
      {saved === undefined ? t('另存为…') : t('已保存')}
    </button>
  );
}

/** A picture over the whole window: Escape or a click closes it. `go`: to the others, with the arrow keys. `source`: its address, to be saved from. */
export function Over({ label, onClose, go, source, children }: { readonly label: string; readonly onClose: () => void; readonly go?: ((by: number) => void) | undefined; readonly source?: string | undefined; readonly children: ReactNode }) {
  const dialog = useRef<HTMLDivElement>(null);
  const now = useRef({ onClose, go });
  now.current = { onClose, go };
  useEffect(() => {
    const before = document.activeElement;
    dialog.current?.focus({ preventScroll: true });
    const key = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') now.current.onClose();
      else if (now.current.go !== undefined && event.key === 'ArrowRight') now.current.go(1);
      else if (now.current.go !== undefined && event.key === 'ArrowLeft') now.current.go(-1);
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      if (before instanceof HTMLElement) before.focus({ preventScroll: true });
    };
  }, []);
  return createPortal(
    // The page's own rows are above it in the tree: a click here is not theirs.
    <div ref={dialog} className="picture-view" role="dialog" aria-modal="true" aria-label={label} tabIndex={-1} onClick={(event) => (event.stopPropagation(), onClose())}>
      {children}
      {source === undefined ? null : <Save source={source} />}
    </div>,
    document.body,
  );
}

/** One of them over the whole window; the arrow keys and the two buttons go to the others. */
export function Viewer({ session, paths, first, onClose }: { readonly session: string; readonly paths: readonly string[]; readonly first: number; readonly onClose: () => void }) {
  const [at, setAt] = useState(first);
  const source = useSource(session, paths[at]);
  const many = paths.length > 1;
  const go = (by: number): void => setAt((now) => (now + by + paths.length) % paths.length);
  const step = (by: number, name: string, icon: 'left' | 'right') => (
    <button
      type="button"
      className={`picture-go ${icon}`}
      aria-label={name}
      title={name}
      onClick={(event) => {
        event.stopPropagation();
        go(by);
      }}
    >
      <Icon name={icon} />
    </button>
  );
  return (
    <Over label={many ? t('图片 {n} / {all}', { n: at + 1, all: paths.length }) : t('图片')} onClose={onClose} go={many ? go : undefined} source={source ?? undefined}>
      {typeof source === 'string' ? <img src={source} alt="" /> : source === null ? <span className="picture-none">{t('图片无法显示')}</span> : null}
      {many ? (
        <>
          {step(-1, t('上一张'), 'left')}
          {step(1, t('下一张'), 'right')}
          <span className="picture-at" aria-hidden="true">
            {at + 1} / {paths.length}
          </span>
        </>
      ) : null}
    </Over>
  );
}

export function KeptPictures({ session, paths }: { readonly session: string; readonly paths: readonly string[] }) {
  const [open, setOpen] = useState<number | undefined>();
  if (paths.length === 0) return null;
  return (
    <div className={paths.length > 1 ? 'kept-pictures several' : 'kept-pictures'}>
      {paths.map((path, at) => (
        <Thumb key={`${String(at)}:${path}`} session={session} path={path} onOpen={() => setOpen(at)} />
      ))}
      {open === undefined ? null : <Viewer session={session} paths={paths} first={open} onClose={() => setOpen(undefined)} />}
    </div>
  );
}
