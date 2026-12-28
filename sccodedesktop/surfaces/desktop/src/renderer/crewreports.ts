/**
 * What became of the members of a session that were not waited for, for whatever shows one (`course.tsx`, `crewtree.tsx`,
 * `steps.tsx`): from the session's own record, which holds the report of each. It says so after a restart too, and
 * when the member has been given something else since. Of one no report came of, the service is asked.
 */

import { useEffect, useMemo } from 'react';

import type { CallView } from '@sccode/session/transcript';

import { notWaitedFor, reportsIn, type Reports } from './crewview.ts';
import { transcriptOf } from './steady.ts';
import { actions, getState, useStore, type SessionState } from './store.ts';
import { leadOf } from './work.ts';

const NONE: Reports = new Map();
const readFrom = (session: SessionState | undefined): Reports => (session === undefined ? NONE : reportsIn(transcriptOf(session.lines).turns));
export const reportsOf = (session: string): Reports => readFrom(getState().sessions[session]);

/** Of the members given a task in these steps; the same until another ends. */
export function useReports(session: string, calls: readonly CallView[]): Reports {
  const given = useMemo(() => notWaitedFor(calls), [calls]);
  const lead = leadOf(session);
  const told = useStore((state) => {
    if (given.length === 0) return '';
    const all = readFrom(state.sessions[session]);
    return given.flatMap(({ id }) => ((one) => (one === undefined ? [] : [`${id}\n${String(one.since)}\n${one.text.split('\n')[0]!}`]))(all.get(id))).join('\0');
  });
  const unknown = useStore((state) => given.length > 0 && state.members[lead] === undefined && given.some(({ id }) => !readFrom(state.sessions[session]).has(id)));
  useEffect(() => {
    if (unknown) void actions.refreshMembers(lead);
  }, [unknown, lead]);
  return useMemo(() => (told === '' ? NONE : reportsOf(session)), [session, told]);
}
