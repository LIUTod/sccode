/** A file's contents as a face shows them: what is text and in which encoding, what is a picture, what is too long. */

import { lstatSync, type Stats } from 'node:fs';
import { extname } from 'node:path';

import { textIn } from '@sccode/hands/encoding';

import { isBinary } from './textbytes.ts';

/** A file, or one side of a change: text; a picture as base64; or only how big it is (`big`: too long to show). */
export interface FileSide {
  readonly bytes: number;
  readonly text?: string;
  /** What the text is written in, when that is not UTF-8. */
  readonly encoding?: string;
  readonly base64?: string;
  readonly big?: true;
}

/** Text longer than this is not handed over. */
export const SIDE_BYTES = 2 * 1024 * 1024;
const PICTURE_BYTES = 12 * 1024 * 1024;
const PICTURES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.avif']);

const isPicture = (path: string): boolean => PICTURES.has(extname(path).toLowerCase());
/** The most bytes of a file at `path` that are read to be shown. */
export const mostOf = (path: string): number => (isPicture(path) ? PICTURE_BYTES : SIDE_BYTES);

/** A file's bytes as a face shows them (what counts as text: `textbytes.ts`). */
export function sideOf(bytes: Buffer, path: string): FileSide {
  const size = { bytes: bytes.length };
  if (isPicture(path)) return bytes.length > PICTURE_BYTES ? { ...size, big: true } : { ...size, base64: bytes.toString('base64') };
  if (isBinary(bytes)) return size;
  if (bytes.length > SIDE_BYTES) return { ...size, big: true };
  const read = textIn(bytes);
  return read === undefined ? size : { ...size, text: read.text, ...(read.encoding === 'utf-8' ? {} : { encoding: read.encoding }) };
}

/** What is at a path, a link as itself; undefined when nothing is, also where a file stands in place of a folder on the way to it. */
export function foundAt(path: string): Stats | undefined {
  try {
    return lstatSync(path);
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined;
    throw error;
  }
}

/** Which state of a file this is: another once it was written since, or is gone. */
export function stampOf(path: string): string {
  const found = foundAt(path);
  return found === undefined ? 'gone' : `${String(found.mtimeMs)}-${String(found.size)}-${found.mode.toString(8)}`;
}
