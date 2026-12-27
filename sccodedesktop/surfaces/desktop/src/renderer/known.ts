/**
 * What words written on the workbench go by in sessions no tab has read: the model and the level each asks, its
 * permission and its goal. It is asked for whenever one is chosen or its card is written on, and the service's notices
 * change it from then on, as they do a session with a tab (`store.ts`): what was changed elsewhere holds here too.
 */

import { live } from './live.ts';
import { actions, getState, modelOf, onConnected, onNotice, useStore, type Mode, type SessionState } from './store.ts';

/** Of its lines the last that set its goal. */
export type Known = Pick<SessionState, 'model' | 'thinking' | 'mode' | 'lines' | 'goalNext'>;
export const known = live<{ readonly by: Readonly<Record<string, Known | undefined>>; /** How often the service was away since. */ readonly away: number }>({ by: {}, away: 0 });
const change = (id: string, more: Partial<Known>): void =>
  known.set(({ by }) => {
    const its = by[id];
    return its === undefined ? {} : { by: { ...by, [id]: { ...its, ...more } } };
  });

/** Asks for it; one with a tab is known, and followed, there. */
export async function lookAt(id: string): Promise<void> {
  if (getState().sessions[id] !== undefined) return;
  const answer = await actions.ask({ kind: 'open', session: id });
  if (!('lines' in answer)) return;
  const { model, thinking, mode, goalNext } = answer;
  known.set(({ by }) => ({ by: { ...by, [id]: { model, thinking, mode, goalNext, lines: answer.lines.filter((line) => line.kind === 'set' && line.what === 'goal').slice(-1) } } }));
  if (!getState().tabs.includes(id)) void actions.ask({ kind: 'close', session: id });
}
onNotice((notice) => {
  if (notice.notice === 'goal-next') return change(notice.session, { goalNext: notice.goal });
  if (notice.notice !== 'fact' || notice.line.kind !== 'set') return;
  const { what, to } = notice.line;
  if (what === 'permission') change(notice.session, { mode: to as Mode });
  else if (what === 'goal') change(notice.session, { lines: [notice.line] });
  else if (what === 'model' && typeof to === 'string') change(notice.session, modelOf(to));
});
// What was changed while the service was away was not told.
onConnected(() => known.set(({ away }) => ({ by: {}, away: away + 1 })));

/** Undefined while it is not known. */
export const knownOf = (id: string): Known | undefined => getState().sessions[id] ?? known.get().by[id];
/** Follows a part of it. */
export function useKnown<P>(id: string, select: (its: Known | undefined) => P): P {
  const read = useStore((state) => state.sessions[id] !== undefined);
  const there = useStore((state) => select(state.sessions[id]));
  const here = known.use(({ by }) => select(by[id]));
  return read ? there : here;
}
