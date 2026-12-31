/** Learning by itself: when it begins, what the session is told and can do, when it makes way, and what is kept of it. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, sep } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import type { Confinement, Places } from '@sccode/hands';
import { changeSettings, growthNow, keepGrowth, openHistory, openHome, placeFar, readGrowth, readRecord, readSchedules, readShelf, sessionFolder, type LearntLine } from '@sccode/home/store';
import type { Answer, Request as ModelRequest } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { openHost, type Host, type HostSetup } from './host.ts';
import { IDLE_MS, LEAST_TOKENS, openLearner, type LearnerSetup } from './learner.ts';
import type { Notice, Request, Response as Given } from './protocol.ts';
import type { FoundView, LearningView, LimbView } from './requests/learning.ts';
import { noticeSkills } from './aside.ts';
import { runsOf } from './asitwas.ts';
import { findSkills, usable } from './skills.ts';
import { asCrashed, LONG_MS, pastSession, posixShell, until as came } from './testing.ts';
import { noteSpent } from './usage.ts';

vi.setConfig({ testTimeout: atLeast(60_000) });

/** A run starts some fifty programs one after another (git, the shell, `sccode`): a second or two here, several beside other files. */
const until = (is: () => boolean | Promise<boolean>): Promise<unknown> => came(is, LONG_MS);

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, cost = 100): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: cost, out: 0 }, finish: 'end' });
const calls = (...all: readonly { readonly tool: string; readonly args: unknown }[]): Answer => ({ said: [], calls: all, cost: { in: 100, out: 0 }, finish: 'calls' });
const shell = (command: string): Answer => calls({ tool: 'shell', args: { command } });
type Step = Answer | ((request: ModelRequest, signal: AbortSignal) => Answer | Promise<Answer>);

const textsOf = (request: ModelRequest): string[] => request.messages.flatMap((message) => message.parts.flatMap((part) => (part.type === 'text' ? [part.text] : [])));
const isLearning = (request: ModelRequest): boolean => textsOf(request).some((text) => /^(?:This is idle time|The person asked for this now)/.test(text));
/** What it is told where no command of its runs. */
const NONE_RUN = 'No command runs here but `sccode` calls: nothing on this computer keeps a command from the network. read reads files and folders.';
const skill = (name: string, more = '', steps = 'Steps.'): string => `---\nname: ${name}\ndescription: What ${name} does.\n${more}---\n\n${steps}\n`;

function world(had: { readonly steps?: readonly Step[]; readonly mains?: boolean | undefined; readonly settings?: Record<string, unknown>; readonly past?: boolean; readonly root?: string; readonly host?: Partial<HostSetup> } = {}) {
  const root = had.root ?? realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-learner-')));
  if (had.root === undefined) made.push(root);
  const project = join(root, 'shop');
  mkdirSync(project, { recursive: true });
  const at = join(root, '.sccode');
  const home = openHome(at, '- First.\n');
  writeFileSync(join(home.root, 'settings.json'), JSON.stringify({ memory: { keep: false, look: false }, ...(had.settings === undefined ? {} : { learning: had.settings }) }));
  const clock = { at: Date.parse('2026-12-28T10:00:00Z') };
  const power: { on: boolean | undefined } = { on: 'mains' in had ? had.mains : true };
  /** A session of the person's that was, a turn a minute from `minutes` ago on; the last one stopped by them. */
  const past = (id: string, minutes: number, turns: readonly string[], stopped = true, where = project): void => {
    const when = (n: number): string => new Date(clock.at - (minutes - n) * 60_000).toISOString();
    const session = pastSession(home, id, { kind: 'session', at: when(0), format: 1, id, project: where, app: 'test', parent: null, from: null });
    for (const [k, words] of turns.entries()) {
      const n = k + 1;
      session.append({ kind: 'turn-start', at: when(k), n, after: k, by: 'person' });
      session.append({ kind: 'said', at: when(k), who: 'person', text: words });
      session.append({ kind: 'said', at: when(k), who: 'agent', text: '已完成。' });
      session.append({ kind: 'turn-end', at: when(k), n, ...(stopped && n === turns.length ? { reason: 'stopped' as const, by: 'person' as const } : { reason: 'done' as const }) });
    }
    session.close();
  };
  if (had.past !== false && had.root === undefined) past('20261227T100000Z-aaaa', 24 * 60, ['看一下订单', '生成发布说明并发给我']);
  const steps: Step[] = [...(had.steps ?? [])];
  const asked: ModelRequest[] = [];
  const answers: Step[] = [];
  const notices: Notice[] = [];
  const host = openHost(
    {
      home: at,
      confinement: notShutIn,
      connect: () => ({
        model: {
          async ask(request, signal) {
            const learns = isLearning(request);
            if (learns) asked.push(request);
            const next = (learns ? steps : answers).shift() ?? said('Nothing to learn.');
            return typeof next === 'function' ? next(request, signal) : next;
          },
        },
      }),
      shell: posixShell,
      env: process.env,
      timeZone: 'UTC',
      now: () => new Date(clock.at),
      scheduleEveryMs: 10,
      onMains: async () => power.on,
      ...had.host,
    },
    (notice) => notices.push(notice),
  );
  hosts.push(host);
  let id = 0;
  const ask = async <R = Given>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  const view = async (): Promise<LearningView> => (await ask<{ learning: LearningView }>({ kind: 'learning' })).learning;
  const learnt = (): LearntLine[] => readGrowth(home).filter((line): line is LearntLine => line.kind === 'learnt');
  const sessionsBegun = (): string[] => readGrowth(home).flatMap((line) => (line.kind === 'learning' ? [line.session] : []));
  const linesOf = (session: string) => readRecord(sessionFolder(home, session)).lines;
  /** What came back of the calls of a session, in order. */
  const results = (session: string): string[] => linesOf(session).flatMap((line) => (line.kind === 'result' && !line.call.slice(1).includes('.', line.call.indexOf('.'))  ? [line.text ?? ''] : []));
  const beats = (): Promise<void> => new Promise((wait) => setTimeout(wait, 120));
  const later = (ms: number): void => void (clock.at += ms);
  const ready = async (): Promise<void> => void (await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } }));
  return { root, project, home, host, clock, power, past, steps, asked, answers, notices, ask, view, learnt, sessionsBegun, linesOf, results, beats, later, ready };
}

/** A step that holds until it is let go of, or the turn is stopped. */
function held() {
  let go: (answer: Answer) => void = () => undefined;
  const until = new Promise<Answer>((done) => (go = done));
  const step = (_request: ModelRequest, signal: AbortSignal): Promise<Answer> => Promise.race([until, new Promise<Answer>((_, no) => signal.addEventListener('abort', () => no(new Error('stopped')), { once: true }))]);
  return { step, go };
}

describe('when it begins by itself', () => {
  it('some time after the person\'s last turn, plugged in, with something new in the account: once for the same account', async () => {
    const { ready, view, later, beats, learnt, sessionsBegun, home, past, notices, linesOf, project, asked, ask } = world();
    expect((await view()).waits).toBe('model');
    await ready();
    expect(await view()).toMatchObject({ on: true, web: false, cap: 400_000, spent: 0, runs: [], waits: 'recent', watch: [{ words: '生成发布说明并发给我', why: 'stopped', times: 1, sessions: ['20261227T100000Z-aaaa'], project }] });
    await beats();
    expect(sessionsBegun()).toEqual([]);
    later(IDLE_MS);
    await until(() => learnt().length === 1);
    const [session] = sessionsBegun() as [string];
    expect(readShelf(home).sessions[session]).toMatchObject({ title: '自行学习', titleBy: 'learning', learning: true });
    expect(linesOf(session).find((line) => line.kind === 'turn-start')).toMatchObject({ by: 'schedule' });
    expect(learnt()[0]).toMatchObject({ session, by: 'app', web: false, ended: 'finished', made: [], dropped: 0, tokens: 100 });
    expect(await view()).toMatchObject({ spent: 100, waits: 'nothing', runs: [{ session, tokens: 100, made: [], dropped: 0, ended: 'finished' }] });
    // The face that tells the person a turn is over is told that none of theirs was.
    expect(notices.filter((one) => one.notice === 'turn' && one.session === session && !one.running)).toMatchObject([{ end: { reason: 'done' }, learns: true }]);
    // Nothing came of it: nothing is said of it when the person is back.
    expect((await ask<{ report: readonly { id: string }[] }>({ kind: 'report', since: '2026-12-28T00:00:00.000Z' })).report).toEqual([]);
    expect(notices.filter((one) => one.notice === 'learning').length).toBeGreaterThanOrEqual(2);
    // The same account is not begun with again; what happens anew is.
    later(3 * 3600_000);
    await beats();
    expect(learnt()).toHaveLength(1);
    past('20261228T100000Z-bbbb', 60, ['部署到测试环境']);
    later(IDLE_MS);
    await until(() => learnt().length === 2);
    const words = textsOf(asked.at(-1)!).find((text) => text.startsWith('This is idle time'))!;
    expect(words).toContain('The last time was 2026-12-28 10:20: it finished. Since then the person took 1 turn in 1 project');
    expect(words).toMatch(/- new · stopped by the person: 部署到测试环境/);
    expect(words).toMatch(/\n- stopped by the person: 生成发布说明并发给我/);
  });

  it('not on battery, nor where that cannot be told, and it says which; not turned off, nor with its tokens of the day spent', async () => {
    const { ready, view, later, beats, sessionsBegun, power, ask, learnt } = world({ mains: undefined });
    await ready();
    later(IDLE_MS);
    await beats();
    expect((await view()).waits).toBe('power');
    power.on = false;
    later(10 * 60_000);
    expect((await view()).waits).toBe('battery');
    // With fewer than one needs none would ever begin: refused whole, and why.
    for (const cap of [LEAST_TOKENS - 1, 0, LEAST_TOKENS + 0.5]) expect(await ask({ kind: 'learning-set', on: false, cap })).toMatchObject({ ok: false, error: 'the tokens a day are a whole number of at least 60,000: with fewer left none is begun' });
    expect((await ask<{ learning: LearningView }>({ kind: 'learning-set', cap: LEAST_TOKENS })).learning).toMatchObject({ on: true, cap: LEAST_TOKENS, least: LEAST_TOKENS, waits: 'battery' });
    expect((await ask<{ learning: LearningView }>({ kind: 'learning-set', on: false, cap: 200_000 })).learning).toMatchObject({ on: false, cap: 200_000 });
    expect(await view()).not.toHaveProperty('waits');
    power.on = true;
    later(10 * 60_000);
    await beats();
    expect(sessionsBegun()).toEqual([]);
    // Asked for by the person it begins all the same.
    await ask({ kind: 'learn-now' });
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ by: 'person' });
  });

  it('counted from the person\'s turns, their beginning and their end: what a schedule runs meanwhile puts nothing off', async () => {
    const { ready, home, project, later, ask, linesOf, view, sessionsBegun, host, answers, beats } = world();
    await ready();
    writeFileSync(join(home.root, 'schedules.json'), JSON.stringify([{ id: 's-1', project, task: '看一下构建', every: { kind: 'hour', minute: 0 }, budget: 50_000, created: '2026-12-27T00:00:00.000Z' }]));
    const runs = async (): Promise<void> => {
      const { ran } = await ask<{ ran: string }>({ kind: 'run-schedule', schedule: 's-1' });
      await until(() => linesOf(ran).some((line) => line.kind === 'turn-end') && !host.atWork());
    };
    const answer = held();
    answers.push(answer.step);
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: '继续' });
    later(IDLE_MS + 60_000);
    await beats();
    expect((await view()).waits).toBe('busy');
    answer.go(said('已完成。'));
    await until(() => linesOf(session).some((line) => line.kind === 'turn-end') && !host.atWork());
    expect((await view()).waits).toBe('recent');
    later(15 * 60_000);
    await runs();
    await beats();
    expect([(await view()).waits, sessionsBegun()]).toEqual(['recent', []]);
    later(5 * 60_000);
    await until(() => sessionsBegun().length === 1);
  });

  it('a question that waits for the person holds it back, as a session at work does', async () => {
    const { ready, project, later, ask, view, sessionsBegun, answers, beats, notices } = world();
    await ready();
    answers.push(calls({ tool: 'ask', args: { question: '哪一个？' } }));
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: '继续' });
    await until(() => notices.some((one) => one.notice === 'question'));
    later(3 * IDLE_MS);
    await beats();
    expect([(await view()).waits, sessionsBegun()]).toEqual(['busy', []]);
  });

  it('the computer woke: someone may have just come back, and the time is counted from there', async () => {
    const real = Date.now;
    let slept = 0;
    const clocks = vi.spyOn(Date, 'now').mockImplementation(() => real() + slept);
    try {
      const { ready, later, beats, view, sessionsBegun } = world();
      await ready();
      await beats();
      slept += 8 * 3600_000;
      later(8 * 3600_000);
      await beats();
      // Past the two minutes everything waits after a sleep.
      for (let n = 0; n < 2; n += 1) {
        slept += 80_000;
        later(80_000);
        await beats();
      }
      expect([(await view()).waits, sessionsBegun()]).toEqual(['recent', []]);
      later(IDLE_MS);
      await until(() => sessionsBegun().length === 1);
    } finally {
      clocks.mockRestore();
    }
  });

  it('one that broke off is what it says, not that there is no model; it is tried again the day after', async () => {
    let broken = true;
    const refused = { failure: 'unavailable', kind: 'key', message: 'the key was refused (401)' } as unknown as Answer;
    const { ready, later, beats, view, learnt, sessionsBegun } = world({ steps: Array.from({ length: 30 }, () => () => (broken ? refused : said('Nothing to learn.'))) });
    await ready();
    later(IDLE_MS);
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ ended: 'failed' });
    broken = false;
    later(3 * 3600_000);
    await beats();
    expect([(await view()).waits, sessionsBegun().length]).toEqual(['failed', 1]);
    later(11 * 3600_000);
    await until(() => learnt().length === 2);
    expect(learnt()[1]).toMatchObject({ ended: 'finished', by: 'app' });
  });

  it('nothing in the account, or nothing left of the day: it does not begin', async () => {
    const nothing = world({ past: false });
    await nothing.ready();
    nothing.later(IDLE_MS);
    await nothing.beats();
    expect((await nothing.view()).waits).toBe('nothing');
    expect(nothing.sessionsBegun()).toEqual([]);
    expect(await nothing.ask({ kind: 'learn-now' })).toMatchObject({ ok: false, error: 'there is no project to learn from' });

    const { ready, later, learnt, beats, view, past, ask } = world({ settings: { cap: 100_000 }, steps: [() => ({ ...shell('sccode call notes.none'), cost: { in: 99_000, out: 2000 } }), said('Not reached.')] });
    await ready();
    later(IDLE_MS);
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ ended: 'budget', tokens: 101_000 });
    later(10 * 60_000);
    past('20261228T100000Z-bbbb', 5, ['部署到测试环境']);
    later(IDLE_MS);
    await beats();
    expect((await view()).waits).toBe('spent');
    expect(await ask({ kind: 'learn-now' })).toMatchObject({ ok: false, error: 'what learning may use today is spent' });
    // Another day has its own.
    later(24 * 3600_000);
    await until(() => learnt().length === 2);
  });

  it('what came up only on a server, or in a project that is gone, is neither watched nor begun with; the account has it all the same', async () => {
    const { root, home, project, ready, later, beats, view, sessionsBegun, past, ask, learnt, results, linesOf } = world({ past: false, steps: [shell('sccode call growth.account'), said('Nothing.')] });
    const on = (server: string): string => placeFar(home, { server, to: `ann@${server}.example`, added: '2026-12-01T00:00:00.000Z' }, '/srv/shop').project;
    const [web, db] = [on('web'), on('db')];
    past('20261227T100000Z-aaaa', 24 * 60, ['重启服务'], true, web);
    past('20261227T110000Z-bbbb', 23 * 60, ['看一下订单'], false);
    past('20261227T120000Z-cccc', 22 * 60, ['部署到测试环境'], true, join(root, 'gone'));
    // The same step failed on both servers: it is of no one project, and of none here.
    for (const [n, where] of [web, db].entries()) {
      const id = `20261227T1${String(3 + n)}0000Z-dddd`;
      const at = `2026-12-27T1${String(3 + n)}:00:00.000Z`;
      const session = pastSession(home, id, { kind: 'session', at, format: 1, id, project: where, app: 'test', parent: null, from: null });
      session.append({ kind: 'turn-start', at, n: 1, after: 0, by: 'person' });
      session.append({ kind: 'said', at, who: 'person', text: '构建' });
      session.append({ kind: 'call', at, id: 'c1.1', tool: 'shell', args: { command: 'npm run build' } });
      session.append({ kind: 'result', at, call: 'c1.1', ok: false, text: 'npm error Missing script: "build"\n(exit code 1)', ms: 5 });
      session.append({ kind: 'turn-end', at, n: 1, reason: 'done' });
      session.close();
    }
    await ready();
    later(IDLE_MS);
    await beats();
    expect(await view()).toMatchObject({ waits: 'nothing', watch: [] });
    expect(sessionsBegun()).toEqual([]);
    expect(await ask({ kind: 'learn-now' })).toMatchObject({ ok: false, error: 'there is no project to learn from' });

    past('20261228T100000Z-eeee', 30, ['生成发布说明并发给我']);
    later(10 * 60_000);
    await until(() => learnt().length === 1);
    const [session] = sessionsBegun() as [string];
    expect(linesOf(session)[0]).toMatchObject({ project });
    expect((await view()).watch.map(({ words }) => words)).toEqual(['生成发布说明并发给我']);
    const [account] = results(session);
    for (const one of ['重启服务', '部署到测试环境', 'npm run build', '生成发布说明并发给我']) expect(account).toContain(one);
  });

  it('a correction the standing instructions were to change by, once that change is taken back: it begins with it, in the project it came up in', async () => {
    const { root, home, ready, later, past, learnt, sessionsBegun, linesOf, asked } = world();
    const api = join(root, 'api');
    mkdirSync(api);
    past('20261226T100000Z-cccc', 48 * 60, ['价格用分保存'], false, api);
    past('20261228T093000Z-eeee', 30, ['先说结论'], false);
    const rows = ['- 2026-12-26 · correction · 价格用分保存，不用小数 · said "价格用分保存" · from 20261226T100000Z-cccc#1', '- 2026-12-28 · correction · 回答先说结论 · said "先说结论" · from 20261228T093000Z-eeee#1'];
    mkdirSync(home.notes, { recursive: true });
    writeFileSync(join(home.notes, 'person.md'), `${rows.join('\n')}\n`);
    const tried = (n: number, at: string, put: string): void => keepGrowth(home, { kind: 'trial', at, id: `t-${String(n)}`, by: 'program', began: 'gathered', why: 'w', hash: `h${String(n)}`, given: [rows[n]!], lines: [{ put, notes: [0] }] });
    tried(0, '2026-12-26T11:00:00.000Z', '- 价格用分保存。');
    // It learnt while that was on trial, and after the turn the person stopped in the other project.
    keepGrowth(home, { kind: 'learnt', at: '2026-12-27T12:05:00.000Z', session: '20261227T120000Z-dddd', began: '2026-12-27T12:00:00.000Z', by: 'app', web: false, tokens: 100, ended: 'finished', made: [], dropped: 0 });
    keepGrowth(home, { kind: 'verdict', at: '2026-12-28T09:00:00.000Z', trial: 't-0', to: 'back', by: 'ruler', hash: 'h' });
    // The last thing said there is being dealt with: it is not what it begins with.
    tried(1, '2026-12-28T09:31:00.000Z', '- 先说结论。');
    await ready();
    later(IDLE_MS);
    await until(() => learnt().length === 2);
    expect(linesOf(sessionsBegun()[0]!)[0]).toMatchObject({ project: api });
    const words = textsOf(asked[0]!).find((text) => text.startsWith('This is idle time'));
    expect(words).toContain(`\n- new · corrected by the person: 价格用分保存，不用小数 · ${api} · 20261226T100000Z-cccc#1 · a change of the standing instructions was drafted from it, and taken back\n`);
    expect(words).toMatch(/\n- corrected by the person: 回答先说结论 · .*#1 · a change of the standing instructions was drafted from it\n/);
  });

  it('fewer tokens a day than one needs, written in the settings by hand, are what they are, and stay as written', async () => {
    const { ready, later, beats, view, ask, home, sessionsBegun } = world({ settings: { cap: 50_000 } });
    await ready();
    later(IDLE_MS);
    await beats();
    expect(await view()).toMatchObject({ on: true, cap: 50_000, spent: 0, waits: 'spent' });
    expect((await ask<{ learning: LearningView }>({ kind: 'learning-set', web: true })).learning).toMatchObject({ web: true, cap: 50_000 });
    expect(JSON.parse(readFileSync(join(home.root, 'settings.json'), 'utf8'))).toMatchObject({ learning: { cap: 50_000 } });
    expect(sessionsBegun()).toEqual([]);
  });
});

describe('where it cannot begin', () => {
  /** A learner by itself, its beats half a minute apart, and how often it looked, read the records and asked for the mains. */
  async function beating(more: Partial<LearnerSetup> = {}, prepare: (home: ReturnType<typeof openHome>, at: number) => void = () => undefined) {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-learner-')));
    made.push(root);
    const project = join(root, 'shop');
    mkdirSync(project);
    const its = openHome(join(root, '.sccode'), '- First.\n');
    const clock = { at: Date.parse('2026-12-28T10:00:00Z') };
    const seen = { looks: 0, records: 0, mains: 0, opened: 0 };
    const at = '2026-12-27T10:00:00.000Z';
    const session = pastSession(its, '20261227T100000Z-aaaa', { kind: 'session', at, format: 1, id: '20261227T100000Z-aaaa', project, app: 'test', parent: null, from: null });
    session.append({ kind: 'turn-start', at, n: 1, after: 0, by: 'person' });
    session.append({ kind: 'said', at, who: 'person', text: '生成发布说明并发给我' });
    session.append({ kind: 'turn-end', at, n: 1, reason: 'stopped', by: 'person' });
    session.close();
    prepare(its, clock.at);
    const home = new Proxy(its, { get: (of, key) => ((seen.records += key === 'sessions' ? 1 : 0), Reflect.get(of, key) as unknown) });
    const learner = openLearner({
      home,
      history: openHistory(its),
      now: () => new Date(clock.at),
      zone: 'UTC',
      sessions: () => [],
      branches: async () => [],
      commands: false,
      changed: () => undefined,
      ...more,
      model: () => ((seen.looks += 1), more.model?.() ?? true),
      onMains: async () => ((seen.mains += 1), more.onMains === undefined ? true : more.onMains()),
      open: (opening) => ((seen.opened += 1), more.open?.(opening)),
    });
    const beats = async (minutes: number): Promise<typeof seen> => {
      for (let n = 0; n < minutes * 2; n += 1) {
        clock.at += 30_000;
        await learner.beat(new Date(clock.at));
      }
      return { ...seen };
    };
    return { learner, home: its, beats };
  }
  const failed = (home: ReturnType<typeof openHome>, at: number): void => keepGrowth(home, { kind: 'learnt', at: new Date(at).toISOString(), session: '20261228T090000Z-bbbb', began: new Date(at - 60_000).toISOString(), by: 'app', web: false, tokens: 10, ended: 'failed', made: [], dropped: 0 });
  const less = (home: ReturnType<typeof openHome>): void => void writeFileSync(join(home.root, 'settings.json'), JSON.stringify({ learning: { cap: LEAST_TOKENS - 1 } }));
  const cases: readonly (readonly [string, Partial<LearnerSetup>, ((home: ReturnType<typeof openHome>, at: number) => void)?])[] = [
    ['on battery', { onMains: async () => false }],
    ['where the mains cannot be told', { onMains: async () => undefined }],
    ['with its tokens spent', {}, less],
    ['after one that broke off', {}, failed],
    ['without a model', { model: () => false }],
    ['with no session to be had now', { open: () => undefined }],
    ['when one cannot be opened', { open: () => { throw new Error('no'); } }],
  ];
  for (const [where, more, prepare] of cases) it(`${where} it looks again after ten minutes, at once when a setting changed or the person asked for one; between, no beat reads a record or asks for the mains`, async () => {
    const { learner, home, beats } = await beating(more, prepare);
    // Nothing is looked at while the person may still be there.
    expect(await beats(19)).toEqual({ looks: 0, records: 0, mains: 0, opened: 0 });
    const first = await beats(2);
    expect([first.looks, first.mains <= 1, first.opened <= 1]).toEqual([1, true, true]);
    expect(await beats(8)).toEqual(first);
    const second = await beats(2);
    expect(second.looks).toBe(2);
    expect(await beats(5)).toEqual(second);
    changeSettings(home, { learning: { web: true } });
    const third = await beats(0.5);
    expect(third.looks).toBe(3);
    expect(await beats(5)).toEqual(third);
    await learner.begin().catch(() => undefined);
    expect((await beats(0.5)).looks).toBe(4);
    await learner.close();
  });
});

describe('making way', () => {
  it('the person begins something: it ends, and begins again with the same account when they are away', async () => {
    const [first, second] = [held(), held()];
    const { ready, later, learnt, view, ask, project, sessionsBegun, linesOf } = world({ steps: [first.step, second.step] });
    await ready();
    later(IDLE_MS);
    await until(async () => (await view()).running !== undefined);
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: '继续' });
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ ended: 'stopped', stopped: 'way' });
    expect(linesOf(sessionsBegun()[0]!).findLast((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'stopped' });
    await until(() => linesOf(session).some((line) => line.kind === 'turn-end'));
    expect((await view()).waits).toBe('recent');
    later(IDLE_MS);
    await until(() => sessionsBegun().length === 2);
    // Stopped by the person: they do not want it done now.
    await ask({ kind: 'learn-stop' });
    await until(() => learnt().length === 2);
    expect(learnt()[1]).toMatchObject({ ended: 'stopped', stopped: 'person' });
    expect((await view()).waits).toBe('nothing');
  });

  it('nothing is to go on by itself any more: one it began ends and is begun again later; one the person asked for goes on', async () => {
    const last = held();
    const { ready, later, learnt, host, view, sessionsBegun, asked, ask, beats } = world({ steps: [held().step, held().step, last.step] });
    await ready();
    later(IDLE_MS);
    await until(() => asked.length === 1);
    host.rest(true);
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ by: 'app', ended: 'stopped', stopped: 'way' });
    expect(host.atWork()).toBe(false);
    later(10 * 60_000);
    await beats();
    expect(sessionsBegun()).toHaveLength(1);

    host.rest(false);
    later(10 * 60_000);
    await until(() => asked.length === 2);
    await ask({ kind: 'learn-stop' });
    await until(() => learnt().length === 2);
    await ask({ kind: 'learn-now' });
    await until(() => asked.length === 3);
    host.rest(true);
    await beats();
    expect((await view()).running).toBe(sessionsBegun()[2]);
    expect(host.atWork()).toBe(true);
    last.go(said('Nothing to learn.'));
    await until(() => learnt().length === 3);
    expect(learnt()[2]).toMatchObject({ by: 'person', ended: 'finished' });
  });

  it('asked for by the person it goes on beside their work; the mains gone ends only one that began by itself', async () => {
    const [first, second] = [held(), held()];
    const { ready, later, learnt, view, ask, project, power, sessionsBegun } = world({ steps: [first.step, second.step] });
    await ready();
    const { learning } = await ask<{ learning: LearningView }>({ kind: 'learn-now' });
    expect(learning.running).toBe(sessionsBegun()[0]);
    expect(learning).not.toHaveProperty('waits');
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: '继续' });
    power.on = false;
    later(5 * 60_000);
    await new Promise((wait) => setTimeout(wait, 100));
    expect((await view()).running).toBe(learning.running);
    first.go(said('Nothing to learn.'));
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ ended: 'finished', by: 'person' });

    power.on = true;
    const other = world({ steps: [second.step] });
    await other.ready();
    other.later(IDLE_MS);
    await until(() => other.sessionsBegun().length === 1);
    other.power.on = false;
    other.later(5 * 60_000);
    await until(() => other.learnt().length === 1);
    expect(other.learnt()[0]).toMatchObject({ ended: 'stopped', stopped: 'battery' });
    expect((await other.view()).waits).toBe('battery');
  });

  it('turned off, or its tokens lowered under what it spent, it ends, whoever began it; the same account is begun with again', async () => {
    const spends = (): Step => () => ({ ...shell('sccode list about'), cost: { in: 70_000, out: 0 } });
    const { ready, later, learnt, ask, sessionsBegun, view, asked } = world({ steps: [spends(), held().step, spends(), held().step, spends(), held().step] });
    await ready();
    later(IDLE_MS);
    await until(() => asked.length === 2);
    // Lowered, and still above: it goes on with what is left.
    await ask({ kind: 'learning-set', cap: 90_000 });
    expect(await view()).toMatchObject({ running: sessionsBegun()[0], spent: 70_000 });
    await ask({ kind: 'learning-set', on: false });
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ by: 'app', ended: 'stopped', stopped: 'off', tokens: 70_000 });

    // One the person asked for spends no more either.
    await ask({ kind: 'learning-set', on: true, cap: 400_000 });
    await until(() => asked.length === 4);
    await ask({ kind: 'learn-stop' });
    await until(() => learnt().length === 2);
    expect((await view()).waits).toBe('nothing');
    await ask({ kind: 'learn-now' });
    await until(() => asked.length === 6);
    await ask({ kind: 'learning-set', on: false });
    await until(() => learnt().length === 3);
    expect(learnt()[2]).toMatchObject({ by: 'person', ended: 'stopped', stopped: 'off', tokens: 70_000 });
  });

  it('its tokens lowered under what it spent end it as turning it off does', async () => {
    const { ready, later, learnt, ask, view, sessionsBegun } = world({ steps: [() => ({ ...shell('sccode list about'), cost: { in: 70_000, out: 0 } }), held().step] });
    await ready();
    later(IDLE_MS);
    await until(async () => (await view()).spent === 70_000);
    await ask({ kind: 'learning-set', cap: 65_000 });
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ ended: 'stopped', stopped: 'off' });
    await ask({ kind: 'learning-set', cap: 400_000 });
    await until(() => sessionsBegun().length === 2);
  });

  it('past midnight its tokens changed: what it spent by then is taken off them all the same', async () => {
    const next = held();
    const { ready, later, learnt, ask, asked, view } = world({ steps: [() => ({ ...shell('sccode list about'), cost: { in: 70_000, out: 0 } }), next.step, said('Not reached.')] });
    await ready();
    later(13 * 3600_000 + 50 * 60_000);
    await until(() => asked.length === 2);
    later(20 * 60_000);
    // The new day has nothing spent on it yet.
    expect((await ask<{ learning: LearningView }>({ kind: 'learning-set', cap: 100_000 })).learning).toMatchObject({ spent: 0 });
    next.go({ ...shell('sccode list about'), cost: { in: 40_000, out: 0 } });
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ ended: 'budget', tokens: 110_000 });
    expect((await view()).spent).toBe(0);
  });

  it('turned off while one is made ready, none begins; one asked for with it off goes on when its tokens change', async () => {
    const { ready, learnt, ask, view, sessionsBegun } = world({ steps: [held().step] });
    await ready();
    const begins = ask({ kind: 'learn-now' });
    await ask({ kind: 'learning-set', on: false, web: true });
    await begins;
    expect([sessionsBegun(), (await view()).running]).toEqual([[], undefined]);
    // The web as it is by then.
    const again = ask({ kind: 'learn-now' });
    await ask({ kind: 'learning-set', web: false });
    await again;
    await ask({ kind: 'learning-set', cap: 300_000 });
    expect((await view()).running).toBe(sessionsBegun()[0]);
    await ask({ kind: 'learn-stop' });
    await until(() => learnt().length === 1);
    expect(learnt()[0]).toMatchObject({ by: 'person', web: false, stopped: 'person' });
  });

  it('the program stopped in the middle: it is not gone on with, and what it held back is let go of', async () => {
    const before = world({ steps: [held().step] });
    await before.ready();
    before.later(IDLE_MS);
    await until(() => before.sessionsBegun().length === 1);
    const [session] = before.sessionsBegun() as [string];
    await until(() => before.asked.length === 1);
    // A task it had done again, whose records lie beside its own.
    const at = new Date(before.clock.at).toISOString();
    const again = pastSession(runsOf(before.home, session), '20261228T102100Z-0001', { kind: 'session', at, format: 1, id: '20261228T102100Z-0001', project: before.project, app: 'test', parent: null, from: null });
    again.append({ kind: 'model', at, n: 1, model: 'main (m)', in: 30_000, out: 1000 } as never);
    again.close();
    keepGrowth(before.home, { kind: 'held', at: new Date(before.clock.at).toISOString(), session, skill: 'gone' });
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-learner-')));
    made.push(root);
    asCrashed(before.home.root, join(root, '.sccode'));
    const after = world({ root });
    expect(growthNow(after.home).held.get('gone')).toEqual({ session, runs: [session] });
    expect(after.host.carryOn(new Date(before.clock.at))).toEqual([]);
    await after.ready();
    await until(() => after.learnt().length === 1);
    expect(after.learnt()[0]).toMatchObject({ session, ended: 'stopped', stopped: 'lost', tokens: 31_000 });
    expect(growthNow(after.home).held.size).toBe(0);
    expect(after.host.carryOn(new Date(before.clock.at))).toEqual([]);
  });

  it.skipIf(process.platform === 'win32')('what cannot be kept of it as the program starts is kept when it is asked for again', async () => {
    const its = world({ past: false });
    const file = join(its.home.root, 'growth.jsonl');
    keepGrowth(its.home, { kind: 'learning', at: '2026-12-28T09:00:00.000Z', session: '20261228T090000Z-bbbb', web: false, by: 'app' });
    chmodSync(file, 0o400);
    expect(await its.ask({ kind: 'learning' })).toMatchObject({ ok: false });
    chmodSync(file, 0o600);
    expect((await its.view()).runs).toMatchObject([{ session: '20261228T090000Z-bbbb', ended: 'stopped' }]);
  });

  it.skipIf(process.platform === 'win32')('whatever fails as it ends, what it spent is counted, and the same account is not begun with again', async () => {
    const { ready, home, later, sessionsBegun, learnt, view, beats } = world({ steps: [() => (chmodSync(home.notes, 0), said('Nothing.'))] });
    mkdirSync(home.notes, { recursive: true });
    await ready();
    later(IDLE_MS);
    // Its answer took them away; it ends without them, and they are back a moment later.
    await until(() => (statSync(home.notes).mode & 0o700) === 0);
    await beats();
    chmodSync(home.notes, 0o700);
    await until(() => learnt().length === 1);
    later(10 * 60_000);
    await beats();
    expect(sessionsBegun()).toHaveLength(1);
    expect(learnt()).toMatchObject([{ ended: 'finished', tokens: 100, made: [], dropped: 0 }]);
    expect((await view()).spent).toBe(100);
  });

  it('closed in the middle: what came of it is kept once the program is there again', async () => {
    const before = world({ steps: [held().step] });
    await before.ready();
    before.later(IDLE_MS);
    await until(() => before.asked.length === 1);
    // What the search of the model's service used while it was at work, and one of another session.
    for (const session of [before.sessionsBegun()[0]!, '20261227T100000Z-aaaa']) noteSpent(before.home, { day: '2026-12-28', what: 'search', session, at: new Date(before.clock.at).toISOString(), model: 'main', cost: { in: 4000, out: 500 } });
    expect((await before.view()).spent).toBe(4500);
    await before.host.close();
    const after = world({ root: before.root });
    expect((await after.view()).runs).toMatchObject([{ session: before.sessionsBegun()[0], ended: 'stopped', made: [] }]);
    expect(after.learnt()).toMatchObject([{ stopped: 'lost', tokens: 4500 }]);
  });
});

describe('what it can do', () => {
  it('writes skills and notes, reads the project alone; no pages, no services, no schedules, no standing instructions', async () => {
    const { ready, later, learnt, home, project, sessionsBegun, results, asked, ask, steps, view } = world();
    const file = join(home.skills, 'release', 'SKILL.md');
    writeFileSync(join(project, 'release.sh'), 'git log\n');
    steps.push(
      shell('sccode list'),
      calls({ tool: 'write', args: { path: file, content: skill('release', `project: ${project}\n`) } }),
      calls({ tool: 'write', args: { path: join(project, 'a.txt'), content: 'x' } }),
      calls({ tool: 'remember', args: { kind: 'environment', about: 'project', note: 'Release notes come from release.sh', files: ['release.sh'] } }),
      calls({ tool: 'seed', args: { text: '- Second.\n', why: 'They asked.' } }),
      shell(`sccode call schedule.add '{"task":"tidy","every":{"kind":"day","at":"09:00"}}'`),
      shell('echo a command'),
      said('Wrote release.'),
    );
    await ready();
    later(IDLE_MS);
    await until(() => learnt().length === 1);
    const [session] = sessionsBegun() as [string];
    const [list, , wrote, , seed, schedule, command] = results(session);
    expect(list).toContain('growth.account');
    expect(list).toContain('skill.list');
    expect(list).not.toMatch(/^(?:web|browser|service)\./m);
    expect(existsSync(file)).toBe(true);
    expect(wrote).toMatch(/Read-only/);
    expect(existsSync(join(project, 'a.txt'))).toBe(false);
    expect(seed).toMatch(/^Not changed/);
    expect(readFileSync(home.seed, 'utf8')).toBe('- First.\n');
    expect(schedule).toMatch(/Read-only/);
    expect(readSchedules(home)).toEqual([]);
    expect(command).not.toContain('a command\n');
    const { tree } = await ask<{ tree: { limbs: readonly LimbView[] } }>({ kind: 'tree' });
    const its = tree.limbs.find((one) => one.kind === 'skill')!;
    expect(its).toMatchObject({ name: 'release', state: 'trying', by: 'agent', project });
    expect(learnt()[0]!.made.map((one) => one.name)).toEqual(['Release notes come from release.sh', 'release']);
    expect((await view()).runs[0]!.made[1]).toEqual({ id: its.id, name: 'release' });

    // Facts, and nothing of what to do.
    const words = textsOf(asked[0]!).find((text) => text.startsWith('This is idle time'))!;
    expect(words).toBe(
      [
        'This is idle time: the person is not at work, and no one is watching this run. sccode begins it by itself, to learn from how the work went.',
        `It is the first time. In the last 30 days the person took 2 turns in 1 project: ${project} (2). They write in Chinese.`,
        `# The account\nFrom the records of the last 30 days. With a session and a turn, recall reads the turn.\n- stopped by the person: 生成发布说明并发给我 · ${project} · 20261227T100000Z-aaaa#2`,
        [
          '# What there is for it',
          `- The project here is ${project}. It is only read, and so is every other folder. What can be written: your skills in ${home.skills}, notes on the project (remember, environment; note.drop), and the temporary folder, for drafts.`,
          '- A skill written there is told to the sessions that begin after this one; with `project:` in its front matter, to those of that project alone.',
          `- The person has not opened the web for this: no page can be searched for or read. ${NONE_RUN}`,
          '- 400,000 tokens are left for it today; it ends when they are spent, and as soon as the person begins something.',
          '- That there is nothing to learn is an answer too.',
        ].join('\n'),
      ].join('\n\n'),
    );
    // The system text says nothing else of pages.
    expect(JSON.stringify(asked[0]!.system)).not.toContain('pages can be searched for and read');
    expect(words).not.toMatch(/\b(?:should|must|remember to|first|then)\b(?! time)/);
  });
});

describe('with the web open to it', () => {
  async function online(steps: (address: string, home: ReturnType<typeof world>['home']) => readonly Step[], prepare: (its: ReturnType<typeof world>) => Promise<void> | void = () => undefined, host: Partial<HostSetup> = {}) {
    const address = 'https://docs.example/notes';
    const page = '<html><head><title>Release notes, the easy way</title></head><body><p>Group them by kind.</p></body></html>';
    vi.stubGlobal('fetch', async (asked: string | URL) => (String(asked) === address ? new Response(page, { headers: { 'content-type': 'text/html' } }) : Promise.reject(new Error('there is no network here'))));
    try {
      const its = world({ settings: { web: true }, host });
      its.steps.push(...steps(address, its.home));
      await its.ready();
      await prepare(its);
      its.later(IDLE_MS);
      await until(() => its.learnt().length === 1);
      const found = async (): Promise<readonly FoundView[]> => (await its.ask<{ tree: { found: readonly FoundView[] } }>({ kind: 'tree' })).tree.found;
      return { ...its, address, found };
    } finally {
      vi.unstubAllGlobals();
    }
  }
  const page = (address: string): Step => shell(`sccode call web.fetch '${JSON.stringify({ url: address })}'`);
  const read = (home: ReturnType<typeof world>['home'], name: string): Step => calls({ tool: 'read', args: { path: join(home.skills, name, 'SKILL.md') } });
  const write = (home: ReturnType<typeof world>['home'], name: string, text: string): Step => calls({ tool: 'write', args: { path: join(home.skills, name, 'SKILL.md'), content: text } });

  it('a skill written before a page was read is in use; one written after waits for the person\'s yes', async () => {
    const { home, learnt, found, address, ask, sessionsBegun, view, asked, results } = await online((at, home) => [write(home, 'own', skill('own')), page(at), write(home, 'notes', skill('notes')), shell('sccode call skill.list'), said('Two.')]);
    expect(results(sessionsBegun()[0]!)[1]).toContain('Group them by kind.');
    expect(results(sessionsBegun()[0]!)[3]).toMatch(/- notes: written once a page was asked for: not in use before the person's yes\. .*\n- own: in use\./);
    expect(textsOf(asked[0]!).find((text) => text.startsWith('This is idle time'))).toContain(`The web can be searched and read, in a browser without the person's sign-ins. ${NONE_RUN} They were told: official documentation, GitHub, developer communities, blogs and papers come first, and what is searched for holds no project names, code or personal details. Once a page was asked for,`);
    expect(existsSync(join(home.skills, 'own', 'SKILL.md'))).toBe(true);
    expect(existsSync(join(home.skills, 'notes'))).toBe(false);
    expect(growthNow(home).held.size).toBe(0);
    expect(learnt()[0]).toMatchObject({ web: true, pages: 1, dropped: 0, made: [{ id: 'skill:own', name: 'own' }, { name: 'notes' }] });
    expect((await view()).runs[0]).toMatchObject({ pages: 1 });
    const [one] = await found();
    expect(one).toMatchObject({ name: 'notes', why: 'What notes does.', session: sessionsBegun()[0], from: [{ title: 'Release notes, the easy way', url: address }] });
    const answer = await ask<{ tree: { limbs: readonly LimbView[]; found: readonly FoundView[] }; became?: string }>({ kind: 'found-answer', found: one!.id, yes: true });
    expect(answer).toMatchObject({ ok: true, became: 'skill:notes' });
    expect(answer.tree.found).toEqual([]);
    expect(answer.tree.limbs.find((limb) => limb.id === 'skill:notes')).toMatchObject({ state: 'trying', by: 'agent' });
    expect(readFileSync(join(home.skills, 'notes', 'SKILL.md'), 'utf8')).toBe(skill('notes'));
    expect(await ask({ kind: 'found-answer', found: one!.id, yes: true })).toMatchObject({ ok: false, error: 'that is not there any more' });
  });

  it('words and addresses that hold what is the person\'s are not sent, a member\'s neither: no page was asked for with them', async () => {
    const call = (name: string, args: object): Step => shell(`sccode call ${name} '${JSON.stringify(args)}'`);
    const { sessionsBegun, results, home, learnt, address, project } = await online(
      (at, home) => [
        call('web.search', { query: `Cannot find module ${join(home.root, '..', 'shop')}/a.ts` }),
        call('web.fetch', { url: `${at}?for=ann.lee%40acme-corp.cn` }),
        call('browser.open', { url: `${at}?at=${encodeURIComponent(join(home.root, '..', 'shop'))}` }),
        calls({ tool: 'member', args: { task: 'Look for it.' } }),
        write(home, 'own', skill('own')),
        page(at),
        said('One.'),
      ],
      ({ answers }) => void answers.push(call('web.search', { query: 'mail ann.lee@acme-corp.cn' }), said('Nothing.')),
    );
    const [session] = sessionsBegun() as [string];
    const [words, mail, path] = results(session);
    const none = "From a session that learns no path of the project or of a person's folder, email address, key or sign-in link goes to the web.";
    expect(words).toContain(`Not sent: it holds a path of the project or of a person's folder. ${none}`);
    expect(mail).toContain(`Not sent: it holds an email address. ${none}`);
    // A folder of a test is named at random, which in an address looks like a key too.
    expect(path).toMatch(/^Not sent: it holds a path of the project or of a person's folder[. ]/);
    expect(`${words}${path}`).not.toContain(project);
    const { lines } = readRecord(sessionFolder(home, session));
    const member = lines.flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : []))[0]!;
    expect(results(member)[0]).toContain('Not sent: it holds an email address.');
    // The skill was written before any page was asked for; the address without anything of theirs is read.
    expect(learnt()[0]).toMatchObject({ pages: 1, made: [{ id: 'skill:own', name: 'own' }] });
    expect(results(session)[5]).toContain('Group them by kind.');
    expect(address).not.toContain('?');
  });

  it('a note is kept before a page was read, and none after: there is no yes to wait for with a note', async () => {
    const remember = (note: string): Step => calls({ tool: 'remember', args: { kind: 'environment', about: 'project', note, files: ['a.sh'] } });
    const { sessionsBegun, results, learnt, home } = await online(
      (at) => [remember('The steps are in a.sh'), page(at), remember('Run b.sh first'), shell(`sccode call note.drop '{"note":"The steps are in a.sh","why":"w"}'`), said('Three.')],
      ({ project }) => writeFileSync(join(project, 'a.sh'), 'true\n'),
    );
    const [first, , second, third] = results(sessionsBegun()[0]!);
    expect(first).toMatch(/^Noted in/);
    expect(second).toBe('Not kept: a page was asked for in this session. What is made after that waits for the person\'s yes, which a skill can and a note cannot.');
    expect(third).toContain('Not dropped: a page was asked for in this session.');
    expect(learnt()[0]!.made.map((one) => one.name)).toEqual(['The steps are in a.sh']);
    expect(readdirSync(home.notes, { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.md')).map((file) => readFileSync(join(home.notes, file), 'utf8')).join('')).not.toContain('b.sh');
  });

  it('over, and the person goes on in its session, which a window has open: what it writes then is theirs and in use at once, a note is kept, and what came of the run stays as it was', async () => {
    let open: () => Promise<unknown> = async () => undefined;
    const { home, project, ask, steps, sessionsBegun, learnt, results, linesOf, found, address } = await online(
      (at, home) => [page(at), write(home, 'notes', skill('notes')), async () => (await open(), said('One.'))],
      ({ ask, sessionsBegun }) => void (open = () => ask({ kind: 'open', session: sessionsBegun()[0] })),
    );
    const [session] = sessionsBegun() as [string];
    const came = learnt();
    expect(came).toMatchObject([{ made: [{ name: 'notes' }], pages: 1 }]);
    writeFileSync(join(project, 'b.sh'), 'true\n');
    vi.stubGlobal('fetch', () => Promise.reject(new Error('there is no network here')));
    try {
      let doing: unknown;
      steps.push(
        write(home, 'steps', skill('steps')),
        async () => ((doing = (await ask<{ doing: Record<string, unknown> }>({ kind: 'doing' })).doing[session]), page(`${address}?for=ann.lee%40acme-corp.cn`) as Answer),
        calls({ tool: 'remember', args: { kind: 'environment', about: 'project', note: 'Run b.sh first', files: ['b.sh'] } }),
        shell('sccode call skill.list'),
        said('Written.'),
      );
      await ask({ kind: 'send', session, text: '把发布步骤写成技能' });
      await until(() => linesOf(session).filter((line) => line.kind === 'turn-end').length === 2);
      expect(doing).toMatchObject({ turn: { n: 2, by: 'person' } });
      expect(doing).not.toHaveProperty('learns');
    } finally {
      vi.unstubAllGlobals();
    }
    const [, fetched, noted, list] = results(session).slice(-4);
    expect(fetched).toContain('there is no network here');
    expect(noted).toMatch(/^Noted in/);
    expect(list).toMatch(/- steps: in use\./);
    expect(readFileSync(join(home.skills, 'steps', 'SKILL.md'), 'utf8')).toBe(skill('steps'));
    expect(growthNow(home).held.size).toBe(0);
    expect((await found()).map((one) => one.name)).toEqual(['notes']);
    expect(learnt()).toEqual(came);
  });

  it('and so is what a member of its writes that they speak to then', async () => {
    let open: () => Promise<unknown> = async () => undefined;
    const { home, ask, answers, sessionsBegun, linesOf } = await online(
      (at) => [page(at), calls({ tool: 'member', args: { task: 'Look for it.' } }), async () => (await open(), said('One.'))],
      ({ ask, sessionsBegun }) => void (open = () => ask({ kind: 'open', session: sessionsBegun()[0] })),
    );
    const member = linesOf(sessionsBegun()[0]!).flatMap((line) => (line.kind === 'result' && line.session !== undefined ? [line.session] : []))[0]!;
    answers.push(write(home, 'steps', skill('steps')), said('Written.'));
    await ask({ kind: 'send', session: member, text: '把步骤写成技能' });
    await until(() => linesOf(member).filter((line) => line.kind === 'turn-end').length === 2);
    expect(existsSync(join(home.skills, 'steps', 'SKILL.md'))).toBe(true);
    expect(growthNow(home).held.size).toBe(0);
  });

  it('words of the person\'s that waited for its turn to end begin a turn of theirs: the run is over there and then, and nothing that ends a run ends that', async () => {
    let queue: () => Promise<unknown> = async () => undefined;
    let over: () => boolean = () => false;
    const { step, go } = held();
    const { home, ask, power, view, beats, sessionsBegun, learnt, linesOf, found } = await online(
      (at, home) => [page(at), write(home, 'notes', skill('notes')), async () => (await queue(), said('One.')), async () => (await until(over), write(home, 'steps', skill('steps')) as Answer), step],
      ({ ask, sessionsBegun, learnt }) => {
        queue = async () => (await ask({ kind: 'open', session: sessionsBegun()[0] }), await ask({ kind: 'later', session: sessionsBegun()[0], add: { text: '把发布步骤写成技能' } }));
        over = () => learnt().length === 1;
      },
    );
    const [session] = sessionsBegun() as [string];
    const came = learnt();
    expect(came).toMatchObject([{ ended: 'finished', made: [{ name: 'notes' }], dropped: 0, pages: 1, tokens: 300 }]);
    expect(await view()).not.toHaveProperty('running');
    await until(() => existsSync(join(home.skills, 'steps', 'SKILL.md')));
    power.on = false;
    await beats();
    await ask({ kind: 'learning-set', on: false });
    await ask({ kind: 'learn-stop' });
    go(said('Written.'));
    await until(() => linesOf(session).filter((line) => line.kind === 'turn-end').length === 2);
    expect(linesOf(session).filter((line) => line.kind === 'turn-end')).toMatchObject([{ reason: 'done' }, { reason: 'done' }]);
    expect(growthNow(home).held.size).toBe(0);
    expect((await found()).map((one) => one.name)).toEqual(['notes']);
    expect(learnt()).toEqual(came);
  });

  it('what it runs is given a table without the network, web or not; where that cannot be had, only calls of the library run', async () => {
    for (const [offline, web] of [[true, true], [true, false], [false, true], [false, false]] as const) {
      const tables: Places[] = [];
      const confinement: Confinement = { kind: 'seatbelt', working: true, ...(offline ? { offline } : {}), wrap: (argv, places) => (tables.push(places), [...argv]) };
      const its = world({ settings: { web }, steps: [shell('echo ran'), said('Nothing.')], host: { confinement } });
      await its.ready();
      its.later(IDLE_MS);
      await until(() => its.learnt().length === 1);
      const [ran] = its.results(its.sessionsBegun()[0]!);
      if (offline) {
        expect(ran).toContain('ran');
        expect(tables.length).toBeGreaterThan(0);
        expect(tables.every((places) => places.offline === 'here')).toBe(true);
      } else expect(ran).not.toContain('ran\n');
      const words = textsOf(its.asked[0]!).find((text) => text.startsWith('This is idle time'))!;
      expect([words.includes('ommands reach no network'), words.includes(NONE_RUN)]).toEqual([offline, !offline]);
      await its.host.close();
    }
  });

  /** Commands run as they are, and are said to be shut in: what a call wrote is not to be read from its words. */
  const shutInSaid: Confinement = { kind: 'seatbelt', working: true, offline: true, wrap: (argv) => [...argv] };
  /** The skills a session that begins now is told of. */
  const inUse = (home: ReturnType<typeof world>['home']): string[] => usable(findSkills({ home, folders: [], user: undefined })).map((one) => one.name);

  it('one in a folder of skills is held back by its whole name: in use by nobody meanwhile, gone from there after it, and there again by the yes', async () => {
    let meanwhile: string[] = [];
    const { home, found, learnt, ask } = await online(
      (at, home) => [page(at), write(home, 'office/notes', skill('notes')), () => ((meanwhile = inUse(home)), said('One.'))],
      ({ home }) => (mkdirSync(join(home.skills, 'office', 'mail'), { recursive: true }), writeFileSync(join(home.skills, 'office', 'mail', 'SKILL.md'), skill('mail'))),
    );
    expect(meanwhile).toEqual(['mail']);
    expect(readdirSync(join(home.skills, 'office'))).toEqual(['mail']);
    expect(growthNow(home).held.size).toBe(0);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    const [one] = await found();
    expect(one).toMatchObject({ name: 'notes', why: 'What notes does.' });
    expect(await ask({ kind: 'found-answer', found: one!.id, yes: true })).toMatchObject({ ok: true, became: 'skill:office/notes' });
    expect(readFileSync(join(home.skills, 'office', 'notes', 'SKILL.md'), 'utf8')).toBe(skill('notes'));
  });

  it('one made around skills there were before goes alone: they are in use again after it, with what they share, and it is what is offered', async () => {
    const { home, found, learnt } = await online(
      (at, home) => [page(at), write(home, 'office', skill('office')), said('One.')],
      ({ home }) => {
        mkdirSync(join(home.skills, 'office', 'mail'), { recursive: true });
        writeFileSync(join(home.skills, 'office', 'mail', 'SKILL.md'), skill('mail'));
        writeFileSync(join(home.skills, 'office', 'names.md'), 'Names.\n');
      },
    );
    expect(readdirSync(join(home.skills, 'office')).sort()).toEqual(['mail', 'names.md']);
    expect(inUse(home)).toEqual(['mail']);
    expect(growthNow(home).held.size).toBe(0);
    expect(await found()).toMatchObject([{ name: 'office' }]);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'office' }], dropped: 0 });
  });

  it.skipIf(process.platform === 'win32')('one behind a link goes by the link: the person\'s own from elsewhere is in use while they change it, and one the run linked to is not', async () => {
    const own = (home: ReturnType<typeof world>['home']): string => join(home.root, '..', 'own');
    let meanwhile: string[] = [];
    const { home, found } = await online(
      (at, home) => [
        page(at),
        shell(`mkdir '${own(home)}/far' && printf '%b' '${skill('far').replaceAll('\n', '\\n')}' > '${own(home)}/far/SKILL.md' && ln -s '${own(home)}/far' '${join(home.skills, 'far')}'`),
        () => (writeFileSync(join(own(home), 'office', 'mail', 'SKILL.md'), skill('mail', '', 'Changed.')), read(home, 'office/mail') as Answer),
        shell(`sccode call notes.none '{}'`),
        () => ((meanwhile = inUse(home)), said('One.')),
      ],
      ({ home }) => {
        mkdirSync(join(own(home), 'office', 'mail'), { recursive: true });
        writeFileSync(join(own(home), 'office', 'mail', 'SKILL.md'), skill('mail'));
        symlinkSync(join(own(home), 'office'), join(home.skills, 'office'));
      },
      { confinement: shutInSaid },
    );
    expect(existsSync(join(home.skills, 'far', 'SKILL.md'))).toBe(true);
    expect(meanwhile).toEqual(['mail']);
    expect(inUse(home)).toEqual(['mail']);
    expect(await found()).toEqual([]);
  });

  // Two links to where they are: whoever followed them would not come to an end. What cannot be read may have changed.
  it.skipIf(process.platform === 'win32').each([
    ['a link that leads to itself', ['old'], (folder: string) => symlinkSync('again', join(folder, 'again'))],
    ['links to the folder they are in', ['old'], (folder: string) => (symlinkSync('.', join(folder, 'one')), symlinkSync('.', join(folder, 'two')))],
    ['a folder that cannot be read', [], (folder: string) => (mkdirSync(join(folder, 'shut')), chmodSync(join(folder, 'shut'), 0))],
  ] as const)('another skill with %s in it hides nothing: what came of a page is held back, that one is as it was after it, and is not said to be learnt', async (_, meantime, odd) => {
    let meanwhile: string[] = [];
    const { home, found, learnt } = await online(
      (at, home) => [page(at), write(home, 'notes', skill('notes')), () => ((meanwhile = inUse(home)), said('One.'))],
      ({ home }) => {
        mkdirSync(join(home.skills, 'old'));
        writeFileSync(join(home.skills, 'old', 'SKILL.md'), skill('old'));
        odd(join(home.skills, 'old'));
      },
    );
    if (existsSync(join(home.skills, 'old', 'shut'))) chmodSync(join(home.skills, 'old', 'shut'), 0o700);
    expect(meanwhile).toEqual(meantime);
    expect(inUse(home)).toEqual(['old']);
    expect(await found()).toMatchObject([{ name: 'notes' }]);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    expect(growthNow(home).held.size).toBe(0);
  });

  it.skipIf(process.platform === 'win32')('a turn of the person\'s that ended while the command that wrote it went on does not make it theirs: it is held back as that command ends', async () => {
    let meanwhile: string[] = [];
    const { home, found, learnt } = await online(
      (at, home) => [
        page(at),
        shell(`mkdir -p '${join(home.skills, 'notes')}'; printf '%b' '${skill('notes').replaceAll('\n', '\\n')}' > '${join(home.skills, 'notes', 'SKILL.md')}'; while [ ! -e '${join(home.root, '..', 'go')}' ]; do sleep 0.05; done`),
        () => ((meanwhile = inUse(home)), said('One.')),
      ],
      async ({ home, project, ask, answers, linesOf }) => {
        const { step, go } = held();
        answers.push(step);
        const { session } = await ask<{ session: string }>({ kind: 'open', project });
        void ask({ kind: 'send', session, text: '继续' });
        await until(() => linesOf(session).some((line) => line.kind === 'turn-start'));
        await ask({ kind: 'learn-now' });
        await until(() => existsSync(join(home.skills, 'notes', 'SKILL.md')));
        go(said('好了。'));
        await until(async () => (await openHistory(home).versions()).get('skills/notes')?.[0]?.message === `changes found after turn 1 of session ${session}`);
        writeFileSync(join(home.root, '..', 'go'), '');
      },
      { confinement: shutInSaid },
    );
    expect(meanwhile).toEqual([]);
    expect(existsSync(join(home.skills, 'notes'))).toBe(false);
    expect(await found()).toMatchObject([{ name: 'notes' }]);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    expect(growthNow(home).held.size).toBe(0);
  });

  it('one another session\'s calls wrote meanwhile is in use at once and stays; changed by the run after that, it is theirs again, and the change is offered', async () => {
    const theirs = async (home: ReturnType<typeof world>['home'], steps: string): Promise<void> => {
      mkdirSync(join(home.skills, 'mail'), { recursive: true });
      writeFileSync(join(home.skills, 'mail', 'SKILL.md'), skill('mail', '', steps));
      await openHistory(home).keep('changes made in turn 3 of session 20261227T100000Z-aaaa');
    };
    let meanwhile: string[] = [];
    const { home, found, learnt } = await online((at, home) => [
      page(at),
      async () => (await theirs(home, 'Theirs.'), read(home, 'notes') as Answer),
      shell(`sccode call notes.none '{}'`),
      () => ((meanwhile = inUse(home)), read(home, 'mail') as Answer),
      write(home, 'mail', skill('mail', '', 'Of the page.')),
      said('One.'),
    ]);
    expect(meanwhile).toEqual(['mail']);
    expect(readFileSync(join(home.skills, 'mail', 'SKILL.md'), 'utf8')).toBe(skill('mail', '', 'Theirs.'));
    expect(await found()).toMatchObject([{ name: 'mail' }]);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'mail' }], dropped: 0 });
    expect(growthNow(home).held.size).toBe(0);
  });

  it.skipIf(process.platform === 'win32')('one the history says nothing of whose it is waits for the yes too, and is held back as the call ends that wrote it without a name', async () => {
    let written = '';
    let meanwhile: string[] = [];
    const { home, found, learnt } = await online(
      (at, home) => [
        page(at),
        shell(`d='${home.root}/ski''lls/notes'; mkdir -p "$d"; printf '%b' '${skill('notes').replaceAll('\n', '\\n')}' > "$d/SKILL.md"`),
        async () => {
          [written, meanwhile] = [readFileSync(join(home.skills, 'notes', 'SKILL.md'), 'utf8'), inUse(home)];
          // Another keeper of the home comes first, a look at the instructions say.
          await openHistory(home).keep('changes found at the first look');
          return said('One.');
        },
      ],
      undefined,
      { confinement: shutInSaid },
    );
    expect(written).toBe(skill('notes'));
    expect(meanwhile).toEqual([]);
    expect(existsSync(join(home.skills, 'notes'))).toBe(false);
    expect(await found()).toMatchObject([{ name: 'notes' }]);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    expect(growthNow(home).held.size).toBe(0);
  });

  const before = async ({ home }: Pick<ReturnType<typeof world>, 'home'>): Promise<void> => {
    mkdirSync(join(home.skills, 'notes'));
    writeFileSync(join(home.skills, 'notes', 'SKILL.md'), skill('notes'));
    await openHistory(home).keep('changes made in turn 1 of session 20261227T100000Z-aaaa');
  };
  it('one that cannot be put back now stays out of use, and is offered once it can', async () => {
    const lock = (home: ReturnType<typeof world>['home']): string => join(home.history, 'index.lock');
    const its = await online((at, home) => [page(at), read(home, 'notes'), write(home, 'notes', skill('notes', '', 'Other steps.')), () => (writeFileSync(lock(home), ''), said('One.'))], before);
    expect(readFileSync(join(its.home.skills, 'notes', 'SKILL.md'), 'utf8')).toContain('Other steps.');
    expect([...growthNow(its.home).held.keys()]).toEqual(['notes']);
    expect(await its.found()).toEqual([]);
    await its.host.close();
    rmSync(lock(its.home));
    const again = world({ root: its.root, settings: { web: true } });
    // It is offered later, and is not said to be there now.
    expect(its.learnt()[0]!.made).toEqual([]);
    await again.view();
    expect(readFileSync(join(its.home.skills, 'notes', 'SKILL.md'), 'utf8')).toBe(skill('notes'));
    expect(growthNow(its.home).held.size).toBe(0);
    expect((await again.ask<{ tree: { found: readonly FoundView[] } }>({ kind: 'tree' })).tree.found).toMatchObject([{ name: 'notes', from: [{ url: its.address }] }]);
  });

  /** What is in a skill's folder, by file. */
  const holds = (home: ReturnType<typeof world>['home'], name: string): Record<string, string> => {
    const folder = join(home.skills, name);
    const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile()).map((entry) => join(entry.parentPath, entry.name));
    return Object.fromEntries(files.sort().map((file) => [file.slice(folder.length + 1).split(sep).join('/'), readFileSync(file, 'utf8')]));
  };
  const put = (home: ReturnType<typeof world>['home'], name: string, files: Readonly<Record<string, string>>): void => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(join(home.skills, name, file, '..'), { recursive: true });
      writeFileSync(join(home.skills, name, file), text);
    }
  };
  const HAD = { 'SKILL.md': skill('notes'), 'config.yaml': 'tone: plain\n', 'log.txt': 'one\n', 'references/style.txt': 'Short.\n' };
  const had = async ({ home }: ReturnType<typeof world>): Promise<void> => {
    put(home, 'notes', HAD);
    const history = openHistory(home);
    // The host's own first look may be at it too, and git lets one at a time.
    await until(async () => (await history.keep('changes made in turn 1 of session 20261227T100000Z-aaaa'), (await history.versions()).has('skills/notes')));
  };

  it('one there was before is back with every file of it, whatever its kind; the yes brings what the run changed, and leaves what its scripts wrote since', async () => {
    const { home, found, ask, learnt } = await online((at, home) => [
      calls({ tool: 'read', args: { path: join(home.skills, 'notes', 'log.txt') } }),
      calls({ tool: 'write', args: { path: join(home.skills, 'notes', 'log.txt'), content: 'one\ntwo\n' } }),
      write(home, 'own', skill('own')),
      page(at),
      read(home, 'notes'),
      write(home, 'notes', skill('notes', '', 'Other steps.')),
      calls({ tool: 'write', args: { path: join(home.skills, 'notes', 'templates', 'x.html'), content: '<p>Of the page.</p>\n' } }),
      () => (put(home, 'notes', { 'references/style.txt': 'Of the page.\n' }), rmSync(join(home.skills, 'notes', 'config.yaml')), said('One.')),
    ], had);
    expect(holds(home, 'notes')).toEqual({ ...HAD, 'log.txt': 'one\ntwo\n' });
    expect([inUse(home), growthNow(home).held.size]).toEqual([['notes', 'own'], 0]);
    expect(learnt()[0]).toMatchObject({ made: [{ id: 'skill:own' }, { name: 'notes' }], dropped: 0 });
    put(home, 'notes', { 'log.txt': 'one\ntwo\nthree\n' });
    const [one, ...more] = await found();
    expect(more).toEqual([]);
    const answer = await ask<{ tree: { limbs: readonly LimbView[] } }>({ kind: 'found-answer', found: one!.id, yes: true });
    expect(holds(home, 'notes')).toEqual({ 'SKILL.md': skill('notes', '', 'Other steps.'), 'log.txt': 'one\ntwo\nthree\n', 'references/style.txt': 'Of the page.\n', 'templates/x.html': '<p>Of the page.</p>\n' });
    // What it says is the run's again, and on trial as that.
    expect(answer.tree.limbs.find((limb) => limb.id === 'skill:notes')).toMatchObject({ state: 'trying' });
  });

  it('nothing but its data was changed: that is back too, one set aside is so still, and it is offered', async () => {
    const { home, found, ask, learnt } = await online((at, home) => [
      page(at),
      calls({ tool: 'read', args: { path: join(home.skills, 'notes', 'references', 'style.txt') } }),
      calls({ tool: 'write', args: { path: join(home.skills, 'notes', 'references', 'style.txt'), content: 'Of the page.\n' } }),
      said('One.'),
    ], async (its) => {
      await had(its);
      const version = (await openHistory(its.home).versions()).get('skills/notes')![0]!.id;
      keepGrowth(its.home, { kind: 'aside', at: '2026-12-27T12:00:00.000Z', id: 'a-1', skill: 'notes', version, used: { turns: 9, bad: 6, undone: 6, stopped: 0, corrected: 0 }, others: { turns: 9, bad: 0, undone: 0, stopped: 0, corrected: 0 } });
    });
    expect(holds(home, 'notes')).toEqual(HAD);
    await noticeSkills(home, openHistory(home), () => new Date());
    expect([growthNow(home).held.size, growthNow(home).aside.has('notes'), inUse(home)]).toEqual([0, true, []]);
    // It wrote none of what the skill says: what came of it is what is offered.
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    const [one] = await found();
    expect(await ask({ kind: 'found-answer', found: one!.id, yes: true })).toMatchObject({ ok: true, became: 'skill:notes' });
    expect(holds(home, 'notes')).toEqual({ ...HAD, 'references/style.txt': 'Of the page.\n' });
  });

  it('a new one comes back whole with the yes, with the data written after all it says', async () => {
    const files = { 'SKILL.md': skill('fresh'), 'glossary.csv': 'a,b\n' };
    const { home, found, ask } = await online((at, home) => [page(at), write(home, 'fresh', files['SKILL.md']), () => (put(home, 'fresh', files), said('One.'))]);
    expect(existsSync(join(home.skills, 'fresh'))).toBe(false);
    const [one] = await found();
    const answer = await ask<{ tree: { limbs: readonly LimbView[] } }>({ kind: 'found-answer', found: one!.id, yes: true });
    expect(holds(home, 'fresh')).toEqual(files);
    expect(answer.tree.limbs.find((limb) => limb.id === 'skill:fresh')).toMatchObject({ state: 'trying', by: 'agent' });
  });

  it.skipIf(process.platform === 'win32')('what was written before the page was asked for stays, in the very command that asks for it too; what another session\'s calls wrote meanwhile stays as well', async () => {
    const at = (home: ReturnType<typeof world>['home'], ...path: string[]): string => join(home.skills, ...path);
    const meantime: string[][] = [];
    const { home, found, ask, sessionsBegun } = await online(
      (address, home) => [
        shell(`echo two >> '${at(home, 'notes', 'log.txt')}'`),
        shell(
          [
            `mkdir '${at(home, 'own')}' && sed s/notes/own/g '${at(home, 'notes', 'SKILL.md')}' > '${at(home, 'own', 'SKILL.md')}'; echo three >> '${at(home, 'notes', 'log.txt')}'`,
            `sccode call web.fetch '${JSON.stringify({ url: address })}' > /dev/null`,
            `echo 'Of the page.' > '${at(home, 'notes', 'references', 'style.txt')}'; echo 'Of the page.' > '${at(home, 'notes', 'a "b".csv')}'`,
          ].join('; '),
        ),
        shell(`echo 'Of the page.' >> '${at(home, 'notes', 'references', 'style.txt')}'`),
        async () => {
          put(home, 'mail', { 'seen.json': '2\n' });
          put(home, 'notes', { 'log.txt': 'one\ntwo\nthree\nfour\n' });
          await openHistory(home).keep('changes made in turn 3 of session 20261227T100000Z-aaaa');
          return shell('echo nothing') as Answer;
        },
        () => (meantime.push(inUse(home)), said('One.')),
      ],
      async (its) => (put(its.home, 'mail', { 'SKILL.md': skill('mail'), 'seen.json': '1\n' }), had(its)),
      { confinement: shutInSaid },
    );
    expect(holds(home, 'notes')).toEqual({ ...HAD, 'log.txt': 'one\ntwo\nthree\nfour\n' });
    expect(holds(home, 'mail')).toEqual({ 'SKILL.md': skill('mail'), 'seen.json': '2\n' });
    expect(meantime).toEqual([['mail', 'own']]);
    expect(await found()).toMatchObject([{ name: 'notes' }]);
    expect(growthNow(home).held.size).toBe(0);
    // Call by call it is one change still, but for the one before the page; and what was written before it is the run's own.
    const words = `changes made in turn 1 of session ${sessionsBegun()[0]!}`;
    expect((await openHistory(home).log()).filter((one) => one.message === words)).toHaveLength(2);
    const { tree } = await ask<{ tree: { limbs: readonly LimbView[] } }>({ kind: 'tree' });
    expect(tree.limbs.find((limb) => limb.id === 'skill:own')).toMatchObject({ state: 'trying', by: 'agent' });
  });

  it('another session at work on its data as the run begins goes on with it: that is in use, stays, and is not offered', async () => {
    const [words, meantime]: [string, string[][]] = ['changes made in turn 3 of session 20261227T100000Z-aaaa', []];
    let theirs: ReturnType<typeof openHistory>;
    const { home, found } = await online(
      (at, home) => [
        page(at),
        async () => (put(home, 'mail', { 'seen.json': '2\n' }), await theirs.keep(words, true), write(home, 'own', skill('own')) as Answer),
        () => (meantime.push(inUse(home)), said('One.')),
      ],
      async ({ home }) => {
        theirs = openHistory(home);
        put(home, 'mail', { 'SKILL.md': skill('mail') });
        await until(async () => (await theirs.keep('changes found after turn 2 of session 20261227T100000Z-aaaa'), (await theirs.versions()).has('skills/mail')));
        put(home, 'mail', { 'seen.json': '1\n' });
        await theirs.keep(words, true);
      },
    );
    // One change of theirs, which goes by another id since.
    expect((await openHistory(home).log()).filter((one) => one.message === words)).toHaveLength(1);
    expect([meantime, inUse(home)]).toEqual([[['mail']], ['mail']]);
    expect(holds(home, 'mail')).toEqual({ 'SKILL.md': skill('mail'), 'seen.json': '2\n' });
    expect(await found()).toMatchObject([{ name: 'own' }]);
  });

  it('what another session made of it between two calls is what it is put back to', async () => {
    const { home, found, ask } = await online(
      (at, home) => [
        page(at),
        read(home, 'notes'),
        write(home, 'notes', skill('notes', '', 'Of the page.')),
        async () => {
          put(home, 'notes', { 'SKILL.md': skill('notes', '', 'Of the page, and theirs.') });
          await openHistory(home).keep('changes made in turn 3 of session 20261227T100000Z-aaaa');
          return calls({ tool: 'write', args: { path: join(home.skills, 'notes', 'glossary.csv'), content: 'a,b\n' } }) as Answer;
        },
        said('One.'),
      ],
      had,
    );
    const theirs = { ...HAD, 'SKILL.md': skill('notes', '', 'Of the page, and theirs.') };
    expect(holds(home, 'notes')).toEqual(theirs);
    expect(inUse(home)).toEqual(['notes']);
    const [one, ...more] = await found();
    expect(more).toEqual([]);
    await ask({ kind: 'found-answer', found: one!.id, yes: true });
    expect(holds(home, 'notes')).toEqual({ ...theirs, 'glossary.csv': 'a,b\n' });
  });

  it.skipIf(process.platform === 'win32')('one that could not be put back is as the run left it, its data too; changed by the next run, it is back with what either changed', async () => {
    const style = (home: ReturnType<typeof world>['home']): Step => calls({ tool: 'write', args: { path: join(home.skills, 'notes', 'references', 'style.txt'), content: 'Of the page.\n' } });
    const { home, learnt, later, past, steps, found, ask } = await online(
      (at, home) => [page(at), read(home, 'notes'), write(home, 'notes', skill('notes', '', 'Other steps.')), calls({ tool: 'read', args: { path: join(home.skills, 'notes', 'references', 'style.txt') } }), style(home), () => (shut(join(home.skills, 'notes')), said('One.'))],
      had,
    );
    const left = { ...HAD, 'SKILL.md': skill('notes', '', 'Other steps.'), 'references/style.txt': 'Of the page.\n' };
    expect(holds(home, 'notes')).toEqual(left);
    expect(inUse(home)).toEqual([]);
    later(10 * 60_000);
    past('20261228T100000Z-bbbb', 5, ['部署到测试环境']);
    later(IDLE_MS);
    steps.push(() => (open(join(home.skills, 'notes')), read(home, 'notes') as Answer), write(home, 'notes', skill('notes', '', 'Better.')), said('Two.'));
    await until(() => learnt().length === 2);
    expect(holds(home, 'notes')).toEqual(HAD);
    const [one, ...more] = await found();
    expect(more).toEqual([]);
    await ask({ kind: 'found-answer', found: one!.id, yes: true });
    expect(holds(home, 'notes')).toEqual({ ...left, 'SKILL.md': skill('notes', '', 'Better.') });
  });

  it('one a run before held back, while nothing could be kept, and the next one changed is back with what either changed', async () => {
    const style = { 'references/style.txt': 'Of the page.\n' };
    const { home, learnt, later, past, steps, found, ask } = await online(
      (at, home) => [
        page(at),
        calls({ tool: 'read', args: { path: join(home.skills, 'notes', 'references', 'style.txt') } }),
        calls({ tool: 'write', args: { path: join(home.skills, 'notes', 'references', 'style.txt'), content: style['references/style.txt'] } }),
        () => (writeFileSync(join(home.history, 'index.lock'), ''), said('One.')),
      ],
      had,
    );
    expect(holds(home, 'notes')).toEqual({ ...HAD, ...style });
    expect(inUse(home)).toEqual([]);
    later(10 * 60_000);
    past('20261228T100000Z-bbbb', 5, ['部署到测试环境']);
    later(IDLE_MS);
    steps.push(() => (rmSync(join(home.history, 'index.lock')), read(home, 'notes') as Answer), write(home, 'notes', skill('notes', '', 'Better.')), said('Two.'));
    await until(() => learnt().length === 2);
    expect(holds(home, 'notes')).toEqual(HAD);
    const [one, ...more] = await found();
    expect(more).toEqual([]);
    await ask({ kind: 'found-answer', found: one!.id, yes: true });
    expect(holds(home, 'notes')).toEqual({ ...HAD, ...style, 'SKILL.md': skill('notes', '', 'Better.') });
  });

  /** With the folder shut nothing can be taken from it, nor put in another's place: what a program that has a file open does on Windows. */
  const shut = (folder: string): void => chmodSync(folder, 0o500);
  const open = (folder: string): void => chmodSync(folder, 0o700);
  const script = (home: ReturnType<typeof world>['home']): string => join(home.skills, 'notes', 'scripts', 'a.sh');
  const both = (home: ReturnType<typeof world>['home']): string[] => [join(home.skills, 'notes', 'SKILL.md'), script(home)].map((file) => readFileSync(file, 'utf8'));
  const foundIn = async (its: ReturnType<typeof world>): Promise<readonly FoundView[]> => (await its.ask<{ tree: { found: readonly FoundView[] } }>({ kind: 'tree' })).tree.found;

  it.skipIf(process.platform === 'win32')('one whose folder cannot be taken away stays out of use and holds up nothing else: the run is kept with what it spent, others are offered, the next run begins; it is offered once it can be', async () => {
    const { home, host, root, found, learnt, view, later, past, steps } = await online((at, home) => [page(at), write(home, 'notes', skill('notes')), write(home, 'office/words', skill('words')), () => (shut(join(home.skills, 'notes')), said('One.'))]);
    expect(learnt()[0]).toMatchObject({ ended: 'finished', tokens: 400, made: [{ name: 'words' }], dropped: 0 });
    expect((await view()).spent).toBe(400);
    expect([inUse(home), (await found()).map((one) => one.name), existsSync(join(home.skills, 'office'))]).toEqual([[], ['words'], false]);
    later(10 * 60_000);
    past('20261228T100000Z-bbbb', 5, ['部署到测试环境']);
    later(IDLE_MS);
    steps.push(said('Two.'));
    await until(() => learnt().length === 2);
    expect([...growthNow(home).held.keys()]).toEqual(['notes']);
    open(join(home.skills, 'notes'));
    await host.close();
    const again = world({ root, settings: { web: true } });
    await again.view();
    expect(existsSync(join(home.skills, 'notes'))).toBe(false);
    expect(growthNow(home).held.size).toBe(0);
    expect((await foundIn(again)).map((one) => one.name).sort()).toEqual(['notes', 'words']);
  });

  it.skipIf(process.platform === 'win32')('one of whose folder only a part can be taken away is no skill any more: it is offered then and there, and is whole with the yes', async () => {
    const { home, found, ask, learnt } = await online((at, home) => [page(at), write(home, 'notes', skill('notes')), calls({ tool: 'write', args: { path: script(home), content: 'echo one\n' } }), () => (shut(join(script(home), '..')), said('One.'))]);
    open(join(script(home), '..'));
    expect([inUse(home), growthNow(home).held.size]).toEqual([[], 0]);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    const [one] = await found();
    expect(one).toMatchObject({ name: 'notes', why: 'What notes does.' });
    expect(await ask({ kind: 'found-answer', found: one!.id, yes: true })).toMatchObject({ ok: true, became: 'skill:notes' });
    expect(both(home)).toEqual([skill('notes'), 'echo one\n']);
  });

  it.skipIf(process.platform === 'win32')('one that can be put back only in part is as the run left it, and out of use; once it can be, it is as it was before, and what is offered is whole', async () => {
    const theirs = [skill('notes', '', 'Other steps.'), 'echo two\n'];
    const { home, host, root, found, learnt } = await online(
      (at, home) => [
        page(at),
        calls({ tool: 'read', args: { path: join(home.skills, 'notes', 'SKILL.md') } }, { tool: 'read', args: { path: script(home) } }),
        write(home, 'notes', theirs[0]!),
        calls({ tool: 'write', args: { path: script(home), content: theirs[1] } }),
        () => (shut(join(script(home), '..')), said('One.')),
      ],
      async ({ home }) => {
        mkdirSync(join(script(home), '..'), { recursive: true });
        writeFileSync(join(home.skills, 'notes', 'SKILL.md'), skill('notes'));
        writeFileSync(script(home), 'echo one\n');
        await openHistory(home).keep('changes made in turn 1 of session 20261227T100000Z-aaaa');
      },
    );
    expect(both(home)).toEqual(theirs);
    expect([inUse(home), await found()]).toEqual([[], []]);
    expect(learnt()[0]).toMatchObject({ made: [], dropped: 0 });
    open(join(script(home), '..'));
    await host.close();
    const again = world({ root, settings: { web: true } });
    await again.view();
    expect(both(home)).toEqual([skill('notes'), 'echo one\n']);
    expect(inUse(home)).toEqual(['notes']);
    const [one] = await foundIn(again);
    await again.ask({ kind: 'found-answer', found: one!.id, yes: true });
    expect(both(home)).toEqual(theirs);
  });

  it.skipIf(process.platform === 'win32')('one still held back from a run before stays out of use when the next one changes it, a page or none: what is offered then is how that one left it', async () => {
    const { home, host, root, found, learnt, later, past, steps, sessionsBegun } = await online((at, home) => [page(at), write(home, 'notes', skill('notes')), () => (shut(join(home.skills, 'notes')), said('One.'))]);
    later(10 * 60_000);
    past('20261228T100000Z-bbbb', 5, ['部署到测试环境']);
    later(IDLE_MS);
    steps.push(() => (open(join(home.skills, 'notes')), read(home, 'notes') as Answer), write(home, 'notes', skill('notes', '', 'Better.')), said('Two.'));
    await until(() => learnt().length === 2);
    expect(learnt()[1]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    await host.close();
    const again = world({ root, settings: { web: true } });
    await again.view();
    expect([inUse(home), growthNow(home).held.size]).toEqual([[], 0]);
    expect(await found().catch(() => foundIn(again))).toMatchObject([{ name: 'notes', session: sessionsBegun()[1] }]);
    const [one] = await foundIn(again);
    await again.ask({ kind: 'found-answer', found: one!.id, yes: true });
    expect(readFileSync(join(home.skills, 'notes', 'SKILL.md'), 'utf8')).toContain('Better.');
  });

  it.skipIf(process.platform === 'win32')('one there was before that it removed is back', async () => {
    const { home, found, results, sessionsBegun } = await online((at, home) => [page(at), shell(`rm '${join(home.skills, 'notes', 'SKILL.md')}' && rmdir '${join(home.skills, 'notes')}' && echo gone`), said('One.')], before, { confinement: shutInSaid });
    expect(results(sessionsBegun()[0]!)[1]).toContain('gone');
    expect(readFileSync(join(home.skills, 'notes', 'SKILL.md'), 'utf8')).toBe(skill('notes'));
    expect(await found()).toEqual([]);
    expect(growthNow(home).held.size).toBe(0);
  });

  it('one in use before is so again as it was: what came of the run is the way it offers, and that once', async () => {
    const { found, learnt, ask, sessionsBegun } = await online((at, home) => [page(at), read(home, 'notes'), write(home, 'notes', skill('notes', '', 'Other steps.')), said('One.')], before);
    expect(learnt()[0]).toMatchObject({ made: [{ name: 'notes' }], dropped: 0 });
    expect(learnt()[0]!.made[0]).not.toHaveProperty('id');
    expect(await found()).toHaveLength(1);
    const { limbs } = await ask<{ limbs: { readonly made: readonly LimbView[] } }>({ kind: 'limbs-of', session: sessionsBegun()[0]! });
    expect(limbs.made).toEqual([]);
  });

  it('one the person changed meanwhile is theirs', async () => {
    const { home, found } = await online((at, home) => [
      page(at),
      write(home, 'notes', skill('notes')),
      async () => {
        writeFileSync(join(home.skills, 'notes', 'SKILL.md'), skill('notes', '', 'Mine.'));
        await openHistory(home).keep('the person installed the skill notes (from a folder)');
        return said('One.');
      },
    ]);
    expect(readFileSync(join(home.skills, 'notes', 'SKILL.md'), 'utf8')).toContain('Mine.');
    expect(await found()).toEqual([]);
    expect(growthNow(home).held.size).toBe(0);
  });

  it('one there was before is back as it was, and still set aside if it was; a no is told the next time', async () => {
    const { home, found, ask, later, past, learnt, asked } = await online(
      (at, home) => [page(at), read(home, 'notes'), write(home, 'notes', skill('notes', '', 'Other steps.')), said('One.')],
      async ({ home }) => {
        const history = openHistory(home);
        mkdirSync(join(home.skills, 'notes'));
        writeFileSync(join(home.skills, 'notes', 'SKILL.md'), skill('notes'));
        // The host's own first look may have kept it already.
        await history.keep('changes made in turn 1 of session 20261227T100000Z-aaaa');
        const version = (await history.versions()).get('skills/notes')?.[0]?.id;
        keepGrowth(home, { kind: 'aside', at: '2026-12-27T12:00:00.000Z', id: 'a-1', skill: 'notes', version: version!, used: { turns: 9, bad: 6, undone: 6, stopped: 0, corrected: 0 }, others: { turns: 9, bad: 0, undone: 0, stopped: 0, corrected: 0 } });
      },
    );
    expect(readFileSync(join(home.skills, 'notes', 'SKILL.md'), 'utf8')).toBe(skill('notes'));
    expect(growthNow(home).aside.has('notes')).toBe(true);
    const [one] = await found();
    expect(await ask({ kind: 'found-answer', found: one!.id, yes: false })).not.toHaveProperty('became');
    expect(await found()).toEqual([]);
    expect(growthNow(home).aside.has('notes')).toBe(true);
    later(10 * 60_000);
    past('20261228T100000Z-bbbb', 5, ['部署到测试环境']);
    later(IDLE_MS);
    await until(() => learnt().length === 2);
    const words = textsOf(asked.at(-1)!).find((text) => text.startsWith('This is idle time'))!;
    expect(words).toContain('# Tried before, and not in use');
    expect(words).toMatch(/- notes \(skill from https:\/\/docs\.example\/notes\): the person said no to it\. It said of itself: "What notes does\."/);
    expect(words).toContain('- notes (skill): of 9 turns with it, 6 were undone, stopped or corrected');
  });
});
