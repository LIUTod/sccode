/**
 * A page that fell (its process ran out of memory, or was ended) is loaded again: the window stays, hidden or not, and
 * would be empty from then on. At once the first time; one that falls again soon after waits, longer each time. One that
 * hangs falls by no one's hand: the person is asked.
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

/** What of it the question needs. */
export interface StuckPage {
  on(event: 'unresponsive' | 'responsive' | 'render-process-gone', listener: () => void): unknown;
  isDestroyed(): boolean;
  forcefullyCrashRenderer(): void;
}

/**
 * A page that has not taken what the person pressed for some fifteen seconds (when that is, the browser says) is asked
 * about: loaded again, or waited for. One question at a time; pressed again after they chose to wait, it is asked again.
 * `ask`: whether to load it again; its signal takes the question back, the page having answered or gone.
 */
export function askWhenStuck(page: StuckPage, ask: (gone: AbortSignal) => Promise<boolean>, leaving: () => boolean): void {
  let asking: AbortController | undefined;
  const over = (): void => {
    asking?.abort();
    asking = undefined;
  };
  page.on('unresponsive', () => {
    if (asking !== undefined || leaving()) return;
    const its = (asking = new AbortController());
    void ask(its.signal)
      .catch(() => false)
      .then((again) => {
        if (asking !== its) return;
        asking = undefined;
        // It cannot be loaded anew while it hangs. Ended, it is, as any that fell (`loadAgain`).
        if (again && !page.isDestroyed() && !leaving()) page.forcefullyCrashRenderer();
      });
  });
  page.on('responsive', over);
  page.on('render-process-gone', over);
}
