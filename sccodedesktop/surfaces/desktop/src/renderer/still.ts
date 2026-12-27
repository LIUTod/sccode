/** Lists that go on changing while they are read: held still while the pointer or the keyboard is in them (`benchrows.ts`, `hold`). */

import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';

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

/**
 * A place stays where it is in the window while somebody is in it, though what stands over it grows or shrinks: `page`
 * is scrolled by as much. What it cannot be scrolled is room left over the place, or under it, until they have gone.
 */
export function useStays(inside: boolean, page: string, over: RefObject<HTMLElement | null>, place: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const [above, its] = [over.current, place.current];
    const scrolled = its?.closest(page) ?? null;
    if (!inside || above === null || its === null || scrolled === null) return undefined;
    const top = (): number => its.getBoundingClientRect().top;
    let stood = top();
    let [room, foot] = [0, 0];
    const noted = (): void => void (stood = top());
    const watching = new ResizeObserver(() => {
      let moved = top() - stood;
      if (moved > 0 && room > 0) {
        room = Math.max(0, room - moved);
        above.style.paddingBottom = `${String(room)}px`;
        moved = top() - stood;
      }
      if (Math.abs(moved) < 1) return;
      scrolled.scrollTop += moved;
      const rest = top() - stood;
      if (rest >= 1) {
        // As much as that takes, also where the page did not fill the window.
        its.style.paddingBottom = `${String((foot += scrolled.clientHeight))}px`;
        scrolled.scrollTop += rest;
        its.style.paddingBottom = `${String((foot -= scrolled.scrollHeight - scrolled.clientHeight - scrolled.scrollTop))}px`;
      } else if (rest <= -1) above.style.paddingBottom = `${String((room -= rest))}px`;
      noted();
    });
    watching.observe(above);
    scrolled.addEventListener('scroll', noted, { passive: true });
    return () => {
      watching.disconnect();
      scrolled.removeEventListener('scroll', noted);
      above.style.paddingBottom = its.style.paddingBottom = '';
    };
  }, [inside, page, over, place]);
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
/** Something shown is drawn anew every so often. */
export const useEvery = (on: boolean, ms: number): Date => useClock(on, ms);
/** Something shown counts minutes, or seconds. */
export const useMinute = (on: boolean, page?: Window): Date => useClock(on, 60_000, page);
export const useSeconds = (on = true, page?: Window): Date => useClock(on, 1000, page);
