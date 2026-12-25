/**
 * The tasks' window: the scheduled tasks with their last days (`tasklist.tsx`), one with what holds for it, changed
 * where it stands, and its runs (`onetask.tsx`), a new one (`taskform.tsx`), and the goals. Which page is shown is
 * `taskview.ts`'s, so other places open it too.
 */

import { bench } from '../bench.ts';
import { taskView } from '../taskview.ts';
import { OneTask } from './onetask.tsx';
import { TaskForm } from './taskform.tsx';
import { GoalList, TaskList } from './tasklist.tsx';

export function Tasks() {
  const at = taskView.use((now) => now.at);
  const schedules = bench.use((now) => now.schedules);
  if (at.page === 'goals') return <GoalList />;
  if (at.page === 'form') return <TaskForm />;
  if (at.page === 'list') return <TaskList schedules={schedules} />;
  const one = schedules.find((schedule) => schedule.id === at.id);
  // Taken away meanwhile (by the agent, in another window): the list.
  if (one === undefined) return <TaskList schedules={schedules} />;
  return <OneTask key={`${one.id} ${at.day ?? ''}`} schedule={one} day={at.day} />;
}
