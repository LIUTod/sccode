/**
 * What is typed in the form of a scheduled task and not yet saved: kept until it is saved or thrown away, also when the
 * window or the program is closed meanwhile. One for each task, and one for a new one (under '').
 */

import type { Request } from '@sccode/session/protocol';

import { bench, type Schedules } from './bench.ts';
import { everyOf, formOf, type EveryForm } from './every.ts';
import { t } from './i18n.ts';
import { live } from './live.ts';
import { tokens } from './meters.ts';
import { amountOf } from './taskrows.ts';
import { localZone } from './zones.ts';

export type Schedule = Schedules[number];
/** What its runs may do: work in the project, or only read (`Schedule.mode`). */
export type RunMode = 'ask' | 'read-only';

export interface Draft {
  readonly name: string;
  readonly task: string;
  readonly project: string;
  readonly every: EveryForm;
  readonly timeZone: string;
  readonly budget: string;
  readonly lateHours: string;
  readonly mode: RunMode;
  /** Only what a task there already is to do was written. */
  readonly words?: true;
}
/** What is saved of a task: made with all of it, changed by what is given. */
export type ScheduleForm = Extract<Request, { readonly kind: 'save-schedule' }>['set'];

export const LATE_HOURS = 12;
export const grouped = (n: number): string => n.toLocaleString('en-US');
/** Whether an amount is the same number when it is shortened: 200,000 is, 200,400 is not. */
export const isRound = (n: number): boolean => amountOf(tokens(n)) === n;
/** An amount somebody set, as it was set: it is no reading, and two of them are never said alike. */
export const budgetWords = (budget: number): string => t('{n} token', { n: isRound(budget) ? tokens(budget) : grouped(budget) });

/** The form as it opens: of a task that is there, or of a new one in `project`. */
export function draftOf(had: Schedule | undefined, project = ''): Draft {
  if (had === undefined) return { name: '', task: '', project, every: formOf(undefined), timeZone: localZone(), budget: '200,000', lateHours: String(LATE_HOURS), mode: 'ask' };
  return { name: had.name ?? '', task: had.task, project: had.project, every: formOf(had.every), timeZone: had.timeZone ?? localZone(), budget: grouped(had.budget), lateHours: String(had.lateHours ?? LATE_HOURS), mode: had.mode ?? 'ask' };
}
/** Whether anything in it was changed by the person. */
export const differs = (draft: Draft, first: Draft): boolean => JSON.stringify(draft) !== JSON.stringify({ ...draft, ...first });

/** What of a draft differs from the task as it stands: only that is sent, so what was changed meanwhile stays. Undefined while something in it cannot be read. */
export function changesIn(schedule: Schedule, its: Draft): ScheduleForm | undefined {
  const now = draftOf(schedule);
  const [every, budget, task] = [everyOf(its.every), amountOf(its.budget), its.task.trim()];
  if (every === undefined || budget === undefined || task === '') return undefined;
  return {
    ...(its.name === now.name ? {} : { name: its.name }),
    ...(task === now.task.trim() ? {} : { task }),
    ...(its.project === now.project ? {} : { project: its.project }),
    // The same time in other words is no change: saved, the runs would be counted anew from then.
    ...(JSON.stringify(every) === JSON.stringify(everyOf(now.every)) ? {} : { every }),
    ...(its.timeZone === now.timeZone ? {} : { timeZone: its.timeZone }),
    ...(budget === schedule.budget ? {} : { budget }),
    ...(its.lateHours === now.lateHours ? {} : { lateHours: Number(its.lateHours) }),
    ...(its.mode === now.mode ? {} : { mode: its.mode === 'ask' ? null : its.mode }),
  };
}
/** What was written of a task, is not in it, and could be saved. */
export function unsavedOf(schedule: Schedule, kept: Draft | undefined): ScheduleForm | undefined {
  const set = kept === undefined ? undefined : changesIn(schedule, kept.words === true ? { ...draftOf(schedule), task: kept.task } : kept);
  return set === undefined || Object.keys(set).length === 0 ? undefined : set;
}

const KEPT = 'sccode.task-drafts';
/** What was written down before, by whichever version: what it did not have yet is as in a new form. */
export function draftsIn(text: string | null): Readonly<Record<string, Draft>> {
  try {
    // A minute that is no number was written as null.
    const kept = JSON.parse(text ?? '{}', (key, value: unknown) => (key === 'minute' && value === null ? Number.NaN : value)) as Readonly<Record<string, Partial<Draft>>>;
    const blank = draftOf(undefined);
    return Object.fromEntries(Object.entries(kept).flatMap(([id, one]) => (typeof one?.task === 'string' ? [[id, { ...blank, ...one, every: { ...blank.every, ...one.every } }]] : [])));
  } catch {
    return {};
  }
}
const read = (): Readonly<Record<string, Draft>> => {
  try {
    return draftsIn(localStorage.getItem(KEPT));
  } catch {
    return {};
  }
};
export const drafts = live<{ readonly of: Readonly<Record<string, Draft>> }>({ of: read() });

/** Keeps what is typed for a task (`''`: a new one), or lets go of it. Those of tasks no longer there go too. */
export function keepDraft(id: string, draft: Draft | undefined): void {
  const there = new Set(['', id, ...bench.get().schedules.map((one) => one.id)]);
  const of = Object.fromEntries([...Object.entries(drafts.get().of).filter(([key]) => key !== id && there.has(key)), ...(draft === undefined ? [] : [[id, draft] as const])]);
  drafts.set({ of });
  try {
    localStorage.setItem(KEPT, JSON.stringify(of));
  } catch {
    // Then it is kept only while the window is open.
  }
}
