/**
 * Only for the self-test: what the system asks of every page. A computer that lowers transparency for everything shows
 * no wallpaper, rightly; the walk looks at them, so it is told that nothing of the kind is asked.
 */

import type { WebContents } from 'electron';

const ALWAYS = [{ name: 'prefers-reduced-transparency', value: 'no-preference' }] as const;

/** `asked`: what the system asks for besides, in place of what it was told before. */
export async function emulate(page: WebContents | undefined, asked: readonly { readonly name: string; readonly value: string }[] = []): Promise<void> {
  if (page === undefined) return;
  if (!page.debugger.isAttached()) page.debugger.attach('1.3');
  await page.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [...ALWAYS, ...asked] });
}
