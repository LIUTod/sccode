/**
 * A picture of the person's taken in as a background: read, made a sensible size, and handed to the main process to be
 * kept (`main/areas/settings.ts`), so it stays when the original moves. What cannot be used says why.
 */

import { bridge } from '../bridge.ts';
import { offPage } from '../offpage.ts';
import { pictureHead } from './imagesize.ts';

/** Why a picture was not taken. */
export type PictureWhy = 'format' | 'heic' | 'big' | 'huge' | 'small' | 'broken' | 'not-kept';
export type Taken = { readonly id: string; readonly width: number; readonly height: number } | { readonly why: PictureWhy };

const MOST_BYTES = 120 * 1_048_576;
/** Beyond this many points a picture is not opened: decoded, it would take gigabytes. */
const MOST_POINTS = 150_000_000;

export async function takePicture(file: File): Promise<Taken> {
  if (file.size > MOST_BYTES) return { why: 'big' };
  const head = pictureHead(new Uint8Array(await file.slice(0, 262_144).arrayBuffer()));
  if (head === undefined) return { why: 'format' };
  if ((head.width ?? 0) * (head.height ?? 0) > MOST_POINTS) return { why: 'huge' };
  let blob: Blob = file;
  if (head.kind === 'heic') {
    // The page cannot read it; some systems can. The main process asks the system, by the file's place on disk.
    const path = bridge.pathOf(file);
    const given = path === '' ? undefined : await bridge.call('settings.read-heic', path);
    if (!(given instanceof Uint8Array)) return { why: 'heic' };
    blob = new Blob([given as BlobPart], { type: 'image/png' });
  }
  const made = await offPage('wallpaper', { picture: blob });
  if ('why' in made) return made;
  const [whole, small] = await Promise.all([made.whole, made.small].map(async (one) => new Uint8Array(await one.arrayBuffer())));
  const id = await bridge.call('settings.keep-picture', whole, small);
  return typeof id === 'string' ? { id, width: made.width, height: made.height } : { why: 'not-kept' };
}
