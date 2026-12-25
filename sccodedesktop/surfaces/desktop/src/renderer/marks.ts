/**
 * The marks that move for as long as something goes on (a turning arc, a breathing dot, the bars of a session at work)
 * are drawn in steps (`styles/`), and all of them take their steps at the same moments. Each frame drawn makes the glass
 * over the page anew, however small what moved in it: marks begun at different moments would cost a frame each.
 */

/** The least time between two frames of them, in ms; every step is so many of these long. */
export const BEAT_MS = 50;

export function keepInStep(page: Document = document): void {
  page.addEventListener('animationstart', (event) => {
    // One of an element's `::before` or `::after` is told of as the element's own.
    for (const one of (event.target as Element).getAnimations({ subtree: true })) {
      // One that waits to be let go is left to its sheet: given a time to begin, it would run from then on.
      if ((one as CSSAnimation).animationName === event.animationName && one.playState === 'running' && one.effect?.getTiming().iterations === Infinity) one.startTime = 0;
    }
  });
}
