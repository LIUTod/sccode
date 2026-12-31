/** A goal: turn after turn while it is open and the budget lasts; the model says when it is done or needs the person. */

import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement, Lock } from '@sccode/hands';
import { check as brokenIn, type Line } from '@sccode/home/format';
import { openHome, sessionFolder } from '@sccode/home/store';
import type { Answer, Failure, HandContext, HandResult, Model, Request } from '@sccode/kernel';

import { atLeast, patience } from '../limits.ts';
import { exportMarkdown } from './export.ts';
import { checkCame, goalHands, goalNews as goalNewsOf, goalOf, goalStandsNews, goalTurnOf, idleTurns, restBeside, used, type Goal } from './goal.ts';
import { APP_SEED, ENDED_INSIDE, openSession, type Session, type SessionSetup } from './session.ts';
import { counting } from './tokens.ts';
import { asCrashed, LONG_MS, posixShell, until as came } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const call = (tool: string, args: unknown) => ({ tool, args });
/** The library is reached from code: `sccode call <entry> '<json>'` in a command. */
const library = (entry: string, args: unknown) => call('shell', { command: `sccode call ${entry} '${JSON.stringify(args)}'` });
type Step = (request: Request) => Answer | Failure | Promise<Answer>;

function setup(steps: Step[], more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-goal-'));
  made.push(root);
  const home = more.home ?? openHome(join(root, '.sccode'), APP_SEED);
  const project = more.project ?? join(root, 'project');
  if (more.project === undefined) mkdirSync(project);
  const requests: Request[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      const next = steps.shift();
      return next === undefined ? said('Nothing more.') : next(request);
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', ...more });
  open.push(session);
  return { session, requests, project, home };
}

const settled = async (done: () => boolean): Promise<void> => expect(await came(done)).toBe(true);
/** A project whose picture, before a turn and after it, is taken as this says: until then the turn is not over. */
const pictured = (take: () => Promise<unknown>) =>
  ({ take: async () => void (await take()), told: async () => {}, instructed: () => undefined, lost: async () => [], close: async () => {}, leftOut: async () => new Set(), why: () => undefined, glance: async () => undefined, contents: async () => new Map(), tooBig: async () => [] }) as unknown as NonNullable<SessionSetup['snapshots']>;
const turnsBy = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'turn-start' ? [line.by] : []));
const goalNews = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' && line.text?.startsWith('The goal the person set:') === true ? [line.text] : []));
const goals = (session: Session): unknown[] => session.lines().flatMap((line) => (line.kind === 'set' && line.what === 'goal' ? [line.to] : []));

describe('a goal', () => {
  it('goes on turn after turn, told what is left, until the model says it is done', async () => {
    const { session } = setup([() => said('Working on it.'), () => said('', [library('goal.done', { summary: 'All tests pass.' })]), () => said('Done.')]);
    session.setGoal('Make the tests pass.', { turns: 5 });
    await settled(() => session.goal()?.state === 'done');
    expect(turnsBy(session)).toEqual(['app', 'app']);
    const news = goalNews(session);
    expect(news[0]).toBe('The goal the person set: Make the tests pass.\nTurn 1 of it. Left: 4 turns after this one. It ends when you say it is done (goal.done) or that it needs the person (goal.blocked), or when the budget runs out.');
    expect(news[1]).toMatch(/^The goal the person set: Make the tests pass\.\nTurn 2 of it\. Left: 3 turns after this one\./);
    expect(session.goal()).toMatchObject({ text: 'Make the tests pass.', state: 'done', why: 'All tests pass.' });
    expect(goals(session).map((goal) => (goal as { state: string }).state)).toEqual(['active', 'done']);
  });

  it('the turn its words begin can be read back from them', () => {
    const goal = { text: 'Ship it.\nAll of it.', budget: { turns: 5 }, state: 'active' as const, from: 0 };
    expect(goalTurnOf(goalNewsOf(goal, { turns: 2, minutes: 0, tokens: 0 }))).toBe(3);
    expect(goalTurnOf('The person said: Turn 3 of it.')).toBeUndefined();
  });

  it('what it has used, as the person is shown it: turns begun, tokens spent, minutes its turns ran', async () => {
    const { session } = setup([() => said('Working on it.'), () => said('', [library('goal.done', { summary: 'Done.' })]), () => said('Done.')]);
    expect(session.goalUse()).toBeUndefined();
    session.setGoal('Make the tests pass.', { turns: 5 });
    await settled(() => session.goal()?.state === 'done');
    const use = session.goalUse();
    expect(use).toMatchObject({ turns: 2 });
    expect(use!.tokens).toBeGreaterThan(0);
    expect(use!.minutes).toBeGreaterThanOrEqual(0);
  });

  it('the hours sccode was not running after a crash are none of its minutes', () => {
    const at = (day: number, minute: number): string => new Date(Date.UTC(2026, 11, day, 22, minute)).toISOString();
    const lines = [
      { kind: 'set', at: at(17, 0), what: 'goal', to: {}, by: 'person' },
      { kind: 'turn-start', at: at(17, 1), n: 1, after: 0, by: 'app' },
      { kind: 'said', at: at(17, 1), who: 'app', text: 'The goal the person set: x\nTurn 1 of it.' },
      { kind: 'call', at: at(17, 5), id: 'c1.1', tool: 'shell', args: {} },
      // Opened again the next day.
      { kind: 'result', at: at(18, 0), call: 'c1.1', ok: false, lost: true },
      { kind: 'turn-end', at: at(18, 0), n: 1, reason: 'lost', by: 'app' },
      { kind: 'turn-start', at: at(18, 1), n: 2, after: 1, by: 'app', continues: 1 },
      { kind: 'turn-end', at: at(18, 3), n: 2, reason: 'done' },
    ].map((line, n) => ({ ...line, line: n })) as Line[];
    const goal: Goal = { text: 'x', budget: { minutes: 60 }, state: 'active', from: 0 };
    expect(used(goal, lines, () => 0)).toMatchObject({ turns: 2, minutes: 6 });
  });

  it('waits for what asked to wake it when it ends, instead of a turn after another meanwhile', { timeout: atLeast(30_000) }, async () => {
    const { session } = setup([
      () => said('', [call('shell', { command: 'sleep 2; echo built', background: true, wake: true })]),
      () => said('Waiting for the build.'),
      () => said('', [library('goal.done', { summary: 'Built.' })]),
      () => said('Done.'),
    ]);
    session.setGoal('Build it.', { turns: 9 });
    await expect.poll(() => session.goal()?.state, { timeout: LONG_MS }).toBe('done');
    expect(turnsBy(session)).toEqual(['app', 'app']);
    expect(session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [line.text!.split('\n')[0]] : []))).toEqual(['The goal the person set: Build it.', expect.stringMatching(/^Background job \S+ ended/)]);
  });

  it('undone while it waits: paused, as when a turn of it is stopped; nothing begins until the person says so', { timeout: atLeast(30_000) }, async () => {
    const { session, requests } = setup([() => said('', [call('shell', { command: 'sleep 30', background: true, wake: true })]), () => said('Waiting for it.')], { goalWaits: 700 });
    session.setGoal('Build it.', { turns: 9 });
    await settled(() => !session.running && requests.length === 2);
    await session.undo(0);
    expect(session.goal()).toMatchObject({ state: 'paused', why: 'the person stopped it' });
    await new Promise((wait) => setTimeout(wait, 1200));
    expect(requests).toHaveLength(2);
    session.goalState('active');
    await settled(() => requests.length > 2);
  });

  it('waits for a command let go of because the person spoke: the next turn begins when it ends, or after a while; not at once', { timeout: atLeast(30_000) }, async () => {
    const spokenOver = async (more: Partial<SessionSetup> = {}): Promise<ReturnType<typeof setup>> => {
      const made = setup([() => said('', [call('shell', { command: 'while [ ! -e go ]; do sleep 0.05; done; echo built' })]), () => said('In the shop.'), () => said('', [library('goal.done', { summary: 'Built.' })]), () => said('Done.')], { letGoMs: 200, ...more });
      made.session.setGoal('Build it.', { turns: 9 });
      await settled(() => made.session.lines().some((line) => line.kind === 'gate'));
      void made.session.send('Which folder is it in?');
      await settled(() => made.session.lines().some((line) => line.kind === 'turn-end'));
      return made;
    };
    const { session, requests, project } = await spokenOver();
    await new Promise((wait) => setTimeout(wait, 700));
    expect(requests).toHaveLength(2);
    writeFileSync(join(project, 'go'), '');
    await expect.poll(() => session.goal()?.state, { timeout: LONG_MS }).toBe('done');
    expect(session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [line.text!.split('\n')[0]] : []))).toEqual(['The goal the person set: Build it.', expect.stringMatching(/^Background job c1\.1 ended/)]);

    const server = await spokenOver({ goalWaits: 900 });
    await new Promise((wait) => setTimeout(wait, 400));
    expect(server.requests).toHaveLength(2);
    await expect.poll(() => server.session.goal()?.state, { timeout: LONG_MS }).toBe('done');
    expect(goalNews(server.session)).toHaveLength(2);
  });

  it('does not wait for one that did not ask, a server left running say; nor for ever for one that did', { timeout: atLeast(30_000) }, async () => {
    const beside = setup([() => said('', [call('shell', { command: 'sleep 5', background: true })]), () => said('It runs.'), () => said('', [library('goal.done', { summary: 'Up.' })]), () => said('Done.')]).session;
    beside.setGoal('Have it running.', { turns: 9 });
    await expect.poll(() => beside.goal()?.state, { timeout: LONG_MS }).toBe('done');
    expect(goalNews(beside)).toHaveLength(2);

    const long = setup([() => said('', [call('shell', { command: 'sleep 5', background: true, wake: true })]), () => said('Waiting.'), () => said('', [library('goal.blocked', { need: 'Is it stuck?' })]), () => said('Asked.')], { goalWaits: 100 }).session;
    long.setGoal('Build it.', { turns: 9 });
    await expect.poll(() => long.goal()?.state, { timeout: LONG_MS }).toBe('blocked');
    expect(goalNews(long)).toHaveLength(2);
  });

  it('stops when its budget runs out, saying which part; needs the person when the model says so', async () => {
    const outOf = setup([() => said('One.'), () => said('Two.')]).session;
    outOf.setGoal('Keep going.', { turns: 2 });
    await settled(() => outOf.goal()?.state === 'out');
    expect(turnsBy(outOf)).toEqual(['app', 'app']);
    expect(outOf.goal()).toMatchObject({ state: 'out', why: 'its 2 turns are used' });

    const stuck = setup([() => said('', [library('goal.blocked', { need: 'Which database should it use?' })]), () => said('Asked.')]).session;
    stuck.setGoal('Set up the database.', { minutes: 30 });
    await settled(() => stuck.goal()?.state === 'blocked');
    expect(stuck.goal()).toMatchObject({ state: 'blocked', why: 'Which database should it use?' });
  });

  it('its minutes used mid-turn: the turn ends before its next question, and so does the goal', async () => {
    let past = 0;
    const later = (minutes: number, answer: Answer) => (): Answer => ((past += minutes * 60_000), answer);
    const { session, requests } = setup([later(4, said('', [call('shell', { command: 'echo a' })])), later(7, said('', [call('shell', { command: 'echo b' })])), () => said('Never asked.')], { now: () => new Date(Date.now() + past) });
    const seen: number[] = [];
    session.on((event) => event.kind === 'fact' && event.line.kind === 'result' && seen.push(Math.floor(session.goalUse()!.minutes)));
    session.setGoal('Take your time.', { minutes: 10 });
    await settled(() => session.goal()?.state === 'out');
    expect(requests).toHaveLength(2);
    // The turn at work is in what the person is shown of it.
    expect(seen).toEqual([4, 11]);
    expect(session.lines().find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'budget' });
    expect(session.goal()).toMatchObject({ state: 'out', why: 'its 10 minutes are used' });
  });

  it.each(['unreachable', 'overloaded', 'rate'] as const)('minutes its model service was waited for (%s) are not of its budget', async (why) => {
    let past = 0;
    const later = (minutes: number, answer: Answer) => (): Answer => ((past += minutes * 60_000), answer);
    const away = { cost: { in: 1, out: 1, before: { tries: 20, ms: 9 * 60_000, why } } };
    const { session } = setup([later(12, { ...said('', [call('shell', { command: 'echo a' })]), ...away }), later(1, said('', [library('goal.done', { summary: 'Done.' })])), () => said('Done.')], { now: () => new Date(Date.now() + past) });
    session.setGoal('Take your time.', { minutes: 10 });
    await settled(() => session.goal()?.state !== 'active');
    expect(session.goal()).toMatchObject({ state: 'done' });
    expect(Math.floor(session.goalUse()!.minutes)).toBe(4);
  });

  it('its tokens spent, where the service never says what an answer used: counted by length, it ends all the same', async () => {
    const quiet = counting({ ask: async () => ({ said: [{ type: 'text', text: 'Going on.' }], calls: [], cost: {}, finish: 'end' }) });
    const { session } = setup([], { model: quiet });
    session.setGoal('Spend.', { tokens: 100 });
    await settled(() => session.goal()?.state === 'out');
    expect(session.goal()).toMatchObject({ why: 'its 100 tokens are spent' });
    expect(session.lines().filter((line) => line.kind === 'model')).toEqual([expect.objectContaining({ estimated: true, in: expect.any(Number) as number }) as unknown]);
  });

  it('its tokens spent mid-turn: the turn ends there, and so does the goal', async () => {
    const { session } = setup([() => said('', [call('shell', { command: 'echo a' })]), () => said('', [call('shell', { command: 'echo b' })]), () => said('Never asked.')]);
    session.setGoal('Spend.', { tokens: 15 });
    await settled(() => session.goal()?.state === 'out');
    expect(session.lines().find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'budget' });
    expect(session.goal()).toMatchObject({ state: 'out', why: 'its 15 tokens are spent' });
  });

  it('the person stops a turn: paused; set going again, it goes on. A turn that fails: paused, saying why', async () => {
    let session: Session | undefined;
    const made = setup([
      () => {
        session!.stop();
        return said('Stopped before this.');
      },
      () => said('', [library('goal.done', { summary: 'Finished.' })]),
      () => said('Done.'),
    ]);
    session = made.session;
    session.setGoal('Tidy up.', { turns: 4 });
    await settled(() => session!.goal()?.state === 'paused');
    expect(session.goal()).toMatchObject({ state: 'paused', why: 'the person stopped it' });
    session.goalState('active');
    await settled(() => session!.goal()?.state === 'done');
    expect(turnsBy(session)).toEqual(['app', 'app']);

    const failing = setup([() => ({ failure: 'unavailable', message: 'the service is down', cost: {} })]).session;
    failing.setGoal('Try.', { turns: 3 });
    await settled(() => failing.goal()?.state === 'paused');
    expect(failing.goal()?.why).toMatch(/^the last turn failed: .*the service is down/);
    expect(turnsBy(failing)).toEqual(['app']);
    failing.goalState('ended');
    expect(failing.goal()).toMatchObject({ state: 'ended' });
  });

  it('the model service out of reach for now (a rate limit, say): it waits, and goes on by itself when the time comes', async () => {
    const away: Failure = { failure: 'other', message: 'rate limited', transient: true, cost: {} };
    const { session } = setup([() => away, () => said('', [library('goal.done', { summary: 'Done after all.' })]), () => said('Done.')], { waitBeforeRetry: () => 300 });
    session.setGoal('Finish it.', { turns: 5 });
    await settled(() => session.goal()?.state === 'paused');
    expect(session.goal()).toMatchObject({ state: 'paused', waits: 1, resumeAt: expect.any(String) as unknown, why: expect.stringMatching(/^the model service could not be reached \(rate limited\); trying again at /) as unknown });
    // It is the goal's to go on with, not a turn's of its own.
    await expect(session.goOn()).rejects.toThrow('the goal goes on by itself');
    await settled(() => session.goal()?.state === 'done');
    expect(session.goal()).toMatchObject({ state: 'done', why: 'Done after all.' });
    expect(session.goal()).not.toHaveProperty('resumeAt');
  });

  it('out of reach twelve times running: it stops waiting, and waits for the person', async () => {
    const away: Failure = { failure: 'other', message: 'rate limited', transient: true, cost: {} };
    const { session } = setup(Array.from({ length: 13 }, () => () => away), { waitBeforeRetry: () => 5 });
    session.setGoal('Try hard.', { turns: 50 });
    await settled(() => session.goal()?.state === 'paused' && session.goal()?.resumeAt === undefined);
    expect(session.goal()).toMatchObject({ state: 'paused', waits: 12, why: expect.stringMatching(/tried 12 times/) as unknown });
  });

  it('set from the conversation: needs the person\'s yes, and begins when that turn ends', async () => {
    const asked: string[] = [];
    const { session } = setup([() => said('', [library('goal.set', { goal: 'Tidy the code.', turns: 1 })]), () => said('Set.'), () => said('Tidied.')], {
      ask: async (question) => {
        asked.push(question.why);
        return true;
      },
    });
    await session.send('Make tidying the code a goal, one turn.');
    await settled(() => session.goal()?.state === 'out');
    expect(asked).toEqual([`set up work that runs when no one is watching: a goal in ${session.lines()[0]!.kind === 'session' ? (session.lines()[0] as { project: string }).project : ''}, worked on until it is done or 1 turns are used: Tidy the code.`]);
    expect(turnsBy(session)).toEqual(['person', 'app']);
    expect(goals(session).map((goal) => (goal as { state: string }).state)).toEqual(['active', 'out']);
  });
});

describe('a part of a goal\'s budget at 0', () => {
  const NO_LIMIT = 'Make it green.\nTurn 1 of it. It has no limit. It ends when you say it is done (goal.done) or that it needs the person (goal.blocked).';

  it('is no limit: with all three at 0 it begins, and goes on until the model says it is done', async () => {
    const { session } = setup([...Array.from({ length: 12 }, () => [() => said('', [call('shell', { command: 'echo on' })]), () => said('Going on.')]).flat(), () => said('', [library('goal.done', { summary: 'Green.' })]), () => said('Done.')]);
    session.setGoal('Make it green.', { turns: 0, tokens: 0, minutes: 0 });
    expect(session.goal()).toMatchObject({ state: 'active' });
    expect(session.goal()!.budget).toEqual({});
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(goalNews(session)).toHaveLength(13);
    expect(goalNews(session)[0]).toBe(`The goal the person set: ${NO_LIMIT}`);
    expect(goalTurnOf(goalNews(session)[12]!)).toBe(13);
  });

  it('leaves the other parts as they are; what is no whole number, or below 0, is refused', async () => {
    const { session } = setup([]);
    session.setGoal('Keep going.', { turns: 2, tokens: 0 });
    expect(session.goal()!.budget).toEqual({ turns: 2 });
    await settled(() => session.goal()?.state === 'out');
    expect(session.goal()).toMatchObject({ why: 'its 2 turns are used' });
    for (const budget of [{ turns: -1 }, { tokens: 1.5 }, { turns: 3, minutes: Number.NaN }]) expect(() => session.setGoal('Keep going.', budget)).toThrow('is a whole number, or 0 for no limit');
  });

  it('is none from the conversation too, as a part not named is; the person is asked so', async () => {
    for (const [given, says] of [[{ turns: 0 }, 'until it is done, with no limit: Tidy the code.'], [{}, 'until it is done, with no limit: Tidy the code.'], [{ turns: 1, tokens: 0 }, 'until it is done or 1 turns are used: Tidy the code.']] as const) {
      const asked: string[] = [];
      const { session, requests } = setup([() => said('', [library('goal.set', { goal: 'Tidy the code.', ...given })]), () => said('Set.'), () => said('', [library('goal.blocked', { need: 'Which part?' })]), () => said('Asked.')], { ask: async (question) => (asked.push(question.why), true) });
      await session.send('Make tidying the code a goal.');
      await settled(() => session.goal()?.state === 'blocked' && !session.running);
      expect(asked).toEqual([expect.stringContaining(`, worked on ${says}`)]);
      expect(session.goal()!.budget).toEqual('turns' in given && given.turns === 1 ? { turns: 1 } : {});
      expect(JSON.stringify(requests[1]!.messages)).toContain(`Goal set (${'turns' in given && given.turns === 1 ? '1 turns' : 'no limit'}): it begins when this turn ends.`);
    }
  });

  it('is none in a record that has it so: opened again, it is not over at once', async () => {
    const first = setup([() => said('Yes.')]);
    await first.session.send('Look around.');
    const { id, folder } = first.session;
    await first.session.close();
    const line = { line: readFileSync(folder.records, 'utf8').trim().split('\n').length, at: new Date().toISOString(), kind: 'set', what: 'goal', to: { text: 'Make it green.', budget: { turns: 0, tokens: 0 }, state: 'paused', from: 1 }, by: 'person' };
    appendFileSync(folder.records, `${JSON.stringify(line)}\n`);
    const { session } = setup([() => said('', [library('goal.done', { summary: 'Green.' })]), () => said('Done.')], { home: first.home, project: first.project, id });
    expect(session.goal()).toMatchObject({ text: 'Make it green.', state: 'paused' });
    expect(session.goal()!.budget).toEqual({});
    session.goalState('active');
    await settled(() => session.goal()?.state === 'done');
    expect(goalNews(session)).toEqual([`The goal the person set: ${NO_LIMIT}`]);
  });

  it('read twice, such a goal is one and the same: a face may ask again and again', () => {
    const to = { text: 'x', budget: { turns: 0, tokens: 5 }, state: 'active', from: 1 };
    expect(goalOf(to)).toEqual({ ...to, budget: { tokens: 5 } });
    expect(goalOf(to)).toBe(goalOf(to));
    const plain = { text: 'x', budget: { turns: 3 }, state: 'active', from: 1 };
    expect(goalOf(plain)).toBe(plain);
  });
});

describe('a goal\'s check', () => {
  const done = (summary = 'Green.') => said('', [library('goal.done', { summary })]);
  const needs = (need: string) => said('', [library('goal.blocked', { need })]);
  /** What the model was answered when it said the goal was done. */
  const told = (session: Session): string[] => {
    const calls = new Set(session.lines().flatMap((line) => (line.kind === 'call' && line.tool === 'goal.done' ? [line.id] : [])));
    return session.lines().flatMap((line) => (line.kind === 'result' && calls.has(line.call) ? [line.text ?? ''] : []));
  };
  /** The checks as the record has them: each a command inside the call that asked for it. */
  const checks = (session: Session): unknown[] =>
    session.lines().flatMap((line) => (line.kind === 'call' && line.tool === 'shell' && line.parent !== undefined ? [[line.id, line.args, session.lines().find((one) => one.kind === 'gate' && one.call === line.id)] as const] : [])).map(([id, args, gate]) => [id, args, gate?.kind === 'gate' && gate.allow]);
  const runs = (session: Session, call = 'c1.1.1.1') => settled(() => session.lines().some((line) => line.kind === 'gate' && line.call === call));
  /** One that goes on until the project has `go`, and passes where it has `ready`. */
  const HELD = 'while [ ! -e go ]; do sleep 0.05; done; test -e ready';
  /** While it runs, the command that asked for it goes to the background, and its turn ends. */
  const away = async (session: Session, requests: readonly Request[]) => {
    await runs(session);
    expect(session.steps.background('c1.1')).toBe(true);
    await settled(() => requests.length === 2 && !session.running);
  };

  it('until it passes the goal is not done: what came of it goes to the model, and how often it ran is kept', async () => {
    const check = 'echo looking; test -e ready';
    const { session } = setup([() => done(), () => said('', [call('shell', { command: 'touch ready' })]), () => done('Green now.'), () => said('Done.')]);
    session.setGoal('Make it green.', { turns: 5 }, false, check);
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(told(session)).toEqual([`Not done yet: its check did not pass.\n${check}\nlooking\n(exit code 1)`, `Noted: the goal is done, as this turn ends. Its check passed.\n${check}\nlooking`]);
    expect(session.goal()).toMatchObject({ why: 'Green now.', check, checked: { how: 'passed', times: 2, at: expect.any(String) as unknown } });
    expect(checks(session)).toEqual([['c1.1.1.1', { command: check, timeout: 600 }, true], ['c1.3.1.1', { command: check, timeout: 600 }, true]]);
    expect(brokenIn(session.lines()).broken).toEqual([]);
    expect(goalNews(session)).toEqual([`The goal the person set: Make it green.\nTurn 1 of it. Left: 4 turns after this one. It ends when you say it is done (goal.done) or that it needs the person (goal.blocked), or when the budget runs out. goal.done runs its check, and it is done once that passes: ${check}`]);
  });

  it('past its time it did not pass, and that is said', async () => {
    const { session } = setup([() => done(), () => needs('It hangs.'), () => said('Asked.')], { checkSeconds: 1 });
    session.setGoal('Make it green.', {}, false, 'echo on; sleep 30');
    await settled(() => session.goal()?.state === 'blocked' && !session.running);
    expect(told(session)).toEqual(['Not done yet: its check did not pass.\necho on; sleep 30\non\n(stopped after 1 s: it ran past its time)']);
    expect(session.goal()).toMatchObject({ checked: { how: 'failed', times: 1 } });
  });

  it('refused, or stopped by the person, it was not run: told apart from one that did not pass, and no run of it', async () => {
    const asked: string[] = [];
    const refused = setup([() => done(), () => needs('A yes for the check.'), () => said('Asked.')], { mode: 'careful', ask: async ({ why }) => (asked.push(why), false) }).session;
    refused.setGoal('Make it green.', {}, false, 'npm test');
    await settled(() => refused.goal()?.state === 'blocked' && !refused.running);
    expect(asked).toEqual(['run: npm test']);
    expect(told(refused)).toEqual(['Not done yet: its check could not be run.\nnpm test\nNot run. The person said no: run: npm test']);
    expect(refused.goal()).toMatchObject({ checked: { how: 'not-run', times: 0 } });

    const { session } = setup([() => done(), () => needs('Is it stuck?'), () => said('Asked.')]);
    session.setGoal('Make it green.', {}, false, 'sleep 30');
    await runs(session);
    expect(session.steps.stop('c1.1.1.1')).toBe(true);
    await settled(() => session.goal()?.state === 'blocked' && !session.running);
    expect(told(session)).toEqual([expect.stringMatching(/^Not done yet: its check could not be run\.\nsleep 30\n[\s\S]*\(The person stopped this step; the turn goes on\.\)$/)]);
    expect(session.goal()).toMatchObject({ checked: { how: 'not-run', times: 0 } });
  });

  it('the command that asked for it gone to the background, by its time or by the person: the goal waits, and passed, it is done with no turn at work', { timeout: atLeast(30_000) }, async () => {
    for (const [more, move] of [[{ defaultTimeout: 4 }, undefined], [{}, (session: Session) => session.steps.background('c1.1.1.1')]] as const) {
      const { session, requests, project } = setup([() => done(), () => said('Its check runs.'), () => said('It is done.')], more);
      const during: boolean[] = [];
      session.on((event) => event.kind === 'fact' && event.line.kind === 'set' && event.line.what === 'goal' && during.push(session.running));
      session.setGoal('Make it green.', { turns: 5 }, false, HELD);
      await runs(session);
      if (move !== undefined) expect(move(session)).toBe(true);
      await came(() => requests.length === 2 && !session.running, LONG_MS);
      await new Promise((wait) => setTimeout(wait, 300));
      expect(requests).toHaveLength(2);
      writeFileSync(join(project, 'ready'), '');
      writeFileSync(join(project, 'go'), '');
      await settled(() => session.goal()?.state === 'done');
      // The one it was set with, what came of its check, and its end: none while a turn ran.
      expect(during).toEqual([false, false, false]);
      await settled(() => requests.length === 3 && !session.running);
      expect(told(session)).toEqual([`Noted: the goal is done. Its check passed.\n${HELD}\n(no output)`]);
      expect(session.goal()).toMatchObject({ state: 'done', why: 'Green.', checked: { how: 'passed', times: 1 } });
      expect(turnsBy(session)).toEqual(['app', 'app']);
      expect(brokenIn(session.lines()).broken).toEqual([]);
    }
  });

  it('not passed there: the turn its end begins has what came of it, and the goal goes on', { timeout: atLeast(30_000) }, async () => {
    const { session, requests, project } = setup([() => done(), () => said('Its check runs.'), () => said('', [call('shell', { command: 'touch ready' })]), () => done('Green now.'), () => said('Done.')]);
    session.setGoal('Make it green.', { turns: 5 }, false, HELD);
    await away(session, requests);
    writeFileSync(join(project, 'go'), '');
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(told(session)).toEqual([`Not done yet: its check did not pass.\n${HELD}\n(exit code 1)`, `Noted: the goal is done, as this turn ends. Its check passed.\n${HELD}\n(no output)`]);
    expect(JSON.stringify(requests[2]!.messages.at(-1))).toContain('Not done yet: its check did not pass.');
    expect(session.goal()).toMatchObject({ checked: { how: 'passed', times: 2 } });
    expect(goalNews(session)).toHaveLength(1);
  });

  it('paused by the person, or another set in its place, while it runs: that it passed ends nothing', { timeout: atLeast(30_000) }, async () => {
    for (const [act, text, state] of [[(session: Session) => session.goalState('paused'), 'First.', 'paused'], [(session: Session) => session.setGoal('Second.', { turns: 9 }), 'Second.', 'blocked']] as const) {
      const { session, requests, project } = setup([() => done(), () => said('Its check runs.'), () => needs('What now?'), () => said('Asked.')]);
      session.setGoal('First.', { turns: 9 }, false, HELD);
      await away(session, requests);
      act(session);
      writeFileSync(join(project, 'ready'), '');
      writeFileSync(join(project, 'go'), '');
      await settled(() => told(session).length === 1 && !session.running && requests.length >= 4);
      expect(told(session)).toEqual([`Its check passed, but there is no such goal being worked on now.\n${HELD}\n(no output)`]);
      expect(goals(session).at(-1)).toMatchObject({ text, state });
      expect(goals(session).map((goal) => (goal as Goal).state)).not.toContain('done');
    }
  });

  it('stopped with the turn, or the turn taken back, while it runs: the goal waits for the person, and is not done', async () => {
    for (const act of [(session: Session) => session.stop(), (session: Session) => void session.undo(0)]) {
      const { session, project } = setup([() => done(), () => said('Yes.')]);
      session.setGoal('Make it green.', { turns: 5 }, false, HELD);
      await runs(session);
      act(session);
      writeFileSync(join(project, 'ready'), '');
      writeFileSync(join(project, 'go'), '');
      await settled(() => !session.running && told(session).length === 1);
      await new Promise((wait) => setTimeout(wait, 100));
      expect(session.goal()).toMatchObject({ state: 'paused', why: 'the person stopped it' });
      expect(session.goal()?.checked?.how).not.toBe('passed');
    }
  });

  it('one at a time: asked again while it runs, by the check itself even, it is not run once more', async () => {
    const { session } = setup([() => done('Once.'), () => needs('It asks itself.'), () => said('Asked.')]);
    session.setGoal('Make it green.', { turns: 5 }, false, `sccode call goal.done '{"summary":"Twice."}'`);
    await settled(() => session.goal()?.state === 'blocked' && !session.running);
    expect(told(session)).toEqual(['Not done yet: its check is running already, in c1.1.', expect.stringMatching(/^Not done yet: its check did not pass\.\n/)]);
    expect(session.goal()).toMatchObject({ checked: { how: 'failed', times: 1 } });
  });

  it('while the person is asked about it, the time of the command that asked for it stands still', { timeout: atLeast(30_000) }, async () => {
    // In seconds: more than the command takes by itself, less than the answer does.
    const time = patience(12, 3);
    const { session, requests } = setup([() => done(), () => said('Done.')], { mode: 'careful', defaultTimeout: time, ask: () => new Promise((answer) => setTimeout(answer, (time + 0.5) * 1000, true)) });
    session.setGoal('Make it green.', { turns: 5 }, false, 'echo fine');
    expect(await came(() => session.goal()?.state === 'done' && !session.running, LONG_MS)).toBe(true);
    expect(told(session)).toEqual(['Noted: the goal is done, as this turn ends. Its check passed.\necho fine\nfine']);
    expect(requests).toHaveLength(2);
    expect(session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1')).not.toHaveProperty('job');
  });

  it('set from the conversation: the person is asked with the command, and a goal the model sets has none but its own', async () => {
    const asked: string[] = [];
    const { session } = setup([() => said('', [library('goal.set', { check: 'test -e ready', goal: 'Tidy the code.', turns: 9 })]), () => said('Set.'), () => done(), () => said('', [call('shell', { command: 'touch ready' })]), () => done(), () => said('Done.')], { ask: async ({ why }) => (asked.push(why), true) });
    await session.send('Make tidying the code a goal.');
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(asked).toEqual([expect.stringMatching(/, worked on until it is done or 9 turns are used: Tidy the code\.\nIts check, run when it is said to be done: test -e ready$/)]);
    expect(session.goal()).toMatchObject({ text: 'Tidy the code.', check: 'test -e ready', checked: { how: 'passed', times: 2 } });
  });

  it('an empty one is none; a goal without one is done by the model\'s word, as before', async () => {
    const { session } = setup([() => done(), () => said('Done.')]);
    session.setGoal('Make it green.', { turns: 5 }, false, '  ');
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(told(session)).toEqual(['Noted: the goal is done, as this turn ends.']);
    expect(Object.keys(session.goal()!)).not.toEqual(expect.arrayContaining(['check']));
    expect(Object.keys(session.goal()!)).not.toEqual(expect.arrayContaining(['checked']));
  });

  it('how it ended is read from what its result says after the output, not from what it printed', () => {
    const came = (text: string, more: Partial<HandResult> = {}) => checkCame({ ok: false, text, ...more });
    expect(came('(exit code 1)', { ok: true })).toBe('passed');
    for (const text of ['1 failed\n(exit code 1)', '(stopped)\n(exit code 2)', 'on\n(ended by SIGKILL)', '(stopped after 600 s: it ran past its time)', '(exit code 1)\n(the lock lets nothing be written at /x, outside the project)']) expect(came(text), text).toBe('failed');
    for (const text of ['Not run. The person said no: run: npm test', 'Not run: stopped.', '(exit code 1)\n(stopped)', 'on\n(stopped: the person set read-only)', '(could not run: no such shell)', ENDED_INSIDE, '']) expect(came(text), text).toBe('not-run');
    expect(checkCame({ ok: false, parts: [{ type: 'text', text: 'a.png\n(exit code 1)' }, { type: 'image', path: 'files/a.png', mime: 'image/png' }] })).toBe('failed');
    expect(came('(exit code 1)', { stopped: 'person' })).toBe('not-run');
  });

  it('stopped, or its turn taken back, just as it passed: what the model said goes with it', async () => {
    const stop = new AbortController();
    const words: unknown[] = [];
    const goal: Goal = { text: 'x', budget: {}, state: 'active', from: 0, check: 'npm test' };
    const hands = goalHands({ lock: {} as Lock, project: '/p', current: () => goal, set: () => undefined, check: async () => (stop.abort(), { how: 'passed', text: 'ok' }), verdict: (...word) => (words.push(word), 'later') });
    const said = await hands.find(({ name }) => name === 'goal.done')!.run({ summary: 'Green.' }, { signal: stop.signal } as HandContext);
    expect([said, words]).toEqual([{ ok: false, text: 'Its check passed, but there is no such goal being worked on now.\nnpm test\nok' }, []]);
  });

  it('opened again, it has what came of it, and counts on', async () => {
    const first = setup([() => done(), () => said('Not yet.')]);
    first.session.setGoal('Make it green.', { turns: 9 }, false, 'test -e ready');
    // It goes on by itself: by the time this looks there may be more.
    await settled(() => first.requests.length >= 2);
    first.session.goalState('paused');
    await settled(() => !first.session.running);
    const { id } = first.session;
    await first.session.close();
    writeFileSync(join(first.project, 'ready'), '');
    const { session } = setup([() => done(), () => said('Done.')], { home: first.home, project: first.project, id });
    expect(session.goal()).toMatchObject({ state: 'paused', check: 'test -e ready', checked: { how: 'failed', times: 1 } });
    session.goalState('active');
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(session.goal()).toMatchObject({ checked: { how: 'passed', times: 2 } });
  });
});

describe('a goal beside a command that went to the background by its time, or by the person\'s hand', () => {
  /** Goes on until the project has the file. */
  const until = (file: string) => call('shell', { command: `while [ ! -e ${file} ]; do sleep 0.05; done; echo ${file} is there` });
  const write = (path: string) => said('', [call('write', { path, content: 'x\n' })]);
  const news = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [line.text!.split('\n')[0]!.replace(/^(Background job \S+).*/, '$1')] : []));
  const touch = (project: string, file: string): void => writeFileSync(join(project, file), '');
  /** Its commands sent there as they run, by the person. */
  const sent = async (session: Session, ...calls: readonly string[]) => {
    for (const one of calls) await settled(() => session.steps.background(one));
  };
  /** How long it waits for one, and the times it was asked that. */
  const waiting = (...ms: readonly number[]) => {
    const asked: number[] = [];
    return { asked, restBeside: (times: number) => (asked.push(times), ms[asked.length - 1] ?? 60_000) };
  };
  const quiet = (ms = 400) => new Promise((wait) => setTimeout(wait, ms));

  it('waits for its end, with no turn after another meanwhile; the turn that begins then is told of it', { timeout: atLeast(30_000) }, async () => {
    for (const byTime of [true, false]) {
      const { session, requests, project } = setup([() => said('', [until('built')]), () => said('It is building.'), () => said('', [library('goal.done', { summary: 'Built.' })]), () => said('Done.')], byTime ? { defaultTimeout: 1 } : {});
      session.setGoal('Build it.', { turns: 9 });
      if (!byTime) await sent(session, 'c1.1');
      await came(() => requests.length === 2 && !session.running, LONG_MS);
      await quiet();
      expect(requests).toHaveLength(2);
      expect(session.goal()).toMatchObject({ state: 'active' });
      touch(project, 'built');
      await settled(() => session.goal()?.state === 'done' && !session.running);
      expect(news(session)).toEqual(['The goal the person set: Build it.', 'Background job c1.1']);
    }
  });

  it('never ending, it is waited for five minutes, then fifteen, then thirty each time', { timeout: atLeast(30_000) }, async () => {
    expect([1, 2, 3, 4, 50].map((times) => restBeside(times) / 60_000)).toEqual([5, 15, 30, 30, 30]);
    const { asked, restBeside: after } = waiting(30, 30, 30, 30);
    const { session, requests } = setup([() => said('', [until('never')]), ...['It runs.', 'Still.', 'Still.', 'Still.'].map((text) => () => said(text)), () => said('', [library('goal.blocked', { need: 'Is it stuck?' })]), () => said('Asked.')], { restBeside: after });
    session.setGoal('Build it.', { turns: 9 });
    await sent(session, 'c1.1');
    await settled(() => session.goal()?.state === 'blocked' && !session.running);
    expect(asked).toEqual([1, 2, 3, 4]);
    expect(goalNews(session)).toHaveLength(5);
    expect(requests).toHaveLength(7);
  });

  it('a turn that wrote or changed a file goes straight on to the next, and the waits start over; one that ran a command does not', { timeout: atLeast(30_000) }, async () => {
    const { asked, restBeside: after } = waiting(30, 30, 30);
    const { session } = setup([
      () => said('', [until('never')]), () => said('It runs.'),
      () => said('', [call('shell', { command: 'echo still there' })]), () => said('It runs still.'),
      () => write('a.txt'), () => said('Written meanwhile.'),
      () => said('And now?'),
      () => said('', [library('goal.blocked', { need: 'Is it stuck?' })]), () => said('Asked.'),
    ], { restBeside: after });
    session.setGoal('Build it.', { turns: 9 });
    await sent(session, 'c1.1');
    await settled(() => session.goal()?.state === 'blocked' && !session.running);
    // After the first turn and the second; not after the third, which wrote; after the fourth as for the first time.
    expect(asked).toEqual([1, 2, 1]);
  });

  it('one of two ended: the turn its end begins is the next, and the waits for the other start over', { timeout: atLeast(30_000) }, async () => {
    const { asked, restBeside: after } = waiting(30);
    const { session, project } = setup([() => said('', [until('one'), until('two')]), () => said('They run.'), () => said('Still.'), () => said('One is there.')], { restBeside: after });
    session.setGoal('Build it.', { turns: 9 });
    await sent(session, 'c1.1', 'c1.2');
    await settled(() => asked.length === 2 && !session.running);
    touch(project, 'one');
    await settled(() => asked.length === 3 && !session.running);
    expect(asked).toEqual([1, 2, 1]);
    expect(news(session)).toEqual(['The goal the person set: Build it.', 'The goal the person set: Build it.', 'Background job c1.1']);
  });

  it('ended just as a turn ends, the next begins at once, whatever else runs', { timeout: atLeast(30_000) }, async () => {
    for (const other of [undefined, { background: true, wake: true }]) {
      const { asked, restBeside: after } = waiting();
      let made!: ReturnType<typeof setup>;
      // The last question of the turn is answered by then.
      const snapshots = pictured(async () => {
        if (!made.session.lines().some((line) => line.kind === 'turn-end')) return;
        touch(made.project, 'one');
        await came(() => made.session.jobList().some((job) => job.id === 'c1.1' && job.ended !== undefined));
      });
      made = setup([() => said('', [until('one'), call('shell', { command: 'while [ ! -e two ]; do sleep 0.05; done', ...other })]), () => said('They run.'), () => said('', [library('goal.blocked', { need: 'One is there.' })]), () => said('Asked.')], { snapshots, restBeside: after });
      const { session } = made;
      session.setGoal('Build it.', { turns: 9 });
      await sent(session, 'c1.1', ...(other === undefined ? ['c1.2'] : []));
      await settled(() => session.goal()?.state === 'blocked' && !session.running);
      expect(asked).toEqual([]);
      expect(news(session)).toEqual(['The goal the person set: Build it.', 'The goal the person set: Build it.', 'Background job c1.1']);
    }
  });

  it('what the person says, a pause, and going on hold at once; ended by them, it goes on where nothing else runs', { timeout: atLeast(30_000) }, async () => {
    const { asked, restBeside: after } = waiting(1000);
    // The person's turn takes longer than the wait it broke off had left.
    const { session, requests } = setup([() => said('', [until('one'), until('two')]), () => said('They run.'), () => new Promise((answer) => setTimeout(answer, 1300, said('Half way.')))], { restBeside: after });
    session.setGoal('Build it.', { turns: 9 });
    await sent(session, 'c1.1', 'c1.2');
    await settled(() => asked.length === 1);
    await session.send('How far is it?');
    await settled(() => asked.length === 2);
    expect([asked, turnsBy(session)]).toEqual([[1, 1], ['app', 'person']]);
    session.goalState('paused');
    session.goalState('active');
    await settled(() => asked.length === 3);
    expect([asked, turnsBy(session)]).toEqual([[1, 1, 1], ['app', 'person', 'app']]);
    await session.endJob('c1.1');
    await quiet();
    expect(requests).toHaveLength(4);
    await session.endJob('c1.2');
    await settled(() => requests.length > 4);
    expect(turnsBy(session).slice(0, 4)).toEqual(['app', 'person', 'app', 'app']);
    session.goalState('ended');
  });
});

describe('a goal no step is taken for', () => {
  const IDLE = 'three turns in a row took no step, now waiting for the person';
  const step = () => said('', [call('shell', { command: 'echo a step' })]);
  const idle = (...words: readonly string[]) => words.map((text) => () => said(text));

  it('is paused after three turns in a row without one, saying why, and waits for the person; set going again, three more', async () => {
    const { session, requests } = setup(idle('One.', 'Two.', 'Three.', 'Four.', 'Five.', 'Six.', 'Not asked.'));
    session.setGoal('Make it green.', {});
    await settled(() => session.goal()?.state === 'paused' && !session.running);
    expect([requests.length, session.goal()?.why]).toEqual([3, IDLE]);
    expect(session.lines().findLast((line) => line.kind === 'set')).toMatchObject({ what: 'goal', by: 'app' });
    session.goalState('active');
    await settled(() => requests.length === 6 && session.goal()?.state === 'paused' && !session.running);
    expect(session.goal()).toMatchObject({ why: IDLE });
  });

  it('a step in one of them, or the person\'s words, and three more are begun; its limit reached at the third, it has reached that', async () => {
    const steps = setup([...idle('One.', 'Two.'), step, ...idle('A step.', 'Four.', 'Five.', 'Six.', 'Not asked.')]);
    steps.session.setGoal('Make it green.', {});
    await settled(() => steps.session.goal()?.state === 'paused' && !steps.session.running);
    expect([goalNews(steps.session).length, steps.session.goal()?.why]).toEqual([6, IDLE]);

    let spoken!: Session;
    ({ session: spoken } = setup([() => said('One.'), () => (spoken.sayLater('How far is it?'), said('Two.')), ...idle('Half way.', 'Four.', 'Five.', 'Six.', 'Not asked.')]));
    spoken.setGoal('Make it green.', {});
    await settled(() => spoken.goal()?.state === 'paused' && !spoken.running);
    expect(turnsBy(spoken)).toEqual(['app', 'app', 'person', 'app', 'app', 'app']);

    const { session } = setup(idle('One.', 'Two.', 'Three.', 'Not asked.'));
    session.setGoal('Make it green.', { turns: 3 });
    await settled(() => session.goal()?.state === 'out' && !session.running);
    expect(turnsBy(session)).toHaveLength(3);
  });

  it('turns taken while something in the background was at work are none of them', { timeout: atLeast(30_000) }, async () => {
    const { session, project } = setup([() => said('', [call('shell', { command: 'while [ ! -e built ]; do sleep 0.05; done' })]), ...idle('It is building.', 'Still.', 'Still.', 'Still.'), () => (writeFileSync(join(project, 'built'), ''), said('Still.')), ...idle('It is built.', 'Seen.', 'Seen.', 'Not asked.')], { restBeside: (times) => (times < 5 ? 30 : 60_000) });
    session.setGoal('Make it green.', {});
    await settled(() => session.steps.background('c1.1'));
    await settled(() => session.goal()?.state === 'paused' && !session.running);
    // Five beside it; of those after it, the one its end began and two more.
    expect([turnsBy(session).length, session.goal()?.why]).toEqual([8, IDLE]);
  });

  it('nor is anything a turn taken back left at work waited for, or a reason to go on', { timeout: atLeast(30_000) }, async () => {
    const asked: number[] = [];
    const { session } = setup([() => said('', [call('shell', { command: 'while [ ! -e never ]; do sleep 0.05; done' })]), ...idle('It runs.', 'One.', 'Two.', 'Three.', 'Not asked.')], { restBeside: (times) => (asked.push(times), 60_000) });
    session.setGoal('Make it green.', {});
    await settled(() => session.steps.background('c1.1'));
    await settled(() => asked.length === 1);
    await session.undo(0);
    expect(session.jobList()).toMatchObject([{ id: 'c1.1', wake: true }]);
    session.goalState('active');
    await settled(() => session.goal()?.why === IDLE && !session.running);
    expect([asked, turnsBy(session).length, session.jobs()]).toEqual([[1], 4, 1]);
  });

  it('opened again, those before are counted with those after', async () => {
    let session!: Session;
    const made = setup([() => said('One.'), () => (session.restGoal(true), said('Two.'))]);
    ({ session } = made);
    session.setGoal('Make it green.', {});
    await settled(() => made.requests.length === 2 && !session.running);
    const { id } = session;
    await session.close();
    const again = setup(idle('Three.', 'Not asked.'), { home: made.home, project: made.project, id });
    expect(again.session.goal()).toMatchObject({ state: 'active' });
    again.session.restGoal(false);
    await settled(() => again.session.goal()?.state === 'paused' && !again.session.running);
    expect([again.requests.length, again.session.goal()?.why]).toEqual([1, IDLE]);
  });

  it('counted from the record: turns the program began that ended as they should, since it was last set going', () => {
    const at = (second: number): string => new Date(Date.UTC(2026, 11, 30, 8, 0, second)).toISOString();
    const goal: Goal = { text: 'x', budget: {}, state: 'active', from: 0 };
    /** Each a letter: a turn of the program's (`i`), one cut short (`c`), with a step (`s`), failed (`f`), the person's (`p`); the goal said to be going still (`g`), paused (`-`), going again (`+`). */
    const count = (story: string, beside: (from: string, to: string) => boolean = () => false): number => {
      const facts = [...story].flatMap((one, n): object[] => {
        const set = (state: Goal['state']) => [{ kind: 'set', what: 'goal', to: { ...goal, state }, by: 'person' }];
        if (one === 'g' || one === '+') return set('active');
        if (one === '-') return set('paused');
        return [{ kind: 'turn-start', n, after: n - 1, by: one === 'p' ? 'person' : 'app' }, ...(one === 's' ? [{ kind: 'call', id: `c${String(n)}.1`, tool: 'read', args: {} }] : []), { kind: 'turn-end', n, reason: one === 'f' ? 'failed' : one === 'c' ? 'cut' : 'done' }];
      });
      return idleTurns(goal, [{ kind: 'set', what: 'goal', to: goal, by: 'person' }, ...facts].map((fact, line) => ({ at: at(line), line, ...fact })) as Line[], beside);
    };
    expect(['', 'i', 'iii', 'ici', 'iis', 'siii', 'iifi', 'iipi', 'iigi', 'ii-+i', 'ii-+'].map((story) => count(story))).toEqual([0, 1, 3, 3, 0, 3, 1, 1, 3, 1, 0]);
    // Of three, the second had something at work beside it.
    expect(count('iii', (from) => from === at(3))).toBe(1);
  });
});

describe('a goal that stands still, as the model is told it', () => {
  const idle = (...words: readonly string[]) => words.map((text) => () => said(text));
  /** All it was told of it, each time in the words of its own; and nothing of it is to be read in an export. */
  const toldOf = (session: Session): string[] => {
    for (const language of ['zh', 'en'] as const) expect(exportMarkdown(session.lines(), '', language)).not.toContain('no turn of it begins');
    return session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? (line.text ?? '').split('\n').filter((one) => one.endsWith('no turn of it begins.') || one.includes(': no turn of it begins until ')) : []));
  };
  const stands = async (session: Session, state: Goal['state']): Promise<void> => settled(() => session.goal()?.state === state && !session.running);

  it.each<[string, Step[], { turns?: number }, Goal['state'], ((session: Session) => void) | undefined, string]>([
    ['no step taken for three turns', idle('One.', 'Two.', 'Three.'), {}, 'paused', undefined, 'The goal is paused (three turns in a row took no step, now waiting for the person): no turn of it begins until the person has it go on.'],
    ['its limit reached', idle('One.', 'Two.'), { turns: 2 }, 'out', undefined, 'The goal has reached a limit (its 2 turns are used): no turn of it begins.'],
    ['it needs the person', [() => said('', [library('goal.blocked', { need: 'Which database?' })]), ...idle('Asked.')], {}, 'blocked', undefined, 'The goal waits for the person (Which database?): no turn of it begins until they have it go on.'],
    ['paused by the person', idle('One.', 'Two.', 'Three.'), {}, 'paused', (session) => (session.goalState('active'), session.goalState('paused')), 'The person paused the goal: no turn of it begins until they have it go on.'],
    ['ended by the person', idle('One.', 'Two.', 'Three.'), {}, 'ended', (session) => session.goalState('ended'), 'The person ended the goal: no turn of it begins.'],
  ])('%s: with the next question, once', async (_what, steps, budget, state, then, words) => {
    const { session, requests, home, project } = setup(steps);
    session.setGoal('Make it green.', budget);
    await stands(session, then === undefined ? state : 'paused');
    then?.(session);
    await stands(session, state);
    expect(toldOf(session)).toEqual([]);
    await session.send('The first one.');
    expect(toldOf(session)).toEqual([words]);
    expect(JSON.stringify(requests.at(-1)!.messages)).toContain(words);
    await session.send('And now?');
    // Opened again too.
    await session.close();
    const again = setup([], { home, project, id: session.id }).session;
    await again.send('Still there?');
    expect(toldOf(again)).toEqual([words]);
    expect(brokenIn(again.lines()).broken).toEqual([]);
  });

  it('done, or waiting for the model service by itself, there is nothing to tell; nor of one that is over and put away', async () => {
    const done = setup([() => said('', [library('goal.done', { summary: 'Green.' })]), ...idle('Done.')]).session;
    done.setGoal('Make it green.', {});
    await stands(done, 'done');
    await done.send('Thanks.');
    done.goalState('ended');
    await done.send('Next.');
    const away: Failure = { failure: 'other', message: 'rate limited', transient: true, cost: {} };
    const waits = setup([() => away], { waitBeforeRetry: () => 60_000 }).session;
    waits.setGoal('Make it green.', {});
    await stands(waits, 'paused');
    await waits.send('How far is it?');
    expect([toldOf(done), toldOf(waits)]).toEqual([[], []]);
  });

  it('told again where the turn it was told in is taken back, and of each stop anew', async () => {
    const { session } = setup([...idle('One.', 'Two.', 'Three.'), ...idle('Heard.', 'Heard again.'), ...idle('Four.', 'Five.', 'Six.')]);
    session.setGoal('Make it green.', {});
    await stands(session, 'paused');
    await session.send('Why?');
    await session.undo(3);
    await session.send('Why, then?');
    expect(toldOf(session)).toHaveLength(2);
    session.goalState('active');
    await settled(() => turnsBy(session).length === 8 && !session.running);
    await session.send('And now?');
    expect(toldOf(session)).toHaveLength(3);
  });

  it('in a record from before it was told, nothing, once the model has been asked since', () => {
    const goal: Goal = { text: 'x', budget: {}, state: 'out', why: 'its 2 turns are used', from: 0 };
    const [set, begins, asks, over] = [{ kind: 'set', what: 'goal', to: goal, by: 'app' }, { kind: 'turn-start', n: 1, after: 0, by: 'person' }, { kind: 'model', finish: 'end' }, { kind: 'turn-end', n: 1, reason: 'done' }];
    const news = (...facts: object[]): string | undefined => goalStandsNews(facts.map((fact, line) => ({ at: '2026-12-30T08:00:00.000Z', line, ...fact })) as Line[]);
    const words = 'The goal has reached a limit (its 2 turns are used): no turn of it begins.';
    expect([news(), news(begins!, asks!, over!), news(set!), news(set!, begins!)]).toEqual([undefined, undefined, words, words]);
    // The summary of what was before is no question of the conversation's.
    expect([news(set!, begins!, { ...asks, handoff: true }), news(set!, begins!, asks!, over!)]).toEqual([words, undefined]);
  });
});

describe('a stop pressed while a turn is wound up', () => {
  /** A project whose picture after a turn takes a while. */
  const slow = () => pictured(() => new Promise((done) => setTimeout(done, 300)));
  const answered = (session: Session) => settled(() => session.lines().some((line) => line.kind === 'turn-end'));

  it('holds the goal', async () => {
    const { session, requests } = setup([() => said('First part done.')], { snapshots: slow() });
    session.setGoal('Make it green.', { turns: 3 });
    await answered(session);
    expect(session.running).toBe(true);
    session.stop();
    await settled(() => !session.running);
    await new Promise((wait) => setTimeout(wait, 100));
    expect(session.goal()).toMatchObject({ state: 'paused' });
    expect(requests).toHaveLength(1);
    expect(session.lines().find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'done' });
  });

  it('leaves the words for later waiting', async () => {
    const { session, requests } = setup([() => said('Done.')], { snapshots: slow() });
    void session.send('Go.');
    session.sayLater('And then deploy it.');
    await answered(session);
    session.stop();
    await settled(() => !session.running);
    await new Promise((wait) => setTimeout(wait, 100));
    expect(requests).toHaveLength(1);
    // Not of the turn after it.
    await session.send('Something else.');
    await settled(() => requests.length === 3 && !session.running);
  });
});

describe('a goal at rest', () => {
  it('no turn begins after the one at work; the record has it as being worked on, and it goes on when told', async () => {
    let session!: Session;
    const made = setup([() => (session.restGoal(true), said('One.')), () => said('', [library('goal.done', { summary: 'Finished.' })]), () => said('Done.')]);
    ({ session } = made);
    session.setGoal('Tidy up.', { turns: 9 });
    await settled(() => !session.running);
    await new Promise((wait) => setTimeout(wait, 100));
    expect(made.requests).toHaveLength(1);
    expect(session.lines().find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'done' });
    expect(session.goal()).toMatchObject({ state: 'active' });
    expect(goals(session)).toHaveLength(1);
    session.restGoal(false);
    await settled(() => session.goal()?.state === 'done');
    expect(turnsBy(session)).toEqual(['app', 'app']);
  });

  it('one waiting for the model service waits on, past its time', async () => {
    const away: Failure = { failure: 'other', message: 'rate limited', transient: true, cost: {} };
    const { session, requests } = setup([() => away, () => said('', [library('goal.done', { summary: 'Done after all.' })]), () => said('Done.')], { waitBeforeRetry: () => 200 });
    session.setGoal('Finish it.', { turns: 5 });
    await settled(() => session.goal()?.state === 'paused');
    session.restGoal(true);
    await new Promise((wait) => setTimeout(wait, 400));
    expect(requests).toHaveLength(1);
    expect(session.goal()).toMatchObject({ state: 'paused', resumeAt: expect.any(String) as unknown });
    session.restGoal(false);
    await settled(() => session.goal()?.state === 'done');
  });
});

describe('a turn set to go on later, at rest', () => {
  it('its time passes and nothing begins; told to go on, it does at once', async () => {
    const away: Failure = { failure: 'other', kind: 'rate', message: 'rate limited', transient: true, until: new Date(Date.now() + 150).toISOString(), cost: {} };
    const { session, requests } = setup([() => away, () => said('Done after all.')]);
    await session.send('Finish it.');
    session.goOnLater(true);
    expect(session.goesOnAt()).toBeDefined();
    session.restGoal(true);
    await new Promise((wait) => setTimeout(wait, 400));
    expect(requests).toHaveLength(1);
    session.restGoal(false);
    await settled(() => requests.length === 2 && !session.running);
  });
});

describe('what the model said of a goal', () => {
  const states = (session: Session): string[] => goals(session).map((goal) => `${(goal as { text: string }).text} ${(goal as { state: string }).state}`);

  it('is about the goal it was working on, not one set in its place in the same turn', async () => {
    let session!: Session;
    ({ session } = setup([
      () => said('', [library('goal.done', { summary: 'The first is done.' })]),
      () => (session.setGoal('Second.', { turns: 2 }), said('Done.')),
      () => said('Working on the second.'),
      () => said('Still working on it.'),
    ]));
    session.setGoal('First.', { turns: 5 });
    await settled(() => session.goal()?.text === 'Second.' && session.goal()?.state !== 'active');
    expect(states(session)).toEqual(['First. active', 'Second. active', 'Second. out']);
  });

  it('counts for nothing once the person has paused it: set going again, it is worked on', async () => {
    let session!: Session;
    ({ session } = setup([
      () => said('', [library('goal.done', { summary: 'Done, it says.' })]),
      () => (session.goalState('paused'), said('Done.')),
      () => said('Working on it.'),
      () => said('Still working on it.'),
    ]));
    session.setGoal('Only.', { turns: 3 });
    await settled(() => !session.running && session.goal()?.state === 'paused');
    session.goalState('active');
    await settled(() => !session.running && session.goal()?.state !== 'active');
    expect(session.goal()).toMatchObject({ state: 'out' });
    expect(turnsBy(session)).toHaveLength(3);
  });
});

describe('a goal the model sets, and ends in the same turn', () => {
  const setting = (more: object = {}) => said('', [library('goal.set', { goal: 'Tidy the code.', turns: 3, ...more })]);
  const says = (entry: 'goal.done' | 'goal.blocked') => said('', [library(entry, entry === 'goal.done' ? { summary: 'Tidy.' } : { need: 'Which style?' })]);
  const yes = { ask: async () => true };
  const states = (session: Session): string[] => goals(session).map((goal) => `${(goal as Goal).text} ${(goal as Goal).state}`);
  /** What it was answered when it said how the goal stands. */
  const told = (session: Session): string[] => {
    const calls = new Set(session.lines().flatMap((line) => (line.kind === 'call' && /^goal\.(done|blocked)$/.test(line.tool) ? [line.id] : [])));
    return session.lines().flatMap((line) => (line.kind === 'result' && calls.has(line.call) ? [line.text ?? ''] : []));
  };
  const over = async (session: Session) => {
    await settled(() => !session.running);
    // A turn of it would have begun by now.
    await new Promise((wait) => setTimeout(wait, 150));
  };

  it('is over as that turn ends, the record having it and how it ended: no turn of it begins', async () => {
    for (const [entry, state, why] of [['goal.done', 'done', 'Tidy.'], ['goal.blocked', 'blocked', 'Which style?']] as const) {
      const { session, requests } = setup([() => setting(), () => says(entry), () => said('Said.')], yes);
      await session.send('Make tidying the code a goal.');
      await over(session);
      expect(told(session)).toEqual([state === 'done' ? 'Noted: the goal is done, as this turn ends.' : 'Noted: the goal waits for the person, as this turn ends.']);
      expect(states(session)).toEqual(['Tidy the code. active', `Tidy the code. ${state}`]);
      expect(session.goal()).toMatchObject({ state, why });
      expect([turnsBy(session), requests.length]).toEqual([['person'], 3]);
      expect(brokenIn(session.lines()).broken).toEqual([]);
    }
  });

  it('is put to its check there', async () => {
    const { session } = setup([() => setting({ check: 'test -e ready' }), () => says('goal.done'), () => said('', [call('shell', { command: 'touch ready' })]), () => says('goal.done'), () => said('Said.')], yes);
    await session.send('Make tidying the code a goal.');
    await over(session);
    expect(told(session)).toEqual([expect.stringMatching(/^Not done yet: its check did not pass\.\n/), expect.stringMatching(/^Noted: the goal is done, as this turn ends\. Its check passed\.\n/)]);
    expect(session.goal()).toMatchObject({ state: 'done', checked: { how: 'passed', times: 2 } });
    expect(turnsBy(session)).toEqual(['person']);
  });

  it('its check not passed there, it begins, and how often that ran is counted on', async () => {
    const { session } = setup([() => setting({ check: 'test -e ready' }), () => says('goal.done'), () => said('Not yet.'), () => said('', [call('shell', { command: 'touch ready' })]), () => says('goal.done'), () => said('Said.')], yes);
    await session.send('Make tidying the code a goal.');
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(goals(session)[0]).toMatchObject({ state: 'active', checked: { how: 'failed', times: 1 } });
    expect(session.goal()).toMatchObject({ checked: { how: 'passed', times: 2 } });
    expect(turnsBy(session)).toEqual(['person', 'app']);
  });

  it('is the one meant, not the one being worked on; one the person sets meanwhile is not', async () => {
    const { session } = setup([() => setting(), () => says('goal.done'), () => said('Said.')], yes);
    session.setGoal('First.', { turns: 5 });
    await over(session);
    expect(states(session)).toEqual(['First. active', 'Tidy the code. active', 'Tidy the code. done']);

    let theirs!: Session;
    ({ session: theirs } = setup([() => (theirs.setGoal('Second.', { turns: 1 }), says('goal.done')), () => said('Said.'), () => said('On it.')], yes));
    await theirs.send('Look around.');
    await settled(() => theirs.goal()?.state === 'out');
    expect(told(theirs)).toEqual(['There is no goal being worked on now.']);
    expect(states(theirs)).toEqual(['Second. active', 'Second. out']);
  });

  it('paused by the person it waits for them, whenever that was said; stopped with its turn it is over; taken back there is none', async () => {
    for (const [act, after] of [[(session: Session) => session.goalState('paused'), 'paused'], [(session: Session) => session.stop(), 'done'], [(session: Session) => void session.undo(0), undefined]] as const) {
      let session!: Session;
      ({ session } = setup([() => setting(), () => says('goal.done'), () => (act(session), said('Said.'))], yes));
      await session.send('Make tidying the code a goal.');
      await over(session);
      expect([session.goal()?.state, turnsBy(session)]).toEqual([after, ['person']]);
    }
    let session!: Session;
    ({ session } = setup([() => setting(), () => (session.goalState('paused'), says('goal.done')), () => said('Said.')], yes));
    await session.send('Make tidying the code a goal.');
    await over(session);
    expect(told(session)).toEqual(['There is no goal being worked on now.']);
    expect(session.goal()).toMatchObject({ state: 'paused' });
  });
});

describe('the turns that are a goal\'s', () => {
  const its = (session: Session): string => goalNews(session).map((text) => String(goalTurnOf(text))).join(' ');

  it('none before the first begun for it: asked while it was paused before it began, a turn uses none of its budget', async () => {
    let session!: Session;
    ({ session } = setup([() => (session.setGoal('Tidy up.', { turns: 1 }), session.goalState('paused'), said('Yes.')), () => said('It is noon.'), () => said('Tidied.')]));
    await session.send('Look around.');
    await settled(() => session.goal()?.state === 'paused' && !session.running);
    await session.send('What time is it?');
    expect(session.goalUse()).toMatchObject({ turns: 0, minutes: 0, tokens: 0 });
    session.goalState('active');
    await settled(() => session.goal()?.state === 'out' && !session.running);
    expect(turnsBy(session)).toEqual(['person', 'person', 'app']);
    expect(its(session)).toBe('1');
    expect(session.goalUse()).toMatchObject({ turns: 1, tokens: 11 });
  });

  it('nor one of words that waited for the same turn to end: its own first is the first, told so', async () => {
    let session!: Session;
    ({ session } = setup([() => (session.sayLater('And the time?'), session.setGoal('Tidy up.', { turns: 2 }), said('Yes.')), () => said('Noon.'), () => said('Half of it.'), () => said('Tidied.')]));
    void session.send('Look around.');
    await settled(() => session.goal()?.state === 'out' && !session.running);
    expect(turnsBy(session)).toEqual(['person', 'person', 'app', 'app']);
    expect(its(session)).toBe('1 2');
  });

  it('those the person begins in between are, as long as it is worked on; not while it is paused, nor once it is over', async () => {
    let session!: Session;
    ({ session } = setup([
      () => (session.sayLater('And the docs?'), said('One.')),
      () => said('Those too.'),
      () => (session.goalState('paused'), said('Three.')),
      () => said('Noon.'),
      () => said('', [library('goal.done', { summary: 'Tidied.' })]),
      () => said('Done.'),
    ]));
    session.setGoal('Tidy up.', { turns: 9 });
    await settled(() => session.goal()?.state === 'paused' && !session.running);
    expect(session.goalUse()).toMatchObject({ turns: 3, tokens: 33 });
    await session.send('What time is it?');
    expect(session.goalUse()).toMatchObject({ turns: 3, tokens: 33 });
    session.goalState('active');
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(its(session)).toBe('1 3 4');
    const over = session.goalUse();
    expect(over).toMatchObject({ turns: 4, tokens: 55, its: [1, 2, 3, 5] });
    for (const words of ['Thanks.', 'And now?', 'Fine.']) await session.send(words);
    expect(session.goalUse()).toEqual(over);
  });

  it('one taken back is not any more, though what it spent is spent; all of them taken back, it begins anew', async () => {
    const { session } = setup([() => said('Before it.')]);
    await session.send('Look around.');
    session.setGoal('Tidy up.', { turns: 3 });
    await settled(() => session.goal()?.state === 'out' && !session.running);
    expect(session.goalUse()).toMatchObject({ turns: 3, tokens: 33, its: [2, 3, 4] });
    await session.undo(2);
    expect(session.goalUse()).toMatchObject({ turns: 1, tokens: 33, its: [2] });
    await session.undo(1);
    expect(session.goalUse()).toMatchObject({ turns: 0, tokens: 33, its: [] });
    session.goalState('active');
    await settled(() => session.goal()?.state === 'out' && !session.running);
    expect(its(session)).toBe('1 2 3 1 2 3');
    expect(session.goalUse()).toMatchObject({ turns: 3, tokens: 66 });
  });
});

describe('a goal set while a turn runs', () => {
  const nexts = (session: Session): (string | undefined)[] => {
    const told: (string | undefined)[] = [];
    session.on((event) => event.kind === 'goal-next' && told.push(event.goal?.text));
    return told;
  };

  it('is told of at once, and begins when that turn ends', async () => {
    let session!: Session;
    let during: string | undefined;
    ({ session } = setup([() => (session.setGoal('Tidy up.', { turns: 1 }), (during = session.goalNext()?.text), said('Yes.')), () => said('Tidied.')]));
    const told = nexts(session);
    void session.send('Look around.');
    await settled(() => session.goal()?.state === 'out');
    expect([during, session.goalNext(), told]).toEqual(['Tidy up.', undefined, ['Tidy up.', undefined]]);
    expect(turnsBy(session)).toEqual(['person', 'app']);
  });

  it('ended before it began does not begin, nor does the one it was to take the place of', async () => {
    let session!: Session;
    ({ session } = setup([() => (session.setGoal('Tidy up.', { turns: 5 }), session.goalState('ended'), said('Yes.'))]));
    await session.send('Look around.');
    await settled(() => !session.running);
    expect([session.goal(), session.goalNext(), turnsBy(session)]).toEqual([undefined, undefined, ['person']]);

    let both!: Session;
    ({ session: both } = setup([() => (both.setGoal('Second.', { turns: 5 }), both.goalState('ended'), said('Working.'))]));
    both.setGoal('First.', { turns: 5 });
    await settled(() => both.goal()?.state === 'ended' && !both.running);
    expect(goals(both).map((goal) => (goal as { text: string }).text)).not.toContain('Second.');
    expect(turnsBy(both)).toHaveLength(1);
  });

  it('paused before it began is there when the turn has ended, and begins when it is set going', async () => {
    let session!: Session;
    ({ session } = setup([() => (session.setGoal('Tidy up.', { turns: 1 }), session.goalState('paused'), said('Yes.')), () => said('Tidied.')]));
    await session.send('Look around.');
    await settled(() => session.goal()?.state === 'paused' && !session.running);
    expect(turnsBy(session)).toEqual(['person']);
    session.goalState('active');
    await settled(() => session.goal()?.state === 'out');
    expect(turnsBy(session)).toEqual(['person', 'app']);
  });
});

describe('sccode gone in the turn a goal waits for', () => {
  /** A session copied as it is on the disk in the middle of its turn, as a crash leaves it, and opened from there. */
  const crashed = async (during: (session: Session) => void, steps: Step[], first?: (session: Session) => void) => {
    let session!: Session;
    let copied: { readonly failed?: unknown } | undefined;
    const root = mkdtempSync(join(tmpdir(), 'sccode-goal-'));
    made.push(root);
    const copy = join(root, 'copy');
    const project = join(root, 'project');
    mkdirSync(project);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    // What went wrong in it is the test's to say: thrown in a step, it would be an answer that failed, and the turn's.
    const copying = (): { readonly failed?: unknown } => {
      try {
        asCrashed(home.root, copy);
        return {};
      } catch (failed) {
        return { failed };
      }
    };
    const answers: Step[] = [...(first === undefined ? [] : [() => said('First.')]), () => (during(session), (copied = copying()), said('Yes.'))];
    ({ session } = setup(answers, { home, project }));
    first?.(session);
    if (first === undefined) await session.send('Look around.');
    await settled(() => copied !== undefined);
    if (copied !== undefined && 'failed' in copied) throw copied.failed;
    session.stop();
    await settled(() => !session.running);
    const left = openHome(copy, APP_SEED);
    // The program that held it is gone.
    rmSync(sessionFolder(left, session.id).lock, { recursive: true });
    return setup(steps, { home: left, project, id: session.id }).session;
  };

  it('it is there when the session is opened again; what is said of it is about it', async () => {
    const session = await crashed((one) => one.setGoal('Tidy up.', { turns: 1 }, true), [() => said('Tidied.')]);
    expect(session.goalNext()).toEqual({ text: 'Tidy up.', budget: { turns: 1 }, auto: true });
    session.goalState('paused', 'closed');
    expect([session.goalNext(), session.goal()]).toMatchObject([undefined, { text: 'Tidy up.', state: 'paused', why: 'closed' }]);
    session.goalState('active');
    await settled(() => session.goal()?.state === 'out' && !session.running);
    expect(goalNews(session)).toHaveLength(1);
  });

  it('paused before it began, it is that still; ended, or begun, it is not there again', async () => {
    const held = await crashed((one) => (one.setGoal('Tidy up.', { turns: 1 }), one.goalState('paused')), []);
    held.goalState('paused', 'closed');
    expect(held.goal()).toMatchObject({ state: 'paused' });
    expect(held.goal()).not.toHaveProperty('why');
    expect((await crashed((one) => (one.setGoal('Tidy up.', { turns: 1 }), one.goalState('ended')), [])).goalNext()).toBeUndefined();
    const begun = await crashed(() => {}, [], (one) => (void one.send('Look around.'), one.setGoal('Tidy up.', { turns: 5 })));
    expect([begun.goalNext(), begun.goal()]).toMatchObject([undefined, { text: 'Tidy up.', state: 'active' }]);
  });

  it('that turn is gone on with first, for the goal it was of; then it begins', async () => {
    const session = await crashed((one) => one.setGoal('Second.', { turns: 1 }), [() => said('', [library('goal.done', { summary: 'The first is done.' })]), () => said('Done.'), () => said('Tidied.')], (one) => one.setGoal('First.', { turns: 9 }));
    expect([session.goal()?.text, session.goalNext()?.text]).toEqual(['First.', 'Second.']);
    await session.run('sccode stopped and started again.', 'app', 2);
    await settled(() => session.goal()?.state === 'out' && !session.running);
    expect(session.goal()).toMatchObject({ text: 'Second.' });
  });
});

describe('the person stops, or takes back', () => {
  const setting = library('goal.set', { goal: 'Tidy the code.', turns: 3 });

  it('the turn a goal was set in is stopped: it does not begin by itself, and waits for the person', async () => {
    let session!: Session;
    ({ session } = setup([() => said('', [setting]), () => (session.stop(), said('Set.')), () => said('Tidied.')], { ask: async () => true }));
    expect(await session.send('Make tidying the code a goal.')).toMatchObject({ reason: 'stopped' });
    expect(session.goal()).toMatchObject({ text: 'Tidy the code.', state: 'paused', why: 'the person stopped it' });
    expect(session.running).toBe(false);
    session.goalState('active');
    // It goes on until its budget is spent: more than one turn may have begun by the time it is looked at.
    await settled(() => turnsBy(session).length >= 2);
  });

  it('the turn a goal of the person\'s was to follow is stopped or taken back: it waits for them, as words set for after that turn do', async () => {
    for (const act of [(session: Session) => session.stop(), (session: Session) => void session.undo(0)]) {
      let session!: Session;
      ({ session } = setup([() => (session.sayLater('And the docs?'), session.setGoal('Tidy up.', { turns: 1 }), act(session), said('Yes.')), () => said('Tidied.')]));
      expect(await session.send('Look around.')).toMatchObject({ reason: 'stopped' });
      await new Promise((wait) => setTimeout(wait, 50));
      expect([session.goalNext(), turnsBy(session), session.later().map((one) => one.text)]).toEqual([undefined, ['person'], ['And the docs?']]);
      expect(session.goal()).toMatchObject({ text: 'Tidy up.', state: 'paused', why: 'the person stopped it' });
      session.goalState('active');
      // The words set for later follow it, by the time it is looked at maybe already.
      await settled(() => turnsBy(session)[1] === 'app');
    }
  });

  it('the turn in which the model said it was done, or that it needs the person, is taken back: that is taken back too; stopped, it stands', async () => {
    for (const [entry, act, state] of [
      ['goal.done', (session: Session) => session.undo(1), 'paused'],
      ['goal.blocked', (session: Session) => session.undo(1), 'paused'],
      ['goal.done', (session: Session) => session.stop(), 'done'],
    ] as const) {
      let session!: Session;
      let acted: unknown;
      ({ session } = setup([() => said('On it.'), () => said('', [library(entry, entry === 'goal.done' ? { summary: 'Tidy.' } : { need: 'Which one?' })]), () => ((acted = act(session) ?? true), said('Yes.'))]));
      session.setGoal('Tidy up.', { turns: 5 });
      await settled(() => acted !== undefined && !session.running);
      await acted;
      expect([entry, session.goal()?.state]).toEqual([entry, state]);
    }
  });

  it('stopped, and then set going again, or another set, before the turn has ended: what was said last holds', async () => {
    for (const [then, text] of [[(session: Session) => session.goalState('active'), 'First.'], [(session: Session) => session.setGoal('Second.', { turns: 2 }), 'Second.']] as const) {
      let session!: Session;
      ({ session } = setup([() => (session.stop(), then(session), said('Yes.')), () => said('On.'), () => said('On.')]));
      session.setGoal('First.', { turns: 2 });
      await settled(() => session.goal()?.state === 'out' && !session.running);
      expect([session.goal()?.text, goalNews(session).length]).toEqual([text, text === 'First.' ? 2 : 3]);
    }
  });

  it('the turn stopped after the model said the goal is done: it is done', async () => {
    let session!: Session;
    ({ session } = setup([() => said('', [library('goal.done', { summary: 'All there.' })]), () => (session.stop(), said('Done.'))]));
    session.setGoal('Finish it.', { turns: 5 });
    await settled(() => session.goal()?.state !== 'active' && !session.running);
    expect(goals(session).at(-1)).toMatchObject({ state: 'done', why: 'All there.' });
  });

  it('a turn of the person\'s stopped while the goal waits on the model service: it does not go on when the time comes', async () => {
    let session!: Session;
    const made = setup([() => ({ failure: 'other', message: 'rate limited', transient: true, cost: {} }), () => (session.stop(), said('Yes.')), () => said('Going on.')], { waitBeforeRetry: () => 400 });
    ({ session } = made);
    session.setGoal('Finish it.', { turns: 5 });
    await settled(() => !session.running && session.goal()?.resumeAt !== undefined);
    await session.send('Look around.');
    expect(session.goal()).toMatchObject({ state: 'paused', why: 'the person stopped it' });
    await new Promise((wait) => setTimeout(wait, 700));
    expect(made.requests).toHaveLength(2);
  });

  it('the turn a goal was set in is undone while it runs: there is no goal', async () => {
    let session!: Session;
    let undone: Promise<unknown> | undefined;
    ({ session } = setup([() => said('', [setting]), () => ((undone = session.undo(0)), said('Set.')), () => said('Tidied.')], { ask: async () => true }));
    await session.send('Make tidying the code a goal.');
    await undone;
    await new Promise((wait) => setTimeout(wait, 50));
    expect(turnsBy(session)).toEqual(['person']);
    expect(session.goal()).toBeUndefined();
  });

  it('paused, or something undone, while it waits on the model service: it does not go on when the time comes', async () => {
    const away: Failure = { failure: 'other', message: 'rate limited', transient: true, cost: {} };
    for (const act of [(session: Session) => session.goalState('paused'), (session: Session) => session.undo(0)]) {
      const { session, requests } = setup([() => away, () => said('Going on.')], { waitBeforeRetry: () => 400 });
      session.setGoal('Finish it.', { turns: 5 });
      await settled(() => !session.running && session.goal()?.resumeAt !== undefined);
      await act(session);
      expect(session.goal()).toMatchObject({ state: 'paused' });
      expect(session.goal()).not.toHaveProperty('resumeAt');
      await new Promise((wait) => setTimeout(wait, 700));
      expect(requests).toHaveLength(1);
      expect(goals(session).at(-1)).not.toHaveProperty('resumeAt');
    }
  });
});

describe('a goal let work without asking within the project', () => {
  const modes = (session: Session): unknown[] => session.lines().flatMap((line) => (line.kind === 'set' && line.what === 'permission' ? [`${String(line.to)} ${line.by}`] : []));
  const done = () => said('', [library('goal.done', { summary: 'Done.' })]);

  it('is in `ask` while it is worked on, and gives the person\'s mode back when it is done', async () => {
    const seen: string[] = [];
    let session: Session;
    ({ session } = setup([() => (seen.push(session.mode()), done()), () => said('Done.')], { mode: 'careful' }));
    session.setGoal('Do it.', { turns: 5 }, true);
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(seen).toEqual(['ask']);
    expect(session.mode()).toBe('careful');
    expect(modes(session)).toEqual(['ask app', 'careful app']);
  });

  it('is asked each time without it, and nothing is changed where the person already asks less', async () => {
    const asked = setup([done, () => said('Done.')], { mode: 'careful', ask: async () => true });
    asked.session.setGoal('Do it.', { turns: 5 });
    await settled(() => asked.session.goal()?.state === 'done' && !asked.session.running);
    expect(modes(asked.session)).toEqual([]);
    const trusted = setup([done, () => said('Done.')], { mode: 'trust' });
    trusted.session.setGoal('Do it.', { turns: 5 }, true);
    await settled(() => trusted.session.goal()?.state === 'done' && !trusted.session.running);
    expect(modes(trusted.session)).toEqual([]);
    expect(trusted.session.mode()).toBe('trust');
  });

  it('gives the mode back while paused, takes it again when it goes on, and leaves one the person chose', async () => {
    let session: Session;
    ({ session } = setup([() => (session.goalState('paused'), said('Paused.')), () => (session.setMode('trust'), said('Trusted.')), done, () => said('Done.')], { mode: 'careful' }));
    session.setGoal('Do it.', { turns: 5 }, true);
    await settled(() => !session.running && session.goal()?.state === 'paused');
    expect(session.mode()).toBe('careful');
    session.goalState('active');
    expect(session.mode()).toBe('ask');
    await settled(() => session.goal()?.state === 'done' && !session.running);
    expect(session.mode()).toBe('trust');
  });

  it('put in place of another being worked on, keeps the person\'s own mode, not the goal\'s', async () => {
    let session: Session;
    ({ session } = setup([() => (session.setGoal('Do that.', { turns: 5 }), said('Yes.')), () => said('', []), () => said('Working.')], { mode: 'careful', ask: async () => true }));
    session.setGoal('Do it.', { turns: 1 }, true);
    await settled(() => session.goal()?.text === 'Do that.');
    expect(session.mode()).toBe('careful');
  });
});

describe('closed while a goal is worked on', () => {
  it('in the middle of a turn: sccode stopped the turn, not the person, and the goal is still being worked on', async () => {
    let asked!: () => void;
    const reached = new Promise<void>((resolve) => (asked = resolve));
    const { session } = setup([], {
      model: { ask: (_request, signal) => (asked(), new Promise<Answer>((resolve) => signal.addEventListener('abort', () => resolve({ ...said(''), finish: 'stopped' }), { once: true }))) },
    });
    session.setGoal('Do it.', { turns: 5 });
    await reached;
    await session.close();
    expect(session.lines().findLast((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'stopped', by: 'app' });
    expect(goals(session).map((goal) => (goal as { state: string }).state)).toEqual(['active']);
  });

  it('just as a turn ends: no other turn begins on a record that is closed', async () => {
    const { session, requests } = setup([() => said('Working on it.')]);
    let closed: Promise<void> | undefined;
    session.on((event) => {
      if (event.kind === 'turn' && !event.running) closed ??= session.close();
    });
    session.setGoal('Do it.', { turns: 5 });
    await settled(() => closed !== undefined);
    await closed;
    await new Promise((wait) => setTimeout(wait, 50));
    expect(requests).toHaveLength(1);
    expect(turnsBy(session)).toEqual(['app']);
    expect(goals(session).map((goal) => (goal as { state: string }).state)).toEqual(['active']);
  });
});
