/**
 * What a picture file is and how large, from its first bytes, before anything decodes it: a picture of hundreds of
 * millions of points would take the page down with it, and one in a format the page cannot read goes another way.
 */

export type PictureKind = 'png' | 'jpeg' | 'gif' | 'webp' | 'bmp' | 'avif' | 'heic';
export interface PictureHead {
  readonly kind: PictureKind;
  /** Absent: its size is not said where this looks. */
  readonly width?: number;
  readonly height?: number;
}

const ascii = (bytes: Uint8Array, from: number, count: number): string => String.fromCharCode(...bytes.subarray(from, from + count));

export function pictureHead(bytes: Uint8Array): PictureHead | undefined {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const has = (count: number): boolean => bytes.length >= count;
  if (has(24) && ascii(bytes, 1, 3) === 'PNG') return { kind: 'png', width: view.getUint32(16), height: view.getUint32(20) };
  if (has(10) && ascii(bytes, 0, 3) === 'GIF') return { kind: 'gif', width: view.getUint16(6, true), height: view.getUint16(8, true) };
  if (has(26) && ascii(bytes, 0, 2) === 'BM') return { kind: 'bmp', width: view.getInt32(18, true), height: Math.abs(view.getInt32(22, true)) };
  if (has(30) && ascii(bytes, 0, 4) === 'RIFF' && ascii(bytes, 8, 4) === 'WEBP') {
    const form = ascii(bytes, 12, 4);
    if (form === 'VP8X') return { kind: 'webp', width: 1 + (view.getUint32(24, true) & 0xffffff), height: 1 + ((view.getUint32(26, true) >> 8) & 0xffffff) };
    if (form === 'VP8 ') return { kind: 'webp', width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
    if (form === 'VP8L') {
      const packed = view.getUint32(21, true);
      return { kind: 'webp', width: 1 + (packed & 0x3fff), height: 1 + ((packed >> 14) & 0x3fff) };
    }
    return { kind: 'webp' };
  }
  if (has(12) && ascii(bytes, 4, 4) === 'ftyp') {
    // The brands a file of this family names itself by, the first and the compatible ones after it.
    const brands = ascii(bytes, 8, Math.min(bytes.length - 8, Math.max(0, view.getUint32(0) - 8), 64));
    if (/avif|avis/.test(brands)) return { kind: 'avif' };
    if (/heic|heix|hevc|hevx|heim|heis|mif1|msf1/.test(brands)) return { kind: 'heic' };
    return undefined;
  }
  if (has(4) && bytes[0] === 0xff && bytes[1] === 0xd8) {
    // Along the segments to the one that begins the picture; what a camera adds before it can be long.
    for (let at = 2; at + 9 < bytes.length; ) {
      if (bytes[at] !== 0xff) break;
      const marker = bytes[at + 1]!;
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { kind: 'jpeg', width: view.getUint16(at + 7), height: view.getUint16(at + 5) };
      at += marker === 0xff ? 1 : 2 + view.getUint16(at + 2);
    }
    return { kind: 'jpeg' };
  }
  return undefined;
}
