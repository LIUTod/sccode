/**
 * Why a window drew nothing for a while. Its page was at work for all of it: that is the window's own doing. The page
 * was at rest and no frame came: the computer had no time for the window, whatever the window would have shown.
 */

/** From when to when, in ms. */
export type Span = readonly [from: number, to: number];

/** Frames further apart than this are a standstill; a task longer than this is told of by the page (`longtask`). */
export const STILL_MS = 50;

const shared = ([from, to]: Span, [begins, ends]: Span): number => Math.max(0, Math.min(to, ends) - Math.max(from, begins));

/** Of the standstills, how long the page was at work, and how long it was at rest beyond what may pass between two frames. */
export function standstill(gaps: readonly Span[], tasks: readonly Span[]): { readonly own: number; readonly others: number } {
  let [own, others] = [0, 0];
  for (const gap of gaps) {
    if (gap[1] - gap[0] <= STILL_MS) continue;
    const work = tasks.reduce((sum, task) => sum + shared(gap, task), 0);
    own += work;
    others += Math.max(0, gap[1] - gap[0] - STILL_MS - work);
  }
  return { own, others };
}
