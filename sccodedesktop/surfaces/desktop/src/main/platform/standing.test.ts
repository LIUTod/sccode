import { describe, expect, it } from 'vitest';

import { asksFirst, badgeOf, closing, standingFrom, trayEntries, trayTip, type Standing } from './standing.ts';

const waiting = [
  { session: 's1', kind: 'key', title: '整理依赖', words: '运行命令 pnpm add left-pad' },
  { session: 's2', kind: 'answer', title: '写发布说明', words: '发布说明是否包含内部改动？' },
] as const;
const standing = (patch: Partial<Standing> = {}): Standing => ({ waiting: [], running: 0, jobs: 0, programs: 0, goals: 0, later: 0, ...patch });

describe('what the page says of the work, as the main process takes it', () => {
  it('only what it knows: rows with a session and words, whole numbers, nothing longer than a line of a menu', () => {
    const long = 'x'.repeat(500);
    const taken = standingFrom({ waiting: [...waiting, { session: 4 }, 'no', { session: 's3', kind: 'other', title: long, words: `a\nb  c` }], running: 2.7, jobs: -1, programs: 2, more: true });
    expect(taken.waiting.slice(0, 2)).toEqual(waiting);
    expect(taken.waiting).toHaveLength(3);
    expect(taken.waiting[2]).toEqual({ session: 's3', kind: 'answer', title: `${'x'.repeat(39)}…`, words: 'a b c' });
    expect(taken.running).toBe(2);
    expect(taken.jobs).toBe(0);
    expect(taken.programs).toBe(2);
    for (const nothing of [undefined, null, 'x', 3, []]) expect(standingFrom(nothing)).toEqual({ waiting: [], running: 0, jobs: 0, programs: 0, goals: 0, later: 0 });
  });
});

describe('the tray (prototype 1.8)', () => {
  it('says how many wait, and names only itself when none does', () => {
    expect(trayTip(standing({ waiting }), 'zh')).toBe('sccode · 2 项待处理');
    expect(trayTip(standing({ waiting: waiting.slice(0, 1) }), 'en')).toBe('sccode · 1 pending');
    expect(trayTip(standing({ running: 3 }), 'zh')).toBe('sccode');
  });

  it('a page that asks for proof that a person is there is named as that', () => {
    const { waiting: its } = standingFrom({ waiting: [{ session: 's1', kind: 'page', title: '查价格', words: 'shop.example' }] });
    expect(trayEntries(standing({ waiting: its }), 'zh', true)[1]).toEqual({ does: 'session', session: 's1', dot: 'waiting', label: '查价格 · 待人工验证', sublabel: 'shop.example' });
    expect(trayEntries(standing({ waiting: its }), 'en', false)[1]!.label).toBe('查价格 · Verification needed: shop.example');
  });

  it('lists what waits by session, then how many run, then a new session, opening and quitting', () => {
    expect(trayEntries(standing({ waiting, running: 2 }), 'zh', true)).toEqual([
      { does: 'nothing', label: '2 项待处理' },
      { does: 'session', session: 's1', dot: 'waiting', label: '整理依赖 · 待批准', sublabel: '运行命令 pnpm add left-pad' },
      { does: 'session', session: 's2', dot: 'waiting', label: '写发布说明 · 待回答', sublabel: '发布说明是否包含内部改动？' },
      { does: 'line' },
      { does: 'open', dot: 'running', label: '运行中 2' },
      { does: 'line' },
      { does: 'new', label: '新会话' },
      { does: 'open', label: '打开 sccode' },
      { does: 'line' },
      { does: 'quit', label: '退出' },
    ]);
  });

  it('with nothing waiting and nothing at work: no heading, no empty group', () => {
    expect(trayEntries(standing(), 'en', true).map((entry) => entry.label ?? '-')).toEqual(['New session', 'Open sccode', '-', 'Quit']);
  });

  it('one line each where a menu has no second line; an ampersand is not taken for a key', () => {
    const [, first] = trayEntries(standing({ waiting: [{ session: 's1', kind: 'key', title: 'a & b', words: 'run x && y' }] }), 'en', false);
    expect(first).toEqual({ does: 'session', session: 's1', dot: 'waiting', label: 'a && b · Approval needed: run x &&&& y' });
  });

  it('eight rows at most; the rest as a number', () => {
    const many = Array.from({ length: 11 }, (_, at) => ({ session: `s${String(at)}`, kind: 'key' as const, title: `t${String(at)}`, words: 'w' }));
    const entries = trayEntries(standing({ waiting: many }), 'zh', true);
    expect(entries.filter((entry) => entry.does === 'session')).toHaveLength(8);
    expect(entries[9]).toEqual({ does: 'open', label: '另有 3 项' });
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
