/**
 * What the person opened, folded or unfolded in the conversation, for as long as the window lives. Rows far from the
 * view are not drawn (`windowing.ts`): what a row holds of itself would be gone when it comes back, so this is kept
 * outside it.
 */

import { useSyncExternalStore } from 'react';

const kept = new Map<string, unknown>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void): (() => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** More than a person opens in a day; past it the oldest go back to how they come. */
const MOST = 2000;

export const keptAt = <T>(key: string): T | undefined => kept.get(key) as T | undefined;

export function keep(key: string, value: unknown): void {
  if (kept.size >= MOST && !kept.has(key)) kept.delete(kept.keys().next().value ?? '');
  kept.set(key, value);
  for (const listener of listeners) listener();
}

/** A state under a name: the same wherever and whenever it is drawn. `first`: while nothing was set. */
export function useKept<T>(key: string, first: T): [T, (value: T) => void] {
  const value = useSyncExternalStore(subscribe, () => (kept.has(key) ? (kept.get(key) as T) : first));
  return [value, (next) => keep(key, next)];
}
