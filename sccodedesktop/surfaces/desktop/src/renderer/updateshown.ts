/** Whether the rail has its button for a new version: only while there is something the person can do about one. */

import type { UpdateState } from '../main/platform/updates/updater.ts';

/** `before`: whether it was there a moment ago; a look that is still under way changes nothing. */
export function showsUpdate(state: UpdateState | undefined, before: boolean): boolean {
  if (state === undefined || state.quiet) return false;
  if (state.phase === 'checking') return before;
  if (state.phase === 'ready' || state.phase === 'waiting') return true;
  // Found, and fetched by itself: said once it is there. Else it waits for the person, here or on its page.
  return (state.phase === 'found' || state.phase === 'fetching') && (!state.auto || state.byHand);
}
