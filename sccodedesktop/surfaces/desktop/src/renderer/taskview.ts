/** Which page of the tasks' window is shown: the scheduled tasks, one of them, a new one, or the goals. Opened from elsewhere as well. */

import { live } from './live.ts';
import { toggleSmallWindow } from './panels.tsx';
import { getState } from './store.ts';

/** `day`: with the runs of that day in front. */
export type TaskPage = { readonly page: 'list' } | { readonly page: 'goals' } | { readonly page: 'form' } | { readonly page: 'one'; readonly id: string; readonly day?: string };

export const taskView = live<{ readonly at: TaskPage }>({ at: { page: 'list' } });

/** Opens the window at a page of it; there already, only the page changes. */
export function openTasks(at: TaskPage): void {
  taskView.set({ at });
  const { panels, active } = getState();
  if (panels[active]?.tool !== 'tasks') toggleSmallWindow('tasks');
}
