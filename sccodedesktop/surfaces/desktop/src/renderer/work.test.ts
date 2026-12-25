/** The work under way, as the window has it, when the service has gone away and come back. */

import { expect, it } from 'vitest';

import { answers, attach, eachAlone, kept, settle } from './storekit.ts';

eachAlone();

const JOB = { id: 'c1.1', session: 'a', command: 'npm run dev', began: '2026-01-01T00:00:00Z', tail: '' };
const MEMBER = { name: 'tests', session: 'a-1', working: true, task: 'run them', edited: [], spent: 0 };

it('what ended with the service is not shown as running once it is back', async () => {
  kept.set('sccode.window', JSON.stringify({ tabs: ['a'] }));
  const { getState } = await import('./store.ts');
  const { work } = await import('./work.ts');
  const first = attach();
  await answers(first);
  first.give({ notice: 'job', job: JOB });
  first.give({ notice: 'job', job: { ...JOB, session: 'closed' } });
  first.give({ notice: 'members', session: 'a', members: [MEMBER], spent: 5, beside: 5 });
  first.give({ notice: 'live', session: 'a', live: { kind: 'delta', part: { type: 'think', text: 'so' } } });
  first.give({ notice: 'live', session: 'a', live: { kind: 'retry', attempt: 1, inMs: 60_000, reason: 'overloaded' } });
  expect(work.get().jobs['a']).toHaveLength(1);

  const again = attach();
  await answers(again, { said: { jobs: { jobs: [{ ...JOB, ended: { at: '2026-01-01T00:01:00Z', code: null, signal: null, lost: 'ended' } }] }, members: { members: [{ ...MEMBER, working: false }], spent: 5, beside: 5 } } });
  await settle();
  expect(work.get().jobs['a']?.filter((job) => job.ended === undefined)).toEqual([]);
  expect(work.get().jobs['closed']).toBeUndefined();
  expect(getState().members['a']?.members.map((one) => one.working)).toEqual([false]);
  expect(work.get()).toMatchObject({ retrying: {}, thinking: {} });
  expect(Object.keys({ ...work.get().retrying, ...work.get().thinking })).toEqual([]);
});

it('the background commands of every session are those the service tells of, and no others', async () => {
  await import('./store.ts');
  const { refreshJobs, work } = await import('./work.ts');
  const port = attach();
  await answers(port);
  port.give({ notice: 'job', job: JOB });
  const asked = refreshJobs();
  await answers(port, { said: { jobs: { jobs: [{ ...JOB, session: 'b' }] } } });
  await asked;
  expect(Object.entries(work.get().jobs).flatMap(([session, jobs]) => (jobs ?? []).map(() => session))).toEqual(['b']);
});

it('a turn is on its way from when it is told until its beginning is in the record, and not once it is over', async () => {
  await import('./store.ts');
  const { hear, work } = await import('./work.ts');
  hear({ notice: 'turn', session: 'a', running: true }, 5000);
  expect(work.get().begun).toEqual({ a: 5000 });
  hear({ notice: 'fact', session: 'a', line: { line: 2, at: '2026-01-01T00:00:02Z', kind: 'snapshot', turn: 1, edge: 'start', tree: 't' } }, 5100);
  expect(work.get().begun).toEqual({ a: 5000 });
  hear({ notice: 'fact', session: 'a', line: { line: 3, at: '2026-01-01T00:00:03Z', kind: 'turn-start', n: 1, after: 0, by: 'person' } }, 5200);
  expect(work.get().begun).toEqual({});
  // One that failed before it began.
  hear({ notice: 'turn', session: 'a', running: true }, 6000);
  hear({ notice: 'turn', session: 'a', running: false }, 6100);
  expect(work.get().begun).toEqual({});
});

it('its words come from the first of them until they are in the record, whatever it does meanwhile', async () => {
  await import('./store.ts');
  const { hear, work } = await import('./work.ts');
  const part = (type: 'text' | 'think'): void => hear({ notice: 'live', session: 'a', live: { kind: 'delta', part: { type, text: 'so' } } }, 7000);
  part('think');
  expect(work.get().answering).toEqual({});
  part('text');
  hear({ notice: 'live', session: 'a', live: { kind: 'delta', part: { type: 'text', text: ' it is' } } }, 7400);
  hear({ notice: 'live', session: 'a', live: { kind: 'writing', tool: 'write', lines: 3 } }, 7600);
  expect(work.get().answering).toEqual({ a: 7000 });
  hear({ notice: 'fact', session: 'a', line: { line: 4, at: '2026-01-01T00:00:04Z', kind: 'said', who: 'agent', parts: [{ type: 'text', text: 'so it is' }] } }, 7700);
  expect(work.get().answering).toEqual({});
  // Asked again, it begins anew.
  part('text');
  hear({ notice: 'live', session: 'a', live: { kind: 'retry', attempt: 1, inMs: 60_000, reason: 'overloaded' } }, 7900);
  expect(work.get().answering).toEqual({});
});
