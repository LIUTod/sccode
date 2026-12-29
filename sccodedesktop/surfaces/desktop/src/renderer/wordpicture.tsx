/**
 * Pictures in an answer: one of the project's own files, read as the files window reads it (the main
 * process follows the path and keeps what is outside the project, the home and the keys closed), or one written into
 * the words themselves. A click opens it over the window. One too large to read is named, and opens with the system;
 * one that cannot be had says so. Those a turn made and its answer does not show stand under it (`MadePictures`).
 */

import { createContext, useContext, useEffect, useState } from 'react';

import { bridge } from './bridge.ts';
import { namesIn } from './changed.ts';
import { pictureOf, sizeOf } from './filechange.tsx';
import { WordsOf } from './filelinks.tsx';
import { pictureAt } from './fileplace.ts';
import { drawing } from './find.ts';
import { t } from './i18n.ts';
import { Icon } from './icons.tsx';
import { Over } from './pictures.tsx';
import type { FileView } from './projectfiles.ts';
import { actions } from './store.ts';

/** The words stand in a link: the link is what a press is for. */
export const InLink = createContext(false);

type Shown = { readonly kind: 'picture'; readonly source: string; readonly width: number; readonly height: number } | { readonly kind: 'big'; readonly bytes: number } | { readonly kind: 'none' };
const NONE: Shown = { kind: 'none' };

/** The largest one is drawn at in the words. */
const WIDEST = 640;
const TALLEST = 400;

/** Decoded before it is drawn: its place has its size from the first frame. */
async function measured(source: string): Promise<Shown> {
  const image = new Image();
  image.src = source;
  try {
    await image.decode();
  } catch {
    return NONE;
  }
  // A drawing that gives no size of its own is as wide as there is room for.
  return { kind: 'picture', source, width: image.naturalWidth || WIDEST, height: image.naturalHeight || TALLEST };
}

const read = async (project: string, path: string): Promise<Shown & { readonly changed?: number }> => {
  const view = (await bridge.call('changes.read', project, path)) as FileView;
  if (view.big === true) return { kind: 'big', bytes: view.bytes };
  // A drawing in words (SVG) runs nothing and reaches nothing as a picture.
  const source = view.base64 !== undefined ? pictureOf(view, path) : view.text !== undefined && /\.svg$/i.test(path) ? `data:image/svg+xml;charset=utf-8,${encodeURIComponent(view.text)}` : undefined;
  return source === undefined ? NONE : { ...(await measured(source)), changed: view.changed };
};

/** Seen before: a row that comes back to the page has its picture at once. Read again after a while: a file changes. */
const seen = new Map<string, { readonly at: number; readonly shown: Shown & { readonly changed?: number } }>();
/** At most so many letters of addresses, all together: the oldest go first. */
const REMEMBERED = 64 * 1024 * 1024;
const AGAIN_MS = 5000;

function remember(key: string, shown: Shown & { readonly changed?: number }): void {
  seen.delete(key);
  seen.set(key, { at: performance.now(), shown });
  let held = 0;
  for (const [name, one] of [...seen].reverse()) {
    held += one.shown.kind === 'picture' ? one.shown.source.length : 0;
    if (held > REMEMBERED && name !== key) seen.delete(name);
  }
}

/** The file `path` of the project; `within`: the address of one that is in the words themselves. Undefined while it is read. */
function useShown(project: string, path: string | undefined, within?: string): Shown | undefined {
  const key = within ?? `${project}\n${path ?? ''}`;
  const [found, setFound] = useState<{ readonly key: string; readonly shown: Shown } | undefined>();
  useEffect(() => {
    const had = seen.get(key);
    if (had !== undefined && (within !== undefined || performance.now() - had.at < AGAIN_MS)) return;
    if (within === undefined && path === undefined) return;
    let live = true;
    void (within !== undefined ? measured(within) : read(project, path!)).catch((): Shown => NONE).then((shown: Shown & { readonly changed?: number }) => {
      const same = had !== undefined && had.shown.kind === shown.kind && had.shown.changed === shown.changed;
      remember(key, same ? had.shown : shown);
      if (live && !same) setFound({ key, shown });
    });
    return () => {
      live = false;
    };
  }, [key]);
  return within === undefined && path === undefined ? NONE : found?.key === key ? found.shown : seen.get(key)?.shown;
}

/** One as large as there is room for, never larger than it is; a click opens it over the window. */
function Opens({ shown, alt, title, widest = WIDEST, tallest = TALLEST }: { readonly shown: Shown & { readonly kind: 'picture' }; readonly alt: string; readonly title: string | undefined; readonly widest?: number; readonly tallest?: number }) {
  const [open, setOpen] = useState(false);
  const linked = useContext(InLink);
  const scale = Math.min(1, widest / shown.width, tallest / shown.height);
  const picture = <img ref={linked ? drawing(() => alt) : undefined} className="md-img" src={shown.source} alt={alt} style={{ width: Math.max(1, Math.round(shown.width * scale)), aspectRatio: `${String(shown.width)} / ${String(shown.height)}` }} />;
  if (linked) return picture;
  return (
    <>
      <button ref={drawing(() => alt)} type="button" className="picture-open in-words" aria-label={alt === '' ? t('查看大图') : `${alt} · ${t('查看大图')}`} title={title ?? t('查看大图')} onClick={() => setOpen(true)}>
        {picture}
      </button>
      {open ? (
        <Over label={alt === '' ? t('图片') : alt} onClose={() => setOpen(false)} source={shown.source}>
          <img src={shown.source} alt={alt} />
        </Over>
      ) : null}
    </>
  );
}

/** At most so many are shown; all are in the list of the turn's files. */
const TOGETHER = 4;

function Made({ project, path, alone }: { readonly project: string; readonly path: string; readonly alone: boolean }) {
  const shown = useShown(project, path);
  // Gone since, or too large to read: the list below says it.
  return shown?.kind === 'picture' ? <Opens shown={shown} alt={namesIn(path).name} title={path} {...(alone ? {} : { widest: 312, tallest: 234 })} /> : null;
}

/** The pictures a turn made, under its answer: one as large as in the words, several beside each other. */
export function MadePictures({ project, paths }: { readonly project: string; readonly paths: readonly string[] }) {
  if (paths.length === 0) return null;
  return (
    <div className="made-pictures">
      {paths.slice(0, TOGETHER).map((path) => (
        <Made key={path} project={project} path={path} alone={paths.length === 1} />
      ))}
    </div>
  );
}

export function WordPicture({ address, alt }: { readonly address: string; readonly alt: string }) {
  const project = useContext(WordsOf)?.project ?? '';
  const within = /^(?:data|blob):/i.test(address);
  const path = within || project === '' ? undefined : pictureAt(address, project);
  const shown = useShown(project, path, within ? address : undefined);
  const linked = useContext(InLink);
  if (shown?.kind === 'picture') return <Opens shown={shown} alt={alt} title={path} />;
  const name = path === undefined ? '' : namesIn(path).name;
  const launch = (): void =>
    void bridge.call('changes.open', project, path).catch((error: unknown) => actions.fail(t('未能打开文件'), error instanceof Error ? error.message : String(error)));
  return (
    <span ref={drawing(() => alt)} className="md-img-link of-file" title={path ?? (/^data:/i.test(address) ? undefined : address)}>
      <Icon name="image" />
      <span>{shown?.kind === 'big' ? name : alt === '' ? name || t('图片') : alt}</span>
      {shown === undefined ? null : <small>{shown.kind === 'big' ? sizeOf(shown.bytes) : t('图片无法显示')}</small>}
      {shown?.kind === 'big' && !linked ? (
        <button type="button" className="link" data-act="open" onClick={launch}>
          {t('打开')}
        </button>
      ) : null}
    </span>
  );
}
