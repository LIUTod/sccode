/**
 * What the window's processes leave in the service's log, for the day someone says that it hung
 * (`surfaces/service/strain.ts`): this process answered nothing, a page took no key or click, or was gone.
 */

import type { Strain } from '@sccode/service/client';

interface Told {
  on(event: string, listener: () => void): unknown;
}

/**
 * This process is looked at while a window of the app is in front (`front`) and the computer is awake and open. Behind
 * others, asleep or locked, the system holds back the timers of an app, which looks the same as one that hangs.
 */
export function whileInFront(strain: Strain, app: Told, power: Told, front: () => boolean): void {
  const look = (): void => void (front() && strain.look());
  app.on('browser-window-focus', () => strain.look());
  app.on('browser-window-blur', () => strain.rest());
  for (const event of ['suspend', 'lock-screen']) power.on(event, () => strain.rest());
  for (const event of ['resume', 'unlock-screen']) power.on(event, look);
  look();
}

/** What of a page this needs. */
export interface HungPage {
  on(event: 'unresponsive' | 'responsive', listener: () => void): unknown;
  on(event: 'render-process-gone', listener: (event: unknown, details: { readonly reason: string; readonly exitCode: number }) => void): unknown;
}

/** A page that takes no key or click (when that is, the browser says) is written down at once: it may never again. */
export function tellOfPage(page: HungPage, log: (line: string) => void, running: () => string): void {
  let since: number | undefined;
  page.on('unresponsive', () => {
    if (since !== undefined) return;
    since = performance.now();
    log(`a page takes no key or click: ${running()}`);
  });
  page.on('responsive', () => {
    if (since !== undefined) log(`the page takes them again, ${String(Math.round((performance.now() - since) / 1000))} s later`);
    since = undefined;
  });
  page.on('render-process-gone', (_event, { reason, exitCode }) => {
    since = undefined;
    if (reason !== 'clean-exit') log(`a page is gone (${reason}, exit code ${String(exitCode)}): ${running()}`);
  });
}
