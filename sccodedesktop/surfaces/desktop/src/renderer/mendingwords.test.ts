import { describe, expect, it } from 'vitest';

import type { TurnView } from '@sccode/session/transcript';

import type { Found, Shown } from './mending.ts';
import { cameOf, headOf, inVain, isDone, mayMend, rowOf } from './mendingwords.ts';

const turn = (more: Partial<TurnView> = {}): TurnView => ({ n: 1, after: 0, by: 'person', state: 'done', started: '2026-01-01T00:00:00Z', items: [], steps: 0, tokens: 0, changed: [], ...more });
/** One that is over, as the page has it: how its last turn ended, what it said, and how the thing stands since. */
const over = (last: TurnView | undefined, look: Found['look'], said = 'uvx is installed.', kind: Shown['about']['kind'] = 'server'): Shown => ({ about: { kind, name: 'tracker' }, project: '/work', session: 'new', is: 'ended', work: { steps: [], count: 0, said, last }, found: { look, added: [] } });
/** The ways a turn does not come to its own end, and what is said of each. */
const CUT: readonly (readonly [Partial<TurnView>, string])[] = [
  [{ state: 'failed', failure: 'unreachable' }, '连接中断'],
  [{ state: 'failed', failure: 'quota' }, '额度已用完'],
  [{ state: 'failed', error: 'TypeError' }, '执行失败'],
  [{ state: 'stopped', endedBy: 'person' }, '已停止'],
  [{ state: 'stopped', endedBy: 'app' }, '已中断'],
  [{ state: 'lost' }, '已中断'],
  [{ state: 'budget' }, '预算已用完'],
  [{ state: 'cut' }, '回复达到输出上限'],
  [{ left: 'named' }, '未执行下一步'],
];

describe('what came of something given to the agent', () => {
  it('is said to be done only where the thing works and the agent came to its own end', () => {
    expect([isDone(over(turn(), 'ok')), headOf(over(turn(), 'ok'), undefined), cameOf(over(turn(), 'ok'))]).toEqual([true, { dot: 'ok', title: 'sccode 已处理' }, 'uvx is installed.']);
    for (const look of ['bad', 'wait', 'rest', 'off'] as const) {
      expect(isDone(over(turn(), look)), look).toBe(false);
      expect(headOf(over(turn(), look), undefined), look).toEqual({ dot: 'unread', title: 'sccode 处理已结束' });
    }
    // Of one whose turns are not known nothing is said to be done.
    expect(isDone(over(undefined, 'ok'))).toBe(false);
  });

  it('says why where the agent did not come to its own end, whatever it said before', () => {
    for (const [last, why] of CUT) {
      expect(cameOf(over(turn(last), 'rest')), why).toBe(`sccode 未完成处理：${why}`);
      expect(inVain(over(turn(last), 'bad')), why).toBe(`sccode 未完成处理：${why}`);
      expect(isDone(over(turn(last), 'ok')), why).toBe(false);
    }
  });

  it('says that a server works where it does, though the agent was cut short; of what was written then it does not', () => {
    const last = turn({ state: 'failed', failure: 'quota' });
    expect(headOf(over(last, 'ok'), undefined)).toEqual({ dot: 'ok', title: '重新测试通过' });
    expect(headOf(over(last, 'ok', '', 'want-skills'), undefined)).toEqual({ dot: 'unread', title: 'sccode 处理已结束' });
  });

  it('says beside what is wrong that it still is, with what the agent said', () => {
    expect(inVain(over(turn(), 'bad'))).toBe('sccode 处理后仍不可用：uvx is installed.');
    expect(inVain(over(turn(), 'bad', ''))).toBe('sccode 处理后仍不可用');
    expect(inVain(over(turn(), 'wait'))).toBe('sccode 处理后状态未变：uvx is installed.');
    expect(inVain(over(turn(), 'wait', ''))).toBe('sccode 处理后状态未变');
  });
});

describe('something given to the agent, while it is at work', () => {
  const at = (is: Shown['is']): Shown => ({ ...over(undefined, 'ok'), is, found: undefined });
  it('says what the person is asked for, each by its own dot', () => {
    expect(headOf(at('waits'), 'key')).toEqual({ dot: 'waiting', title: 'sccode 需要你批准' });
    expect(headOf(at('waits'), 'answer')).toEqual({ dot: 'waiting answer', title: 'sccode 需要你回答' });
    expect(headOf(at('waits'), 'page')).toEqual({ dot: 'waiting', title: 'sccode 需要你完成人工验证' });
  });
  it('is not over while it is at work or is tested, on its page and in the list', () => {
    expect([headOf(at('works'), undefined).title, headOf(at('tries'), undefined).title]).toEqual(['sccode 正在处理', '正在重新测试']);
    expect([rowOf(at('works')), rowOf(at('waits')), rowOf(at('tries'))]).toEqual([
      { look: 'live', words: 'sccode 正在处理' },
      { look: 'wait', words: 'sccode 等待批准或回答' },
      { look: 'live', words: '正在重新测试' },
    ]);
    // The row says how the thing stands then.
    expect([rowOf(at('ended')), rowOf(undefined)]).toEqual([undefined, undefined]);
  });
});

it('what is asked about before a skill is changed is by where it lies, and by whether commands are shut in', () => {
  expect(mayMend({ place: 'home' }, true)).toContain('直接保存');
  expect(mayMend({ place: 'project' }, false)).toContain('直接保存');
  expect(mayMend({ place: 'shared' }, true)).toContain('修改此技能前请求批准');
  // A command could write there unasked: nothing is promised.
  expect(mayMend({ place: 'shared' }, false)).toBe('在本页处理，权限为「自动」');
});
