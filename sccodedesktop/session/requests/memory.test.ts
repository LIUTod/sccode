/** What a face asks about what sccode knows: finding what was said, and the notes, read and changed by the person. */

import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { homeAt } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { openHost, type Host } from '../host.ts';
import { projectNotesFile } from '../prompt.ts';
import { posixShell, until } from '../testing.ts';
import { readSpent } from '../usage.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import type { HostParts } from './kit.ts';
import { memory } from './memory.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

async function world(answering: (request: ModelRequest) => Answer | Promise<Answer>) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-memory-area-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const notices: Notice[] = [];
  const model: Model = { ask: async (request) => answering(request) };
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async <R extends Response>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'k' } });
  /** Says something in a session (a new one without an id) and waits for its turn to end. */
  const say = async (text: string, session?: string): Promise<string> => {
    const opened = session ?? (await ask<Extract<Response, { readonly lines: unknown }>>({ kind: 'open', project })).session;
    const before = notices.filter((notice) => notice.notice === 'turn' && notice.session === opened && !notice.running).length;
    await ask({ kind: 'send', session: opened, text });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && notice.session === opened && !notice.running).length > before);
    return opened;
  };
  return { host, home: homeAt(join(root, '.sccode')), project: real(project), ask, say, until, notices };
}
type Found = Extract<Response, { readonly hits: unknown }>;

describe('how long a search waits for the records to be looked over', () => {
  afterEach(() => void vi.useRealTimers());
  /** The area alone, with an index that is filled when `read` is called. */
  function alone() {
    vi.useFakeTimers();
    const root = mkdtempSync(join(tmpdir(), 'sccode-memory-area-'));
    made.push(root);
    let filled = false;
    let read = (): void => undefined;
    const search = {
      refresh: () => new Promise<void>((done) => (read = () => ((filled = true), done()))),
      find: () => ({ hits: filled ? ['it'] : [] }),
      state: () => ({ reading: !filled, read: 0, of: 1 }),
    };
    const area = memory({ home: homeAt(join(root, '.sccode')), setup: { timeZone: 'UTC' }, history: {}, search, now: () => new Date(), sessions: () => [], tell: () => undefined } as unknown as HostParts);
    return { find: async () => ((await area.handle({ kind: 'search', query: 'it' })) as Found).hits, read: () => read() };
  }

  it('the first one, also for a look that began by itself just before it', async () => {
    const { find, read } = alone();
    await vi.advanceTimersByTimeAsync(1500);
    const found = find();
    read();
    expect(await found).toEqual(['it']);
  });

  it('no longer than a moment, and those after it not at all: it goes on beside them', async () => {
    const { find, read } = alone();
    const first = find();
    await vi.advanceTimersByTimeAsync(400);
    expect(await first).toEqual([]);
    expect(await find()).toEqual([]);
    read();
    expect(await find()).toEqual(['it']);
  });
});

describe('search', () => {
  it('finds what was said in every session, a member’s work under its lead; what is said next, once its turn ends', async () => {
    const { ask, say, until, project } = await world((request) => {
      if (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead') return said('The retry policy lives in net/retry.ts.');
      if (request.messages.at(-1)?.role === 'tool' || request.messages.length > 1) return said('It gives up after three tries.');
      return said('', [{ tool: 'member', args: { name: 'scout', task: 'Look for the retry policy.' } }]);
    });
    const first = await say('登录接口什么时候重试？');
    // The first look at the records takes longer than a search waits for it when the computer is busy.
    await until(async () => (await ask<Found>({ kind: 'search', query: '重试' })).hits.length > 0);
    const found = await ask<Found>({ kind: 'search', query: '重试' });
    expect(found.hits).toMatchObject([{ session: first, title: '登录接口什么时候重试？', turn: 1, who: 'person', snippet: { text: '登录接口什么时候重试？', marks: [[8, 10]] } }]);
    expect(found.hits[0]!.project).toMatch(/project$/);
    const inMember = await ask<Found>({ kind: 'search', query: 'retry policy' });
    expect(inMember.hits[0]).toMatchObject({ member: { lead: first, name: 'scout' }, title: '登录接口什么时候重试？', who: 'agent' });
    // The call that gave the task holds the words too: a tool's, so after what was said.
    expect(inMember.hits[1]).toMatchObject({ session: first, who: 'tool' });
    // The project as the window names it, or another.
    expect((await ask<Found>({ kind: 'search', query: '重试', project: found.hits[0]!.project })).hits).toHaveLength(1);
    expect((await ask<Found>({ kind: 'search', query: '重试', project: `${project}-other` })).hits).toHaveLength(0);
    await say('那超时设多少？', first);
    await until(async () => (await ask<Found>({ kind: 'search', query: '超时' })).hits.length > 0);
    expect((await ask<Found>({ kind: 'search', query: '超时' })).hits).toMatchObject([{ session: first, turn: 2 }]);
    expect(await ask({ kind: 'search', query: '  ' })).toMatchObject({ ok: true, hits: [] });
  });

  it('a session goes by the name the lists have, in the window\'s search and in what the model is told by recall', async () => {
    const { ask, say, notices } = await world((request) => {
      const last = request.messages.at(-1);
      return last?.role === 'user' && JSON.stringify(last.parts).includes('那次') ? said('', [{ tool: 'recall', args: { query: '冒烟测试' } }]) : said('Done.');
    });
    const first = await say('你好');
    await say('发布前先跑一遍冒烟测试', first);
    await ask({ kind: 'keep-session', session: first, title: '发布流程' });
    await until(async () => (await ask<Found>({ kind: 'search', query: '冒烟测试' })).hits.length > 0);
    expect((await ask<Found>({ kind: 'search', query: '冒烟测试' })).hits).toMatchObject([{ session: first, turn: 2, title: '发布流程' }]);
    await say('那次是怎么说的？');
    const results = notices.flatMap((notice) => (notice.notice === 'fact' && notice.line.kind === 'result' ? [notice.line.text] : []));
    expect(results).toEqual([expect.stringContaining('in the session "发布流程"') as unknown]);
  });
});

type Notes = Extract<Response, { readonly notes: unknown }>['notes'];

describe('the notes, as a face shows them', () => {
  const quiet = () => said('Done.');
  const told = (notices: readonly Notice[]): number => notices.filter((notice) => notice.notice === 'notes').length;

  it('each line as it stands and in its parts, what became of its files, and the session it came from by its name', async () => {
    const { home, project, ask, say } = await world(quiet);
    const from = await say('发布前先跑一遍冒烟测试');
    writeFileSync(join(project, 'package.json'), 'one');
    const lines = [
      'A line of my own.',
      `- 2026-12-20 · decision · 发布前先跑冒烟测试。 · said "发布前先跑一遍冒烟测试" · from ${from}#1`,
      '- 2026-12-21 · environment · Uses pnpm. · from gone#4 · files: package.json@00000000, missing.json@00000000 · by review',
    ];
    writeFileSync(projectNotesFile(home, project), `${lines.join('\n')}\n\n`);
    writeFileSync(join(home.notes, 'retired.md'), '- 2026-11-01 · fact · Uses the old laptop. · by the person\n');
    const { notes } = await ask<Extract<Response, { readonly notes: Notes }>>({ kind: 'notes', project });
    expect(notes.project).toMatchObject({ path: projectNotesFile(home, project), name: 'project' });
    expect(notes.project!.entries).toEqual([
      { line: lines[0], text: lines[0] },
      { line: lines[1], date: '2026-12-20', kind: 'decision', text: '发布前先跑冒烟测试。', quote: '发布前先跑一遍冒烟测试', session: from, turn: 1, title: '发布前先跑一遍冒烟测试' },
      { line: lines[2], date: '2026-12-21', kind: 'environment', text: 'Uses pnpm.', session: 'gone', turn: 4, files: [{ path: 'package.json', state: 'changed' }, { path: 'missing.json', state: 'gone' }], by: 'review' },
    ]);
    expect(notes.person.entries).toEqual([]);
    expect(notes.retired.entries).toMatchObject([{ by: 'person', text: 'Uses the old laptop.' }]);
    expect(notes.week).toEqual({ sessions: 0, kept: 0, tokens: 0 });
    expect(notes.keep).toBe(true);
    expect(notes).not.toHaveProperty('tidy');
  });

  it('the person adds one: theirs, in its own words, kept in the history; not twice, not a key, not in no words', async () => {
    const { home, project, ask, notices } = await world(quiet);
    const today = new Date().toISOString().slice(0, 10);
    const added = await ask<Extract<Response, { readonly line: string }>>({ kind: 'note-add', about: 'project', project, noteKind: 'decision', text: '  发布只在周二 · 周四\n进行 ' });
    expect(added).toMatchObject({ ok: true, line: `- ${today} · decision · 发布只在周二 - 周四 进行 · by the person` });
    expect(readFileSync(projectNotesFile(home, project), 'utf8')).toBe(`${added.line}\n`);
    expect(told(notices)).toBe(1);
    expect(await ask({ kind: 'note-add', about: 'project', project, noteKind: 'fact', text: '发布只在周二 - 周四 进行' })).toMatchObject({ ok: false, error: 'it is noted already' });
    expect(await ask({ kind: 'note-add', about: 'person', noteKind: 'fact', text: 'The password is hunter22' })).toMatchObject({ ok: false, error: expect.stringContaining('key or a password') as unknown });
    expect(await ask({ kind: 'note-add', about: 'person', noteKind: 'fact', text: '   ' })).toMatchObject({ ok: false });
    expect(await ask({ kind: 'note-add', about: 'person', noteKind: 'fact', text: 'x'.repeat(401) })).toMatchObject({ ok: false });
    expect(await ask({ kind: 'note-add', about: 'project', noteKind: 'fact', text: 'Of no project.' })).toMatchObject({ ok: false });
    expect(existsSync(join(home.notes, 'person.md'))).toBe(false);
    const { history } = await ask<Extract<Response, { readonly history: unknown }>>({ kind: 'history' });
    expect(history[0]!.message).toBe('the person noted (decision): 发布只在周二 - 周四 进行');
  });

  it('the person changes one: the words are theirs now, what it rests on stays; a line changed meanwhile is not', async () => {
    const { home, ask } = await world(quiet);
    const file = join(home.notes, 'person.md');
    const [first, own, last] = ['- 2026-12-20 · decision · 每页 20 条。 · said "默认每页 20 条" · from s#2 · by review', 'My own line.', '- 2026-12-21 · fact · Stays.'];
    writeFileSync(file, `${first}\n${own}\n${last}\n`);
    const changed = await ask<Extract<Response, { readonly line: string }>>({ kind: 'note-edit', about: 'person', line: first, text: '每页 50 条。' });
    expect(changed.line).toBe('- 2026-12-20 · decision · 每页 50 条。 · said "默认每页 20 条" · from s#2 · by the person');
    expect(await ask({ kind: 'note-edit', about: 'person', line: own, text: 'My own line, longer.' })).toMatchObject({ line: 'My own line, longer.' });
    expect(readFileSync(file, 'utf8')).toBe(`${changed.line}\nMy own line, longer.\n${last}\n`);
    expect(await ask({ kind: 'note-edit', about: 'person', line: first, text: 'x' })).toMatchObject({ ok: false, error: 'that note is not there any more' });
    const { history } = await ask<Extract<Response, { readonly history: unknown }>>({ kind: 'history' });
    expect(history[1]!.message).toBe('the person changed a note: 每页 50 条。');
  });

  it('one taken out is put back where it was, or at the end when what followed it is gone', async () => {
    const { home, ask, notices } = await world(quiet);
    const file = join(home.notes, 'person.md');
    const lines = ['- 2026-12-20 · fact · One.', '- 2026-12-21 · fact · Two.', '- 2026-12-22 · fact · Three.'];
    writeFileSync(file, `${lines.join('\n')}\n`);
    await ask({ kind: 'forget', about: 'person', line: lines[1] });
    expect(readFileSync(file, 'utf8')).toBe(`${lines[0]!}\n${lines[2]!}\n`);
    expect(await ask({ kind: 'note-back', about: 'person', line: lines[1], before: lines[2] })).toMatchObject({ ok: true });
    expect(readFileSync(file, 'utf8')).toBe(`${lines.join('\n')}\n`);
    expect(told(notices)).toBe(2);
    // Put back twice, it is there once.
    await ask({ kind: 'note-back', about: 'person', line: lines[1], before: lines[2] });
    expect(readFileSync(file, 'utf8')).toBe(`${lines.join('\n')}\n`);
    await ask({ kind: 'forget', about: 'person', line: lines[0] });
    await ask({ kind: 'note-back', about: 'person', line: lines[0], before: 'gone' });
    expect(readFileSync(file, 'utf8')).toBe(`${[lines[1], lines[2], lines[0]].join('\n')}\n`);
  });

  it('one taken out is kept aside, so that the same words are not noted again: told to no one, counted nowhere; put back, it is not', async () => {
    const { home, ask } = await world(quiet);
    const file = join(home.notes, 'person.md');
    const aside = join(home.notes, 'retired.md');
    const [said, typed, own] = ['- 2026-12-20 · correction · Answers start with the result. · said "say the result first" · from s#2 · by review', '- 2026-12-21 · fact · Works in billing. · by the person', 'A line of mine.'];
    writeFileSync(file, `${said}\n${typed}\n${own}\n`);
    writeFileSync(aside, '- 2026-12-01 · fact · The old laptop. · said "on my old laptop" · from s#1\n');
    for (const line of [said, typed, own]) expect(await ask({ kind: 'forget', about: 'person', line })).toMatchObject({ ok: true });
    // What rests on nothing that was said or read is noted by no one again.
    expect(readFileSync(aside, 'utf8')).toMatch(/^- 2026-12-01 .*\n- 2026-12-20 · correction · Answers start with the result\. · said "say the result first" · from s#2 · deleted \d{4}-\d{2}-\d{2} · by review\n$/);
    const { notes } = await ask<Extract<Response, { readonly notes: Notes }>>({ kind: 'notes' });
    expect(notes.retired.entries.map((entry) => entry.text)).toEqual(['The old laptop.']);
    expect(notes.corrections).toEqual({ total: 0, repeated: 0 });
    expect(await ask({ kind: 'note-back', about: 'person', line: said })).toMatchObject({ ok: true });
    expect(readFileSync(aside, 'utf8')).toBe('- 2026-12-01 · fact · The old laptop. · said "on my old laptop" · from s#1\n');
    expect(readFileSync(file, 'utf8')).toBe(`${said}\n`);
  });

  it('what was kept by itself since a moment: what still stands of it, wherever tidying put it, with the session it came from', async () => {
    const { home, project, ask, say } = await world(quiet);
    const from = await say('端口一律用 8080');
    const [moved, gone, own] = [`- 2026-12-22 · decision · 端口用 8080。 · said "端口一律用 8080" · from ${from}#1 · by review`, `- 2026-12-22 · fact · 已删除的一条。 · from ${from}#1 · by review`, '- 2026-12-22 · fact · 用中文交流。 · from s#1 · by review'];
    const log = (at: string, session: string, kept: readonly object[]): void => appendFileSync(join(home.derived, 'reflect.jsonl'), `${JSON.stringify({ at, session, read: 1, kept: kept.length, ...(kept.length === 0 ? {} : { project, notes: kept }), tokens: 1 })}\n`);
    mkdirSync(home.derived, { recursive: true });
    // Kept before the lines were in the log: how many, but not which.
    appendFileSync(join(home.derived, 'reflect.jsonl'), `${JSON.stringify({ at: '2026-12-22T01:00:00.000Z', session: 's', read: 1, kept: 2, tokens: 1 })}\n`);
    log('2026-12-22T02:00:00.000Z', from, [{ about: 'person', line: moved }, { about: 'person', line: gone }]);
    log('2026-12-22T03:00:00.000Z', 's', [{ about: 'self', line: own }]);
    log('2026-12-22T04:00:00.000Z', 'none', []);
    writeFileSync(projectNotesFile(home, project), `${moved}\n`);
    writeFileSync(join(home.notes, 'self.md'), `${own}\n`);
    const kept = async (since: string) => (await ask<Extract<Response, { readonly noted: unknown }>>({ kind: 'notes-kept', since })).noted;
    expect(await kept('2026-12-22T00:00:00.000Z')).toEqual([
      { at: '2026-12-22T02:00:00.000Z', session: from, title: '端口一律用 8080', notes: [{ about: 'project', project, line: moved, kind: 'decision', text: '端口用 8080。' }] },
      { at: '2026-12-22T03:00:00.000Z', session: 's', notes: [{ about: 'self', line: own, kind: 'fact', text: '用中文交流。' }] },
    ]);
    expect(await kept('2026-12-22T02:00:00.000Z')).toMatchObject([{ session: 's' }]);
    // Taken out by the person, it is not told of again.
    await ask({ kind: 'forget', about: 'self', line: own });
    expect(await kept('2026-12-22T02:00:00.000Z')).toEqual([]);
  });

  it('the last tidying, what it did, and whether it can still be taken back; what was kept by itself this week', async () => {
    const { home, ask } = await world((request) => (request.system.startsWith('You tidy') ? said(JSON.stringify({ ops: [{ op: 'retire', file: 'person.md', line: '- 2026-12-20 · fact · One. · from s#1', why: 'over' }] })) : said('Done.')));
    writeFileSync(join(home.notes, 'person.md'), '- 2026-12-20 · fact · One. · from s#1\n- 2026-12-21 · fact · Two. · from s#1\n');
    await ask({ kind: 'tidy' });
    expect(readSpent(home)).toMatchObject([{ what: 'tidy', model: 'main', spent: [10, 1, 0, 0, 1] }]);
    const read = async (): Promise<Notes> => (await ask<Extract<Response, { readonly notes: Notes }>>({ kind: 'notes' })).notes;
    const { tidy } = await read();
    expect(tidy).toMatchObject({ applied: true, moved: 0, merged: 0, retired: 1, tokens: 11, ops: [{ op: 'retire', file: 'person.md', why: 'over' }] });
    expect(tidy!.takenBack).toBe(false);
    expect(await ask({ kind: 'revert', change: tidy!.change })).toMatchObject({ ok: true });
    expect((await read()).tidy!.takenBack).toBe(true);
    appendFileSync(join(home.derived, 'reflect.jsonl'), `${JSON.stringify({ at: new Date().toISOString(), session: 's', read: 1, kept: 2, tokens: 900 })}\n`);
    expect((await read()).week).toEqual({ sessions: 1, kept: 2, tokens: 900 });
  });
});
