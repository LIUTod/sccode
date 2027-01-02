import type { SessionSummary } from '@sccode/session/protocol';
import { afterEach, describe, expect, it } from 'vitest';

import { amountOf } from './amounts.ts';
import { setPrefs } from './prefs.ts';
import { daysAhead, goalRows, parted, runWords, standOf } from './taskrows.ts';

afterEach(() => setPrefs({ language: 'zh' }));
const run = { schedule: 's', at: '2026-12-23T03:00:01.000Z' };

describe('a run, in words', () => {
  it('how it ended, and what is worth knowing about that', () => {
    expect(runWords({ ...run, session: 'a', state: 'done' })).toEqual({ dot: 'ok', label: '已完成' });
    expect(runWords({ ...run, session: 'a', state: 'done', refused: 2 })).toEqual({ dot: 'ok', label: '已完成', why: '2 项操作未获批准' });
    expect(runWords({ ...run, session: 'a', state: 'failed', error: '仓库拒绝访问（403）\nstack' })).toEqual({ dot: 'bad', label: '失败', why: '仓库拒绝访问（403）', bad: true });
    expect(runWords({ ...run, session: 'a', state: 'budget' })).toEqual({ dot: 'hold', label: '已达到上限' });
    expect(runWords({ ...run, session: 'a', state: 'budget', capped: true })).toEqual({ dot: 'hold', label: '已达到每日上限' });
    expect(runWords({ ...run, session: 'a', state: 'running' })).toEqual({ dot: 'running', label: '运行中' });
    // Its session is gone: when it ran is known, and no more.
    expect(runWords({ ...run, session: 'a' })).toEqual({ dot: 'unread', label: '已运行' });
    expect(runWords({ ...run, session: 'a', state: 'done', left: 'named' })).toEqual({ dot: 'unread', label: '最后一步没有执行' });
    expect(runWords({ ...run, why: 'sccode was not running then' })).toEqual({ dot: 'missed', label: '错过', why: 'sccode 未运行' });
    // As late as it was when it was noted, whatever the task allows by now.
    expect(runWords({ ...run, due: '2026-12-22T00:00:00.000Z', at: '2026-12-22T14:40:00.000Z', why: 'sccode was not running then' })).toEqual({ dot: 'missed', label: '错过', why: 'sccode 未运行，已超过 14 小时' });
    expect(runWords({ ...run, due: '2026-12-22T00:00:00.000Z', at: '2026-12-22T00:40:00.000Z', why: 'sccode was not running then' })).toEqual({ dot: 'missed', label: '错过', why: 'sccode 未运行' });
    expect(runWords({ ...run, due: '2026-12-22T00:00:00.000Z', at: '2026-12-22T14:40:00.000Z', why: 'the project /w/docs is not there' })).toMatchObject({ why: '项目文件夹 docs 不存在' });
    expect(runWords({ ...run, why: 'the daily limit for scheduled tasks (300000 tokens) is spent' })).toMatchObject({ dot: 'missed', why: '已达到每日上限 30 万 token' });
    expect(runWords({ ...run, why: 'all schedules were paused then' })).toMatchObject({ why: '当时全部定时任务已暂停' });
    expect(runWords({ ...run, why: '/h/.sccode/settings.json is not valid JSON: Unexpected token' })).toMatchObject({ why: '设置文件 settings.json 无法使用' });
  });
});

describe('where a schedule stands', () => {
  const daily = { id: 'd', every: { kind: 'day', at: '03:00' }, next: '2026-12-24T03:00:00.000Z' } as const;
  it('needs the person when its last run failed, was cut short or did not happen; not when they stopped it, or once it runs again', () => {
    const after = (last: object | undefined): string => standOf(daily, last === undefined ? undefined : { ...run, ...last }, false);
    expect([undefined, { state: 'done' }, { state: 'done', refused: 2 }, { state: 'stopped' }, { state: 'running' }, { session: 'gone' }].map(after)).toEqual(['on', 'on', 'on', 'on', 'on', 'on']);
    expect([{ state: 'failed' }, { state: 'lost' }, { state: 'budget' }, { state: 'cut' }, { state: 'done', left: 'named' }, { why: 'sccode was not running then' }].map(after)).toEqual(['needs', 'needs', 'needs', 'needs', 'needs', 'needs']);
    expect(standOf(daily, { ...run, state: 'running' }, false, true)).toBe('needs');
    expect(standOf(daily, { ...run, state: 'done' }, false, true)).toBe('on');
  });
  it('set aside or with no time to come it does not run; with all of them paused the others are still on', () => {
    const { next: _, ...none } = daily;
    expect(standOf({ ...none, paused: run.at }, { ...run, state: 'failed' }, false)).toBe('off');
    expect(standOf(none, { ...run, state: 'done' }, false)).toBe('off');
    expect(standOf(none, undefined, true)).toBe('on');
    expect(standOf({ every: { kind: 'once', at: '2026-12-20T09:00' }, last: run.at }, undefined, true)).toBe('off');
  });
  it('each once, in the order it is looked for', () => {
    const at = (id: string, more: object) => ({ ...daily, id, ...more });
    const { next: _, ...none } = daily;
    const all = [at('late', { next: '2026-12-25T03:00:00.000Z' }), at('soon', {}), { ...none, id: 'aside', paused: '2026-12-20T00:00:00.000Z' }, { ...none, id: 'aside now', paused: '2026-12-22T00:00:00.000Z' }, at('failed', {}), at('missed', {})];
    const parts = parted(all, { failed: { ...run, state: 'failed' }, missed: { ...run, at: '2026-12-23T09:00:00.000Z', why: 'x' } }, false);
    expect(Object.fromEntries(Object.entries(parts).map(([name, ones]) => [name, ones.map((one) => one.id)]))).toEqual({ needs: ['missed', 'failed'], on: ['soon', 'late'], off: ['aside now', 'aside'] });
  });
});

describe('a number of tokens as it is typed', () => {
  it('with separators, in ten thousands, in thousands; others are not one', () => {
    expect(['200000', '200,000', ' 20 万 ', '20万', '200k', '1.5M', '0.5 萬'].map(amountOf)).toEqual([200_000, 200_000, 200_000, 200_000, 200_000, 1_500_000, 5000]);
    expect(['1 亿', '1.2亿', '2 億', '1.2B'].map(amountOf)).toEqual([100_000_000, 120_000_000, 200_000_000, 1_200_000_000]);
    expect(['', '0', '-5', 'many', '1.5', '20 k k'].map(amountOf)).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
  });
});

describe('the days one can be set for', () => {
  it('from today on, each with its weekday; one further off that is set already is among them', () => {
    const now = new Date(2026, 11, 30, 23, 0);
    const days = daysAhead(now, '2027-08-01');
    expect(days.slice(0, 3)).toEqual([{ value: '2026-12-30', name: '12-30 周三', note: '今天' }, { value: '2026-12-31', name: '12-31 周四', note: '明天' }, { value: '2027-01-01', name: '2027-01-01 周五' }]);
    expect(days.length).toBe(91);
    expect(days.at(-1)).toEqual({ value: '2027-08-01', name: '2027-08-01 周日' });
  });
});

describe('the goals, as tasks', () => {
  const one = (id: string, goal: SessionSummary['goal'], more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: '/w/shop', title: id, updated: '2026-12-23T01:00:00.000Z', running: false, turn: 1, ...(goal === undefined ? {} : { goal }), ...more });
  it('those not done, at work first; how each stands, and what can be done about it', () => {
    const rows = goalRows(
      [one('a', { text: '清掉告警', state: 'paused', why: 'the person stopped it' }), one('b', { text: '修好登录', state: 'active' }), one('c', undefined), one('d', { text: '写文档', state: 'done' }), one('e', { text: '迁移', state: 'blocked', why: '旧版还要支持吗？' }), one('f', { text: '旧的', state: 'paused' }, { archived: '2026-12-01T00:00:00.000Z' })],
      { b: { turn: { n: 3, by: 'app', since: '2026-12-23T01:00:00.000Z' }, goal: { text: '修好登录', state: 'active', budget: { turns: 10 }, used: { turns: 3, minutes: 4, tokens: 42_000 }, worked: 60 } } },
    );
    expect(rows).toEqual([
      { session: 'b', dot: 'running', text: '修好登录', name: '修好登录', state: '进行中', project: 'shop', turns: { used: 3, of: 10 }, used: '4.2 万 token', act: 'pause' },
      { session: 'a', dot: 'unread', text: '清掉告警', name: '清掉告警', state: '已暂停', project: 'shop', why: '已按停止键暂停', act: 'resume' },
      { session: 'e', dot: 'hold', text: '迁移', name: '迁移', state: '需要处理', project: 'shop', why: '旧版还要支持吗？', needs: true, act: 'resume' },
    ]);
  });

  it('one that says much is called as a task is that was given no name', () => {
    const text = '把结算页换成新的接口。旧接口留到月底，两边的金额要一致，改完跑一遍全部测试。';
    expect(goalRows([one('a', { text, state: 'active' })], {})[0]).toMatchObject({ name: '把结算页换成新的接口', text });
  });
});
