/** Lists that go on changing while they are read: held still while the pointer or the keyboard is in them (`benchrows.ts`, `hold`). */

import { useEffect, useRef, useState } from 'react';

import { hold } from './benchrows.ts';

export interface Held<R> {
  readonly rows: readonly R[];
  /** Whether a row is no longer among those there are: it stays only until the list is let go. */
  readonly gone: (row: R) => boolean;
}

/** Whether the pointer or the keyboard is in a place; `on`: for its element. */
export function useInside(): { readonly inside: boolean; readonly on: { readonly onPointerEnter: () => void; readonly onPointerLeave: () => void; readonly onFocus: () => void; readonly onBlur: (event: { readonly currentTarget: Element; readonly relatedTarget: EventTarget | null }) => void } } {
  const [inside, setInside] = useState(false);
  return {
    inside,
    on: {
      onPointerEnter: () => setInside(true),
      onPointerLeave: () => setInside(false),
      onFocus: () => setInside(true),
      onBlur: (event) => !event.currentTarget.contains(event.relatedTarget as Node | null) && setInside(false),
    },
  };
}

export function useStill<R extends { readonly key: string }>(now: readonly R[], held: boolean): Held<R> {
  const shown = useRef<readonly R[]>(now);
  shown.current = hold(shown.current, now, held);
  const there = new Set(now.map((row) => row.key));
  return { rows: shown.current, gone: (row) => !there.has(row.key) };
}

/** The time now, told again each `every` ms while `on` and the window can be seen. */
function useClock(on: boolean, every: number): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    if (!on) return;
    let timer: number | undefined;
    const tell = (): void => {
      window.clearInterval(timer);
      if (document.visibilityState !== 'visible') return;
      setNow(new Date());
      timer = window.setInterval(() => setNow(new Date()), every);
    };
    tell();
    document.addEventListener('visibilitychange', tell);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', tell);
    };
  }, [on, every]);
  return now;
}
/** Something shown counts minutes, or seconds. */
export const useMinute = (on: boolean): Date => useClock(on, 60_000);
export const useSeconds = (on = true): Date => useClock(on, 1000);
