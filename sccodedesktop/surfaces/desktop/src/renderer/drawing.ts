/**
 * Pictures of the person's drawn at another size, and what the page has drawn, made files. It is work for the page's worker (`offpage.ts`):
 * on its own thread a page makes a file of a canvas only in its idle moments, which a busy one has seconds later.
 */

/** The longest side of a wallpaper kept: a screen's worth, and some to move about in. */
const LONGEST = 3840;
const SMALLEST = 240;
const SMALL = { width: 320, height: 200 };

export type WallpaperMade = { readonly whole: Blob; readonly small: Blob; readonly width: number; readonly height: number } | { readonly why: 'small' | 'broken' };

interface Part {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** As a JPEG lies on white: it has no see-through. */
function fileOf(from: ImageBitmap, width: number, height: number, how: { readonly type: 'image/png' } | { readonly type: 'image/jpeg'; readonly quality: number }, part: Part = { x: 0, y: 0, width: from.width, height: from.height }): Promise<Blob> {
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d')!;
  if (how.type === 'image/jpeg') {
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(from, part.x, part.y, part.width, part.height, 0, 0, width, height);
  return canvas.convertToBlob(how);
}

/** What the page has drawn, as a file; undefined when it cannot be made one. */
export async function fileOfDrawn(drawn: ImageBitmap, type: 'image/png' | 'image/jpeg'): Promise<Blob | undefined> {
  try {
    return await fileOf(drawn, drawn.width, drawn.height, type === 'image/png' ? { type } : { type, quality: 0.94 });
  } catch {
    return undefined;
  } finally {
    drawn.close();
  }
}

/** A picture as a wallpaper is kept: whole, and a small one of its middle, in the shape of the choices. */
export async function wallpaperOf(picture: Blob): Promise<WallpaperMade> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(picture, { imageOrientation: 'from-image' });
    if (Math.min(bitmap.width, bitmap.height) < SMALLEST) return { why: 'small' };
    const scale = Math.min(1, LONGEST / Math.max(bitmap.width, bitmap.height));
    const width = Math.round(bitmap.width * scale);
    const height = Math.round(bitmap.height * scale);
    const whole = await fileOf(bitmap, width, height, { type: 'image/jpeg', quality: 0.9 });
    const fit = Math.min(bitmap.width / SMALL.width, bitmap.height / SMALL.height);
    const middle = { x: (bitmap.width - SMALL.width * fit) / 2, y: (bitmap.height - SMALL.height * fit) / 2, width: SMALL.width * fit, height: SMALL.height * fit };
    const small = await fileOf(bitmap, SMALL.width, SMALL.height, { type: 'image/jpeg', quality: 0.82 }, middle);
    return { whole, small, width, height };
  } catch {
    return { why: 'broken' };
  } finally {
    bitmap?.close();
  }
}

/** A picture at a size the services take: a PNG stays one while it is light enough, else a JPEG. Undefined: it cannot be drawn. */
export async function lighter(picture: Blob, size: { readonly width: number; readonly height: number }, heaviest: number): Promise<Blob | undefined> {
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(picture, { imageOrientation: 'from-image' });
    // A photograph lying on its side in the file stands up here: the size follows it.
    const [width, height] = bitmap.width > bitmap.height === size.width > size.height ? [size.width, size.height] : [size.height, size.width];
    if (picture.type === 'image/png') {
      const png = await fileOf(bitmap, width, height, { type: 'image/png' });
      if (png.size <= heaviest) return png;
    }
    for (let share = 1; ; share *= 0.75) {
      const jpeg = await fileOf(bitmap, Math.max(1, Math.round(width * share)), Math.max(1, Math.round(height * share)), { type: 'image/jpeg', quality: 0.88 });
      if (jpeg.size <= heaviest || share < 0.1) return jpeg;
    }
  } catch {
    return undefined;
  } finally {
    bitmap?.close();
  }
}
