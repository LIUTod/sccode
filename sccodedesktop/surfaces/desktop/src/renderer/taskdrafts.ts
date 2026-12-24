/**
 * What is typed in the form of a scheduled task and not yet saved: kept until it is saved or thrown away, also when the
 * window or the program is closed meanwhile. One for each task, and one for a new one (under '').
 */

import { bench, type Schedules } from './bench.ts';
import { formOf, type EveryForm } from './every.ts';
import { live } from './live.ts';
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
}

export const LATE_HOURS = 12;
export const grouped = (n: number): string => n.toLocaleString('en-US');

/** The form as it opens: of a task that is there, or of a new one in `project`. */
export function draftOf(had: Schedule | undefined, project = ''): Draft {
  if (had === undefined) return { name: '', task: '', project, every: formOf(undefined), timeZone: localZone(), budget: '200,000', lateHours: String(LATE_HOURS), mode: 'ask' };
  return { name: had.name ?? '', task: had.task, project: had.project, every: formOf(had.every), timeZone: had.timeZone ?? localZone(), budget: grouped(had.budget), lateHours: String(had.lateHours ?? LATE_HOURS), mode: had.mode ?? 'ask' };
}
/** Whether anything in it was changed by the person. */
export const differs = (draft: Draft, first: Draft): boolean => JSON.stringify(draft) !== JSON.stringify({ ...draft, ...first });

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
