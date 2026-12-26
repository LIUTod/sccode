import { describe, expect, it } from 'vitest';

import { copiedAnew, pictureScale, pictureSize, putPicture } from './picturecopy.ts';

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

  it('never made, or never taken, it is said not to be there after a while; made only then, it is not put there any more', async () => {
    const put: Blob[] = [];
    const keep = async (one: Blob): Promise<void> => void put.push(one);
    let given: ((picture: Blob) => void) | undefined;
    let stopped = false;
    const slow = (_width: number, _height: number, over: AbortSignal): Promise<Blob | null> => {
      over.addEventListener('abort', () => (stopped = true));
      return new Promise((done) => (given = done));
    };
    expect(await putPicture(100, 100, slow, keep, 20)).toBe(false);
    expect(stopped).toBe(true);
    given!(new Blob(['late']));
    await new Promise((done) => setTimeout(done, 5));
    expect(put).toEqual([]);
    expect(await putPicture(100, 100, async () => new Blob(['x']), () => new Promise(() => undefined), 20)).toBe(false);
  });

  it('what was copied last stays: a picture still being made does not take its place, whether words or another picture', async () => {
    const put: string[] = [];
    const making = (): { readonly made: () => Promise<Blob>; done: () => void } => {
      let done = (): void => undefined;
      const ready = new Promise<Blob>((give) => (done = () => give(new Blob(['x']))));
      return { made: () => ready, done: () => done() };
    };
    const keep = (name: string) => async (): Promise<void> => void put.push(name);
    const [first, second, third] = [making(), making(), making()];
    const one = putPicture(100, 100, first.made, keep('first'));
    const two = putPicture(100, 100, second.made, keep('second'));
    second.done();
    expect(await two).toBe(true);
    first.done();
    expect(await one).toBe(false);
    const three = putPicture(100, 100, third.made, keep('third'));
    copiedAnew();
    third.done();
    expect(await three).toBe(false);
    expect(put).toEqual(['second']);
  });
});
