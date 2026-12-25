/** Where the small window opens: by the icon and inside the screen, whichever side the system's bar is on. */

import { describe, expect, it } from 'vitest';

import { heightOn, pressDoes, smallAt, type Display, type Rect } from './small.ts';

const rect = (x: number, y: number, width: number, height: number): Rect => ({ x, y, width, height });
/** A display and what its bar leaves of it. */
const display = (bounds: Rect, workArea: Rect): Display => ({ bounds, workArea });
const inside = (its: Rect, area: Rect): boolean => its.x >= area.x && its.y >= area.y && its.x + its.width <= area.x + area.width && its.y + its.height <= area.y + area.height;

const mac = display(rect(0, 0, 1512, 982), rect(0, 38, 1512, 944));
const windows = display(rect(0, 0, 1920, 1080), rect(0, 0, 1920, 1032));

describe('beside the icon', () => {
  it('macOS: under the menu bar, its middle under the icon’s', () => {
    expect(smallAt(rect(1100, 5, 30, 28), mac, { width: 344, height: 400 })).toEqual(rect(943, 46, 344, 400));
  });

  it('macOS: an icon near the screen’s end moves it no further than the edge', () => {
    expect(smallAt(rect(1480, 5, 30, 28), mac, { width: 344, height: 400 })).toEqual(rect(1160, 46, 344, 400));
  });

  it('Windows: over the taskbar at the bottom', () => {
    expect(smallAt(rect(1700, 1044, 24, 24), windows, { width: 344, height: 400 })).toEqual(rect(1540, 624, 344, 400));
  });

  it('Windows: a taskbar at the top, the left and the right', () => {
    expect(smallAt(rect(1700, 12, 24, 24), display(windows.bounds, rect(0, 48, 1920, 1032)), { width: 344, height: 400 })).toEqual(rect(1540, 56, 344, 400));
    expect(smallAt(rect(20, 1000, 24, 24), display(windows.bounds, rect(62, 0, 1858, 1080)), { width: 344, height: 400 })).toEqual(rect(70, 672, 344, 400));
    expect(smallAt(rect(1880, 1000, 24, 24), display(windows.bounds, rect(0, 0, 1858, 1080)), { width: 344, height: 400 })).toEqual(rect(1506, 672, 344, 400));
  });

  it('an icon among those folded away, over the taskbar: at the taskbar all the same', () => {
    expect(smallAt(rect(1650, 960, 24, 24), windows, { width: 344, height: 400 })).toEqual(rect(1490, 624, 344, 400));
  });

  it('a bar that hides itself leaves the whole screen: clear of the icon, which stands on the bar while it is out', () => {
    const whole = display(windows.bounds, windows.bounds);
    expect(smallAt(rect(1700, 1044, 24, 24), whole, { width: 344, height: 400 })).toEqual(rect(1540, 636, 344, 400));
    expect(smallAt(rect(1000, 4, 24, 24), whole, { width: 344, height: 400 })).toEqual(rect(840, 36, 344, 400));
  });

  it('another screen, left of the main one or scaled otherwise: on that screen', () => {
    const left = display(rect(-1280, 0, 1280, 720), rect(-1280, 0, 1280, 680));
    const its = smallAt(rect(-40, 690, 20, 20), left, { width: 344, height: 640 });
    expect(its).toEqual(rect(-352, 32, 344, 640));
    expect(inside(its, left.workArea)).toBe(true);
  });

  it('is inside what the bar leaves wherever the icon is said to be', () => {
    for (const x of [-500, 0, 900, 1919, 4000]) for (const y of [-500, 0, 500, 1079, 4000]) expect(inside(smallAt(rect(x, y, 24, 24), windows, { width: 344, height: 400 }), windows.workArea)).toBe(true);
  });
});

describe('its height', () => {
  it('as high as what is in it, up to a limit and to what the screen has', () => {
    expect(heightOn(mac, 312.4)).toBe(313);
    expect(heightOn(mac, 5000)).toBe(640);
    expect(heightOn(display(rect(0, 0, 1280, 600), rect(0, 0, 1280, 560)), 5000)).toBe(544);
    expect(heightOn(mac, 5000, 1.25)).toBe(800);
  });

  it('what is not a height is the least there is', () => {
    for (const said of [Number.NaN, -4, undefined, '300', Infinity]) expect(heightOn(mac, said)).toBe(80);
  });
});

describe('a press on the icon', () => {
  const now = 10_000;
  it('opens it, and closes it when it is open', () => {
    expect(pressDoes({ open: false, now })).toBe('open');
    expect(pressDoes({ open: true, now })).toBe('close');
  });

  it('the press that took the focus from it has closed it already: it does not open again', () => {
    expect(pressDoes({ open: false, now, left: { at: now - 80, onIcon: true } })).toBe('nothing');
    // Closed by a press elsewhere, or a while ago: another press.
    expect(pressDoes({ open: false, now, left: { at: now - 80, onIcon: false } })).toBe('open');
    expect(pressDoes({ open: false, now, left: { at: now - 3000, onIcon: true } })).toBe('open');
  });
});
