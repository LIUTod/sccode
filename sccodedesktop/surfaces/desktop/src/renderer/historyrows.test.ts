import type { SessionSummary } from '@sccode/session/protocol';
import { describe, expect, it } from 'vitest';

import type { WaitingRow } from './benchrows.ts';
import { askingOf, countsOf, folderNames, folderPieces, historyOf, lineOf, outcomeOf, projectsOf, projectsStand, rowsOf, runsIn, runsStand, stateOf, waitsOf, within, type HistoryAsked, type HistoryItem } from './historyrows.ts';

const now = new Date(2026, 11, 23, 10, 0);
const at = (month: number, day: number, hour = 9): string => new Date(2026, month - 1, day, hour).toISOString();
const one = (id: string, updated: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: '/w/shop', title: `task ${id}`, updated, running: false, turn: 1, ...more });
const asked = (more: Partial<HistoryAsked>): HistoryAsked => ({ summaries: [], deleted: [], waiting: [], unread: new Set(), filter: 'all', open: {}, now, ...more });
const waits = (session: string, more: Partial<WaitingRow> = {}): WaitingRow => ({ key: `q:${session}`, kind: 'key', session, title: session, why: 'npm test', ...more });
const said = (items: readonly HistoryItem[]): string[] =>
  items.map((item) => {
    if (item.kind === 'head') return `# ${item.name}${item.date === undefined ? '' : ` ${item.date}`}`;
    if (item.kind === 'runs') return `= ${item.name} ${item.its.map((its) => its.id).join('+')}${item.open ? ' v' : ' >'}`;
    return item.kind === 'deleted' ? `x ${item.view.id}` : `${item.run === true ? '- ' : ''}${item.summary.id}`;
  });
const rows = (items: readonly HistoryItem[]): string[] => said(items).filter((row) => !row.startsWith('#'));

describe('how a project stands by its sessions', () => {
  const dots = (summaries: readonly SessionSummary[], waiting: WaitingRow[] = [], unread: string[] = []): unknown => Object.fromEntries([...projectsStand(summaries, askingOf(waiting), new Set(unread))].map(([path, { dot }]) => [path, dot]));
  const done = one('done', at(12, 23, 9));
  const works = one('works', at(12, 23, 8), { running: true });
  const failed = one('failed', at(12, 22), { last: { n: 1, by: 'person', state: 'failed', at: at(12, 22) } });

  it('what waits first, then what is at work, then what ended and was not looked at; those of a copy are its project’s', () => {
    expect(dots([done, works, failed], [waits('failed')], ['done', 'failed'])).toEqual({ '/w/shop': 'waiting' });
    expect(dots([done, works, failed], [], ['done', 'failed'])).toEqual({ '/w/shop': 'running' });
    expect(dots([done, failed], [], ['done', 'failed'])).toEqual({ '/w/shop': 'bad' });
    expect(dots([{ ...works, project: '/copies/1', belongs: '/w/shop' }, one('b', at(12, 1), { project: '/w/api' })], [], ['b'])).toEqual({ '/w/shop': 'running', '/w/api': 'unread' });
  });
  it('nothing where all of it was looked at or put away', () => {
    expect(dots([done, failed, { ...works, archived: at(12, 23) }], [], ['works'])).toEqual({});
  });
});

describe('the sessions, as rows', () => {
  const summaries = [one('a', at(12, 23, 8)), one('b', at(12, 22), { project: '/w/api' }), one('c', at(12, 19)), one('d', at(12, 19, 8)), one('e', at(9, 3)), one('f', at(9, 1), { archived: at(12, 1) }), one('g', at(12, 20), { pinned: at(12, 21) })];

  it('today, yesterday, a week, thirty days, then months; the pinned ones first, the archived ones in a place of their own', () => {
    expect(said(historyOf(asked({ summaries })))).toEqual(['# 置顶', 'g', '# 今天 12-23', 'a', '# 昨天 12-22', 'b', '# 近 7 天', 'c', 'd', '# 2026-09', 'e']);
    expect(said(historyOf(asked({ summaries, filter: 'archived' })))).toEqual(['# 2026-09', 'f']);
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
  it('each project by how many sessions it has, the one worked in last first; two of one name say which', () => {
    const more = [...summaries, one('h', at(8, 1), { project: '/other/shop' })];
    expect([...projectsOf(more)]).toEqual([['/w/shop', 5], ['/w/api', 1], ['/other/shop', 1]]);
    expect([...folderNames([...projectsOf(more).keys()]).values()]).toEqual(['shop — w', 'api', 'shop — other']);
  });
  it('folders of one name by where they are, as far up as tells them apart', () => {
    const said = (paths: readonly string[]): string[] => [...folderNames(paths).values()];
    // On a server: its name goes with it, and where it is there when that server has two of one name.
    const on = (server: string, folder: string): string => `/Users/a/.sccode/far/${server}.3f2a/root${folder}`;
    expect(said([on('web-1', '/srv/shop')])).toEqual(['shop — web-1']);
    expect(said(['/Users/a/shop', on('web-1', '/srv/shop'), on('web-2', '/srv/shop')])).toEqual(['shop — a', 'shop — web-1', 'shop — web-2']);
    expect(said([on('web-1', '/srv/shop'), on('web-1', '/var/www/shop')])).toEqual(['shop — web-1:/srv', 'shop — web-1:/var/www']);
    expect(said(['/w/2026/shop/web', '/w/2027/shop/web', '/w/2027/blog/web', '/w/api'])).toEqual(['web — 2026/shop', 'web — 2027/shop', 'web — blog', 'api']);
    expect(said(['C:\\work\\a\\x\\web', 'C:\\work\\b\\x\\web', '/web'])).toEqual(['web — a\\x', 'web — b\\x', 'web — /']);
    // One folder, by a link in its path.
    expect(said(['/var/tmp/web', '/private/var/tmp/web'])).toEqual(['web — tmp', 'web — tmp']);
    const long = ['/w/customer-portal-2026/web', '/w/customer-portal-2027/web', '/w/other/web'];
    expect(said(long)).toEqual(['web — customer-portal-2026', 'web — customer-portal-2027', 'web — other']);
  });
  it('folders of one name in pieces: what their places share, and what tells them apart, however short they are', () => {
    const pieces = (...paths: string[]) => [...folderPieces(paths).values()];
    expect(pieces('/w/north/customer-portal', '/w/south/customer-portal', '/w/api')).toEqual([['customer-portal', '', 'north'], ['customer-portal', '', 'south'], ['api']]);
    expect(pieces('/w/customer-one/src', '/w/customer-two/src')).toEqual([['src', 'customer-', 'one'], ['src', 'customer-', 'two']]);
    expect(pieces('/w/release-2026-spring/api', '/w/release-2026-autumn/api', '/w/release-2027/api')).toEqual([['api', 'release-2026-', 'spring'], ['api', 'release-2026-', 'autumn'], ['api', 'release-', '2027']]);
    // One folder, by a link in its path: nothing tells them apart, and nothing is missing.
    expect(pieces('/var/tmp/web', '/private/var/tmp/web')).toEqual([['web', '', 'tmp'], ['web', '', 'tmp']]);
    expect(pieces('')).toEqual([['无项目']]);
  });
  it('deleted ones have a place of their own until they are gone', () => {
    const deleted = [{ id: 'z', title: 'old', project: '/w/shop', deleted: at(12, 20), until: at(12, 30) }];
    expect(said(historyOf(asked({ summaries: [one('a', at(12, 23, 8))], deleted })))).toEqual(['# 今天 12-23', 'a']);
    expect(said(historyOf(asked({ deleted, filter: 'deleted' })))).toEqual(['x z']);
    expect(historyOf(asked({ deleted, filter: 'failed' }))).toEqual([]);
  });
  it('of one project: its sessions, what waits in them and those deleted', () => {
    const all = asked({ summaries, waiting: [waits('a'), waits('b')], deleted: [{ id: 'z', title: 'old', project: '/w/shop', deleted: at(12, 20), until: at(12, 30) }] });
    expect(said(historyOf(within(all, '/w/api')))).toEqual(['# 昨天 12-22', 'b']);
    expect(within(all, '/w/api')).toMatchObject({ waiting: [{ session: 'b' }], deleted: [] });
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
    expect(said(rowsOf(nights, runsIn(nights), {}, false))).toEqual(['= nightly n1+n2+n3 >', 'a', 'w', 'o']);
  });
  it('those sccode learned in are one row as well, and are not among the scheduled ones', () => {
    const learnt = (id: string, day: number, more: Partial<SessionSummary> = {}): SessionSummary => night(id, day, { title: '自行学习', titleBy: 'learning', learning: true, ...more });
    const all = [...nights, learnt('l1', 23), learnt('l2', 22, bad)];
    expect(rows(historyOf(asked({ summaries: all })))).toContain('= 自行学习 l1+l2 >');
    expect(rows(historyOf(asked({ summaries: all, filter: 'schedule' })))).toEqual(['= nightly n1+n2+n3 >', 'w', 'o']);
    expect(rows(historyOf(asked({ summaries: all, filter: 'failed' })))).toEqual(['l2', 'n3']);
    expect(countsOf({ summaries: all, waiting: [], unread: new Set(), deleted: [] }).schedule).toBe(5);
    // Whatever the person calls it.
    const called = [...all, learnt('l3', 21, { title: '发布前检查', titleBy: 'person' })];
    expect(rows(historyOf(asked({ summaries: called, filter: 'schedule' })))).toEqual(['= nightly n1+n2+n3 >', 'w', 'o']);
  });
  it('one named by the person, pinned or archived stands by itself', () => {
    const own = [night('n1', 23), night('n2', 22, { titleBy: 'person' }), night('n3', 21, { pinned: at(12, 21) }), night('n4', 20, { archived: at(12, 21) }), night('n5', 19)];
    expect(said(historyOf(asked({ summaries: own })))).toEqual(['# 置顶', 'n3', '# 今天 12-23', '= nightly n1+n5 >', '# 昨天 12-22', 'n2']);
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
    const ended = (last: object): SessionSummary => night('x', 23, { last: { n: 1, by: 'schedule', state: 'done', at: at(12, 23), ...last } });
    expect([{ left: 'named' }, { left: 'written' }, { left: 'empty' }, { state: 'cut' }, { state: 'budget' }].map((last) => outcomeOf(ended(last), none))).toEqual(['只说了下一步，没有执行', '工具调用写成了文字，没有执行', '没有最终回复', '回复达到输出上限', '已达到上限']);
    expect(stateOf(ended({ left: 'named' }), none, new Set(['x']))).toEqual({ dot: 'unread', label: '只说了下一步，没有执行，未读', word: '未读' });
    expect(lineOf({ ...ended({ left: 'named' }), said: '我来看一下日志。' }, undefined, undefined)).toBe('只说了下一步，没有执行 · 我来看一下日志。');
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
    expect([its('bad')?.label, its('bad')?.word, its('done')?.label, its('done')?.word]).toEqual(['失败：no service', '失败', '已完成，未读', '未读']);
    expect(stateOf(one('x', at(12, 1)), new Map(), new Set())).toBeUndefined();
  });
  it('the line under its name: what it waits for, what it does now, how it ended, what the agent said last', () => {
    const waits2 = waitsOf([waits('key', { why: '请求运行 npm test' }), waits('key', { key: 'q2', why: 'npm publish' }), waits('goal', { kind: 'goal', why: 'the key is missing\nmore', turn: 3 }), waits('asks', { kind: 'answer', why: 'which?' })]);
    const line = (id: string, its?: Parameters<typeof lineOf>[2]): string => lineOf(states.find((summary) => summary.id === id) ?? one(id, at(12, 1)), waits2.get(id), its);
    expect([line('key'), line('goal'), line('asks')]).toEqual(['请求运行 npm test · 其余 1 项', '目标需要处理：the key is missing', '待回答：which?']);
    expect(waits2.get('goal')).toMatchObject({ dot: 'hold', turn: 3, more: 0 });
    expect([line('run'), line('run', { turn: { n: 1, since: at(12, 23) } } as never), line('bad'), line('lost'), line('done')]).toEqual(['运行中', '正在生成回复', '失败：no service', '已中断', '']);
    const said = { said: 'Prices are rounded.', last: { n: 1, by: 'person', state: 'done', at: at(12, 1) } } as const;
    expect(lineOf(one('x', at(12, 1), said), undefined, undefined)).toBe('Prices are rounded.');
    expect(lineOf(one('x', at(12, 1), { ...said, last: { ...said.last, state: 'stopped' } }), undefined, undefined)).toBe('已停止 · Prices are rounded.');
    expect(lineOf(one('x', at(12, 1), { from: { imported: 'another' } }), undefined, undefined)).toBe('来自 another');
  });
  it('narrows to those waiting, at work, not looked at, failed or scheduled, and counts each; the archived ones by themselves', () => {
    const unread = new Set(['done', 'gone']);
    const ids = (filter: HistoryAsked['filter']): string[] => rows(historyOf(asked({ summaries: states, waiting, unread, filter }))).map((row) => row.split(' ')[0]!);
    expect(ids('running')).toEqual(['run']);
    expect(ids('waiting')).toEqual(['key', 'goal']);
    expect(ids('failed')).toEqual(['bad', 'lost']);
    expect(ids('schedule')).toEqual(['lost', 'done']);
    expect(ids('unread')).toEqual(['done']);
    expect(ids('archived')).toEqual(['gone']);
    expect(countsOf({ summaries: states, waiting: [...waiting, waits('key', { key: 'q2' })], unread, deleted: [] })).toEqual({ all: 6, running: 1, waiting: 2, unread: 1, failed: 2, schedule: 2, archived: 1, deleted: 0 });
  });
});
