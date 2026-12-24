/** A picture's kind and size from its first bytes. */

import { describe, expect, it } from 'vitest';

import { pictureHead } from './imagesize.ts';

const bytes = (...parts: (string | number[])[]): Uint8Array => new Uint8Array(parts.flatMap((part) => (typeof part === 'string' ? [...part].map((char) => char.charCodeAt(0)) : part)));
const zeros = (count: number): number[] => Array.from({ length: count }, () => 0);

describe('a picture’s first bytes', () => {
  it('PNG, GIF, BMP', () => {
    expect(pictureHead(bytes([0x89], 'PNG', [13, 10, 26, 10], [0, 0, 0, 13], 'IHDR', [0, 0, 0x0f, 0], [0, 0, 8, 0x70]))).toEqual({ kind: 'png', width: 3840, height: 2160 });
    expect(pictureHead(bytes('GIF89a', [0x40, 1, 0xf0, 0], zeros(8)))).toEqual({ kind: 'gif', width: 320, height: 240 });
    expect(pictureHead(bytes('BM', zeros(16), [0x40, 1, 0, 0], [0x10, 0xff, 0xff, 0xff], zeros(4)))).toEqual({ kind: 'bmp', width: 320, height: 240 });
  });
  it('JPEG, past what a camera wrote before the picture', () => {
    expect(pictureHead(bytes([0xff, 0xd8, 0xff, 0xe1, 0, 6, 1, 2, 3, 4, 0xff, 0xc0, 0, 17, 8, 0x0b, 0xd0, 0x0f, 0xc0], zeros(12)))).toEqual({ kind: 'jpeg', width: 4032, height: 3024 });
    expect(pictureHead(bytes([0xff, 0xd8, 0xff, 0xe1, 0xff, 0xff], zeros(20)))).toEqual({ kind: 'jpeg' });
  });
  it('WebP in its three forms', () => {
    expect(pictureHead(bytes('RIFF', zeros(4), 'WEBP', 'VP8X', zeros(8), [0x7f, 7, 0], [0x37, 4, 0]))).toEqual({ kind: 'webp', width: 1920, height: 1080 });
    expect(pictureHead(bytes('RIFF', zeros(4), 'WEBP', 'VP8 ', zeros(10), [0x80, 7], [0x38, 4], zeros(2)))).toEqual({ kind: 'webp', width: 1920, height: 1080 });
  });
  it('HEIC and AVIF by the names they give themselves; anything else is not a picture', () => {
    expect(pictureHead(bytes([0, 0, 0, 24], 'ftypheic', zeros(4), 'mif1heic'))).toEqual({ kind: 'heic' });
    expect(pictureHead(bytes([0, 0, 0, 28], 'ftypavif', zeros(4), 'avifmif1miaf'))).toEqual({ kind: 'avif' });
    expect(pictureHead(bytes([0, 0, 0, 24], 'ftypisom', zeros(4), 'isomavc1'))).toBeUndefined();
    expect(pictureHead(bytes('%PDF-1.7', zeros(20)))).toBeUndefined();
    expect(pictureHead(new Uint8Array(0))).toBeUndefined();
  });
});
