/**
 * Keeping to the end of the conversation: the view follows what is written while the person is
 * at the end; scrolled up, it stays where they are, and follows again once they have gone back to the end themselves.
 */

import { Gliding } from './gliding.ts';

/** How near the end a view set somewhere (not scrolled there by hand) counts as at it. */
export const FOLLOW_WITHIN = 24;

/** Whether a view put here follows what is written. */
export const follows = (box: { readonly scrollTop: number; readonly scrollHeight: number; readonly clientHeight: number }): boolean =>
  box.scrollHeight - box.scrollTop - box.clientHeight <= FOLLOW_WITHIN;

interface Scroll {
  readonly before: number;
  readonly top: number;
  readonly scrollHeight: number;
  readonly clientHeight: number;
  /** How tall the content was when the view was last seen; as tall as now when that is not known. */
  readonly tall?: number;
}

/**
 * Whether the view still follows after a scroll. A move up stops it, however small: while words arrive the view is put
 * at the end with every line, so one that waited for a longer move would pull a person who scrolls slowly back each
 * time. What is drawn growing under a view at the end is no move, nor is it shrinking: the view is then at the very
 * end still, or something else grew since, and it was moved up by no more than the rows got shorter (`shrunk`, asked
 * for only then). Away, near the end is not enough: a finger resting on a trackpad moves a pixel or two either way, and
 * the few lines read there would be pulled away. The person has to go down to the end, as it was when they began to;
 * and what the browser moves by itself, to keep what is read where it is when something over it grows, is not that.
 */
export function stillFollowing(was: boolean, { before, top, scrollHeight, clientHeight, tall = scrollHeight }: Scroll, shrunk: () => number = () => 0): boolean {
  const under = scrollHeight - top - clientHeight;
  if (under <= 1) return true;
  if (top < before - 0.5) {
    const by = was ? shrunk() : 0;
    return by > 0 && before - top <= by + 1;
  }
  if (was) return true;
  const grown = Math.max(0, scrollHeight - tall);
  return top > before + 0.5 && under <= grown + 1 && Math.abs(top - before - grown) > 1;
}

/** What changes its height so soon after a press was opened or closed by it. */
export const PRESSED_MS = 400;

/** Of a view with rows in it that are opened by hand. */
export interface Rows {
  /** How tall what is open in them is: the view is given as much more room (`--opened`), so that no more is out of sight for it. */
  readonly opened: () => number;
  /** Where it stood when it was left, where that was not at its end. */
  readonly from: number | undefined;
  /** It goes: where it stands, where that is not at its end. */
  readonly left: (at: number | undefined) => void;
}

/**
 * Keeps a small view at its end while the person is there, as what is in it grows and as it gets more room or less
 * (the side question). Of what is in it, what is there now is watched. Gives the end of it.
 *
 * A row opened by hand stays under the pointer and is read: the view keeps still until the person is at its end again,
 * or has closed it there.
 */
export function keepAtEnd(box: HTMLElement, rows?: Rows): () => void {
  let following = rows?.from === undefined;
  let before = 0;
  let tall = box.scrollHeight;
  let open = 0;
  let pressed = -Infinity;
  /** Gives the view the room of what is open; whether there is less of it than there was. */
  const fit = (): boolean => {
    if (rows === undefined) return false;
    const was = open;
    open = rows.opened();
    if (open !== was) box.style.setProperty('--opened', `${String(open)}px`);
    return open < was;
  };
  const seen = (): void => {
    before = box.scrollTop;
    tall = box.scrollHeight;
  };
  const glides = new Gliding({ box, content: box, follows: () => following, seen });
  const toEnd = (): void => {
    if (following) glides.toEnd(true);
  };
  fit();
  if (rows?.from !== undefined) {
    box.scrollTop = rows.from;
    before = box.scrollTop;
  }
  toEnd();
  // A move is told a frame after it was made: what came since may be longer than what counts as near the end.
  const scrolled = (): void => {
    const now = stillFollowing(following, { before, top: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight, tall });
    // What came while the person was away is where it belongs, and does not come up now.
    if (now && !following) glides.stay();
    following = now;
    before = box.scrollTop;
    tall = box.scrollHeight;
  };
  const laidOut = (): void => {
    const closed = fit();
    if (performance.now() - pressed >= PRESSED_MS) return toEnd();
    glides.stay();
    // With less in it the browser has moved the view already, before it was given less room.
    box.scrollTop = before;
    if (closed) following = box.scrollHeight - box.scrollTop - box.clientHeight <= 1;
    tall = box.scrollHeight;
  };
  const press = ({ target }: Event): void => {
    if ((target as Element).closest('[aria-expanded], .more') === null) return;
    pressed = performance.now();
    before = box.scrollTop;
    following = false;
  };
  const watcher = new ResizeObserver(laidOut);
  box.addEventListener('scroll', scrolled, { passive: true });
  // A view whose room is set here is not watched itself: it changes by the window's height alone.
  for (const each of rows === undefined ? [box, ...box.children] : box.children) watcher.observe(each);
  if (rows !== undefined) {
    box.addEventListener('click', press, { capture: true });
    window.addEventListener('resize', toEnd);
  }
  return () => {
    box.removeEventListener('scroll', scrolled);
    box.removeEventListener('click', press, { capture: true });
    if (rows !== undefined) window.removeEventListener('resize', toEnd);
    watcher.disconnect();
    glides.stay();
    rows?.left(following ? undefined : before);
  };
}

/** Brings what stands in views of their own into sight in each of them, up to `box`; where `box` shows it is for the caller. */
export function showWithin(box: Element, its: Element | Range): void {
  const from = its instanceof Element ? its.parentElement : its.startContainer.parentElement;
  for (let at = from; at !== null && at !== box; at = at.parentElement) {
    if (at.scrollHeight <= at.clientHeight || !['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) continue;
    const [view, { top, bottom }] = [at.getBoundingClientRect(), its.getBoundingClientRect()];
    if (top < view.top || Math.min(bottom, top + view.height / 2) > view.bottom) at.scrollTop += top - view.top - view.height / 3;
  }
}

/** Whether a wheel turned up over `target` moves `box`: nothing between them is scrolled first, or keeps the wheel to itself. */
export function turnsUp(target: Element, box: Element): boolean {
  for (let at: Element | null = target; at !== null && at !== box; at = at.parentElement) {
    if (at.scrollHeight <= at.clientHeight) continue;
    const { overflowY, overscrollBehaviorY } = getComputedStyle(at);
    if ((overflowY === 'auto' || overflowY === 'scroll') && (at.scrollTop > 0 || overscrollBehaviorY !== 'auto')) return false;
  }
  return box.scrollTop > 0;
}
