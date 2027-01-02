/** How a task given to a member stands: while it is its last one, after it was told more, and when only the record is there. */

import { describe, expect, it } from 'vitest';

import type { MemberView } from '@sccode/session/protocol';
import type { CallView, TurnView } from '@sccode/session/transcript';

import { answerIn, branchOf, crewsIn, memberOf, reportsIn, taskStands, tasksAtWork } from './crewview.ts';

const call = (id: string, args: object, more: Partial<CallView> = {}): CallView => ({ id, tool: 'member', args, nested: [], ...more });
const api: MemberView = { session: 's1', name: 'api', call: 'c1.1', task: 'Check the timeouts.', working: true, steps: 4, tokens: 10, cached: 0, edited: [], began: '2026-12-23T08:00:00Z', lately: [{ id: 'c4', tool: 'read', args: { path: 'a.ts' }, nested: [] }] };
const given = call('c1.1', { name: 'api', task: 'Check the timeouts.' });

describe('a branch', () => {
  it('while it works: its latest steps, since when; and that it waits for the person', () => {
    expect(branchOf(given, api, false, true)).toEqual({ name: 'api', task: 'Check the timeouts.', state: 'running', session: 's1', steps: 4, edited: 0, began: '2026-12-23T08:00:00Z', lately: api.lately });
    expect(branchOf(given, api, true, true).state).toBe('waiting');
  });

  it('told more while it works: its branch keeps its steps, and is told as at work still', () => {
    const told: MemberView = { ...api, latest: { who: 'lead', text: 'Also the retries.', joins: true } };
    expect(branchOf(given, told, false, true)).toMatchObject({ state: 'running', steps: 4, lately: api.lately });
    const more = call('c2.1', { to: 'api', task: 'Also the retries.' }, { gate: { allow: true, by: 'rule', rule: 'own-member-at-work' } });
    expect(branchOf(more, told, false, true)).toMatchObject({ state: 'running', again: 'joins' });
    expect(tasksAtWork([told]).split('\0')).toHaveLength(2);
  });

  it('given a moment ago, before the host has told of it: running, by the call', () => {
    expect(branchOf(call('c1', { task: 'Look.\nMore.' }, { began: '2026-12-23T08:00:00Z' }), undefined, false, true)).toEqual({ name: '', task: 'Look.', state: 'running', lately: [], began: '2026-12-23T08:00:00Z' });
    expect(branchOf(given, undefined, false, false).state).toBe('lost');
  });

  it('not waited for, from the beginning or since: at work in the background until it has ended', () => {
    const given = (text: string): CallView => call('c1.1', { name: 'api', task: 'Check the timeouts.' }, { result: { ok: true, session: 's1', text } });
    const now = given('Member api is working on it; you are told when it ends.');
    expect(branchOf(now, api, false, false)).toMatchObject({ state: 'running', behind: true });
    expect(branchOf(given('Member api is working on it; you are told when it ends. So far: 4 steps in 2 min.'), { ...api, inLine: true }, false, true)).toMatchObject({ state: 'line', behind: true });
    expect(branchOf(given('Member api is working on it; you are told when it ends. The person moved it to the background after 7 s. So far: 1 step in 7 s.'), api, false, true)).toMatchObject({ state: 'running', behind: true });
    expect(branchOf(now, { ...api, working: false, ended: 'done' }, false, false)).not.toHaveProperty('behind');
    // Told more at its work, by a call that waits for it: the turn waits for it again.
    expect(branchOf(now, { ...api, latest: { who: 'lead', text: 'And the retries.', joins: true }, awaited: true }, false, true)).not.toHaveProperty('behind');
    // Its lead has its report: what it is at now, it was asked by the person.
    expect(branchOf(given('Member api: done, 4 steps.\n\nBoth are 5 s.'), api, false, false)).not.toHaveProperty('behind');
  });

  it('ended: what it came to in a line, how long it took, no steps', () => {
    const ended: MemberView = { ...api, working: false, ended: 'done', over: '2026-12-23T08:01:30Z', last: 'Both are 5 s.', edited: ['a.ts'] };
    expect(branchOf(given, ended, false, false)).toMatchObject({ state: 'done', said: 'Both are 5 s.', took: 90_000, edited: 1, lately: [] });
    expect(branchOf(given, { ...ended, ended: 'failed', last: '401 Unauthorized', failure: 'key' }, false, false)).toMatchObject({ state: 'failed', said: '401 Unauthorized', failure: 'key' });
  });

  it('of a thousand steps and more: read as any other', () => {
    const text = 'Member api: done, 1,204 steps.\n\nAll of it is moved.';
    expect(branchOf({ ...given, result: { ok: true, ms: 1, text } }, undefined, false, false)).toMatchObject({ state: 'done', steps: 1204 });
    expect(answerIn(text)).toBe('All of it is moved.');
  });

  it('ended with something left undone: as the member says it, and afterwards from the report', () => {
    const ended: MemberView = { ...api, working: false, ended: 'done', over: '2026-12-23T08:01:30Z' };
    expect(branchOf(given, { ...ended, left: 'named' }, false, false)).toMatchObject({ state: 'done', left: 'named' });
    expect(branchOf(given, { ...ended, ended: 'cut' }, false, false)).toMatchObject({ state: 'done', left: 'limit' });
    const told = (text: string): unknown => branchOf({ ...given, result: { ok: true, session: 's1', text } }, undefined, false, false).left;
    expect(told('Member api: done, 2 steps. Its last answer named a next step, and nothing of that step was done.\n\nLet me look.')).toBe('named');
    expect(told('Member api: done, 2 steps. It wrote no last answer.')).toBe('empty');
    expect(told('Member api: done, 2 steps.\n\nThe report said: x. It wrote no last answer.')).toBeUndefined();
  });

  it('told more since: this task keeps its own end, from the call', () => {
    const first = { ...given, result: { ok: true, ms: 1200, session: 's1', text: 'Member api: done, 2 steps. It took 4 min 12 s. It edited a.ts.\n\nBoth are 5 s.\nDetails follow.' } };
    expect(branchOf(first, { ...api, task: 'And the retries.' }, true, true)).toMatchObject({ state: 'done', steps: 2, said: 'Both are 5 s.', took: 1200, lately: [] });
    const failed = { ...given, result: { ok: false, session: 's1', text: 'Member api: failed (overloaded), 1 step.' } };
    expect(branchOf(failed, undefined, false, false)).toMatchObject({ state: 'failed', steps: 1, said: 'overloaded' });
  });

  it('not given, refused, or not waited for', () => {
    expect(branchOf({ ...given, result: { ok: false, text: 'Not given: there is already a member api; to give it more, name it in to.' } }, undefined, false, false)).toMatchObject({ state: 'failed', said: '任务未派出：已有同名成员 api' });
    expect(branchOf({ ...given, gate: { allow: false, by: 'person', note: 'Do it yourself.' }, result: { ok: false } }, undefined, false, true)).toMatchObject({ state: 'refused', said: 'Do it yourself.' });
    expect(branchOf({ ...given, result: { ok: true, session: 's1', text: 'Member api is working on it; you are told when it ends.' } }, undefined, false, false).state).toBe('given');
  });

  it('its answer: without the first line of the report; why it was not given, in the window\'s words', () => {
    expect(answerIn('Member api: done, 2 steps. It edited a.ts.\n\nBoth are 5 s.\nNot read: b.ts.')).toBe('Both are 5 s.\nNot read: b.ts.');
    expect(answerIn('Member api: stopped, 1 step.')).toBe('');
    expect(answerIn('Member api is working on it; you are told when it ends.')).toBe('');
    expect(answerIn('Not given: there is no member ui. Members of this session: api.')).toBe('任务未派出：没有成员 ui');
    expect(branchOf({ ...given, gate: { allow: false, by: 'person', note: 'The person said no: give a task\nThey said: 先看日志' }, result: { ok: false } }, undefined, false, true).said).toBe('未获批准，说明：先看日志');
  });

  it('whose it is: by its session or the call that made it, else by its name', () => {
    expect(memberOf([api], given)).toBe(api);
    expect(memberOf([api], call('c5.1', { to: 'api', task: 'x' }))).toBe(api);
    expect(memberOf([{ ...api, name: 'm1', call: 'c2' }], call('c2', { task: 'x' }))?.name).toBe('m1');
    expect(memberOf([api], call('c3', { task: 'x' }))).toBeUndefined();
  });
});

describe('a report of its own', () => {
  it('is kept by a task that was not waited for when the member is sent on with a later one that is', () => {
    const gate = { allow: true, by: 'rule', rule: 'own-member' };
    const one = call('c1.1', { name: 'api', task: 'a', wait: false }, { gate, result: { ok: true, text: 'Member api is working on it; you are told when it ends.', session: 's1' } });
    const two = call('c2.1', { to: 'api', task: 'b' }, { gate, result: { ok: true, text: 'Member api: done, 1 step.\n\nAll 10 now.', session: 's1' } });
    const turn = (n: number, items: readonly unknown[]): TurnView => ({ n, items }) as unknown as TurnView;
    const turns = [turn(1, [{ kind: 'work', calls: [one] }]), turn(2, [{ kind: 'words', who: 'app', parts: [{ type: 'text', text: 'Member api: done, 0 steps.\n\n5 or 10?' }] }, { kind: 'work', calls: [two] }])];
    const told = reportsIn(turns);
    expect(branchOf(one, undefined, false, false, told.get('c1.1')).said).toBe('5 or 10?');
    expect(branchOf(two, undefined, false, false, told.get('c2.1')).said).toBe('All 10 now.');
  });
});

describe('how a task stands in the row it was given in', () => {
  const text = 'Member api: done, 4 steps.\n\nAll 10 now.';
  const more = call('c2.1', { to: 'api', task: 'Mind the tests.' }, { gate: { allow: true, by: 'rule', rule: 'own-member-at-work' }, result: { ok: true, text, session: 's1' } });
  it('is over once its own report is there, whatever the member does since', () => {
    expect(taskStands(more, { ...api, task: 'Now the docs.' }, undefined)).toMatchObject({ ended: 'done' });
    expect(taskStands(more, { ...api, task: 'Now the docs.' }, undefined)?.working).toBeUndefined();
    expect(taskStands({ ...more, result: { ok: true, text: 'Member api hears it.', session: 's1' } }, { ...api, task: 'Now the docs.' }, { text, since: true })).toMatchObject({ ended: 'done' });
  });
  it('is the member itself while it is at that', () => {
    const at = { ...api, latest: { who: 'lead' as const, text: 'Mind the tests.', joins: true } };
    expect(taskStands({ id: 'c2.1', tool: 'member', args: more.args, nested: [] }, at, undefined)).toBe(at);
    expect(taskStands({ ...more, result: { ok: true, text: 'Member api hears it.', session: 's1' } }, api, undefined)).toBe(api);
  });
});

describe('tasks given together', () => {
  it('those in a row are branches of one tree; other steps part them', () => {
    const read = { ...call('r', {}), tool: 'read' };
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => call(id, { task: id }));
    const calls = [read, a!, b!, read, c!, read, d!];
    expect([...crewsIn(calls)]).toEqual([[a, [a, b]], [c, [c]], [d, [d]]]);
    expect(crewsIn(calls)).toBe(crewsIn(calls));
    expect(crewsIn([read]).size).toBe(0);
  });

  it('one alone is a branch too, sent back as well; words alone that join what it is at are a step', () => {
    const by = (rule: string) => ({ gate: { allow: true, by: 'rule', rule } });
    const [one, back, more] = [call('a', { name: 'api', task: 'a' }), call('b', { to: 'api', task: 'b' }, by('own-member')), call('c', { to: 'api', task: 'c' }, by('own-member-at-work'))];
    expect([...crewsIn([one!])]).toEqual([[one, [one]]]);
    expect([...crewsIn([back!])]).toEqual([[back, [back]]]);
    expect(crewsIn([more!]).size).toBe(0);
    // The same one is not counted twice; two sent back at once are of one tree.
    expect([...crewsIn([one!, more!, back!]).values()]).toEqual([[one], [back]]);
    const [x, y] = ['c2.1', 'c2.2'].map((id) => call(id, { to: id, task: id }, by('own-member')));
    expect([...crewsIn([x!, y!]).values()]).toEqual([[x, y]]);
    // Calls are numbered through a turn, whichever answer they were made in.
    const [first, again, once] = [call('c1.1', { name: 'api', task: 'a' }, by('own-member')), call('c1.2', { to: 'api', task: 'b' }, by('own-member')), call('c1.3', { to: 'api', task: 'c' }, by('own-member'))];
    expect([...crewsIn([first!, again!, once!]).values()]).toEqual([[first], [again], [once]]);
    expect([one, back, more].map((its) => branchOf(its!, undefined, false, true).again)).toEqual([undefined, 'goesOn', 'joins']);
  });
});
