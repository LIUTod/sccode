/**
 * The session in front in which nothing was said yet: its input stands in the middle of the page with what there is to
 * begin with around it (`newpage.tsx`), and at the foot from its first words on. The conversation says which it is, as it
 * knows what it has to show; the input follows (`composer.tsx`). Only the first words move it: another tab, or a session
 * opened from its record, has its input where it is from the first moment.
 */

import { live } from './live.ts';
import { getState } from './store.ts';

interface Fresh {
  readonly session?: string | undefined;
  /** Its first words have just gone, and from how high its input goes down. */
  readonly begun?: { readonly session: string; readonly top: number } | undefined;
}
export const fresh = live<Fresh>({});

/** Called while there is nothing to show of a session; what it gives back, once there is or the session is left. */
export function nothingSaid(session: string): () => void {
  fresh.set({ session, begun: undefined });
  return () => {
    const top = getState().active === session ? document.querySelector('.composer .capsule')?.getBoundingClientRect().top : undefined;
    fresh.set({ session: undefined, begun: top === undefined ? undefined : { session, top } });
  };
}
