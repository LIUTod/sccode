import { describe, expect, it } from 'vitest';

import type { CheckView, RequestNow, TalkView } from '@sccode/session/requests/changes';

import { checksSaid, dueIn, newIn, newsOf, saidThere, seeing, unreadSaid } from './requestnow.ts';

const check = (name: string, state: CheckView['state'], more: Partial<CheckView> = {}): CheckView => ({ name, state, ...more });
const talk = (...ids: readonly string[]): TalkView => ({ said: ids.map((id) => ({ id, by: 'linxi', words: id, at: '', ...(id.startsWith('mine') ? { mine: true as const } : {}) })) });
const request = (more: Partial<RequestNow> = {}): RequestNow => ({ number: 7, url: 'https://github.example.com/team/app/pull/7', title: 'One', state: 'open', commit: 'c1', checks: [], talks: [], at: '', ...more });

describe('the checks as one line', () => {
  it('which failed comes first, by its name when it is one; then what still runs', () => {
    expect(checksSaid(request({ checks: [check('CI / test', 'failed'), check('CI / lint', 'passed')] }))).toEqual({ mood: 'bad', words: 'CI / test 未通过' });
    expect(checksSaid(request({ checks: [check('a', 'failed'), check('b', 'failed'), check('c', 'running')] }))).toEqual({ mood: 'bad', words: '2 项检查未通过，1 项运行中' });
    expect(checksSaid(request({ checks: [check('a', 'running'), check('b', 'passed'), check('c', 'skipped')] }))).toEqual({ mood: 'running', words: '检查运行中：已完成 2 / 3' });
  });

  it('passed only when nothing says otherwise', () => {
    expect(checksSaid(request({ checks: [check('a', 'passed'), check('b', 'skipped')] }))).toEqual({ mood: 'ok', words: '检查已通过' });
    expect(checksSaid(request({ checks: [check('a', 'passed'), check('b', 'failed', { allowed: true })] }))).toEqual({ mood: 'ok', words: '检查已通过；1 项非必需的检查未通过' });
    expect(checksSaid(request({ checks: [check('a', 'passed'), check('b', 'stopped')] }))).toEqual({ mood: 'none', words: '1 项检查已取消' });
    expect(checksSaid(request({ checks: [check('a', 'passed')], more: 40 }))).toEqual({ mood: 'none', words: '已列出的 1 项检查已通过，另有 40 项未列出' });
    expect(checksSaid(request())).toEqual({ mood: 'none', words: '没有检查' });
    const { checks: _checks, ...unknown } = request();
    expect(checksSaid(unknown)).toEqual({ mood: 'none', words: '无法读取检查结果' });
  });
});

describe('what is new', () => {
  it('comments of others not seen yet; checks that failed since they were last seen', () => {
    const now = request({ checks: [check('a', 'failed')], talks: [talk('1', 'mine2'), talk('3')] });
    expect(newIn(now, undefined)).toEqual(['1', '3']);
    expect(newsOf(now, undefined)).toEqual({ failed: 1, comments: 2 });
    const seen = seeing(undefined, now, 'both');
    expect(newsOf(now, seen)).toEqual({ failed: 0, comments: 0 });
    // The checks alone were seen: the comments stay new.
    expect(newsOf(now, seeing(undefined, now, 'checks'))).toEqual({ failed: 0, comments: 2 });
    // Failed again, on another commit.
    expect(newsOf({ ...now, commit: 'c2' }, seen)).toEqual({ failed: 1, comments: 0 });
    expect(newsOf({ ...now, talks: [talk('1'), talk('4')] }, seen)).toEqual({ failed: 0, comments: 1 });
    // One that is over has no news.
    expect(newsOf({ ...now, state: 'merged' }, undefined)).toEqual({ failed: 0, comments: 0 });
  });

  it('how many comments there are is without one\'s own', () => {
    expect(saidThere(request({ talks: [talk('1', 'mine2'), talk('3')] }))).toEqual(['1', '3']);
  });
});

describe('when it is asked about again', () => {
  const at = 1_000_000;
  const of = { request: request({ checks: [check('a', 'passed')] }), read: at };
  it('looked at: at once, then often while checks run, less so after', () => {
    expect(dueIn(undefined, true, at)).toBe(0);
    expect(dueIn({ ...of, request: request({ checks: [check('a', 'running')] }) }, true, at + 10_000)).toBe(20_000);
    expect(dueIn(of, true, at)).toBe(120_000);
    expect(dueIn(of, true, at + 500_000)).toBe(0);
  });

  it('not looked at: seldom, and only for a request that is known and open', () => {
    expect(dueIn(undefined, false, at)).toBeUndefined();
    expect(dueIn({ read: at }, false, at)).toBeUndefined();
    expect(dueIn({ ...of, request: request({ state: 'merged' }) }, false, at)).toBeUndefined();
    expect(dueIn(of, false, at)).toBe(300_000);
  });

  it('not while it is being asked; not again where nothing can come of it', () => {
    expect(dueIn({ ...of, asking: true }, true, at)).toBeUndefined();
    expect(dueIn({ read: at, unread: { why: 'host', host: 'h', said: '' } }, true, at)).toBeUndefined();
    expect(dueIn({ read: at, unread: { why: 'signed-out', host: 'h', said: '' } }, true, at)).toBe(300_000);
    expect(dueIn({ ...of, unread: { why: 'limit', host: 'h', said: '' } }, true, at)).toBe(600_000);
  });
});

it('why it could not be read, plainly', () => {
  const of = { host: 'github.example.com', tool: 'gh', said: 'x' };
  expect(unreadSaid({ ...of, why: 'signed-out' })).toBe('gh 未登录 github.example.com，无法读取检查结果和评论。在终端中运行 gh auth login --hostname github.example.com 登录。');
  expect(unreadSaid({ ...of, why: 'tool' })).toBe('本机没有命令行工具 gh，无法从 github.example.com 读取检查结果和评论。');
  expect(unreadSaid({ ...of, why: 'network' })).toBe('无法连接 github.example.com，检查结果和评论未更新。');
  expect(unreadSaid({ ...of, why: 'rights' })).toBe('已登录的账号没有权限读取此仓库在 github.example.com 上的检查结果和评论。');
  expect(unreadSaid({ ...of, why: 'other' })).toBe('无法读取检查结果和评论：x');
});
