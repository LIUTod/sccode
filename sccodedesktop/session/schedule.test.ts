/** Schedules: set up with the person's yes; run by the host when due, unwatched, with their purse, never twice. */

import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { addSchedule, changeSchedule, changeSettings, noteRun, noteRunEnds, openHome, readRecord, readRuns, readSchedules, sessionFolder, type Schedule } from '@sccode/home/store';
import { lockOf, placesFor, type Confinement, type Mode } from '@sccode/hands';
import type { Answer, HandContext, Model } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import type { Notice } from './protocol.ts';
import { MODE_NAMES } from './prompt.ts';
import { aboutHand } from './about.ts';
import { scheduleHands } from './schedule.ts';
import { APP_SEED } from './session.ts';
import { posixShell, until } from './testing.ts';
import { ASK_NO_ONE } from './words.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const root = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-schedule-'));
  made.push(dir);
  return dir;
};
function context() {
  const gates: unknown[] = [];
  const ctx: HandContext = { signal: new AbortController().signal, call: 'c1.1.1', gate: (decision) => void gates.push(decision), live: () => {} };
  return { ctx, gates };
}

function hands(mode: Mode, answer: boolean | undefined) {
  const dir = root();
  const home = openHome(join(dir, '.sccode'), APP_SEED);
  const asked: string[] = [];
  const lock = lockOf({ places: placesFor({ project: join(dir, 'p'), home: home.root }), confinement: notShutIn, mode: () => mode, ask: async (question) => (asked.push(question.why), answer) });
  const its = scheduleHands({ home, project: join(dir, 'p'), lock, now: () => new Date(2026, 11, 17, 10) });
  const hand = (name: string) => its.find((one) => one.name === `schedule.${name}`)!;
  return { home, asked, add: hand('add'), change: hand('change'), list: hand('list'), remove: hand('remove'), project: join(dir, 'p') };
}

describe('setting schedules up', () => {
  it('needs the person\'s yes; then it is kept, and listed', async () => {
    const { home, asked, add, list, project } = hands('ask', true);
    const { ctx, gates } = context();
    const result = await add.run({ task: 'Check for dependency updates.', every: { kind: 'day', at: '09:00' } }, ctx);
    expect(result.text).toMatch(/^Scheduled s-[0-9a-f]{6}: every day at 09:00 \(.+\), in .*, each run spending at most 200000 tokens\. First run: .+\.$/);
    expect(asked).toEqual([`set up work that runs when no one is watching: every day at 09:00 in ${project}, each run in auto mode, spending at most 200000 tokens: Check for dependency updates.`]);
    expect(gates).toMatchObject([{ allow: true, by: 'person' }]);
    expect(readSchedules(home)).toMatchObject([{ task: 'Check for dependency updates.', every: { kind: 'day', at: '09:00' }, budget: 200_000, timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone }]);
    expect((await list.run({}, context().ctx)).text).toMatch(/^s-[0-9a-f]{6} · every day at 09:00 · .* · Check for dependency updates\.$/);
  });

  it('with a name: the person is asked with it, and it is kept and listed', async () => {
    const { home, asked, add, change, list, project } = hands('ask', true);
    const day = { kind: 'day', at: '09:00' };
    await add.run({ task: 'Sum up yesterday. Read only.', every: day, name: ' Yesterday\n"so far" ' }, context().ctx);
    expect(asked).toEqual([`set up work that runs when no one is watching: every day at 09:00 in ${project}, each run in auto mode, spending at most 200000 tokens, called "Yesterday \\"so far\\"": Sum up yesterday. Read only.`]);
    const [{ id, name }] = readSchedules(home) as [Schedule];
    expect(name).toBe('Yesterday "so far"');
    expect((await list.run({}, context().ctx)).text).toBe(`${id} · every day at 09:00 · ${project} · "Yesterday \\"so far\\"": Sum up yesterday. Read only.`);
    await change.run({ id, name: 'Accounts', every: { kind: 'day', at: '08:00' } }, context().ctx);
    expect(asked[1]).toBe(`set up work that runs when no one is watching: every day at 08:00 in ${project}, each run in auto mode, spending at most 200000 tokens, called "Accounts": Sum up yesterday. Read only. (${id}, until now every day at 09:00, at most 200000 tokens, called "Yesterday \\"so far\\"": Sum up yesterday. Read only.)`);
    expect(readSchedules(home)).toMatchObject([{ id, name: 'Accounts' }]);
    await add.run({ task: 'Check the links.', every: day, name: '  ' }, context().ctx);
    expect(readSchedules(home)[1]).not.toHaveProperty('name');
  });

  it('a calendar rule, kept with the person\'s time zone; one that never runs from now on, or is written wrong, says so', async () => {
    const dir = root();
    const home = openHome(join(dir, '.sccode'), APP_SEED);
    const lock = lockOf({ places: placesFor({ project: join(dir, 'p'), home: home.root }), confinement: notShutIn, mode: () => 'trust', ask: async () => true });
    // 2026-12-17 10:00 in Tokyo (a Thursday).
    const [add] = scheduleHands({ home, project: join(dir, 'p'), lock, now: () => new Date('2026-12-17T01:00:00Z'), timeZone: 'Asia/Tokyo' });
    const weekdays = await add!.run({ task: 'Sum up the day.', every: { kind: 'rule', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=18;BYMINUTE=0' } }, context().ctx);
    expect(weekdays.text).toMatch(/^Scheduled s-[0-9a-f]{6}: by the rule FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR;BYHOUR=18;BYMINUTE=0 \(Asia\/Tokyo\), .* First run: Thursday 2026-12-17 18:00\. A time missed /);
    expect(readSchedules(home)).toMatchObject([{ every: { kind: 'rule' }, timeZone: 'Asia/Tokyo' }]);
    const over = await add!.run({ task: 'x', every: { kind: 'rule', rule: 'FREQ=DAILY;BYHOUR=9;BYMINUTE=0;UNTIL=20261201' } }, context().ctx);
    expect(over).toEqual({ ok: false, text: 'Not scheduled: by that rule it never runs from now on.' });
    const wrong = await add!.run({ task: 'x', every: { kind: 'rule', rule: 'FREQ=DAILY;BYHOUR=9' } }, context().ctx);
    expect(wrong).toEqual({ ok: false, text: 'Not scheduled: say the minute: BYMINUTE.' });
  });

  it('once, at a time already passed: not set up, and said why', async () => {
    const trusting = hands('trust', undefined);
    expect((await trusting.add.run({ task: 't', every: { kind: 'once', at: '2026-12-17T09:30' } }, context().ctx)).text).toBe('Not scheduled: 2026-12-17 09:30 has passed (it is 2026-12-17 10:00 here).');
    expect((await trusting.add.run({ task: 't', every: { kind: 'once', at: '2026-12-17T10:00' } }, context().ctx)).ok).toBe(true);
  });

  it('no, no one to ask, read-only: not set up; trust: set up without asking; what is wrong with when, said', async () => {
    expect((await hands('ask', false).add.run({ task: 't', every: { kind: 'day', at: '09:00' } }, context().ctx)).text).toMatch(/^Not scheduled\. The person said no/);
    expect((await hands('ask', undefined).add.run({ task: 't', every: { kind: 'day', at: '09:00' } }, context().ctx)).text).toMatch(/^Not scheduled\. Needs the person's yes, and no one can be asked now/);
    expect((await hands('read-only', true).add.run({ task: 't', every: { kind: 'day', at: '09:00' } }, context().ctx)).text).toBe('Not scheduled. Read-only: nothing is set up to run later.');
    const trusting = hands('trust', undefined);
    expect((await trusting.add.run({ task: 't', every: { kind: 'week', day: 1, at: '08:30' }, budget: 5000 }, context().ctx)).ok).toBe(true);
    expect(trusting.asked).toEqual([]);
    expect((await trusting.add.run({ task: 't', every: { kind: 'day', at: '9am' } }, context().ctx)).text).toBe('Not scheduled: at is a time of day, like 09:00.');
  });

  it('set up: where the person sees it, whether it runs with the window closed as that is now, and what of a time missed; the same as sccode tells of itself', async () => {
    const { home, project } = hands('trust', undefined);
    const lock = lockOf({ places: placesFor({ project, home: home.root }), confinement: notShutIn, mode: () => 'trust', ask: async () => true });
    let stay = false;
    const said = async (more: Pick<Parameters<typeof scheduleHands>[0], 'face' | 'stays'>): Promise<{ readonly first: string; readonly about: string }> => {
      const [add] = scheduleHands({ home, project, lock, now: () => new Date(2026, 11, 17, 10), ...more });
      const text = (await add!.run({ task: 't', every: { kind: 'day', at: '09:00' } }, context().ctx)).text ?? '';
      return { first: /First run: [^.]+\. (.*)$/.exec(text)![1]!, about: (await aboutHand({ home, mode: () => 'ask', ...(more.stays === undefined ? {} : { stays: more.stays }) }).run({ topic: 'tasks' }, context().ctx)).text ?? '' };
    };
    const missed = 'A time missed because the computer or sccode was off is made up for within 12 hours, the latest one only.';
    const closed = 'With the window closed, schedules run only with 「关闭窗口后继续运行 / Keep running when the window is closed」';
    const there = 'In the window, 「任务 / Tasks」 (/tasks) has it and how each run went. ';
    const window = { face: 'window', stays: () => stay } as const;
    for (const on of [false, true]) {
      stay = on;
      const { first, about } = await said(window);
      expect(first).toBe(`${there}${closed}, which is ${on ? 'on' : 'off'} now. ${missed}`);
      expect(about).toContain(`${closed}, which is ${on ? 'on' : 'off'} now. ${missed}`);
    }
    // Not known: not said. And with no window there is none to look in.
    const unknown = await said({ face: 'window' });
    expect(unknown.first).toBe(`${there}${closed}. ${missed}`);
    expect(unknown.about).toContain(`${closed}. ${missed}`);
    expect((await said({})).first).toBe(missed);
  });

  it('all paused by the person: said beside what would run', async () => {
    const { home, add, list } = hands('trust', undefined);
    changeSettings(home, { schedules: { paused: '2026-12-17T00:00:00.000Z' } });
    expect((await add.run({ task: 't', every: { kind: 'day', at: '09:00' } }, context().ctx)).text).toMatch(/First run: .+\. The person has paused all schedules: none runs until they go on\. A time missed /);
    expect((await list.run({}, context().ctx)).text).toMatch(/^The person has paused all schedules: none runs until they go on\.\ns-/);
    changeSettings(home, { schedules: { paused: undefined } });
    expect((await list.run({}, context().ctx)).text).toMatch(/^s-/);
  });

  it('taking one of this project\'s away asks nothing; another project\'s is the person\'s to take away', async () => {
    const { home, remove, asked, project } = hands('ask', false);
    const schedule = addSchedule(home, { project, task: 't', every: { kind: 'hour', minute: 0 }, budget: 1 }, new Date());
    const elsewhere = addSchedule(home, { project: '/elsewhere', task: 't', every: { kind: 'hour', minute: 0 }, budget: 1 }, new Date());
    expect((await remove.run({ id: elsewhere.id }, context().ctx)).text).toBe(`Not removed: ${elsewhere.id} runs in /elsewhere, not in this project; the person can take it away.`);
    expect((await remove.run({ id: schedule.id }, context().ctx)).text).toBe(`Removed ${schedule.id}: every hour at :00, each run spending at most 1 tokens: t`);
    expect((await remove.run({ id: schedule.id }, context().ctx)).text).toBe(`There is no schedule ${schedule.id}.`);
    expect(asked).toEqual([]);
    expect(readSchedules(home).map((entry) => entry.id)).toEqual([elsewhere.id]);
  });
});

describe('changing one', () => {
  const ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const nightly = (home: Parameters<typeof addSchedule>[0], project: string, more = {}) => addSchedule(home, { project, task: 'Run the tests.', every: { kind: 'day', at: '03:00' }, budget: 200_000, timeZone: ZONE, ...more }, new Date(2026, 11, 10));

  it('only what is given, with the person\'s yes: it stays the same schedule, with its runs', async () => {
    const { home, asked, change, project } = hands('ask', true);
    const { id } = nightly(home, project, { name: 'Night', last: '2026-12-17T03:00:00.000Z' });
    noteRun(home, { schedule: id, at: '2026-12-17T03:00:05.000Z', session: 'a' });
    const { ctx, gates } = context();
    const result = await change.run({ id, every: { kind: 'day', at: '05:30' }, budget: 300_000 }, ctx);
    expect(result).toEqual({ ok: true, text: `Changed ${id}: every day at 05:30 (${ZONE}), in ${project}, each run spending at most 300000 tokens. Next run: Friday 2026-12-18 05:30.` });
    expect(asked).toEqual([`set up work that runs when no one is watching: every day at 05:30 in ${project}, each run in auto mode, spending at most 300000 tokens, called "Night": Run the tests. (${id}, until now every day at 03:00, at most 200000 tokens, called "Night": Run the tests.)`]);
    expect(gates).toMatchObject([{ allow: true, by: 'person' }]);
    expect(readSchedules(home)).toMatchObject([{ id, name: 'Night', task: 'Run the tests.', every: { kind: 'day', at: '05:30' }, budget: 300_000, last: '2026-12-17T03:00:00.000Z', changed: expect.any(String) as unknown }]);
    expect(readRuns(home, { schedule: id })).toHaveLength(1);
  });

  it('to run less asks nothing: set aside, a smaller budget, another name; going on again asks', async () => {
    const { home, asked, change, project } = hands('ask', false);
    const { id } = nightly(home, project);
    expect((await change.run({ id, paused: true, budget: 1000, name: 'Night' }, context().ctx)).text).toBe(`Changed ${id}: every day at 03:00 (${ZONE}), in ${project}, each run spending at most 1000 tokens. It is paused: it does not run until it goes on.`);
    expect(asked).toEqual([]);
    expect(readSchedules(home)).toMatchObject([{ id, name: 'Night', budget: 1000, paused: expect.any(String) as unknown }]);
    expect((await change.run({ id, paused: false }, context().ctx)).text).toMatch(/^Not changed\. The person said no/);
    expect(asked).toHaveLength(1);
    expect(readSchedules(home)).toMatchObject([{ paused: expect.any(String) as unknown }]);
  });

  it('what cannot be: said why, and nothing asked', async () => {
    const { home, asked, change, project } = hands('ask', true);
    const { id } = nightly(home, project);
    const elsewhere = nightly(home, '/elsewhere');
    const said = async (args: object) => (await change.run(args, context().ctx)).text;
    expect(await said({ id: 's-none', budget: 1 })).toBe('There is no schedule s-none.');
    expect(await said({ id: elsewhere.id, budget: 1 })).toBe(`Not changed: ${elsewhere.id} runs in /elsewhere, not in this project; the person can change it.`);
    expect(await said({ id })).toBe('Not changed: give what is to be different: task, every, budget, name or paused.');
    expect(await said({ id, task: ' ' })).toBe('Not changed: the task is empty.');
    expect(await said({ id, budget: 0 })).toBe('Not changed: the budget is a whole number of tokens above zero.');
    expect(await said({ id, every: { kind: 'day', at: '9am' } })).toBe('Not changed: at is a time of day, like 09:00.');
    expect(await said({ id, every: { kind: 'once', at: '2026-12-16T09:00' } })).toMatch(/^Not changed: 2026-12-16 09:00 has passed/);
    expect(asked).toEqual([]);
  });

  it('listed with how each last went, what it said, and whether it is paused', async () => {
    const { home, list, project } = hands('ask', true);
    const { id } = nightly(home, project, { last: new Date(2026, 11, 17, 3).toISOString() });
    const line = async () => (await list.run({}, context().ctx)).text;
    // Of one from before, or still at work, only when.
    noteRun(home, { schedule: id, due: new Date(2026, 11, 17, 3).toISOString(), at: new Date(2026, 11, 17, 3).toISOString(), session: 'a' });
    expect(await line()).toBe(`${id} · every day at 03:00 · ${project} · Run the tests. · last ran 2026-12-17 03:00 (session a)`);
    noteRunEnds(home, [{ session: 'a', ended: new Date(2026, 11, 17, 4).toISOString(), state: 'done', ms: 1, tokens: 1, refused: 2, said: 'All 412 pass.' }]);
    expect(await line()).toMatch(/ · last ran 2026-12-17 03:00: done, 2 things refused for want of a yes; it said: All 412 pass\. \(session a\)$/);
    noteRun(home, { schedule: id, at: new Date(2026, 11, 17, 9).toISOString(), session: 'b' });
    noteRunEnds(home, [{ session: 'b', ended: new Date(2026, 11, 17, 9).toISOString(), state: 'failed', error: 'The repository refused.', ms: 1, tokens: 1 }]);
    changeSchedule(home, id, { paused: true }, new Date());
    expect(await line()).toMatch(/ · paused · last ran 2026-12-17 09:00: failed: The repository refused\. \(session b\)$/);
  });

  it('listed with whether its runs only read', async () => {
    const { home, list, project } = hands('ask', true);
    const { id } = nightly(home, project, { mode: 'read-only' });
    expect((await list.run({}, context().ctx)).text).toBe(`${id} · every day at 03:00 · ${project} · Run the tests. · read-only`);
  });
});

describe('the host runs them', () => {
  it('when due: a session of its own, begun by the schedule, unwatched, with its purse; never twice for one time', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    const answers: Answer[] = [{ said: [], calls: [{ tool: 'shell', args: { command: 'true', unconfined: true } }], cost: { in: 10, out: 1 }, finish: 'calls' }, { said: [{ type: 'text', text: 'Checked.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' }];
    const model: Model = { ask: async () => answers.shift() ?? { failure: 'other', message: 'the script ran out' } };
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const schedule = addSchedule(host.home, { project, task: 'Check the dependencies.', every: { kind: 'day', at: '09:00' }, budget: 5000 }, new Date(2026, 11, 16, 12));

    await host.tick(new Date(2026, 11, 17, 8));
    expect(notices.some((notice) => notice.notice === 'scheduled')).toBe(false);
    await host.tick(new Date(2026, 11, 17, 9, 1));
    const ran = notices.find((notice) => notice.notice === 'scheduled');
    expect(ran).toMatchObject({ notice: 'scheduled', schedule: schedule.id, session: expect.any(String) as unknown });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const lines = readRecord(sessionFolder(host.home, ran?.notice === 'scheduled' ? ran.session! : '')).lines;
    expect(lines.find((line) => line.kind === 'set')).toMatchObject({ what: 'budget', to: { tokens: 5000 } });
    expect(lines.find((line) => line.kind === 'turn-start')).toMatchObject({ by: 'schedule' });
    expect(lines.find((line) => line.kind === 'said')).toMatchObject({ who: 'app', text: expect.stringContaining('No one is watching this run. Check the dependencies.') as unknown });
    // Unwatched: the yes it needed was refused, never asked.
    expect(notices.some((notice) => notice.notice === 'question')).toBe(false);
    expect(lines.find((line) => line.kind === 'gate')).toMatchObject({ allow: false, rule: 'no-one-to-ask' });
    // The same time again: not a second run.
    await host.tick(new Date(2026, 11, 17, 9, 30));
    expect(notices.filter((notice) => notice.notice === 'scheduled')).toHaveLength(1);
    expect(readSchedules(host.home)[0]).toMatchObject({ last: new Date(2026, 11, 17, 9, 0).toISOString() });
    // Its work done, it is closed: its hold on the record let go.
    const id = ran?.notice === 'scheduled' ? ran.session! : '';
    await until(() => !existsSync(sessionFolder(host.home, id).lock));
    expect(existsSync(sessionFolder(host.home, id).lock)).toBe(false);
    // Opened by a face later, the person is asked again.
    answers.push({ said: [], calls: [{ tool: 'shell', args: { command: 'true', unconfined: true } }], cost: { in: 10, out: 1 }, finish: 'calls' }, { said: [{ type: 'text', text: 'Ran.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' });
    await host.handle({ id: 2, kind: 'open', session: id });
    await host.handle({ id: 3, kind: 'budget', session: id, tokens: null });
    await host.handle({ id: 4, kind: 'send', session: id, text: 'Run it again.' });
    await until(() => notices.some((notice) => notice.notice === 'question'));
    expect(notices.some((notice) => notice.notice === 'question')).toBe(true);
    await host.handle({ id: 5, kind: 'stop', session: id });
  });

  it('one nobody chose a permission for: in 「自动 / Auto」, as setting it up says: reading, writing and commands in the project are done, what needs a yes is not', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    // No folder of this computer's: the temporary one, where the tests are, may be written.
    const outside = resolve('/', 'sccode-no-such-folder', 'made.txt');
    const calls = [
      { tool: 'write', args: { path: 'made.txt', content: 'x\n' } },
      { tool: 'read', args: { path: 'made.txt' } },
      { tool: 'shell', args: { command: 'cp made.txt copied.txt' } },
      { tool: 'write', args: { path: outside, content: 'x\n' } },
      { tool: 'shell', args: { command: 'git push origin main' } },
    ];
    const answers: Answer[] = [...calls.map((call): Answer => ({ said: [], calls: [call], cost: { in: 10, out: 1 }, finish: 'calls' })), { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' }];
    const model: Model = { ask: async () => answers.shift() ?? { failure: 'other', message: 'the script ran out' } };
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    addSchedule(host.home, { project, task: 'Check the dependencies.', every: { kind: 'day', at: '09:00' }, budget: 5000 }, new Date(2026, 11, 16, 12));
    await host.tick(new Date(2026, 11, 17, 9, 1));
    const ran = notices.find((notice) => notice.notice === 'scheduled');
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const { lines } = readRecord(sessionFolder(host.home, ran?.notice === 'scheduled' ? ran.session! : ''));
    expect(lines.flatMap((line) => (line.kind === 'gate' ? [line.allow ? 'done' : line.rule] : []))).toEqual(['done', 'done', 'done', 'no-one-to-ask', 'no-one-to-ask']);
    expect([existsSync(join(project, 'copied.txt')), existsSync(outside)]).toEqual([true, false]);
    expect(notices.some((notice) => notice.notice === 'question')).toBe(false);
    const { add } = hands('ask', true);
    expect(add.description).toContain(`in 「${MODE_NAMES.ask}」`);
    expect(add.description).toMatch(/reading, writing and running commands in the project are done without asking; what needs the person's yes \(.+\) is not done, and is recorded/);
  });

  it('one the person set read-only: its session is read-only from the first turn on, and nothing is written', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    const answers: Answer[] = [{ said: [], calls: [{ tool: 'write', args: { path: 'made.txt', content: 'x' } }], cost: { in: 10, out: 1 }, finish: 'calls' }, { said: [{ type: 'text', text: 'Looked.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' }];
    const model: Model = { ask: async () => answers.shift() ?? { failure: 'other', message: 'the script ran out' } };
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    addSchedule(host.home, { project, task: 'Check the dependencies.', every: { kind: 'day', at: '09:00' }, budget: 5000, mode: 'read-only' }, new Date(2026, 11, 16, 12));
    await host.tick(new Date(2026, 11, 17, 9, 1));
    const ran = notices.find((notice) => notice.notice === 'scheduled');
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const { lines } = readRecord(sessionFolder(host.home, ran?.notice === 'scheduled' ? ran.session! : ''));
    const set = lines.findIndex((line) => line.kind === 'set' && line.what === 'permission');
    expect(lines[set]).toMatchObject({ to: 'read-only', by: 'person' });
    expect(set).toBeLessThan(lines.findIndex((line) => line.kind === 'turn-start'));
    expect(lines.find((line) => line.kind === 'gate')).toMatchObject({ allow: false, rule: 'read-only' });
    expect(existsSync(join(project, 'made.txt'))).toBe(false);
  });

  it('several questions in one step of a schedule\'s run: none is put, each is told that no one can answer, and the run goes on', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    const several = { question: 'Which systems?', options: ['macOS', 'Linux'], multiple: true };
    const calls = [several, { question: 'Kept where?', options: ['here', 'home'] }, { question: 'Which name?' }].map((args) => ({ tool: 'ask', args }));
    const answers: Answer[] = [{ said: [], calls, cost: { in: 10, out: 1 }, finish: 'calls' }, { said: [{ type: 'text', text: 'Went on without.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' }];
    const model: Model = { ask: async () => answers.shift() ?? { failure: 'other', message: 'the script ran out' } };
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    addSchedule(host.home, { project, task: 'Release it.', every: { kind: 'day', at: '09:00' }, budget: 5000 }, new Date(2026, 11, 16, 12));
    await host.tick(new Date(2026, 11, 17, 9, 1));
    const ran = notices.find((notice) => notice.notice === 'scheduled');
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const { lines } = readRecord(sessionFolder(host.home, ran?.notice === 'scheduled' ? ran.session! : ''));
    expect(lines.flatMap((line) => (line.kind === 'result' ? [[line.ok, line.text]] : []))).toEqual([[false, ASK_NO_ONE], [false, ASK_NO_ONE], [false, ASK_NO_ONE]]);
    expect(notices.some((notice) => notice.notice === 'question')).toBe(false);
    expect(lines.findLast((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'done' });
  });

  it('a face that opens a schedule\'s session while it runs: from then on its questions reach the person', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    let opened!: () => void;
    const faceOpened = new Promise<void>((done) => (opened = done));
    const answers: Answer[] = [{ said: [], calls: [{ tool: 'shell', args: { command: 'true', unconfined: true } }], cost: { in: 10, out: 1 }, finish: 'calls' }];
    const model: Model = {
      ask: async (_request, signal) => {
        await faceOpened;
        return answers.shift() ?? (await new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true })));
      },
    };
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    addSchedule(host.home, { project, task: 'Run the check.', every: { kind: 'day', at: '09:00' }, budget: 5000 }, new Date(2026, 11, 16, 12));
    await host.tick(new Date(2026, 11, 17, 9, 1));
    const ran = notices.find((notice) => notice.notice === 'scheduled');
    const id = ran?.notice === 'scheduled' ? ran.session! : '';
    await host.handle({ id: 2, kind: 'open', session: id });
    opened();
    await until(() => notices.some((notice) => notice.notice === 'question'));
    expect(notices.some((notice) => notice.notice === 'question')).toBe(true);
    await host.handle({ id: 3, kind: 'stop', session: id });
  });

  it('a schedule whose time is none (written by hand) never runs, and the others still do', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async () => ({ said: [], calls: [], cost: {}, finish: 'end' }) } }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    addSchedule(host.home, { project, task: 'bad', every: { kind: 'day', at: '9am' }, budget: 1000 }, new Date(2026, 11, 16, 12));
    const good = addSchedule(host.home, { project, task: 'good', every: { kind: 'day', at: '09:00' }, budget: 1000 }, new Date(2026, 11, 16, 12));
    await host.tick(new Date(2026, 11, 17, 9, 1));
    expect(notices.filter((notice) => notice.notice === 'scheduled')).toMatchObject([{ schedule: good.id }]);
  });

  it('more than twelve hours late (sccode was not running): not run, noted as missed, and the reason told', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async () => ({ failure: 'other', message: 'not to be asked' }) } }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const schedule = addSchedule(host.home, { project, task: 'Check the dependencies. Only look; change nothing.', every: { kind: 'day', at: '09:00' }, budget: 5000 }, new Date(2026, 11, 10, 12));
    await host.tick(new Date(2026, 11, 17, 21, 30));
    expect(notices.filter((notice) => notice.notice === 'scheduled')).toEqual([{ notice: 'scheduled', schedule: schedule.id, error: 'sccode was not running then', due: new Date(2026, 11, 17, 9).toISOString() }]);
    expect(readSchedules(host.home)).toMatchObject([{ id: schedule.id, missed: { at: new Date(2026, 11, 17, 9, 0).toISOString(), why: 'sccode was not running then' } }]);
    // The report says when it was noted too: how late it was then.
    expect(await host.handle({ id: 2, kind: 'report', since: new Date(2026, 11, 17, 9).toISOString() })).toMatchObject({ missed: [{ schedule: schedule.id, task: 'Check the dependencies', at: new Date(2026, 11, 17, 9).toISOString(), noted: new Date(2026, 11, 17, 21, 30).toISOString() }] });
  });

  it('a project that is gone: no run, and the reason told', async () => {
    const dir = root();
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async () => ({ failure: 'other', message: 'x' }) } }), scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    const schedule = addSchedule(host.home, { project: join(dir, 'gone'), task: 't', every: { kind: 'hour', minute: 0 }, budget: 1 }, new Date(2026, 11, 17, 8));
    await host.tick(new Date(2026, 11, 17, 10));
    expect(notices).toEqual([{ notice: 'scheduled', schedule: schedule.id, error: `the project ${join(dir, 'gone')} is not there`, due: new Date(2026, 11, 17, 10).toISOString() }]);
    // Kept with the time it did not run and why, for the person to see later; not tried again for that time.
    expect(readSchedules(host.home)).toMatchObject([{ id: schedule.id, missed: { at: new Date(2026, 11, 17, 10).toISOString(), why: `the project ${join(dir, 'gone')} is not there` } }]);
    await host.tick(new Date(2026, 11, 17, 10, 30));
    expect(notices).toHaveLength(1);
    // A one-time schedule whose project is gone stays too, rather than vanishing without a trace.
    const once = addSchedule(host.home, { project: join(dir, 'gone'), task: 'once', every: { kind: 'once', at: '2026-12-17T11:00' }, budget: 1 }, new Date(2026, 11, 17, 10, 40));
    await host.tick(new Date(2026, 11, 17, 11, 5));
    expect(readSchedules(host.home).find((entry) => entry.id === once.id)).toMatchObject({ missed: { why: `the project ${join(dir, 'gone')} is not there` } });
    // And the report of what happened while the person was away says so.
    const reported = await host.handle({ id: 1, kind: 'report', since: new Date(2026, 11, 17, 9).toISOString() });
    expect(reported).toMatchObject({ ok: true, missed: [{ schedule: schedule.id }, { schedule: once.id, task: 'once' }] });
  });

  it('a run that could not begin (no model set up): kept with why, a one-time schedule too, and not tried again for that time', async () => {
    const dir = root();
    const project = join(dir, 'project');
    mkdirSync(project);
    const notices: Notice[] = [];
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async () => ({ failure: 'other', message: 'x' }) } }), scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    const daily = addSchedule(host.home, { project, task: 'daily', every: { kind: 'day', at: '11:00' }, budget: 1 }, new Date(2026, 11, 17, 10));
    const once = addSchedule(host.home, { project, task: 'once', every: { kind: 'once', at: '2026-12-17T11:00' }, budget: 1 }, new Date(2026, 11, 17, 10));
    await host.tick(new Date(2026, 11, 17, 11, 5));
    await host.tick(new Date(2026, 11, 17, 11, 6));
    const why = expect.stringContaining('say which model services to use') as unknown;
    expect(notices.filter((notice) => notice.notice === 'scheduled')).toEqual([{ notice: 'scheduled', schedule: daily.id, error: why }, { notice: 'scheduled', schedule: once.id, error: why }]);
    expect(readSchedules(host.home)).toMatchObject([{ id: daily.id, missed: { why } }, { id: once.id, missed: { why } }]);
    expect(await host.handle({ id: 1, kind: 'report', since: new Date(2026, 11, 17, 9).toISOString() })).toMatchObject({ ok: true, missed: [{ schedule: daily.id, times: 1 }, { schedule: once.id, times: 1 }] });
  });
});
