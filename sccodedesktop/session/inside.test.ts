/** Library calls and the command they run inside: its clock while the person is asked, and its life in the background. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';

import { check, rebuild, type Line } from '@sccode/home/format';
import { openHome, readSchedules } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { APP_SEED, ENDED_INSIDE, openSession, type Session, type SessionSetup } from './session.ts';
import { LONG_MS, posixShell, until } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const shell = (args: Record<string, unknown>): Answer => said('', [{ tool: 'shell', args }]);

function setup(steps: ((request: Request) => Answer | Promise<Answer>)[], more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-inside-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  const requests: Request[] = [];
  const model: Model = {
    async ask(request) {
      requests.push(request);
      const next = steps.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next(request);
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', ...more });
  open.push(session);
  return { session, requests, project, home };
}

const resultsOf = (lines: readonly Line[], call: string) => lines.flatMap((line) => (line.kind === 'result' && line.call === call ? [line] : []));
const turnEnd = (lines: readonly Line[], n: number): number => lines.find((line) => line.kind === 'turn-end' && line.n === n)!.line;
const job = (session: Session, name = 'c1.1'): string => readFileSync(join(session.folder.files, 'jobs', `${name}.txt`), 'utf8');
const after = (ms: number): Promise<void> => new Promise((done) => setTimeout(done, ms));
/** Nothing broken in the record, and the conversation rebuilt from it without a word on what is missing. */
const sound = (session: Session): void => {
  expect(check(session.lines()).broken).toEqual([]);
  expect(rebuild({ lines: session.lines(), torn: false, unknown: [], broken: [] }).problems).toEqual([]);
};

const ADD = `sccode call schedule.add '{"task":"tidy","every":{"kind":"day","at":"09:00"}}'`;
const FETCH = `sccode call web.fetch '{"url":"https://x.example/"}'`;

/** The page a call is reading comes when the test says so; a stop ends the wait for it. */
let page: { asked: number; give: () => void };
const realFetch = globalThis.fetch;
beforeEach(() => {
  let give!: () => void;
  const given = new Promise<void>((done) => (give = done));
  page = { asked: 0, give };
  globalThis.fetch = (async (_url: unknown, how?: { signal?: AbortSignal }) => {
    page.asked += 1;
    await Promise.race([given, new Promise((_done, fail) => how?.signal?.addEventListener('abort', () => fail(new Error('aborted')), { once: true }))]);
    return new Response('the page came', { headers: { 'content-type': 'text/plain' } });
  }) as typeof fetch;
});
afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('while a question of a call stands before the person', { timeout: atLeast(2 * LONG_MS) }, () => {
  const slowYes = { ask: () => after(2500).then(() => true) };

  it('the clock of the command it runs inside stands still, whoever set the time', async () => {
    const { session, home } = setup([() => shell({ command: ADD }), () => shell({ command: `${ADD}; echo after`, timeout: 2 }), () => said('Added.')], { ...slowYes, defaultTimeout: 2 });
    await session.send('schedule two');
    expect(resultsOf(session.lines(), 'c1.1')).toMatchObject([{ ok: true, text: expect.not.stringContaining('still running') as unknown }]);
    expect(resultsOf(session.lines(), 'c1.2')).toMatchObject([{ ok: true, text: expect.stringMatching(/after$/) as unknown }]);
    expect(resultsOf(session.lines(), 'c1.1.1')).toMatchObject([{ ok: true }]);
    expect(readSchedules(home)).toHaveLength(2);
    sound(session);
  });

  it('and goes on from where it stood once they have answered', async () => {
    const { session } = setup([() => shell({ command: `${ADD}; sleep 30`, timeout: 2 }), () => said('Stopped.')], slowYes);
    await session.send('schedule one');
    expect(resultsOf(session.lines(), 'c1.1')).toMatchObject([{ ok: false, text: expect.stringContaining('(stopped after 2 s: it ran past its time)') as unknown }]);
    expect(resultsOf(session.lines(), 'c1.1.1')).toMatchObject([{ ok: true }]);
  });

  it('in Python as in the shell', async () => {
    const code = `r = sccode.call('schedule.add', {'task': 'tidy', 'every': {'kind': 'day', 'at': '09:00'}})\nr['ok']`;
    const { session } = setup([() => said('', [{ tool: 'python', args: { code, timeout: 2 } }]), () => said('Added.')], slowYes);
    await session.send('schedule one');
    expect(resultsOf(session.lines(), 'c1.1')).toMatchObject([{ ok: true, text: 'True' }]);
  });
});

describe('a library call inside a command that goes on in the background', { timeout: atLeast(2 * LONG_MS) }, () => {
  it('goes on with it past the call\'s result and the turn\'s end; what it comes to is in its output, and the model is told of the end', async () => {
    const { session, requests } = setup([() => shell({ command: FETCH }), () => said('It goes on.'), () => said('Read.')], { defaultTimeout: 2 });
    await session.send('read it');
    expect(resultsOf(session.lines(), 'c1.1')).toMatchObject([{ ok: true, text: expect.stringContaining('it goes on in the background as job c1.1') as unknown }]);
    expect(resultsOf(session.lines(), 'c1.1.1')).toEqual([]);
    expect(check(session.lines())).toEqual({ broken: [], unfinished: false });
    page.give();
    await until(() => session.jobs() === 0);
    expect(job(session)).toContain('the page came');
    expect(resultsOf(session.lines(), 'c1.1.1')).toMatchObject([{ ok: true, text: expect.stringContaining('the page came') as unknown }]);
    expect(resultsOf(session.lines(), 'c1.1.1')[0]!.line).toBeGreaterThan(turnEnd(session.lines(), 1));
    sound(session);
    await session.send('and?');
    // Before the first turn's own messages stands nothing new, and the calls inside a command stay out of them.
    expect(requests[2]!.messages.slice(0, requests[1]!.messages.length)).toEqual(requests[1]!.messages);
    expect(JSON.stringify(requests[2]!.messages)).toContain('Background job c1.1 ended with exit code 0');
    expect(JSON.stringify(requests[2]!.messages)).not.toContain('c1.1.1');
    sound(session);
  });

  it('started in the background: calls begun after the call\'s result, in this turn, between turns and in the next', async () => {
    const calls = `for n in 1 2 3; do while [ ! -e go$n ]; do sleep 0.05; done; ${FETCH}; done`;
    const { session, project } = setup([() => shell({ command: calls, background: true }), () => {
      writeFileSync(join(project, 'go1'), '');
      return until(() => resultsOf(session.lines(), 'c1.1.1').length > 0).then(() => said('Begun.'));
    }, () => {
      writeFileSync(join(project, 'go3'), '');
      return until(() => session.jobs() === 0).then(() => said('Ended.'));
    }, () => said('Told.')]);
    page.give();
    await session.send('watch it');
    writeFileSync(join(project, 'go2'), '');
    await until(() => resultsOf(session.lines(), 'c1.1.2').length > 0);
    await session.send('and now?');
    for (const call of ['c1.1.1', 'c1.1.2', 'c1.1.3']) expect(resultsOf(session.lines(), call)).toMatchObject([{ ok: true }]);
    expect(job(session).match(/the page came/g)).toHaveLength(3);
    sound(session);
  });

  it('ends with the job, its result written', async () => {
    const { session } = setup([() => shell({ command: `${FETCH} & while [ ! -e seen ]; do sleep 0.05; done; kill $!`, background: true }), () => said('Begun.')]);
    await session.send('watch it');
    await until(() => page.asked === 1);
    expect(session.stopJob('c1.1')).toBe(true);
    await until(() => session.jobs() === 0);
    expect(resultsOf(session.lines(), 'c1.1.1')).toMatchObject([{ ok: false, text: ENDED_INSIDE }]);
    sound(session);
  });

  it('is ended by a stop, though the job goes on', async () => {
    const { session, project } = setup([() => shell({ command: `${FETCH}; touch over; while [ ! -e go ]; do sleep 0.05; done`, background: true }), () => said('Begun.'), () => shell({ command: 'sleep 30' })]);
    await session.send('watch it');
    await until(() => page.asked === 1);
    const second = session.send('something else');
    await until(() => session.lines().some((line) => line.kind === 'gate' && line.call === 'c2.1'));
    expect(resultsOf(session.lines(), 'c1.1.1')).toEqual([]);
    session.stop();
    await second;
    await until(() => existsSync(join(project, 'over')));
    expect(resultsOf(session.lines(), 'c1.1.1')).toMatchObject([{ ok: false }]);
    expect(session.jobs()).toBe(1);
    writeFileSync(join(project, 'go'), '');
    sound(session);
  });

  it('is ended by an undo, and none begins from a turn that was undone', async () => {
    const { session, project } = setup([() => shell({ command: `${FETCH}; ${FETCH} > late 2>&1; touch over; sleep 30`, background: true }), () => said('Begun.')]);
    await session.send('watch it');
    await until(() => page.asked === 1);
    await session.undo(0);
    const lines = session.lines();
    expect(resultsOf(lines, 'c1.1.1')).toMatchObject([{ ok: false }]);
    expect(resultsOf(lines, 'c1.1.1')[0]!.line).toBeLessThan(lines.find((line) => line.kind === 'undo')!.line);
    await until(() => existsSync(join(project, 'over')));
    expect(readFileSync(join(project, 'late'), 'utf8')).toBe('sccode: the call c1.1 is not running\n');
    expect(session.lines().some((line) => line.kind === 'call' && line.id === 'c1.1.2')).toBe(false);
    sound(session);
  });

  it('is ended as the session closes, before the record does', async () => {
    const { session } = setup([() => shell({ command: FETCH, background: true }), () => said('Begun.')]);
    await session.send('watch it');
    await until(() => page.asked === 1);
    await session.close();
    expect(resultsOf(session.lines(), 'c1.1.1')).toMatchObject([{ ok: false }]);
    sound(session);
  });
});
