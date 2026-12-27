/**
 * When the sessions on the workbench did what (`session/track.ts`): asked for once, when a session's line is drawn, and
 * told on from then with what the host says it is doing. Kept while the line is there.
 */

import { useEffect, useMemo } from 'react';

import { joinedTracks, type TrackTurn } from '@sccode/session/track';

import { live } from './live.ts';
import { actions, onNotice, useStore } from './store.ts';

const tracks = live<Readonly<Record<string, readonly TrackTurn[] | undefined>>>({});
/** So far back a line can show (`stagetrack.ts`), and turns that ended before that are let go. */
const BACK_MS = 180 * 60_000;
const recent = (turns: readonly TrackTurn[]): readonly TrackTurn[] => {
  const since = (turns.at(-1)?.to ?? Date.now()) - BACK_MS;
  return turns.some((turn) => turn.to !== undefined && turn.to < since) ? turns.filter((turn) => turn.to === undefined || turn.to >= since) : turns;
};

onNotice((notice) => {
  if (notice.notice !== 'doing' || notice.track === undefined) return;
  const { session, track } = notice;
  const had = tracks.get()[session];
  // Told before the answer is here it is in the answer.
  if (had !== undefined) tracks.set({ [session]: recent(joinedTracks(had, track)) });
});

/**
 * Asked for again as the session begins and ends (`goes`): one that was closed is told on only from the asking after it
 * was opened. `ended`: when it was last over; what it did then may be long ago. Undefined until it is known.
 */
export function useTrack(session: string, goes: boolean, ended: string | undefined): readonly TrackTurn[] | undefined {
  const connected = useStore((state) => state.connected);
  useEffect(() => {
    if (!connected) return undefined;
    let gone = false;
    const since = Math.min(Date.now(), ended === undefined ? Infinity : Date.parse(ended)) - BACK_MS;
    void actions.ask({ kind: 'track', session, since }).then((answer) => {
      if (!gone && 'track' in answer) tracks.set({ [session]: answer.track });
    });
    return () => {
      gone = true;
    };
  }, [connected, session, goes]);
  useEffect(() => () => tracks.set({ [session]: undefined }), [session]);
  return tracks.use((now) => now[session]);
}
const NONE: Readonly<Record<string, undefined>> = {};
/** Of all of them, for what they show together; `on`: that is by them. */
export function useTracks(sessions: readonly string[], on: boolean): readonly TrackTurn[] {
  const all: ReturnType<typeof tracks.get> = tracks.use((now) => (on ? now : NONE));
  return useMemo(() => sessions.flatMap((session) => all[session] ?? []), [all, sessions]);
}
