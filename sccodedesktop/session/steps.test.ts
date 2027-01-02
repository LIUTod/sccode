/** One step under the person's hand, and a failed turn asked again (`steps.ts`, `session.ts`). */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, writeLine, type Line } from '@sccode/home/format';
import { openHome, sessionFolder } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';

import { goesOn } from './doing.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import { LONG_MS, posixShell } from './testing.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const shell = (args: Record<string, unknown>, ...more: Record<string, unknown>[]): Answer => said('', [args, ...more].map((one) => ({ tool: 'shell', args: one })));

function setup(steps: ((request: Request, signal: AbortSignal) => Answer | Failure | Promise<Answer | Failure>)[], more: Partial<SessionSetup> = {}, prepare?: (root: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-steps-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = real(join(root, 'project'));
  mkdirSync(project);
  prepare?.(root);
  const requests: Request[] = [];
  const model: Model = {
    async ask(request, signal) {
      requests.push(request);
      const next = steps.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next(request, signal);
    },
  };
  const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', ...more });
  open.push(session);
  return { session, requests, project, home };
}

const until = async (holds: () => boolean, ms = LONG_MS): Promise<void> => {
  const end = Date.now() + ms;
  while (!holds()) {
    if (Date.now() > end) throw new Error('waited too long');
    await new Promise((wait) => setTimeout(wait, 10));
  }
};
/** What a running command has printed so far, as faces hear it. */
const printed = (session: Session): Map<string, string> => {
  const all = new Map<string, string>();
  session.on((event: SessionEvent) => {
    if (event.kind === 'live' && event.event.kind === 'progress') all.set(event.event.call, (all.get(event.event.call) ?? '') + event.event.text);
  });
  return all;
};
const result = (lines: readonly Line[], call: string): Extract<Line, { kind: 'result' }> | undefined => lines.find((line): line is Extract<Line, { kind: 'result' }> => line.kind === 'result' && line.call === call);

describe('stopping one step', () => {
  it('ends that command alone: the other goes on, the turn goes on, and the model is told who stopped it', async () => {
    const { session, requests } = setup([() => shell({ command: 'echo first; sleep 30' }, { command: 'sleep 0.6; echo second' }), () => said('Both seen.')]);
    const heard = printed(session);
    const turn = session.send('Run both.');
    await until(() => heard.get('c1.1')?.includes('first') === true);
    expect(session.steps.stop('c1.1')).toBe(true);
    expect(await turn).toEqual({ reason: 'done' });
    expect(result(session.lines(), 'c1.1')).toMatchObject({ ok: false, stopped: 'person', text: 'first\n(stopped)\n(The person stopped this step; the turn goes on.)' });
    expect(result(session.lines(), 'c1.2')).toMatchObject({ ok: true, text: 'second' });
    expect(result(session.lines(), 'c1.2')).not.toHaveProperty('stopped');
    expect(JSON.stringify(requests[1]!.messages)).toContain('The person stopped this step');
    expect(check(session.lines()).broken).toEqual([]);
    // Nothing runs under that name any more.
    expect(session.steps.stop('c1.1')).toBe(false);
  });

  it('a call a script made is stopped alone too: the script goes on', async () => {
    const { session, requests } = setup([
      () => shell({ command: `sccode call member '{"task":"Wait."}'; echo went on` }),
      // The member's question, answered only by a stop.
      (_request, signal) => new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }))),
      () => said('Done.'),
    ]);
    const turn = session.send('Give it out.');
    await until(() => requests.length >= 2);
    expect(session.steps.stop('c1.1.1')).toBe(true);
    expect(await turn).toEqual({ reason: 'done' });
    expect(result(session.lines(), 'c1.1.1')).toMatchObject({ ok: false, stopped: 'person' });
    expect(result(session.lines(), 'c1.1')?.text).toContain('went on');
  });

  it('a step of a member, through its session', async () => {
    const { session } = setup([(request) => (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead' ? shell({ command: 'echo inside; sleep 30' }) : said('', [{ tool: 'member', args: { task: 'Run it.', name: 'api' } }])), () => shell({ command: 'echo inside; sleep 30' }), () => said('It was stopped.'), () => said('Noted.')]);
    const turn = session.send('Give it out.');
    await until(() => session.members()[0] !== undefined && session.at(session.members()[0]!.session)?.lines().some((line) => line.kind === 'gate') === true);
    const member = session.at(session.members()[0]!.session)!;
    await new Promise((wait) => setTimeout(wait, 100));
    expect(member.steps.stop('c1.1')).toBe(true);
    await turn;
    expect(result(member.lines(), 'c1.1')).toMatchObject({ stopped: 'person' });
    expect(session.at('nobody')).toBeUndefined();
    expect(session.at(session.id)).toBe(session);
  });
});

describe('moving a running command to the background', () => {
  it('the call comes back at once with what it printed; the command goes on as a job; its whole output is kept', async () => {
    const { session, requests, project } = setup([() => shell({ command: 'echo early; while [ ! -e go ]; do sleep 0.05; done; echo late', timeout: 60 }), () => said('It runs on.'), () => said('Seen.')]);
    const heard = printed(session);
    const turn = session.send('Start it.');
    await until(() => heard.get('c1.1')?.includes('early') === true);
    expect(session.steps.background('c1.1')).toBe(true);
    expect(await turn).toEqual({ reason: 'done' });
    const moved = result(session.lines(), 'c1.1');
    expect(moved).toMatchObject({ ok: true });
    expect(moved?.text).toMatch(/^early\n\(the person moved it to the background after \d+ s: it goes on as job c1\.1, with no time limit now; its whole output is in .*jobs[\\/]c1\.1\.txt, and you are told when it ends, by a turn of its own if none runs then; jobs\.wait \{"id":"c1\.1"\} waits for it\)$/);
    expect(JSON.stringify(requests[1]!.messages)).toContain('the person moved it to the background');
    // As the person sees it: when it began, not when it was moved.
    const [job] = session.jobList();
    expect(job).toMatchObject({ id: 'c1.1', moved: 'person', tail: 'early\n' });
    expect(Date.parse(job!.began)).toBeLessThanOrEqual(Date.parse(job!.started));
    await until(() => readFileSync(job!.output, 'utf8') === 'early\n');
    writeFileSync(join(project, 'go'), '');
    await until(() => session.jobList()[0]?.ended !== undefined);
    await until(() => readFileSync(job!.output, 'utf8') === 'early\nlate\n');
    // Not running any more: nothing to move.
    expect(session.steps.background('c1.1')).toBe(false);
  });

  it('only a command can be moved', async () => {
    const { session } = setup([() => said('', [{ tool: 'python', args: { code: 'import time\nprint("on", flush=True)\ntime.sleep(20)' } }]), () => said('Stopped.')]);
    const heard = printed(session);
    const turn = session.send('Wait.');
    await until(() => heard.get('c1.1')?.includes('on') === true);
    expect(session.steps.background('c1.1')).toBe(false);
    expect(session.steps.stop('c1.1')).toBe(true);
    await turn;
    expect(result(session.lines(), 'c1.1')?.text).toMatch(/the session and its variables are kept\)\n\(The person stopped this step; the turn goes on\.\)$/);
  });
});

describe('the person speaks while a step runs', () => {
  const GRACE = { letGoMs: 300 };
  const waiting = 'echo early; while [ ! -e go ]; do sleep 0.05; done; echo late';
  const saidTo = (request: Request): string => JSON.stringify(request.messages.slice(-2));

  it('its commands go on in the background, and the next question has the words and what they printed; their end is told', async () => {
    const { session, requests, project } = setup([() => shell({ command: waiting, timeout: 60 }, { command: `${waiting}; exit 3` }), () => said('Another folder, then.'), () => said('Seen.'), () => said('Both seen.')], GRACE);
    const heard = printed(session);
    const turn = session.send('Test it.');
    await until(() => heard.get('c1.1')?.includes('early') === true && heard.get('c1.2')?.includes('early') === true);
    void session.send('Stop, wrong folder.');
    expect(await turn).toEqual({ reason: 'done' });
    for (const [call, more] of [['c1.1', 'it is stopped after 60 s, and you are told when it ends'], ['c1.2', 'and you are told when it ends']] as const) {
      expect(result(session.lines(), call)).toMatchObject({ ok: true });
      expect(result(session.lines(), call)?.text).toMatch(new RegExp(`^early\\n\\(still running after \\d+ s: it goes on in the background as job ${call}; its whole output is in .*${call}\\.txt, ${more}, by a turn of its own if none runs then; jobs\\.wait \\{"id":"${call}"\\} waits for it\\)$`));
    }
    expect(requests[1]!.messages.at(-1)).toMatchObject({ role: 'user', who: 'person', parts: [{ text: 'Stop, wrong folder.' }] });
    expect(session.jobList().map((job) => [job.id, job.moved, job.ended])).toEqual([['c1.1', 'heard', undefined], ['c1.2', 'heard', undefined]]);
    // As while the turn waited for them: something goes on without the person, so the computer is kept awake.
    expect(goesOn(session, new Set())).toBe(true);
    writeFileSync(join(project, 'go'), '');
    const told = (): string => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [line.text ?? ''] : [])).join('\n');
    await until(() => /c1\.1 ended/.test(told()) && /c1\.2 ended/.test(told()) && !session.running);
    expect(told()).toMatch(/Background job c1\.1 ended with exit code 0[^]*?It ended with:\nearly\nlate/);
    expect(told()).toContain('Background job c1.2 ended with exit code 3');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('one about to end ends, with its result; one that has its time from the model is still stopped then', async () => {
    const { session, project } = setup([() => shell({ command: 'echo a; sleep 0.4; echo b' }), () => said('Both.'), () => shell({ command: waiting, timeout: 4 }), () => said('Told.'), () => said('Over.')], { letGoMs: 700 });
    const heard = printed(session);
    const turn = session.send('Go.');
    await until(() => heard.get('c1.1')?.includes('a') === true);
    void session.send('And this.');
    await turn;
    expect(result(session.lines(), 'c1.1')).toMatchObject({ ok: true, text: 'a\nb' });
    expect(session.jobList()).toEqual([]);
    const next = session.send('Again.');
    await until(() => heard.get('c2.1')?.includes('early') === true);
    void session.send('Now.');
    await next;
    expect(session.jobList()).toMatchObject([{ id: 'c2.1' }]);
    await until(() => session.jobList()[0]?.ended !== undefined);
    expect(session.jobList()[0]?.ended).toMatchObject({ stopped: 'it ran past its time' });
    expect(existsSync(join(project, 'go'))).toBe(false);
    await until(() => !session.running);
  });

  it('what the same answer has after it is not begun, for it was to come after; what is not a command or a member is waited for', async () => {
    const code = 'import time\nprint("on", flush=True)\ntime.sleep(1.2)\nprint("whole")';
    const { session, requests, project } = setup([
      () => said('', [{ tool: 'shell', args: { command: waiting } }, { tool: 'write', args: { path: 'after.txt', content: 'x' } }]),
      () => said('', [{ tool: 'write', args: { path: 'now.txt', content: 'x' } }]),
      () => said('', [{ tool: 'python', args: { code } }, { tool: 'write', args: { path: 'then.txt', content: 'x' } }]),
      () => said('Done.'),
    ], GRACE);
    const heard = printed(session);
    const turn = session.send('Go.');
    await until(() => heard.get('c1.1')?.includes('early') === true);
    void session.send('Wait, first this.');
    await until(() => heard.get('c1.4')?.includes('on') === true);
    void session.send('And this.');
    expect(await turn).toEqual({ reason: 'done' });
    expect(result(session.lines(), 'c1.2')).toMatchObject({ ok: false, text: 'Not run: it was to come after c1.1, which goes on in the background.' });
    expect(['after.txt', 'now.txt', 'then.txt'].map((name) => existsSync(join(project, name)))).toEqual([false, true, true]);
    expect(result(session.lines(), 'c1.4')).toMatchObject({ ok: true, text: 'on\nwhole' });
    expect(saidTo(requests[3]!)).toContain('And this.');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('words for after the turn, and what sccode says, let go of nothing', async () => {
    const { session } = setup([() => shell({ command: 'echo early; sleep 1; echo late' }), () => said('Done.'), () => said('After.')], GRACE);
    const heard = printed(session);
    const turn = session.send('Go.');
    await until(() => heard.get('c1.1')?.includes('early') === true);
    session.sayLater('Then this.');
    await turn;
    expect(result(session.lines(), 'c1.1')).toMatchObject({ ok: true, text: 'early\nlate' });
    await until(() => !session.running && session.later().length === 0);
  });

  it('the wait for a member ends, and the member goes on; what it came to begins a turn', async () => {
    let answer!: () => void;
    const { session, requests } = setup([
      () => said('', [{ tool: 'member', args: { task: 'Read it all.', name: 'api' } }]),
      () => shell({ command: 'echo inside' }),
      () => new Promise<Answer>((done) => (answer = () => done(said('Read.')))),
      () => said('It goes on.'),
      () => said('Noted.'),
    ], GRACE);
    const turn = session.send('Give it out.');
    await until(() => requests.length >= 3);
    void session.send('What is it at?');
    expect(await turn).toEqual({ reason: 'done' });
    expect(result(session.lines(), 'c1.1')?.text).toMatch(/^Member api is working on it; you are told when it ends\. Still at work after \d+ s, it goes on in the background\. So far: 1 step(?: in \d+ s)?\.$/);
    expect(saidTo(requests[3]!)).toContain('What is it at?');
    expect(session.members()).toMatchObject([{ name: 'api', working: true }]);
    answer();
    await until(() => requests.length === 5 && !session.running);
    expect(saidTo(requests[4]!)).toMatch(/Member api: done, 1 step\..*Read\./);
  });

  it('a member spoken to hears it as soon, whatever its command is at', async () => {
    const { session, requests } = setup([
      () => said('', [{ tool: 'member', args: { task: 'Run it.', name: 'api' } }]),
      () => shell({ command: waiting }),
      () => said('Heard.'),
      () => said('Done.'),
    ], GRACE);
    const turn = session.send('Give it out.');
    await until(() => session.members()[0] !== undefined && session.at(session.members()[0]!.session)?.lines().some((line) => line.kind === 'gate') === true);
    await session.tellMember(session.members()[0]!.session, 'Another folder.');
    await turn;
    expect(saidTo(requests[2]!)).toContain('Another folder.');
    // The lead was not spoken to: it waits as before.
    expect(result(session.lines(), 'c1.1')?.text).toMatch(/^Member api: done/);
  });
});

describe('a failed turn asked again', () => {
  const failed: Failure = { failure: 'other', kind: 'overloaded', message: '529 · overloaded_error: Overloaded', transient: true };

  it('goes on from where it stood, without repeating the person\'s words', async () => {
    const { session, requests } = setup([() => shell({ command: 'echo looked' }), () => failed, () => said('Here it is.')]);
    expect(await session.send('Look and tell me.')).toEqual({ reason: 'failed', error: failed.message, failure: 'overloaded' });
    expect(session.lines().at(-1)).toMatchObject({ kind: 'turn-end', reason: 'failed', failure: 'overloaded', error: failed.message });
    expect(await session.again()).toEqual({ reason: 'done' });
    const starts = session.lines().filter((line) => line.kind === 'turn-start');
    expect(starts[1]).toMatchObject({ n: 2, after: 1, by: 'person', again: 1 });
    expect(session.lines().filter((line) => line.kind === 'said' && line.who === 'person')).toHaveLength(1);
    // The same conversation, whole: the words, the call, its result.
    expect(requests[2]!.messages).toEqual(requests[1]!.messages);
    expect(check(session.lines()).broken).toEqual([]);
    const view = transcript(session.lines());
    expect(view.turns.map((turn) => [turn.state, turn.failure, turn.again])).toEqual([['failed', 'overloaded', undefined], ['done', undefined, 1]]);
  });

  it('its answer broken off in the middle: the model is told so, its own words are not the last', async () => {
    const broken: Failure = { ...failed, said: [{ type: 'text', text: 'The cause is that the parser ' }] };
    const { session, requests } = setup([() => broken, () => said('Here it is.')]);
    await session.send('Tell me.');
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(requests[1]!.messages.map(({ role, parts }) => [role, parts.map((part) => (part.type === 'text' ? part.text : '')).join('')])).toEqual([
      ['user', 'Tell me.'],
      ['assistant', 'The cause is that the parser '],
      ['user', 'Your answer in turn 1 was broken off: the model service failed. The person asks you to go on from there.'],
    ]);
  });

  it('not when the last turn ended well, nor while one runs', async () => {
    const { session } = setup([() => said('Done.')]);
    await expect(session.again()).rejects.toThrow('the last turn did not fail');
    const turn = session.send('Go.');
    await expect(session.again()).rejects.toThrow('a turn is running');
    await turn;
    await expect(session.again()).rejects.toThrow('the last turn did not fail');
  });

  it('a turn cut off when sccode stopped: the model is told so, then asked', async () => {
    const id = '20261220T080000Z-cut0';
    const { session, requests } = setup([() => said('On it again.')], { id }, (root) => {
      const home = openHome(join(root, '.sccode'), APP_SEED);
      const folder = sessionFolder(home, id);
      mkdirSync(folder.files, { recursive: true });
      const at = (s: number): string => `2026-12-20T08:00:0${String(s)}.000Z`;
      const facts = [
        { kind: 'session', at: at(0), format: 1, id, project: join(root, 'project'), app: 'sccode', parent: null, from: null },
        { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
        { kind: 'said', at: at(2), who: 'person', text: 'Look.' },
        { kind: 'model', at: at(3), finish: 'calls' },
        { kind: 'said', at: at(4), who: 'agent', parts: [{ type: 'text', text: 'Looking' }] },
      ] as const;
      
      writeFileSync(folder.records, facts.map((fact) => writeLine(fact)).join(''));
    });
    expect(transcript(session.lines()).turns.at(-1)?.state).toBe('lost');
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(session.lines().filter((line) => line.kind === 'said' && line.who === 'app').map((line) => (line.kind === 'said' ? line.text : ''))[0]).toBe('sccode stopped during turn 1 (last seen at 2026-12-20T08:00:04.000Z) and runs again; the person asks you to go on from there.');
    expect(requests[0]!.messages.at(-1)).toMatchObject({ role: 'user', who: 'app' });
    expect(existsSync(session.folder.records)).toBe(true);
  });
});

describe('a turn cut off, gone on with', () => {
  const at = (s: number): string => `2026-12-20T08:00:${String(s).padStart(2, '0')}.000Z`;
  /** A session whose program stopped, with these lines after its first. */
  const left = (id: string, facts: readonly Record<string, unknown>[], files: (folder: ReturnType<typeof sessionFolder>) => void = () => undefined) => (root: string) => {
    const folder = sessionFolder(openHome(join(root, '.sccode'), APP_SEED), id);
    mkdirSync(folder.files, { recursive: true });
    writeFileSync(folder.records, [{ kind: 'session', at: at(0), format: 1, id, project: join(root, 'project'), app: 'sccode', parent: null, from: null }, ...facts].map((fact) => writeLine(fact as never)).join(''));
    files(folder);
  };
  const told = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'app' ? [line.text ?? ''] : []));
  const NOW = /it is now \S+\.$/m;

  it('by the program\'s end: a turn of its own, told when, which calls have no result, and which background commands ended', async () => {
    const id = '20261220T080000Z-cut1';
    const { session, requests } = setup([() => said('Going on.')], { id }, left(id, [
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(1), who: 'person', text: 'Migrate, then tidy.' },
      { kind: 'model', at: at(2), finish: 'calls' },
      { kind: 'call', at: at(2), id: 'c1.1', tool: 'shell', args: { command: 'npm run dev', background: true } },
      { kind: 'gate', at: at(2), call: 'c1.1', allow: true, by: 'rule' },
      { kind: 'result', at: at(3), call: 'c1.1', ok: true, text: 'Running in the background.' },
      { kind: 'model', at: at(4), finish: 'calls' },
      { kind: 'call', at: at(4), id: 'c1.2', tool: 'shell', args: { command: 'npm run migrate' } },
      { kind: 'call', at: at(4), id: 'c1.3', tool: 'edit', args: { path: 'src/a.ts', old_string: 'a', new_string: 'b' } },
      { kind: 'gate', at: at(5), call: 'c1.2', allow: true, by: 'rule' },
    ], (folder) => {
      mkdirSync(join(folder.files, 'jobs'), { recursive: true });
      writeFileSync(join(folder.files, 'jobs', 'c1.1.txt'), 'listening on 5173\n');
      writeFileSync(join(folder.files, 'jobs', 'c1.1.json'), JSON.stringify({ id: 'c1.1', bytes: 18, command: 'npm run dev', began: at(2), started: at(2), wake: false }));
    }));
    expect(await session.goOn()).toEqual({ reason: 'done' });
    expect(session.lines().filter((line) => line.kind === 'turn-start')[1]).toMatchObject({ n: 2, after: 1, by: 'app', continues: 1 });
    expect(told(session)[0]).toMatch(NOW);
    expect(told(session)[0]!.replace(NOW, 'NOW')).toBe(`Turn 1 was cut off at ${at(5)}: sccode stopped.\nThe person chose to go on with it; NOW\nThese calls had begun and no result was recorded; they may have run, in part or whole:\n- c1.2 shell: npm run migrate\nThese had not begun:\n- c1.3 edit: src/a.ts`);
    // What the model is asked with ends in both: what happened to the turn, and what no longer runs.
    const last = requests[0]!.messages.filter((message) => message.role === 'user' && message.who === 'app').flatMap((message) => (message.role === 'user' ? message.parts : [])).map((part) => (part.type === 'text' ? part.text : '')).join('\n');
    expect(last).toContain('Turn 1 was cut off');
    expect(last).toMatch(/Background job c1\.1 (?:ended when sccode stopped|was running when sccode stopped; whether it still runs is not known): npm run dev/);
    expect(check(session.lines()).broken).toEqual([]);
    expect(transcript(session.lines()).turns.map((turn) => [turn.state, turn.continues])).toEqual([['lost', undefined], ['done', 1]]);
    await expect(session.goOn()).rejects.toThrow('the last turn was not cut off');
  });

  it('ended by the model without a word, asked again as it was: the person can have it go on', async () => {
    const { session } = setup([() => shell({ command: 'echo looked' }), () => said(''), () => said(''), () => said(''), () => said('Here it is.')]);
    expect(await session.send('Look.')).toEqual({ reason: 'done', left: 'empty' });
    expect(transcript(session.lines()).turns[0]).toMatchObject({ state: 'done', left: 'empty' });
    expect(told(session).filter((text) => text.startsWith('That answer came back empty'))).toHaveLength(2);
    expect(await session.goOn()).toEqual({ reason: 'done' });
    expect(told(session).at(-1)).toMatch(/^Turn 1 was cut off at \S+: the answer that ended it had no words\.\nThe person chose to go on with it; /);
    expect(transcript(session.lines()).turns[1]!.left).toBeUndefined();
  });

  it('by sccode closing, and by the model service; not one the person stopped, nor one that needs something changed', async () => {
    const id = '20261220T080000Z-cut2';
    const { session } = setup([() => said('On.')], { id }, left(id, [
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(1), who: 'person', text: 'Go.' },
      { kind: 'turn-end', at: at(9), n: 1, reason: 'stopped', by: 'app' },
    ]));
    await session.goOn();
    expect(told(session)[0]).toContain(`Turn 1 was cut off at ${at(9)}: sccode was closed.\n`);

    const failed: Failure = { failure: 'other', kind: 'overloaded', message: '529 · overloaded_error: Overloaded', transient: true };
    const service = setup([() => shell({ command: 'echo looked' }), () => failed, () => said('Here it is.'), () => ({ failure: 'unavailable', kind: 'key', message: '401' }), (_, signal) => new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' })))]);
    await service.session.send('Look.');
    await service.session.goOn();
    expect(told(service.session)[0]).toMatch(/^Turn 1 was cut off at \S+: the model service gave no answer \(it is overloaded\): 529 · overloaded_error: Overloaded\.\nThe person chose to go on with it; it is now \S+\.$/);
    await service.session.send('And now.');
    await expect(service.session.goOn()).rejects.toThrow('the last turn was not cut off');
    const turn = service.session.send('Wait.');
    await until(() => service.requests.length >= 5);
    await expect(service.session.goOn()).rejects.toThrow('a turn is running');
    service.session.stop();
    await turn;
    await expect(service.session.goOn()).rejects.toThrow('the last turn was not cut off');
  });

  /** A limit that ends in so many ms, as the service says it. */
  const limit = (ms: number) => (): Failure => ({ failure: 'other', kind: 'rate', message: '429 · usage limit reached', transient: true, until: new Date(Date.now() + ms).toISOString() });

  it('at the time the service gave, by itself, once the person says so', async () => {
    const { session, requests } = setup([limit(700), () => said('Back.')]);
    await session.send('Go.');
    const end = session.lines().findLast((line) => line.kind === 'turn-end');
    expect(end).toMatchObject({ reason: 'failed', failure: 'rate', until: expect.any(String) as unknown });
    const when = end?.kind === 'turn-end' ? end.until! : '';
    // Nothing by itself.
    expect(session.goesOnAt()).toBeUndefined();
    session.goOnLater(true);
    expect(session.lines().at(-1)).toMatchObject({ kind: 'set', what: 'resume', to: { turn: 1, at: when }, by: 'person' });
    expect(session.goesOnAt()).toBe(when);
    expect(requests).toHaveLength(1);
    await until(() => session.lines().some((line) => line.kind === 'turn-end' && line.n === 2));
    expect(session.lines().find((line) => line.kind === 'turn-start' && line.n === 2)).toMatchObject({ by: 'app', continues: 1 });
    expect(session.lines().find((line) => line.kind === 'turn-start' && line.n === 2)!.at >= when).toBe(true);
    expect(told(session)[0]).toContain(`The person had set it to go on at ${when}, when the service said it could be asked again; it is now `);
    expect(session.goesOnAt()).toBeUndefined();
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('taken back, or gone past by the person\'s own words: it does not begin', async () => {
    const { session, requests } = setup([limit(400), () => said('Mine.'), limit(400)]);
    await session.send('Go.');
    session.goOnLater(true);
    await session.send('Rather this.');
    expect(session.goesOnAt()).toBeUndefined();
    await session.send('Go again.');
    session.goOnLater(true);
    session.goOnLater(false);
    expect(session.lines().at(-1)).toMatchObject({ kind: 'set', what: 'resume', to: null });
    await new Promise((wait) => setTimeout(wait, 700));
    expect(requests).toHaveLength(3);
    // A stop between turns takes it back as well.
    const stopped = setup([limit(400)]);
    await stopped.session.send('Go.');
    stopped.session.goOnLater(true);
    stopped.session.stop();
    expect(stopped.session.goesOnAt()).toBeUndefined();
    // No time given, or one too far off to be kept.
    const far = setup([limit(72 * 3600_000)]);
    await far.session.send('Go.');
    expect(() => far.session.goOnLater(true)).toThrow('the model service gave no time to go on at');
  });
});

describe('waiting to ask the model again', () => {
  it('the person can have it ask now', async () => {
    let asked = 0;
    const root = mkdtempSync(join(tmpdir(), 'sccode-steps-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    mkdirSync(join(root, 'project'));
    const model: Model = {
      async ask(_request, _signal, live, waiting) {
        asked += 1;
        live({ kind: 'retry', attempt: 1, of: 5, inMs: 60_000, why: 'overloaded', reason: '529' });
        await new Promise<void>((done) => waiting?.(done));
        return said('Back.');
      },
    };
    const session = openSession({ home, project: real(join(root, 'project')), model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    const retries: SessionEvent[] = [];
    session.on((event) => event.kind === 'live' && event.event.kind === 'retry' && retries.push(event));
    expect(session.askNow()).toBe(false);
    const turn = session.send('Go.');
    await until(() => retries.length >= 1);
    expect(session.askNow()).toBe(true);
    expect(await turn).toEqual({ reason: 'done' });
    expect(session.askNow()).toBe(false);
    expect(asked).toBe(1);
  });
});
