/**
 * Pages no one is shown, for what is looked up by the way (`web.fetch`, `web.search`): opened in the browser, worked
 * on, and closed whatever comes of it, with every page they opened. A check on one is not answered here.
 */

import type { AgentSetup, Browsing } from './browser/browsing.ts';
import type { Page } from './browser/page.ts';

/** `stopped`: before it was over; `none`: the browser does not start here. */
export async function onUnseen<T>(browsing: Browsing, its: AgentSetup, signal: AbortSignal, work: (page: Page) => Promise<T>): Promise<T | 'stopped' | 'none'> {
  const agent = browsing.agent(its);
  // Its pages go at once, one still on its way as it comes.
  const leave = (): void => browsing.leave(agent);
  let stop = (): void => undefined;
  const stopped = new Promise<'stopped'>((done) => (stop = () => (leave(), done('stopped'))));
  signal.addEventListener('abort', stop, { once: true });
  if (signal.aborted) stop();
  const opened = browsing.open(agent).then(
    (page) => (signal.aborted ? leave() : page),
    () => 'none' as const,
  );
  try {
    return await Promise.race([
      stopped,
      opened.then(async (page) => (page === undefined ? stopped : page === 'none' ? page : work(page))),
    ]);
  } finally {
    signal.removeEventListener('abort', stop);
    leave();
  }
}
