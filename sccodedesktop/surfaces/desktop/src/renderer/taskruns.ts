/** How the scheduled tasks' runs went, asked for while a window shows them: the last one of each, or the latest of one; and by day. */

import { useEffect, useState } from 'react';

import { bench } from './bench.ts';
import { live } from './live.ts';
import { actions } from './store.ts';
import type { RunDays } from './taskdays.ts';
import type { Run } from './taskrows.ts';

type Asked = Omit<Extract<Parameters<typeof actions.ask>[0], { kind: 'schedule-runs' }>, 'kind'>;
interface Known {
  readonly runs: readonly Run[];
  readonly days: RunDays;
}

/** Asked again whenever a schedule changes, or which sessions are at work (not what they are doing at each step). `take`: undefined when it could not be read. */
function useAsked(asked: Asked, take: (known: Known | undefined) => void): void {
  const schedules = bench.use((now) => now.schedules);
  const working = bench.use((now) => Object.keys(now.doing).sort().join());
  useEffect(() => {
    let wanted = true;
    void actions.ask({ kind: 'schedule-runs', ...asked }).then((answer) => wanted && take('runs' in answer ? { runs: answer.runs, days: answer.days ?? {} } : undefined));
    return () => {
      wanted = false;
    };
  }, [asked.schedule, asked.day, asked.limit, schedules, working]);
}

export interface Lasts {
  /** The last run of each schedule by its id. */
  readonly of: Readonly<Record<string, Run>>;
  readonly days: RunDays;
}
/** Kept once known: opened again, the list stands there at once and is brought up to date. */
const lasts = live<{ readonly known?: Lasts }>({});
/** How each schedule last ran, and the last `days` days of all of them; undefined until it is known. */
export function useLastRuns(days: number): Lasts | undefined {
  // That they could not be read is no reason to show no tasks.
  useAsked({ days }, (its) => lasts.set((now) => ({ known: its === undefined ? (now.known ?? { of: {}, days: {} }) : { of: Object.fromEntries(its.runs.map((run) => [run.schedule, run])), days: its.days } })));
  return lasts.use((now) => now.known);
}

/** The latest runs of one, the last first, or those of one `day`; and its last `days` days. Undefined until they are known. */
export function useRuns(schedule: string, { limit, days, day }: { readonly limit: number; readonly days: number; readonly day: string | undefined }): Known | undefined {
  const [known, setKnown] = useState<Known | undefined>();
  useAsked({ schedule, limit, days, ...(day === undefined ? {} : { day }) }, (its) => setKnown((had) => its ?? had ?? { runs: [], days: {} }));
  return known;
}
