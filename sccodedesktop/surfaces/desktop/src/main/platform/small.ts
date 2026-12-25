/**
 * Where the small window of the system's bar opens, how high it is, and what a press on the icon does to it. Everything
 * here is plain numbers to plain numbers, in the system's points; the window itself is in `smallwindow.ts`.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
/** A screen: all of it, and what the system's bars leave. */
export interface Display {
  readonly bounds: Rect;
  readonly workArea: Rect;
}

/** As wide as the page draws it, at its own size. */
export const WIDTH = 344;
/** The room between it and the bar, and the screen's edges. */
const GAP = 8;
const LEAST = 80;
const MOST = 640;

const between = (value: number, low: number, high: number): number => Math.round(Math.max(low, Math.min(value, high)));

/** The side of the screen the system's bar is on: where the icon lies outside what the bars leave, or the edge nearest to it. */
function sideOf(x: number, y: number, { bounds, workArea }: Display): 'top' | 'bottom' | 'left' | 'right' {
  if (y < workArea.y) return 'top';
  if (y > workArea.y + workArea.height) return 'bottom';
  if (x < workArea.x) return 'left';
  if (x > workArea.x + workArea.width) return 'right';
  const far = { bottom: bounds.y + bounds.height - y, top: y - bounds.y, right: bounds.x + bounds.width - x, left: x - bounds.x };
  return (['bottom', 'top', 'right', 'left'] as const).reduce((near, side) => (far[side] < far[near] ? side : near));
}

/** Beside the bar the icon is on, its middle at the icon's, and all of it in what the bars leave. */
export function smallAt(icon: Rect, display: Display, { width, height }: { readonly width: number; readonly height: number }): Rect {
  const { bounds, workArea } = display;
  const [x, y] = [icon.x + icon.width / 2, icon.y + icon.height / 2];
  const side = sideOf(x, y, display);
  const [right, bottom] = [workArea.x + workArea.width, workArea.y + workArea.height];
  // A bar that hides itself takes nothing from the screen, and is out while the icon is pressed: clear of the icon then.
  const edge = {
    top: workArea.y > bounds.y ? workArea.y : icon.y + icon.height,
    bottom: bottom < bounds.y + bounds.height ? bottom : icon.y,
    left: workArea.x > bounds.x ? workArea.x : icon.x + icon.width,
    right: right < bounds.x + bounds.width ? right : icon.x,
  }[side];
  const at = {
    top: { x: x - width / 2, y: edge + GAP },
    bottom: { x: x - width / 2, y: edge - GAP - height },
    left: { x: edge + GAP, y: y - height / 2 },
    right: { x: edge - GAP - width, y: y - height / 2 },
  }[side];
  return { x: between(at.x, workArea.x + GAP, right - GAP - width), y: between(at.y, workArea.y + GAP, bottom - GAP - height), width, height };
}

/** As high as what the page says it draws, up to a limit; more than that is scrolled in it. */
export function heightOn({ workArea }: Display, said: unknown, zoom = 1): number {
  const asked = typeof said === 'number' && Number.isFinite(said) ? Math.ceil(said * zoom) : 0;
  return between(asked, LEAST, Math.min(Math.round(MOST * zoom), workArea.height - 2 * GAP));
}

/** The press that closed it by taking its focus, and the click it is told as, are this far apart at most. */
const SAME_PRESS_MS = 1000;

/** `left`: when it last lost the focus and was closed for it, and whether the pointer was on the icon then. */
export function pressDoes({ open, now, left }: { readonly open: boolean; readonly now: number; readonly left?: { readonly at: number; readonly onIcon: boolean } | undefined }): 'open' | 'close' | 'nothing' {
  if (open) return 'close';
  return left?.onIcon === true && now - left.at < SAME_PRESS_MS ? 'nothing' : 'open';
}
