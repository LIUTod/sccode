/** The wallpaper being set (设置 → 外观), and one that is only being tried on. */

import { live } from '../live.ts';
import { getPrefs, setPrefs, type Backing } from '../prefs.ts';

export type Choice = Pick<Backing, 'kind' | 'id'>;

/** `tried`: the one pointed at, shown in the small window alone. */
export const editing = live<{ readonly tried?: Choice | undefined }>({});

export const setBacking = (change: Partial<Backing>): void => setPrefs({ back: { ...getPrefs().back, ...change } });

/** So much larger than filling the window a picture can be, and by which steps it is made so. */
export const MOST_LARGER = 3;
const LARGER: readonly number[] = [1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, MOST_LARGER];
export const larger = (now: number): number | undefined => LARGER.find((one) => one > now + 0.005);
export const smaller = (now: number): number | undefined => LARGER.filter((one) => one < now - 0.005).at(-1);
