/** How a task given to a member stands: while it is its last one, after it was told more, and when only the record is there. */

import { describe, expect, it } from 'vitest';

import type { MemberView } from '@sccode/session/protocol';
import type { CallView } from '@sccode/session/transcript';

import { answerIn, branchOf, crewsIn, memberOf } from './crewview.ts';

const call = (id: string, args: object, more: Partial<CallView> = {}): CallView => ({ id, tool: 'member', args, nested: [], ...more });
const api: MemberView = { session: 's1', name: 'api', call: 'c1.1', task: 'Check the timeouts.', working: true, steps: 4, tokens: 10, cached: 0, edited: [], began: '2026-12-23T08:00:00Z', lately: [{ id: 'c4', tool: 'read', args: { path: 'a.ts' }, nested: [] }] };
const given = call('c1.1', { name: 'api', task: 'Check the timeouts.' });

describe('a branch', () => {
  it('while it works: its latest steps, since when; and that it waits for the person', () => {
    expect(branchOf(given, api, false, true)).toEqual({ name: 'api', task: 'Check the timeouts.', state: 'running', session: 's1', steps: 4, edited: 0, began: '2026-12-23T08:00:00Z', lately: api.lately });
    expect(branchOf(given, api, true, true).state).toBe('waiting');
  });

  it('given a moment ago, before the host has told of it: running, by the call', () => {
    expect(branchOf(call('c1', { task: 'Look.\nMore.' }, { began: '2026-12-23T08:00:00Z' }), undefined, false, true)).toEqual({ name: '', task: 'Look.', state: 'running', lately: [], began: '2026-12-23T08:00:00Z' });
    expect(branchOf(given, undefined, false, false).state).toBe('lost');
  });

  it('ended: what it came to in a line, how long it took, no steps', () => {
    const ended: MemberView = { ...api, working: false, ended: 'done', over: '2026-12-23T08:01:30Z', last: 'Both are 5 s.', edited: ['a.ts'] };
    expect(branchOf(given, ended, false, false)).toMatchObject({ state: 'done', said: 'Both are 5 s.', took: 90_000, edited: 1, lately: [] });
    expect(branchOf(given, { ...ended, ended: 'failed', last: '401 Unauthorized', failure: 'key' }, false, false)).toMatchObject({ state: 'failed', said: '401 Unauthorized', failure: 'key' });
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

describe('tasks given together', () => {
  it('two or more in a row are branches; one alone stays a step; other steps part them', () => {
    const read = { ...call('r', {}), tool: 'read' };
    const [a, b, c, d] = ['a', 'b', 'c', 'd'].map((id) => call(id, { task: id }));
    const calls = [read, a!, b!, read, c!, read, d!];
    expect([...crewsIn(calls)]).toEqual([[a, [a, b]]]);
    expect(crewsIn(calls)).toBe(crewsIn(calls));
    expect(crewsIn([read]).size).toBe(0);
  });
});
