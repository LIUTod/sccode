/** What a tab says when others are called the same. */

import { describe, expect, it } from 'vitest';

import { goalWords } from './goalview.ts';
import type { Line } from './store.ts';
import { called, firstWords, knownBy, startOf, tabNames, type TabOf } from './tabwords.ts';

// Moments in the zone the test runs in, so that what is said of them is the same everywhere.
const id = (day: number, hour: number, minute: number, second = 0): string => `${new Date(2026, 11, day, hour, minute, second).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')}-7f3a`;
const now = new Date(2026, 11, 23, 18, 0);
const tab = (at: string, title: string, project = '/w/shop'): TabOf => ({ id: at, title, project });
const said = (tabs: readonly TabOf[]): (string | undefined)[] => tabs.map((one) => tabNames(tabs, now).get(one.id)!.beside);

describe('the first words', () => {
  const line = (text: string, who = 'person'): Line => ({ kind: 'said', who, text }) as unknown as Line;
  it('the person\'s, and those that say something before a greeting', () => {
    expect(firstWords(undefined)).toBe('');
    expect(firstWords([line('Done.', 'agent'), line('你好')])).toBe('你好');
    expect(firstWords([line('你好'), line('你好，有什么要做？', 'agent'), line('hi'), line('修复 登录\n超时'), line('再看注册')])).toBe('修复 登录 超时');
  });
});

describe('what a session is known by besides its name', () => {
  it('the first words; before any, what it goes on from or was brought in from', () => {
    const from = { imported: 'elsewhere', title: '迁移到新的支付接口' };
    expect(knownBy('修复登录', { carried: [{ title: '查登录' }] }, { from })).toBe('修复登录');
    expect(knownBy('', { carried: [{ title: '起草' }, { title: '查登录' }] }, { from: { session: 'a', turn: 2 } })).toBe('查登录');
    expect(knownBy('', {}, { from })).toBe('迁移到新的支付接口');
    expect(knownBy('', undefined, { from: { imported: 'elsewhere' } })).toBe('');
    expect(knownBy('', undefined, undefined)).toBe('');
    // Set to work on a goal before a word was said: known by the goal.
    const lines = [{ kind: 'set', what: 'goal', to: { text: '清掉构建时的\n全部告警', state: 'ended', budget: {}, from: 0 }, by: 'person' }] as unknown as readonly Line[];
    expect(knownBy('', undefined, undefined, goalWords(lines))).toBe('清掉构建时的 全部告警');
    expect(knownBy('修复登录', undefined, undefined, goalWords(lines))).toBe('修复登录');
    expect(goalWords(undefined)).toBe('');
  });
});

describe('tabs of one name', () => {
  it('a name of its own needs nothing beside it', () => {
    expect(said([tab(id(23, 9, 0), '修复登录超时'), tab(id(23, 9, 1), '新会话')])).toEqual([undefined, undefined]);
  });
  it('in different projects: the project; two of those with one folder name, the folder above too', () => {
    expect(said([tab(id(23, 9, 0), '新会话'), tab(id(23, 9, 1), '新会话', '/w/api')])).toEqual(['shop', 'api']);
    expect(said([tab(id(23, 9, 0), '新会话', '/a/web'), tab(id(23, 9, 1), '新会话', '/b/web')])).toEqual(['web — a', 'web — b']);
    // In pieces, so that with little room what they share is cut and not what tells them apart; a name of its own is drawn as it is.
    const names = tabNames([tab(id(23, 9, 0), '新会话', '/a/web'), { ...tab(id(23, 9, 1), '新会话', '/b/web') }, tab(id(23, 9, 2), '新会话', '/b/api')], now);
    expect([...names.values()].map((one) => one.place)).toEqual([{ of: ['web', '', 'a'] }, { of: ['web', '', 'b'] }, undefined]);
    const forks = tabNames([{ ...tab(id(23, 9, 0), '登录', '/a/web'), fork: true }, { ...tab(id(23, 9, 1), '登录', '/b/web'), fork: true }], now);
    expect([...forks.values()].map((one) => one.place)).toEqual([{ of: ['web', '', 'a'], before: '另开 ' }, { of: ['web', '', 'b'], before: '另开 ' }]);
  });
  it('one folder written in two ways, by a link in its path: as in one project', () => {
    expect(said([tab(id(23, 9, 0), '新会话', '/var/tmp/web'), tab(id(20, 8, 0), '新会话', '/private/var/tmp/web')])).toEqual(['09:00', '12-20']);
  });
  it('in one project: when each began, the day where it was not today', () => {
    expect(said([tab(id(23, 9, 5), '新会话'), tab(id(23, 14, 32), '新会话'), tab(id(20, 8, 0), '新会话')])).toEqual(['09:05', '14:32', '12-20']);
    expect(said([tab(id(23, 9, 5), '新会话'), tab(id(23, 14, 32), '新会话'), tab(id(23, 15, 0), '新会话', '/w/api')])).toEqual(['09:05', '14:32', 'api']);
  });
  it('one of them in a copy of the project: that, before when it began', () => {
    expect(said([{ ...tab(id(23, 9, 5), '修复登录超时'), copy: true }, tab(id(23, 14, 32), '修复登录超时')])).toEqual(['副本', '14:32']);
    expect(said([{ ...tab(id(23, 9, 5), '新会话'), copy: true }, { ...tab(id(23, 14, 32), '新会话'), copy: true }])).toEqual(['09:05', '14:32']);
  });
  it('named alike, begun with other words: those, cut short; words that are the name, or begin alike, tell nothing', () => {
    const with_ = (at: string, words: string, more: object = {}): TabOf => ({ ...tab(at, '修复登录超时'), said: words, ...more });
    expect(said([with_(id(23, 9, 5), '登录页一直转圈'), with_(id(23, 14, 32), '会话过期后没有提示，需要刷新页面才能重新登录')])).toEqual(['登录页一直转圈', '会话过期后没有提…']);
    expect(said([with_(id(23, 9, 5), '修复登录超时'), with_(id(23, 14, 32), '登录页一直转圈')])).toEqual(['09:05', '登录页一直转圈']);
    // Only what is seen of them tells: other words after that do not.
    expect(said([with_(id(23, 9, 5), '登录页在弱网环境下转圈'), with_(id(23, 14, 32), '登录页在弱网环境里报错')])).toEqual(['09:05', '14:32']);
    expect(said([with_(id(23, 9, 5), 'the login page keeps turning'), with_(id(23, 14, 32), 'the first page is slow')])).toEqual(['the login page k…', 'the first page i…']);
    const long = '登录页在弱网环境下一直转圈的问题，';
    expect(said([with_(id(23, 9, 5), `${long}先看客户端`), with_(id(23, 14, 32), `${long}先看服务端`)])).toEqual(['09:05', '14:32']);
    expect(said([with_(id(23, 9, 5), '登录页一直转圈'), with_(id(23, 14, 32), '别的话', { project: '/w/api' })])).toEqual(['shop', 'api']);
  });
  it('begun in one minute, or on one day long ago: down to what tells them apart', () => {
    expect(said([tab(id(23, 9, 5, 1), '新会话'), tab(id(23, 9, 5, 40), '新会话')])).toEqual(['09:05:01', '09:05:40']);
    expect(said([tab(id(20, 8, 0), '新会话'), tab(id(20, 9, 30), '新会话')])).toEqual(['12-20 08:00', '12-20 09:30']);
  });
  it('begun in the same second: told apart by their order', () => {
    const other = `${id(23, 9, 5, 1)}2`;
    expect(said([tab(id(23, 9, 5, 1), '新会话'), tab(other, '新会话'), tab(id(23, 9, 5, 2), '新会话')])).toEqual(['09:05 · 1', '09:05 · 2', '09:05:02']);
    const two = `${id(23, 9, 5, 2)}2`;
    expect(said([tab(id(23, 9, 5, 1), '新会话'), tab(other, '新会话'), tab(id(23, 9, 5, 2), '新会话', '/w/api'), tab(two, '新会话', '/w/api'), tab(id(20, 8, 0), '新会话')])).toEqual(['09:05 · 1', '09:05 · 2', '09:05 · 3', '09:05 · 4', '12-20']);
  });
  it('the same time in two projects is not left as it is', () => {
    const four = [tab(id(23, 9, 5, 1), '新会话'), tab(id(23, 10, 0), '新会话'), tab(id(23, 9, 5, 30), '新会话', '/w/api'), tab(id(23, 11, 0), '新会话', '/w/api')];
    expect(new Set(said(four)).size).toBe(4);
  });
  it('a fork nothing was said in yet is called after the one it came from, and says it is a fork; several of them, when each began', () => {
    const fork = (at: string, title: string, project?: string): TabOf => ({ ...tab(at, title, project), fork: true });
    expect(said([tab(id(23, 9, 0), '修复登录超时'), fork(id(23, 10, 0), '修复登录超时')])).toEqual([undefined, '另开']);
    expect(said([fork(id(23, 10, 0), '修复登录超时')])).toEqual(['另开']);
    expect(said([fork(id(23, 10, 0), '修复登录超时'), fork(id(23, 11, 30), '修复登录超时')])).toEqual(['另开 10:00', '另开 11:30']);
  });
  it('what a list calls a session: its title, a fork as one, nothing said yet as new', () => {
    expect(called({ title: '修复登录超时' })).toBe('修复登录超时');
    expect(called({ title: '修复登录超时', titleBy: 'fork' })).toBe('修复登录超时 · 另开');
    expect(called({ title: '' })).toBe('新会话');
    expect(called(undefined)).toBe('新会话');
  });
  it('a session whose name says no time is still told by its project', () => {
    expect(startOf('imported')).toBeUndefined();
    expect(said([tab('imported', '新会话'), tab('other', '新会话')])).toEqual(['shop', 'shop']);
  });
});
