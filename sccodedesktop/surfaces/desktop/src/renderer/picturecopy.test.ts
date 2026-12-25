import { describe, expect, it } from 'vitest';

import { pictureScale, pictureSize, putPicture } from './picturecopy.ts';

const fits = (width: number, height: number): boolean => width >= 1 && height >= 1 && Math.max(width, height) <= 65_535 && width * height <= 16_384 * 16_384;

describe('a drawing as a picture', () => {
  it('twice its size where that fits; else its longest side or its area is what a picture can have', () => {
    expect(pictureSize(300.2, 120, pictureScale(300.2, 120))).toEqual([601, 240]);
    for (const [width, height] of [[1200, 33_000], [33_000, 1200], [8500, 8500], [15_000, 6000], [1, 900_000], [8192, 8192], [16_383.6, 4096.2]] as const) {
      const size = pictureSize(width, height, pictureScale(width, height));
      expect([width, height, fits(...size)]).toEqual([width, height, true]);
      // As large as it may be, and in its own proportions.
      expect(Math.max(...size) / 65_535 > 0.99 || (size[0] * size[1]) / 16_384 ** 2 > 0.99 || pictureScale(width, height) === 2).toBe(true);
    }
    const [long, high] = pictureSize(1200, 33_000, pictureScale(1200, 33_000));
    expect(high / long).toBeCloseTo(33_000 / 1200, 1);
  });

  it('not made that large, it is made smaller; nothing made is not there', async () => {
    const asked: number[] = [];
    const picture = new Blob(['x']);
    const put: Blob[] = [];
    const from = (most: number) => async (width: number): Promise<Blob | null> => (asked.push(width), width <= most ? picture : null);
    expect(await putPicture(1000, 500, from(600), async (one) => void put.push(one))).toBe(true);
    expect([asked, put.length]).toEqual([[2000, 1000, 500], 1]);
    expect(await putPicture(1000, 500, from(0), async (one) => void put.push(one))).toBe(false);
    expect(put).toHaveLength(1);
  });

  it('refused by the clipboard: it is not there, and not asked again and again', async () => {
    let times = 0;
    const refuse = (name: string) => async (): Promise<void> => {
      times += 1;
      throw Object.assign(new Error('no'), { name });
    };
    const made = async (): Promise<Blob> => new Blob(['x']);
    expect(await putPicture(100, 100, made, refuse('NotAllowedError'))).toBe(false);
    expect(times).toBe(1);
    expect(await putPicture(100, 100, made, refuse('DataError'))).toBe(false);
    expect(times).toBe(5);
  });
});
