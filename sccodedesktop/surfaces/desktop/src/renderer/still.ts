/** Lists that go on changing while they are read: held still while the pointer or the keyboard is in them (`benchrows.ts`, `hold`). */

import { useEffect, useRef, useState } from 'react';

import { hold } from './benchrows.ts';

export interface Held<R> {
  readonly rows: readonly R[];
  /** Whether a row is no longer among those there are: it stays only until the list is let go. */
  readonly gone: (row: R) => boolean;
}

/**
 * Whether the pointer or the keyboard is in a place, each for itself: the pointer leaving takes nothing from under the
 * keys. A button pressed with the pointer has the focus too, and does not hold the place after the pointer has gone.
 * `on`: for its element.
 */
export function useInside(): { readonly inside: boolean; readonly on: { readonly onPointerEnter: () => void; readonly onPointerLeave: () => void; readonly onFocus: (event: { readonly target: Element; readonly currentTarget: Element }) => void; readonly onBlur: (event: { readonly currentTarget: Element; readonly relatedTarget: EventTarget | null }) => void } } {
  const [pointer, setPointer] = useState(false);
  const [keys, setKeys] = useState(false);
  const place = useRef<Element | undefined>(undefined);
  // Something that is taken off the page with the focus in it tells no one that it is gone.
  useEffect(() => {
    if (keys && place.current?.contains(place.current.ownerDocument.activeElement) !== true) setKeys(false);
  });
  return {
    inside: pointer || keys,
    on: {
      onPointerEnter: () => setPointer(true),
      onPointerLeave: () => setPointer(false),
      onFocus: ({ target, currentTarget }) => {
        place.current = currentTarget;
        setKeys(target.matches(':focus-visible'));
      },
      onBlur: (event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setKeys(false),
    },
  };
}

export function useStill<R extends { readonly key: string }>(now: readonly R[], held: boolean): Held<R> {
  const shown = useRef<readonly R[]>(now);
  shown.current = hold(shown.current, now, held);
  const there = new Set(now.map((row) => row.key));
  return { rows: shown.current, gone: (row) => !there.has(row.key) };
}

/** The time now, told again each `every` ms while `on` and the window can be seen: the one it is drawn in, a hidden one's timers are slowed. */
function useClock(on: boolean, every: number, page: Window = window): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const tell = (): void => {
      page.clearInterval(timer);
      if (page.document.visibilityState !== 'visible') return;
      setNow(new Date());
      timer = page.setInterval(() => setNow(new Date()), every);
    };
    tell();
    page.document.addEventListener('visibilitychange', tell);
    return () => {
      page.clearInterval(timer);
      page.document.removeEventListener('visibilitychange', tell);
    };
  }, [on, every, page]);
  return now;
}
/** Something shown counts minutes, or seconds. */
export const useMinute = (on: boolean, page?: Window): Date => useClock(on, 60_000, page);
export const useSeconds = (on = true, page?: Window): Date => useClock(on, 1000, page);
