/** The page's worker gives back what is made at once and what takes a while, each under its own number. */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Asked {
  readonly id: number;
  readonly kind: string;
  readonly ask: unknown;
}
const drawn: { readonly width: number; readonly height: number; readonly type: string }[] = [];
let given: { readonly id: number; readonly given: unknown }[] = [];
let ask: (one: Asked) => void;
let opened = { width: 1000, height: 500 };
/** How heavy a file of so many points is, in the stand-in. */
let weighs = (_points: number, _type: string): number => 1;

class Canvas {
  readonly width: number;
  readonly height: number;
  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
  }
  getContext(): unknown {
    return { fillRect: () => undefined, drawImage: () => undefined };
  }
  async convertToBlob({ type }: { readonly type: string }): Promise<Blob> {
    drawn.push({ width: this.width, height: this.height, type });
    return new Blob([new Uint8Array(weighs(this.width * this.height, type))], { type });
  }
}

beforeEach(async () => {
  drawn.length = 0;
  given = [];
  opened = { width: 1000, height: 500 };
  weighs = () => 1;
  const scope: { onmessage?: (event: { readonly data: Asked }) => void; postMessage(one: { readonly id: number; readonly given: unknown }): void } = { postMessage: (one) => void given.push(one) };
  vi.stubGlobal('self', scope);
  vi.stubGlobal('OffscreenCanvas', Canvas);
  vi.stubGlobal('createImageBitmap', async (from: Blob) => {
    if (from.size === 0) throw new Error('no picture');
    return { ...opened, close: () => undefined };
  });
  vi.resetModules();
  await import('./engines/offpage.ts');
  ask = (data) => scope.onmessage!({ data });
});
afterEach(() => vi.unstubAllGlobals());

const answered = async (id: number): Promise<unknown> => {
  await vi.waitFor(() => expect(given.some((one) => one.id === id)).toBe(true));
  return given.find((one) => one.id === id)!.given;
};
const png = new Blob(['x'], { type: 'image/png' });

describe('the page’s worker', () => {
  it('makes a wallpaper whole and small; what is asked meanwhile is answered too', async () => {
    opened = { width: 7680, height: 4320 };
    ask({ id: 1, kind: 'wallpaper', ask: { picture: png } });
    ask({ id: 2, kind: 'diff', ask: { before: 'a', after: 'a' } });
    expect(await answered(2)).toBeInstanceOf(Array);
    expect(await answered(1)).toMatchObject({ width: 3840, height: 2160 });
    expect(drawn).toEqual([
      { width: 3840, height: 2160, type: 'image/jpeg' },
      { width: 320, height: 200, type: 'image/jpeg' },
    ]);
  });

  it('says of a wallpaper that it is too small, or no picture', async () => {
    opened = { width: 1000, height: 100 };
    ask({ id: 1, kind: 'wallpaper', ask: { picture: png } });
    ask({ id: 2, kind: 'wallpaper', ask: { picture: new Blob([]) } });
    expect(await answered(1)).toEqual({ why: 'small' });
    expect(await answered(2)).toEqual({ why: 'broken' });
  });

  it('keeps a picture a PNG while it is light enough, else a JPEG, smaller until it is; undefined when it cannot be drawn', async () => {
    const size = { width: 1000, height: 500 };
    ask({ id: 1, kind: 'lighter', ask: { picture: png, size, heaviest: 10 } });
    expect(await answered(1)).toMatchObject({ type: 'image/png' });
    drawn.length = 0;
    weighs = (points, type) => (type === 'image/png' ? 11 : points > 300_000 ? 11 : 10);
    ask({ id: 2, kind: 'lighter', ask: { picture: png, size, heaviest: 10 } });
    expect(await answered(2)).toMatchObject({ type: 'image/jpeg' });
    expect(drawn.map(({ width, type }) => `${String(width)} ${type}`)).toEqual(['1000 image/png', '1000 image/jpeg', '750 image/jpeg']);
    ask({ id: 3, kind: 'lighter', ask: { picture: new Blob([]), size, heaviest: 10 } });
    expect(await answered(3)).toBeUndefined();
  });

  it('makes a file of what the page has drawn, of the kind asked for, and lets go of the drawing; undefined when it cannot', async () => {
    const close = vi.fn();
    ask({ id: 1, kind: 'drawn', ask: { drawn: { width: 960, height: 600, close }, type: 'image/jpeg' } });
    expect(await answered(1)).toMatchObject({ type: 'image/jpeg' });
    ask({ id: 2, kind: 'drawn', ask: { drawn: { width: 960, height: 600, close }, type: 'image/png' } });
    expect(await answered(2)).toMatchObject({ type: 'image/png' });
    expect(drawn).toEqual([
      { width: 960, height: 600, type: 'image/jpeg' },
      { width: 960, height: 600, type: 'image/png' },
    ]);
    weighs = () => -1;
    ask({ id: 3, kind: 'drawn', ask: { drawn: { width: 960, height: 600, close }, type: 'image/png' } });
    expect(await answered(3)).toBeUndefined();
    expect(close).toHaveBeenCalledTimes(3);
  });

  it('stands a photograph up as the file says', async () => {
    opened = { width: 500, height: 1000 };
    ask({ id: 1, kind: 'lighter', ask: { picture: new Blob(['x'], { type: 'image/jpeg' }), size: { width: 1000, height: 500 }, heaviest: 10 } });
    await answered(1);
    expect(drawn).toEqual([{ width: 500, height: 1000, type: 'image/jpeg' }]);
  });
});
