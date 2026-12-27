/** Where something opens over the page: beside what it is about, all of it inside the room it is given. */

export interface Room {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** From the edges of its room. */
const EDGE = 8;
/** From what it is about. */
const GAP = 4;
/** From a button of the rail, whose ends are the rail's own. */
const ASIDE = 8;

const within = (at: number, low: number, high: number): number => Math.max(low, Math.min(at, high));

/** Where it was put, moved as far as what it is about has moved, and all of it in its room still. */
export const moved = ({ x, y, by, size, room }: { readonly x: number; readonly y: number; readonly by: { readonly x: number; readonly y: number }; readonly size: { readonly width: number; readonly height: number }; readonly room: Room }): { readonly x: number; readonly y: number } => ({
  x: within(x + by.x, room.left + EDGE, room.right - size.width - EDGE),
  y: within(y + by.y, room.top + EDGE, room.bottom - size.height - EDGE),
});

/** Under `from`, right edges in line (`begin`: left ones), or from the pointer down and right; over it where there is no room under it. `beside`: at its right, their middles in line as far as the room lets them. */
export function placed({ from, size, room, pointer = false, begin = false, beside = false }: { readonly from: Room; readonly size: { readonly width: number; readonly height: number }; readonly room: Room; readonly pointer?: boolean; readonly begin?: boolean; readonly beside?: boolean }): { readonly x: number; readonly y: number } {
  const gap = pointer ? 0 : GAP;
  const lowest = room.bottom - size.height - EDGE;
  if (beside) return { x: within(from.right + ASIDE, room.left + EDGE, room.right - size.width - EDGE), y: within(Math.round((from.top + from.bottom - size.height) / 2), room.top + EDGE, lowest) };
  const x = within(pointer || begin ? from.left : from.right - size.width, room.left + EDGE, room.right - size.width - EDGE);
  const under = from.bottom + gap;
  const over = from.top - gap - size.height;
  return { x, y: under <= lowest ? under : over >= room.top + EDGE ? over : within(under, room.top + EDGE, lowest) };
}
