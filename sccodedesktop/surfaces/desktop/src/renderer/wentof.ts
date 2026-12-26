/**
 * How the last turn of a session went (`session/went.ts`), asked for once it is over. What came is shown while it is the
 * last, and asked for again each time it comes in sight, and when what the session may use was set: a turn taken back or
 * a budget raised changes it with no turn after it.
 */

import { useEffect } from 'react';

import type { Response, SessionSummary } from '@sccode/session/protocol';

import { live } from './live.ts';
import { actions, useStore } from './store.ts';

export type Answers = NonNullable<Extract<Response, { went?: unknown }>['went']>;

/** By session, with the end it is of: another end, and it is asked for again. */
const kept = live<Readonly<Record<string, { readonly of: string; readonly went?: Answers }>>>({});
/** How often each was asked for: only what the last asking brought counts, however often it came in sight meanwhile. */
const asked = new Map<string, number>();
const nameOf = (last: NonNullable<SessionSummary['last']>): string => `${String(last.n)} ${last.state} ${last.at}`;

/** Undefined while it is not here: what stood there before stays until then. `over`: nothing of it runs. */
export function useWent(session: string, last: SessionSummary['last'], over: boolean): Answers | undefined {
  const of = last === undefined || last.state === 'running' ? undefined : nameOf(last);
  const had = kept.use((now) => now[session]);
  const connected = useStore((state) => state.connected);
  /** Told anew with each budget set (`host.ts`), its members as they stand. */
  const told = useStore((state) => state.members[session]);
  useEffect(() => {
    if (!over || of === undefined || !connected) return;
    const mine = (asked.get(session) ?? 0) + 1;
    asked.set(session, mine);
    void actions.ask({ kind: 'went', session }).then((answer) => {
      if (mine === asked.get(session) && !('error' in answer)) kept.set((now) => ({ ...now, [session]: { of, ...('went' in answer && answer.went !== undefined ? { went: answer.went } : {}) } }));
    });
  }, [over, connected, session, of, told]);
  return had?.of === of ? had?.went : undefined;
}
