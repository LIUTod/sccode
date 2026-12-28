/**
 * Only for the self-test: what the system asks of every page. A computer that lowers transparency for everything shows
 * no wallpaper, rightly; the walk looks at them, so it is told that nothing of the kind is asked. With
 * `SCCODE_SELFTEST_STILL=1` it asks for less movement throughout, as the Windows machines the checks run on do.
 */

import type { WebContents } from 'electron';

const ALWAYS = [{ name: 'prefers-reduced-transparency', value: 'no-preference' }, ...(process.env['SCCODE_SELFTEST_STILL'] === '1' ? [{ name: 'prefers-reduced-motion', value: 'reduce' }] : [])];

/** `asked`: what the system asks for besides, in place of what it was told before. */
export async function emulate(page: WebContents | undefined, asked: readonly { readonly name: string; readonly value: string }[] = []): Promise<void> {
  if (page === undefined) return;
  if (!page.debugger.isAttached()) page.debugger.attach('1.3');
  await page.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [...ALWAYS.filter(({ name }) => !asked.some((one) => one.name === name)), ...asked] });
}
