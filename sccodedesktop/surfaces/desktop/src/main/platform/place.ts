/**
 * Where the window opens: where it was, as long as that can be reached on the displays there are now, else in the middle
 * of the main one, no larger than it. Sizes are in the system's own units for a window (after its scaling), so a
 * 1366×768 screen, or 1920×1080 at 150%, has less room than the size the app would like.
 */

export interface Area {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}
export interface Place {
  readonly width: number;
  readonly height: number;
  /** Not there: the system puts it in the middle of the main display. */
  readonly x?: number;
  readonly y?: number;
  readonly maximized: boolean;
}

/** The smallest the window can be made. */
export const LEAST = { width: 380, height: 520 } as const;
const LIKED = { width: 1000, height: 860 } as const;
/** How much of the title bar has to be in reach: enough to take hold of, clear of the caption's buttons. */
const REACH = 80;

const within = (value: number, least: number, most: number): number => Math.round(Math.max(least, Math.min(value, Math.max(least, most))));
const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

/** `kept`: what was written when it was last moved, as read, whatever it is. `areas`: the displays without their bars, the main one first. */
export function placeOn(kept: unknown, areas: readonly Area[]): Place {
  const main = areas[0];
  const { x, y, width, height, maximized } = (typeof kept === 'object' && kept !== null ? kept : {}) as Record<string, unknown>;
  const known = isNumber(width) && isNumber(height) && width >= LEAST.width && height >= LEAST.height;
  const wide = known ? width : LIKED.width;
  const high = known ? height : LIKED.height;
  const fresh: Place = { width: within(wide, LEAST.width, main?.width ?? wide), height: within(high, LEAST.height, main?.height ?? high), maximized: known && maximized === true };
  if (!known || !isNumber(x) || !isNumber(y)) return fresh;
  // The display most of its title bar is on; on none of them, that display was unplugged.
  const shared = (area: Area): number => Math.min(x + width, area.x + area.width) - Math.max(x, area.x);
  const on = areas.filter((area) => shared(area) >= REACH && y >= area.y - 10 && y <= area.y + area.height - REACH).sort((one, other) => shared(other) - shared(one))[0];
  if (on === undefined) return fresh;
  if (width <= on.width && height <= on.height) return { x: Math.round(x), y: Math.round(Math.max(y, on.y)), width: Math.round(width), height: Math.round(height), maximized: maximized === true };
  // The display has less room than it had: another scaling, another resolution.
  const size = { width: within(width, LEAST.width, on.width), height: within(height, LEAST.height, on.height) };
  return { ...size, x: within(x, on.x, on.x + on.width - size.width), y: within(y, on.y, on.y + on.height - size.height), maximized: maximized === true };
}
