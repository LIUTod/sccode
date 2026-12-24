/** The person's hand on steps, background commands and failed turns, through the protocol a face speaks. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome, sessionFolder } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Failure, Request as Ask } from '@sccode/kernel';

import { openHost, type Host } from '../host.ts';
import type { Notice, Request, Response } from '../protocol.ts';
import { APP_SEED } from '../session.ts';
import { LONG_MS, posixShell } from '../testing.ts';
import { PIECE_BYTES, pieceOf, type JobSeen, type OutputPiece } from './work.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
type Step = (request: Ask) => Answer | Failure;
const isMember = (request: Ask): boolean => request.messages[0]?.role === 'user' && request.messages[0].who === 'lead';

/** A home with one model, a project, and a host of it; `start` another host of the same home (as after a restart). */
function setup(steps: Step[], member: Step[] = []) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-work-'));
  made.push(root);
  const homeAt = join(root, '.sccode');
  openHome(homeAt, APP_SEED);
  writeFileSync(join(homeAt, 'models.json'), JSON.stringify({ models: { main: { protocol: 'openai', model: 'm' } } }));
  const project = real(join(root, 'project'));
  mkdirSync(project);
  const notices: Notice[] = [];
  const start = (): Host => {
    const host = openHost(
      {
        home: homeAt,
        confinement: notShutIn,
        shell: posixShell,
        env: process.env,
        timeZone: 'UTC',
        scheduleEveryMs: 0,
        connect: () => ({ model: { ask: async (request) => ((isMember(request) ? member : steps).shift() ?? (() => said('Nothing more.')))(request) } }),
      },
      (notice) => notices.push(notice),
    );
    hosts.push(host);
    return host;
  };
  const host = start();
  let n = 0;
  type Asking = Request extends infer R ? (R extends Request ? Omit<R, 'id'> : never) : never;
  const ask = (asking: Asking, of: Host = host): Promise<Response> => of.handle({ ...asking, id: (n += 1) } as Request);
  const open = async (id?: string, of?: Host): Promise<string> => {
    const answer = await ask(id === undefined ? { kind: 'open', project } : { kind: 'open', session: id }, of);
    if (!('lines' in answer)) throw new Error(answer.ok ? 'not opened' : answer.error);
    // Nothing asks in these tests.
    await ask({ kind: 'mode', session: answer.session, mode: 'trust' }, of);
    return answer.session;
  };
  return { host, start, ask, open, notices, project, homeAt };
}
const until = async (holds: () => boolean, ms = LONG_MS): Promise<void> => {
  const end = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > end) throw new Error('waited too long');
    await new Promise((wait) => setTimeout(wait, 10));
  }
};
const ended = (notices: readonly Notice[]): number => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length;
const shell = (args: Record<string, unknown>): Answer => said('', [{ tool: 'shell', args }]);
const jobsIn = (answer: Response): readonly JobSeen[] => ('jobs' in answer ? answer.jobs : []);

describe('steps and background commands', () => {
  it('a step stopped, one moved to the background, listed with its end, stopped; whose it is said', async () => {
    const { ask, open, notices } = setup([() => shell({ command: 'echo one; sleep 30' }), () => shell({ command: 'echo two; sleep 30' }), () => said('Both settled.')]);
    const session = await open();
    await ask({ kind: 'send', session, text: 'Run them.' });
    const printing = (call: string): boolean => notices.some((notice) => notice.notice === 'live' && notice.live.kind === 'progress' && notice.live.call === call);
    await until(() => printing('c1.1'));
    expect(await ask({ kind: 'stop-step', session, call: 'c1.1' })).toMatchObject({ ok: true, done: true });
    await until(() => printing('c1.2'));
    expect(await ask({ kind: 'background-step', session, call: 'c1.2' })).toMatchObject({ ok: true, done: true });
    await until(() => ended(notices) === 1);
    expect(await ask({ kind: 'stop-step', session, call: 'c1.1' })).toMatchObject({ ok: true, done: false });
    const [job] = jobsIn(await ask({ kind: 'jobs', session }));
    expect(job).toMatchObject({ id: 'c1.2', session, moved: 'person', command: 'echo two; sleep 30', tail: 'two\n' });
    expect(job).not.toHaveProperty('ended');
    expect(jobsIn(await ask({ kind: 'jobs' })).map((one) => one.id)).toEqual(['c1.2']);
    expect(await ask({ kind: 'stop-job', session, job: 'c1.2' })).toMatchObject({ ok: true, done: true });
    // How it stands is told as it changes: when it began there, and when it ended.
    await until(() => notices.some((notice) => notice.notice === 'job' && notice.job.ended?.stopped === 'by the person'));
    expect(await ask({ kind: 'stop-job', session, job: 'c1.2' })).toMatchObject({ ok: true, done: false });
  });

  it('a command the person runs themselves: named at once, in the record as it begins and ends, stopped by them; the session has its place in the list', async () => {
    const { ask, open, notices } = setup([]);
    const session = await open();
    const listed = async (): Promise<unknown[]> => {
      const answer = await ask({ kind: 'sessions' });
      return 'sessions' in answer ? answer.sessions.map((one) => [one.id, one.title]) : [];
    };
    expect(await listed()).toEqual([]);
    expect(await ask({ kind: 'run-command', session, command: '  ' })).toMatchObject({ ok: false });
    const answer = await ask({ kind: 'run-command', session, command: 'echo up; sleep 30' });
    expect(answer).toMatchObject({ ok: true, command: 'p1' });
    await until(() => notices.some((notice) => notice.notice === 'live' && notice.live.kind === 'progress' && notice.live.call === 'p1' && notice.live.text === 'up\n'));
    expect(await listed()).toEqual([[session, '!echo up; sleep 30']]);
    expect(await ask({ kind: 'stop-command', session, command: 'p1' })).toMatchObject({ ok: true, done: true });
    await until(() => notices.some((notice) => notice.notice === 'fact' && notice.line.kind === 'command-end' && notice.line.stopped === 'person'));
    expect(await ask({ kind: 'stop-command', session, command: 'p1' })).toMatchObject({ ok: true, done: false });
    // Called by its first words as soon as there are any.
    await ask({ kind: 'send', session, text: 'Did it come up?' });
    await until(() => ended(notices) === 1);
    expect(await listed()).toEqual([[session, 'Did it come up?']]);
  });

  it('a member\'s command belongs to its lead\'s session, by the member\'s name', async () => {
    const { ask, open, notices } = setup([() => said('', [{ tool: 'member', args: { task: 'Serve it.', name: 'api', wait: false } }]), () => said('It serves.')], [() => shell({ command: 'echo serving; sleep 30', background: true }), () => said('Serving.')]);
    const session = await open();
    await ask({ kind: 'send', session, text: 'Give it out.' });
    await until(() => notices.some((notice) => notice.notice === 'job'));
    const [job] = jobsIn(await ask({ kind: 'jobs', session }));
    expect(job).toMatchObject({ session, member: { name: 'api' }, command: 'echo serving; sleep 30' });
    expect(await ask({ kind: 'stop-job', session: job!.member!.session, job: job!.id })).toMatchObject({ ok: true, done: true });
    await until(() => notices.some((notice) => notice.notice === 'job' && notice.job.ended !== undefined && notice.job.member?.name === 'api'));
  });

  it('after the service starts again: what ran ended with it, said so to the person and to the model', async () => {
    const seen: Ask[] = [];
    const { host, start, ask, open, notices } = setup([() => shell({ command: 'echo watching; sleep 60', background: true }), () => shell({ command: 'echo built; exit 3', background: true }), () => said('Two run.'), (request) => (seen.push(request), said('Noted.'))]);
    const session = await open();
    await ask({ kind: 'send', session, text: 'Start both.' });
    await until(() => ended(notices) === 1 && notices.some((notice) => notice.notice === 'job' && notice.job.id === 'c1.2' && notice.job.ended !== undefined));
    await host.close();
    const again = start();
    await open(session, again);
    const jobs = jobsIn(await ask({ kind: 'jobs', session }, again));
    // Whether the service saw the first one's end before it closed is a matter of milliseconds (`hands/jobs.test.ts` has both).
    // On Windows, which has no signals, one ended from outside has an exit code when its end was seen.
    const code = (one?: number | null): unknown => (process.platform === 'win32' && one === 1 ? null : one);
    expect(jobs.map((job) => [job.id, job.ended?.stopped, code(job.ended?.code), job.tail])).toEqual([
      ['c1.1', 'the session ended', null, 'watching\n'],
      ['c1.2', undefined, 3, 'built\n'],
    ]);
    await ask({ kind: 'send', session, text: 'How do they stand?' }, again);
    await until(() => ended(notices) === 2);
    const told = JSON.stringify(seen.at(-1)!.messages);
    // Where the service closed before it saw the end, Windows has no way to look for it afterwards.
    expect(told).toMatch(process.platform === 'win32' ? /Background job c1\.1 was (?:stopped \(the session ended\)(?: after \d+ s)?|running when sccode stopped; whether it still runs is not known): echo watching; sleep 60/ : /Background job c1\.1 was stopped \(the session ended\)(?: after \d+ s)?: echo watching; sleep 60/);
    expect(told).toContain('Background job c1.2 ended with exit code 3');
    // Told once: opened again, it is in the record.
    await again.close();
    const third = start();
    const lines = await ask({ kind: 'open', session }, third);
    expect('lines' in lines ? lines.lines.filter((line) => line.kind === 'said' && line.who === 'app') : []).toHaveLength(2);
  }, 60_000);

  it('a long output in pieces, from its end back; nothing but what a session keeps', async () => {
    const { ask, open, notices, homeAt } = setup([() => shell({ command: 'i=0; while [ $i -lt 9000 ]; do echo "line $i 中文字符"; i=$((i+1)); done' }), () => said('Printed.')]);
    const session = await open();
    await ask({ kind: 'send', session, text: 'Print a lot.' });
    await until(() => ended(notices) === 1);
    const opened = await ask({ kind: 'open', session });
    const file = 'lines' in opened ? opened.lines.flatMap((line) => (line.kind === 'result' && line.file !== undefined ? [line.file] : []))[0]! : '';
    const whole = Array.from({ length: 9000 }, (_, i) => `line ${String(i)} 中文字符\n`).join('');
    let text = '';
    let before: number | undefined;
    for (;;) {
      const answer = await ask({ kind: 'output', session, file, ...(before === undefined ? {} : { before }) });
      const piece = (answer as unknown as { output: OutputPiece }).output;
      expect(piece.size).toBe(Buffer.byteLength(whole));
      text = piece.text + text;
      if (piece.from === 0) break;
      expect(piece.text.startsWith('line ')).toBe(true);
      before = piece.from;
    }
    expect(text).toBe(whole);
    for (const bad of [{ file: '../records.jsonl' }, { file: 'files/../../keys.json' }, { job: '../../x' }, {}]) expect(await ask({ kind: 'output', session, ...bad })).toMatchObject({ ok: false });
    // A line longer than a piece is cut between characters, never inside one.
    const long = join(sessionFolder(openHome(homeAt, APP_SEED), session).files, 'long.txt');
    writeFileSync(long, '字'.repeat(PIECE_BYTES));
    const end = pieceOf(long);
    expect(end.text).toBe('字'.repeat(end.text.length));
    expect(pieceOf(long, end.from).to).toBe(end.from);
  });
});

describe('a failed turn', () => {
  const overloaded: Failure = { failure: 'other', kind: 'overloaded', message: '529 · overloaded_error: Overloaded', transient: true };
  it('is asked again at the person\'s word; refused, with why, when there is none', async () => {
    const { ask, open, notices } = setup([() => overloaded, () => said('Here.')]);
    const session = await open();
    expect(await ask({ kind: 'retry-turn', session })).toMatchObject({ ok: false, error: 'the last turn did not fail' });
    await ask({ kind: 'send', session, text: 'Go.' });
    await until(() => ended(notices) === 1);
    expect(notices.findLast((notice) => notice.notice === 'turn')).toMatchObject({ end: { reason: 'failed', failure: 'overloaded' } });
    expect(await ask({ kind: 'retry-turn', session })).toMatchObject({ ok: true, done: true });
    await until(() => ended(notices) === 2);
    expect(notices.findLast((notice) => notice.notice === 'turn')).toMatchObject({ end: { reason: 'done' } });
    expect(await ask({ kind: 'retry-now', session })).toMatchObject({ ok: true, done: false });
  });
});
