/** The workbench's rows: what waits for the person, what is at work, what happened while they were away. */

import { describe, expect, it } from 'vitest';

import type { SessionSummary } from '@sccode/session/protocol';

import { apart, atWork, awayRows, endedRows, glance, hold, hoursLate, lookedBack, owedAfter, projectRows, seenTo, stopsWords, waitingRows, type AwayRow, type Doings, type Look } from './benchrows.ts';
import type { Question } from './store.ts';

const summary = (id: string, more: Partial<SessionSummary> = {}): SessionSummary => ({ id, project: '/w/shop', title: `the ${id}`, updated: '2026-12-23T01:00:00.000Z', running: false, turn: 1, ...more });
const refusal = (turn: number, command: string) => ({ turn, call: `c${String(turn)}.1`, tool: 'shell', args: { command }, why: `reaches beyond this computer: ${command}` });
const away = (id: string, more: object = {}) => ({ ...summary(id), turns: [{ n: 2, by: 'schedule', state: 'done', started: '2026-12-22T19:00:00.000Z', ended: '2026-12-22T19:04:00.000Z', changed: 0 }], refused: [], running: false, ...more });

describe('what waits for the person', () => {
  it('keys and questions now, each its own row, a member by its name; then what was refused; then a goal that needs them', () => {
    const questions: Question[] = [
      { question: 1, session: 'a', kind: 'key', text: 'run: pnpm add left-pad' },
      { question: 2, session: 'b', kind: 'answer', text: '发布说明是否包含内部改动？\n细节……' },
      { question: 3, session: 'a', kind: 'key', text: 'run: ls', member: 'api' },
    ];
    const rows = waitingRows({
      questions,
      summaries: [summary('a'), summary('b'), summary('c'), summary('g', { goal: { text: 'all green', state: 'blocked', why: 'which branch?' } }), summary('old', { goal: { text: 'x', state: 'blocked', why: 'y' }, archived: '2026-12-01' })],
      owed: owedAfter([], [away('c', { refused: [refusal(2, 'git push'), refusal(3, 'npm publish')] })], {}),
    });
    // What can be answered where it stands has its card along; what is over has none.
    expect(rows.map((row) => row.card !== undefined)).toEqual([true, true, true, false, false]);
    expect(rows.map((row) => [row.key, row.kind, row.session, row.turn, row.why])).toEqual([
      ['q1', 'key', 'a', undefined, '请求运行 pnpm add left-pad'],
      ['q2', 'answer', 'b', undefined, '发布说明是否包含内部改动？'],
      ['q3', 'key', 'a', undefined, '成员 api · 请求运行 ls'],
      ['r:c', 'refused', 'c', 2, '2 项操作未获批准：git push'],
      ['g:g', 'goal', 'g', 1, 'which branch?'],
    ]);
  });
  it('a command of several lines asked for is told by the one that does something; one of one line whole, with the folder it goes to', () => {
    const questions = ['run: set -eu\ncd app\nrm -rf out', 'reaches beyond this computer: # Up it goes\ngit push', 'run: cd app && rm -rf out', 'write: /p/# notes\n.md'].map((text, n): Question => ({ question: n + 1, session: String(n), kind: 'key', text }));
    expect(waitingRows({ questions, summaries: [], owed: [] }).map((row) => row.why)).toEqual(['请求运行 rm -rf out', '请求运行 git push', '请求运行 cd app && rm -rf out', '请求写入 /p/# notes']);
  });
  it('the questions of one step are one row, those of a member another', () => {
    const questions: Question[] = [
      { question: 1, session: 'a', kind: 'answer', text: '保存在哪里？' },
      { question: 2, session: 'a', kind: 'answer', text: '用什么名称？' },
      { question: 3, session: 'a', kind: 'answer', text: '哪个版本？', member: 'api' },
    ];
    expect(waitingRows({ questions, summaries: [summary('a')], owed: [] }).map((row) => [row.key, row.why])).toEqual([['q1', '2 个问题：保存在哪里？'], ['q3', '成员 api · 哪个版本？']]);
  });
  it('what was refused goes on waiting through later reports and an emptied one, until the person has been there', () => {
    const first = owedAfter([], [away('c', { refused: [refusal(2, 'git push')] })], {});
    // Another time away: another session was refused something, this one nothing more. Then a report with nothing in it.
    const later = owedAfter(first, [away('d', { refused: [refusal(1, 'npm publish')] }), away('c')], {});
    expect(owedAfter(later, [], {})).toEqual(later);
    const said = (owed: typeof later): unknown => waitingRows({ questions: [], summaries: [summary('c'), summary('d')], owed }).map((row) => [row.session, row.turn, row.why]);
    expect(said(later)).toEqual([['c', 2, '1 项操作未获批准：git push'], ['d', 1, '1 项操作未获批准：npm publish']]);
    // The same time looked at again: the same step is one step, and a new one is added to it.
    expect(said(owedAfter(first, [away('c', { refused: [refusal(2, 'git push'), refusal(3, 'npm publish')] })], {}))).toEqual([['c', 2, '2 项操作未获批准：git push']]);
    // Seen up to its second turn: only what came after is owed.
    expect(owedAfter([], [away('c', { refused: [refusal(2, 'git push')] })], { c: 2 })).toEqual([]);
    expect(said(owedAfter([], [away('c', { refused: [refusal(2, 'git push'), refusal(3, 'npm publish')] })], { c: 2 }))).toEqual([['c', 3, '1 项操作未获批准：npm publish']]);
  });
  it('a goal no step was taken for is among them, with why it stopped; one the person paused is not', () => {
    const paused = (why: string) => ({ goal: { text: 'all green', state: 'paused' as const, why } });
    const summaries = [summary('a', paused('three turns in a row took no step, now waiting for the person')), summary('b', paused('the person stopped it'))];
    expect(waitingRows({ questions: [], summaries, owed: [] }).map((row) => [row.key, row.why])).toEqual([['g:a', '连续 3 轮没有执行任何步骤，等待处理']]);
  });
  it('one deleted or archived is no longer waited for', () => {
    const owed = owedAfter([], [away('c', { refused: [refusal(2, 'git push')] }), away('d', { refused: [refusal(2, 'git push')] })], {});
    expect(waitingRows({ questions: [], summaries: [summary('d', { archived: '2026-12-23' })], owed })).toEqual([]);
  });
});

describe('what is at work', () => {
  it('its goal, list, step, members and commands in one line, in that order', () => {
    const rows = atWork(
      { a: { turn: { n: 3, by: 'app', since: '2026-12-23T01:00:00.000Z' }, step: { tool: 'shell', args: { command: 'pnpm build' } }, todo: { done: 2, all: 5, now: '补测试' }, goal: { text: 'g', state: 'active', budget: { turns: 10 }, used: { turns: 3, minutes: 1, tokens: 9 }, worked: 60 }, members: { working: 2, all: 3 }, jobs: 1 }, b: { turn: { n: 1, by: 'person', since: '2026-12-23T00:59:00.000Z' } }, c: { jobs: 2 } },
      [summary('a'), summary('b'), summary('c')],
    );
    expect(rows.map((row) => [row.session, row.since, row.facts, row.where])).toEqual([
      ['b', '2026-12-23T00:59:00.000Z', ['正在生成回复'], 'shop'],
      ['a', '2026-12-23T01:00:00.000Z', ['目标 · 3/10 轮', '待办 2/5', '构建 pnpm build', '2 个成员运行中', '1 条后台命令'], 'shop'],
      ['c', undefined, ['2 条后台命令'], 'shop'],
    ]);
  });
  it('one held on its own question is among what waits; one whose member asks goes on', () => {
    const doing = { a: { turn: { n: 1, by: 'person' as const, since: 'x' } }, b: { turn: { n: 1, by: 'person' as const, since: 'x' } } };
    const questions: Question[] = [{ question: 1, session: 'a', kind: 'key', text: 'run: ls' }, { question: 2, session: 'b', kind: 'key', text: 'run: ls', member: 'api' }];
    expect(atWork(doing, [summary('a'), summary('b')], questions).map((row) => row.session)).toEqual(['b']);
  });
  it('a session running now is not among what happened while away: it is at work', () => {
    const entries = [away('a'), away('b'), away('c', { turns: [{ n: 3, by: 'person', state: 'running', started: '2026-12-22T19:00:00.000Z', changed: 0 }] })];
    expect(awayRows(entries as never, [], [summary('a', { running: true }), summary('b')]).map((row) => row.session)).toEqual(['b']);
  });
  it('a goal with no limit says how many turns it has had, and has no share of anything', () => {
    const [row] = atWork({ a: { turn: { n: 3, by: 'app', since: 'x' }, goal: { text: 'g', state: 'active', budget: {}, used: { turns: 3, minutes: 1, tokens: 9 }, worked: 60 } } }, [summary('a')]);
    expect(row!.facts).toEqual(['目标 · 3 轮', '正在生成回复']);
    expect(row).not.toHaveProperty('share');
  });
  it('a goal waiting for the model service says until when', () => {
    const [row] = atWork({ a: { goal: { text: 'g', state: 'paused', budget: { turns: 10 }, used: { turns: 3, minutes: 1, tokens: 9 }, worked: 60, resumeAt: new Date(2026, 11, 23, 14, 35).toISOString() } } }, [summary('a')]);
    expect(row!.facts).toEqual(['目标 · 3/10 轮', '等待模型服务，14:35 重试']);
    expect(row!.waits).toBe(true);
  });
  it('a turn set to go on by itself says when', () => {
    const [row] = atWork({ a: { resumeAt: new Date(2026, 11, 23, 14, 35).toISOString() } }, [summary('a')]);
    expect(row).toMatchObject({ facts: ['将于 14:35 自动继续'], where: 'shop', waits: true });
  });
});

describe('while the person was away', () => {
  it('each session that moved: who began it, how it ended, what it changed, what was refused; and what did not run', () => {
    const rows = awayRows(
      [
        away('night', { turns: [{ n: 1, by: 'schedule', state: 'done', started: 'x', ended: '2026-12-22T19:04:00.000Z', changed: 2 }, { n: 2, by: 'app', state: 'done', started: 'x', ended: '2026-12-22T19:06:00.000Z', changed: 1 }] }),
        away('docs', { turns: [{ n: 1, by: 'schedule', state: 'failed', started: 'x', ended: '2026-12-22T22:00:00.000Z', error: '仓库拒绝访问（403）', changed: 0 }], refused: [refusal(1, 'git push')] }),
        away('goal', { goal: { text: 'g', state: 'out' }, turns: [{ n: 4, by: 'app', state: 'done', started: 'x', ended: '2026-12-22T21:00:00.000Z', changed: 0 }] }),
        away('learnt', { titleBy: 'learning', learning: true, turns: [{ n: 1, by: 'schedule', state: 'done', started: 'x', ended: '2026-12-22T18:00:00.000Z', changed: 0 }] }),
        away('renamed', { titleBy: 'person', learning: true, turns: [{ n: 1, by: 'schedule', state: 'done', started: 'x', ended: '2026-12-22T17:00:00.000Z', changed: 0 }] }),
        away('none', { turns: [] }),
      ],
      [{ schedule: 's-1', task: '周报草稿', project: '/w/shop', at: '2026-12-22T20:00:00.000Z', noted: '2026-12-23T10:40:00.000Z', why: 'sccode was not running then', times: 2 }],
    );
    expect(rows.map((row) => [row.key, row.dot, row.turn, row.at, row.why])).toEqual([
      ['docs', 'bad', 1, '2026-12-22T22:00:00.000Z', '定时 · 失败：仓库拒绝访问（403），1 项操作未获批准'],
      ['goal', 'unread', 4, '2026-12-22T21:00:00.000Z', '目标 · 已达到上限'],
      ['s-1', 'missed', undefined, '2026-12-22T20:00:00.000Z', '定时 · 错过 2 次：sccode 未运行，已超过 14 小时'],
      ['night', 'ok', 2, '2026-12-22T19:06:00.000Z', '定时 · 已完成，修改 3 个文件'],
      // Its title says what it is.
      ['learnt', 'ok', 1, '2026-12-22T18:00:00.000Z', '已完成'],
      ['renamed', 'ok', 1, '2026-12-22T17:00:00.000Z', '自行学习 · 已完成'],
    ]);
  });
});

describe('how late a time was that did not run', () => {
  it('whole hours between when it was due and when that was noted; nothing where either is not said', () => {
    expect(hoursLate('2026-12-22T20:00:00.000Z', '2026-12-23T10:40:00.000Z')).toBe(14);
    expect(hoursLate('2026-12-22T20:00:00.000Z', '2026-12-22T20:40:00.000Z')).toBeUndefined();
    expect([hoursLate(undefined, '2026-12-22T20:00:00.000Z'), hoursLate('2026-12-22T20:00:00.000Z', undefined)]).toEqual([undefined, undefined]);
    // A service of earlier code does not say when it was noted: the reason stands without the hours.
    expect(awayRows([], [{ schedule: 's-1', task: 'a', project: '/w', at: '2026-12-22T20:00:00.000Z', why: 'sccode was not running then', times: 1 }]).map((row) => row.why)).toEqual(['定时 · 错过：sccode 未运行']);
  });
});

describe('a turn that ended with something left undone', () => {
  const last = { n: 1, by: 'person', state: 'done', left: 'named', started: 'x', ended: '2026-12-22T19:04:00.000Z', at: '2026-12-22T19:04:00.000Z', changed: 0 } as const;
  it('is not told as done, while the person was away or after; a goal is told by how it stands', () => {
    const told = (turn: object): unknown => awayRows([away('a', { turns: [{ ...last, ...turn } as never] })], []).map((row) => [row.dot, row.why]);
    expect([told({}), told({ left: undefined, state: 'cut' })]).toEqual([[['unread', '只说了下一步，没有执行']], [['unread', '回复达到输出上限']]]);
    expect(awayRows([away('a', { goal: { text: 'g', state: 'done' }, turns: [{ ...last, by: 'app' }] })], []).map((row) => [row.dot, row.why])).toEqual([['ok', '目标 · 已完成']]);
    expect(endedRows([], [{ id: 'a', project: '/p', title: 'a', updated: last.at, running: false, turn: 1, last }], new Set(['a']), {}).map((row) => [row.dot, row.why])).toEqual([['unread', '只说了下一步，没有执行']]);
  });
});

describe('a look back', () => {
  const turn = (n: number, changed = 0) => ({ n, by: 'person', state: 'done', started: 'x', ended: 'y', changed });
  const look = (since: string, report: object[], missed: Look['missed'] = []): Look => ({ since, report: report as never, missed });
  const late = (schedule: string, at: string, times = 1) => ({ schedule, task: schedule, project: '/w/shop', at, noted: at, why: 'sccode was not running then', times });

  it('leaves out what the person has seen to its end, and counts only the turns they have not', () => {
    const { report } = lookedBack(undefined, look('10', [away('watched', { turns: [turn(3)] }), away('went on', { turns: [turn(2, 5), turn(3, 1)] }), away('new', { turns: [turn(1)] })]), { watched: 3, 'went on': 2 });
    expect(report.map((entry) => [entry.id, entry.turns.map((one) => one.n)])).toEqual([['went on', [3]], ['new', [1]]]);
  });
  it('a short absence does not take the place of what is still to be read from a longer one', () => {
    const night = look('01', [away('docs', { turns: [turn(1)] }), away('read', { turns: [turn(4)] }), away('both', { turns: [turn(1)] })], [late('weekly', '02'), late('nightly', '03', 2)]);
    const both = lookedBack(night, look('10', [away('both', { turns: [turn(2)] })], [late('nightly', '11')]), { read: 4 });
    expect(both.report.map((entry) => entry.id)).toEqual(['both', 'docs']);
    expect(both.missed.map((one) => [one.schedule, one.at, one.times])).toEqual([['nightly', '11', 3], ['weekly', '02', 1]]);
    expect(both.since).toBe('01');
  });
  it('is only of the last absence once all before it is read', () => {
    expect(lookedBack(look('01', [away('docs', { turns: [turn(1)] })]), look('10', [away('api', { turns: [turn(1)] })]), { docs: 1 }).since).toBe('10');
  });
  it('a turn still running when the person leaves has not been seen to its end', () => {
    expect(seenTo(summary('a', { last: { n: 4, by: 'person', state: 'running', at: 'x' } }))).toBe(3);
    expect(seenTo(summary('a', { last: { n: 4, by: 'person', state: 'done', at: 'x' } }))).toBe(4);
    expect(seenTo(summary('a'))).toBe(0);
  });
});

describe('what ended lately', () => {
  const now = new Date('2026-12-23T12:00:00');
  const ended = (id: string, at: string, more: object = {}): SessionSummary => summary(id, { last: { n: 1, state: 'done', at: new Date(at).toISOString(), ...more } as NonNullable<SessionSummary['last']> });
  it('what happened while away, those of today and those not looked at since; the latest first, each once', () => {
    const [night] = awayRows([away('night')], []);
    const rows = endedRows(
      [night!],
      [ended('night', '2026-12-23T03:00:00'), ended('early', '2026-12-23T08:00:00'), ended('late', '2026-12-23T11:00:00', { state: 'failed', error: 'no reply\nmore' }), ended('old', '2026-12-20T09:00:00'), ended('unseen', '2026-12-21T09:00:00'), summary('fresh'), summary('goes', { running: true, last: { n: 1, state: 'done', at: now.toISOString() } as NonNullable<SessionSummary['last']> }), { ...ended('put-away', '2026-12-23T09:00:00'), archived: '2026-12-23' }],
      new Set(['unseen', 'late']),
      {},
      now,
    );
    expect(rows.map((row) => row.key)).toEqual(['late', 'early', 'night', 'unseen']);
    expect(rows.map((row) => row.fresh ?? false)).toEqual([true, false, true, true]);
    expect(rows[0]).toMatchObject({ dot: 'bad', why: '失败：no reply' });
  });
  it('one the person has been to since is not new any more', () => {
    const rows = endedRows(awayRows([away('night')], []), [], new Set(), { night: 2 }, now);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.fresh).toBeUndefined();
  });
});

describe('the projects', () => {
  it('each with its latest sessions that stand nowhere else, and how many it has in all; one without any is there too', () => {
    const its = ['a', 'b', 'c', 'd'].map((id) => summary(id));
    const rows = projectRows(['/w/shop', '/w/new'], [...its, summary('elsewhere', { project: '/w/other' }), summary('gone', { archived: '2026-12-01' })], new Set(['a']), 2);
    expect(rows.map((row) => [row.key, row.sessions.map((one) => one.id), row.all])).toEqual([['/w/shop', ['b', 'c'], 4], ['/w/new', [], 0]]);
  });
});

describe('a glance at a long night', () => {
  const one = (key: string, dot: AwayRow['dot']): AwayRow => ({ key, dot, title: key, why: '', at: '' });
  it('what failed or did not run has its place among the few shown, and none changes places', () => {
    const rows = [one('a', 'ok'), one('b', 'ok'), one('c', 'unread'), one('d', 'ok'), one('e', 'bad'), one('f', 'missed')];
    expect(glance(rows, 4).map((row) => row.key)).toEqual(['a', 'b', 'e', 'f']);
    expect(glance(rows, 6)).toEqual(rows);
    expect(glance([...rows, one('g', 'bad')], 2).map((row) => row.key)).toEqual(['e', 'f']);
  });
});

describe('one session, one place', () => {
  const row = (key: string, session?: string) => ({ key, ...(session === undefined ? {} : { session }) });
  it('waiting before at work, at work before away, away before the latest; a time that passed without a run is of no session', () => {
    const waiting = [row('q1', 'a')];
    const work = apart([row('a', 'a'), row('b', 'b')], waiting);
    expect(work).toEqual([row('b', 'b')]);
    const away = apart([row('a', 'a'), row('c', 'c'), row('s-1')], waiting, work);
    expect(away).toEqual([row('c', 'c'), row('s-1')]);
    expect(apart([row('a', 'a'), row('b', 'b'), row('c', 'c'), row('d', 'd')], waiting, work, away)).toEqual([row('d', 'd')]);
  });
  it('with nothing to leave out they are the same rows, so nothing is drawn again', () => {
    const rows = [row('b', 'b')];
    expect(apart(rows, [row('q1', 'a')])).toBe(rows);
  });
});

describe('rows held still under the pointer', () => {
  const row = (key: string, said = key) => ({ key, said });
  it('keep their places and stay when they are gone; new ones come after; let go, they are as they should be', () => {
    const before = [row('a'), row('b'), row('c')];
    expect(hold(before, [row('d'), row('c', 'c!'), row('a')], true)).toEqual([row('a'), row('b'), row('c', 'c!'), row('d')]);
    expect(hold(before, [row('d'), row('a')], false)).toEqual([row('d'), row('a')]);
  });
});

describe('what stops when sessions are deleted', () => {
  const doing = (all: Record<string, object>): Doings => all as unknown as Doings;
  it('nothing goes on in them: nothing is said', () => {
    expect(stopsWords([{ id: 'a' }], doing({}))).toBeUndefined();
  });
  it('one: its turn, its members, its background commands; several: added up', () => {
    expect(stopsWords([{ id: 'a' }], doing({ a: { turn: {}, members: { working: 2 }, jobs: 1 }, b: { jobs: 9 } }))).toBe('当前一轮、2 个成员、1 条后台命令');
    expect(stopsWords([{ id: 'a' }, { id: 'b' }, { id: 'c' }], doing({ a: { turn: {}, jobs: 1 }, b: { turn: {}, goal: {}, jobs: 2 } }))).toBe('2 轮正在运行、1 个目标、3 条后台命令');
  });
});
