/**
 * A session with a long record is opened a part at a time (`session/opening.ts`): its last turns are there to be seen
 * within a few frames, and the rest is read as it comes, so that the window goes on moving and the whole takes its place
 * at once. What is shown of it until then is the conversation's end alone (`conversation.tsx`): everything else the
 * window says of a session goes by its whole record.
 */

import type { Response } from '@sccode/session/protocol';

import type { Asking } from './client.ts';
import { live } from './live.ts';
import { scanAll } from './scanned.ts';
import type { Line } from './store.ts';

/** The last turns of a session on its way. */
export interface Ahead {
  readonly project: string;
  readonly lines: readonly Line[];
}
export const ahead = live<{ readonly sessions: Readonly<Record<string, Ahead>> }>({ sessions: {} });
/** The session is there, or will not be. */
export function arrived(session: string): void {
  if (ahead.get().sessions[session] === undefined) return;
  const { [session]: _gone, ...sessions } = ahead.get().sessions;
  ahead.set({ sessions });
}

/** Told of a session as its last turns are there. */
const coming = new Set<(session: string) => void>();
export const whenAhead = (listener: (session: string) => void): void => void coming.add(listener);

/** Told of the record as far as it is there, after each part: what is made of it then is not to be made at the end. */
const reading = new Set<(session: string, project: string, lines: readonly Line[]) => void>();
export const whileRead = (listener: (session: string, project: string, lines: readonly Line[]) => void): void => void reading.add(listener);

/** Parts asked for at a time: one is read while the other is on its way. */
const AT_ONCE = 2;

/** The last turns are on screen before the rest is begun with. A window that is not seen draws no frames. */
const DRAWN_MS = 100;
const drawn = (): Promise<void> =>
  new Promise((done) => {
    setTimeout(done, DRAWN_MS);
    requestAnimationFrame(() => setTimeout(done));
  });

/** Opens a session, for as long as it is `wanted`. The answer is as of one opened whole. */
export async function openInParts(session: string, ask: (request: Asking) => Promise<Response>, wanted: () => boolean, seen = drawn): Promise<Response> {
  const first = await ask({ kind: 'open', session, inParts: true });
  if (!('glance' in first)) return first;
  const { project, lines: last } = first.glance;
  if (last.length > 0) {
    ahead.set(({ sessions }) => ({ sessions: { ...sessions, [session]: { project, lines: last } } }));
    for (const listener of coming) listener(session);
    await seen();
  }
  let asked = 0;
  const next = (): Promise<Response> => ask({ kind: 'record', session, part: (asked += 1) - 1 });
  const parts = Array.from({ length: AT_ONCE }, next);
  let lines: readonly Line[] = [];
  for (let more = true; more; ) {
    const answer = await parts.shift()!;
    if (!wanted() || !('part' in answer)) return wanted() ? ask({ kind: 'open', session }) : answer;
    lines = [...lines, ...answer.part];
    scanAll(lines);
    for (const listener of reading) listener(session, project, lines);
    more = answer.more;
    if (more) parts.push(next());
  }
  const answer = await ask({ kind: 'open', session, had: lines.length });
  return 'lines' in answer && answer.had === lines.length ? { ...answer, lines: [...lines, ...answer.lines] } : answer;
}
