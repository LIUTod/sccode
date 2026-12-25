import { describe, expect, it } from 'vitest';

import { asksFirst, badgeOf, closing, standingFrom, trayEntries, trayTip, type Standing } from './standing.ts';

const waiting = [
  { session: 's1', kind: 'key', title: '整理依赖' },
  { session: 's2', kind: 'answer', title: '写发布说明' },
] as const;
const nothing: Standing = { waiting: [], counted: false, going: [], running: 0, jobs: 0, programs: 0, goals: 0, later: 0 };
const standing = (patch: Partial<Standing> = {}): Standing => ({ ...nothing, ...patch });

describe('what the page says of the work, as the main process takes it', () => {
  it('only what it knows: rows with a session, whole numbers, nothing longer than a line of a menu', () => {
    const long = 'x'.repeat(500);
    const taken = standingFrom({ waiting: [...waiting, { session: 4 }, 'no', { session: 's3', kind: 'other', title: long }], running: 2.7, jobs: -1, programs: 2, more: true });
    expect(taken.waiting.slice(0, 2)).toEqual(waiting);
    expect(taken.waiting).toHaveLength(3);
    expect(taken.waiting[2]).toEqual({ session: 's3', kind: 'answer', title: `${'x'.repeat(39)}…` });
    expect(taken.running).toBe(2);
    expect(taken.jobs).toBe(0);
    expect(taken.programs).toBe(2);
    for (const none of [undefined, null, 'x', 3, []]) expect(standingFrom(none)).toEqual(nothing);
  });

  it('what is at work by its title, and the next task with its time', () => {
    const taken = standingFrom({ counted: true, going: [{ session: 's4', title: '修复\n构建' }, { title: 'no session' }, 7], next: { title: '同步文档', at: '今天 18:00' } });
    expect(taken.going).toEqual([{ session: 's4', title: '修复 构建' }]);
    expect(taken.counted).toBe(true);
    expect(taken.next).toEqual({ title: '同步文档', at: '今天 18:00' });
    for (const none of [{ title: '', at: '今天 18:00' }, { title: 'x' }, 'x', null]) expect(standingFrom({ next: none }).next).toBeUndefined();
  });
});

describe('the tray (prototype 1.8)', () => {
  it('says how many wait, and names only itself when none does', () => {
    expect(trayTip(standing({ waiting }), 'zh')).toBe('sccode · 2 项待处理');
    expect(trayTip(standing({ waiting: waiting.slice(0, 1) }), 'en')).toBe('sccode · 1 pending');
    expect(trayTip(standing({ running: 3 }), 'zh')).toBe('sccode');
  });

  it('beside the small window: only what the window does not have, in the system’s own words', () => {
    expect(trayEntries(standing({ waiting, running: 2 }), 'zh')).toEqual([
      { does: 'open', label: '打开 sccode' },
      { does: 'new', label: '新建会话' },
      { does: 'settings', label: '设置' },
      { does: 'line' },
      { does: 'quit', label: '退出 sccode' },
    ]);
    expect(trayEntries(standing(), 'en').map((entry) => entry.label ?? '-')).toEqual(['Open sccode', 'New session', 'Settings', '-', 'Quit sccode']);
  });

  it('a menu in its stead lists what waits, what runs and what comes next, in the window’s order', () => {
    const its = standing({ waiting, going: [{ session: 's4', title: '修复构建' }], running: 1, next: { title: '同步文档', at: '今天 18:00' } });
    expect(trayEntries(its, 'zh', true)).toEqual([
      { does: 'session', session: 's1', dot: 'waiting', label: '整理依赖 · 待批准' },
      { does: 'session', session: 's2', dot: 'waiting', label: '写发布说明 · 待回答' },
      { does: 'session', session: 's4', dot: 'running', label: '修复构建' },
      { does: 'line' },
      { does: 'nothing', label: '接下来：同步文档 今天 18:00' },
      { does: 'line' },
      { does: 'open', label: '打开 sccode' },
      { does: 'new', label: '新建会话' },
      { does: 'settings', label: '设置' },
      { does: 'line' },
      { does: 'quit', label: '退出 sccode' },
    ]);
    expect(trayEntries(its, 'en', true)[4]).toEqual({ does: 'nothing', label: 'Next: 同步文档 今天 18:00' });
  });

  it('with nothing to list: no heading, no empty group', () => {
    expect(trayEntries(standing(), 'zh', true)).toEqual(trayEntries(standing(), 'zh'));
  });

  it('a page that asks for proof that a person is there is named as that; an ampersand is not taken for a key', () => {
    const its = standing({ waiting: [{ session: 's1', kind: 'page', title: 'a & b' }] });
    expect(trayEntries(its, 'zh', true)[0]!.label).toBe('a && b · 待人工验证');
    expect(trayEntries(its, 'en', true)[0]!.label).toBe('a && b · Verification needed');
  });

  it('eight rows at most, what waits before what runs; the rest as a number', () => {
    const many = Array.from({ length: 6 }, (_, at) => ({ session: `s${String(at)}`, kind: 'key' as const, title: `t${String(at)}` }));
    const entries = trayEntries(standing({ waiting: many, going: many }), 'zh', true);
    expect(entries.filter((entry) => entry.does === 'session').map((entry) => entry.dot)).toEqual([...Array.from({ length: 6 }, () => 'waiting'), 'running', 'running']);
    expect(entries[8]).toEqual({ does: 'open', label: '另有 4 项' });
  });
});

describe('the badge', () => {
  it('counts what waits for a yes or an answer, nothing else', () => {
    expect(badgeOf(standing({ waiting, running: 4, jobs: 1 }))).toBe(2);
    expect(badgeOf(standing({ running: 4 }))).toBe(0);
  });
});

describe('closing the window and quitting', () => {
  it('closing hides it where there is a way back to it: the Dock, or an icon in the tray', () => {
    expect(closing('darwin', false)).toBe('hide');
    expect(closing('win32', true)).toBe('hide');
    expect(closing('linux', true)).toBe('hide');
    expect(closing('win32', false)).toBe('quit');
    expect(closing('linux', false)).toBe('quit');
  });

  it('quitting says first what happens to what runs or waits; with nothing of either, it quits', () => {
    expect(asksFirst(standing(), false)).toBe(false);
    expect(asksFirst(standing({ running: 1 }), false)).toBe(true);
    expect(asksFirst(standing({ jobs: 1 }), false)).toBe(true);
    expect(asksFirst(standing({ programs: 1 }), false)).toBe(true);
    expect(asksFirst(standing({ programs: 1 }), true)).toBe(false);
    // Nothing runs, and something was to go on by itself: a goal waiting for its service, a turn set for later.
    for (const one of [{ goals: 1 }, { later: 1 }]) expect([false, true].map((stays) => asksFirst(standing(one), stays))).toEqual([true, false]);
    expect(asksFirst(standing({ waiting }), false)).toBe(true);
    // The service stays after login: what runs goes on; only what waits for an answer is lost one.
    expect(asksFirst(standing({ running: 1, jobs: 1 }), true)).toBe(false);
    expect(asksFirst(standing({ waiting }), true)).toBe(true);
  });
});
