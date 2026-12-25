/**
 * Records read beside the tabs (`membercolumns.tsx`): a member's session is fetched whole when a view of it comes and
 * followed as it is written, without a tab of its own. Let go with the last view of it, unless a tab has it.
 */

import { useEffect } from 'react';

import { failure } from './client.ts';
import { followed, type MemberRecord } from './followed.ts';
import { live } from './live.ts';
import { actions, getState, onConnected, onNotice, useStore } from './store.ts';

interface Now {
  readonly records: Readonly<Record<string, MemberRecord | undefined>>;
  readonly problems: Readonly<Record<string, string | undefined>>;
}
const now = live<Now>({ records: {}, problems: {} });
const readers = new Map<string, number>();

const put = (session: string, record: MemberRecord | undefined, problem?: string): void => {
  coming.delete(session);
  now.set(({ records, problems }) => ({ records: { ...records, [session]: record }, problems: { ...problems, [session]: problem } }));
};

/** What came since the last frame: several members write at once, many pieces a frame, and each is told of once in it. */
const coming = new Map<string, MemberRecord>();
let frame = 0;
function told(): void {
  frame = 0;
  const some = Object.fromEntries([...coming].filter(([session]) => readers.has(session)));
  coming.clear();
  now.set(({ records }) => ({ records: { ...records, ...some } }));
}

const reading = new Set<string>();
async function read(session: string): Promise<void> {
  reading.add(session);
  const answer = await actions.ask({ kind: 'open', session });
  reading.delete(session);
  if (!readers.has(session)) return;
  if ('lines' in answer) put(session, { lines: answer.lines, running: answer.running, words: answer.live?.text ?? '', thinking: (answer.live?.thought ?? '') !== '' && (answer.live?.text ?? '') === '', unsaved: answer.unsaved });
  else put(session, now.get().records[session], failure(answer));
}

onNotice((notice) => {
  if (!('session' in notice) || typeof notice.session !== 'string' || !readers.has(notice.session)) return;
  const { session } = notice;
  const record = coming.get(session) ?? now.get().records[session];
  // Being read, the answer has in it whatever was told before it.
  if (record === undefined || reading.has(session)) return;
  const next = followed(record, notice);
  if (next === undefined) return void read(session);
  if (next === record) return;
  coming.set(session, next);
  frame ||= requestAnimationFrame(told);
});
onConnected(() => {
  for (const session of readers.keys()) void read(session);
});

/** The record of a session, from when a view of it comes to when it goes; why not, where it cannot be read. */
export function useMemberRecord(session: string): { readonly record: MemberRecord | undefined; readonly problem: string | undefined } {
  /** A tab closed lets the session go for this view too: it is asked for again. */
  const tab = useStore((state) => state.tabs.includes(session));
  useEffect(() => {
    readers.set(session, (readers.get(session) ?? 0) + 1);
    return () => {
      const left = (readers.get(session) ?? 1) - 1;
      if (left > 0) return void readers.set(session, left);
      readers.delete(session);
      put(session, undefined);
      if (!getState().tabs.includes(session)) void actions.ask({ kind: 'close', session });
    };
  }, [session]);
  useEffect(() => void read(session), [session, tab]);
  return { record: now.use(({ records }) => records[session]), problem: now.use(({ problems }) => problems[session]) };
}
