import { describe, expect, it } from 'vitest';

import type { Goal } from '@sccode/session/goal';

import { checkWords, goalEnded, goalEndWords, goalIn, goalMarks, goalNow, goalPill, goalState, goalTurnOf, goalWhy } from './goalview.ts';
import { setPrefs } from './prefs.ts';
import type { Line } from './store.ts';

let n = 0;
const set = (to: unknown): Line => ({ kind: 'set', line: ++n, at: '2026-12-23T08:00:00Z', what: 'goal', to, by: 'person' }) as Line;
const goal = (more: Partial<Goal> = {}): Goal => ({ text: 'Make the tests pass.', budget: { turns: 10 }, state: 'active', from: 3, ...more });

describe('a goal in the window (prototype 3.2)', () => {
  setPrefs({ language: 'zh' });

  it('is the last one the record set; an ended one, or none set, is none', () => {
    expect(goalIn([])).toBeUndefined();
    expect(goalIn([set(goal()), set(goal({ state: 'paused' }))])).toMatchObject({ state: 'paused' });
    expect(goalIn([set(goal()), set(null)])).toBeUndefined();
    expect(goalIn([set(goal({ state: 'ended' }))])).toBeUndefined();
  });

  it('one set while a turn runs is it already, and says when it begins', () => {
    const lines = [set(goal({ text: 'The one before.' }))];
    const next = goalNow({ lines, goalNext: { text: 'Tidy up.', budget: { turns: 5 }, auto: true } })!;
    expect(next).toMatchObject({ text: 'Tidy up.', state: 'active', before: 'careful' });
    expect(goalPill(next, undefined)).toBe('目标 · 本轮结束后开始');
    const held = goalNow({ lines, goalNext: { text: 'Tidy up.', budget: { turns: 5 }, held: true } })!;
    expect([goalPill(held, undefined), goalState(held)]).toEqual(['目标 · 已暂停', '已暂停']);
    expect(goalNow({ lines })).toMatchObject({ text: 'The one before.' });
    expect(goalNow(undefined)).toBeUndefined();
  });

  it('how much of it is used is asked again when a turn begins, ends or is taken back, not for each line', () => {
    const line = (fact: object): Line => ({ line: ++n, at: '2026-12-23T08:00:00Z', ...fact }) as Line;
    const lines = [set(goal()), line({ kind: 'turn-start', n: 1, after: 0, by: 'app' }), line({ kind: 'said', who: 'agent', text: 'One.' }), line({ kind: 'turn-end', n: 1, reason: 'done' }), line({ kind: 'undo', to: 0, by: 'person' })];
    expect(lines.map((_, at) => goalMarks(lines.slice(0, at + 1)).n)).toEqual([1, 2, 2, 3, 4]);
    // Nor for each step: but for the answer to the word that it is done, by which its check has run.
    const done = [...lines, line({ kind: 'call', id: 'c1.1', tool: 'shell', args: {} }), line({ kind: 'call', id: 'c1.1.1', parent: 'c1.1', tool: 'goal.done', args: {} }), line({ kind: 'result', call: 'c1.1.1', ok: false }), line({ kind: 'result', call: 'c1.1', ok: true })];
    expect(done.map((_, at) => goalMarks(done.slice(0, at + 1)).n).slice(-4)).toEqual([4, 4, 5, 5]);
  });

  it('its pill says the part of the budget that counts first: turns, then tokens, then minutes', () => {
    expect(goalPill(goal(), { turns: 3, tokens: 42_000, minutes: 4 })).toBe('目标 · 3/10 轮');
    expect(goalPill(goal({ budget: { tokens: 200_000 } }), { turns: 3, tokens: 42_000, minutes: 4 })).toBe('目标 · 4.2 万/20 万');
    expect(goalPill(goal({ budget: { minutes: 30 } }), { turns: 3, tokens: 1, minutes: 4.4 })).toBe('目标 · 4/30 分钟');
    expect(goalPill(goal(), undefined)).toBe('目标');
  });

  it('with no limit, its pill says how many turns it has had', () => {
    expect(goalPill(goal({ budget: {} }), { turns: 3, tokens: 42_000, minutes: 4 })).toBe('目标 · 3 轮');
    expect(goalPill(goal({ budget: {} }), { turns: 0, tokens: 0, minutes: 0 })).toBe('目标');
  });

  it('the program’s reasons in the window’s words; the model’s own words as they are', () => {
    expect(goalWhy(goal({ state: 'paused', why: 'the person stopped it' }))).toBe('已按停止键暂停');
    expect(goalWhy(goal({ state: 'paused', why: 'sccode was closed, and it was not taken up again' }))).toBe('sccode 退出后未自动继续');
    expect(goalWhy(goal({ state: 'paused', why: 'the session\'s budget is spent' }))).toBe('已达到本会话的用量上限');
    expect(goalWhy(goal({ state: 'paused', why: 'the last turn failed: rate limited' }))).toBe('上一轮失败：rate limited');
    expect(goalWhy(goal({ state: 'paused', resumeAt: '2026-12-23T09:30:00.000Z', why: 'the model service could not be reached (timeout); trying again at 2026-12-23T09:30:00.000Z' }))).toMatch(/^模型服务暂时无法连接（timeout），.+ 重试$/);
    expect(goalWhy(goal({ state: 'paused', why: 'the model service could not be reached (timeout); tried 12 times, now waiting for the person' }))).toBe('模型服务无法连接（timeout），已重试 12 次，等待处理');
    expect(goalWhy(goal({ state: 'paused', why: 'three turns in a row took no step, now waiting for the person' }))).toBe('连续 3 轮没有执行任何步骤，等待处理');
    expect(goalWhy(goal({ state: 'out', why: 'its 10 turns are used' }))).toBe('10 轮已用完');
    expect(goalWhy(goal({ state: 'out', why: 'its 200,000 tokens are spent' }))).toBe('200,000 token 已用完');
    expect(goalWhy(goal({ state: 'out', why: 'its 30 minutes are used' }))).toBe('30 分钟已用完');
    expect(goalWhy(goal({ state: 'done', why: '测试全部通过。' }))).toBe('测试全部通过。');
    expect(goalWhy(goal())).toBeUndefined();
  });

  it('its check: not run yet, not passed, not run at all, or passed, and at which run', () => {
    const at = '2026-12-30T08:00:00.000Z';
    const said = (checked?: Goal['checked']): string => checkWords(goal({ check: 'npm test', ...(checked === undefined ? {} : { checked }) }));
    expect(said()).toBe('尚未运行');
    expect([said({ how: 'failed', times: 1, at }), said({ how: 'failed', times: 3, at })]).toEqual(['未通过', '第 3 次运行未通过']);
    expect([said({ how: 'not-run', times: 0, at }), said({ how: 'not-run', times: 2, at })]).toEqual(['未能运行', '未能运行']);
    expect([said({ how: 'passed', times: 1, at }), said({ how: 'passed', times: 2, at })]).toEqual(['已通过', '第 2 次运行通过']);
    // One that waits for the turn at work has it too.
    expect(goalNow({ lines: [], goalNext: { text: 'Tidy up.', budget: {}, check: 'npm test' } })).toMatchObject({ check: 'npm test' });
  });

  it('a turn the goal began, from the program’s words that begin it', () => {
    expect(goalTurnOf('The goal the person set: Make the tests pass.\nTurn 3 of it. Left: 7 turns after this one.')).toBe(3);
    expect(goalTurnOf('Something else.')).toBeUndefined();
  });
});

describe('how a goal ended, with the turn it ended with', () => {
  const at = '2026-12-30T08:00:00.000Z';
  const turn = (by: 'app' | 'person'): Line => ({ kind: 'turn-start', line: ++n, at, n, after: 0, by }) as Line;
  const said = (more: Partial<Goal>, ...since: readonly Line[]): string | undefined => {
    const its = goalEnded({ lines: [set(goal()), turn('app'), set(goal(more)), ...since] });
    return its === undefined ? undefined : Object.values(goalEndWords(its)).join(' · ');
  };
  it('reached, by its check or by the Agent\'s word; it needs the person; at a limit; stopped: each its own words, with why where that is said nowhere else', () => {
    expect(said({ state: 'done', why: 'Green.', check: 'npm test', checked: { how: 'passed', times: 2, at } })).toBe('目标已完成，检查已通过');
    expect(said({ state: 'done', why: 'Green.' })).toBe('目标已完成（Agent 的判断，未设检查）');
    expect(said({ state: 'blocked', why: 'Which branch?' })).toBe('目标需要处理');
    expect(said({ state: 'out', why: 'its 10 turns are used' })).toBe('目标已达到上限，尚未完成 · 10 轮已用完');
    expect(said({ state: 'paused' })).toBe('目标已暂停，尚未完成');
    expect(said({ state: 'paused', why: 'three turns in a row took no step, now waiting for the person' })).toBe('目标已暂停，尚未完成 · 连续 3 轮没有执行任何步骤，等待处理');
  });
  it('nothing of one that goes on, is over, or is to begin; nor once the person has begun a turn since, or the last was taken back', () => {
    expect([said({}), said({ state: 'ended' })]).toEqual([undefined, undefined]);
    expect(goalEnded({ lines: [set(goal({ state: 'done' }))], goalNext: { text: 'Next.', budget: {} } })).toBeUndefined();
    expect(goalEnded(undefined)).toBeUndefined();
    const done: Partial<Goal> = { state: 'done' };
    expect(said(done, turn('person'))).toBeUndefined();
    expect(said(done, { kind: 'undo', line: ++n, at, to: 0, by: 'person' } as unknown as Line)).toBeUndefined();
    // A turn of the program's, as when a command ended, says no less of it.
    expect(said(done, turn('app'))).toBe('目标已完成（Agent 的判断，未设检查）');
    // Said again of it after that: it is as it is now.
    expect(said(done, turn('person'), set(goal({ state: 'paused' })))).toBe('目标已暂停，尚未完成');
  });
});
