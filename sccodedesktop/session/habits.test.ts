/** Habits found in made-up weeks: real ones, with the schedule they are kept by; and what only looks like one. */

import { describe, expect, it } from 'vitest';

import { next } from '@sccode/home/store';

import { atLeast } from '../limits.ts';
import { habitsIn, type Ask } from './habits.ts';

const zone = 'Asia/Shanghai';
let n = 0;
/** An ask at a wall-clock time in Shanghai (UTC+8, no summer time). */
const ask = (when: string, words: string, project = '/work/shop'): Ask => ({ session: `s${String((n += 1))}`, turn: 1, at: new Date(`${when}:00+08:00`).toISOString(), project, words, tokens: 30_000 });
const at = (when: string): Date => new Date(`${when}:00+08:00`);
const found = (asks: Ask[], now: string) => habitsIn(asks, at(now), zone).map(({ every, task, seen }) => ({ every, task, times: seen.length }));

// December 2026: the 7th, 14th and 21st are Mondays.
describe('habits', () => {
  it('each working day at about the same time: on working days, at the middle of those times, in their latest words', () => {
    expect(
      found(
        [ask('2026-12-21T09:05', '跑一遍昨晚失败的测试，列出原因'), ask('2026-12-22T09:20', '跑一遍昨晚失败的测试，看看原因'), ask('2026-12-23T08:55', '跑一遍昨晚失败的测试，列出失败原因')],
        '2026-12-23T10:00',
      ),
    ).toEqual([{ every: { kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=5' }, task: '跑一遍昨晚失败的测试，列出失败原因', times: 3 }]);
  });

  it('at weekends too: every day', () => {
    expect(found([ask('2026-12-18T22:00', 'summarise what changed in the repository today'), ask('2026-12-19T22:10', 'summarise what changed in the repository today'), ask('2026-12-20T21:50', 'summarise what has changed in the repository today')], '2026-12-21T09:00')).toEqual([
      { every: { kind: 'day', at: '22:00' }, task: 'summarise what has changed in the repository today', times: 3 },
    ]);
  });

  it('around midnight, the times are still close together', () => {
    expect(found([ask('2026-12-18T23:50', '整理今天的日志，写成一段'), ask('2026-12-20T00:10', '整理今天的日志，写成一段'), ask('2026-12-20T23:55', '整理今天的日志，写成一段'), ask('2026-12-21T23:55', '整理今天的日志，写成一段')], '2026-12-22T09:00')[0]?.every).toEqual({ kind: 'day', at: '23:55' });
  });

  it('on the same day of three weeks, at whatever time: weekly', () => {
    expect(found([ask('2026-12-07T10:00', '写上周的周报，按项目分段'), ask('2026-12-14T15:30', '写上周的周报，按项目分段'), ask('2026-12-21T11:00', '写上周的周报，按项目分段，附上链接')], '2026-12-22T09:00')).toEqual([
      { every: { kind: 'week', day: 1, at: '11:00' }, task: '写上周的周报，按项目分段，附上链接', times: 3 },
    ]);
  });

  it('on the same two days of the week: on both', () => {
    const asks = ['2026-12-08', '2026-12-10', '2026-12-15', '2026-12-17', '2026-12-22', '2026-12-24'].map((day) => ask(`${day}T16:00`, 'check the dependencies for updates'));
    expect(found(asks, '2026-12-24T17:00')[0]?.every).toEqual({ kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=TU,TH;BYHOUR=16;BYMINUTE=0' });
  });

  it('on three days of each week, and never on the others: on those three, not every working day', () => {
    const asks = ['08', '09', '10', '15', '16', '17', '22', '23', '24'].map((day) => ask(`2026-12-${day}T16:00`, 'check the dependencies for updates'));
    expect(found(asks, '2026-12-24T17:00')[0]?.every).toEqual({ kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=TU,WE,TH;BYHOUR=16;BYMINUTE=0' });
  });

  it('one missed day in the middle does not hide it; the schedule it gives is one the store can run', () => {
    const [habit] = habitsIn(['2026-12-16', '2026-12-17', '2026-12-21', '2026-12-22'].map((day) => ask(`${day}T09:00`, '同步主干并解决冲突')), at('2026-12-22T10:00'), zone);
    expect(next(habit!.every, at('2026-12-22T10:00'), zone)?.toISOString()).toBe('2026-12-23T01:00:00.000Z');
  });
});

describe('not habits', () => {
  it('three days a month apart, or at any time of day', () => {
    expect(found([ask('2026-11-20T09:00', '升级依赖并跑测试'), ask('2026-12-02T09:00', '升级依赖并跑测试'), ask('2026-12-22T09:05', '升级依赖并跑测试')], '2026-12-22T10:00')).toEqual([]);
    expect(found([ask('2026-12-21T09:00', '升级依赖并跑测试'), ask('2026-12-22T14:00', '升级依赖并跑测试'), ask('2026-12-23T20:00', '升级依赖并跑测试')], '2026-12-23T21:00')).toEqual([]);
  });

  it('the same thing many times in one day, or on two days', () => {
    expect(found(['09:00', '09:10', '09:20', '09:30'].map((time) => ask(`2026-12-22T${time}`, '跑一遍全部测试')), '2026-12-22T10:00')).toEqual([]);
    expect(found([ask('2026-12-21T09:00', '跑一遍全部测试'), ask('2026-12-21T09:30', '跑一遍全部测试'), ask('2026-12-22T09:00', '跑一遍全部测试')], '2026-12-22T10:00')).toEqual([]);
  });

  it('different things at the same time each day, or the same thing in different projects', () => {
    expect(found([ask('2026-12-21T09:00', '修复登录页的超时问题'), ask('2026-12-22T09:00', '给订单列表加上分页'), ask('2026-12-23T09:00', '写一份接口文档的草稿')], '2026-12-23T10:00')).toEqual([]);
    expect(found([ask('2026-12-21T09:00', '跑一遍全部测试', '/a'), ask('2026-12-22T09:00', '跑一遍全部测试', '/b'), ask('2026-12-23T09:00', '跑一遍全部测试', '/c')], '2026-12-23T10:00')).toEqual([]);
  });

  it('one they had, and let go', () => {
    expect(found([ask('2026-12-01T09:00', '跑一遍全部测试'), ask('2026-12-02T09:00', '跑一遍全部测试'), ask('2026-12-03T09:00', '跑一遍全部测试')], '2026-12-22T10:00')).toEqual([]);
  });

  it('a word or two that say nothing alone', () => {
    expect(found(['21', '22', '23'].map((day) => ask(`2026-12-${day}T09:00`, '继续')), '2026-12-23T10:00')).toEqual([]);
    expect(found(['21', '22', '23'].map((day) => ask(`2026-12-${day}T09:00`, 'go on')), '2026-12-23T10:00')).toEqual([]);
  });

  it('over made-up weeks of work with no pattern in it, hardly ever one', () => {
    // A generator of its own, so the weeks are the same each time.
    let seed = 7;
    const random = (): number => {
      seed = (seed * 48_271) % 2_147_483_647;
      return seed / 2_147_483_647;
    };
    const tasks = ['跑一遍全部测试，看看哪里失败', '升级依赖并跑测试', '修复登录页的超时问题', '给订单列表加上分页', '写一份接口文档的草稿', 'review the open pull request', 'clean up the build scripts', '同步主干并解决冲突'];
    let weeks = 0;
    let offered = 0;
    for (; weeks < 100; weeks += 1) {
      const asks: Ask[] = [];
      for (let day = 1; day <= 28; day += 1) for (let k = 0; k < 3; k += 1) asks.push(ask(`2026-11-${String(day).padStart(2, '0')}T${String(9 + Math.floor(random() * 11)).padStart(2, '0')}:${String(Math.floor(random() * 60)).padStart(2, '0')}`, tasks[Math.floor(random() * tasks.length)]!));
      offered += habitsIn(asks, at('2026-11-28T23:00'), zone).length;
    }
    // Eight tasks in each of a hundred made-up months.
    expect(offered / (weeks * tasks.length)).toBeLessThan(0.01);
  }, atLeast(30_000));
});
