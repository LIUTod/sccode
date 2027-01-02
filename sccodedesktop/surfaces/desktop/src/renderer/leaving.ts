/**
 * How what lies over the page goes (设计规范, 动效): a menu, a notice, the strip of the plan, a tab. The page's state
 * changes at once, and nothing waits for it: what is taken off the page leaves a picture of itself where it stood, which
 * goes back towards what it came out of and is gone in a tenth of a second. Out of the way of the mouse, the keys and a
 * reader. Windows go in a way of their own (`motion.ts`).
 */

import { createElement, useLayoutEffect, useRef, type ComponentProps, type RefObject } from 'react';

import { reducedMotion } from './motion.ts';

/** As long as a press takes (`--t-press`). */
export const LEAVES_MS = 100;
/** How a picture of what is gone is told from what is there. */
export const GOING = 'data-parting';

/** Where it was scrolled to goes with it. */
function scrolledIn(one: HTMLElement): (picture: HTMLElement) => void {
  const at = [one, ...one.querySelectorAll<HTMLElement>('*')].map(({ scrollTop }) => scrollTop);
  return (picture) => [picture, ...picture.querySelectorAll<HTMLElement>('*')].forEach((each, n) => {
    if (at[n] !== undefined && at[n] !== 0) each.scrollTop = at[n];
  });
}

/** What its styles move it by, which stays; `whole`: over a wallpaper the window is one sheet, and nothing in it changes its size. */
function drawnAs(picture: HTMLElement): { readonly transform: string; readonly whole: boolean } {
  const its = getComputedStyle(picture);
  return { transform: its.transform === 'none' ? '' : ` ${its.transform}`, whole: its.getPropertyValue('--in-place') !== '' };
}

/** Called while it still stands on the page, in the moment before it is taken off. */
export function leaves(one: HTMLElement): void {
  if (reducedMotion() || document.visibilityState !== 'visible' || !one.isConnected) return;
  const was = one.getBoundingClientRect();
  if (was.width === 0 || was.height === 0) return;
  const picture = one.cloneNode(true) as HTMLElement;
  for (const named of [picture, ...picture.querySelectorAll<HTMLElement>('[id]')]) named.removeAttribute('id');
  picture.setAttribute(GOING, '');
  picture.setAttribute('aria-hidden', 'true');
  picture.inert = true;
  const over = one.matches(':popover-open');
  if (over) picture.setAttribute('popover', 'manual');
  else Object.assign(picture.style, { position: 'absolute', inset: 'auto', left: `${String(one.offsetLeft)}px`, top: `${String(one.offsetTop)}px`, width: `${String(one.offsetWidth)}px`, height: `${String(one.offsetHeight)}px`, margin: '0' });
  one.after(picture);
  const scrolled = scrolledIn(one);
  // Once the page is as it will be: it stands where it stood, whatever closed up around it.
  const go = (): void => {
    if (!picture.isConnected) return;
    if (over) picture.showPopover();
    scrolled(picture);
    const now = picture.getBoundingClientRect();
    const { transform, ...its } = drawnAs(picture);
    const at = `translate(${String(was.left - now.left)}px, ${String(was.top - now.top)}px)${transform}`;
    const going = picture.animate([{ opacity: 1, transform: at }, { opacity: 0, transform: its.whole ? at : `${at} scale(0.97)` }], { duration: LEAVES_MS, easing: 'linear', fill: 'forwards' });
    void going.finished.catch(() => undefined).finally(() => picture.remove());
  };
  // While the browser closes one it opens none: the picture comes with the next frame, which is the first without it.
  if (over) requestAnimationFrame(go);
  else queueMicrotask(go);
}

/**
 * What is in `box` leaves as the component that draws it is taken off the page; what the browser closes by itself
 * (`popover`) leaves then. `seen`: whether it does to the eye as well, not where the whole page is another one.
 */
export function useLeaving(box: RefObject<HTMLElement | null>, seen?: () => boolean): void {
  const shown = useRef(seen);
  shown.current = seen;
  useLayoutEffect(() => {
    const one = box.current;
    if (one === null) return;
    let gone = false;
    const go = (): void => {
      if (!gone && shown.current?.() !== false) leaves(one);
      gone = true;
    };
    const closes = (event: Event): void => void ((event as ToggleEvent).newState === 'closed' ? go() : (gone = false));
    one.addEventListener('beforetoggle', closes);
    return () => {
      one.removeEventListener('beforetoggle', closes);
      go();
    };
  }, []);
}

/** An element that leaves (`useLeaving`), for one that comes and goes in a page that stays. */
export function Leaving<Tag extends 'div' | 'section' | 'button' = 'div'>({ as, seen, ...its }: ComponentProps<Tag> & { readonly as?: Tag; readonly seen?: (() => boolean) | undefined }) {
  const box = useRef<HTMLElement>(null);
  useLeaving(box, seen);
  return createElement(as ?? 'div', { ...its, ref: box });
}
