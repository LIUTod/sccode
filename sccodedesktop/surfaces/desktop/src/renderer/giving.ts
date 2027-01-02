/**
 * What gives way: something in a row came, went or got wider, and what stands beside it is at its new place at once in the
 * layout, and goes there to the eye. Only `transform` moves. One still on its way goes on from where it is seen.
 */

import { useLayoutEffect, useRef, type RefObject } from 'react';

import { GOING } from './leaving.ts';
import { MOVES, OUT, reducedMotion } from './motion.ts';

/** As long as what changes its place takes (`--t-slide`). */
export const GIVES_MS = 200;
/** Less than this, in px, is no way to go. */
const NEAR = 1;

type Place = readonly [x: number, y: number];

/** How far from its place a movement under way has it. */
function onItsWay(one: HTMLElement): Place {
  const { transform } = getComputedStyle(one);
  if (transform === undefined || transform === 'none' || transform === '') return [0, 0];
  const { e, f } = new DOMMatrixReadOnly(transform);
  return [e, f];
}

const moving = new WeakMap<HTMLElement, Animation>();

/** From so far off to its place. */
export function goes(one: HTMLElement, [x, y]: Place): void {
  const [left, top] = moving.has(one) ? onItsWay(one) : [0, 0];
  if (Math.abs(x + left) < NEAR && Math.abs(y + top) < NEAR) return;
  moving.get(one)?.cancel();
  const way = one.animate([{ transform: `translate(${String(x + left)}px, ${String(y + top)}px)` }, { transform: 'none' }], { duration: GIVES_MS, easing: MOVES });
  // A page without movement (the tests') has nothing to wait for.
  if (way === undefined) return;
  moving.set(one, way);
  way.onfinish = () => void (moving.get(one) === way && moving.delete(one));
}

/**
 * Of a row: those in it that `which` names go to their new places as it is drawn anew; one that has only now come fades in
 * there. `of`: what it is the row of (a session): another one's stands as it is. `atEnd`: those that stand at its right
 * end, and go along with that as the row gets wider; without them, nothing is moved by a row of another width.
 */
export function useGivesWay(box: RefObject<HTMLElement | null>, which: string, of: string, atEnd?: string): void {
  const stood = useRef<{ readonly of: string; readonly wide: number; readonly places: ReadonlyMap<HTMLElement, Place> } | undefined>(undefined);
  useLayoutEffect(() => {
    const row = box.current;
    const was = stood.current;
    if (row === null) return void (stood.current = undefined);
    // What stands at its right end keeps its right edge there, however wide it gets.
    const along = (one: HTMLElement): number => (atEnd !== undefined && one.matches(atEnd) ? one.offsetLeft + one.offsetWidth - row.offsetWidth : one.offsetLeft);
    const places = new Map([...row.querySelectorAll<HTMLElement>(which)].filter((one) => one.offsetWidth > 0 && !one.hasAttribute(GOING)).map((one): [HTMLElement, Place] => [one, [along(one), one.offsetTop]]));
    stood.current = { of, wide: row.offsetWidth, places };
    if (was === undefined || was.of !== of || (atEnd === undefined && was.wide !== row.offsetWidth) || reducedMotion()) return;
    for (const [one, [x, y]] of places) {
      const before = was.places.get(one);
      if (before === undefined) one.animate([{ opacity: 0 }, { opacity: 1 }], { duration: GIVES_MS, easing: 'linear' });
      else goes(one, [before[0] - x, before[1] - y]);
    }
  });
}

/** What stands in the middle of the page or at its right, and goes along when that gets narrower or wider. */
const ALONG = '.page-main :is(.col, .dock, .line-pin, .tools > .gap ~ .tool)';
const middles = (): ReadonlyMap<HTMLElement, number> =>
  new Map([...document.querySelectorAll<HTMLElement>(ALONG)].flatMap((one): [HTMLElement, number][] => {
    const { left, width } = one.getBoundingClientRect();
    return width === 0 ? [] : [[one, left + width / 2 - (moving.has(one) ? onItsWay(one)[0] : 0)]];
  }));

/**
 * A column at the page's right edge came, or went: the page goes to its new middle, and the column comes in from the edge.
 * `named`: its class, by which the style sheets say what else makes room for it. `alone`: no window opened or
 * closed with it, else the page stands anew by that (`motion.ts`).
 */
export function pageGives(column: HTMLElement | null, named: string, alone = true): void {
  const page = document.querySelector<HTMLElement>('.page');
  if (page === null || reducedMotion() || document.visibilityState !== 'visible') return;
  const now = middles();
  // How it stood before: laid out once more, as it was, with another in its place or without it.
  const other = column === null ? page.appendChild(Object.assign(document.createElement('div'), { className: named })) : undefined;
  column?.classList.remove(named);
  if (column !== null) column.style.display = 'none';
  const before = middles();
  other?.remove();
  column?.classList.add(named);
  if (column !== null) column.style.display = '';
  if (alone) for (const [one, middle] of now) goes(one, [(before.get(one) ?? middle) - middle, 0]);
  column?.animate([{ transform: 'translateX(100%)' }, { transform: 'none' }], { duration: GIVES_MS, easing: OUT });
}
