/** What the line of a turn says of the model between one step and the next, in the order the service tells it. */

import { describe, expect, it } from 'vitest';

import { answeredIn, askedAt, lastCallsIn, meanwhileOf, type Known, type Meanwhile } from './meanwhile.ts';
import type { Line } from './store.ts';

const BEGAN = Date.UTC(2026, 11, 1);
/** A record of a turn, a line each second. */
const record = (...bodies: readonly Record<string, unknown>[]): Line[] => bodies.map((body, n) => ({ line: n, at: new Date(BEGAN + n * 1000).toISOString(), ...body }) as unknown as Line);
const TURN = [{ kind: 'session', id: 's' }, { kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'said', who: 'person', text: 'go' }, { kind: 'snapshot', turn: 1, edge: 'start', tree: 't' }] as const;
const STEP = [{ kind: 'call', id: 'c1.1', tool: 'write', args: {} }, { kind: 'result', call: 'c1.1', ok: true, text: 'written' }] as const;
const THOUGHT = [{ kind: 'model', finish: 'calls' }, { kind: 'said', who: 'agent', parts: [{ type: 'think', text: 'count them' }] }] as const;

const now = (lines: readonly Line[], live: Partial<Known> = {}, was?: Meanwhile): Meanwhile | undefined => {
  const at = askedAt(lines);
  const went = at === undefined ? undefined : Date.parse(at);
  return meanwhileOf({ worded: false, answered: answeredIn(lines), written: false, thought: '', went, waited: went !== undefined, slow: false, silent: false, handed: lastCallsIn(lines).size, project: '/work', ...live }, was);
};

describe('between two steps', () => {
  it('what was thought stands until the step it led to is there: the step before is not gone back to', () => {
    const thinks = now(record(...TURN, ...STEP), { thinking: BEGAN, thought: 'count them' });
    expect(thinks).toMatchObject({ as: 'thinking', object: 'count them' });
    // The answer is in the record, its thinking over; the step comes as the next line.
    expect(now(record(...TURN, ...STEP, ...THOUGHT), {}, thinks)).toBe(thinks);
  });

  it('a step just begun to be written changes nothing yet', () => {
    const thinks = now(record(...TURN, ...STEP), { thinking: BEGAN });
    const writing = { tool: 'write', lines: 3, path: '/work/a.ts', began: BEGAN };
    expect(now(record(...TURN, ...STEP), { writing }, thinks)).toBe(thinks);
    expect(now(record(...TURN, ...STEP), { writing, written: true }, thinks)).toMatchObject({ as: 'writing', object: 'a.ts', more: '3 行' });
  });

  it('the wait is counted from the last line that a question goes out after, the own commands of the person and what they set left out', () => {
    const lines = record(...TURN, ...STEP, { kind: 'command', id: 'o1', command: 'ls' }, { kind: 'set', what: 'permission', to: 'read-only', by: 'person' });
    expect(askedAt(lines)).toBe(lines[5]!.at);
    expect(now(lines)).toMatchObject({ as: 'waiting' });
  });

  it('the results of the last answer went out with the question, each counted; an answer without steps, or a new turn, has none', () => {
    const two = [{ kind: 'model', finish: 'calls' }, { kind: 'call', id: 'c1.1', tool: 'read', args: {} }, { kind: 'call', id: 'c1.2', tool: 'read', args: {} }, { kind: 'call', id: 'c1.3', tool: 'todo', args: {} }, { kind: 'call', id: 'c1.2.1', tool: 'read', args: {}, parent: 'c1.2' }, { kind: 'result', call: 'c1.1', ok: true }, { kind: 'result', call: 'c1.2', ok: true }];
    expect(now(record(...TURN, ...two))).toMatchObject({ as: 'waiting', verb: '正在等待模型', more: '已把 2 步的结果发给模型' });
    expect(now(record(...TURN, ...two), { slow: true })).toMatchObject({ as: 'waiting', more: '模型服务响应较慢' });
    expect(now(record(...TURN))?.more).toBeUndefined();
    expect(now(record(...TURN, ...two, { kind: 'turn-start', n: 2, after: 1, by: 'person' }))?.more).toBeUndefined();
  });

  it('nor does the snapshot from before the turn begin it anew: it is written once it is taken, the model asked by then', () => {
    const lines = record(...TURN);
    expect(askedAt(lines)).toBe(lines[2]!.at);
  });
});

describe('when the words come', () => {
  it('says so for as long as they do, and that nothing comes any more', () => {
    const answers = now(record(...TURN), { worded: true, answering: BEGAN });
    expect(answers).toEqual({ as: 'answering', verb: '正在回答', since: BEGAN, timed: 1000 });
    expect(now(record(...TURN), { worded: true, silent: true })).toMatchObject({ as: 'answering', more: '模型服务暂无输出' });
    // In the record, its turn not over yet: nothing else is said to go on.
    expect(now(record(...TURN, { kind: 'model', finish: 'end' }, { kind: 'said', who: 'agent', parts: [{ type: 'text', text: 'Done.' }] }), {}, answers)).toBe(answers);
  });

  it('a step written after them is said, once it takes long, and what is thought: the words are there and come no more', () => {
    const answers = now(record(...TURN), { worded: true });
    const writing = { tool: 'write', lines: 40, path: '/work/a.ts', began: BEGAN };
    expect(now(record(...TURN), { worded: true, writing }, answers)).toBe(answers);
    expect(now(record(...TURN), { worded: true, writing, written: true }, answers)).toMatchObject({ as: 'writing', object: 'a.ts', more: '40 行' });
    expect(now(record(...TURN), { worded: true, thinking: BEGAN, thought: 'then the tests' }, answers)).toMatchObject({ as: 'thinking', object: 'then the tests' });
  });
});

describe('when the words are said', () => {
  const said = [{ kind: 'model', finish: 'done' }, { kind: 'said', who: 'agent', parts: [{ type: 'text', text: 'Done.' }] }];

  it('no model is waited for: not before the turn is closed, nor while its last snapshot is taken', () => {
    expect(now(record(...TURN, ...said))).toBeUndefined();
    expect(now(record(...TURN, ...said, { kind: 'turn-end', n: 1, reason: 'done' }))).toBeUndefined();
    expect(now(record(...TURN, ...said, { kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'made', turn: 1, files: [] }, { kind: 'snapshot', turn: 1, edge: 'end', tree: 'u' }))).toBeUndefined();
  });

  it('the person spoke meanwhile, or the next turn began: it is', () => {
    expect(now(record(...TURN, ...said, { kind: 'said', who: 'person', text: 'and that' }))).toMatchObject({ as: 'waiting' });
    expect(now(record(...TURN, ...said, { kind: 'turn-end', n: 1, reason: 'done' }, { kind: 'turn-start', n: 2, after: 1, by: 'app' }))).toMatchObject({ as: 'waiting' });
  });
});
