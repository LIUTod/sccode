/** What the pages of the tasks' window share: the window's two sections, and a line that says one thing about a task. */

import { useMemo, type ReactNode } from 'react';

import { bench, type Schedules } from '../bench.ts';
import { t } from '../i18n.ts';
import { Sectioned } from '../sections.tsx';
import { useStore } from '../store.ts';
import { goalRows, type GoalRow } from '../taskrows.ts';
import { openTasks } from '../taskview.ts';

export const nameOf = (schedule: Schedules[number]): string => schedule.name ?? schedule.task.trim().split('\n')[0]!;

/** None runs by itself now: all are paused, or the settings cannot be read. */
export const useHeld = (): boolean => bench.use((now) => now.together.paused !== undefined || now.together.problem !== undefined);

export function useGoals(): readonly GoalRow[] {
  const summaries = useStore((state) => state.summaries);
  const doing = bench.use((now) => now.doing);
  return useMemo(() => goalRows(summaries, doing), [summaries, doing]);
}

/** One page of the window. `at`: the section it belongs to. */
export function TasksPage({ at = 'list', name, back, side, foot, children }: { readonly at?: 'list' | 'goals'; readonly name: string; readonly back?: { readonly name: string; readonly run: () => void }; readonly side?: ReactNode; readonly foot?: ReactNode; readonly children: ReactNode }) {
  const schedules = bench.use((now) => now.schedules.length);
  const goals = useGoals().length;
  return (
    <Sectioned
      label={t('任务|window')}
      options={[
        { value: 'list', name: t('定时任务|section'), icon: 'calendar', count: schedules },
        { value: 'goals', name: t('目标|tasks'), icon: 'target', count: goals },
      ]}
      value={at}
      onChange={(page) => openTasks({ page })}
      name={name}
      back={back}
      side={side}
      foot={foot}
    >
      <div className="page-parts">{children}</div>
    </Sectioned>
  );
}

/** What is said of a task under one name: the name at the left, what holds beside it. */
export const Fact = ({ name, title, children }: { readonly name: string; readonly title?: string; readonly children: ReactNode }) => (
  <div className="task-fact">
    <span>{name}</span>
    <div title={title}>{children}</div>
  </div>
);
