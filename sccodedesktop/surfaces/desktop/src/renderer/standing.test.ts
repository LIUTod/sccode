import { afterEach, describe, expect, it } from 'vitest';

import type { SessionSummary } from '@sccode/session/protocol';

import type { Doings } from './benchrows.ts';
import { setPrefs } from './prefs.ts';
import { atWork, inUse, standingOf } from './standing.ts';
import type { Question, State } from './store.ts';

const state = (questions: readonly unknown[], summaries: readonly unknown[] = [], sessions: unknown = {}): Pick<State, 'summaries' | 'sessions' | 'questions'> => ({ questions: questions as Question[], summaries: summaries as SessionSummary[], sessions: sessions as State['sessions'] });

describe('how the work stands, for the tray and the badge', () => {
  afterEach(() => setPrefs({ language: 'zh' }));

  it('counts the sessions with a turn under way, and those with commands in the background', () => {
    const turn = { n: 1, by: 'person', since: '' };
    const doing = { a: { turn }, b: { jobs: 2 }, c: { turn, jobs: 1 }, lead: { members: { working: 2, all: 3 } }, goal: { goal: {} }, rests: { members: { working: 0, all: 3 } } } as unknown as Doings;
    expect(atWork(doing)).toMatchObject({ running: 3, jobs: 2 });
    expect(atWork({})).toEqual({ running: 0, jobs: 0, goals: 0, later: 0 });
  });

  it('counts what goes on by itself: goals, at work or waiting for a service, and turns set for later', () => {
    const goal = { text: 'Ship it.', state: 'active' };
    const doing = { a: { turn: { n: 1, by: 'app', since: '' }, goal }, b: { goal: { ...goal, state: 'paused', resumeAt: '2026-12-24T10:00:00.000Z' } }, c: { resumeAt: '2026-12-24T10:00:00.000Z' }, d: { jobs: 1 } } as unknown as Doings;
    expect(atWork(doing)).toEqual({ running: 1, jobs: 1, goals: 2, later: 1 });
  });

  it('one sccode learns in by itself is no work of the person’s; one they had it begin is, and so is what they have it do there', () => {
    const begun = { n: 1, by: 'schedule', since: '' };
    const at = (one: object): Doings => ({ a: { turn: begun, jobs: 1, members: { working: 1, all: 1 }, ...one } }) as unknown as Doings;
    const kept = state([], [{ id: 'a', title: '自行学习', project: '/work/shop' }]);
    const alone = standingOf(kept, at({ learns: 'app' }));
    expect([alone.running, alone.jobs, alone.going]).toEqual([0, 0, []]);
    // It uses tokens as any other does.
    expect([inUse(at({ learns: 'app' })), inUse({})]).toEqual([true, false]);
    for (const theirs of [{ learns: 'person' }, { learns: 'app', turn: { ...begun, by: 'person' } }]) {
      const its = standingOf(kept, at(theirs));
      expect([its.running, its.jobs, its.going]).toEqual([1, 1, [{ session: 'a', title: '自行学习' }]]);
    }
  });

  it('says each thing that waits, and each session at work that does not, under its title', () => {
    const asks = [
      { question: 1, session: 'a', kind: 'key', text: 'run: npm install' },
      { question: 2, session: 'b', kind: 'answer', text: '哪一个？' },
      { question: 3, session: 'c', kind: 'key', text: 'something the lock says' },
      // Of the same step: on the card of the first.
      { question: 4, session: 'b', kind: 'answer', text: '什么时候？' },
    ];
    const kept = state(asks, [{ id: 'a', title: '整理依赖' }, { id: 'b', title: '' }, { id: 'd', title: '修复构建', project: '/work/shop' }], { b: { lines: [{ kind: 'said', who: 'person', text: '写迁移脚本' }] } });
    expect(standingOf(kept, { a: { turn: { n: 1, by: 'person', since: '' } }, c: { jobs: 1 }, d: { turn: { n: 1, by: 'person', since: '' } } })).toEqual({
      waiting: [
        { session: 'a', kind: 'key', title: '整理依赖' },
        { session: 'b', kind: 'answer', title: '写迁移脚本' },
        { session: 'c', kind: 'key', title: '新会话' },
      ],
      // Held on questions of their own, both that are at work.
      going: [{ session: 'd', title: '修复构建' }],
      running: 2,
      jobs: 1,
      goals: 0,
      later: 0,
    });
    setPrefs({ language: 'en' });
    expect(standingOf(kept, {}).waiting.map((one) => one.title)).toEqual(['整理依赖', '写迁移脚本', 'New session']);
  });
});
