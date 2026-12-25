/** What the pages of the tasks' window share: the window's two sections, and how a task is saved. */

import { useMemo, type FocusEvent, type ReactNode } from 'react';

import { bench, type Schedules } from '../bench.ts';
import { t } from '../i18n.ts';
import { Sectioned } from '../sections.tsx';
import { actions, useStore } from '../store.ts';
import { goalRows, type GoalRow } from '../taskrows.ts';
import { openTasks } from '../taskview.ts';

/** What is saved of a task: made with all of it, changed by what is given. */
export type ScheduleForm = Extract<Parameters<typeof actions.ask>[0], { readonly kind: 'save-schedule' }>['set'];

export const nameOf = (schedule: Pick<Schedules[number], 'task'> & { readonly name?: string | undefined }): string => schedule.name ?? schedule.task.trim().split('\n')[0]!;

/** None runs by itself now: all are paused, or the settings cannot be read. */
export const useHeld = (): boolean => bench.use((now) => now.together.paused !== undefined || now.together.problem !== undefined);

export function useGoals(): readonly GoalRow[] {
  const summaries = useStore((state) => state.summaries);
  const doing = bench.use((now) => now.doing);
  return useMemo(() => goalRows(summaries, doing), [summaries, doing]);
}

/** The keys went elsewhere on the page. When the whole window loses them, the field is still the one in hand, and what is in it is still being written. */
export const isLeft = (event: FocusEvent<HTMLElement>): boolean => document.activeElement !== event.currentTarget;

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

/** Makes a task, or changes what is given of the one with this id: there at once, whichever of the answer and the notice comes first. `why`: it could not be. */
export async function saveTask(set: ScheduleForm, schedule?: string): Promise<{ readonly saved: Schedules[number] } | { readonly why: string }> {
  const answer = await actions.ask({ kind: 'save-schedule', ...(schedule === undefined ? {} : { schedule }), set });
  if (!('schedule' in answer)) return { why: 'error' in answer ? answer.error : '' };
  bench.set((now) => ({ schedules: now.schedules.some((one) => one.id === answer.schedule.id) ? now.schedules.map((one) => (one.id === answer.schedule.id ? answer.schedule : one)) : [...now.schedules, answer.schedule] }));
  return { saved: answer.schedule };
}
