/**
 * A small store for one area of the window: a value, set in one place and followed by the views that use it. The
 * window's own state is `store.ts`; what only one area knows (terminals, search results, settings being changed) lives
 * in a store of its own beside that area, so areas do not cross.
 */

import { useSyncExternalStore } from 'react';

export interface Live<T> {
  get(): T;
  set(change: Partial<T> | ((now: T) => Partial<T>)): void;
  /** Follows one part of it; give a function that returns the same thing while nothing in that part changed. */
  use<P>(select: (now: T) => P): P;
}

export function live<T extends object>(first: T): Live<T> {
  let now = first;
  const listeners = new Set<() => void>();
  const subscribe = (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => listeners.delete(listener);
  };
  return {
    get: () => now,
    set(change) {
      now = { ...now, ...(typeof change === 'function' ? change(now) : change) };
      for (const listener of listeners) listener();
    },
    use: (select) => useSyncExternalStore(subscribe, () => select(now)),
  };
}
