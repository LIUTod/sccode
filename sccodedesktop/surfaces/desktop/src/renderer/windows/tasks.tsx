/**
 * The tasks' window: the scheduled tasks in the parts they stand in (`tasklist.tsx`), one with when it runs next and how
 * its last runs went (`onetask.tsx`), the form that makes or changes one (`taskform.tsx`), and the goals. Which page is
 * shown is `taskview.ts`'s, so other places open it too.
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
  const id = 'id' in at ? at.id : undefined;
  const one = id === undefined ? undefined : schedules.find((schedule) => schedule.id === id);
  // Taken away meanwhile (by the agent, in another window): the list.
  if (at.page === 'list' || (id !== undefined && one === undefined)) return <TaskList schedules={schedules} />;
  if (at.page === 'one') return <OneTask key={id} schedule={one!} />;
  return <TaskForm key={one?.id ?? 'new'} had={one} />;
}
