import { describe, expect, it } from 'vitest';

import type { MemberView, SessionSummary } from '@sccode/session/protocol';

import type { WaitingRow } from './benchrows.ts';
import { atNow, cardOf, inkOf, nudged, RESULT, rounded, scaleOf, shareOf, shownOf, SLIM_SESSION, stageOf, stoodOn, viewOf, wayOf, type StageNode } from './stagerows.ts';

const SINCE = '2026-12-26T10:00:00.000Z';
const summary = { id: 's', title: 'Tidy the parser', project: '/work/app', last: { n: 3, state: 'done', at: '2026-12-26T10:04:00.000Z' } } as unknown as SessionSummary;
const member = (name: string, more: Partial<MemberView> = {}): MemberView => ({ session: `s-${name}`, name, task: `Look at ${name}`, working: true, steps: 1, edited: [], lately: [], began: '2026-12-26T10:01:00.000Z', ...more }) as unknown as MemberView;
const step = (id: string, tool: string, args: Record<string, unknown>, ok?: boolean) => ({ id, tool, args, ...(ok === undefined ? {} : { ok }) });
const running = (more: object = {}) => ({ turn: { n: 4, since: SINCE }, ...more }) as never;
const key = (its: string | undefined, id = 'q1'): WaitingRow => ({ key: id, session: 's', kind: 'key', title: 'Tidy the parser', why: 'npm publish', card: { kind: 'key', questions: [{ question: id, member: its, text: 'run: npm publish' }] } }) as unknown as WaitingRow;

describe('which sessions stand on the stage', () => {
  const known = (): boolean => true;
  const going = (session: string, since?: string) => ({ session, since });
  it('opened: what goes on, the one that began first before the others', () => {
    expect(stoodOn([], [going('late', '2026-12-26T10:05:00.000Z'), going('wait'), going('early', SINCE)], known)).toEqual(['early', 'late', 'wait']);
  });
  it('each keeps its place: one that begins comes after them, one that has ended stays, one that is gone goes', () => {
    const had = ['a', 'b'];
    expect(stoodOn(had, [going('b', SINCE)], known)).toBe(had);
    expect(stoodOn(had, [going('0', '2020-01-01T00:00:00.000Z'), going('b', SINCE)], known)).toEqual(['a', 'b', '0']);
    expect(stoodOn(had, [], (id) => id !== 'a')).toEqual(['b']);
  });
  it('several are seen all at once, one alone as it is, none: the one that ended last', () => {
    const seen = (stood: readonly string[], more = {}) => viewOf({ into: undefined, stood, ended: ['old', 'older'], was: undefined, held: false, known, ...more });
    expect(seen(['a', 'b'])).toBe('all');
    expect(seen(['a'])).toEqual({ session: 'a' });
    expect(seen([])).toEqual({ session: 'old' });
    expect(seen([], { ended: [] })).toBeUndefined();
    expect(seen(['a', 'b'], { into: 'b' })).toEqual({ session: 'b' });
  });
  it('another that begins does not take the place of what somebody is in; it does once they have left', () => {
    const was = { session: 'a' };
    expect(viewOf({ into: undefined, stood: ['a', 'b'], ended: [], was, held: true, known })).toBe(was);
    expect(viewOf({ into: undefined, stood: ['a', 'b'], ended: [], was, held: false, known })).toBe('all');
    expect(viewOf({ into: undefined, stood: ['b'], ended: [], was, held: true, known: (id) => id !== 'a' })).toEqual({ session: 'b' });
  });
});

describe('a session among all of them', () => {
  const card = (doing: object | undefined, more: object = {}) => cardOf({ session: 's', summary, doing: doing as never, live: (doing as { turn?: object } | undefined)?.turn !== undefined, rows: [], ...more });
  const turn = { turn: { n: 4, by: 'person', since: SINCE } };
  it('its latest steps in their order, its list as far as it is, the tokens of the turn', () => {
    const its = card({ ...turn, lately: [step('1', 'read', { path: '/work/app/a.ts' }, true), step('2', 'shell', { command: 'npm test' })], todo: { done: 3, all: 8 }, used: { read: 10, cached: 80, written: 10 } });
    expect([its.state, its.where, its.steps.map((one) => one.call.id), its.fact, its.share, its.tokens, its.stops, its.since]).toEqual(['running', 'app', ['1', '2'], '待办 3/8', 0.375, 100, true, SINCE]);
    expect(its.sign.trim()).toBe('2');
  });
  it('a goal: its rounds, all it has used, and the time before this round', () => {
    const goal = { text: 'Cover it', state: 'active', budget: { turns: 40 }, used: { turns: 14, minutes: 372, tokens: 1_276_000 }, worked: 22_000 };
    const its = card({ ...turn, goal, used: { read: 1, cached: 0, written: 0 } });
    expect([its.fact, its.share, its.tokens, its.before]).toEqual(['目标 · 14/40 轮', 0.35, 1_276_000, 22_000]);
  });
  it('a command left running, with no turn: what it is and since when, no tokens, nothing to stop here', () => {
    const its = card({ jobs: 1, behind: { command: 'node sync.mjs --watch', began: SINCE } });
    expect([its.state, its.dot, its.slim, its.fact, its.tokens, its.since, its.stops]).toEqual(['later', 'running', false, '后台命令', 0, SINCE, false]);
    expect(its.steps[0]!.call.args).toEqual({ command: 'node sync.mjs --watch' });
  });
  it('members: what each is at, under its name; a scheduled task is said to be one; more than one question are counted', () => {
    const crew = [member('Ada', { lately: [step('m1', 'edit', { path: 'b.ts' })] as never }), member('Bo', { working: false })];
    const its = card({ ...turn, members: { working: 1, all: 2 } }, { crew });
    expect([its.steps.map((one) => [one.who, one.call.id]), its.fact]).toEqual([[['Ada', 'm1']], '2 个成员']);
    expect(card({ turn: { ...turn.turn, by: 'schedule' } }).fact).toBe('定时任务');
    const asks = card(turn, { rows: [key(undefined), key('Ada', 'q2')] });
    expect([asks.state, asks.ask?.key, asks.fact]).toEqual(['waiting', 'q1', '另有 1 项待处理']);
  });
  it('waiting with nothing under way: when it came to that, and no time that goes on', () => {
    const last = { at: '2026-12-26T10:04:00.000Z', state: 'done' };
    const its = cardOf({ session: 's', summary: { ...summary, last } as never, doing: undefined, live: false, rows: [key(undefined)] });
    expect([its.state, its.since, its.at, its.stops]).toEqual(['waiting', undefined, last.at, false]);
  });
  it('there is a stop only where it ends something', () => {
    const goal = { text: '把构建告警清零', state: 'active', budget: { turns: 40 }, used: { turns: 2, minutes: 3, tokens: 900 }, worked: 120 };
    const jobs = { jobs: 1, behind: { command: 'pnpm dev', began: SINCE } };
    expect([card(running()).stops, card({ goal }).stops, card({ ...jobs, resumeAt: SINCE }).stops, card(jobs).stops]).toEqual([true, true, true, false]);
    expect(cardOf({ session: 's', summary, doing: undefined, live: false, rows: [key(undefined)] }).stops).toBe(false);
  });
  it('over: what it came to', () => {
    const went = { turn: { n: 3, since: SINCE }, over: '2026-12-26T10:04:00.000Z', state: 'done', used: { read: 1, cached: 2, written: 3 }, said: 'All 412 pass.', files: { count: 9, added: 1, removed: 1, first: [] } } as never;
    const its = card(undefined, { went });
    expect([its.slim, its.dot, its.said, its.files, its.tokens, its.over]).toEqual([true, 'ok', 'All 412 pass.', 9, 6, '2026-12-26T10:04:00.000Z']);
  });
});

describe('between two turns', () => {
  const last = running({ goal: { text: 'Cover it' } });
  it('a turn runs, or none: as the host says', () => {
    expect(atNow({ now: last, last: undefined, ending: false })).toEqual({ doing: last, live: true });
    expect(atNow({ now: undefined, last, ending: false })).toEqual({ doing: undefined, live: false });
    const jobs = { jobs: 1 } as never;
    expect(atNow({ now: jobs, last, ending: false })).toEqual({ doing: jobs, live: false });
  });
  it('while one closes, and from one of a goal to the next, what it did last stands; one that begins is under way with nothing done yet', () => {
    const between = { between: true } as never;
    const had = running();
    expect(atNow({ now: between, last: had, ending: true })).toEqual({ doing: had, live: true });
    expect(atNow({ now: between, last, ending: false })).toEqual({ doing: last, live: true });
    expect(atNow({ now: between, last: had, ending: false })).toEqual({ doing: between, live: true });
    const stage = stageOf({ summary, doing: between, live: true, rows: [] });
    expect([stage.state, stage.nodes, stage.stops]).toEqual(['running', [], true]);
  });
});

describe('the cards', () => {
  it('alone: one for each thing it reached for, the open step under way', () => {
    const did = { files: { counts: { read: 12, edit: 1 }, lately: [step('1', 'read', { path: 'a.ts' }, true)] }, commands: { counts: { run: 1 }, lately: [step('2', 'run', { command: 'npm test' })] } };
    const stage = stageOf({ summary, doing: running({ did, used: { read: 100, cached: 800, written: 50 } }), live: true, rows: [] });
    expect(stage.nodes.map((one) => [one.key, one.busy, one.slim])).toEqual([['files', false, false], ['commands', true, false]]);
    expect(stage.nodes[0]!.counts).toBe('读取 12 · 修改 1');
    expect(stage.nodes[1]!.steps[0]!.result).toBeUndefined();
    expect(stage.own).toBeUndefined();
    expect([stage.total, stage.parts.map((one) => one.key)]).toEqual([950, ['cached', 'read', 'written']]);
  });
  it('a question about the step under way stands in its card, any other in a card of its own', () => {
    const did = { commands: { counts: { run: 1 }, lately: [step('2', 'run', { command: 'npm publish' })] } };
    const its = stageOf({ summary, doing: running({ did }), live: true, rows: [key(undefined)] });
    expect(its.nodes.map((one) => [one.kind, one.ask?.key])).toEqual([['commands', 'q1']]);
    expect([its.state, its.dot]).toEqual(['waiting', 'waiting']);
    const other = stageOf({ summary, doing: running({ did }), live: true, rows: [{ ...key(undefined), kind: 'answer', card: { kind: 'answer', questions: [{ question: 'q2', text: 'Which one?' }] } } as unknown as WaitingRow] });
    expect(other.nodes.map((one) => one.kind)).toEqual(['ask', 'commands']);
  });
  it('several steps at once: under way while any of them is; a question stands in the card of its own kind, not in the first at work', () => {
    const asks = (text: string): WaitingRow => ({ ...key(undefined), card: { kind: 'key', questions: [{ question: 'q1', text }] } }) as unknown as WaitingRow;
    const did = { files: { counts: { read: 1 }, lately: [step('1', 'read', { path: 'a.ts' })] }, commands: { counts: { run: 2 }, lately: [step('2', 'shell', { command: 'sleep 60' }), step('3', 'shell', { command: 'ls' }, true)] } };
    const at = (text: string) => stageOf({ summary, doing: running({ did }), live: true, rows: [asks(text)] }).nodes.map((one) => [one.key === 'q1' ? 'own' : one.key, one.busy, one.ask !== undefined]);
    expect(at('run: npm publish')).toEqual([['files', true, false], ['commands', true, true]]);
    expect(at('write outside the project: /etc/hosts')).toEqual([['files', true, true], ['commands', true, false]]);
    expect(at('act on a page: click "Buy"')).toEqual([['own', false, true], ['files', true, false], ['commands', true, false]]);
  });
  it('members of this turn, those of an earlier one left out; what one asks stands in its card', () => {
    const crew = [member('Ada'), member('Bo', { working: false }), member('Cy', { working: false, began: '2026-12-26T09:00:00.000Z' })];
    const doing = running({ used: { read: 100, cached: 0, written: 10 }, members: { working: 1, all: 3, used: { 's-Ada': 40, 's-Bo': 60, 's-Cy': 999 } } });
    const stage = stageOf({ summary, doing, live: true, crew, rows: [key('Ada')] });
    expect(stage.nodes.map((one) => [one.key, one.slim, one.tokens, one.ask?.key])).toEqual([['s-Ada', false, 40, 'q1'], ['s-Bo', true, 60, undefined]]);
    expect([stage.own, stage.total]).toEqual([110, 210]);
  });
  it('once all members are done and it works on alone, its own cards stand beside theirs', () => {
    const doing = running({ did: { files: { counts: { read: 1 }, lately: [step('9', 'read', { path: 'a.ts' })] } } });
    expect(stageOf({ summary, doing, live: true, crew: [member('Ada', { working: false })], rows: [] }).nodes.map((one) => one.key)).toEqual(['s-Ada', 'files']);
  });
  it('over: what each came to, narrow, and how the turn went', () => {
    const went = { turn: { n: 3, since: SINCE }, over: '2026-12-26T10:04:00.000Z', state: 'done', did: { files: { counts: { edit: 2 }, lately: [] } }, used: { read: 1, cached: 2, written: 3 }, budget: { tokens: 100, spent: 40 } } as never;
    const stage = stageOf({ summary, live: false, went, rows: [] });
    expect(stage.nodes.map((one) => one.slim)).toEqual([true]);
    expect([stage.state, stage.dot, stage.over, stage.left, stage.total]).toEqual(['over', 'ok', '2026-12-26T10:04:00.000Z', 60, 6]);
    expect(stage.went).toBe(went);
  });
  it('those over are left out first when there are more than fit', () => {
    const nodes = Array.from({ length: 15 }, (_, n) => ({ key: String(n), slim: n < 5 }) as StageNode);
    const { shown, more } = shownOf(nodes);
    expect([shown.length, more, shown[0]!.key]).toEqual([12, 3, '3']);
  });
});

describe('how they stand', () => {
  const cards = (full: number, slim = 0) => [...Array.from({ length: full }, () => ({ slim: false })), ...Array.from({ length: slim }, () => ({ slim: true }))];
  it('side by side while each has its room', () => {
    const shares = (full: number, slim = 0): number[] => cards(full, slim).map((one) => shareOf(one));
    expect(wayOf(1200, shares(4))).toBe('across');
    expect(wayOf(1200, shares(6))).toBe('down');
    expect(wayOf(1200, [...shares(0, 4), RESULT])).toBe('across');
    expect(wayOf(560, shares(3))).toBe('down');
    expect(wayOf(360, [])).toBe('down');
    // What is asked for leave has more room, and takes it from the others; a session that is over needs its title.
    expect([shareOf({ slim: false, ask: key(undefined) }), shareOf({ slim: true }, SLIM_SESSION)]).toEqual([1.5, 0.7]);
    expect(wayOf(920, [1, 1.5, 1, 1])).toBe('down');
  });
  it('the bar ends at the tokens used, or past the end of the budget', () => {
    expect(scaleOf(0, undefined)).toEqual({ max: 1 });
    expect(scaleOf(500, undefined)).toEqual({ max: 500 });
    const { max, mark } = scaleOf(500, 1500);
    expect(mark).toBe(2000);
    expect(max).toBeGreaterThan(2000);
    expect(scaleOf(500, 0).max).toBeGreaterThan(500);
  });
  it('a key moves the end of the budget at every size, up and down', () => {
    for (const [left, used] of [[1_000_000, 0], [1_500_000, 200_000], [2_000_000, 100_000], [200_000, 8000], [99, 10], [1_234_567, 5]] as const) {
      const max = scaleOf(used, left).max;
      expect([nudged(left, 1, max) > left, nudged(left, -1, max) < left], String(left)).toEqual([true, true]);
    }
    expect(nudged(0, -1, 1000)).toBe(0);
  });
  it('what a hand sets has two figures', () => {
    expect([rounded(57_312), rounded(1_249_000), rounded(87.4), rounded(-3)]).toEqual([57_000, 1_200_000, 87, 0]);
  });
  it('each part of the bar is fainter than the one before', () => {
    const inks = [0, 1, 2, 3, 4, 5].map((at) => inkOf(at, 6));
    expect(inks).toEqual([...inks].sort((a, b) => b - a));
    expect(new Set(inks).size).toBe(6);
    expect(inks.at(-1)).toBeGreaterThanOrEqual(24);
  });
});
