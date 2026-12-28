/** Which wallpaper is being set (设置 → 外观): the one both themes have, or that of one of them; and one that is only being tried on. */

import { live } from '../live.ts';
import { getPrefs, setBackings, usePrefs, type Backing } from '../prefs.ts';
import { useDarkTheme } from './wall.ts';

export type Side = 'light' | 'dark';
export type Choice = Pick<Backing, 'kind' | 'id'>;

/** `side`: the theme being set, when each has a wallpaper of its own; `tried`: the one pointed at, shown in the small window alone. */
export const editing = live<{ readonly side?: Side | undefined; readonly tried?: Choice | undefined }>({});

export const backingOf = (side: Side, { backLight, backDark } = getPrefs()): Backing => (side === 'dark' ? backDark : backLight);

/** What is being set, and whether the window shows it now. */
export function useBacking(): { readonly side: Side; readonly back: Backing; readonly shown: boolean } {
  const prefs = usePrefs();
  const chosen = editing.use((now) => now.side);
  const now: Side = useDarkTheme() ? 'dark' : 'light';
  const side = (prefs.backApart ? chosen : undefined) ?? now;
  return { side, back: backingOf(side, prefs), shown: side === now };
}

/** Puts what is chosen in the theme being set, or in both. */
export function setBacking(side: Side, change: Partial<Backing>): void {
  const next = { ...backingOf(side), ...change };
  if (!getPrefs().backApart) setBackings({ backLight: next, backDark: next });
  else setBackings(side === 'dark' ? { backDark: next } : { backLight: next });
}

/** So much larger than filling the window a picture can be, and by which steps it is made so. */
export const MOST_LARGER = 3;
const LARGER: readonly number[] = [1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, MOST_LARGER];
export const larger = (now: number): number | undefined => LARGER.find((one) => one > now + 0.005);
export const smaller = (now: number): number | undefined => LARGER.filter((one) => one < now - 0.005).at(-1);
