/** How the scheduled tasks' runs went, asked for while a window shows them: the last one of each, or the latest of one. */

import { useEffect, useState } from 'react';

import { bench } from './bench.ts';
import { live } from './live.ts';
import { actions } from './store.ts';
import type { Run } from './taskrows.ts';

/** Asked again whenever a schedule changes, or which sessions are at work (not what they are doing at each step). */
function useAsked(schedule: string | undefined, limit: number | undefined, take: (runs: readonly Run[] | undefined) => void): void {
  const schedules = bench.use((now) => now.schedules);
  const working = bench.use((now) => Object.keys(now.doing).sort().join());
  useEffect(() => {
    let wanted = true;
    void actions.ask({ kind: 'schedule-runs', ...(schedule === undefined ? {} : { schedule }), ...(limit === undefined ? {} : { limit }) }).then((answer) => wanted && take('runs' in answer ? answer.runs : undefined));
    return () => {
      wanted = false;
    };
  }, [schedule, limit, schedules, working]);
}

/** Kept once known: opened again, the list stands there at once and is brought up to date. */
const lasts = live<{ readonly of?: Readonly<Record<string, Run>> }>({});
/** The last run of each schedule by its id; undefined until it is known. */
export function useLastRuns(): Readonly<Record<string, Run>> | undefined {
  // That they could not be read is no reason to show no tasks.
  useAsked(undefined, undefined, (runs) => lasts.set((now) => ({ of: runs === undefined ? (now.of ?? {}) : Object.fromEntries(runs.map((run) => [run.schedule, run])) })));
  return lasts.use((now) => now.of);
}

/** The latest runs of one, the last first; undefined until they are known. */
export function useRuns(schedule: string, limit: number): readonly Run[] | undefined {
  const [known, setKnown] = useState<readonly Run[] | undefined>();
  useAsked(schedule, limit, (runs) => setKnown((had) => runs ?? had ?? []));
  return known;
}
