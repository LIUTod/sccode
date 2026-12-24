/** The keys of the window that are not menus: Escape twice stops the turn at work; those of an input method are its own. */

/** How close two presses must be to count as twice. */
export const TWICE_MS = 600;

/** Whether a press at `now` is the second of two, the first having been at `last`. */
export const secondPress = (last: number | undefined, now: number): boolean => last !== undefined && now - last <= TWICE_MS;

/** Escape and Enter while an input method puts letters together: they drop those letters, or take them as they are. */
export const isMethods = (event: Pick<KeyboardEvent, 'key' | 'isComposing'>): boolean => event.isComposing && (event.key === 'Escape' || event.key === 'Enter');

/** They reach nothing in the page: no field, menu or card takes them for its own. The terminal follows what is put together in it by itself. */
export function leaveToMethod(page: Window): void {
  const keep = (event: KeyboardEvent): void => {
    if (isMethods(event) && (event.target as Element | null)?.closest?.('.xterm') == null) event.stopPropagation();
  };
  page.addEventListener('keydown', keep, true);
}
