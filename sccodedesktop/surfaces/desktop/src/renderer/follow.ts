/**
 * Keeping to the end of the conversation: the view follows what is written while the person is
 * at the end; scrolled up, it stays where they are, and follows again once they have gone back to the end themselves.
 */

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

/**
 * Keeps a small view at its end while the person is there, as what is in it grows and as it gets more room or less
 * (the side question). Of what is in it, what is there now is watched. Gives the end of it.
 */
export function keepAtEnd(box: HTMLElement): () => void {
  let following = true;
  let before = 0;
  let tall = box.scrollHeight;
  const toEnd = (): void => {
    if (!following) return;
    box.scrollTop = box.scrollHeight;
    before = box.scrollTop;
    tall = box.scrollHeight;
  };
  toEnd();
  // A move is told a frame after it was made: what came since may be longer than what counts as near the end.
  const scrolled = (): void => {
    following = stillFollowing(following, { before, top: box.scrollTop, scrollHeight: box.scrollHeight, clientHeight: box.clientHeight, tall });
    before = box.scrollTop;
    tall = box.scrollHeight;
  };
  const watcher = new ResizeObserver(toEnd);
  box.addEventListener('scroll', scrolled, { passive: true });
  for (const each of [box, ...box.children]) watcher.observe(each);
  return () => {
    box.removeEventListener('scroll', scrolled);
    watcher.disconnect();
  };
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
