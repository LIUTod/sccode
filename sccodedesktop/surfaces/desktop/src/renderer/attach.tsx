/**
 * Pictures and files on their way into the next words: a small picture or a card with
 * the kind and size for each, over the words; a veil over the whole window while files are dragged across it. A picture
 * too large for the model services is drawn smaller here before it goes, and the input says so.
 */

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import type { Attachment } from '@sccode/session/protocol';

import { fitted, kindOf, PICTURE_HEAVIEST, pictureSource } from './attachments.ts';
import { bridge } from './bridge.ts';
import { sizeOf } from './filechange.tsx';
import { t } from './i18n.ts';
import { goesAs, type Handed, type HandedElement, type HandedKept } from './handed.ts';
import { Icon } from './icons.tsx';
import { offPage } from './offpage.ts';
import { elementSaid, placeSaid } from './pointing.ts';
import { pictureHead } from './settings/imagesize.ts';

/** A picture or file waiting to go with the next words. */
export interface Pending {
  readonly key: string;
  readonly name: string;
  /** What goes to the agent; for a large picture, once it has been drawn smaller. */
  readonly attachment: Promise<Attachment> | Attachment;
  /** Shown small before it goes; absent: not a picture the agent is shown. */
  readonly preview?: string;
  readonly bytes?: number;
  /** It is too large as it is: a smaller one goes. */
  readonly shrinks?: boolean;
  /** An element of a page: how large it is and where from. Its facts are the attachment; its picture goes right after them. */
  readonly element?: { readonly place: string; readonly picture?: Attachment };
}

/** What the agent is shown as a picture; any other file it reads itself. */
const PICTURE = /\.(png|jpe?g|gif|webp)$/i;
const TYPES: Readonly<Record<string, string>> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp' };
export const nameOf = (path: string): string => path.split(/[\\/]/).at(-1) ?? path;
const typeOf = (name: string): string => TYPES[name.split('.').at(-1)?.toLowerCase() ?? ''] ?? '';

const base64Of = (blob: Blob): Promise<string> =>
  new Promise((done, failed) => {
    const reader = new FileReader();
    reader.onload = () => done(String(reader.result).replace(/^[^,]*,/, ''));
    reader.onerror = () => failed(reader.error ?? new Error('not read'));
    reader.readAsDataURL(blob);
  });

/** A picture drawn at a size the services take: a PNG stays one while it is light enough, else a JPEG on white. */
async function drawn(blob: Blob, name: string, size: { readonly width: number; readonly height: number }): Promise<Attachment> {
  const made = await offPage('lighter', { picture: blob, size, heaviest: PICTURE_HEAVIEST });
  if (made === undefined) throw new Error('not drawn');
  return { name: made.type === 'image/jpeg' ? `${name.replace(/\.[^.]*$/, '')}.jpg` : name, base64: await base64Of(made) };
}

let count = 0;
const keyFor = (name: string): string => `${name}-${String((count += 1))}`;

/** One picture, its bytes at hand; `path`: where it is on disk, and it goes by that unless it is too large. */
async function pictureOf(blob: Blob, name: string, path: string): Promise<Pending> {
  const head = pictureHead(new Uint8Array(await blob.slice(0, 262_144).arrayBuffer()));
  const size = head === undefined ? undefined : fitted({ width: head.width, height: head.height, bytes: blob.size });
  const whole = async (): Promise<Attachment> => (path === '' ? { name, base64: await base64Of(blob) } : { path });
  return {
    key: path === '' ? keyFor(name) : path,
    name,
    bytes: blob.size,
    preview: URL.createObjectURL(blob),
    // One that cannot be drawn goes as it is: the service says what is wrong with it.
    attachment: size === undefined ? whole() : drawn(blob, name, size).catch(whole),
    ...(size === undefined ? {} : { shrinks: true }),
  };
}

/** What was pasted or dropped: a file with a place on disk goes by its path; one without, by its bytes. */
export function pendingOf(files: readonly File[]): Promise<Pending[]> {
  return Promise.all(
    files.map(async (file, at): Promise<Pending> => {
      const path = bridge.pathOf(file);
      const name = path !== '' ? nameOf(path) : file.name !== '' ? file.name : t('截图 {n}.{ext}', { n: at + 1, ext: file.type.split('/')[1] ?? 'png' });
      if (PICTURE.test(name)) return pictureOf(file, name, path);
      return { key: path === '' ? keyFor(name) : path, name, bytes: file.size, attachment: path === '' ? { name, base64: await base64Of(file) } : { path } };
    }),
  );
}

/** The files a drop or the clipboard brings, and the places of the folders among them, which have nothing to send. */
export function broughtBy(data: DataTransfer): { readonly files: readonly File[]; readonly folders: readonly string[] } {
  const items = [...data.items].filter((item) => item.kind === 'file');
  const isFolder = (at: number): boolean => items[at]?.webkitGetAsEntry()?.isDirectory === true;
  const all = [...data.files];
  return { files: all.filter((_, at) => !isFolder(at)), folders: all.filter((_, at) => isFolder(at)).map((one) => bridge.pathOf(one)).filter((place) => place !== '') };
}
/** Whether the picture on the clipboard is one of the words beside it, as cells and pieces of a document are copied: the words are what was copied. Beside a picture itself stands, at most, its address. */
export function isOfWords(data: DataTransfer): boolean {
  const words = data.getData('text/plain').trim();
  const address = /^[a-z][a-z\d+.-]*:\S+$/i.test(words) && !/<table/i.test(data.getData('text/html'));
  return words !== '' && !address && [...data.files].every((one) => bridge.pathOf(one) === '');
}

/** What was chosen in the system's dialog: only paths come from there, so the main process says how large they are. */
export async function chosenOf(paths: readonly string[]): Promise<Pending[]> {
  return Promise.all(
    paths.map(async (path): Promise<Pending> => {
      const name = nameOf(path);
      const looked = (await bridge.call('side.look', path, PICTURE.test(name))) as { readonly bytes: number; readonly picture?: Uint8Array } | undefined;
      if (looked?.picture !== undefined) return pictureOf(new Blob([looked.picture as BlobPart], { type: typeOf(name) }), name, path);
      return { key: path, name, attachment: { path }, ...(looked === undefined ? {} : { bytes: looked.bytes }) };
    }),
  );
}

/** What another part of the window handed over (`handed.ts`). */
export function givenOf(item: Handed | HandedElement | HandedKept): Pending {
  if ('kept' in item) return { key: `${item.session}/${item.kept}`, name: item.name, attachment: goesAs(item), ...(item.source === undefined ? {} : { preview: item.source }), ...(item.bytes === undefined ? {} : { bytes: item.bytes }) };
  if (!('text' in item)) return { key: keyFor(item.name), name: item.name, attachment: item, bytes: Math.floor((item.base64.length * 3) / 4) };
  const { name, text, picture } = item;
  const preview = picture === undefined ? undefined : pictureSource(picture.name, picture.base64);
  return { key: keyFor(name), name: elementSaid(name), attachment: { name, text }, element: { place: placeSaid(text), ...(picture === undefined ? {} : { picture }) }, ...(preview === undefined ? {} : { preview }) };
}
/** All that goes with the words, in the order it is shown. */
export const goingOf = async (items: readonly Pending[]): Promise<readonly Attachment[]> => (await Promise.all(items.map(async (item) => [await item.attachment, ...(item.element?.picture === undefined ? [] : [item.element.picture])]))).flat();

/** What is not going after all is let go of. */
export function letGo(items: readonly Pending[]): void {
  for (const item of items) if (item.preview !== undefined) URL.revokeObjectURL(item.preview);
}

/** Shown as itself, not as a card with its name. */
const isPicture = (item: Pending): boolean => item.preview !== undefined && item.element === undefined;

/** What waits to go, over the words, the pictures first; `blind`: the model it goes to is known to take no pictures, or the names of those of several sessions of which that is known. */
export function Rail({ items, blind, onRemove }: { readonly items: readonly Pending[]; readonly blind: boolean | readonly string[]; readonly onRemove: (key: string) => void }) {
  if (items.length === 0) return null;
  const unseen = (typeof blind === 'boolean' ? blind : blind.length > 0) && items.some((item) => item.preview !== undefined);
  const large = unseen ? [] : items.filter((item) => item.shrinks === true);
  return (
    <>
      <div className="with-rail" role="list" aria-label={t('附件')}>
        {[...items.filter(isPicture), ...items.filter((item) => !isPicture(item))].map((item) => {
          const kind = kindOf(item.name);
          return (
            <div key={item.key} role="listitem" className={item.element !== undefined ? 'with-file with-element' : item.preview === undefined ? 'with-file' : 'with-picture'} title={item.name}>
              {item.element !== undefined ? (
                <>
                  <span className="ic">{item.preview === undefined ? <Icon name="pick" /> : <img src={item.preview} alt="" draggable={false} />}</span>
                  <span className="t">
                    <span>{item.name}</span>
                    <small>{item.element.place}</small>
                  </span>
                </>
              ) : item.preview !== undefined ? (
                <img src={item.preview} alt={item.name} draggable={false} />
              ) : (
                <>
                  <span className="ic">{kind === '' ? <Icon name="doc" /> : kind}</span>
                  <span className="t">
                    <span>{item.name}</span>
                    {item.bytes === undefined ? null : <small>{sizeOf(item.bytes)}</small>}
                  </span>
                </>
              )}
              <button type="button" className="off" aria-label={t('移除 {name}', { name: item.name })} title={t('移除')} onMouseDown={(event) => event.preventDefault()} onClick={() => onRemove(item.key)}>
                <Icon name="x" />
              </button>
            </div>
          );
        })}
      </div>
      {unseen ? <p className="shrink-note unseen">{typeof blind === 'boolean' ? t('当前模型不支持读取图片，发送时以文件名和路径代替') : t('{names} 的模型不支持读取图片，发送时以文件名和路径代替', { names: blind.map((name) => t('「{name}」', { name })).join('') })}</p> : null}
      {large.length === 0 ? null : <p className="shrink-note">{large.length === 1 ? t('{name} 较大，发送时将缩小', { name: large[0]!.name }) : t('{n} 张图片较大，发送时将缩小', { n: large.length })}</p>}
    </>
  );
}

/** How long after the last sign of a drag it is over: the pointer went into a page of its own, or the drag was given up. */
const GONE_MS = 600;

/** Files dragged across the window, wherever they are: let go, they are taken. */
export function DropVeil({ off, bench, onFiles, onFolder }: { readonly off: boolean; /** Over the workbench: a new session begins with them. */ readonly bench: boolean; readonly onFiles: (files: readonly File[]) => void; readonly onFolder: (path: string) => void }) {
  const [over, setOver] = useState(false);
  const how = useRef({ off, onFiles, onFolder });
  how.current = { off, onFiles, onFolder };
  useEffect(() => {
    let timer: number | undefined;
    const end = (): void => {
      window.clearTimeout(timer);
      setOver(false);
    };
    const holds = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') === true;
    const moving = (event: DragEvent): void => {
      if (!holds(event)) return;
      // A part of the window that takes files itself (a background in the settings) has said so already.
      if (event.defaultPrevented || how.current.off) return end();
      event.preventDefault();
      event.dataTransfer!.dropEffect = 'copy';
      setOver(true);
      window.clearTimeout(timer);
      timer = window.setTimeout(end, GONE_MS);
    };
    const left = (event: DragEvent): void => void (event.relatedTarget === null && end());
    const dropped = (event: DragEvent): void => {
      end();
      if (!holds(event) || event.defaultPrevented) return;
      // Never the window's own answer to a file, which is to open it in place of the page.
      event.preventDefault();
      if (how.current.off) return;
      const { files, folders } = broughtBy(event.dataTransfer!);
      folders.forEach((place) => how.current.onFolder(place));
      if (files.length > 0) how.current.onFiles(files);
    };
    window.addEventListener('dragenter', moving);
    window.addEventListener('dragover', moving);
    window.addEventListener('dragleave', left);
    window.addEventListener('drop', dropped);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener('dragenter', moving);
      window.removeEventListener('dragover', moving);
      window.removeEventListener('dragleave', left);
      window.removeEventListener('drop', dropped);
    };
  }, []);
  if (!over) return null;
  return createPortal(
    <div className="drop-veil" role="status">
      <div className="drop-box">
        <Icon name="export" />
        <span>{bench ? t('松开以新建会话') : t('松开以添加图片或文件')}</span>
        <small>{bench ? t('文件夹作为项目打开；图片和文件放入输入框') : t('图片和文件随下一条消息发送')}</small>
      </div>
    </div>,
    document.body,
  );
}
