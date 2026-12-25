/**
 * What a session may use and what it has used, the same wherever it is shown: the row of tools, the budget and the
 * members. Its own record says what its own questions spent; what its members and side questions did, the service.
 */

import { useEffect, useMemo } from 'react';

import { purseOf } from './meters.ts';
import { actions, useStore, type Line } from './store.ts';

/** `needed`: the sum is shown even with no budget set, so it is asked for. */
export function usePurse(session: string, lines: readonly Line[], needed = false): { readonly limit?: number; readonly spent: number } {
  const beside = useStore((state) => state.members[session]?.beside);
  const purse = useMemo(() => purseOf(lines, beside), [lines, beside]);
  const wanted = beside === undefined && (needed || purse.limit !== undefined);
  useEffect(() => {
    if (wanted) void actions.refreshMembers(session);
  }, [session, wanted]);
  return purse;
}
