import { inflateSync } from 'node:zlib';

import { describe, expect, it } from 'vitest';

import { countIcon, mark, paint, png, trayIcon, type Picture } from './mark.ts';

const at = ({ width, rgba }: Picture, x: number, y: number): number[] => [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)];

describe('the mark, drawn by code', () => {
  it('is an arc open to the right with a dot in the opening, at any size', () => {
    for (const size of [16, 32, 100, 1000]) {
      const picture = paint(size, [{ shape: mark(), ink: [255, 255, 255, 1] }]);
      const cover = (x: number, y: number): number => at(picture, Math.floor((x / 20) * size), Math.floor((y / 20) * size))[3]!;
      expect(cover(3.8, 10)).toBeGreaterThan(200); // the arc's left
      expect(cover(10, 10)).toBe(0); // open inside
      expect(cover(16.3, 10)).toBeGreaterThan(200); // the dot
      expect(cover(18.9, 10)).toBe(0);
      expect(cover(15.9, 7.7)).toBeLessThan(60); // the opening, between the arc's end and the dot
    }
  });

  it('a template icon has shape only; what waits is a dot cut clear of the mark', () => {
    const plain = trayIcon(36, 'template', 0);
    const waits = trayIcon(36, 'template', 2);
    for (let i = 0; i < plain.rgba.length; i += 4) expect([...waits.rgba.subarray(i, i + 3)]).toEqual([0, 0, 0]);
    expect(at(waits, 30, 5)[3]).toBe(255);
    expect(at(plain, 30, 5)[3]).toBe(0);
    // The dot is in the waiting colour where the icon may have one.
    expect(at(trayIcon(32, 'dark', 2), 26, 5)).toEqual([245, 165, 36, 255]);
    expect(at(trayIcon(32, 'light', 2), 26, 5)).toEqual([194, 88, 10, 255]);
  });

  it('counted, what waits is a number on the icon, another for each up to nine; with nothing waiting, none', () => {
    const counted = Array.from({ length: 13 }, (_, count) => trayIcon(16, 'dark', count, true).rgba.toString('hex'));
    expect(new Set(counted.slice(0, 10)).size).toBe(10);
    expect(new Set(counted.slice(10)).size).toBe(1);
    expect(counted[0]).toBe(trayIcon(16, 'dark', 0).rgba.toString('hex'));
  });

  it('counts are different pictures, one for each number to nine, one for all above', () => {
    const pictures = Array.from({ length: 13 }, (_, count) => countIcon(16, count).rgba.toString('hex'));
    expect(new Set(pictures.slice(0, 10)).size).toBe(10);
    expect(new Set(pictures.slice(10)).size).toBe(1);
  });

  it('a PNG holds the same pixels', () => {
    const picture = trayIcon(16, 'dark', 2);
    const file = png(picture);
    expect(file.subarray(1, 4).toString()).toBe('PNG');
    const start = file.indexOf('IDAT') + 4;
    const rows = inflateSync(file.subarray(start, start + file.readUInt32BE(start - 8)));
    expect(rows).toHaveLength(16 * (16 * 4 + 1));
    expect(rows.subarray(1, 65)).toEqual(picture.rgba.subarray(0, 64));
  });
});
