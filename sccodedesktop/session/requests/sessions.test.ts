/** History, projects, schedules and what is going on, through the protocol a face speaks. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { keepSession, noteRun, noteRunEnds, openHome, readRuns, sessionFolder, settleShelf } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model, Request as ModelRequest } from '@sccode/kernel';

import { foundOf } from '../found.ts';
import { openHost, type Host } from '../host.ts';
import { MEANT_ASKED } from '../meant.ts';
import type { Notice, Request, Response, SessionSummary } from '../protocol.ts';
import { posixShell, until } from '../testing.ts';
import { TITLE_ASKED } from '../titles.ts';
import { joinedTracks, type TrackTurn } from '../track.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

async function setup(answering: (request: ModelRequest, signal: AbortSignal) => Answer | Promise<Answer>, { named = '修复登录超时', ...more }: { now?: () => Date; face?: 'window'; named?: string } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-sessions-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const notices: Notice[] = [];
  const titled: ModelRequest[] = [];
  /** The names of the models asked, in order. */
  const asked: string[] = [];
  const modelNamed = (name: string): Model => ({
    ask: async (request, signal) => {
      asked.push(name);
      if (request.system !== TITLE_ASKED) return answering(request, signal);
      titled.push(request);
      return { ...said(named), cost: { in: 50, out: 6 } };
    },
  });
  const open = (): Host => {
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: (name) => ({ model: modelNamed(name) }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0, ...more }, (notice) => notices.push(notice));
    hosts.push(host);
    return host;
  };
  const host = open();
  let id = 0;
  const asking = (to: Host) => async <R = Response>(request: Record<string, unknown>): Promise<R> => (await to.handle({ id: (id += 1), ...request } as Request)) as R;
  const ask = asking(host);
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const list = async (): Promise<readonly SessionSummary[]> => (await ask<Extract<Response, { sessions: unknown }>>({ kind: 'sessions' })).sessions;
  /** A new session, with one turn done in it. */
  const begin = async (text: string, where = project): Promise<string> => {
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project: where });
    const before = notices.length;
    await ask({ kind: 'send', session, text });
    await until(() => notices.slice(before).some((notice) => notice.notice === 'turn' && notice.session === session && !notice.running));
    return session;
  };
  return { root, project, host, open, asking, ask, list, begin, notices, titled, asked, home: openHome(join(root, '.sccode'), '') };
}
/** A model that answers only when let go, or stopped. */
const held = () => {
  let letGo!: () => void;
  const gone = new Promise<void>((done) => (letGo = done));
  return { letGo, answering: async (_: ModelRequest, signal: AbortSignal): Promise<Answer> => (await Promise.race([gone, new Promise((done) => signal.addEventListener('abort', done, { once: true }))]), said('Done.')) };
};

describe('sessions kept in order', () => {
  it('a fork is called after the one it came from until something is said in it, and a fork of that one too; told at once', async () => {
    const { ask, list, begin, notices } = await setup(() => said('Done.'));
    const first = await begin('Fix the login timeout');
    await ask({ kind: 'keep-session', session: first, title: '修复登录超时' });
    const before = notices.length;
    const { forked } = await ask<{ forked: string }>({ kind: 'fork', session: first, turn: 1 });
    expect(notices.slice(before)).toContainEqual(expect.objectContaining({ notice: 'listed', session: forked, summary: expect.objectContaining({ title: '修复登录超时', titleBy: 'fork' }) as unknown }));
    const of = async (id: string) => (({ title, titleBy }) => [title, titleBy])((await list()).find((one) => one.id === id)!);
    expect(await of(forked)).toEqual(['修复登录超时', 'fork']);
    // By what it says itself from then on.
    await ask({ kind: 'send', session: forked, text: 'Try it with a longer wait' });
    await until(async () => (await of(forked))[1] !== 'fork');
    expect((await of(forked))[0]).toMatch(/Try it with a longer wait|修复登录超时/);
    // Its source renamed: the name follows, as nothing else was ever given to it.
    const second = await ask<{ forked: string }>({ kind: 'fork', session: first, turn: 1 });
    await ask({ kind: 'keep-session', session: first, title: '登录' });
    expect(await of(second.forked)).toEqual(['登录', 'fork']);
  });

  it('named by the first words; renamed, pinned, archived and back; each change told; kept over a restart', async () => {
    const { ask, asking, list, begin, notices, host, open, home } = await setup(() => said('Done.'));
    const id = await begin('修一下登錄');
    expect(await list()).toMatchObject([{ id, title: '修一下登錄', running: false, turn: 1, last: { n: 1, by: 'person', state: 'done' } }]);
    expect((await list())[0]).not.toHaveProperty('pinned');
    expect(await ask({ kind: 'keep-session', session: id, title: '  登录  超时 ', pinned: true })).toMatchObject({ ok: true, summary: { id, title: '登录 超时', titleBy: 'person', pinned: expect.any(String) as unknown } });
    await until(() => notices.some((notice) => notice.notice === 'listed' && notice.summary?.title === '登录 超时'));
    expect(notices.filter((notice) => notice.notice === 'listed').at(-1)).toMatchObject({ session: id, summary: { title: '登录 超时' } });
    await ask({ kind: 'keep-session', session: id, archived: true, pinned: false });
    await host.close();
    const again = asking(open());
    const after = (await again<Extract<Response, { sessions: unknown }>>({ kind: 'sessions' })).sessions;
    expect(after).toMatchObject([{ id, title: '登录 超时', archived: expect.any(String) as unknown }]);
    expect(after[0]).not.toHaveProperty('pinned');
    // An empty name takes the person's away: the first words again.
    expect(await again({ kind: 'keep-session', session: id, title: '', archived: false })).toMatchObject({ summary: { title: '修一下登錄' } });
    expect(JSON.parse(readFileSync(join(home.root, 'shelf.json'), 'utf8'))).toEqual({ sessions: {}, projects: {} });
    // One sccode learnt in is that whatever it is called.
    keepSession(home, id, { title: '自行学习', titleBy: 'learning', learning: true });
    expect(await again({ kind: 'keep-session', session: id, title: '发布前检查' })).toMatchObject({ summary: { title: '发布前检查', titleBy: 'person', learning: true } });
    expect(await again({ kind: 'keep-session', session: id, title: '' })).toMatchObject({ summary: { title: '修一下登錄', learning: true } });
    expect(await again({ kind: 'keep-session', session: 'nope', pinned: true })).toMatchObject({ ok: false, error: 'there is no session nope' });
  });

  it('one at work is listed from the first moment', async () => {
    const wait = held();
    const { ask, list, project } = await setup((request, signal) => wait.answering(request, signal));
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'go' });
    expect(await list()).toMatchObject([{ id: session, running: true }]);
    wait.letGo();
  });

  it('one opened and left with nothing said is not listed', async () => {
    const { ask, list, project } = await setup(() => said('Done.'));
    await ask({ kind: 'open', project });
    expect(await list()).toEqual([]);
  });

  it('one short line from the model once the first turn is done, in the window\'s sessions; the person\'s name stands', async () => {
    const { ask, list, begin, titled, notices } = await setup(() => said('Done.'), { face: 'window' });
    const id = await begin('帮我看看登录为什么会超时');
    await until(() => notices.some((notice) => notice.notice === 'listed' && notice.summary?.titleBy === 'model'));
    expect(await list()).toMatchObject([{ id, title: '修复登录超时', titleBy: 'model' }]);
    await ask({ kind: 'send', session: id, text: 'and again' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    await new Promise((wait) => setTimeout(wait, 30));
    expect(titled).toHaveLength(1);
    // Named by the person before the first turn ended: not asked.
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project: (await list())[0]!.project });
    await ask({ kind: 'keep-session', session, title: '我的名字' });
    await ask({ kind: 'send', session, text: 'x' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 3);
    await new Promise((wait) => setTimeout(wait, 30));
    expect(titled).toHaveLength(1);
    // What it cost is counted with the rest, and said apart.
    const { usage } = await ask<Extract<Response, { usage: unknown }>>({ kind: 'usage', span: 7 });
    expect(usage.total.tokens).toBe(3 * 11 + 56);
    expect(usage.days).toHaveLength(7);
    expect(usage.own).toEqual([{ what: 'title', tokens: 56 }]);
    // One day of them alone.
    const dayOf = async (until: string) => (await ask<Extract<Response, { usage: unknown }>>({ kind: 'usage', span: 1, until })).usage;
    expect(await dayOf(usage.days[6]!.day)).toMatchObject({ days: [usage.days[6]], total: { tokens: 3 * 11 + 56 }, own: usage.own });
    expect(await dayOf(usage.days[5]!.day)).toMatchObject({ days: [{ day: usage.days[5]!.day, tokens: 0 }], sessions: [], own: [] });
    expect(await ask({ kind: 'usage', span: 1, until: 'yesterday' })).toMatchObject({ ok: false, error: 'not a day: yesterday' });
  });

  it('begun with a greeting: called by the first words that say what it is about, and named from that turn; the greeting is not asked about', async () => {
    let letGo = (): void => undefined;
    const held = new Promise<void>((done) => (letGo = done));
    const { ask, list, begin, titled, notices } = await setup(async (request) => (JSON.stringify(request.messages.at(-1)).includes('登录') && (await held), said('Done.')), { face: 'window' });
    const id = await begin('你好');
    await new Promise((wait) => setTimeout(wait, 30));
    expect(titled).toHaveLength(0);
    expect(await list()).toMatchObject([{ id, title: '你好' }]);
    await ask({ kind: 'send', session: id, text: '帮我看看登录为什么会超时' });
    // While the work goes on already.
    await until(async () => (await list())[0]!.title === '帮我看看登录为什么会超时');
    letGo();
    await until(() => notices.some((notice) => notice.notice === 'listed' && notice.summary?.titleBy === 'model'));
    expect(titled).toHaveLength(1);
    expect(JSON.stringify(titled[0]!.messages)).toContain('登录');
    expect(JSON.stringify(titled[0]!.messages)).not.toContain('你好');
    expect(await list()).toMatchObject([{ id, title: '修复登录超时', titleBy: 'model' }]);
  });

  it('a name a model once made from a greeting is made again, once; the person\'s own, from whatever turn, is not', async () => {
    const { ask, list, begin, titled, notices, home } = await setup(() => said('Done.'), { face: 'window' });
    const ended = (): number => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
    const [greeted, own] = [await begin('你好'), await begin('hello')];
    // As the versions before kept it: without the turn it was made from.
    keepSession(home, greeted!, { title: '问候与开场', titleBy: 'model' });
    keepSession(home, own!, { title: '闲聊', titleBy: 'person' });
    for (const session of [greeted, own]) await ask({ kind: 'send', session, text: '帮我看看登录为什么会超时' });
    await until(async () => (await list()).some((one) => one.title === '修复登录超时'));
    await until(() => ended() >= 4);
    await ask({ kind: 'send', session: greeted, text: '再看看注册' });
    await until(() => ended() >= 5);
    await new Promise((wait) => setTimeout(wait, 30));
    expect(titled).toHaveLength(1);
    expect((await list()).map((one) => [one.id, one.title]).sort()).toEqual([[greeted, '修复登录超时'], [own, '闲聊']].sort());
  });

  it('a turn the model finds nothing to name in is asked about once, the next one that says more again, three at most', async () => {
    const { ask, begin, titled, notices } = await setup(() => said('Done.'), { face: 'window', named: '-' });
    const ended = (): number => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
    const id = await begin('在忙吗，有件事');
    for (const [at, text] of ['是这样的', '你先听我说', '然后呢', '再说吧'].entries()) {
      await until(() => titled.length === Math.min(3, at + 1));
      await ask({ kind: 'send', session: id, text });
      await until(() => ended() === at + 2);
    }
    await new Promise((wait) => setTimeout(wait, 30));
    expect(titled).toHaveLength(3);
    expect(new Set(titled.map((request) => JSON.stringify(request.messages))).size).toBe(3);
  });
});

describe('a new session looks for the earlier ones it is about', () => {
  it('asks a model, beside the first turn; told before the next question; its cost counted; not once the person turned it off', async () => {
    const looked: ModelRequest[] = [];
    const { ask, begin, notices } = await setup((request) => {
      if (!request.system.startsWith(MEANT_ASKED)) return said('Done.');
      looked.push(request);
      return { ...said('[1]'), cost: { in: 200, out: 3 } };
    });
    const ended = () => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
    const first = await begin('以后每周二和周四上午发版');
    // Nothing earlier to be about.
    expect(looked).toEqual([]);
    const second = await begin('礼拜几可以上线');
    await until(() => looked.length >= 1);
    expect(looked[0]!.system).toContain('· 以后每周二和周四上午发版');
    await new Promise((wait) => setTimeout(wait, 30));
    await ask({ kind: 'send', session: second, text: '那就按这个来' });
    await until(() => ended() >= 3);
    const { lines } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session: second });
    const told = lines.flatMap((line) => (line.kind === 'said' && line.who === 'app' ? (foundOf(line.text ?? '') ?? []) : []));
    expect(told).toMatchObject([{ session: first, text: '以后每周二和周四上午发版' }]);
    const { usage } = await ask<Extract<Response, { usage: unknown }>>({ kind: 'usage', span: 7 });
    expect(usage.total.tokens).toBe(3 * 11 + 203);
    await ask({ kind: 'memory-settings', look: false });
    await begin('发版的日子是哪几天');
    await new Promise((wait) => setTimeout(wait, 30));
    expect(looked).toHaveLength(1);
  });
});

it('a session with a model at hand is named, and its earlier ones looked for, by that model alone', async () => {
  const { ask, begin, notices, project, asked } = await setup(() => said('[]'), { face: 'window' });
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' }, here: { protocol: 'openai', model: 'h', baseUrl: 'http://localhost:11434/v1' } } } });
  await begin('以后每周二发版');
  await until(() => notices.some((notice) => notice.notice === 'listed' && notice.summary?.titleBy === 'model'));
  expect(new Set(asked)).toEqual(new Set(['main']));
  asked.length = 0;
  const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
  await ask({ kind: 'model', session, name: 'here' });
  await ask({ kind: 'send', session, text: '礼拜几可以上线' });
  await until(() => notices.some((notice) => notice.notice === 'listed' && notice.session === session && notice.summary?.titleBy === 'model'));
  // The turn, the look, the name.
  expect(asked).toEqual(['here', 'here', 'here']);
});

/** Its folder is not where it was. On Windows one that another program looks through right then is moved a little later, as the service does when it starts. */
const movedAside = (home: ReturnType<typeof openHome>, id: string): Promise<boolean> =>
  until(() => {
    if (process.platform === 'win32') settleShelf(home);
    return !existsSync(sessionFolder(home, id).dir);
  }, process.platform === 'win32' ? 25_000 : 0);

describe('a session deleted', () => {
  it('is not found by what was said in it, and is again once it is back; its side questions go with it', async () => {
    const { ask, begin, notices, home } = await setup(() => said('The login times out.'));
    const id = await begin('look at the login');
    await ask({ kind: 'aside', session: id, text: 'and the cookie?' });
    await until(() => notices.some((notice) => notice.notice === 'aside' && notice.line?.kind === 'turn-end'));
    const found = async (): Promise<number> => (await ask<Extract<Response, { hits: unknown }>>({ kind: 'search', query: 'login' })).hits.length;
    await until(async () => (await found()) > 0);
    expect(await ask({ kind: 'delete-session', session: id })).toMatchObject({ removed: true });
    await until(async () => (await found()) === 0);
    expect(existsSync(join(home.root, 'trash', id, 'sides'))).toBe(true);
    await ask({ kind: 'restore-session', session: id });
    await until(async () => (await found()) > 0);
  });

  it('moved aside with its members, out of the list, and back when asked', async () => {
    const { ask, list, begin, home } = await setup((request) => (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead' ? said('Looked.') : request.messages.at(-1)?.role === 'tool' ? said('Done.') : said('', [{ tool: 'member', args: { name: 'api', task: 'Look.' } }])));
    const id = await begin('split it');
    const { members } = await ask<Extract<Response, { members: unknown }>>({ kind: 'members', session: id });
    const member = members[0]!.session;
    /** Asked again while records are still being read, as the window does. */
    const finds = async (): Promise<string[]> => {
      let found = await ask<Extract<Response, { hits: unknown }>>({ kind: 'search', query: 'split' });
      await until(async () => found.reading === undefined || (found = await ask({ kind: 'search', query: 'split' })).reading === undefined);
      return found.hits.map((hit) => hit.session);
    };
    expect(await finds()).toContain(id);
    expect(await ask({ kind: 'delete-session', session: id })).toMatchObject({ ok: true, removed: true });
    expect(await list()).toEqual([]);
    expect(await finds()).toEqual([]);
    expect(await movedAside(home, id)).toBe(true);
    expect(existsSync(join(home.root, 'trash', member, 'records.jsonl'))).toBe(true);
    const gone = await ask<{ deleted: unknown[] }>({ kind: 'deleted-sessions' });
    expect(gone).toMatchObject({ deleted: [{ id, title: 'split it', deleted: expect.any(String) as unknown, until: expect.any(String) as unknown }] });
    expect(gone.deleted).toHaveLength(1);
    // Its tokens were spent all the same.
    const { usage } = await ask<Extract<Response, { usage: unknown }>>({ kind: 'usage' });
    expect(usage.total.tokens).toBeGreaterThan(0);
    expect(await ask({ kind: 'restore-session', session: id })).toMatchObject({ ok: true, summary: { id, title: 'split it' } });
    expect(await list()).toMatchObject([{ id }]);
    expect(await finds()).toContain(id);
    expect((await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session: id })).lines.length).toBeGreaterThan(5);
  });

  it('a side question still being answered beside it ends first, and is moved with it', async () => {
    const wait = held();
    const { ask, begin, home } = await setup((request, signal) => (JSON.stringify(request.messages).includes('by the way') ? wait.answering(request, signal) : said('Done.')));
    const id = await begin('the first');
    const { aside } = await ask<{ aside: string }>({ kind: 'aside', session: id, text: 'by the way' });
    expect(await ask({ kind: 'delete-session', session: id })).toMatchObject({ removed: true });
    expect(await movedAside(home, id)).toBe(true);
    const record = readFileSync(join(home.root, 'trash', id, 'sides', aside, 'records.jsonl'), 'utf8');
    expect(record).toContain('"reason":"stopped"');
    expect(await ask({ kind: 'aside-stop', aside })).toMatchObject({ ok: false });
  });

  it('not one at work, nor one another session carries on from: said why, nothing moved', async () => {
    const wait = held();
    const { ask, list, begin, project, notices, home } = await setup((request, signal) => (JSON.stringify(request.messages).includes('hold on') ? wait.answering(request, signal) : said('Done.')));
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'hold on' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.running));
    expect(await ask({ kind: 'delete-session', session })).toMatchObject({ ok: true, removed: false, why: 'running' });
    wait.letGo();
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const first = await begin('the first');
    const { forked } = await ask<{ forked: string }>({ kind: 'fork', session: first, turn: 1 });
    expect(await ask({ kind: 'delete-session', session: first })).toMatchObject({ ok: true, removed: false, why: 'carried', by: [{ id: forked }] });
    expect(existsSync(sessionFolder(home, first).dir)).toBe(true);
    expect((await list()).map((one) => one.id)).toContain(first);
    // With the other gone, it goes.
    expect(await ask({ kind: 'delete-session', session: forked })).toMatchObject({ removed: true });
    expect(await ask({ kind: 'delete-session', session: first })).toMatchObject({ removed: true });
  });

  it('one that was at work leaves the list and stays out of it: what its stopping changed is told after it is gone', async () => {
    const wait = held();
    const { ask, list, project, notices, home } = await setup((request, signal) => wait.answering(request, signal));
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'hold on' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.running));
    // Its folder cannot be moved aside just now, as on Windows while a program that was stopped still holds a file in it.
    writeFileSync(join(home.root, 'trash'), '');
    const before = notices.length;
    expect(await ask({ kind: 'delete-session', session, stop: true })).toMatchObject({ removed: true });
    const after = notices.length;
    // What changed is told together, a few times a second: long enough for the next of them.
    await until(() => notices.slice(after).some((notice) => notice.notice === 'listed' && notice.session === session), 1500).catch(() => undefined);
    const told = notices.slice(before).flatMap((notice) => (notice.notice === 'listed' && notice.session === session ? [notice.summary] : []));
    expect(told.length).toBeGreaterThan(0);
    expect(told.at(-1)).toBeUndefined();
    expect(existsSync(sessionFolder(home, session).dir)).toBe(true);
    expect(await list()).toEqual([]);
    // Back, it is told of as any other.
    expect(await ask({ kind: 'restore-session', session })).toMatchObject({ summary: { id: session } });
    wait.letGo();
  });

  it('one at work, when the person said to stop it: its turn is over by their hand, and it is back as it stopped', async () => {
    const wait = held();
    const { ask, begin, project, notices } = await setup((request, signal) => (JSON.stringify(request.messages).includes('hold on') ? wait.answering(request, signal) : said('Done.')));
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'hold on' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.running));
    expect(await ask({ kind: 'delete-session', session, stop: true })).toMatchObject({ ok: true, removed: true });
    // Its folder may follow later where a program that has just been stopped still holds a file in it, as on Windows.
    expect(await ask({ kind: 'deleted-sessions' })).toMatchObject({ deleted: [{ id: session }] });
    await ask({ kind: 'restore-session', session });
    const { lines } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session });
    expect(lines.findLast((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'stopped' });
    // One that stays all the same goes on with what it does.
    const first = await begin('the first');
    await ask({ kind: 'fork', session: first, turn: 1 });
    const turns = (): number => notices.filter((notice) => notice.notice === 'turn' && notice.session === first).length;
    await ask({ kind: 'send', session: first, text: 'hold on' });
    const before = turns();
    expect(await ask({ kind: 'delete-session', session: first, stop: true })).toMatchObject({ removed: false, why: 'carried' });
    expect(turns()).toBe(before);
    wait.letGo();
  });
});

describe('projects', () => {
  it('the folders added beside one are said with it, as the last session in it has them', async () => {
    const { root, project, ask, begin } = await setup(() => said('Done.'));
    const [api, docs] = ['api', 'docs'].map((name) => join(root, name));
    for (const folder of [api!, docs!]) mkdirSync(folder);
    const folders = async () => (await ask<{ projects: readonly { folders?: readonly string[] }[] }>({ kind: 'projects' })).projects[0]!.folders?.map((path) => basename(path));
    const one = await begin('one', project);
    expect(await folders()).toBeUndefined();
    await ask({ kind: 'folders', session: one, add: api });
    await ask({ kind: 'folders', session: one, add: docs });
    expect(await folders()).toEqual(['api', 'docs']);
    await ask({ kind: 'folders', session: one, remove: realpathSync.native(api!) });
    expect(await folders()).toEqual(['docs']);
  });

  it('those worked in, the latest first; pinned; taken out until worked in again; a folder that is gone is said', async () => {
    const { root, project, ask, begin } = await setup(() => said('Done.'));
    const other = join(root, '商店 2');
    mkdirSync(other);
    await begin('one', project);
    await begin('two', other);
    const projects = async () => (await ask<{ projects: readonly { path: string; there: boolean; sessions: number; last?: string; pinned?: string }[] }>({ kind: 'projects' })).projects;
    const names = async () => (await projects()).map((one) => basename(one.path));
    expect(await names()).toEqual(['商店 2', 'project']);
    expect((await projects())[0]).toMatchObject({ there: true, sessions: 1, last: expect.any(String) as unknown });
    const path = (await projects())[1]!.path;
    await ask({ kind: 'keep-project', project: path, pinned: true });
    expect(await names()).toEqual(['project', '商店 2']);
    await ask({ kind: 'keep-project', project: path, removed: true });
    expect(await names()).toEqual(['商店 2']);
    await begin('three', project);
    expect(await names()).toEqual(['project', '商店 2']);
    rmSync(other, { recursive: true });
    expect((await projects()).find((one) => one.path.endsWith('商店 2'))).toMatchObject({ there: false });
    // Chosen through a link: the folder itself, once.
    const fresh = join(root, 'fresh');
    mkdirSync(fresh);
    symlinkSync(fresh, join(root, 'link'), 'junction');
    const kept = await ask<{ project: string }>({ kind: 'keep-project', project: join(root, 'link'), added: true });
    expect(kept.project).toBe(realpathSync.native(fresh));
    await ask({ kind: 'keep-project', project: fresh, pinned: true });
    expect((await projects()).filter((one) => /fresh|link/.test(one.path))).toMatchObject([{ path: realpathSync.native(fresh), there: true, sessions: 0, pinned: expect.any(String) as unknown }]);
  });
});

describe('schedules, from a face', () => {
  const now = new Date('2026-12-17T10:00:00Z');
  it('made, changed, set aside; when it runs next said; what cannot be used refused with why', async () => {
    const { ask, project } = await setup(() => said('Done.'), { now: () => now });
    const saved = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { name: '夜间测试', task: 'Run the tests.', project, every: { kind: 'day', at: '03:00' }, budget: 5000, timeZone: 'Asia/Shanghai' } });
    expect(saved).toMatchObject({ ok: true, schedule: { name: '夜间测试', when: 'every day at 03:00', next: '2026-12-17T19:00:00.000Z', timeZone: 'Asia/Shanghai' } });
    const { id } = saved.schedule;
    expect(await ask({ kind: 'save-schedule', schedule: id, set: { every: { kind: 'day', at: '09:00' }, lateHours: 3 } })).toMatchObject({ schedule: { id, name: '夜间测试', next: '2026-12-18T01:00:00.000Z', lateHours: 3 } });
    // Every time of the next two days is told with it; of one that is off, or of all while they are paused, none.
    expect((await ask<{ schedule: { soon: readonly string[] } }>({ kind: 'save-schedule', schedule: id, set: {} })).schedule.soon).toEqual(['2026-12-18T01:00:00.000Z', '2026-12-19T01:00:00.000Z']);
    const often = (await ask<{ schedule: { id: string; next: string; soon: readonly string[] } }>({ kind: 'save-schedule', set: { task: 'Look.', project, every: { kind: 'hour', minute: 30 }, budget: 5000 } })).schedule;
    expect([often.soon.length, often.soon[0], often.soon.at(-1)]).toEqual([48, often.next, '2026-12-19T09:30:00.000Z']);
    expect((await ask<{ schedule: object }>({ kind: 'save-schedule', schedule: often.id, set: { paused: true } })).schedule).not.toHaveProperty('soon');
    await ask({ kind: 'all-schedules', paused: true });
    expect((await ask<{ schedules: readonly object[] }>({ kind: 'schedules' })).schedules.some((one) => 'soon' in one || 'next' in one)).toBe(false);
    await ask({ kind: 'all-schedules', paused: false });
    await ask({ kind: 'remove-schedule', schedule: often.id });
    // Read-only, or as every other: the one is kept, the other is nothing kept.
    expect(await ask({ kind: 'save-schedule', schedule: id, set: { mode: 'read-only' } })).toMatchObject({ schedule: { id, mode: 'read-only' } });
    expect((await ask<{ schedule: object }>({ kind: 'save-schedule', schedule: id, set: { mode: null } })).schedule).not.toHaveProperty('mode');
    expect(await ask({ kind: 'save-schedule', set: { task: 'Look.', project, every: { kind: 'day', at: '03:00' }, budget: 5000, mode: 'read-only' } })).toMatchObject({ schedule: { mode: 'read-only' } });
    const aside = await ask<{ schedule: object }>({ kind: 'save-schedule', schedule: id, set: { paused: true } });
    expect(aside).toMatchObject({ schedule: { paused: now.toISOString() } });
    expect(aside.schedule).not.toHaveProperty('next');
    const bad = async (set: object) => (await ask<{ error: string }>({ kind: 'save-schedule', set: { task: 't', project, every: { kind: 'day', at: '03:00' }, budget: 1, ...set } })).error;
    expect(await bad({ task: ' ' })).toBe('say what each run is to do');
    expect(await bad({ project: '/nowhere/at/all' })).toBe('the project /nowhere/at/all is not there');
    expect(await bad({ every: { kind: 'day', at: '25:00' } })).toBe('at is a time of day, like 09:00');
    expect(await bad({ every: { kind: 'once', at: '2026-12-17T09:00' }, timeZone: 'UTC' })).toBe('by that it never runs from now on');
    expect(await bad({ budget: 0 })).toBe('the budget is a whole number of tokens above zero');
    expect(await bad({ timeZone: 'Mars/Base' })).toBe('there is no time zone Mars/Base');
    expect(await bad({ mode: 'trust' })).toBe('a schedule may be set read-only, nothing else');
    expect(await ask({ kind: 'when-next', every: { kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=9;BYMINUTE=0' }, timeZone: 'UTC' })).toMatchObject({ next: ['2026-12-18T09:00:00.000Z', '2026-12-21T09:00:00.000Z', '2026-12-22T09:00:00.000Z'] });
    expect(await ask({ kind: 'when-next', every: { kind: 'rule', rule: 'FREQ=DAILY;BYHOUR=9' } })).toMatchObject({ next: [], bad: 'say the minute: BYMINUTE' });
  });

  it('run now: a session of its own, by its name, its times left as they are; its runs with how each ended', async () => {
    const { ask, project, notices, host, list } = await setup((request) => (request.messages.at(-1)?.role === 'tool' ? said('Done.') : said('', [{ tool: 'shell', args: { command: 'true', unconfined: true } }])), { now: () => now });
    const { schedule } = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task: 'Run the tests.\nAll of them.', project, every: { kind: 'day', at: '03:00' }, budget: 5000 } });
    const { ran } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule: schedule.id });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(await list()).toMatchObject([{ id: ran, title: 'Run the tests.', titleBy: 'schedule', last: { by: 'schedule', state: 'done' } }]);
    expect((await ask<Extract<Response, { schedules: unknown }>>({ kind: 'schedules' })).schedules[0]).not.toHaveProperty('last');
    rmSync(project, { recursive: true });
    await host.tick(new Date('2026-12-18T04:00:00Z'));
    const { runs } = await ask<{ runs: readonly object[] }>({ kind: 'schedule-runs', schedule: schedule.id });
    expect(runs).toMatchObject([
      { schedule: schedule.id, due: '2026-12-18T03:00:00.000Z', why: `the project ${project} is not there` },
      { schedule: schedule.id, session: ran, state: 'done', tokens: 22, ms: expect.any(Number) as unknown, refused: 1 },
    ]);
    expect(runs[1]).not.toHaveProperty('due');
    expect(await ask({ kind: 'run-schedule', schedule: 'nope' })).toMatchObject({ ok: false, error: 'there is no schedule nope' });
  });

  it('the last run of every schedule in one answer: none for one that never ran, none of one taken away', async () => {
    const { ask, project, notices } = await setup(() => said('Done.'), { now: () => now });
    const add = async (task: string): Promise<string> => (await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task, project, every: { kind: 'day', at: '03:00' }, budget: 5000 } })).schedule.id;
    const [tests, links, never, gone] = [await add('Run the tests.'), await add('Look at the links.'), await add('Not yet.'), await add('Taken away.')];
    const run = async (schedule: string): Promise<string> => {
      const ended = (): number => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
      const before = ended();
      const { ran } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule });
      await until(() => ended() > before);
      return ran;
    };
    await run(tests);
    await run(gone);
    const first = await run(links);
    const last = await run(tests);
    await ask({ kind: 'remove-schedule', schedule: gone });
    const lasts = async () => (await ask<Extract<Response, { runs: unknown }>>({ kind: 'schedule-runs' })).runs;
    const answered = await lasts();
    expect(answered.map((one) => [one.schedule, one.session, one.state, one.tokens])).toEqual([[tests, last, 'done', 11], [links, first, 'done', 11]]);
    expect(answered.some((one) => one.schedule === never)).toBe(false);
    // Gone on with by the person since: how the run itself went stays as it was.
    await ask({ kind: 'open', session: last });
    const before = notices.length;
    expect(await ask({ kind: 'send', session: last, text: 'And the other ones?' })).toMatchObject({ ok: true });
    await until(() => notices.slice(before).some((notice) => notice.notice === 'turn' && !notice.running));
    expect(await lasts()).toEqual(answered);
  });

  it('how a run came out is written down as it ends, with its last words: asked for later, no session is read', async () => {
    const answers = [said('', [{ tool: 'shell', args: { command: 'true' } }]), said('All **412** pass.\n\n- one was slow'), said('Yes, the others too.')];
    const { ask, project, notices, home } = await setup(() => answers.shift()!, { now: () => now });
    const { schedule } = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task: 'Run the tests.', project, every: { kind: 'day', at: '03:00' }, budget: 5000 } });
    const ended = (): number => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
    const { ran } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule: schedule.id });
    await until(() => ended() >= 1);
    const end = { session: ran, ended: now.toISOString(), state: 'done', tokens: 22, ms: 0, said: 'All 412 pass. one was slow' };
    expect(readRuns(home)).toEqual([{ schedule: schedule.id, name: 'Run the tests.', at: now.toISOString(), session: ran, end }]);
    // What the person goes on with there is theirs, and changes nothing of it.
    await ask({ kind: 'open', session: ran });
    await ask({ kind: 'send', session: ran, text: 'And the other ones?' });
    await until(() => ended() >= 2);
    expect(readRuns(home)).toEqual([expect.objectContaining({ end })]);
    const runs = async () => (await ask<Extract<Response, { runs: unknown }>>({ kind: 'schedule-runs', schedule: schedule.id })).runs;
    const { ended: _, ...kept } = end;
    expect(await runs()).toEqual([{ schedule: schedule.id, name: 'Run the tests.', at: now.toISOString(), ...kept }]);
    // Its session is gone: what came of it stays, and there is nothing to open.
    rmSync(sessionFolder(home, ran).dir, { recursive: true });
    expect(await runs()).toEqual([{ schedule: schedule.id, name: 'Run the tests.', at: now.toISOString(), ...kept, gone: true }]);
  });

  it('a run whose last answer named a step that was not done: so it is told in the list of runs, of sessions and of what ended', async () => {
    const { ask, project, notices, home } = await setup(() => said('Let me run the tests.'), { now: () => now });
    const { schedule } = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task: 'Run the tests.', project, every: { kind: 'day', at: '03:00' }, budget: 5000 } });
    await ask<{ ran: string }>({ kind: 'run-schedule', schedule: schedule.id });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(notices.findLast((notice) => notice.notice === 'turn')).toMatchObject({ end: { reason: 'done', left: 'named' } });
    expect(readRuns(home)[0]!.end).toMatchObject({ state: 'done', left: 'named' });
    expect((await ask<Extract<Response, { runs: unknown }>>({ kind: 'schedule-runs', schedule: schedule.id })).runs).toMatchObject([{ state: 'done', left: 'named' }]);
    expect((await ask<Extract<Response, { sessions: unknown }>>({ kind: 'sessions' })).sessions[0]!.last).toMatchObject({ state: 'done', left: 'named' });
    expect((await ask<Extract<Response, { report: unknown }>>({ kind: 'report', since: '2026-12-01T00:00:00.000Z' })).report[0]!.turns).toMatchObject([{ state: 'done', left: 'named' }]);
  });

  it('the runs of a home from before: read from their sessions once, and written down then', async () => {
    const { ask, project, notices, home, open, asking } = await setup(() => said('Done.'), { now: () => now });
    const { schedule } = await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task: 'Run the tests.', project, every: { kind: 'day', at: '03:00' }, budget: 5000 } });
    const { ran } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule: schedule.id });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    // As it was written then: a line for each run, and nothing of how it went.
    const file = join(home.root, 'schedule-runs.jsonl');
    const before = readFileSync(file, 'utf8').split('\n').filter((line) => line.includes('"schedule"')).join('\n');
    writeFileSync(file, `${before}\n${JSON.stringify({ schedule: schedule.id, name: 'Run the tests.', at: '2026-12-16T03:00:00.000Z', session: '20261216T030000Z-gone' })}\n`);
    const later = asking(open());
    const { runs } = await later<Extract<Response, { runs: unknown }>>({ kind: 'schedule-runs', schedule: schedule.id });
    expect(runs).toMatchObject([{ session: '20261216T030000Z-gone', gone: true }, { session: ran, state: 'done', tokens: 11, said: 'Done.' }]);
    expect(readRuns(home).map((run) => run.end?.state)).toEqual([undefined, 'done']);
    expect(readFileSync(file, 'utf8').startsWith(before)).toBe(true);
  });

  it('the days before today in one answer: how many runs of each task came out how, by the person\'s day', async () => {
    const { ask, project, home } = await setup(() => said('Done.'), { now: () => now });
    const add = async (task: string): Promise<string> => (await ask<{ schedule: { id: string } }>({ kind: 'save-schedule', set: { task, project, every: { kind: 'day', at: '03:00' }, budget: 5000 } })).schedule.id;
    const [tests, links] = [await add('Run the tests.'), await add('Look at the links.')];
    const run = (schedule: string, due: string, state?: 'done' | 'failed', n = 0, left?: 'named'): void => {
      const session = `20261201T000000Z-${String(n)}`;
      noteRun(home, { schedule, due, at: due, ...(state === undefined ? { why: 'sccode was not running then' } : { session }) });
      if (state !== undefined) noteRunEnds(home, [{ session, ended: due, state, ...(left === undefined ? {} : { left }), ms: 1, tokens: 1 }]);
    };
    run(tests, '2026-12-03T23:59:00.000Z', 'done', 1);
    run(tests, '2026-12-04T00:00:00.000Z', 'done', 2);
    run(tests, '2026-12-04T12:00:00.000Z', 'failed', 3);
    run(links, '2026-12-16T03:00:00.000Z');
    run(links, '2026-12-17T03:00:00.000Z', 'done', 5, 'named');
    run(tests, '2026-12-17T03:00:00.000Z', 'done', 4);
    const { runs, days } = await ask<Extract<Response, { runs: unknown }>>({ kind: 'schedule-runs', days: 14 });
    expect(days).toEqual({ [tests]: { '2026-12-04': { done: 1, failed: 1 }, '2026-12-17': { done: 1 } }, [links]: { '2026-12-16': { missed: 1 }, '2026-12-17': { left: 1 } } });
    expect(runs.map((one) => one.schedule)).toEqual([tests, links]);
    // One alone, and the runs of one of its days.
    expect((await ask<Extract<Response, { runs: unknown }>>({ kind: 'schedule-runs', schedule: tests, days: 30 })).days).toEqual({ [tests]: { '2026-12-03': { done: 1 }, '2026-12-04': { done: 1, failed: 1 }, '2026-12-17': { done: 1 } } });
    expect((await ask<Extract<Response, { runs: unknown }>>({ kind: 'schedule-runs', schedule: tests, day: '2026-12-04' })).runs.map((one) => one.state)).toEqual(['failed', 'done']);
  });
});

describe('what is going on', () => {
  it('a session at work: its turn and step, told as it goes on; nothing once it is done', async () => {
    const wait = held();
    let asked = 0;
    const { ask, project, notices } = await setup((request, signal) => ((asked += 1) === 1 ? said('', [{ tool: 'shell', args: { command: 'true' } }]) : wait.answering(request, signal)));
    expect(await ask({ kind: 'doing' })).toMatchObject({ ok: true, doing: {} });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => notices.some((notice) => notice.notice === 'doing' && notice.doing?.step !== undefined));
    expect(await ask({ kind: 'doing' })).toMatchObject({ doing: { [session]: { turn: { n: 1, by: 'person' }, person: { text: 'go' }, step: { tool: 'shell', args: { command: 'true' } } } } });
    // Added while it works: it is what was said last at once, before the turn has it.
    await ask({ kind: 'send', session, text: 'and the docs' });
    expect(await ask({ kind: 'doing' })).toMatchObject({ doing: { [session]: { person: { text: 'and the docs' } } } });
    wait.letGo();
    await until(() => notices.some((notice) => notice.notice === 'doing' && notice.doing === null));
    expect(notices.filter((notice) => notice.notice === 'doing').at(-1)).toEqual({ notice: 'doing', session, doing: null });
    expect(await ask({ kind: 'doing' })).toMatchObject({ doing: {} });
  });

  it('what begins the next turn by itself once it ends; stopped by the person between turns, that it goes on and nothing follows it', async () => {
    let asked = 0;
    const { ask, project, notices } = await setup(() => ((asked += 1) === 1 ? said('', [{ tool: 'shell', args: { command: 'until [ -e go ]; do sleep 0.05; done', background: true, wake: true } }]) : said('It runs.')));
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'go' });
    const told = (): unknown => notices.filter((one) => one.notice === 'doing').at(-1)?.doing;
    await until(() => notices.some((one) => one.notice === 'doing' && one.doing?.awaits !== undefined));
    expect(told()).toMatchObject({ awaits: { members: 0, jobs: 1 }, jobs: 1 });
    await ask({ kind: 'stop', session });
    await until(() => !JSON.stringify(told()).includes('awaits'));
    expect(told()).toMatchObject({ jobs: 1 });
  });

  it('its budget and what each member used in this turn, while it runs; and how the turn went once it is over, the files with their lines, after a restart too', async () => {
    let lead = 0;
    const wait = held();
    const { ask, asking, open, host, project, notices } = await setup((request, signal) => {
      const words = JSON.stringify(request.messages);
      if (words.includes('look at the tests') && !words.includes('Fix the timeout')) return said('Two of them wait too long.');
      lead += 1;
      if (lead === 1) return said('', [{ tool: 'member', args: { name: 'tests', task: 'look at the tests' } }, { tool: 'write', args: { path: 'login.ts', content: 'one\ntwo\n' } }]);
      return lead === 2 ? wait.answering(request, signal) : said('ok');
    });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'budget', session, tokens: 5000 });
    await ask({ kind: 'send', session, text: 'Fix the timeout' });
    type Told = Extract<Response, { doing: unknown }>;
    await until(async () => (await ask<Told>({ kind: 'doing' })).doing[session]?.members?.used !== undefined);
    const now = (await ask<Told>({ kind: 'doing' })).doing[session]!;
    const [member] = Object.keys(now.members!.used!);
    expect(now).toMatchObject({ used: { read: 10, cached: 0, written: 1 }, did: { files: { counts: { write: 1 } } }, members: { all: 1, used: { [member!]: 11 } }, budget: { tokens: 5000, spent: 22 } });
    // Under way: nothing went yet.
    expect(await ask({ kind: 'went', session })).not.toHaveProperty('went');
    wait.letGo();
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.session === session && !notice.running));
    const came = {
      turn: { n: 1, by: 'person' },
      state: 'done',
      did: { files: { counts: { write: 1 } } },
      used: { read: 20, cached: 0, written: 2 },
      members: [{ session: member, name: 'tests', task: 'look at the tests', working: false, ended: 'done', tokens: 11, last: 'Two of them wait too long.' }],
      spent: { [member!]: 11 },
      files: { count: 1, added: 2, removed: 0, first: [{ path: join(realpathSync.native(project), 'login.ts'), added: 2 }] },
      said: 'Done.',
      person: { text: 'Fix the timeout' },
    };
    expect(await ask({ kind: 'went', session })).toMatchObject({ went: { ...came, budget: { tokens: 5000, spent: 33 } } });
    await host.close();
    const again = asking(open());
    // Not opened for it.
    expect(await again({ kind: 'went', session })).toMatchObject({ went: { ...came, files: { ...came.files, known: 'hands' } } });
    expect(await again({ kind: 'went', session: member })).toMatchObject({ ok: false });
  });

  it('the members of a turn that is over stand as they were given their work, as they did while it ran; after a restart too', async () => {
    const names = ['pages', 'tests', 'docs', 'build', 'api', 'login'];
    let lead = 0;
    const { ask, asking, open, host, project, notices } = await setup((request) => {
      if (!JSON.stringify(request.messages).includes('Share it out')) return said('ok');
      return (lead += 1) === 1 ? said('', names.map((name) => ({ tool: 'member', args: { name, task: `look at the ${name}` } }))) : said('Done.');
    });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'Share it out' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.session === session && !notice.running));
    const order = (answer: unknown): readonly string[] => (answer as { went?: { members?: readonly { name: string }[] } }).went?.members?.map((one) => one.name) ?? [];
    const { members } = await ask<Extract<Response, { members: unknown }>>({ kind: 'members', session });
    expect(order(await ask({ kind: 'went', session }))).toEqual(members.map((one) => one.name));
    await host.close();
    expect(order(await asking(open())({ kind: 'went', session }))).toEqual(names);
  });

  it('when it did what: asked for once, told as it goes on, and the same from its record once it is closed', async () => {
    const wait = held();
    let n = 0;
    const { ask, asking, open, host, project, notices } = await setup((request, signal) => {
      n += 1;
      if (n === 1) return said('', [{ tool: 'write', args: { path: 'one.ts', content: 'one\n' } }, { tool: 'read', args: { path: 'missing.ts' } }]);
      return n === 2 ? wait.answering(request, signal) : said('ok');
    });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'trust' });
    type Told = Extract<Response, { track: unknown }>;
    expect(await ask<Told>({ kind: 'track', session, since: 0 })).toMatchObject({ track: [] });
    await ask({ kind: 'send', session, text: 'Begin' });
    const told = (): readonly TrackTurn[] => notices.reduce<readonly TrackTurn[]>((had, one) => (one.notice === 'doing' && one.session === session ? joinedTracks(had, one.track ?? []) : had), []);
    await until(() => told()[0]?.steps.every((one) => one.to !== undefined) === true && told()[0]!.steps.length === 2);
    expect(told()).toMatchObject([{ n: 1, steps: [{ tool: 'write', what: 'one.ts' }, { tool: 'read', what: 'missing.ts', failed: true }] }]);
    expect(told()[0]).not.toHaveProperty('to');
    wait.letGo();
    await until(() => told()[0]?.to !== undefined);
    const { track } = await ask<Told>({ kind: 'track', session, since: 0 });
    expect(told()).toEqual(track);
    expect(await ask<Told>({ kind: 'track', session, since: track[0]!.to! + 1 })).toMatchObject({ track: [] });
    // A turn that is undone goes from the line of a window that is open, too.
    await ask({ kind: 'send', session, text: 'More' });
    await until(() => told()[1]?.to !== undefined);
    await ask({ kind: 'undo', session, to: 1 });
    await until(() => told().length === 1);
    expect(told()).toEqual(track);
    await host.close();
    expect(await asking(open())<Told>({ kind: 'track', session, since: 0 })).toMatchObject({ track });
  });

  it('a command that calls the library: the wait for the person is told as one, and their no is no failure', async () => {
    const call = { tool: 'shell', args: { command: `sccode call web.fetch '{"url":"https://x.example/"}'` } };
    let n = 0;
    const { ask, project, notices } = await setup(() => ((n += 1), n % 2 === 1 ? said('', [call]) : said('Done.')));
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'careful' });
    const WAITED = 400;
    const answered = async (value: boolean) => {
      const before = notices.length;
      await ask({ kind: 'send', session, text: 'Read the page' });
      const questions = (): Extract<Notice, { notice: 'question' }>[] => notices.slice(before).flatMap((notice) => (notice.notice === 'question' ? [notice] : []));
      await until(() => questions().length > 0);
      await new Promise((done) => setTimeout(done, WAITED));
      await ask({ kind: 'answer', question: questions()[0]!.question, value });
      await until(() => notices.slice(before).some((notice) => notice.notice === 'turn' && !notice.running));
      return (await ask<Extract<Response, { track: unknown }>>({ kind: 'track', session, since: 0 })).track.at(-1)!.steps[0]!;
    };
    for (const value of [false, true]) {
      const step = await answered(value);
      expect(step).toMatchObject({ tool: 'web.fetch', what: 'x.example/', held: [[step.at, expect.any(Number)]] });
      expect(step.held![0]![1]! - step.at).toBeGreaterThanOrEqual(WAITED);
      if (!value) expect(step).not.toHaveProperty('failed');
    }
  });
});

describe('what the person lets a session do', () => {
  type Opened = Extract<Response, { lines: unknown }>;
  type At = Awaited<ReturnType<typeof setup>> & { readonly session: string; readonly trust: () => Promise<unknown>; readonly say: (text: string) => Promise<void> };
  const ways: Readonly<Record<string, (at: At) => Promise<unknown>>> = {
    'chosen before anything was said': async ({ trust, say }) => (await trust(), say('one')),
    'chosen after a turn': async ({ trust, say }) => (await say('one'), trust()),
    'chosen after a turn, which is undone': async ({ ask, session, trust, say }) => (await say('one'), await trust(), await say('two'), ask({ kind: 'undo', session, to: 0 })),
    'chosen, and what came before set aside': async ({ ask, session, trust, say }) => (await say('one'), await trust(), await say('two'), await ask({ kind: 'compact', session }), say('three')),
    'chosen, its tab closed and opened again': async ({ ask, session, trust, say }) => (await say('one'), await trust(), await ask({ kind: 'close', session }), ask({ kind: 'open', session })),
    'chosen, and a goal worked on after it': async ({ ask, session, trust, say }) => (await say('one'), await trust(), await ask({ kind: 'goal', session, set: { text: 'Cover it', budget: { turns: 1 }, auto: true } })),
  };
  for (const [way, go] of Object.entries(ways)) {
    it(`${way}: it is so when sccode was left and begins again, and is not asked for a second time`, async () => {
      const its = await setup(() => said('Done.'));
      const { session } = await its.ask<Opened>({ kind: 'open', project: its.project });
      // As the window does with a new one.
      await its.ask({ kind: 'mode', session, mode: 'careful' });
      const say = async (text: string): Promise<void> => {
        const before = its.notices.length;
        await its.ask({ kind: 'send', session, text });
        await until(() => its.notices.slice(before).some((notice) => notice.notice === 'turn' && notice.session === session && !notice.running));
      };
      await go({ ...its, session, say, trust: () => its.ask({ kind: 'mode', session, mode: 'trust' }) });
      await its.host.close();
      const again = its.asking(its.open());
      expect((await again<Opened>({ kind: 'open', session })).mode).toBe('trust');
    });
  }
  it('changed over and over while a turn runs, between turns and as one ends: the last of each is what holds, then and when it begins again', async () => {
    let wait = held();
    const its = await setup((request, signal) => wait.answering(request, signal));
    await its.ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' }, other: { protocol: 'anthropic', model: 'o' } } } });
    const { session } = await its.ask<Opened>({ kind: 'open', project: its.project });
    const modes = ['careful', 'ask', 'trust'] as const;
    /** Pressed one after another, none waited for, as somebody does who clicks to and fro. */
    const pressed = async (times: number, last: (typeof modes)[number], name: string): Promise<void> => {
      const all = Array.from({ length: times }, (_, n) => [its.ask({ kind: 'mode', session, mode: modes[n % 3] }), its.ask({ kind: 'model', session, name: n % 2 === 0 ? 'other' : 'main' })]).flat();
      await Promise.all([...all, its.ask({ kind: 'mode', session, mode: last }), its.ask({ kind: 'model', session, name })]);
    };
    const now = async (ask: typeof its.ask) => (({ mode, model }) => [mode, model])(await ask<Opened>({ kind: 'open', session }));
    for (const [turn, last, name] of [[1, 'trust', 'other'], [2, 'careful', 'main'], [3, 'trust', 'other']] as const) {
      wait = held();
      const before = its.notices.length;
      const ended = (): boolean => its.notices.slice(before).some((notice) => notice.notice === 'turn' && notice.session === session && !notice.running);
      void its.ask({ kind: 'send', session, text: String(turn) });
      await pressed(7, modes[turn % 3]!, 'main');
      await until(() => its.notices.slice(before).some((notice) => notice.notice === 'turn' && notice.session === session && notice.running));
      const more = pressed(20, last, name);
      wait.letGo();
      await more;
      expect(await now(its.ask)).toEqual([last, name === 'main' ? 'main (m)' : 'other (o)']);
      await until(ended);
      expect(await now(its.ask)).toEqual([last, name === 'main' ? 'main (m)' : 'other (o)']);
    }
    await its.host.close();
    expect(await now(its.asking(its.open()) as typeof its.ask)).toEqual(['trust', 'other (o)']);
  });
  it('chosen while a turn runs, and sccode is gone before that has ended', async () => {
    const wait = held();
    const its = await setup(wait.answering);
    const { session } = await its.ask<Opened>({ kind: 'open', project: its.project });
    await its.ask({ kind: 'mode', session, mode: 'careful' });
    void its.ask({ kind: 'send', session, text: 'one' });
    await until(() => its.notices.some((notice) => notice.notice === 'turn' && notice.session === session && notice.running));
    await its.ask({ kind: 'mode', session, mode: 'trust' });
    // The record as the disk has it now, put back once this host is gone.
    const record = sessionFolder(its.home, session).records;
    const cut = readFileSync(record);
    wait.letGo();
    await its.host.close();
    writeFileSync(record, cut);
    expect((await its.asking(its.open())<Opened>({ kind: 'open', session })).mode).toBe('trust');
  });
});

describe('how the last turn went', () => {
  it('cut off in the middle and not opened since: what it did until then, and that it can go on', async () => {
    const wait = held();
    const { ask, asking, open, host, home, project, notices } = await setup((request, signal) => (request.messages.length > 2 ? wait.answering(request, signal) : said('First I look.', [{ tool: 'write', args: { path: 'a.txt', content: 'x' } }])));
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'Write it' });
    await until(() => existsSync(join(project, 'a.txt')));
    const record = sessionFolder(home, session).records;
    await until(() => readFileSync(record, 'utf8').includes('"kind":"result"'));
    // As the disk has it when the power goes: up to the step's end, and no end of the turn.
    const until1 = readFileSync(record, 'utf8').split('\n').filter((line) => line !== '');
    wait.letGo();
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.session === session && !notice.running));
    await host.close();
    const cut = until1.slice(0, until1.findIndex((line) => line.includes('"kind":"result"')) + 1);
    writeFileSync(record, `${cut.join('\n')}\n`);
    const answer = await asking(open())({ kind: 'went', session });
    expect(answer).toMatchObject({ went: { state: 'lost', cut: true, over: (JSON.parse(cut.at(-1)!) as { at: string }).at, did: { files: { counts: { write: 1 } } }, said: 'First I look.' } });
    // It was read, and stays as it was.
    expect(readFileSync(record, 'utf8').trimEnd().split('\n')).toEqual(cut);
  });
});

describe('a file of the person\'s that cannot be read', () => {
  it('the sessions are listed all the same, and a change says why it was not made', async () => {
    const { ask, begin, list, home } = await setup(() => said('Done.'));
    const id = await begin('hello');
    writeFileSync(join(home.root, 'shelf.json'), 'broken');
    expect(await list()).toMatchObject([{ id, title: 'hello' }]);
    expect(await ask({ kind: 'keep-session', session: id, pinned: true })).toMatchObject({ ok: false, error: expect.stringContaining('shelf.json is not valid JSON') as unknown });
  });
});
