/**
 * Rows that come up out of the input they stand on, and go back into it: the layout is the new one at
 * once, and what is in it moves there from where it was, behind the edge the rows stand on. Only `transform` moves.
 */

import { useLayoutEffect, useRef, type RefObject } from 'react';

import { OUT, reducedMotion } from './motion.ts';

/** As long as it takes to open or close something (`--t-open`). */
export const RISES_MS = 160;

/**
 * Moves what is in the box when its rows changed: each child marked `data-rises`, by the name it has there. It is told
 * by how far above the bottom edge each one stands, which is where they come from. What was there when the page was
 * drawn is simply there.
 */
export function useRising(box: RefObject<HTMLElement | null>, rows: string): void {
  const stood = useRef<ReadonlyMap<string, number> | undefined>(undefined);
  const drawn = useRef(false);
  useLayoutEffect(() => {
    const within = box.current;
    const were = stood.current;
    const still = !drawn.current || reducedMotion();
    drawn.current = true;
    if (within === null) return void (stood.current = undefined);
    // Where the layout has them: a movement under way does not count.
    const all = [...within.querySelectorAll<HTMLElement>('[data-rises]')].map((one) => ({ one, name: one.dataset['rises']!, above: within.offsetHeight - one.offsetTop + (one.parentElement?.scrollTop ?? 0) }));
    stood.current = new Map(all.map(({ name, above }) => [name, above]));
    if (still) return;
    for (const { one, name, above } of all) {
      const by = above - (were?.get(name) ?? 0);
      if (Math.abs(by) > 0.5) one.animate([{ transform: `translateY(${String(by)}px)` }, { transform: 'none' }], { duration: RISES_MS, easing: OUT });
    }
  }, [box, rows]);
}
