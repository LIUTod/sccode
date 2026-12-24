import type { SessionSummary } from '@sccode/session/protocol';
import { describe, expect, it } from 'vitest';

import type { WaitingRow } from './benchrows.ts';
import { countsOf, historyOf, outcomeOf, rowsOf, runsIn, runsStand, stateOf, within, type HistoryAsked, type HistoryItem } from './historyrows.ts';

const now = new Date(2026, 11, 23, 10, 0);
const at = (month: number, day: number, hour = 9): string => new Date(2026, month - 1, day, hour).toISOString();
const one = (id: string, updated: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: '/w/shop', title: `task ${id}`, updated, running: false, turn: 1, ...more });
const asked = (more: Partial<HistoryAsked>): HistoryAsked => ({ summaries: [], deleted: [], waiting: [], tabs: [], by: 'time', filter: 'all', open: {}, now, ...more });
const waits = (session: string, more: Partial<WaitingRow> = {}): WaitingRow => ({ key: `q:${session}`, kind: 'key', session, title: session, why: 'npm test', ...more });
const said = (items: readonly HistoryItem[]): string[] =>
  items.map((item) => {
    if (item.kind === 'head') return `# ${item.name}${item.date === undefined ? '' : ` ${item.date}`}${item.count === undefined ? '' : ` (${String(item.count)})`}${item.open === undefined ? '' : item.open ? ' v' : ' >'}`;
    if (item.kind === 'runs') return `= ${item.name} ${item.its.map((its) => its.id).join('+')}${item.open ? ' v' : ' >'}`;
    if (item.kind === 'tab') return `~ ${item.tab.id}`;
    return item.kind === 'deleted' ? `x ${item.view.id}` : `${item.run === true ? '- ' : ''}${item.summary.id}${item.waits === undefined ? '' : ` ${item.waits.tag}: ${item.waits.why}${item.waits.more === 0 ? '' : ` +${String(item.waits.more)}`}`}`;
  });
const rows = (items: readonly HistoryItem[]): string[] => said(items).filter((row) => !row.startsWith('#'));

describe('the sessions, as rows', () => {
  const summaries = [one('a', at(12, 23, 8)), one('b', at(12, 22), { project: '/w/api' }), one('c', at(12, 19)), one('d', at(12, 19, 8)), one('e', at(9, 3)), one('f', at(9, 1), { archived: at(12, 1) }), one('g', at(12, 20), { pinned: at(12, 21) })];

  it('today, yesterday, a week, thirty days, then months; the pinned ones first and the archived ones folded at the end', () => {
    expect(said(historyOf(asked({ summaries })))).toEqual(['# 置顶', 'g', '# 今天 12-23', 'a', '# 昨天 12-22', 'b', '# 近 7 天', 'c', 'd', '# 2026-09', 'e', '# 已归档和已删除', '# 已归档 (1) >']);
  });
  it('the latest first, however they come', () => {
    expect(said(historyOf(asked({ summaries: summaries.toReversed() })))).toEqual(said(historyOf(asked({ summaries }))));
  });
  it('few headings however many sessions, each named once; no session is lost or told twice', () => {
    const many = Array.from({ length: 400 }, (_, n) => one(String(n), new Date(now.getTime() - n * 5 * 3_600_000).toISOString()));
    const items = historyOf(asked({ summaries: many }));
    expect(rows(items)).toEqual(many.map((each) => each.id));
    const heads = said(items).filter((row) => row.startsWith('#'));
    expect(heads).toEqual(['# 今天 12-23', '# 昨天 12-22', '# 近 7 天', '# 近 30 天', '# 2026-11', '# 2026-10']);
  });
  it('by project, the latest first: those worked in this week open, the rest folded until the person says otherwise', () => {
    const more = [...summaries, one('h', at(8, 1), { project: '/w/old' })];
    expect(said(historyOf(asked({ summaries: more, by: 'project' })))).toEqual(['# 置顶', 'g', '# shop (4) v', 'a', 'c', 'd', 'e', '# api (1) v', 'b', '# old (1) >', '# 已归档和已删除', '# 已归档 (1) >']);
    expect(said(historyOf(asked({ summaries: more, by: 'project', open: { '/w/shop': false, '/w/old': true, archived: true } })))).toEqual(['# 置顶', 'g', '# shop (4) >', '# api (1) v', 'b', '# old (1) v', 'h', '# 已归档和已删除', '# 已归档 (1) v', 'f']);
  });
  it('two projects of one name say which', () => {
    const same = [one('a', at(12, 23, 8)), one('b', at(12, 22), { project: '/other/shop' })];
    expect(said(historyOf(asked({ summaries: same, by: 'project' }))).filter((row) => row.startsWith('#'))).toEqual(['# shop — w (1) v', '# shop — other (1) v']);
  });
  it('deleted ones are kept apart until they are gone', () => {
    const deleted = [{ id: 'z', title: 'old', project: '/w/shop', deleted: at(12, 20), until: at(12, 30) }];
    expect(said(historyOf(asked({ summaries: [one('a', at(12, 23, 8))], deleted })))).toEqual(['# 今天 12-23', 'a', '# 已归档和已删除', '# 已删除 (1) >']);
    expect(said(historyOf(asked({ deleted, open: { deleted: true } })))).toEqual(['# 已归档和已删除', '# 已删除 (1) v', 'x z']);
    expect(historyOf(asked({ deleted, filter: 'failed' }))).toEqual([]);
  });

  it('what waits for the person comes first and once: why, how much more, and at which turn; one that is no session of the list too', () => {
    const waiting = [waits('b'), waits('b', { key: 'q2', why: 'npm publish' }), waits('g', { kind: 'refused', turn: 3, why: 'rm' }), waits('new', { kind: 'answer', why: 'which?' })];
    const items = historyOf(asked({ summaries, waiting }));
    expect(said(items).slice(0, 7)).toEqual(['# 待处理', 'b 待批准: npm test +1', 'g 未执行: rm', '~ new', '# 今天 12-23', 'a', '# 近 7 天']);
    expect(rows(items).filter((row) => /^[bg]\b/.test(row)).length).toBe(2);
    expect(items.find((item) => item.key === 'g')).toMatchObject({ waits: { turn: 3 } });
  });
  it('the open tabs in their order, a member among them, when only those are wanted', () => {
    const tabs = [{ id: 'c', title: 'c', project: '/w/shop' }, { id: 'api', title: '成员 api', project: '/w/shop' }, { id: 'a', title: 'a', project: '/w/shop' }];
    expect(said(historyOf(asked({ summaries, tabs, filter: 'open' })))).toEqual(['# 已打开', 'c', '~ api', 'a']);
    expect(historyOf(asked({ summaries, filter: 'open' }))).toEqual([]);
  });
  it('of one project: its sessions, what waits in them, its tabs and those deleted', () => {
    const all = asked({ summaries, waiting: [waits('a'), waits('b')], tabs: [{ id: 'b', title: 'b', project: '/w/api' }, { id: 'a', title: 'a', project: '/w/shop' }], deleted: [{ id: 'z', title: 'old', project: '/w/shop', deleted: at(12, 20), until: at(12, 30) }] });
    expect(said(historyOf(within(all, '/w/api')))).toEqual(['# 待处理', 'b 待批准: npm test']);
    expect(within(all, '/w/api').tabs.map((tab) => tab.id)).toEqual(['b']);
    expect(within(all, undefined)).toBe(all);
  });

  const night = (id: string, day: number, more: Partial<SessionSummary> = {}): SessionSummary => one(id, at(12, day, 3), { title: 'nightly', titleBy: 'schedule', last: { n: 1, by: 'schedule', state: 'done', at: at(12, day, 3) }, ...more });
  const bad = { last: { n: 1, by: 'schedule', state: 'failed', at: at(12, 21, 3), error: 'no service' } } as const;
  const nights = [night('n1', 23), one('a', at(12, 22)), night('n2', 22), night('n3', 21, bad), night('w', 20, { title: 'weekly' }), night('o', 19, { project: '/w/api' })];
  it('a scheduled task that ran several times is one row, on the day of its latest run; opened, its runs under it', () => {
    expect(said(historyOf(asked({ summaries: nights })))).toEqual(['# 今天 12-23', '= nightly n1+n2+n3 >', '# 昨天 12-22', 'a', '# 近 7 天', 'w', 'o']);
    const { fold } = historyOf(asked({ summaries: nights })).find((item) => item.kind === 'runs')!;
    expect(said(historyOf(asked({ summaries: nights, open: { [fold]: true } })))).toEqual(['# 今天 12-23', '= nightly n1+n2+n3 v', '- n1', '- n2', '- n3', '# 昨天 12-22', 'a', '# 近 7 天', 'w', 'o']);
    // Found by words, it is one row as well.
    expect(said(rowsOf(nights, runsIn(nights), {}, { project: true, today: false }))).toEqual(['= nightly n1+n2+n3 >', 'a', 'w', 'o']);
  });
  it('by project too; one named by the person, pinned or archived stands by itself', () => {
    expect(said(historyOf(asked({ summaries: nights, by: 'project' })))).toEqual(['# shop (5) v', '= nightly n1+n2+n3 >', 'a', 'w', '# api (1) v', 'o']);
    const own = [night('n1', 23), night('n2', 22, { titleBy: 'person' }), night('n3', 21, { pinned: at(12, 21) }), night('n4', 20, { archived: at(12, 21) }), night('n5', 19)];
    expect(said(historyOf(asked({ summaries: own, open: { archived: true } })))).toEqual(['# 置顶', 'n3', '# 今天 12-23', '= nightly n1+n5 >', '# 昨天 12-22', 'n2', '# 已归档和已删除', '# 已归档 (1) v', 'n4']);
  });
  it('looked for by how they ended, each run by itself; among the scheduled ones, one row a task', () => {
    expect(rows(historyOf(asked({ summaries: nights, filter: 'failed' })))).toEqual(['n3']);
    expect(rows(historyOf(asked({ summaries: nights, filter: 'schedule' })))).toEqual(['= nightly n1+n2+n3 >', 'w', 'o']);
  });
  it('how a run ended, in a word; how the task stands: what waits or runs before how the latest ended', () => {
    const none = new Map<string, 'key' | 'answer' | 'page'>();
    expect(outcomeOf(night('x', 23), none)).toBe('已完成');
    expect(outcomeOf(night('x', 23, bad), none)).toBe('失败');
    expect(outcomeOf(night('x', 23, { last: { n: 1, by: 'schedule', state: 'stopped', at: at(12, 23) } }), none)).toBe('已停止');
    expect(outcomeOf(night('x', 23), new Map([['x', 'key']]))).toBe('待批准');
    expect(outcomeOf(night('x', 23), new Map([['x', 'page']]))).toBe('待人工验证');
    expect(runsStand([night('x', 23), night('y', 22, bad)], none, new Set())).toBeUndefined();
    expect(runsStand([night('x', 23, bad), night('y', 22)], none, new Set())?.dot).toBe('bad');
    expect(runsStand([night('x', 23), night('y', 22, { running: true })], none, new Set())?.dot).toBe('running');
  });

  const states = [
    one('run', at(12, 23, 8), { running: true }),
    one('key', at(12, 23, 7), { running: true }),
    one('bad', at(12, 23, 6), { last: { n: 1, by: 'person', state: 'failed', at: at(12, 23, 6), error: 'no service' } }),
    one('lost', at(12, 23, 5), { last: { n: 1, by: 'schedule', state: 'lost', at: at(12, 23, 5) } }),
    one('goal', at(12, 23, 4), { goal: { text: 'x', state: 'blocked' } }),
    one('done', at(12, 23, 3), { last: { n: 1, by: 'schedule', state: 'done', at: at(12, 23, 3) } }),
    one('gone', at(12, 23, 2), { archived: at(12, 23, 2), last: { n: 1, by: 'person', state: 'failed', at: at(12, 23, 2) } }),
  ];
  const waiting = [waits('key'), waits('goal', { kind: 'goal' })];
  it('says how each one stands: a yes waited for before that it runs, a failure, a goal held up, what was not looked at', () => {
    const its = (id: string): ReturnType<typeof stateOf> => stateOf(states.find((summary) => summary.id === id)!, new Map([['key', 'key' as const], ['run', 'refused' as const]]), new Set(['done']));
    expect(['run', 'key', 'bad', 'lost', 'goal', 'done'].map((id) => its(id)?.dot)).toEqual(['running', 'waiting', 'bad', 'bad', 'hold', 'unread']);
    // In a row there is place for a word; the whole of it elsewhere.
    expect([its('bad')?.label, its('bad')?.word, its('done')?.label, its('done')?.word]).toEqual(['失败：no service', '失败', '已完成，未查看', '未查看']);
    expect(stateOf(one('x', at(12, 1)), new Map(), new Set())).toBeUndefined();
  });
  it('narrows to those waiting, at work, failed or scheduled, and counts each; the archived ones are not counted', () => {
    const ids = (filter: HistoryAsked['filter']): string[] => rows(historyOf(asked({ summaries: states, waiting, filter }))).map((row) => row.split(' ')[0]!);
    expect(ids('running')).toEqual(['run']);
    expect(ids('waiting')).toEqual(['key', 'goal']);
    expect(ids('failed')).toEqual(['bad', 'lost']);
    expect(ids('schedule')).toEqual(['lost', 'done']);
    expect(countsOf({ summaries: states, waiting, tabs: [] })).toEqual({ running: 1, waiting: 2, failed: 2, open: 0, schedule: 2 });
  });
});
