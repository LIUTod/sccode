/**
 * A page that fell (its process ran out of memory, or was ended) is loaded again: the window stays, hidden or not, and
 * would be empty from then on. At once the first time; one that falls again soon after waits, longer each time.
 */

/** What of the window's page this needs. */
export interface Page {
  on(event: 'render-process-gone', listener: (event: unknown, details: { readonly reason: string }) => void): unknown;
  isDestroyed(): boolean;
  reload(): void;
}

/** A page that stood this long was well. */
export const WELL_MS = 60_000;
const LONGEST_MS = 30_000;

/** `leaving`: the app is on its way out, and needs no page. */
export function loadAgain(page: Page, leaving: () => boolean): void {
  let falls = 0;
  let last = Number.NEGATIVE_INFINITY;
  page.on('render-process-gone', (_event, { reason }) => {
    if (reason === 'clean-exit' || leaving()) return;
    const now = Date.now();
    falls = now - last > WELL_MS ? 0 : falls + 1;
    last = now;
    setTimeout(() => page.isDestroyed() || leaving() || page.reload(), falls === 0 ? 0 : Math.min(LONGEST_MS, 1000 * 2 ** (falls - 1)));
  });
}
