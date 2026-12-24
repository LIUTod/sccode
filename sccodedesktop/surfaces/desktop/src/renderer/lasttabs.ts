/**
 * What the row of tabs remembers of what was done to it: which was in front before which, for going back to the one
 * before (`tabswitch.tsx`), and which were closed and where they stood, for opening them again. Pure; the window's
 * state holds both (`store.ts`) and keeps them between launches.
 */

/** A tab closed, and its place in the row then. */
export interface Closed {
  readonly id: string;
  readonly at: number;
}
/** As many as can be opened again. */
export const MOST_CLOSED = 25;

/** With this one in front; the same list when it was already. */
export const lately = (used: readonly string[], id: string): readonly string[] => (used[0] === id ? used : [id, ...used.filter((one) => one !== id)]);

/** The open tabs, the last used first; those never in front after them, as they stand in the row. */
export function lastUsed(used: readonly string[], tabs: readonly string[]): readonly string[] {
  const open = new Set(tabs);
  const known = used.filter((id) => open.has(id));
  return [...known, ...tabs.filter((id) => !known.includes(id))];
}

export const stepped = (count: number, at: number, by: 1 | -1): number => (at + by + count) % count;

/** These closed out of the row: the last of `closed` is the first to come back. */
export function closed(was: readonly Closed[], tabs: readonly string[], ids: readonly string[]): readonly Closed[] {
  // From the right, so that each place is still true when it is their turn to come back, from the left.
  const gone = ids.map((id) => ({ id, at: tabs.indexOf(id) })).filter((one) => one.at >= 0).sort((a, b) => b.at - a.at);
  return [...was.filter((one) => !gone.some((now) => now.id === one.id)), ...gone].slice(-MOST_CLOSED);
}

/** The last one closed and not open again since, and those still closed after it; undefined: there is none. */
export function back(was: readonly Closed[], tabs: readonly string[]): { readonly tab: Closed; readonly closed: readonly Closed[] } | undefined {
  const last = was.findLastIndex((one) => !tabs.includes(one.id));
  const tab = was[last];
  return tab === undefined ? undefined : { tab, closed: was.slice(0, last) };
}

/** The row with it where it stood, or at the end of a shorter one. */
export const putBack = (tabs: readonly string[], { id, at }: Closed): string[] => (tabs.includes(id) ? [...tabs] : [...tabs.slice(0, at), id, ...tabs.slice(at)]);
