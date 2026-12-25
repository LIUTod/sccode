/** What holds for the scheduled tasks together: all paused at once and going on; a day's limit on what their runs spend. */

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { addSchedule, readRecord, readRuns, readSchedules, sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import type { Notice, Response } from './protocol.ts';
import { posixShell, until as came } from './testing.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const until = async (done: () => boolean): Promise<void> => expect(await came(done)).toBe(true);

/** A host on the clock of the test; each question costs what `cost` says, and is answered with what is next in the script. */
async function setup(script: Answer[] = [], cost = 100) {
  const dir = mkdtempSync(join(tmpdir(), 'sccode-together-'));
  made.push(dir);
  const project = join(dir, 'project');
  mkdirSync(project);
  const clock = { now: new Date('2026-12-17T08:00:00Z') };
  let asked = 0;
  const model: Model = { ask: async () => ((asked += 1), { ...(script.shift() ?? { said: [{ type: 'text', text: 'Done.' }], calls: [], finish: 'end' }), cost: { in: cost } }) };
  const notices: Notice[] = [];
  const open = (): Host => {
    const host = openHost({ home: join(dir, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', now: () => clock.now, scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    return host;
  };
  const host = open();
  await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
  const add = (task: string, at: string, budget = 5000) => addSchedule(host.home, { project, task, every: { kind: 'day', at }, budget, timeZone: 'UTC' }, new Date('2026-12-16T12:00:00Z'));
  const tick = async (at: string): Promise<void> => {
    clock.now = new Date(`2026-12-${at}:00Z`);
    const before = ended();
    const runs = notices.filter((notice) => notice.notice === 'scheduled' && notice.session !== undefined).length;
    await host.tick(clock.now);
    const begun = notices.filter((notice) => notice.notice === 'scheduled' && notice.session !== undefined).length - runs;
    await until(() => ended() === before + begun);
  };
  const ended = (): number => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
  const together = async (change: { paused?: boolean; cap?: number | null } = {}) => {
    const answer = (await host.handle({ id: 9, kind: 'all-schedules', ...change })) as Response;
    return 'together' in answer ? answer.together : answer;
  };
  const scheduled = () => notices.flatMap((notice) => (notice.notice === 'scheduled' ? [notice] : []));
  const next = async () => ((await host.handle({ id: 8, kind: 'schedules' })) as Extract<Response, { schedules: unknown }>).schedules.map((one) => one.next);
  const runs = async (schedule: string) => ((await host.handle({ id: 7, kind: 'schedule-runs', schedule })) as Extract<Response, { runs: unknown }>).runs;
  return { dir, project, host, open, clock, notices, add, tick, ended, together, scheduled, next, runs, asked: () => asked };
}
const step: Answer = { said: [], calls: [{ tool: 'read', args: { path: 'none.md' } }], cost: {}, finish: 'calls' };

describe('all schedules paused at once', () => {
  it('nothing runs, nothing is noted; by hand it still does; going on, only what comes after that is due', async () => {
    const { host, add, tick, ended, together, scheduled, next } = await setup();
    const nightly = add('Run the tests.', '09:00');
    const own = add('Set aside on its own.', '09:00');
    await host.handle({ id: 2, kind: 'save-schedule', schedule: own.id, set: { paused: true } });
    expect(await next()).toEqual(['2026-12-17T09:00:00.000Z', undefined]);

    expect(await together({ paused: true })).toEqual({ paused: '2026-12-17T08:00:00.000Z', spent: 0 });
    expect(await next()).toEqual([undefined, undefined]);
    await tick('17T09:01');
    expect(scheduled()).toEqual([]);
    expect(readRuns(host.home)).toEqual([]);

    const ran = await host.handle({ id: 3, kind: 'run-schedule', schedule: nightly.id });
    expect(ran).toMatchObject({ ok: true, ran: expect.any(String) as unknown });
    // Ended before the clock goes on: `tick` counts the turns that end while it runs.
    await until(() => ended() === 1);

    await tick('17T10:00');
    expect(await together({ paused: false })).toEqual({ spent: 0 });
    // The nine o'clock that passed meanwhile is not made up; one that was set aside on its own still is.
    await tick('17T10:01');
    expect(scheduled()).toHaveLength(1);
    expect(await next()).toEqual(['2026-12-18T09:00:00.000Z', undefined]);
    await tick('18T09:01');
    expect(scheduled().at(-1)).toMatchObject({ schedule: nightly.id, session: expect.any(String) as unknown });
    expect(scheduled()).toHaveLength(2);
  });

  it('a one-time task whose time passed meanwhile is said, not dropped', async () => {
    const { host, project, together, tick, scheduled } = await setup();
    const once = addSchedule(host.home, { project, task: 'Tag the release.', every: { kind: 'once', at: '2026-12-17T09:00' }, budget: 1000, timeZone: 'UTC' }, new Date('2026-12-16T12:00:00Z'));
    await together({ paused: true });
    await tick('17T10:00');
    await together({ paused: false });
    expect(scheduled()).toEqual([{ notice: 'scheduled', schedule: once.id, error: 'all schedules were paused then' }]);
    expect(readSchedules(host.home)).toMatchObject([{ id: once.id, missed: { at: '2026-12-17T09:00:00.000Z', why: 'all schedules were paused then' } }]);
    expect(readRuns(host.home)).toMatchObject([{ schedule: once.id, why: 'all schedules were paused then' }]);
    await tick('17T10:01');
    expect(scheduled()).toHaveLength(1);
  });

  it('a run cut off by a restart is not carried on while they are paused', async () => {
    const { host, open, add, tick, together, scheduled, clock } = await setup();
    add('Run the tests.', '09:00');
    await tick('17T09:01');
    const id = scheduled()[0]!.session!;
    await until(() => !existsSync(sessionFolder(host.home, id).lock));
    // As sccode leaves it when it stops in the middle: the turn has no end.
    const { records } = sessionFolder(host.home, id);
    writeFileSync(records, `${readRecord(sessionFolder(host.home, id)).lines.filter((line) => line.kind !== 'turn-end' && line.kind !== 'snapshot').map(({ line: _line, ...rest }) => JSON.stringify(rest)).join('\n')}\n`);
    await together({ paused: true });
    await host.close();
    const again = open();
    expect(again.carryOn(clock.now)).toEqual([]);
    await again.handle({ id: 1, kind: 'all-schedules', paused: false });
    expect(again.carryOn(clock.now)).toEqual([id]);
  });
});

describe('a day’s limit on what the runs spend', () => {
  it('reached in a run: it ends there and says why; what comes due later that day is not begun; the next day begins anew', async () => {
    const { host, add, tick, together, scheduled, runs, asked } = await setup([step, step, step]);
    const first = add('Check the links.', '09:00');
    const second = add('Check the spelling.', '10:00');
    expect(await together({ cap: 200 })).toEqual({ cap: 200, spent: 0 });
    await tick('17T09:01');
    // Two questions of a hundred each; the third is not asked.
    expect(asked()).toBe(2);
    expect(await together()).toEqual({ cap: 200, spent: 200 });
    const { lines } = readRecord(sessionFolder(host.home, scheduled()[0]!.session!));
    expect(lines.filter((line) => line.kind === 'said' && line.who === 'app').at(-1)).toMatchObject({ text: 'The daily limit for scheduled tasks (200 tokens, set by the person) is spent; this run ends here.' });
    expect(lines.find((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'budget' });
    expect(await runs(first.id)).toMatchObject([{ state: 'budget', capped: true, tokens: 200 }]);

    await tick('17T10:01');
    const why = 'the daily limit for scheduled tasks (200 tokens) is spent';
    expect(scheduled().at(-1)).toEqual({ notice: 'scheduled', schedule: second.id, error: why, due: '2026-12-17T10:00:00.000Z' });
    expect(readSchedules(host.home).find((one) => one.id === second.id)).toMatchObject({ missed: { at: '2026-12-17T10:00:00.000Z', why } });
    expect(await runs(second.id)).toMatchObject([{ why }]);
    expect(asked()).toBe(2);

    await tick('18T10:01');
    expect(scheduled().slice(-2).every((notice) => notice.session !== undefined)).toBe(true);
    // Said of the day it is, in the person's zone.
    expect((await together()) as object).toMatchObject({ cap: 200 });
  });

  it('a run by hand is the person’s: neither held back by it nor counted', async () => {
    const { host, add, together, tick, asked, notices } = await setup();
    const one = add('Check the links.', '09:00');
    await together({ cap: 100 });
    await tick('17T09:01');
    expect(await together()).toEqual({ cap: 100, spent: 100 });
    await host.handle({ id: 3, kind: 'run-schedule', schedule: one.id });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    expect(asked()).toBe(2);
    expect(await together()).toEqual({ cap: 100, spent: 100 });
  });

  it('its members’ work counts; what the person does in that session later does not, and is not held back', async () => {
    const member: Answer = { said: [], calls: [{ tool: 'member', args: { task: 'Check one page.' } }], cost: {}, finish: 'calls' };
    const { host, add, together, tick, scheduled, notices, clock } = await setup([member]);
    add('Check the links.', '09:00');
    await tick('17T09:01');
    // The lead twice, its member once.
    expect(await together({ cap: 300 })).toEqual({ cap: 300, spent: 300 });
    const id = scheduled()[0]!.session!;
    await until(() => !existsSync(sessionFolder(host.home, id).lock));
    clock.now = new Date('2026-12-17T09:30:00Z');
    const before = notices.length;
    await host.handle({ id: 3, kind: 'open', session: id });
    await host.handle({ id: 4, kind: 'send', session: id, text: 'And the footer?' });
    await until(() => notices.slice(before).some((notice) => notice.notice === 'turn' && notice.session === id && !notice.running));
    expect(readRecord(sessionFolder(host.home, id)).lines.findLast((line) => line.kind === 'turn-end')).toMatchObject({ reason: 'done' });
    expect(await together()).toEqual({ cap: 300, spent: 300 });
    // Raised or taken away, it holds at once.
    expect(await together({ cap: null })).toEqual({ spent: 300 });
  });

  it('gone on with by the person in the session still open from the run: theirs, not held back', async () => {
    const { host, add, together, clock, scheduled, notices } = await setup();
    add('Check the links.', '09:00');
    await together({ cap: 100 });
    clock.now = new Date('2026-12-17T09:01:00Z');
    await host.tick(clock.now);
    const id = scheduled()[0]!.session!;
    // Looked at while it runs: it stays open when the run is done.
    await host.handle({ id: 3, kind: 'open', session: id });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(await together()).toEqual({ cap: 100, spent: 100 });
    clock.now = new Date('2026-12-17T09:30:00Z');
    await host.handle({ id: 4, kind: 'send', session: id, text: 'And the footer?' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    expect(readRecord(sessionFolder(host.home, id)).lines.findLast((line) => line.kind === 'turn-end')).toMatchObject({ n: 2, reason: 'done' });
    expect(await together()).toEqual({ cap: 100, spent: 100 });
  });

  it('a limit that is none is refused; settings that cannot be read: nothing runs, and why is said', async () => {
    const { host, add, together, tick, scheduled, next } = await setup();
    expect(await together({ cap: 0 })).toMatchObject({ ok: false, error: 'the daily limit is a whole number of tokens above zero' });
    expect(await together({ cap: 1.5 })).toMatchObject({ ok: false });
    const one = add('Check the links.', '09:00');
    writeFileSync(join(host.home.root, 'settings.json'), '{ "schedules": { "cap": "much" } }');
    expect(await together()).toMatchObject({ problem: expect.stringContaining('settings.json: schedules needs') as unknown });
    expect(await next()).toEqual([undefined]);
    await tick('17T09:01');
    expect(scheduled()).toMatchObject([{ schedule: one.id, error: expect.stringContaining('settings.json') as unknown }]);
  });
});
