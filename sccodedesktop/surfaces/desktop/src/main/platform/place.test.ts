/** Where the window opens: on the display it was on, on what is left when that one is gone, inside a small one. */

import { describe, expect, it } from 'vitest';

import { placeOn, type Area } from './place.ts';

const main: Area = { x: 0, y: 25, width: 1920, height: 1015 };
const right: Area = { x: 1920, y: 0, width: 2560, height: 1400 };
const left: Area = { x: -1280, y: 0, width: 1280, height: 984 };

describe('the first time', () => {
  it('its own size where there is room', () => {
    expect(placeOn(undefined, [main])).toEqual({ width: 1000, height: 860, maximized: false });
  });

  it('no larger than the display: a 1366×768 laptop, and 1920×1080 at 150%, both without the taskbar', () => {
    expect(placeOn(undefined, [{ x: 0, y: 0, width: 1366, height: 728 }])).toMatchObject({ width: 1000, height: 728 });
    expect(placeOn(undefined, [{ x: 0, y: 0, width: 1280, height: 672 }])).toMatchObject({ width: 1000, height: 672 });
  });

  it('a file that is not a place is none', () => {
    for (const kept of [null, 3, 'x', [], {}, { x: 1, y: 1 }, { x: 1, y: 1, width: 'wide', height: 900 }, { x: 0, y: 30, width: 10, height: 10 }]) expect(placeOn(kept, [main])).toEqual({ width: 1000, height: 860, maximized: false });
  });
});

describe('where it was', () => {
  const kept = { x: 2100, y: 60, width: 1500, height: 1200, maximized: false };

  it('the same again, on a second display, left of the main one as well', () => {
    expect(placeOn(kept, [main, right])).toEqual(kept);
    expect(placeOn({ ...kept, x: -1200, width: 900, height: 800 }, [main, left])).toMatchObject({ x: -1200, y: 60, width: 900, height: 800 });
  });

  it('that display unplugged: the middle of the main one, its size kept as far as there is room, maximized if it was', () => {
    expect(placeOn(kept, [main])).toEqual({ width: 1500, height: 1015, maximized: false });
    expect(placeOn({ ...kept, maximized: true }, [main])).toMatchObject({ maximized: true });
    expect(placeOn(kept, [main]).x).toBeUndefined();
  });

  it('partly off a display: left there while the title bar can be taken hold of, not when it cannot', () => {
    expect(placeOn({ x: 1800, y: 100, width: 1000, height: 800 }, [main])).toMatchObject({ x: 1800, y: 100 });
    expect(placeOn({ x: 1880, y: 100, width: 1000, height: 800 }, [main]).x).toBeUndefined();
    expect(placeOn({ x: 100, y: 1000, width: 1000, height: 800 }, [main]).x).toBeUndefined();
    expect(placeOn({ x: 100, y: -400, width: 1000, height: 800 }, [main]).x).toBeUndefined();
  });

  it('the same display with less room, by its scaling or resolution: made to fit, inside it', () => {
    expect(placeOn({ x: 300, y: 100, width: 1500, height: 1000 }, [{ x: 0, y: 0, width: 1280, height: 680 }])).toEqual({ x: 0, y: 0, width: 1280, height: 680, maximized: false });
    expect(placeOn({ x: 200, y: 200, width: 900, height: 900 }, [{ x: 0, y: 0, width: 1280, height: 680 }])).toMatchObject({ x: 200, y: 0, width: 900, height: 680 });
  });
});
