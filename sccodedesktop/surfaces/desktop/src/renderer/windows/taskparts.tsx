/** What the pages of the tasks' window share: the frame of a page, how a task is saved, and those run again from here. */

import { useMemo, type FocusEvent, type ReactNode } from 'react';

import { bench, type Schedules } from '../bench.ts';
import { t } from '../i18n.ts';
import { live } from '../live.ts';
import { Sectioned } from '../sections.tsx';
import { actions, useStore } from '../store.ts';
import type { ScheduleForm } from '../taskdrafts.ts';
import { goalRows, type GoalRow } from '../taskrows.ts';
import { openTasks } from '../taskview.ts';

/** So many of the last days are shown of every task. */
export const DAYS = 14;

export const nameOf = (schedule: Pick<Schedules[number], 'task'> & { readonly name?: string | undefined }): string => schedule.name ?? schedule.task.trim().split('\n')[0]!;

/** None runs by itself now: all are paused, or the settings cannot be read. */
export const useHeld = (): boolean => bench.use((now) => now.together.paused !== undefined || now.together.problem !== undefined);

export function useGoals(): readonly GoalRow[] {
  const summaries = useStore((state) => state.summaries);
  const doing = bench.use((now) => now.doing);
  return useMemo(() => goalRows(summaries, doing), [summaries, doing]);
}

/** Run again from here, each with the run that stood there then: they stay where they were until the new one has ended. */
export const again = live<{ readonly of: ReadonlyMap<string, string> }>({ of: new Map() });
export async function runAgain(id: string, was: string): Promise<void> {
  again.set((now) => ({ of: new Map([...now.of, [id, was]]) }));
  const answer = await actions.ask({ kind: 'run-schedule', schedule: id });
  if (!('error' in answer)) return;
  again.set((now) => ({ of: new Map([...now.of].filter(([one]) => one !== id)) }));
  actions.fail(t('未能运行任务'), answer.error);
}

/** The keys went elsewhere on the page. When the whole window loses them, the field is still the one in hand, and what is in it is still being written. */
export const isLeft = (event: FocusEvent<HTMLElement>): boolean => document.activeElement !== event.currentTarget;

/** The page beside the list. Where it has the window to itself, the way back to the list stands over its name. */
export function TasksPage({ name, side, foot, children }: { readonly name: string; readonly side?: ReactNode; readonly foot?: ReactNode; readonly children: ReactNode }) {
  return (
    <Sectioned beneath label={name} name={name} back={{ name: t('任务|window'), run: () => openTasks({ page: 'list' }) }} side={side} foot={foot}>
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
