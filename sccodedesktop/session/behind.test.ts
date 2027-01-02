/** What only waits, for commands, members or Python, holds a turn for two minutes at most: then it goes on in the background as it is. */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { doingOf, follow, goesOn } from './doing.ts';
import { exportMarkdown } from './export.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import { LONG_MS, posixShell, until } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
/** Those of `open` an export was not looked at of yet. */
let looked = 0;
afterEach(() => {
  vi.useRealTimers();
  const since = open.slice(looked);
  looked = open.length;
  // What the program said to the model of what goes on in the background stands in no export of any session here.
  for (const session of since) for (const language of ['zh', 'en'] as const) expect(exportMarkdown(session.lines(), '', language)).not.toMatch(/you are told when it ends|goes on in the background|at work on job/i);
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const shell = (args: Record<string, unknown>) => ({ tool: 'shell', args });
const member = (task: string, more: Record<string, unknown> = {}) => ({ tool: 'member', args: { task, ...more } });
const after = (ms: number): Promise<undefined> => new Promise((done) => setTimeout(() => done(undefined), ms));
/** The same as `until`, by the computer's own clock where the test has one of its own. */
const really = globalThis.setTimeout;
const seen = async (is: () => boolean): Promise<void> => {
  for (const end = process.uptime() + LONG_MS / 1000; !is(); ) {
    if (process.uptime() > end) throw new Error(`never came to be: ${String(is)}`);
    await new Promise((done) => really(done, 5));
  }
};

type Step = (request: Request) => Answer | Promise<Answer>;
const taskOf = (request: Request): string => {
  const part = request.messages[0]?.parts[0];
  return part?.type === 'text' ? part.text : '';
};
const isMember = (request: Request): boolean => request.messages[0]?.role === 'user' && request.messages[0].who === 'lead';

/** What the lead answers, one after the other, and after them that it has heard; its members answer by `its`. */
function setup(lead: Step[], its: Step = () => said('Done.'), more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-behind-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  const requests: Request[] = [];
  const model: Model = {
    async ask(request, signal) {
      if (!isMember(request)) requests.push(request);
      const step = isMember(request) ? its : (lead.shift() ?? (() => said('Heard.')));
      // An answer the test has not given ends with a stop.
      const stopped = new Promise<Answer>((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true }));
      return Promise.race([step(request), stopped]);
    },
  };
  const how: SessionSetup = { home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', ...more };
  const session = openSession(how);
  open.push(session);
  return { session, requests, project, how };
}

const textOf = (session: Session, call: string): string | undefined => {
  const found = session.lines().find((line): line is Extract<Line, { kind: 'result' }> => line.kind === 'result' && line.call === call);
  return found === undefined ? undefined : (found.text ?? '');
};
const back = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'result' ? [line.call] : []));
/** What the program told the model of commands and members that ended. */
const news = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' && /^(?:Background job|Member) /.test(line.text ?? '') ? [line.text!] : []));
/** What an export says under its steps of how what each left at work ended, the time left out. */
const endsIn = (session: Session): string[] => exportMarkdown(session.lines(), '', 'zh').split('\n').flatMap((line) => /^(?:- (\d\.\d) |  - (?:(?:\d\d-\d\d )?\d\d:\d\d )?(.*)$)/.exec(line)?.slice(1).find((one) => one !== undefined) ?? []);
const turns = (session: Session): number => session.lines().filter((line) => line.kind === 'turn-start').length;
/** Whether the turn at work ends within this long; what it waits for may never end by itself. */
const within = <T>(turn: Promise<T>, ms = 8_000): Promise<T | 'it holds the turn'> => Promise.race([turn, after(ms).then(() => 'it holds the turn' as const)]);

const FRONT_MS = 400;
const FRONT = { frontMs: FRONT_MS };
const HOLDS = 'echo early; while [ ! -e go ]; do sleep 0.05; done; echo late';
const ADD = `sccode call schedule.add '{"task":"tidy","every":{"kind":"day","at":"09:00"}}'`;
/** A member let go of: by the time it was waited for, or by the person's hand. */
const ON_IT = (name: string, why = 'Still at work after \\d+ s, it goes on in the background'): RegExp => new RegExp(`^Member ${name} is working on it; you are told when it ends\\. ${why}\\. So far: \\d+ steps?(?: in [^.]+)?\\.$`);
const MOVED = (call: string, more = ''): RegExp => new RegExp(`\\(still running after \\d+ s: it goes on in the background as job ${call.replace('.', '\\.')}; its whole output is in .*${call.replace('.', '\\.')}\\.txt,${more} and you are told when it ends, by a turn of its own if none runs then; jobs\\.wait \\{"id":"${call.replace('.', '\\.')}"\\} waits for it\\)$`);

describe('the time a turn waits for what only waits', { timeout: atLeast(3 * LONG_MS) }, () => {
  it('a command with a time of its own goes on in the background after it, is stopped at its time all the same, and its end begins a turn', async () => {
    const { session } = setup([() => said('', [shell({ command: 'echo early; sleep 60', timeout: 3 })]), () => said('It goes on.')], undefined, FRONT);
    const ends: unknown[] = [];
    session.on((event: SessionEvent) => void (event.kind === 'turn' && !event.running && ends.push(event.goesOn)));
    expect(await session.send('Build it.')).toEqual({ reason: 'done' });
    expect(textOf(session, 'c1.1')).toMatch(MOVED('c1.1', ' it is stopped after 3 s,'));
    const [job] = session.jobList();
    expect(job).toMatchObject({ id: 'c1.1', moved: 'time', wake: true });
    expect(Math.abs(Date.parse(job!.until!) - Date.parse(job!.began) - 3000)).toBeLessThan(500);
    // It ends for certain, so it is waited for.
    expect(ends).toEqual([true]);
    await until(() => turns(session) === 2 && !session.running, LONG_MS);
    expect(session.jobList()[0]?.ended).toMatchObject({ stopped: 'it ran past its time' });
    expect(news(session)).toEqual([expect.stringMatching(/^Background job c1\.1 was stopped \(it ran past its time\) after \d+ s: /)]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('a member goes on with its work, and what it came to begins a turn: told once, and whole', async () => {
    let answer: ((one: Answer) => void) | undefined;
    const { session } = setup([() => said('', [member('Read it all.', { name: 'api' })]), () => said('It goes on.')], () => new Promise((done) => (answer = done)), FRONT);
    expect(await within(session.send('Give it out.'))).toEqual({ reason: 'done' });
    expect(textOf(session, 'c1.1')).toMatch(ON_IT('api'));
    expect(session.members()).toMatchObject([{ name: 'api', working: true }]);
    answer!(said('All of it read.'));
    await until(() => turns(session) === 2 && !session.running, LONG_MS);
    expect(news(session)).toEqual([expect.stringMatching(/^Member api: done, 0 steps\.[^]*\n\nAll of it read\.$/)]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('several in one answer, one of them waiting for the person: none comes back before the last of them has had its time, then all at once; what came after them is not begun', async () => {
    let allow: ((yes: boolean) => void) | undefined;
    const answers = new Map<string, (one: Answer) => void>();
    const { session, project } = setup(
      [() => said('', [member('One.', { name: 'a' }), shell({ command: HOLDS, timeout: 60 }), member('Two.', { name: 'b' }), shell({ command: HOLDS, timeout: 60, unconfined: true }), member('Three.', { name: 'c' }), { tool: 'write', args: { path: 'after.txt', content: 'x' } }])],
      (request) => new Promise((done) => answers.set(taskOf(request), done)),
      { ...FRONT, ask: () => new Promise((done) => (allow = done)) },
    );
    const turn = session.send('All of it.');
    await until(() => allow !== undefined && answers.size === 3, LONG_MS);
    await after(3 * FRONT_MS);
    expect(back(session)).toEqual([]);
    allow!(true);
    expect(await within(turn)).toEqual({ reason: 'done' });
    for (const [call, name] of [['c1.1', 'a'], ['c1.3', 'b'], ['c1.5', 'c']] as const) expect(textOf(session, call)).toMatch(ON_IT(name));
    for (const call of ['c1.2', 'c1.4']) expect(textOf(session, call)).toMatch(MOVED(call, ' it is stopped after 60 s,'));
    expect(session.jobList().map((job) => [job.id, job.moved])).toEqual([['c1.2', 'time'], ['c1.4', 'time']]);
    expect(textOf(session, 'c1.6')).toBe('Not run: it was to come after c1.1, which goes on in the background.');
    expect(existsSync(join(project, 'after.txt'))).toBe(false);
    // Each is told of when it ends, once.
    for (const [task, answer] of answers) answer(said(`Answer to: ${task}`));
    writeFileSync(join(project, 'go'), '');
    await until(() => news(session).length >= 5 && !session.running, LONG_MS);
    expect(news(session).map((text) => /^(?:Member \w+: done|Background job c1\.\d ended with exit code 0)/.exec(text)?.[0]).sort()).toEqual(['Background job c1.2 ended with exit code 0', 'Background job c1.4 ended with exit code 0', 'Member a: done', 'Member b: done', 'Member c: done']);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it.each([
    ['a command that has them asked', shell({ command: `${ADD}; : > told; ${HOLDS}`, timeout: 600 }), MOVED('c1.1', ' it is stopped after 1200 s,')],
    ['a member that asks for permission', member('Add it.', { name: 'api' }), ON_IT('api')],
  ])('the time the person takes to answer is not of it (%s): what was left is waited for after that', async (_what, call, comes) => {
    // A clock of the test's own: how long a program takes to begin is none of it.
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
    let allow: ((yes: boolean) => void) | undefined;
    const { session, project } = setup(
      [() => said('', [call])],
      (request) => (request.messages.length === 1 ? said('', [shell({ command: `${ADD}; : > told; ${HOLDS}`, timeout: 600 })]) : said('Added.')),
      { ask: () => new Promise((done) => (allow = done)) },
    );
    const turn = session.send('Add it to the schedule.');
    await seen(() => allow !== undefined);
    vi.advanceTimersByTime(600_000);
    allow!(true);
    await seen(() => existsSync(join(project, 'told')));
    vi.advanceTimersByTime(119_999);
    await new Promise((done) => really(done, 100));
    expect(back(session)).not.toContain('c1.1');
    vi.advanceTimersByTime(1);
    expect(await turn).toEqual({ reason: 'done' });
    // Its own time is ten minutes, and the ten they took.
    expect(textOf(session, 'c1.1')).toMatch(comes);
    writeFileSync(join(project, 'go'), '');
    await seen(() => (vi.advanceTimersByTime(20), news(session).length > 0 && !session.running));
  });

  it('answered in time, what waited for the person comes back as ever', async () => {
    const { session } = setup([() => said('', [member('Ask them.', { name: 'api' })])], (request) => (request.messages.length === 1 ? said('', [{ tool: 'ask', args: { question: 'Left?' } }]) : said('Left it is.')), { frontMs: 1500, answer: () => after(3000).then(() => 'Yes.') });
    await session.send('Ask.');
    expect(textOf(session, 'c1.1')).toMatch(/^Member api: done, 1 step\.[^]*Left it is\.$/);
  });

  it('nor is it where the member had asked them before it was waited for', async () => {
    let answer: ((text: string) => void) | undefined;
    const { session } = setup(
      [() => said('', [member('Which side?', { name: 'api', wait: false })]), () => said('It asks.'), () => said('', [{ tool: 'member', args: { to: 'api', task: 'Tell me then.' } }])],
      (request) => (request.messages.length === 1 ? said('', [{ tool: 'ask', args: { question: 'Left?' } }]) : new Promise(() => undefined)),
      { ...FRONT, answer: () => new Promise((done) => (answer = done)) },
    );
    await session.send('Give it out.');
    await until(() => answer !== undefined, LONG_MS);
    const turn = session.send('Wait for it.');
    await after(3 * FRONT_MS);
    expect(back(session)).toEqual(['c1.1']);
    answer!('Yes.');
    expect(await within(turn)).toEqual({ reason: 'done' });
    expect(textOf(session, 'c2.1')).toMatch(ON_IT('api'));
  });

  it('beside a question of its own to the person, nothing is let go of before they have answered; then at once', async () => {
    let answer: ((text: string) => void) | undefined;
    const { session, project } = setup([() => said('', [shell({ command: HOLDS, timeout: 60 }), { tool: 'ask', args: { question: 'Which?' } }])], undefined, { ...FRONT, answer: () => new Promise((done) => (answer = done)) });
    const turn = session.send('Go.');
    await until(() => answer !== undefined, LONG_MS);
    await after(3 * FRONT_MS);
    expect(back(session)).toEqual([]);
    answer!('This one.');
    expect(await within(turn)).toEqual({ reason: 'done' });
    expect(textOf(session, 'c1.2')).toBe('This one.');
    expect(session.jobList()).toMatchObject([{ id: 'c1.1', moved: 'time' }]);
    writeFileSync(join(project, 'go'), '');
    await until(() => news(session).length === 1 && !session.running, LONG_MS);
  });

  it('words said and taken back leave that time as it was', async () => {
    const { session, project } = setup([() => said('', [shell({ command: HOLDS, timeout: 60 })])], undefined, { frontMs: 1000, letGoMs: 60_000 });
    const turn = session.send('Go.');
    await until(() => session.lines().some((line) => line.kind === 'gate'), LONG_MS);
    void session.send('Wrong folder.');
    expect(session.unsay(session.spoken().findLast((one) => one.joins)!.at)).toMatchObject({ text: 'Wrong folder.' });
    expect(await within(turn)).toEqual({ reason: 'done' });
    expect(session.jobList()).toMatchObject([{ id: 'c1.1', moved: 'time' }]);
    writeFileSync(join(project, 'go'), '');
    await until(() => news(session).length === 1 && !session.running, LONG_MS);
  });

  it('an export says under each step how what it left at work ended, and tells of what failed', async () => {
    const { session } = setup([() => said('', [shell({ command: 'echo port 8080 is in use; exit 3', background: true, wake: true }), member('Read it all.', { name: 'api', wait: false })]), () => said('Both go on.')], () => {
      throw new Error('no credit left');
    });
    await session.send('Go.');
    await until(() => news(session).length === 2 && !session.running, LONG_MS);
    expect(endsIn(session)).toEqual(['1.1', '失败', '1.2', '失败：Member api: failed (no credit left), 0 steps.']);
    const markdown = exportMarkdown(session.lines(), '', 'zh');
    expect(markdown).toContain(' 失败\n\n    ```\n    port 8080 is in use\n    (exit code 3)\n    ```\n- 1.2 ');
    expect(markdown.split('\n').filter((line) => line.startsWith('| 第 ')).map((line) => line.split(' | ').slice(3).join(' | '))).toEqual(['失败 | 退出码 3：port 8080 is in use |', '失败 | Member api: failed (no credit left), 0 steps. |']);
  });

  it('and of a member where it was given its work, not where it was told more of it', async () => {
    const answers: { readonly done: (one: Answer) => void; readonly fail: (why: Error) => void }[] = [];
    const more = (task: string) => () => said('', [member(task, { to: 'api', wait: false })]);
    const { session } = setup([() => said('', [member('Read it.', { name: 'api', wait: false })]), () => said('It reads.'), more('The tests too.'), () => said('Told.'), more('Now write.'), () => said('It writes.')], () => new Promise((done, fail) => answers.push({ done, fail })));
    await session.send('Go.');
    await until(() => answers.length === 1, LONG_MS);
    await session.send('And the tests.');
    expect(textOf(session, 'c2.1')).toMatch(/^Member api is told: /);
    expect(endsIn(session)).toEqual(['1.1', '2.1']);
    answers[0]!.done(said('Read.'));
    await until(() => answers.length === 2, LONG_MS);
    answers[1]!.done(said('The tests too.'));
    await until(() => answers.length === 3 && turns(session) === 3 && !session.running, LONG_MS);
    answers[2]!.fail(new Error('no credit left'));
    await until(() => turns(session) === 4 && !session.running, LONG_MS);
    expect(textOf(session, 'c3.1')).toMatch(/^Member api goes on with it; /);
    expect(endsIn(session)).toEqual(['1.1', '已完成', '2.1', '3.1', '失败：Member api: failed (no credit left), 0 steps.']);
  });

  it('and when it ended, though it is told only with the next question', async () => {
    let clock = Date.parse('2026-12-22T08:00:00.000Z');
    let asked = false;
    const { session } = setup(
      [
        () => said('', [member('Read it.', { name: 'api', wait: false })]),
        async () => {
          asked = true;
          await until(() => session.members()[0]?.working === false, LONG_MS);
          clock += 600_000;
          return { ...said('', [shell({ command: 'echo on' })]), cost: { ms: 690_000 } };
        },
      ],
      async () => {
        await until(() => asked, LONG_MS);
        clock += 90_000;
        return said('Read.');
      },
      { now: () => new Date(clock) },
    );
    await session.send('Go.');
    expect(news(session)).toHaveLength(1);
    expect(exportMarkdown(session.lines(), '', 'zh').split('\n')).toContain(`  - ${new Date('2026-12-22T08:01:30.000Z').toTimeString().slice(0, 5)} 已完成`);
  });

  it('a member\'s own command holds the member as long, and no longer', async () => {
    const { session, project } = setup([() => said('', [member('Test it.', { name: 'api', wait: false })])], (request) => (request.messages.length === 1 ? said('', [shell({ command: HOLDS, timeout: 60 })]) : said('It goes on.')), FRONT);
    await session.send('Give it out.');
    await until(() => session.members()[0]?.working === false, LONG_MS);
    const its = session.at(session.members()[0]!.session)!;
    expect(its.jobList()).toMatchObject([{ id: 'c1.1', moved: 'time' }]);
    // Its command ends for certain: the lead is told that it goes on then.
    expect(news(session)[0]).toMatch(/Still running in its background: c1\.1 .* It goes on when that ends, and you are told\./);
    expect(endsIn(session)).toEqual(['1.1']);
    writeFileSync(join(project, 'go'), '');
    await until(() => news(session).length === 2 && !session.running, LONG_MS);
    expect(endsIn(session)).toEqual(['1.1', '已完成']);
  });
});

describe('a member sent to the background by the person', { timeout: atLeast(3 * LONG_MS) }, () => {
  it('at any time, and once: its call comes back, it goes on, and its end begins a turn', async () => {
    let answer: ((one: Answer) => void) | undefined;
    const { session } = setup([() => said('', [member('Read it all.', { name: 'api' })])], () => new Promise((done) => (answer = done)));
    const turn = session.send('Give it out.');
    await until(() => answer !== undefined, LONG_MS);
    expect(session.members()).toMatchObject([{ awaited: true }]);
    expect(session.steps.background('c1.1')).toBe(true);
    // Pressed again before it is seen: nothing more comes of it.
    session.steps.background('c1.1');
    expect(await within(turn)).toEqual({ reason: 'done' });
    expect(textOf(session, 'c1.1')).toMatch(ON_IT('api', 'The person moved it to the background after \\d+ s'));
    expect(session.members()).toMatchObject([{ working: true }]);
    expect(session.members()[0]).not.toHaveProperty('awaited');
    expect(session.steps.background('c1.1')).toBe(false);
    // There it is no step of the turn's any more.
    expect(session.steps.stop('c1.1')).toBe(false);
    answer!(said('All of it read.'));
    await until(() => turns(session) === 2 && !session.running, LONG_MS);
    expect(news(session)).toEqual([expect.stringMatching(/^Member api: done, 0 steps\.[^]*\n\nAll of it read\.$/)]);
  });

  it('one that has just ended is not: its call has what it came to', async () => {
    const { session } = setup([() => said('', [member('Read it all.', { name: 'api' })])], () => said('All of it read.'));
    const pressed: boolean[] = [];
    session.on((event) => void (event.kind === 'member' && event.event.kind === 'turn' && !event.event.running && pressed.push(session.steps.background('c1.1'))));
    await session.send('Give it out.');
    expect(pressed).toEqual([false]);
    expect(textOf(session, 'c1.1')).toMatch(/^Member api: done, 0 steps\.[^]*\n\nAll of it read\.$/);
    expect(turns(session)).toBe(1);
  });

  it('one a script waits for goes there with the command that gave it its task: the script has its answer all the same', async () => {
    const { session } = setup([() => said('', [shell({ command: `sccode call member '{"task":"Wait.","name":"api"}'; echo went on` })])], () => new Promise(() => undefined));
    const turn = session.send('Give it out.');
    await until(() => session.members()[0]?.working === true, LONG_MS);
    expect(session.steps.background('c1.1.1')).toBe(true);
    await turn;
    expect([textOf(session, 'c1.1')?.includes('the person moved it to the background'), session.members()[0]?.working]).toEqual([true, true]);
    session.stopMember(session.members()[0]!.session);
    await until(() => session.jobs() === 0 && !session.running, LONG_MS);
    expect(JSON.stringify(session.lines())).toContain('went on\\n');
  });
});

describe('what a turn that is over goes on after, by itself', { timeout: atLeast(3 * LONG_MS) }, () => {
  /** As the window is told of it. */
  const awaits = (session: Session) => doingOf(session, follow())?.awaits;
  const idle = async (session: Session, n: number): Promise<void> => void (await until(() => turns(session) === n && !session.running, LONG_MS));

  it.each([
    ['a member', [member('Read it all.')], { members: 1, jobs: 0 }],
    ['a command with a time of its own', [shell({ command: HOLDS, timeout: 60 })], { members: 0, jobs: 1 }],
    ['one without, moved by its time: when it does end, a turn begins', [shell({ command: HOLDS })], { members: 0, jobs: 1 }],
    ['both', [member('Read it all.'), shell({ command: HOLDS, timeout: 60 })], { members: 1, jobs: 1 }],
    ['a server started in the background, of which it asked no more', [shell({ command: HOLDS, background: true })], undefined],
    ['a command started there, its end asked for', [shell({ command: HOLDS, background: true, wake: true })], { members: 0, jobs: 1 }],
  ])('%s: told as it is, and that is what happens', async (_what, calls, left) => {
    const answers: ((one: Answer) => void)[] = [];
    const { session, project } = setup([() => said('', calls)], () => new Promise((done) => answers.push(done)), { ...FRONT, defaultTimeout: FRONT_MS / 1000 });
    const during: unknown[] = [];
    session.on((event) => void (event.kind === 'fact' && event.line.kind === 'result' && during.push(session.awaits())));
    await session.send('Go.');
    expect(during).toEqual(calls.map(() => undefined));
    expect(awaits(session)).toEqual(left);
    writeFileSync(join(project, 'go'), '');
    await until(() => session.jobs() === 0, LONG_MS);
    for (const answer of answers) answer(said('Read.'));
    await until(() => session.members().every(({ working }) => !working), LONG_MS);
    if (left === undefined) await after(300);
    else await until(() => news(session).length === left.members + left.jobs && !session.running, LONG_MS);
    expect(turns(session) > 1).toBe(left !== undefined);
    expect(awaits(session)).toBeUndefined();
  });

  it('counted down as they end', async () => {
    const answers = new Map<string, (one: Answer) => void>();
    const { session } = setup([() => said('', ['One.', 'Two.'].map((task) => member(task)))], (request) => new Promise((done) => answers.set(taskOf(request), done)), FRONT);
    await session.send('Go.');
    expect(awaits(session)).toEqual({ members: 2, jobs: 0 });
    answers.get('One.')!(said('First.'));
    await idle(session, 2);
    expect(awaits(session)).toEqual({ members: 1, jobs: 0 });
    answers.get('Two.')!(said('Second.'));
    await idle(session, 3);
    expect(awaits(session)).toBeUndefined();
  });

  it('nothing after a turn the person stopped, nor of a command they ended, or of a turn undone', async () => {
    let asked = false;
    const { session, project } = setup([
      () => said('', [shell({ command: HOLDS, timeout: 60 }), member('Read it all.')]),
      () => new Promise(() => (asked = true)),
      () => said('', [shell({ command: HOLDS, timeout: 60 })]),
      () => said('It goes on.'),
    ], () => new Promise(() => undefined), FRONT);
    const stopped = session.send('Go.');
    await until(() => asked, LONG_MS);
    session.stop();
    expect(await stopped).toMatchObject({ reason: 'stopped' });
    expect(session.jobs()).toBe(1);
    expect(awaits(session)).toBeUndefined();
    await session.send('Another.');
    // The one before it is waited for again: the last turn was not stopped.
    expect(awaits(session)).toEqual({ members: 0, jobs: 2 });
    session.stopJob('c1.1');
    expect(awaits(session)).toEqual({ members: 0, jobs: 1 });
    await until(() => session.jobs() === 1, LONG_MS);
    await session.undo(1);
    expect([session.jobs(), awaits(session)]).toEqual([1, undefined]);
    writeFileSync(join(project, 'go'), '');
    await until(() => session.jobs() === 0, LONG_MS);
    await after(200);
    expect(turns(session)).toBe(2);
  });

  it('nothing after a stop that came while a turn was wound up, whole as it is in the record', async () => {
    const slow = { take: () => after(300), told: async () => {}, instructed: () => undefined, lost: async () => [], close: async () => {}, leftOut: async () => new Set(), why: () => undefined, glance: async () => undefined, contents: async () => new Map(), tooBig: async () => [] } as unknown as NonNullable<SessionSetup['snapshots']>;
    const { session, project } = setup([() => said('', [shell({ command: HOLDS, background: true, wake: true })]), () => said('It runs.')], undefined, { snapshots: slow });
    const turn = session.send('Go.');
    await until(() => session.lines().some((line) => line.kind === 'turn-end'), LONG_MS);
    expect(session.running).toBe(true);
    session.stop();
    await turn;
    expect(session.lines().findLast((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'done' });
    expect(awaits(session)).toBeUndefined();
    writeFileSync(join(project, 'go'), '');
    await until(() => session.jobs() === 0, LONG_MS);
    await after(200);
    expect([turns(session), session.running]).toEqual([1, false]);
  });

  it('nothing with nothing left to spend: the turn that began would be over before it asked the model', async () => {
    const { session } = setup([() => said('', [shell({ command: HOLDS, timeout: 60 })])], undefined, FRONT);
    // Two questions of eleven each.
    session.setBudget(20);
    expect(await session.send('Go.')).toEqual({ reason: 'done' });
    expect(awaits(session)).toBeUndefined();
    session.setBudget(undefined);
    expect(awaits(session)).toEqual({ members: 0, jobs: 1 });
  });

  it('a member that waits for a command of its own, though it is at nothing itself; not one the person had answer them', async () => {
    let steps = 0;
    const { session, project } = setup([() => said('', [member('Test it.', { name: 'api', wait: false })])], () => {
      steps += 1;
      return steps === 1 ? said('', [shell({ command: HOLDS, background: true, wake: true })]) : steps < 4 ? said('It runs.') : new Promise(() => undefined);
    });
    await session.send('Give it out.');
    await idle(session, 2);
    expect(session.members()[0]).toMatchObject({ working: false });
    expect(awaits(session)).toEqual({ members: 1, jobs: 0 });
    // Its command is at work in the session: counted there, and no one need be there for it.
    expect(doingOf(session, follow())).toMatchObject({ jobs: 1, behind: { command: HOLDS } });
    expect(goesOn(session, new Set())).toBe(true);
    writeFileSync(join(project, 'go'), '');
    await idle(session, 3);
    expect([awaits(session), goesOn(session, new Set())]).toEqual([undefined, false]);
    void session.tellMember(session.members()[0]!.session, 'How far?');
    await until(() => session.members()[0]!.working, LONG_MS);
    expect(awaits(session)).toBeUndefined();
  });
});

describe('a command started there says when its end is told, and that is when it is', { timeout: atLeast(3 * LONG_MS) }, () => {
  it.each([
    ['a turn asked for', { wake: true }, 'by a turn of its own if none runs then', 2],
    ['none asked for', {}, 'in this turn or with the next one: none begins for it', 1],
  ])('%s', async (_what, more, when, begun) => {
    const { session, project } = setup([() => said('', [shell({ command: 'while [ ! -e go ]; do sleep 0.05; done', background: true, ...more })]), () => said('It runs.')]);
    await session.send('Go.');
    expect(textOf(session, 'c1.1')).toMatch(new RegExp(`^Running in the background as job c1\\.1\\. What it prints goes to .*; you are told when it ends, ${when}; jobs\\.wait \\{"id":"c1\\.1"\\} waits for it\\.$`));
    writeFileSync(join(project, 'go'), '');
    await until(() => session.jobs() === 0, LONG_MS);
    if (begun === 1) await after(200);
    else await until(() => turns(session) === 2 && !session.running, LONG_MS);
    expect([turns(session), news(session).length]).toEqual([begun, begun - 1]);
    await session.send('And now?');
    expect(news(session)).toEqual([expect.stringMatching(/^Background job c1\.1 ended with exit code 0 after \d+ s: /)]);
  });
});

describe('how long a command ran', { timeout: atLeast(3 * LONG_MS) }, () => {
  it('is counted from its beginning, not from when it went to the background: where it is listed, and where its end is told', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
    const { session, project } = setup([() => said('', [shell({ command: `: > begun; ${HOLDS}`, timeout: 600 })]), () => said('', [shell({ command: 'sccode call jobs.list' })]), () => said('It goes on.')]);
    const turn = session.send('Go.');
    await seen(() => existsSync(join(project, 'begun')));
    vi.advanceTimersByTime(120_000);
    await turn;
    expect(textOf(session, 'c1.1')).toMatch(/\(still running after 120 s: /);
    expect(textOf(session, 'c1.2')).toMatch(/^c1\.1 · running for 120 s · /);
    vi.advanceTimersByTime(60_000);
    writeFileSync(join(project, 'go'), '');
    await seen(() => news(session).length === 1 && !session.running);
    expect(news(session)).toEqual([expect.stringMatching(/^Background job c1\.1 ended with exit code 0 after 180 s: /)]);
  });
});

describe('moved there, it ends with what it belongs to', { timeout: atLeast(3 * LONG_MS) }, () => {
  it('set read-only, the command is ended, and the model is told with what the person says next', async () => {
    const { session } = setup([() => said('', [shell({ command: HOLDS, timeout: 60 })]), () => said('It goes on.')], undefined, FRONT);
    await session.send('Go.');
    session.setMode('read-only');
    await until(() => session.jobs() === 0, LONG_MS);
    await after(200);
    expect(turns(session)).toBe(1);
    await session.send('And now?');
    expect(news(session)).toEqual([expect.stringMatching(/^Background job c1\.1 was stopped \(the person set read-only\)/)]);
  });

  it('closed and opened again, what became of a member and of a command is told once, with the next words', async () => {
    const { session, how } = setup([() => said('', [member('Read it all.', { name: 'api' }), shell({ command: HOLDS, timeout: 60 })]), () => said('They go on.')], () => new Promise(() => undefined), FRONT);
    await session.send('Go.');
    expect(session.jobList()).toMatchObject([{ id: 'c1.2', moved: 'time', until: expect.any(String) as unknown }]);
    await session.close();
    const again = openSession({ ...how, id: session.id });
    open.push(again);
    expect([again.awaits(), again.jobs()]).toEqual([undefined, 0]);
    await again.send('Where were we?');
    await again.send('And now?');
    expect(news(again).map((text) => text.split('\n')[0]).sort()).toEqual([expect.stringMatching(/^Background job c1\.2 (?:was stopped|ended when sccode stopped|was running when sccode stopped)/), expect.stringMatching(/^Member api: lost \(sccode stopped while it worked\), 0 steps\./)]);
  });
});

describe('Python code, by the same rule', { timeout: atLeast(3 * LONG_MS) }, () => {
  const python = (code: string, more: Record<string, unknown> = {}) => ({ tool: 'python', args: { code, ...more } });
  const PY = 'import os, time\nkept = 41\nprint("early", flush=True)\nwhile not os.path.exists("go"):\n    time.sleep(0.02)\nkept + 1';
  const idle = async (session: Session, n: number): Promise<void> => void (await until(() => turns(session) === n && !session.running, LONG_MS));

  it('without a time of its own it goes on in the background, not interrupted; its end begins a turn, and the next code has its variables', async () => {
    const { session, project } = setup([() => said('', [python(PY)]), () => said('It goes on.'), () => said('', [python('kept')])], undefined, FRONT);
    expect(await within(session.send('Work it out.'))).toEqual({ reason: 'done' });
    // With what it printed by then: nothing, where Python takes longer to start.
    expect(textOf(session, 'c1.1')).toMatch(/^(?:early\n)?\(still running after \d+ s: it goes on in the background as job c1\.1; its whole output is in .*c1\.1\.txt, and you are told when it ends, by a turn of its own if none runs then; until then this Python runs nothing else\)$/);
    expect(session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: true, job: true });
    expect(session.jobList()).toMatchObject([{ id: 'c1.1', moved: 'time', wake: true }]);
    expect(session.awaits()).toEqual({ members: 0, jobs: 1 });
    writeFileSync(join(project, 'go'), '');
    await idle(session, 2);
    expect(news(session)).toEqual([expect.stringMatching(/^Background job c1\.1 ended with exit code 0 after \d+ s: print\("early", flush=True\)\n.*\nIt ended with:\nearly\n42\n\(the session and its variables are kept\)$/)]);
    expect(textOf(session, 'c2.1')).toBe('41');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('with a time of its own it is interrupted then all the same, and that is told', async () => {
    const { session } = setup([() => said('', [python(PY, { timeout: 2 })]), () => said('It goes on.'), () => said('', [python('kept')])], undefined, FRONT);
    expect(await within(session.send('Work it out.'))).toEqual({ reason: 'done' });
    expect(textOf(session, 'c1.1')).toContain(' it is interrupted after 2 s, and you are told when it ends');
    await idle(session, 2);
    expect(news(session)).toEqual([expect.stringMatching(/^Background job c1\.1 was stopped \(it ran past its time\) after [^]*KeyboardInterrupt\n\(interrupted after 2 s: it ran past its time; the session and its variables are kept\)$/)]);
    expect(textOf(session, 'c2.1')).toBe('41');
  });

  it('what the same answer has after it is not begun; code asked for while it is at work is told so at once, and has no other Python begun for it', async () => {
    const { session, project } = setup([() => said('', [python(PY), python('print("after")')]), () => said('', [python('kept = 0')]), () => said('It is at work.')], undefined, FRONT);
    expect(await within(session.send('Work it out.'))).toEqual({ reason: 'done' });
    expect(textOf(session, 'c1.2')).toBe('Not run: it was to come after c1.1, which goes on in the background.');
    expect(textOf(session, 'c1.3')).toMatch(/^Not run: Python is at work on job c1\.1, for \d+ s by now, and runs one piece of code at a time\. You are told when that ends; jobs\.stop interrupts it, and the variables are kept\.$/);
    writeFileSync(join(project, 'go'), '');
    await idle(session, 2);
    expect(news(session)).toEqual([expect.stringContaining('It ended with:\nearly\n42')]);
  });

  it.each([
    ['jobs.stop', async ({ session }: ReturnType<typeof setup>) => void (await session.send('Stop it.'))],
    ['the person, in the list of what runs', async ({ session }: ReturnType<typeof setup>) => void session.stopJob('c1.1')],
    ['going back to before its turn', async ({ session }: ReturnType<typeof setup>) => void (await session.undo(0, [], { stop: [{ session: session.id, job: 'c1.1' }] }))],
  ])('stopped by %s, it is interrupted, and the next code has its variables', async (way, stop) => {
    const lead: Step[] = [() => said('', [python(PY)]), () => said('It goes on.')];
    const its = setup(lead, undefined, FRONT);
    const { session } = its;
    await within(session.send('Work it out.'));
    await until(() => session.jobList()[0]!.tail.includes('early'), LONG_MS);
    if (way === 'jobs.stop') lead.push(() => said('', [shell({ command: `sccode call jobs.stop '{"id":"c1.1"}'` })]));
    await stop(its);
    await until(() => session.jobs() === 0 && !session.running, LONG_MS);
    expect(session.jobList()[0]).toMatchObject({ ended: { stopped: way === 'jobs.stop' ? 'by you' : 'by the person' }, tail: expect.stringMatching(/KeyboardInterrupt\n\(stopped; the session and its variables are kept\)\n$/) as unknown });
    lead.push(() => said('', [python('kept')]));
    await session.send('And now?');
    expect(session.lines().findLast((line) => line.kind === 'result')).toMatchObject({ ok: true, text: '41' });
  });

  it('closed with the session, it ends with it; opened again, that is told, and Python is a new one', async () => {
    const { session, how } = setup([() => said('', [python(PY)]), () => said('It goes on.')], undefined, FRONT);
    await within(session.send('Work it out.'));
    expect(session.jobs()).toBe(1);
    await session.close();
    let asked = 0;
    const again = openSession({ ...how, id: session.id, frontMs: LONG_MS, model: { ask: async () => ((asked += 1) === 1 ? said('', [python('kept')]) : said('Gone.')) } });
    open.push(again);
    expect(again.jobs()).toBe(0);
    await again.send('Where were we?');
    // Where the session closed before its end was seen, Windows has no way to look for it afterwards (`requests/work.test.ts`).
    expect(news(again)).toEqual([expect.stringMatching(process.platform === 'win32' ? /^Background job c1\.1 was (?:stopped \(the session ended\)|running when sccode stopped; whether it still runs is not known)/ : /^Background job c1\.1 was stopped \(the session ended\)/)]);
    expect(again.lines().findLast((line) => line.kind === 'result')).toMatchObject({ ok: false, text: expect.stringContaining("NameError: name 'kept' is not defined") as unknown });
  });
});
