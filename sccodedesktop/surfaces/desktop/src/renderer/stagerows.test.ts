import { describe, expect, it } from 'vitest';

import type { MemberView, SessionSummary } from '@sccode/session/protocol';

import type { WaitingRow } from './benchrows.ts';
import { branchOf, dotOf, wordOf } from './crewview.ts';
import { atNow, cardOf, headOf, inkOf, nudged, openNow, openOf, restsOn, RESULT, rounded, scaleOf, shareOf, shownOf, stageOf, STAYS_MS, stoodOn, toldNext, viewOf, wayOf, type Head, type StageNode, type Told } from './stagerows.ts';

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
  it('all of them are seen, one alone too; one that is looked into, that one', () => {
    const seen = (stood: readonly string[], into?: string) => viewOf({ into, stood, known: (id) => id !== 'gone' });
    expect([seen(['a', 'b']), seen(['a']), seen([])]).toEqual(['all', 'all', undefined]);
    expect([seen(['a', 'b'], 'b'), seen([], 'old'), seen(['a'], 'gone')]).toEqual([{ session: 'b' }, { session: 'old' }, 'all']);
  });
  it('none goes on: what ended last, in one stretch of work, five of them at most', () => {
    const ended = (session: string, at: string) => ({ session, at: `2026-12-26T${at}:00.000Z` });
    expect(restsOn([])).toEqual([]);
    expect(restsOn([ended('morning', '08:00'), ended('b', '16:10'), ended('a', '18:00'), ended('edge', '16:00'), ended('before', '15:59')])).toEqual(['a', 'b', 'edge']);
    expect(restsOn(['1', '2', '3', '4', '5', '6'].map((n) => ended(n, `10:0${n}`)))).toEqual(['6', '5', '4', '3', '2']);
  });
});

describe('which line is open', () => {
  const of = (session: string, more: object = {}) => cardOf({ session, summary: { ...summary, id: session } as SessionSummary, doing: { turn: { n: 4, by: 'person', since: SINCE } } as never, live: true, rows: [], ...more });
  const over = (session: string, at: string) => cardOf({ session, summary: { ...summary, id: session, last: { n: 1, state: 'done', at } } as unknown as SessionSummary, doing: undefined, live: false, rows: [] });
  const none = (): boolean => false;
  it('by itself: what waits for an answer, the longest first; one alone; of several at work none', () => {
    const asks = (at: string) => ({ rows: [{ ...key(undefined), card: { kind: 'key', questions: [{ question: 1, text: 'run: npm publish', at }] } } as unknown as WaitingRow] });
    expect(openOf([of('a'), of('b', asks('2026-12-26T10:02:00.000Z')), of('c', asks('2026-12-26T10:01:00.000Z'))], none)).toBe('c');
    expect(openOf([of('a')], none)).toBe('a');
    expect(openOf([of('a'), of('b')], none)).toBeUndefined();
    // The others are over: it is the one that works.
    expect(openOf([{ ...of('a'), slim: true }, of('b')], none)).toBe('b');
    expect(openOf([], none)).toBeUndefined();
  });
  it('with none at work: what has not been read, the latest first, else what ended last', () => {
    const cards = [over('a', '2026-12-26T10:00:00.000Z'), over('b', '2026-12-26T12:00:00.000Z'), over('c', '2026-12-26T11:00:00.000Z')];
    expect(openOf(cards, none)).toBe('b');
    expect(openOf(cards, (id) => id !== 'b')).toBe('c');
  });
  it('as the person has it: what they opened while it stands there, and what they closed till another opens by itself', () => {
    expect(openNow(undefined, 'a', ['a', 'b'])).toBe('a');
    expect(openNow({ session: 'b', by: 'a' }, 'a', ['a', 'b'])).toBe('b');
    expect(openNow({ session: 'b', by: 'a' }, 'a', ['a'])).toBe('a');
    expect(openNow({ by: 'a' }, 'a', ['a', 'b'])).toBeUndefined();
    expect(openNow({ by: 'a' }, 'b', ['a', 'b'])).toBe('b');
  });
});

describe('a session among all of them', () => {
  const card = (doing: object | undefined, more: object = {}) => cardOf({ session: 's', summary, doing: doing as never, live: (doing as { turn?: object } | undefined)?.turn !== undefined, rows: [], ...more });
  const turn = { turn: { n: 4, by: 'person', since: SINCE } };
  it('its latest steps in their order, its list as far as it is, the tokens of the turn', () => {
    const its = card({ ...turn, lately: [step('1', 'read', { path: '/work/app/a.ts' }, true), step('2', 'shell', { command: 'npm test' })], todo: { done: 3, all: 8 }, used: { read: 10, cached: 80, written: 10 } });
    expect([its.state, its.where, its.steps.map((one) => one.call.id), its.fact, its.tokens, its.stops, its.since]).toEqual(['running', 'app', ['1', '2'], '待办 3/8', 100, true, SINCE]);
    expect(its.sign.trim()).toBe('2');
  });
  it('a goal: its rounds, all it has used, and the time before this round', () => {
    const goal = { text: 'Cover it', state: 'active', budget: { turns: 40 }, used: { turns: 14, minutes: 372, tokens: 1_276_000 }, worked: 22_000 };
    const its = card({ ...turn, goal, used: { read: 1, cached: 0, written: 0 } });
    expect([its.fact, its.tokens, its.before]).toEqual(['目标 · 14/40 轮', 1_276_000, 22_000]);
  });
  it('a command left running, with no turn: what it is and since when, no tokens, nothing to stop here', () => {
    const its = card({ jobs: 1, behind: { command: 'node sync.mjs --watch', began: SINCE } });
    expect([its.state, its.dot, its.slim, its.fact, its.tokens, its.since, its.stops]).toEqual(['later', 'running', false, '后台命令', 0, SINCE, false]);
    expect(its.steps[0]!.call.args).toEqual({ command: 'node sync.mjs --watch' });
  });
  it('members: what each is at, under its name; a scheduled task is said to be one; more than one question are counted', () => {
    const crew = [member('Ada', { lately: [step('m1', 'edit', { path: 'b.ts' })] as never }), member('Bo', { working: false })];
    const its = card({ ...turn, members: { working: 1, all: 2 } }, { crew });
    expect([its.steps.map((one) => [one.who, one.call.id]), its.crew, its.fact, its.rests]).toEqual([[['Ada', 'm1']], '2 个成员', undefined, undefined]);
    // Beside a list or a goal as well: not each of them has a line on the card.
    const ten = Array.from({ length: 10 }, (_, n) => member(`T${String(n)}`, { lately: [step(`t${String(n)}`, 'shell', { command: 'date' })] as never }));
    const all = card({ ...turn, todo: { done: 1, all: 4 }, members: { working: 10, all: 10 } }, { crew: ten });
    expect([all.steps.length, all.crew, all.fact]).toEqual([5, '10 个成员', '待办 1/4']);
    const goal = { text: 'Cover it', state: 'active', budget: { turns: 40 }, used: { turns: 14, minutes: 372, tokens: 1_276_000 }, worked: 22_000 };
    const pursued = card({ ...turn, goal, members: { working: 10, all: 10 } }, { crew: ten });
    expect([pursued.crew, pursued.fact]).toEqual(['10 个成员', '目标 · 14/40 轮']);
  });
  it('members that have done nothing yet: they wait in line for those of other sessions, or are to begin', () => {
    const crew = (inLine: number) => Array.from({ length: 10 }, (_, n) => member(`T${String(n)}`, { lately: [], ...(n < inLine ? { inLine: true } : {}) } as never));
    const said = (inLine: number) => {
      const its = card({ ...turn, members: { working: 10, all: 10 } }, { crew: crew(inLine) });
      return [its.rests, its.now?.words];
    };
    expect([said(10), said(4)]).toEqual([['10 个成员排队中', '10 个成员排队中'], ['等待 10 个成员', '等待 10 个成员']]);
    expect([card(turn).rests, card({ jobs: 1, behind: { command: 'node a.mjs', began: SINCE } }).rests]).toEqual(['正在生成回复', undefined]);
    expect(card({ turn: { ...turn.turn, by: 'schedule' } }).fact).toBe('定时任务');
    // One it learns in is begun as they are, and is none; its title says so already, but where the person gave it another.
    const learns = (titleBy: 'learning' | 'person'): string | undefined => card({ turn: { ...turn.turn, by: 'schedule' }, learns: 'app' }, { summary: { ...summary, titleBy } }).fact;
    expect([learns('learning'), learns('person')]).toEqual([undefined, '自行学习']);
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

describe('the members under the line of their session', () => {
  const OVER = '2026-12-26T10:03:00.000Z';
  const over = (name: string, more: Partial<MemberView> = {}): MemberView => member(name, { working: false, ended: 'done', over: OVER, ...more });
  const card = (crew: readonly MemberView[], doing: object = {}, rows: readonly WaitingRow[] = []) =>
    cardOf({ session: 's', summary, doing: { turn: { n: 4, by: 'person', since: SINCE }, members: { working: crew.filter((one) => one.working).length, all: crew.length }, ...doing } as never, live: true, crew, rows });

  it('a line each, in the order they were made: what it is at, and since when; in line, that', () => {
    const crew = [over('Ada'), member('Bo', { lately: [step('m1', 'read', { path: 'a.ts' }, true), step('m2', 'edit', { path: 'b.ts' })] as never }), member('Cy', { inLine: true }), member('Di')];
    const { mates } = card(crew);
    expect(mates.map(({ name, state, dot, word, step: at, began, over: ended }) => [name, state, dot, word, at?.id, began, ended])).toEqual([
      ['Ada', 'done', 'ok', undefined, undefined, '2026-12-26T10:01:00.000Z', OVER],
      ['Bo', 'running', 'running', undefined, 'm2', '2026-12-26T10:01:00.000Z', undefined],
      ['Cy', 'line', 'unread', '排队中', undefined, '2026-12-26T10:01:00.000Z', undefined],
      ['Di', 'running', 'running', undefined, undefined, '2026-12-26T10:01:00.000Z', undefined],
    ]);
  });
  it('its sign is another with each step that begins and as it is told more; there is none once it has ended', () => {
    const at = (more: Partial<MemberView>): string | undefined => card([member('Ada', more)]).mates[0]!.sign;
    const [one, two] = [step('m1', 'read', { path: 'a.ts' }), step('m2', 'edit', { path: 'b.ts' })];
    const signs = [at({}), at({ lately: [one] as never }), at({ lately: [one, two] as never }), at({ lately: [one, two] as never, latest: { who: 'lead', text: 'Also the retries.', joins: true } })];
    expect(new Set(signs).size).toBe(4);
    // Done, it is the same step.
    expect(at({ lately: [step('m1', 'read', { path: 'a.ts' }, true)] as never })).toBe(signs[1]);
    expect(card([over('Ada', { lately: [one] as never })]).mates[0]!.sign).toBeUndefined();
  });
  it('one that waits for the person has the colour of what it asks', () => {
    const asks = (kind: 'key' | 'answer') => card([member('Ada')], {}, [{ ...key('Ada'), kind } as WaitingRow]).mates.map(({ state, dot }) => [state, dot]);
    expect([asks('key'), asks('answer')]).toEqual([[['waiting', 'waiting']], [['waiting', 'waiting answer']]]);
  });
  it.each([
    ['done', {}, 'ok', undefined],
    ['done, its last answer naming a step', { left: 'named' }, 'unread', '只说了下一步，没有执行'],
    ['done without an answer', { left: 'empty' }, 'unread', '没有最终回复'],
    ['cut off at the output limit', { ended: 'cut' }, 'unread', '回复达到输出上限'],
    ['stopped', { ended: 'stopped' }, 'unread', '已停止'],
    ['at the end of its budget', { ended: 'budget' }, 'unread', '已达到上限'],
    ['failed', { ended: 'failed' }, 'bad', '未完成'],
    ['lost, as sccode stopped', { ended: 'lost' }, 'unread', '已中断'],
    ['ended in a way this window does not know', { ended: 'later' }, 'bad', '未完成'],
  ] as const)('ended, %s: as its branch in the conversation says it', (_, more, dot, word) => {
    const its = over('Ada', more as Partial<MemberView>);
    const [mate] = card([member('Bo'), its]).mates.slice(-1);
    expect([mate!.dot, mate!.word]).toEqual([dot, word]);
    const branch = branchOf({ id: 'c1', tool: 'member', args: { name: 'Ada', task: its.task }, nested: [] }, its, false, true);
    expect([dotOf(branch), wordOf(branch), branch.state]).toEqual([dot, word, mate!.state]);
  });
  it('an older service does not say when it ended: that it has, and no time that goes on', () => {
    const { over: _, ...its } = over('Ada');
    expect(card([member('Bo'), its as MemberView]).mates[1]).toMatchObject({ state: 'done', dot: 'ok' });
    expect(card([member('Bo'), its as MemberView]).mates[1]!.over).toBeUndefined();
  });
  it('more than there is room for: those that have ended are left out first, then the last of those in line; each at work has its line', () => {
    const many = (ended: number, works: number, inLine: number) => card([...Array.from({ length: ended }, (_, n) => over(`e${String(n)}`)), ...Array.from({ length: works }, (_, n) => member(`w${String(n)}`)), ...Array.from({ length: inLine }, (_, n) => member(`l${String(n)}`, { inLine: true }))]);
    const told = ({ mates, others }: ReturnType<typeof many>) => [mates.length, mates[0]!.name, mates.at(-1)!.name, others];
    expect(told(many(2, 8, 2))).toEqual([12, 'e0', 'l1', undefined]);
    expect(told(many(5, 8, 2))).toEqual([12, 'e3', 'l1', { over: 3, inLine: 0 }]);
    expect(told(many(1, 8, 9))).toEqual([12, 'w0', 'l3', { over: 1, inLine: 5 }]);
    expect(told(many(0, 13, 1))).toEqual([13, 'w0', 'w12', { over: 0, inLine: 1 }]);
    expect(many(5, 8, 2).crew).toBe('15 个成员');
  });
  it('what the session itself did since it gave them their tasks stands under them, whether they still work or not', () => {
    const lately = [{ ...step('1', 'read', { path: '/work/app/a.ts' }, true), began: '2026-12-26T10:00:30.000Z' }, { ...step('2', 'shell', { command: 'npm test' }), began: '2026-12-26T10:02:00.000Z' }];
    for (const crew of [[member('Ada')], [over('Ada')]]) expect(card(crew, { lately }).own.map((one) => one.call.id)).toEqual(['2']);
    // Given another task since: what was done before that is over.
    expect(card([member('Ada'), member('Bo', { began: '2026-12-26T10:02:30.000Z' })], { lately }).own).toEqual([]);
    // Without members its steps are all there is, and stand where they did.
    expect([card([], { lately, members: undefined }).own, card([], { lately, members: undefined }).steps.length]).toEqual([[], 2]);
    // An older service does not say when a step began.
    expect(card([over('Ada')], { lately: [step('2', 'shell', { command: 'npm test' })] }).own).toEqual([]);
  });
  it('none once the session is over, or where there are none', () => {
    const went = { turn: { n: 4, since: SINCE }, over: OVER, state: 'done', members: [over('Ada')] } as never;
    expect(cardOf({ session: 's', summary, doing: undefined, live: false, went, crew: [over('Ada')], rows: [] }).mates).toEqual([]);
    expect(card([]).mates).toEqual([]);
  });
});

describe('the head of all of them', () => {
  const at = (second: number): string => new Date(Date.parse(SINCE) + second * 1000).toISOString();
  const doing = (lately: readonly object[], more: object = {}) => ({ turn: { n: 4, by: 'person', since: SINCE }, lately, ...more });
  const card = (session: string, its: object | undefined, more: object = {}) => cardOf({ session, summary: { ...summary, id: session, title: session.toUpperCase() }, doing: its as never, live: (its as { turn?: object } | undefined)?.turn !== undefined, rows: [], ...more });
  const row = (session: string, question: number, more: object = {}): WaitingRow => ({ key: `q${String(question)}`, session, kind: 'key', title: session.toUpperCase(), why: 'npm publish', card: { kind: 'key', questions: [{ question, at: at(question), text: 'run: npm publish' }] }, ...more }) as unknown as WaitingRow;
  const over = (session: string, seconds: number) => card(session, undefined, { went: { turn: { n: 3, since: SINCE }, over: at(seconds), state: 'done' } });
  const reading = card('a', doing([step('1', 'read', { path: '/work/app/src/a.ts' }, true), { ...step('2', 'shell', { command: 'npm test' }), began: at(3) }]));
  const edited = card('b', doing([{ ...step('1', 'edit', { path: '/work/app/src/export/json.ts' }, true), began: at(9), ms: 1200 }]));

  it('the step that began last, wherever that was: a file by its name, with its folder where all of it is said', () => {
    expect(headOf([reading], [])).toEqual({ kind: 'busy', id: 'a 2', session: 'a', words: 'A · 运行测试 npm test', whole: 'A · 运行测试 npm test', lasted: { since: at(3) } });
    expect(headOf([reading, edited], [])).toEqual({ kind: 'busy', id: 'b 1', session: 'b', words: 'B · 修改 json.ts', whole: 'B · 修改 src/export/json.ts', lasted: { took: '1.2 秒' } });
    expect(headOf([edited, reading], [])?.session).toBe('b');
  });
  it("a member's step is the session's; one in the background, and one that waits to go on, only where no turn runs", () => {
    const crewed = card('c', doing([{ ...step('m', 'member', { name: 'Ada' }), began: at(1) }], { members: { working: 1, all: 1 } }), { crew: [member('Ada', { lately: [{ ...step('m1', 'edit', { path: 'b.ts' }), began: at(20) }] as never })] });
    expect(headOf([reading, crewed], [])).toMatchObject({ id: 'c m1', words: 'C · 修改 b.ts', lasted: { since: at(20) } });
    const behind = card('d', { jobs: 1, behind: { command: 'node sync.mjs --watch', began: at(60) } });
    const later = card('e', { resumeAt: at(90) });
    expect(headOf([behind, reading], [])?.session).toBe('a');
    expect(headOf([later, behind], [])).toMatchObject({ session: 'd', words: 'D · 运行脚本 node sync.mjs --watch', lasted: { since: at(60) } });
    expect(headOf([later], [])).toMatchObject({ session: 'e', words: 'E · 等待中' });
    expect(headOf([behind, card('f', doing([]))], [])).toMatchObject({ session: 'f', words: 'F · 正在生成回复' });
  });
  it('what waits for the person comes before all, the one that has waited longest, and how many there are', () => {
    expect(headOf([reading, edited], [row('b', 30)])).toEqual({ kind: 'waiting', id: 'q30', session: 'b', words: '待批准 · B', whole: '待批准 · B', lasted: { since: at(30) } });
    expect(headOf([reading, edited], [row('b', 30), row('a', 12)])).toMatchObject({ id: 'q12', session: 'a', words: '待批准 2 · A' });
    expect(headOf([reading, edited], [row('b', 30), row('a', 12, { kind: 'answer' })])?.words).toBe('待处理 2 · A');
    // A goal that is blocked holds nothing up: it may stand so for days, and comes after what goes on.
    const blocked = row('b', 0, { kind: 'goal', card: undefined });
    expect(headOf([reading, edited], [blocked, row('a', 12)])).toMatchObject({ session: 'a', words: '待批准 · A' });
    expect(headOf([reading, over('b', 60)], [blocked])).toMatchObject({ kind: 'busy', session: 'a' });
    expect(headOf([over('a', 60), over('b', 60)], [blocked])).toEqual({ kind: 'waiting', id: 'q0', session: 'b', words: '目标需要处理 · B', whole: '目标需要处理 · B' });
    // Of a session that is not on the stage.
    expect(headOf([reading], [row('z', 1)])?.kind).toBe('busy');
  });
  it('all over: that, and how long the longest took', () => {
    expect(headOf([over('a', 65), over('b', 240)], [])).toEqual({ kind: 'over', id: 'over', words: '全部结束', whole: '全部结束', lasted: { took: '4 分' } });
    expect(headOf([over('a', 65), reading], [])?.session).toBe('a');
    expect(headOf([], [])).toBeUndefined();
  });
  it('an older service says neither when a step began nor how long it took: the first of them, and no time', () => {
    const old = (session: string) => card(session, doing([step('1', 'read', { path: 'a.ts' }, true), step('2', 'edit', { path: 'b.ts' })]));
    expect(headOf([old('a'), old('b')], [])).toEqual({ kind: 'busy', id: 'a 2', session: 'a', words: 'A · 修改 b.ts', whole: 'A · 修改 b.ts' });
    expect(headOf([reading], [row('a', 5, { card: { kind: 'key', questions: [{ question: 5, text: 'run: x' }] } })])).toEqual({ kind: 'waiting', id: 'q5', session: 'a', words: '待批准 · A', whole: '待批准 · A' });
  });

  describe('what is said there', () => {
    const head = (id: string, kind: Head['kind'] = 'busy'): Head => ({ kind, id, session: id.split(' ')[0]!, words: id, whole: id });
    const works = (): boolean => true;
    const say = (steps: readonly (readonly [now: Head, time: number])[], goes = works): string[] => {
      let had: Told | undefined;
      return steps.map(([now, time]) => (had = toldNext(had, now, time, goes))!.head.id);
    };
    it('a step stands for a while; of those that begin meanwhile only the last is said', () => {
      expect(say([[head('a 1'), 0], [head('b 1'), 300], [head('a 2'), 900], [head('b 2'), STAYS_MS - 1], [head('b 2'), STAYS_MS], [head('c 1'), STAYS_MS + 200]])).toEqual(['a 1', 'a 1', 'a 1', 'a 1', 'b 2', 'b 2']);
    });
    it('what waits, what goes on after it, and the end of all are said at once; so is another step when that session has ended', () => {
      expect(say([[head('a 1'), 0], [head('q1', 'waiting'), 100], [head('b 1'), 200], [head('over', 'over'), 300]])).toEqual(['a 1', 'q1', 'b 1', 'over']);
      expect(say([[head('a 1'), 0], [head('b 1'), 100]], () => false)).toEqual(['a 1', 'b 1']);
    });
    it('the same step says how long it took once it is done, and stands no longer for that', () => {
      const had = toldNext(undefined, head('a 1'), 0, works)!;
      expect(toldNext(had, head('a 1'), 500, works)).toBe(had);
      const done = toldNext(had, { ...head('a 1'), lasted: { took: '1.2 秒' } }, 900, works)!;
      expect([done.head.lasted, done.at]).toEqual([{ took: '1.2 秒' }, 0]);
      expect(toldNext(done, undefined, 1000, works)).toBe(done);
    });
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
    // What is asked for leave has more room, and takes it from the others.
    expect(shareOf({ slim: false, ask: key(undefined) })).toBe(1.5);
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
