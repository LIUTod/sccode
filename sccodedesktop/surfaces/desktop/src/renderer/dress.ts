/**
 * Whether the window is dressed for the dark, with light words: the theme's doing (the system's, or the person's), or the
 * wallpaper's, where a dark picture in the light theme shows more than dark words can stand on (`settings/wall.ts`). The
 * styles have one set of rules for both (`scripts/worn.mjs`); what draws by itself asks here.
 */

import { useSyncExternalStore } from 'react';

// Tested under Node, there is no page.
const theme = typeof matchMedia === 'undefined' ? undefined : matchMedia('(prefers-color-scheme: dark)');
let worn = false;
const listeners = new Set<() => void>();

export const isDark = (): boolean => theme?.matches === true || worn;

/** Told when it changes, whichever of the two changed it; returns: stop. */
export function onDark(changed: () => void): () => void {
  theme?.addEventListener('change', changed);
  listeners.add(changed);
  return () => {
    theme?.removeEventListener('change', changed);
    listeners.delete(changed);
  };
}
export const useDark = (): boolean => useSyncExternalStore(onDark, isDark);

/** The wallpaper asks for light words in the light theme, or no longer. */
export function wear(dark: boolean): void {
  if (worn === dark) return;
  worn = dark;
  document.documentElement.toggleAttribute('data-worn', dark);
  for (const listener of listeners) listener();
}
