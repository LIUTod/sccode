/** Background jobs: started by the model or moved there past the default time; their end is news for the model. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, type Line } from '@sccode/home/format';
import { openHome, openHistory, type History } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model, Request } from '@sccode/kernel';

import { openLater } from './later.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { LONG_MS, posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const shell = (args: Record<string, unknown>): Answer => said('', [{ tool: 'shell', args }]);

function setup(steps: ((request: Request) => Answer)[], more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-jobs-'));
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
  return { session, requests, project };
}

const until = async (check: () => boolean, ms = LONG_MS): Promise<void> => {
  const end = Date.now() + ms;
  while (!check()) {
    if (Date.now() > end) throw new Error('waited too long');
    await new Promise((wait) => setTimeout(wait, 20));
  }
};
const appSaid = (lines: readonly Line[]): string[] => lines.flatMap((line) => (line.kind === 'said' && line.who === 'app' && line.text !== undefined ? [line.text] : []));
const resultOf = (lines: readonly Line[], call: string): string => {
  const found = lines.find((line) => line.kind === 'result' && line.call === call);
  return found?.kind === 'result' ? (found.text ?? '') : '';
};

describe('background jobs', () => {
  it('started in the background: the call comes back in a moment; its end is news before the next question', async () => {
    // It ends when the test says so, after the turn that started it: no race with that turn.
    const { session, requests, project } = setup([() => shell({ command: 'set -e\nwhile [ ! -e go ]; do sleep 0.05; done; echo built', background: true }), () => said('It runs; I will look later.'), () => said('The build is done.')]);
    await session.send('Build it in the background.');
    writeFileSync(join(project, 'go'), '');
    expect(resultOf(session.lines(), 'c1.1')).toMatch(/^Running in the background as job c1\.1\. What it prints goes to .*jobs[\\/]c1\.1\.txt; you are told when it ends, in this turn or with the next one: none begins for it; jobs\.wait \{"id":"c1\.1"\} waits for it\.$/);
    await until(() => readFileSync(join(session.folder.files, 'jobs', 'c1.1.txt'), 'utf8').includes('built'));
    // Its shell ends after what it prints, on a busy computer a while after; then a moment for a turn that should not begin.
    await until(() => session.jobList()[0]?.ended !== undefined);
    await new Promise((wait) => setTimeout(wait, 200));
    // Not asked to wake the model: no turn of its own; the news waits for the next question.
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(1);
    await session.send('How did it go?');
    const news = appSaid(session.lines());
    expect(news).toHaveLength(1);
    expect(news[0]).toMatch(/^Background job c1\.1 ended with exit code 0 after \d+ s: while \[ ! -e go \]; do sleep 0\.05; done; echo built\nIts output \(6 bytes\) is in .*c1\.1\.txt\.\nIt ended with:\nbuilt$/);
    expect(JSON.stringify(requests.at(-1)!.messages)).toContain('Background job c1.1 ended');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('what it printed in its first moment comes back with the call; one that ended by then is told of right after', async () => {
    const { session } = setup([
      () => shell({ command: 'echo listening on 4173; while [ ! -e never ]; do sleep 0.05; done', background: true }),
      () => shell({ command: 'echo port taken >&2; exit 3', background: true }),
      () => said('One runs, one did not start.'),
      () => said('That one did not start.'),
    ]);
    await session.send('Start both.');
    expect(resultOf(session.lines(), 'c1.1')).toMatch(/^Running in the background as job c1\.1\. What it prints goes to .*c1\.1\.txt; you are told when it ends, in this turn or with the next one: none begins for it; jobs\.wait \{"id":"c1\.1"\} waits for it\.\nSo far it printed:\nlistening on 4173$/);
    // On a slow computer what it printed is here a while before its end is, which may then come after the turn: it is told with what is said next.
    expect(resultOf(session.lines(), 'c1.2')).toMatch(/^Running in the background as job c1\.2\. What it prints goes to .*c1\.2\.txt; (it has ended since, as told next\.|you are told when it ends, in this turn or with the next one: none begins for it; jobs\.wait \{"id":"c1\.2"\} waits for it\.\nSo far it printed:\nport taken)$/);
    await until(() => session.jobList().some((job) => job.id === 'c1.2' && job.ended !== undefined));
    if (appSaid(session.lines()).length === 0) await session.send('And the second?');
    expect(appSaid(session.lines())[0]).toMatch(/^Background job c1\.2 ended with exit code 3 after \d+ s: .*\nIts output .*\nIt ended with:\nport taken$/);
  });

  it('asked to wake: when it ends and no turn runs, a turn of the program\'s begins to tell the model', async () => {
    const { session, requests, project } = setup([() => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done; echo ready', background: true, wake: true }), () => said('Waiting for it.'), () => said('It is ready.')]);
    await session.send('Start it and tell me when it is ready.');
    writeFileSync(join(project, 'go'), '');
    await until(() => session.lines().filter((line) => line.kind === 'turn-end').length >= 2);
    const second = session.lines().filter((line) => line.kind === 'turn-start')[1];
    expect(second).toMatchObject({ by: 'app' });
    expect(requests).toHaveLength(3);
    expect(appSaid(session.lines())[0]).toMatch(/^Background job c1\.1 ended with exit code 0/);
  });

  it('what the model says it does once a command it waits for has ended is no step left undone: the turn ends, and the command begins the next', async () => {
    const wait = (wake: boolean) => () => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done; echo ready', background: true, ...(wake ? { wake } : {}) });
    const { session, requests, project } = setup([wait(true), () => said("The build runs. I'll check what it printed."), () => said('All is well.')]);
    await session.send('Build it, then check it.');
    expect(requests).toHaveLength(2);
    expect(session.lines().find((line) => line.kind === 'turn-end')).not.toHaveProperty('left');
    writeFileSync(join(project, 'go'), '');
    await until(() => session.lines().filter((line) => line.kind === 'turn-end').length >= 2);
    expect(session.lines().filter((line) => line.kind === 'turn-start')[1]).toMatchObject({ by: 'app' });
    // One it did not ask to be woken by may never end: the step is asked for.
    const other = setup([wait(false), () => said("The server runs. I'll open the page."), () => said('It is open.')]);
    await other.session.send('Start it and look at the page.');
    expect(other.requests).toHaveLength(3);
    writeFileSync(join(other.project, 'go'), '');
  });

  it('asked to wake, and ended while the turn was being closed: told of right after it, not when the person next speaks', async () => {
    // What follows a turn takes a while (what grew in the home is kept): here, until the job has ended.
    let project = '';
    let ended!: () => void;
    const over = new Promise<void>((resolve) => (ended = resolve));
    const spare = mkdtempSync(join(tmpdir(), 'sccode-jobs-'));
    made.push(spare);
    const history: History = {
      ...openHistory(openHome(join(spare, '.sccode'), APP_SEED)),
      async keep(message) {
        if (!message.startsWith('changes found after turn 1 ')) return undefined;
        writeFileSync(join(project, 'go'), '');
        await over;
        return undefined;
      },
    };
    const opened = setup([() => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done; echo ready', background: true, wake: true }), () => said('Waiting for it.'), () => said('It is ready.')], { history });
    project = opened.project;
    const { session } = opened;
    session.on((event) => {
      if (event.kind === 'job' && event.job.ended !== undefined) ended();
    });
    await session.send('Start it and tell me when it is ready.');
    await until(() => session.lines().filter((line) => line.kind === 'turn-end').length >= 2);
    expect(session.lines().filter((line) => line.kind === 'turn-start')[1]).toMatchObject({ by: 'app' });
    expect(appSaid(session.lines())).toEqual([expect.stringMatching(/^Background job c1\.1 ended with exit code 0/)]);
  });

  it('moved there by its time, the model waiting for it: its end begins a turn, and the work goes on', async () => {
    const { session, requests, project } = setup([() => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done; echo passed' }), () => said('The tests still run.'), () => said('They passed.')], { defaultTimeout: 0.3 });
    await session.send('Run the tests, then tell me.');
    expect(resultOf(session.lines(), 'c1.1')).toContain('it goes on in the background as job c1.1');
    writeFileSync(join(project, 'go'), '');
    await until(() => session.lines().filter((line) => line.kind === 'turn-end').length >= 2);
    expect(session.lines().filter((line) => line.kind === 'turn-start')[1]).toMatchObject({ by: 'app' });
    expect(JSON.stringify(requests.at(-1)!.messages)).toContain('It ended with:\\npassed');
  });

  const SERVES = 'echo up; while [ ! -e go ]; do sleep 0.05; done';
  it.each([
    ['stopped it', (session: Session) => void session.stopJob('c1.1')],
    ['set read-only', (session: Session) => session.setMode('read-only')],
  ])('ended by the person (%s), it begins none: the model is told with what they say next', async (_how, ends) => {
    const { session, requests } = setup([() => shell({ command: SERVES }), () => said('The server runs.'), () => said('It is off.')], { defaultTimeout: 0.3 });
    await session.send('Start the server.');
    ends(session);
    await until(() => session.jobList()[0]?.ended !== undefined);
    await new Promise((wait) => setTimeout(wait, 200));
    expect([requests.length, session.running]).toEqual([2, false]);
    await session.send('And now?');
    expect(appSaid(session.lines()).filter((text) => text.startsWith('Background job'))).toEqual([expect.stringMatching(/^Background job c1\.1 .*(?:by the person|the person set read-only)/)]);
  });

  it.each([
    ['went there by its time and may never end: it is over', { command: SERVES }, undefined],
    ['is waited for, as the model asked: it goes on', { command: SERVES, background: true, wake: true }, true],
  ])('a turn that leaves a command at work which %s', async (_what, args, goesOn) => {
    const { session, project } = setup([() => shell(args), () => said('The server runs.'), () => said('It has ended.')], { defaultTimeout: 0.3 });
    const ends: unknown[] = [];
    session.on((event) => void (event.kind === 'turn' && !event.running && ends.push(event.goesOn)));
    await session.send('Start it.');
    expect(ends).toEqual([goesOn]);
    writeFileSync(join(project, 'go'), '');
    await until(() => ends.length >= 2);
    expect(ends[1]).toBeUndefined();
  });

  it('of a turn the person stopped, its end begins none', async () => {
    let stop = (): void => undefined;
    const { session, project } = setup([
      () => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done; echo passed' }),
      () => (stop(), said('Never seen.')),
    ], { defaultTimeout: 0.3 });
    stop = () => session.stop();
    expect(await session.send('Run the tests.')).toMatchObject({ reason: 'stopped' });
    writeFileSync(join(project, 'go'), '');
    await until(() => session.jobList()[0]?.ended !== undefined);
    await new Promise((wait) => setTimeout(wait, 200));
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(1);
  });

  it('what is said while it works outlives sccode ending there: opened again, the words wait', async () => {
    const { session, project } = setup([() => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done' }), () => said('With tabs.')]);
    const turn = session.send('Format it.');
    await until(() => session.lines().some((line) => line.kind === 'gate'));
    void session.send('Use tabs, not spaces.');
    // As a crash leaves the session's folder.
    const left = JSON.parse(readFileSync(join(session.folder.dir, 'later.json'), 'utf8')) as { text: string }[];
    expect(left.map(({ text }) => text)).toEqual(['Use tabs, not spaces.']);
    // What a session opened on that file has: waiting, with a number of its own.
    const copy = join(session.folder.dir, 'as-left.json');
    writeFileSync(copy, JSON.stringify(left));
    const reopened = openLater(copy, () => undefined);
    expect(reopened.list()).toEqual([{ n: 1, text: 'Use tabs, not spaces.' }]);
    // Said, and the same words once more: the record of the first leaves the second.
    reopened.take(1, true);
    reopened.saying('Use tabs, not spaces.', '2026-12-18T08:00:00.000Z');
    reopened.saying('Use tabs, not spaces.', '2026-12-18T08:00:01.000Z');
    reopened.said('Use tabs, not spaces.');
    expect(JSON.parse(readFileSync(copy, 'utf8'))).toHaveLength(1);
    reopened.said('Use tabs, not spaces.');
    expect(existsSync(copy)).toBe(false);
    writeFileSync(join(project, 'go'), '');
    await turn;
    expect(existsSync(join(session.folder.dir, 'later.json'))).toBe(false);
    expect(session.later()).toEqual([]);
  });

  it('a time in milliseconds is refused, not taken for hours', async () => {
    const { session } = setup([() => shell({ command: 'sleep 60', timeout: 120_000 }), () => said('In seconds, then.')]);
    await session.send('Wait.');
    expect(resultOf(session.lines(), 'c1.1')).toBe('Not run: timeout is in seconds, 3600 at most.');
  });

  it('begun in a turn that was undone: its end begins no turn and is not told; gone back to that turn, it is', async () => {
    const { session, requests, project } = setup([
      () => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done; echo ready', background: true, wake: true }),
      () => said('Waiting for it.'),
      () => said('Hello.'),
      () => said('It is ready.'),
    ]);
    await session.send('Start it and tell me when it is ready.');
    await session.undo(0);
    writeFileSync(join(project, 'go'), '');
    await until(() => session.jobList()[0]?.ended !== undefined);
    await new Promise((wait) => setTimeout(wait, 100));
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(1);
    await session.send('Something else.');
    expect(JSON.stringify(requests.at(-1)!.messages)).not.toContain('Background job');
    await session.undo(1);
    await session.send('And that?');
    expect(appSaid(session.lines())).toEqual([expect.stringMatching(/^Background job c1\.1 ended with exit code 0/)]);
  });

  it('no timeout of the model\'s own: past the default it is not stopped but goes on as a job; a timeout it gave still stops it', async () => {
    const { session } = setup([() => shell({ command: 'echo first; sleep 1.5; echo second' }), () => shell({ command: 'sleep 3', timeout: 1 }), () => said('Done.')], { defaultTimeout: 0.5 });
    await session.send('Run both.');
    const moved = resultOf(session.lines(), 'c1.1');
    expect(moved).toMatch(/^first\n\(still running after 0\.5 s: it goes on in the background as job c1\.1; its whole output is in .*c1\.1\.txt, and you are told when it ends, by a turn of its own if none runs then; jobs\.wait \{"id":"c1\.1"\} waits for it\)$/);
    expect(session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1')).toMatchObject({ ok: true });
    expect(resultOf(session.lines(), 'c1.2')).toContain('(stopped after 1 s: it ran past its time)');
    // Its file holds all of it: what came before it was moved too.
    await until(() => readFileSync(join(session.folder.files, 'jobs', 'c1.1.txt'), 'utf8') === 'first\nsecond\n');
  });

  it('read-only ends running jobs, and the model is told why; jobs.stop from code ends one', async () => {
    const { session } = setup([
      () => shell({ command: 'echo on; sleep 30', background: true }),
      () => shell({ command: 'echo on; sleep 30', background: true }),
      () => shell({ command: `sccode call jobs.stop '{"id":"c1.1"}' && sccode call jobs.list` }),
      () => said('Left one running.'),
      () => said('Noted.'),
    ]);
    await session.send('Start two, stop one.');
    expect(resultOf(session.lines(), 'c1.3')).toMatch(/^Job c1\.1 is stopped\.\nc1\.1 · stopped \(by you\)/);
    session.setMode('read-only');
    await until(() => session.jobList().filter((job) => job.ended !== undefined).length === 2);
    await session.send('Anything to know?');
    const news = appSaid(session.lines());
    expect(news.some((text) => text.startsWith('Background job c1.1 was stopped (by you)'))).toBe(true);
    expect(news.some((text) => text.startsWith('Background job c1.2 was stopped (the person set read-only)'))).toBe(true);
  });

  it('one the model stops has ended when the call comes back: its end begins no turn, and what it printed is not told', async () => {
    const { session, requests } = setup([
      () => shell({ command: 'echo a long way; sleep 30', background: true, wake: true }),
      () => shell({ command: `sccode call jobs.stop '{"id":"c1.1"}'` }),
      () => said('Stopped.'),
    ]);
    await session.send('Start it, then stop it.');
    await new Promise((wait) => setTimeout(wait, 300));
    expect(session.running).toBe(false);
    expect(requests).toHaveLength(3);
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(1);
    expect(appSaid(session.lines()).filter((text) => text.startsWith('Background job'))).toEqual([expect.stringMatching(/^Background job c1\.1 was stopped \(by you\) after \d+ s: echo a long way; sleep 30\nIts output \(\d+ bytes\) is in .*c1\.1\.txt\.$/)]);
  });

  it('one is waited for in the turn: the call comes back as it ends, and how it ended is told once, before the next question', async () => {
    const { session, requests, project } = setup([
      () => shell({ command: 'while [ ! -e go ]; do sleep 0.05; done; echo built', background: true, wake: true }),
      () => shell({ command: `sccode call jobs.wait '{"id":"c1.1"}'` }),
      () => said('Built.'),
    ]);
    const turn = session.send('Build it.');
    await until(() => session.lines().some((line) => line.kind === 'call' && line.tool === 'jobs.wait'));
    await new Promise((wait) => setTimeout(wait, 200));
    expect(resultOf(session.lines(), 'c1.2')).toBe('');
    writeFileSync(join(project, 'go'), '');
    await turn;
    await new Promise((wait) => setTimeout(wait, 300));
    expect(resultOf(session.lines(), 'c1.2')).toMatch(/^Job c1\.1 ended with exit code 0 after \d+ s, as told next\.$/);
    expect(requests).toHaveLength(3);
    expect(appSaid(session.lines()).filter((text) => text.startsWith('Background job c1.1 '))).toEqual([expect.stringMatching(/ended with exit code 0 after \d+ s: [\s\S]*It ended with:\nbuilt$/)]);
    expect(JSON.stringify(requests[2]!.messages.at(-1))).toContain('Background job c1.1 ended');
  });

  it('a wait is not let go of when a turn has waited as long as it does for any other command', async () => {
    const { session, project } = setup([
      () => shell({ command: 'until [ -e built ]; do sleep 0.1; done; echo built', background: true }),
      () => shell({ command: `sccode call jobs.wait '{"id":"c1.1"}'` }),
      () => said('Built.'),
    ], { defaultTimeout: 4, frontMs: 4_000 });
    const turn = session.send('Build it.');
    // Counted from when it waits: a computer with much to do takes seconds to get there.
    await until(() => session.lines().some((line) => line.kind === 'call' && line.tool === 'jobs.wait'));
    await new Promise((over) => setTimeout(over, 4_500));
    writeFileSync(join(project, 'built'), '');
    await turn;
    expect(resultOf(session.lines(), 'c1.2')).toMatch(/^Job c1\.1 ended with exit code 0 after \d+ s, as told next\.$/);
    expect(session.jobList()).toHaveLength(1);
  });

  it('a wait comes to an end before the job does: its time has passed, or the person has said something', async () => {
    const { session } = setup([
      () => shell({ command: 'echo up; sleep 30', background: true }),
      () => shell({ command: `sccode call jobs.wait '{"id":"c1.1","timeout":0.2}'; sccode call jobs.wait '{"id":"c9.9"}'; sccode call jobs.wait '{"id":"c1.1","timeout":900}'` }),
      () => shell({ command: `sccode call jobs.wait '{"id":"c1.1"}'` }),
      () => said('I hear you.'),
    ]);
    const turn = session.send('Start it.');
    await until(() => session.lines().some((line) => line.kind === 'call' && line.tool === 'jobs.wait' && line.id.startsWith('c1.3')));
    const ended = resultOf(session.lines(), 'c1.2');
    expect(ended).toMatch(/Job c1\.1 is still running after \d+ s\. The last it printed:\nup/);
    expect(ended).toContain('There is no job c9.9 in this session.');
    expect(ended).toContain('Not waited: timeout is in seconds, 600 at most.');
    const spoke = performance.now();
    void session.send('Leave it, tell me how it stands.');
    await turn;
    expect(performance.now() - spoke).toBeLessThan(4_000);
    expect(resultOf(session.lines(), 'c1.3')).toMatch(/^Job c1\.1 is still running after \d+ s: something was said to you, as told next\.$/);
    expect(session.jobList()).toHaveLength(1);
  });

  it('a wait whose command was ended is over: the command it stood in has its own time again', async () => {
    const { session, project } = setup([
      () => shell({ command: 'sleep 30', background: true }),
      () => shell({ command: `sccode call jobs.wait '{"id":"c1.1"}' & while [ ! -e go ]; do sleep 0.05; done; kill $!; sleep 20` }),
      () => said('It hangs.'),
    ]);
    const turn = session.send('Wait for it, not for long.');
    // It waits: its question has come.
    await until(() => session.lines().some((line) => line.kind === 'call' && line.id === 'c1.2.1'));
    writeFileSync(join(project, 'go'), '');
    await until(() => resultOf(session.lines(), 'c1.2.1') === 'Stopped waiting.');
    expect(resultOf(session.lines(), 'c1.2')).toBe('');
    await session.close();
    await turn;
  });
});
