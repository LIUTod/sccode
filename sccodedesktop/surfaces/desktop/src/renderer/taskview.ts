/** Which page of the tasks' window is shown: all of them together, one of them, a new one, or a goal. Opened from elsewhere as well. */

import { live } from './live.ts';
import { toggleSmallWindow } from './panels.tsx';
import { getState } from './store.ts';

/**
 * `list`: nothing chosen, so what holds for all of them stands beside the list; where there is no room for both, the
 * list alone. `all`: that page itself was asked for. `day`: with the runs of that day in front.
 */
export type TaskPage = { readonly page: 'list' } | { readonly page: 'all' } | { readonly page: 'form' } | { readonly page: 'one'; readonly id: string; readonly day?: string } | { readonly page: 'goal'; readonly session: string };

export const taskView = live<{ readonly at: TaskPage }>({ at: { page: 'list' } });

/** Opens the window at a page of it; there already, only the page changes. */
export function openTasks(at: TaskPage): void {
  taskView.set({ at });
  const { panels, active } = getState();
  if (panels[active]?.tool !== 'tasks') toggleSmallWindow('tasks');
}
