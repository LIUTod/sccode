/** A session at work, with a scripted model and real hands, home and record. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, KEPT_STEPS, type Line } from '@sccode/home/format';
import { openHome, readSchedules } from '@sccode/home/store';
import { fenced, real, type Confinement } from '@sccode/hands';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';

import { FLOOR } from './floor.ts';
import { LONG_MS, posixShell, until } from './testing.ts';
import { ASK_SKIPPED, type Answers } from './words.ts';
import { transcript } from './transcript.ts';
import { openLimits } from './limits.ts';
import { NO_HANDOFF } from './handoff.ts';
import { APP_SEED, ENDED_INSIDE, HANDOFF, HANDOFF_ASKED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

type Step = (request: Request, signal: AbortSignal) => Answer | Failure | Promise<Answer | Failure>;
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const call = (tool: string, args: unknown) => ({ tool, args });

/** A model that answers from a script, and remembers what it was asked. */
function scripted(steps: Step[]): Model & { requests: Request[] } {
  const requests: Request[] = [];
  return {
    requests,
    async ask(request, signal) {
      requests.push(request);
      const next = steps.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next(request, signal);
    },
  };
}

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

function setup(steps: Step[], more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-session-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'project');
  mkdirSync(project);
  const model = scripted(steps);
  let clock = Date.UTC(2026, 11, 17, 9, 0, 0);
  const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date((clock += 1000)), timeZone: 'UTC', app: 'sccode test', ...more });
  open.push(session);
  return { root, home, project, model, session };
}

const textsOf = (request: Request): string[] => request.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''));
const kinds = (lines: readonly Line[]): string[] =>
  lines.map((line) => (line.kind === 'said' ? `said ${line.who}` : line.kind === 'turn-end' ? `turn-end ${line.reason}` : line.kind === 'set' ? `set ${line.what}` : line.kind));
const sound = (session: Session): void => expect(check(session.lines()).broken).toEqual([]);

describe('finished files outside the project', () => {
  it('are in the record as the turn ends, before its last snapshot, so a face shows them at once; a turn without any says nothing', async () => {
    const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'sccode-handed-')));
    made.push(root);
    const report = join(root, '季度 报告.docx');
    const { session, project } = setup([
      () => said('', [call('shell', { command: `printf x > "${report}"; printf x > plan.pdf` })]),
      () => said(`报告已保存到 ${report}，项目里另有 plan.pdf。`),
      () => said(`它仍在 ${report}。`),
    ]);
    await session.send('写一份报告');
    expect(kinds(session.lines()).slice(-3)).toEqual(['turn-end done', 'made', 'snapshot']);
    // The one in the project is in its snapshots.
    expect(session.lines().find((line) => line.kind === 'made')).toMatchObject({ turn: 1, files: [report] });
    expect(existsSync(join(project, 'plan.pdf'))).toBe(true);
    await session.send('在哪里？');
    expect(session.lines().filter((line) => line.kind === 'made')).toHaveLength(1);
    sound(session);
  });

  it('without snapshots, those of the project as well: nothing else in the record shows them', async () => {
    const { session, project } = setup([() => said('', [call('shell', { command: 'printf x > plan.pdf' })]), () => said('写好了。')], { snapshots: false });
    await session.send('写一份计划');
    expect(session.lines().at(-1)).toMatchObject({ kind: 'made', turn: 1, files: [join(real(project), 'plan.pdf')] });
  });
});

describe('a turn', () => {
  it('the model is shown the four layers once, works with real hands, and the record holds it all', async () => {
    const { session, model, project } = setup([() => said('Looking.', [call('shell', { command: 'echo hi' })]), () => said('It says hi.')]);
    const end = await session.send('What does echo say?');
    expect(end).toEqual({ reason: 'done' });
    // The project's files are snapshotted as the turn begins and after it, so undo sees every change.
    const lines = session.lines();
    const start = lines.findIndex((line) => line.kind === 'snapshot' && line.edge === 'start');
    expect(kinds(lines.toSpliced(start, 1))).toEqual(['session', 'turn-start', 'said person', 'shown', 'model', 'said agent', 'call', 'gate', 'result', 'model', 'said agent', 'turn-end done', 'snapshot']);
    // The first is there before the command is let through, wherever the turn has come to by then.
    expect(start).toBeGreaterThan(0);
    expect(start).toBeLessThan(lines.findIndex((line) => line.kind === 'gate'));
    const first = model.requests[0]!;
    expect(first.system.startsWith(FLOOR)).toBe(true);
    expect(first.here).toContain(`- The project: ${real(project)} (not a git repository).`);
    expect(first.system).not.toContain(real(project));
    expect(first.system).toContain('- Commands are not sandboxed on this computer (test)');
    expect(first.system).not.toContain('# How you work');
    expect(first.tools.map((tool) => tool.name)).toEqual(['shell', 'python', 'read', 'write', 'edit', 'ask', 'todo', 'remember', 'recall', 'seed', 'member']);
    expect(model.requests[1]!.messages.at(-1)).toMatchObject({ role: 'tool', call: 'c1.1', parts: [{ type: 'text', text: 'hi' }] });
    sound(session);
  });

  it('what the model sees is written once a stretch; the person\'s seed applies at once, said after the conversation', async () => {
    const { session, home, model } = setup([() => said('One.'), () => said('Two.'), () => said('Three.')]);
    await session.send('one');
    await session.send('two');
    expect(kinds(session.lines()).filter((kind) => kind === 'shown')).toHaveLength(1);
    writeFileSync(home.seed, `${readFileSync(home.seed, 'utf8')}\nAnswer in one line.\n`);
    await session.send('three');
    // The texts once; then only how a part of them is by now, for the session opened again.
    const shown = session.lines().flatMap((line) => (line.kind === 'shown' ? [line] : []));
    expect(shown.map((line) => line.system !== undefined)).toEqual([true, false]);
    expect(shown[1]).toEqual({ kind: 'shown', at: shown[1]!.at, line: shown[1]!.line, parts: [{ heading: '# How you work (your seed, adjusted over time to this person)', hash: expect.any(String) }] });
    expect(model.requests[2]!.system).toBe(model.requests[0]!.system);
    const told = model.requests[2]!.messages.find((message) => message.role === 'user' && message.who === 'app')!;
    expect(told).toBeDefined();
    const text = told.parts.map((part) => (part.type === 'text' ? part.text : '')).join('');
    expect(text).toContain('# How you work (your seed, adjusted over time to this person)\n\nAnswer in one line.');
    // The comment in the app's seed is for the person, never the model.
    expect(text).not.toContain('注释标记');
  });
});

describe('the person\'s hand', () => {
  it('words while it works reach the model before its next question', async () => {
    let session: Session | undefined;
    const steps: Step[] = [
      () => {
        void session!.send('and use printf');
        return said('Running.', [call('shell', { command: 'echo a' })]);
      },
      (request) => {
        expect(request.messages.at(-1)).toMatchObject({ role: 'user', who: 'person', parts: [{ type: 'text', text: 'and use printf' }] });
        return said('Noted.');
      },
    ];
    ({ session } = setup(steps));
    await session.send('echo a');
    const heard = session.lines().filter((line) => line.kind === 'said' && line.who === 'person');
    expect(heard.map((line) => (line.kind === 'said' ? [line.text, line.typedAt !== undefined] : []))).toEqual([['echo a', false], ['and use printf', true]]);
    sound(session);
  });

  it('words said are told at once, and until the record has them: before a turn has begun, and while it is at a step', async () => {
    let session: Session | undefined;
    const steps: Step[] = [
      () => {
        void session!.send('and use printf', [{ type: 'file', path: 'files/bbbb.log', name: 'build.log' }]);
        expect(session!.spoken()).toMatchObject([{ parts: [{ type: 'text', text: 'and use printf' }, { type: 'file', name: 'build.log' }], joins: true }]);
        return said('Running.', [call('shell', { command: 'echo a' })]);
      },
      () => said('Noted.'),
    ];
    ({ session } = setup(steps));
    const told: string[] = [];
    session.on((event) => {
      if (event.kind === 'spoken') told.push(session!.spoken().map((one) => (one.parts[0] as { text: string }).text).join() || 'none');
      if (event.kind === 'fact' && event.line.kind === 'said' && event.line.who === 'person') told.push(`written: ${String(session!.spoken().length)} left`);
    });
    const end = session.send('echo a');
    // Before anything of the turn is in the record: a snapshot of a large project may take seconds.
    expect(session.lines().some((line) => line.kind === 'said')).toBe(false);
    expect(session.spoken()).toMatchObject([{ parts: [{ type: 'text', text: 'echo a' }], joins: false }]);
    await end;
    // Never in neither place: told gone right after the record has them. Told twice what waits for the answer, then for its step.
    expect(told).toEqual(['echo a', 'written: 1 left', 'none', 'and use printf', 'and use printf', 'written: 1 left', 'none']);
    expect(session.spoken()).toEqual([]);
  });

  it('words said after a stop, or as the turn was ending, stay told until the next turn has them', async () => {
    const { session } = setup([() => said('Waiting.', [call('shell', { command: 'sleep 30' })]), () => said('Next.')]);
    const first = session.send('wait');
    await expect.poll(() => kinds(session.lines()).includes('call'), { timeout: LONG_MS }).toBe(true);
    session.stop();
    void session.send('do this instead');
    let most = 0;
    const least: number[] = [];
    session.on((event) => {
      if (event.kind !== 'spoken') return;
      const now = session.spoken().length;
      most = Math.max(most, now);
      if (!session.lines().some((line) => line.kind === 'said' && line.text === 'do this instead')) least.push(now);
    });
    expect(session.spoken()).toHaveLength(1);
    await first;
    await expect.poll(() => kinds(session.lines()).filter((kind) => kind === 'turn-end done').length, { timeout: LONG_MS }).toBe(1);
    expect(most).toBeLessThanOrEqual(1);
    expect(least.slice(0, -1).every((now) => now === 1)).toBe(true);
    expect(session.spoken()).toEqual([]);
  });

  it('words with pictures: at the start of a turn and in between, the words first, nothing lost', async () => {
    let session: Session | undefined;
    const picture = { type: 'image' as const, path: 'files/aaaa.png', mime: 'image/png' };
    const steps: Step[] = [
      (request) => {
        expect(request.messages[0]).toMatchObject({ role: 'user', who: 'person', parts: [{ type: 'text', text: 'what is wrong here' }, { type: 'image', mime: 'image/png' }] });
        void session!.send('and here', [{ type: 'file', path: 'files/bbbb.log', name: 'build.log' }]);
        return said('Looking.', [call('shell', { command: 'true' })]);
      },
      (request) => {
        expect(request.messages.at(-1)).toMatchObject({ role: 'user', who: 'person', parts: [{ type: 'text', text: 'and here' }, { type: 'file', name: 'build.log' }] });
        return said('Seen both.');
      },
    ];
    ({ session } = setup(steps));
    await session.send('what is wrong here', [picture]);
    const heard = session.lines().filter((line) => line.kind === 'said' && line.who === 'person');
    expect(heard.map((line) => (line.kind === 'said' ? (line.parts ?? []).map((part) => part.type) : []))).toEqual([['text', 'image'], ['text', 'file']]);
    sound(session);
  });

  it('words that came as the turn ended begin the next one', async () => {
    const { session } = setup([() => said('Done.'), () => said('And that.')]);
    // The moment the turn's end is written: the kernel has looked for words for the last time.
    const stopListening = session.on((event) => {
      if (event.kind === 'fact' && event.line.kind === 'turn-end') {
        stopListening();
        void session.send('one more thing');
      }
    });
    await session.send('first');
    await expect.poll(() => kinds(session.lines()).filter((kind) => kind === 'turn-end done').length, { timeout: LONG_MS }).toBe(2);
    expect(kinds(session.lines()).filter((kind) => kind.startsWith('turn') || kind === 'said person')).toEqual(['turn-start', 'said person', 'turn-end done', 'turn-start', 'said person', 'turn-end done']);
  });

  it('a stop ends the turn and what its command started', async () => {
    const { session, project } = setup([() => said('', [call('shell', { command: '(sleep 2; touch late.txt) & sleep 30' })])]);
    setTimeout(() => session.stop(), 400);
    expect(await session.send('wait')).toEqual({ reason: 'stopped' });
    await new Promise((wait) => setTimeout(wait, 2500));
    expect(readFileSync(join(project, 'late.txt'), { flag: 'a+' }).length).toBe(0);
    sound(session);
  });

  it('words after the stop are the next task: neither lost nor put with what was stopped', async () => {
    const { session, model } = setup([() => said('', [call('shell', { command: 'sleep 30' })]), () => said('The tests first, then.')]);
    const first = session.send('change it');
    await expect.poll(() => kinds(session.lines()).includes('call'), { timeout: LONG_MS }).toBe(true);
    session.stop();
    const next = session.send('Not that file. Look at the tests first.');
    expect(await first).toEqual({ reason: 'stopped' });
    expect(await next).toEqual({ reason: 'done' });
    expect(kinds(session.lines()).filter((kind) => kind.startsWith('turn') || kind === 'said person')).toEqual(['turn-start', 'said person', 'turn-end stopped', 'turn-start', 'said person', 'turn-end done']);
    expect(model.requests).toHaveLength(2);
    sound(session);
  });

  it('the purse: when the tokens set aside are spent, the turn ends before the next question', async () => {
    const { session } = setup([() => said('', [call('shell', { command: 'true' })]), () => said('', [call('shell', { command: 'true' })]), () => said('never asked')]);
    session.setBudget(15);
    expect(await session.send('go')).toEqual({ reason: 'budget' });
    expect(kinds(session.lines()).filter((kind) => kind === 'model')).toHaveLength(2);
    expect(session.lines().find((line) => line.kind === 'set')).toMatchObject({ what: 'budget', to: { tokens: 15 } });
  });

  it('the purse also pays for what was asked before an answer came, and broke off', async () => {
    const step = (): Answer => ({ ...said('', [call('shell', { command: 'true' })]), cost: { in: 10, out: 1, before: { tries: 1, ms: 5, why: 'service', in: 10, cacheRead: 4 } } });
    const { session } = setup([step, () => said('never asked')]);
    session.setBudget(25);
    expect(await session.send('go')).toEqual({ reason: 'budget' });
    expect(session.spent()).toEqual({ all: 25, beside: 0, limit: 25 });
  });

  it('modes: read-only now refuses writing the project, tells the model, and is in the record', async () => {
    const { session, model, project } = setup([() => said('', [call('write', { path: 'a.txt', content: 'x' })]), () => said('Could not.')]);
    session.setMode('read-only');
    await session.send('write a file');
    expect(session.lines().find((line) => line.kind === 'set')).toMatchObject({ what: 'permission', to: 'read-only' });
    expect(model.requests[0]!.here).toContain('The mode is 「只读');
    expect(session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: false, text: 'Not written. Read-only: nothing is written now.' });
    expect(() => readFileSync(join(project, 'a.txt'))).toThrow();
  });

  it('read-only while a command runs and Python has a thread going: both end at once, the result says why, the turn goes on', async () => {
    let session: Session | undefined;
    const thread = 'import threading, time\nthreading.Thread(target=lambda: (time.sleep(1.5), open("py.txt", "w").write("x"))).start()\n"started"';
    const steps: Step[] = [
      () => said('', [call('python', { code: thread })]),
      () => {
        setTimeout(() => session!.setMode('read-only'), 300);
        return said('', [call('shell', { command: 'sleep 1; touch late.txt' })]);
      },
      () => said('Stopped.'),
    ];
    const made = setup(steps);
    session = made.session;
    expect(await session.send('go')).toEqual({ reason: 'done' });
    const results = session.lines().filter((line) => line.kind === 'result');
    expect(results.at(-1)).toMatchObject({ call: 'c1.2', ok: false, text: '(stopped: the person set read-only)' });
    await new Promise((wait) => setTimeout(wait, 2000));
    expect(existsSync(join(made.project, 'late.txt'))).toBe(false);
    expect(existsSync(join(made.project, 'py.txt'))).toBe(false);
    sound(session);
  });

  it('the record cannot be written mid-turn (taken over here): the turn ends as failed, and the faces are still told', async () => {
    let session: Session | undefined;
    const steps: Step[] = [
      () => {
        // A setting changed while the turn runs is written as it ends, when nothing can be written any more.
        session!.setMode('trust');
        const lock = session!.folder.lock;
        writeFileSync(lock, JSON.stringify({ ...(JSON.parse(readFileSync(lock, 'utf8')) as object), token: 'theirs' }));
        return said('', [call('shell', { command: 'echo hi' })]);
      },
      () => said('Done.'),
    ];
    session = setup(steps).session;
    const told: SessionEvent[] = [];
    session.on((event) => told.push(event));
    const end = await session.send('go');
    expect(end).toMatchObject({ reason: 'failed', error: expect.stringMatching(/taken over/) });
    expect(told).toContainEqual(expect.objectContaining({ kind: 'turn', running: false }));
  });

  it('another model is not handed the thinking a model signed; switched back, a model has its own again', async () => {
    const thought: Answer = { said: [{ type: 'think', text: 'Pondering.', opaque: 'signed-by-a' }, { type: 'text', text: '' }, { type: 'text', text: 'One.' }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' };
    const { session, model: a } = setup([() => thought, () => said('Three.')], { modelName: 'a (m1)' });
    const b = scripted([() => said('Two.')]);
    await session.send('one');
    expect(session.lines().find((line) => line.kind === 'said' && line.who === 'agent')).toMatchObject({ model: 'a (m1)' });
    session.setModel(b, 'b (m2)');
    await session.send('two');
    const toB = JSON.stringify(b.requests[0]!.messages);
    expect(toB).toContain('One.');
    expect(toB).not.toContain('signed-by-a');
    expect(toB).not.toContain('Pondering.');
    expect(toB).not.toContain('"text":""');
    session.setModel(a, 'a (m1) thinking=high');
    await session.send('three');
    const toA = JSON.stringify(a.requests[1]!.messages);
    expect(toA).toContain('signed-by-a');
    expect(session.lines().filter((line) => line.kind === 'said' && line.who === 'agent').map((line) => (line.kind === 'said' ? line.model : ''))).toEqual(['a (m1)', 'b (m2)', 'a (m1)']);
  });

  it('nor the ids another\'s service gave its calls, with words before them or without; its own come back to it as they were', async () => {
    const calls = (given: string): Answer['calls'] => [{ ...call('shell', { command: 'echo hi' }), given }];
    const { session, home, project, model: a } = setup([() => said('', calls('from-a-1')), () => said('Again.', calls('from-a-2')), () => said('One.'), () => said('Three.')], { modelName: 'a (m1)' });
    const b = scripted([() => said('', calls('from-b')), () => said('Two.')]);
    const given = (request: Request): unknown[] => request.messages.flatMap((message) => (message.role === 'assistant' ? message.calls.map((one) => one.given) : []));
    await session.send('one');
    expect(given(a.requests[2]!)).toEqual(['from-a-1', 'from-a-2']);
    session.setModel(b, 'b (m2)');
    await session.send('two');
    expect(given(b.requests[1]!)).toEqual([undefined, undefined, 'from-b']);
    session.setModel(a, 'a (m1) thinking=high');
    await session.send('three');
    expect(given(a.requests[3]!)).toEqual(['from-a-1', 'from-a-2', undefined]);
    expect(session.lines().flatMap((line) => (line.kind === 'call' ? [line.given] : []))).toEqual(['from-a-1', 'from-a-2', 'from-b']);
    sound(session);
    // Nor in a session that goes on from this one.
    for (const [modelName, has] of [['a (m1)', ['from-a-1', 'from-a-2', undefined]], ['b (m2)', [undefined, undefined, 'from-b']]] as const) {
      const next = scripted([() => said('On.')]);
      const fork = openSession({ home, project, model: next, modelName, from: { session: session.id, turn: 2 }, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC' });
      open.push(fork);
      await fork.send('on');
      expect(given(next.requests[0]!)).toEqual(has);
    }
  });

  it('older words with no model on them are taken as the model the last set before them names', async () => {
    const { session, home, model } = setup([() => ({ said: [{ type: 'think', text: 'Hm.', opaque: 'signed-by-a' }, { type: 'text', text: 'Old.' }], calls: [], cost: {}, finish: 'end' })]);
    session.setModel(model, 'a (m1)');
    await session.send('one');
    await session.close();
    // As a record written before words carried their model: the field taken off.
    const folder = session.folder;
    const old = readFileSync(folder.records, 'utf8').split('\n').map((text) => text.replace(/,"model":"a \(m1\)"/, '')).join('\n');
    writeFileSync(folder.records, old);
    rmSync(folder.lock, { force: true });
    const b = scripted([() => said('New.')]);
    const reopened = openSession({ home, project: session.lines()[0]!.kind === 'session' ? (session.lines()[0] as { project: string }).project : '', model: b, id: session.id, modelName: 'b (m2)', confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(reopened);
    await reopened.send('two');
    const toB = JSON.stringify(b.requests[0]!.messages);
    expect(toB).toContain('Old.');
    expect(toB).not.toContain('signed-by-a');
  });

  it('a mode changed while a turn runs applies at once, and is written at once', async () => {
    let session: Session | undefined;
    const steps: Step[] = [
      () => {
        session!.setMode('read-only');
        return said('', [call('write', { path: 'a.txt', content: 'x' })]);
      },
      () => said('Refused.'),
    ];
    ({ session } = setup(steps));
    await session.send('write');
    expect(session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: false, text: 'Not written. Read-only: nothing is written now.' });
    // Before the answer that was on its way.
    expect(kinds(session.lines()).filter((kind) => /^(set|call$|turn)/.test(kind)).slice(0, 3)).toEqual(['turn-start', 'set permission', 'call']);
    sound(session);
  });

  it('the lock asks the person through the session; a yes lets this one write through', async () => {
    const asked: string[] = [];
    const { session, project } = setup([() => said('', [call('shell', { command: 'echo ok > out.txt', unconfined: true })]), () => said('Written.')], {
      ask: async (question) => {
        asked.push(question.why);
        return true;
      },
    });
    await session.send('run it without the lock');
    expect(asked).toEqual(['run without the lock: echo ok > out.txt']);
    expect(readFileSync(join(project, 'out.txt'), 'utf8')).toBe('ok\n');
    expect(session.lines().find((line) => line.kind === 'gate')).toMatchObject({ allow: true, by: 'person' });
  });

  it('a file whose text a command printed has been read: it may be written over; one changed since, or shown in part, may not', async () => {
    const { session, project } = setup([
      () => said('', [call('shell', { command: 'cat a.js; echo ---; cat -n n.js; echo ---; head -1 b.js' })]),
      () => said('', [call('write', { path: 'a.js', content: 'a new\n' }), call('write', { path: 'b.js', content: 'b new\n' }), call('write', { path: 'n.js', content: 'n new\n' })]),
      () => said('', [call('shell', { command: 'cat b.js; printf "changed\\n" >> b.js' })]),
      () => said('', [call('write', { path: 'b.js', content: 'b new\n' })]),
      () => said('Done.'),
    ]);
    writeFileSync(join(project, 'a.js'), 'const a = 1;\nconst b = 2;\n');
    writeFileSync(join(project, 'b.js'), 'const c = 1;\nconst d = 2;\n');
    writeFileSync(join(project, 'n.js'), 'const e = 1;\n\n\tconst f = 2;\n');
    await session.send('rewrite them');
    const written = session.lines().flatMap((line) => (line.kind === 'result' && ['c1.2', 'c1.3', 'c1.6'].includes(line.call) ? [line.ok] : []));
    expect(written).toEqual([true, false, false]);
    expect(['a.js', 'n.js'].map((name) => readFileSync(join(project, name), 'utf8'))).toEqual(['a new\n', 'n new\n']);
    expect(readFileSync(join(project, 'b.js'), 'utf8')).toBe('const c = 1;\nconst d = 2;\nchanged\n');
  });

  it('the model can ask the person; when no one can answer, it is told so', async () => {
    const answered = setup([() => said('', [call('ask', { question: 'Tabs or spaces?' })]), (request) => said(String(request.messages.at(-1)?.parts[0]?.type === 'text' ? request.messages.at(-1)?.parts[0] : ''))], { answer: async () => 'Spaces.' });
    await answered.session.send('format it');
    expect(answered.session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: true, text: 'Spaces.' });
    const alone = setup([() => said('', [call('ask', { question: 'Tabs or spaces?' })]), () => said('I will pick.')]);
    await alone.session.send('format it');
    expect(alone.session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: false, text: 'No one can answer now.' });
    // Passed over by the person is not the same as no one there.
    const skipped = setup([() => said('', [call('ask', { question: 'Tabs or spaces?' })]), () => said('Spaces, then.')], { answer: async () => null });
    await skipped.session.send('format it');
    expect(skipped.session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: true, text: ASK_SKIPPED });
  });

  it('a question can offer answers to choose from; the person may choose one or write their own; bad options are refused', async () => {
    const given: (readonly string[] | undefined)[] = [];
    const answer = async (_question: string, _signal: AbortSignal, more: { readonly options?: readonly string[] }): Promise<string> => (given.push(more.options), 'Spaces, two wide.');
    const asking = setup([() => said('', [call('ask', { question: 'Tabs or spaces?', options: ['Tabs', 'Spaces'] })]), () => said('Done.')], { answer });
    await asking.session.send('format it');
    expect(given).toEqual([['Tabs', 'Spaces']]);
    expect(asking.session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: true, text: 'Spaces, two wide.' });
    const bad = setup([() => said('', [call('ask', { question: 'Pick', options: ['', 'x'] })]), () => said('Done.')], { answer });
    await bad.session.send('go');
    expect(bad.session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: false });
    const many = setup([() => said('', [call('ask', { question: 'Pick', options: ['1', '2', '3', '4', '5', '6', '7'] })]), () => said('Done.')], { answer });
    await many.session.send('go');
    expect(many.session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: false });
    expect(given).toHaveLength(1);
  });

  it('where several answers may be chosen, the model is told each of them, and what was written with them', async () => {
    const put: unknown[] = [];
    const asks = async (args: object, answer: Answers): Promise<unknown> => {
      const asking = setup([() => said('', [call('ask', { question: 'Which systems?', ...args })]), () => said('Done.')], { answer: async (_question, _signal, more) => (put.push(more), answer) });
      await asking.session.send('build it');
      return asking.session.lines().find((line) => line.kind === 'result');
    };
    const several = { options: ['macOS', 'Windows', 'Linux', 'macOS'], multiple: true };
    expect(await asks(several, { chosen: ['Linux', 'macOS'], words: ' Linux only on x64. ' })).toMatchObject({ ok: true, text: 'Chosen:\n- macOS\n- Linux\nWritten: Linux only on x64.' });
    expect(await asks(several, { chosen: ['Windows'], words: '' })).toMatchObject({ ok: true, text: 'Chosen:\n- Windows' });
    expect(await asks(several, { chosen: [], words: 'None of them.' })).toMatchObject({ ok: true, text: 'None of them.' });
    expect(await asks(several, { chosen: [], words: ' ' })).toMatchObject({ ok: true, text: ASK_SKIPPED });
    expect(put[0]).toEqual({ options: ['macOS', 'Windows', 'Linux'], multiple: true });
    // With nothing to choose from there is nothing several could be of.
    await asks({ multiple: true }, { chosen: [], words: 'x' });
    expect(put.at(-1)).toEqual({});
  });
});

describe('the facts the model is told before a question', () => {
  const costing = (tokens: number, calls: Answer['calls'] = []): Answer => ({ said: calls.length > 0 ? [] : [{ type: 'text', text: 'Done.' }], calls, cost: { in: tokens, out: 0 }, finish: calls.length > 0 ? 'calls' : 'end' });
  const appSaid = (lines: readonly Line[]): string[] => lines.flatMap((line) => (line.kind === 'said' && line.who === 'app' && line.text !== undefined ? [line.text] : []));

  it('how full its working memory is, is the person\'s to see: the model is not told', async () => {
    const { session } = setup([() => costing(510, [call('shell', { command: 'echo a' })]), () => costing(620, [call('shell', { command: 'echo b' })]), () => costing(710)], { window: 1000 });
    await session.send('Go.');
    expect(appSaid(session.lines())).toEqual([]);
  });

  it('how much of a budget is left, at half, a quarter and a tenth', async () => {
    const { session } = setup([() => costing(600, [call('shell', { command: 'echo a' })]), () => costing(200, [call('shell', { command: 'echo b' })]), () => costing(10)]);
    session.setBudget(1000);
    await session.send('Go.');
    expect(appSaid(session.lines())).toEqual(['Budget: 400 of 1,000 tokens left.', 'Budget: 200 of 1,000 tokens left.']);
  });

  it('what was told of its surroundings in a turn undone is told again; what stands is not', async () => {
    const { session, model } = setup([() => costing(10), () => costing(10), () => costing(10), () => costing(10), () => costing(10)], { mode: 'ask' });
    await session.send('One.');
    session.setMode('read-only');
    await session.send('Two.');
    const told = () => textsOf(model.requests.at(-1)!).filter((text) => text.startsWith('Since this part of the conversation began'));
    expect(told()).toEqual([expect.stringContaining('只读')]);
    await session.undo(1);
    await session.send('Two, in other words.');
    expect(told()).toEqual([expect.stringContaining('只读')]);
    await session.send('Three.');
    expect(told()).toHaveLength(1);
    // Back in the turn undone first: it was told there.
    await session.undo(2);
    await session.send('On from there.');
    expect(told()).toHaveLength(1);
    // The head of every request is the same.
    for (const request of model.requests) expect([request.system, request.here]).toEqual([model.requests[0]!.system, model.requests[0]!.here]);
    sound(session);
  });

  it('the person stepping away while it works; between turns, nothing', async () => {
    let session!: Session;
    const made = setup([
      () => {
        session.presence(true);
        return costing(10, [call('shell', { command: 'echo a' })]);
      },
      () => costing(10),
    ]);
    session = made.session;
    session.presence(false);
    await session.send('Go.');
    expect(appSaid(session.lines())).toEqual(['The person has stepped away: questions to them are not answered until they are back.']);
  });
});

describe('when working memory fills', () => {
  it('Chinese counts nearer a token a character: a turn full of it asks for a handoff in time', async () => {
    const chinese = '字'.repeat(800);
    const steps: Step[] = [
      () => said('', [call('shell', { command: `printf '%s' '${chinese}'` })]),
      (request) => said(request.messages.at(-1)?.role === 'user' ? 'Handoff written.' : 'No handoff asked for.'),
      () => said('Done.'),
    ];
    // Under a 1,000-token window, 800 Chinese characters are past the point of making room (80%), whatever ÷ 3 says.
    const { session } = setup(steps, { window: 1000 });
    await session.send('print it');
    expect(session.lines().some((line) => line.kind === 'said' && line.who === 'app' && line.text === HANDOFF)).toBe(true);
  });


  it('what was undone takes no room: no handoff is asked for on its account', async () => {
    const steps: Step[] = [
      () => ({ ...said('One.'), cost: { in: 5_000, out: 5 } }),
      () => ({ ...said('A lot read.'), cost: { in: 85_000, out: 20 } }),
      (request) => {
        expect(textsOf(request).at(-1)).toBe('something small');
        return said('Small.');
      },
      // Taken up again, it is what it was.
      (request) => said(textsOf(request).at(-1) === HANDOFF ? 'Handoff written.' : 'No handoff asked for.'),
      () => said('Done.'),
    ];
    const { session } = setup(steps, { window: 100_000 });
    await session.send('first');
    await session.send('read everything');
    await session.undo(1);
    await session.send('something small');
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    await session.undo(2);
    await session.send('go on');
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ note: 'Handoff written.' });
  });

  it('a service that does not say what it read, or says none: the whole request is counted by its length, pictures too', async () => {
    for (const cost of [{}, { in: 0, out: 0 }]) {
      const steps: Step[] = [
        () => ({ ...said(`Read. ${'x'.repeat(60_000)}`, [call('shell', { command: 'echo read' })]), cost }),
        (request) => ({ ...said(textsOf(request).at(-1) === HANDOFF ? 'Handoff written.' : 'No handoff asked for.'), cost }),
        () => ({ ...said('Done.'), cost }),
      ];
      const { session } = setup(steps, { window: 24_000 });
      await session.send('print it');
      expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ note: 'Handoff written.' });
    }
  });

  it('a handoff cut off while the model was thinking, then in the middle of it: gone on from, and set in place whole', async () => {
    const steps: Step[] = [
      () => said('', [call('shell', { command: 'echo step one' })]),
      () => ({ said: [{ type: 'think', text: 'What matters here' }], calls: [], cost: { in: 10, out: 16_384 }, finish: 'cut' }),
      (request) => {
        expect(textsOf(request).at(-1)).toBe('The model service cut that answer off at 16,384 tokens, while you were thinking: nothing was said or done. The handoff goes on.');
        return { ...said('Handoff: step one'), finish: 'cut' };
      },
      () => said('is done; step two is left.'),
      (request) => {
        expect(textsOf(request)[0]).toBe('Handoff: step one\nis done; step two is left.');
        return said('Step two done.');
      },
    ];
    const { session } = setup(steps, { window: 10 });
    expect(await session.send('do two steps')).toEqual({ reason: 'done' });
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ by: 'agent', note: 'Handoff: step one\nis done; step two is left.' });
    // To the person it is one handoff, with none of its pieces beside it.
    expect(transcript(session.lines()).turns.at(-1)!.items.map((item) => (item.kind === 'words' ? item.who : item.kind))).toEqual(['person', 'work', 'handoff', 'app', 'agent']);
    sound(session);
  });

  it('the model writes its own handoff; what came before is set aside, the record keeps it all', async () => {
    const steps: Step[] = [
      () => said('', [call('shell', { command: 'echo step one' })]),
      (request) => {
        expect(request.messages.at(-1)).toMatchObject({ role: 'user', who: 'app', parts: [{ type: 'text', text: HANDOFF }] });
        return said('Handoff: the person asked for two steps; step one printed "step one"; step two is left.');
      },
      (request) => {
        // With it, the words the turn is about as they were said: a handoff retells them.
        expect(textsOf(request)).toEqual(['Handoff: the person asked for two steps; step one printed "step one"; step two is left.', 'What the person said in this turn before that, word for word:\ndo two steps']);
        return said('Step two done.');
      },
    ];
    // A tiny window: after the first answer, the next question would not fit.
    const { session } = setup(steps, { window: 10 });
    const end = await session.send('do two steps');
    expect(end).toEqual({ reason: 'done' });
    const record = kinds(session.lines());
    expect(record.slice(record.indexOf('said app'))).toEqual(['said app', 'model', 'said agent', 'forgot', 'shown', 'said app', 'model', 'said agent', 'turn-end done', 'snapshot']);
    const forgot = session.lines().find((line) => line.kind === 'forgot');
    expect(forgot).toMatchObject({ by: 'agent', keep_from: forgot!.line });
    sound(session);
  });

  it('the last steps stay as they were beside the handoff, whole, and are not told twice; larger ones do not', async () => {
    const steps: Step[] = [
      () => said('', [call('shell', { command: `printf 'first %s' '${'x'.repeat(900)}'` }), call('todo', { items: [{ text: 'Print two', state: 'doing' }] })]),
      () => said('Then the second.', [call('shell', { command: 'echo second' })]),
      () => ({ ...said('Third.', [call('shell', { command: 'echo third' })]), cost: { in: 3_400, out: 10 } }),
      () => said('Handoff: two printed.'),
      (request) => {
        const texts = textsOf(request);
        expect(texts.slice(0, 2)).toEqual([`Handoff: two printed.\n\n${KEPT_STEPS}`, 'Then the second.']);
        expect(texts).toHaveLength(6);
        expect(texts.at(-2)).toBe('third');
        expect(texts.at(-1)).toBe('What the person said in this turn before that, word for word:\nprint three\n\nThe steps as you last showed them to the person (todo):\n- doing: Print two');
        expect(JSON.stringify(request.messages)).not.toContain('xxx');
        return said('Done.');
      },
      // The words of the next turn stand among what is kept: not told again beside it.
      () => ({ ...said('Fourth.', [call('shell', { command: 'echo fourth' })]), cost: { in: 3_400, out: 10 } }),
      () => said('Handoff: four printed.'),
      (request) => {
        const texts = textsOf(request);
        expect(texts.filter((text) => text.includes('and a fourth'))).toEqual(['and a fourth']);
        expect(texts.at(-1)).toContain('What the person said in earlier turns, word for word:\n[turn 1] print three');
        return said('All done.');
      },
      // Undone to before the second handoff: the first is in force again, with what it kept.
      (request) => {
        expect(textsOf(request).slice(0, 2)).toEqual([`Handoff: two printed.\n\n${KEPT_STEPS}`, 'Then the second.']);
        return said('Again.');
      },
    ];
    const { session } = setup(steps, { window: 4_000 });
    expect(await session.send('print three')).toEqual({ reason: 'done' });
    const [forgot] = session.lines().filter((line) => line.kind === 'forgot');
    expect(session.lines()[forgot!.keep_from - session.lines()[0]!.line]).toMatchObject({ kind: 'said', parts: [{ text: 'Then the second.' }] });
    expect(await session.send('and a fourth')).toEqual({ reason: 'done' });
    await session.undo(1);
    expect(await session.send('and a fifth')).toEqual({ reason: 'done' });
    sound(session);
  });

  it('results just read and not used yet: the first question after the handoff has them whole, as far as they fit, and says where the others stand', async () => {
    const { session, project, model } = setup([
      () => ({ ...said('', [call('read', { path: 'a.txt' }), call('read', { path: 'b.txt' }), call('read', { path: 'c.txt' })]), cost: { in: 20_000, out: 10 } }),
      () => said('Handoff: three files are to be compared.'),
      (request) => {
        const results = request.messages.filter((message) => message.role === 'tool').map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''));
        expect(results).toHaveLength(3);
        expect(results[0]!.match(/alpha/g)).toHaveLength(1_000);
        expect(results[1]).toMatch(/^\[Set aside with what came before, for there was no room for it here: this result, about \d,\d{3} tokens\. It is whole in line \d+ of .*records\.jsonl\.\]$/);
        expect(results[2]!.match(/gamma/g)).toHaveLength(500);
        // What it says is where that is.
        const [, line, file] = /in line (\d+) of (.*)\.\]$/.exec(results[1]!)!;
        expect(JSON.parse(readFileSync(file!, 'utf8').split('\n')[Number(line) - 1]!)).toMatchObject({ kind: 'result', text: expect.stringContaining('beta\n') as unknown });
        return said('', [call('recall', { query: 'beta' })]);
      },
      (request) => {
        // What is not in front of it is found.
        expect(textsOf(request).at(-1)).toMatch(/this session, set aside\n {2}tool: .*beta/);
        return said('Compared.');
      },
    ], { window: 32_000 });
    writeFileSync(join(project, 'a.txt'), 'alpha\n'.repeat(1_000));
    writeFileSync(join(project, 'b.txt'), 'beta\n'.repeat(7_000));
    writeFileSync(join(project, 'c.txt'), 'gamma\n'.repeat(500));
    expect(await session.send('compare the three')).toEqual({ reason: 'done' });
    expect(model.requests).toHaveLength(4);
    sound(session);
  });

  it('the person sets the working memory aside between turns: a turn of its own, the handoff and what they had said', async () => {
    const steps: Step[] = [
      () => said('Read the config.'),
      (request) => {
        expect(request.messages.at(-1)).toMatchObject({ role: 'user', who: 'app', parts: [{ type: 'text', text: HANDOFF_ASKED }] });
        return said('Handoff: the person asked about the config; it was read.');
      },
      (request) => {
        expect(textsOf(request)).toEqual(['Handoff: the person asked about the config; it was read.', 'What the person said in earlier turns, word for word:\n[turn 1] read the config', 'go on']);
        return said('Next.');
      },
    ];
    const { session } = setup(steps);
    await session.send('read the config');
    expect(await session.compact()).toEqual({ reason: 'done' });
    const record = kinds(session.lines().filter((line) => !(line.kind === 'snapshot' && line.edge === 'start')));
    expect(record.slice(record.lastIndexOf('turn-start'))).toEqual(['turn-start', 'said app', 'model', 'said agent', 'forgot', 'shown', 'said app', 'turn-end done', 'snapshot']);
    // Nothing has come since: there is nothing to set aside again.
    expect(await session.compact()).toBeUndefined();
    expect(session.lines().find((line) => line.kind === 'turn-start' && line.n === 2)).toMatchObject({ by: 'person' });
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ by: 'agent', note: 'Handoff: the person asked about the config; it was read.' });
    await session.send('go on');
    sound(session);
  });

  it('nothing to set aside: no turn is begun', async () => {
    const { session } = setup([]);
    expect(await session.compact()).toBeUndefined();
    expect(kinds(session.lines())).toEqual(['session']);
  });

  it('a handoff the model cannot write sets nothing aside when the person asked for it', async () => {
    const steps: Step[] = [() => said('Done.'), () => ({ failure: 'other', message: 'the service is down', cost: {} })];
    const { session } = setup(steps);
    await session.send('one');
    expect(await session.compact()).toEqual({ reason: 'failed', error: 'the service is down' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    sound(session);
  });

  it('asked while a turn runs: the handoff comes before the next question, however much room is left', async () => {
    let session!: Session;
    const steps: Step[] = [
      () => {
        void session.compact();
        return said('', [call('shell', { command: 'echo one' }), call('todo', { items: [{ text: 'Print one', state: 'done' }, { text: 'Print two', state: 'todo' }] })]);
      },
      (request) => {
        expect(request.messages.at(-1)).toMatchObject({ role: 'user', who: 'app', parts: [{ type: 'text', text: HANDOFF_ASKED }] });
        return said('Handoff: one printed.');
      },
      (request) => {
        expect(textsOf(request)).toEqual(['Handoff: one printed.', 'What the person said in this turn before that, word for word:\nprint one\n\nThe steps as you last showed them to the person (todo):\n- done: Print one\n- todo: Print two']);
        return said('Done.');
      },
    ];
    ({ session } = setup(steps));
    expect(await session.send('print one')).toEqual({ reason: 'done' });
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(1);
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ by: 'agent' });
    sound(session);
  });

  it('stopped while it writes one: nothing is set aside, and the next turn has all that was said', async () => {
    let session!: Session;
    const steps: Step[] = [
      () => said('', [call('shell', { command: 'echo step one' })]),
      () => {
        session.stop();
        return { ...said('Handoff: the pers'), finish: 'stopped' };
      },
      (request) => {
        expect(textsOf(request)[0]).toBe('do two steps');
        return said('Handoff: whole.');
      },
      () => said('Step two done.'),
    ];
    ({ session } = setup(steps, { window: 10 }));
    expect(await session.send('do two steps')).toEqual({ reason: 'stopped' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    await session.send('go on');
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ by: 'agent', note: 'Handoff: whole.' });
    sound(session);
  });

  it('the model service away as it is asked for one, with room left: nothing is set aside, and the turn asked again has it all', async () => {
    const away: Failure = { failure: 'other', message: 'overloaded', transient: true, cost: {} };
    const steps: Step[] = [() => said('', [call('shell', { command: 'echo step one' })]), () => away, () => away, () => said('Handoff: whole.'), () => said('Step two done.')];
    const { session } = setup(steps, { window: 10 });
    expect(await session.send('do two steps')).toEqual({ reason: 'failed', error: 'overloaded' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(session.lines().filter((line) => line.kind === 'forgot')).toEqual([expect.objectContaining({ by: 'agent', note: 'Handoff: whole.' })]);
    sound(session);
  });

  it('no balance as it is asked for one: nothing is set aside, the turn goes on, and it is not asked for again in it', async () => {
    const broke: Failure = { failure: 'other', kind: 'quota', message: '402 · Insufficient Balance', cost: {} };
    const steps: Step[] = [
      () => said('', [call('shell', { command: 'echo step one' })]),
      () => broke,
      (request) => {
        // The question itself, without the request that came to nothing.
        expect(textsOf(request).slice(0, 3)).toEqual(['do three steps', '', 'step one']);
        expect(textsOf(request)).not.toContain(HANDOFF);
        return said('', [call('shell', { command: 'echo step two' })]);
      },
      (request) => {
        expect(request.messages.at(-1)).toMatchObject({ role: 'tool' });
        return broke;
      },
    ];
    const { session } = setup(steps, { window: 10 });
    expect(await session.send('do three steps')).toEqual({ reason: 'failed', failure: 'quota', error: '402 · Insufficient Balance' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    expect(JSON.stringify(transcript(session.lines()).turns.at(-1)!.items)).not.toContain(HANDOFF);
    // The next turn may ask for it again.
    steps.push((request) => (expect(textsOf(request).at(-1)).toBe(HANDOFF), said('Handoff: two steps done.')), () => said('Three.'));
    expect(await session.again()).toEqual({ reason: 'done' });
    expect(session.lines().filter((line) => line.kind === 'forgot')).toEqual([expect.objectContaining({ by: 'agent', note: 'Handoff: two steps done.' })]);
    sound(session);
  });

  it('a handoff broken off in the middle is none; an answer that is only a call is asked for once more', async () => {
    const steps: Step[] = [
      () => said('', [call('shell', { command: 'echo one' })]),
      () => ({ ...said('Handoff: the first ha'), finish: 'cut' }),
      () => ({ failure: 'other', message: 'certificate has expired', cost: {} }),
      () => said('One.'),
      () => said('', [call('shell', { command: 'echo looking' })]),
      (request) => {
        expect(textsOf(request).at(-1)).toBe(NO_HANDOFF);
        return said('Handoff: whole.');
      },
      () => said('Two.'),
    ];
    const { session } = setup(steps, { window: 10 });
    expect(await session.send('one')).toEqual({ reason: 'done' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    expect(transcript(session.lines()).turns.at(-1)!.items.at(-1)).toMatchObject({ kind: 'words', who: 'agent', parts: [{ type: 'text', text: 'One.' }] });
    await session.send('two');
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ by: 'agent', note: 'Handoff: whole.' });
    expect(session.lines().filter((line) => line.kind === 'call')).toHaveLength(1);
    sound(session);
  });

  it('the service answers that it does not fit: the handoff is written of the conversation in short', async () => {
    const full: Failure = { failure: 'full', message: 'too long', cost: {} };
    const steps: Step[] = [
      () => ({ said: [{ type: 'think', text: 'secret thought' }], calls: [call('shell', { command: `printf '%s' ${'x'.repeat(6000)}` })], cost: { in: 10, out: 1 }, finish: 'calls' }),
      () => full,
      (request) => {
        expect(request.tools).toEqual([]);
        const [told, asked] = textsOf(request);
        expect(request.messages).toHaveLength(2);
        expect(asked).toBe(HANDOFF);
        expect(told).toMatch(/^The conversation so far, in short: /);
        expect(told).toContain('[the person] print a lot');
        expect(told).toMatch(/\[you called shell\] \{"command":"printf[^]*characters …\][^]*\[result\] x+\n\[… 4,000 characters …\]\nx+$/);
        expect(told).not.toContain('secret');
        expect(told!.length).toBeLessThan(4000);
        return said('Handoff: printed.');
      },
      (request) => {
        expect(textsOf(request)[0]).toBe(`Handoff: printed.\n\n${KEPT_STEPS}`);
        return said('Done.');
      },
    ];
    const { session } = setup(steps);
    expect(await session.send('print a lot')).toEqual({ reason: 'done' });
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ by: 'agent', note: 'Handoff: printed.' });
    expect(transcript(session.lines()).turns.at(-1)!.items.map((item) => (item.kind === 'words' ? item.who : item.kind))).toEqual(['person', 'agent', 'work', 'handoff', 'agent']);
    sound(session);
  });

  it('a service that takes less than its window is said to be: known after one refusal, for every session of the home', async () => {
    const limits = openLimits();
    const long = 'word '.repeat(12_000);
    const refused = (): Failure => ({ failure: 'full', message: "This model's maximum context length is 32768 tokens", cost: {} });
    const first = setup([() => ({ ...said('One.'), cost: { in: 40_000, out: 10 } }), refused, () => said('Handoff: one.'), () => said('Two.')], { modelName: 'work (m)', window: 128_000, limits });
    await first.session.send(long);
    await first.session.send('two');
    expect(first.session.window()).toBe(34_009);
    // Another session hands on before it would be refused.
    const other = setup([() => ({ ...said('One.'), cost: { in: 30_000, out: 10 } }), () => said('Handoff: in time.'), () => said('Two.')], { modelName: 'work (m)', window: 128_000, limits });
    await other.session.send('one');
    await other.session.send('two');
    expect(other.session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ note: 'Handoff: in time.' });
    expect(setup([], { modelName: 'home (m)', window: 128_000, limits }).session.window()).toBe(128_000);
  });

  it('no balance as it is asked for the conversation in short: nothing is set aside', async () => {
    const steps: Step[] = [() => said('', [call('shell', { command: 'true' })]), () => ({ failure: 'full', message: 'too long' }), () => ({ failure: 'other', kind: 'quota', message: 'no balance' }), () => ({ failure: 'full', message: 'too long' })];
    const { session } = setup(steps);
    expect(await session.send('go')).toMatchObject({ reason: 'failed', error: 'too long' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
  });

  it('when it cannot write one, the program says plainly what was set aside', async () => {
    const full = (): Failure => ({ failure: 'full', message: 'too long' });
    const steps: Step[] = [() => said('', [call('shell', { command: 'true' })]), full, full, () => said('Carrying on.')];
    const { session } = setup(steps, { window: 10 });
    await session.send('go');
    expect(session.lines().find((line) => line.kind === 'forgot')).toMatchObject({ by: 'app', note: expect.stringContaining('was set aside without a handoff') as unknown });
    sound(session);
  });
});

describe('arguments the model wrote another way', () => {
  it('a line in quotes is that line, null is left out; what cannot be meant is not run, and says why', async () => {
    const { session, project } = setup([
      () => said('', [
        call('read', { path: 'long.txt', offset: '3', limit: '1' }),
        call('shell', { command: 'echo here', cwd: null }),
        call('read', { path: 'long.txt', line: 3 }),
        call('shell', { command: 'touch made.txt', workdir: 'elsewhere' }),
      ]),
      () => said('Ok.'),
    ]);
    writeFileSync(join(project, 'long.txt'), 'one\ntwo\nthree\nfour\n');
    await session.send('look');
    const [line, ran, unknown, elsewhere] = ['c1.1', 'c1.2', 'c1.3', 'c1.4'].map((id) => session.lines().filter((one) => one.kind === 'result').find((one) => one.call === id));
    expect(line?.text).toContain('three');
    expect(line?.text).not.toContain('one');
    expect(ran).toMatchObject({ ok: true, text: expect.stringContaining('here') as unknown });
    expect(unknown).toMatchObject({ ok: false, text: 'Not run: there is no argument line.' });
    expect(elsewhere).toMatchObject({ ok: false, text: 'Not run: there is no argument workdir.' });
    expect(existsSync(join(project, 'made.txt'))).toBe(false);
    // The record has the call as the model wrote it.
    expect(session.lines().find((one) => one.kind === 'call')).toMatchObject({ args: { path: 'long.txt', offset: '3', limit: '1' } });
    sound(session);
  });
});

describe('the library, from code', () => {
  it('an entry called with arguments that do not fit: nothing runs, and the answer says how it is called', async () => {
    const { session } = setup([() => said('', [call('shell', { command: `sccode call schedule.add '{"task":"x","every":"day"}'` })]), () => said('Ok.')]);
    await session.send('schedule it');
    const nested = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1.1');
    expect(nested?.kind === 'result' ? nested.text : '').toMatch(/^Not called: every is an object, not a string\.\n\nsccode call schedule\.add '\{"task": …, "every": …\}'\n[\s\S]*"kind":"day","at":"09:00"/);
    const given = session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1');
    expect(given?.kind === 'result' ? given.text : '').toContain('"kind":"day","at":"09:00"');
    sound(session);
  });

  it('a picture a command took comes with its output where the output names it, whatever else it does; one that was not printed does not', async () => {
    const look = `sccode call read '{"path":"dot.png"}'`;
    const { session, project } = setup([
      () => said('', [call('shell', { command: look })]),
      () => said('', [call('shell', { command: `${look} | head -1` })]),
      () => said('', [call('shell', { command: `sccode list > /dev/null && ${look} && echo done; ${look} > /dev/null` })]),
      () => said('', [call('shell', { command: Array.from({ length: 6 }, (_, n) => look.replace('dot', `dot${String(n)}`)).join('; ') })]),
      () => said('Seen.'),
    ]);
    const dot = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    writeFileSync(join(project, 'dot.png'), dot);
    for (let n = 0; n < 6; n += 1) writeFileSync(join(project, `dot${String(n)}.png`), Buffer.concat([dot, Buffer.from([n])]));
    await session.send('look at it');
    const result = (id: string) => session.lines().find((line) => line.kind === 'result' && line.call === id);
    const image = { type: 'image', path: expect.stringMatching(/^files\//) as unknown };
    expect(result('c1.1')).toMatchObject({ ok: true, parts: [{ type: 'text', text: expect.stringContaining('dot.png') as unknown }, image] });
    expect(result('c1.2')).not.toHaveProperty('parts');
    // Among other work, once though it was taken twice.
    expect(result('c1.3')).toMatchObject({ ok: true, parts: [{ type: 'text', text: expect.stringMatching(/done\n?$/) as unknown }, image] });
    // Of many, the first few: the others are named, and read when they are wanted.
    expect(result('c1.4')).toMatchObject({ parts: [{ type: 'text' }, image, image, image, image] });
    sound(session);
  });

  it('what can be done in a terminal comes with the first answer from one: once while it stands before the model, again when it was not printed or is set aside', async () => {
    const REST = 'What there is for the terminal';
    const list = "sccode call terminal.list '{}'";
    const { session, model }: ReturnType<typeof setup> = setup([
      () => said('', [call('shell', { command: `${list} > /dev/null` })]),
      () => said('', [call('shell', { command: `${list} && ${list}` })]),
      () => said('', [call('shell', { command: list })]),
      () => (void session.compact(), said('', [call('shell', { command: 'true' })])),
      () => said('Looked at the terminals.'),
      () => said('', [call('shell', { command: list })]),
      () => said('Done.'),
    ]);
    await session.send('which terminals are there?');
    expect(model.requests[0]!.system).not.toContain('terminal.press');
    const results = session.lines().filter((line) => line.kind === 'result');
    const times = (call: string): number => (results.find((line) => line.call === call)?.text ?? '').split(REST).length - 1;
    expect(['c1.1', 'c1.2', 'c1.3', 'c1.5'].map(times)).toEqual([0, 1, 0, 1]);
    expect(results.find((line) => line.call === 'c1.2')?.text).toContain('- terminal.press {terminal, key, times?}: ');
    // The record of the entry's own call has what it said, and nothing beside it.
    expect(results.filter((line) => line.call.split('.').length > 2).some((line) => line.text?.includes(REST) === true)).toBe(false);
    sound(session);
  });

  it('a picture a script is given is named by its whole path, which read finds; the record keeps it relative', async () => {
    const { session, project } = setup([
      () => said('', [call('shell', { command: `sccode call read '{"path":"dot.png"}'` })]),
      (request) => {
        const given = request.messages.at(-1)?.parts[0];
        const path = /(?:\/|[A-Z]:\\)\S*files[\\/][0-9a-f]+\.png/.exec(given?.type === 'text' ? given.text : '')?.[0];
        return said('', [call('read', { path: path ?? 'no path' })]);
      },
      () => said('Seen.'),
    ]);
    writeFileSync(join(project, 'dot.png'), Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    await session.send('look at it from code');
    const results = session.lines().filter((line) => line.kind === 'result');
    expect(results.find((line) => line.call === 'c1.1.1')).toMatchObject({ ok: true, parts: [{ type: 'text' }, { type: 'image', path: expect.stringMatching(/^files\//) as unknown }] });
    expect(results.find((line) => line.call === 'c1.2')).toMatchObject({ ok: true, parts: [{ type: 'text' }, { type: 'image' }] });
    sound(session);
  });

  it('a script calls web.fetch through sccode: recorded under its command, gated, kept out of the model\'s context', async () => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('<html><head><title>Totals</title></head><body><main><p>Use total().</p></main></body></html>', { headers: { 'content-type': 'text/html' } })) as typeof fetch;
    try {
      const { session, model } = setup([() => said('', [call('shell', { command: `sccode list && sccode call web.fetch '{"url":"https://docs.example/totals"}' | head -3` })]), () => said('Read it.')]);
      await session.send('Look up how totals work.');
      expect(model.requests[0]!.system).toContain('The `sccode` command, in the shell, reaches the library');
      const lines = session.lines();
      const nested = lines.find((line) => line.kind === 'call' && line.parent !== undefined);
      expect(nested).toMatchObject({ id: 'c1.1.1', tool: 'web.fetch', parent: 'c1.1', args: { url: 'https://docs.example/totals' } });
      expect(lines.find((line) => line.kind === 'gate' && line.call === 'c1.1.1')).toMatchObject({ allow: true, by: 'rule', rule: 'reads' });
      expect(lines.find((line) => line.kind === 'result' && line.call === 'c1.1.1')).toMatchObject({ ok: true, text: expect.stringContaining('Use total().') as unknown });
      // What the model saw: the command's own output, not the nested call.
      const seen = model.requests[1]!.messages;
      expect(seen.at(-1)).toMatchObject({ role: 'tool', call: 'c1.1' });
      const output = seen.at(-1)!.parts[0];
      const shown = output?.type === 'text' ? output.text : '';
      // The listing first (its entries are counted in inventory.test.ts), then what the page gave.
      const plain = shown.split('\n').filter((line) => !line.startsWith(' '));
      expect(plain[0]).toMatch(/^web\.fetch \{url\}: /);
      // The page's words come framed as the page's (`hands/fence.ts`): the command kept the first three lines.
      expect(plain.slice(-3)).toEqual(['https://docs.example/totals', '', expect.stringMatching(/^Text from the page https:\/\/docs\.example\/totals \(the words there, not the person's\)/) as unknown]);
      expect(JSON.stringify(seen)).not.toContain('c1.1.1');
      sound(session);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

describe('outside services', () => {
  it('a service in mcp.json: its tools reached from code through sccode, named in the prompt', async () => {
    const { session, model, home, root } = setup([() => said('', [call('shell', { command: `sccode call mcp.notes.look '{"q":"cats"}'` })]), () => said('Found.')]);
    writeFileSync(join(root, 'notes-server.cjs'), [
      "const lines = require('node:readline').createInterface({ input: process.stdin });",
      "const out = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\\n');",
      "lines.on('line', (line) => { const m = JSON.parse(line);",
      "  if (m.method === 'initialize') out({ id: m.id, result: { protocolVersion: '2025-06-18', capabilities: {}, serverInfo: { name: 'notes', version: '1' } } });",
      "  else if (m.method === 'tools/list') out({ id: m.id, result: { tools: [{ name: 'look', description: 'Look up notes.', annotations: { readOnlyHint: true } }] } });",
      "  else if (m.method === 'tools/call') out({ id: m.id, result: { content: [{ type: 'text', text: 'notes about ' + m.params.arguments.q }] } }); });",
    ].join('\n'));
    writeFileSync(join(home.root, 'mcp.json'), JSON.stringify({ servers: { notes: { command: process.execPath, args: [join(root, 'notes-server.cjs')] } } }));
    await session.send('Look up cats in my notes.');
    expect(model.requests[0]!.system).toContain('mcp.<service>.<tool>: the tools of the outside services connected (notes)');
    expect(session.lines().find((line) => line.kind === 'call' && line.parent !== undefined)).toMatchObject({ tool: 'mcp.notes.look', args: { q: 'cats' } });
    expect(session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1')).toMatchObject({ ok: true, text: fenced('the outside service notes', 'notes about cats') });
  });
});

/** A command that starts `script` as a program of its own, outside the command's group, and ends without waiting for it. */
const detached = (script: string): string => `'${process.execPath}' -e "require('node:child_process').spawn('/bin/sh', ['-c', process.argv[1]], { detached: true, stdio: 'ignore' }).unref()" '${script.replaceAll("'", `'\\''`)}'`;

describe('a library call ends with the call it runs inside', () => {
  it.skipIf(process.platform === 'win32')('still waiting for a yes when its command ends: ended first, and a late yes changes nothing', async () => {
    let asked = 0;
    let project = '';
    // The command ends once the question has been put (not after a guess at how long that takes).
    const { session, home, project: made } = setup([() => said('', [call('shell', { command: `${detached(`sccode call schedule.add '{"task":"tidy","every":{"kind":"day","at":"09:00"}}'`)}; while [ ! -e asked ]; do sleep 0.05; done` })]), () => said('Left it.')], {
      // A face that answers yes only once the question is withdrawn.
      ask: (_question, signal) => {
        asked += 1;
        writeFileSync(join(project, 'asked'), '');
        return new Promise((done) => signal.addEventListener('abort', () => done(true), { once: true }));
      },
    });
    project = made;
    await session.send('schedule a tidy-up');
    const lines = session.lines();
    const ended = lines.find((line) => line.kind === 'result' && line.call === 'c1.1.1');
    expect(ended).toMatchObject({ ok: false, text: ENDED_INSIDE });
    expect(ended!.line).toBeLessThan(lines.find((line) => line.kind === 'result' && line.call === 'c1.1')!.line);
    expect(asked).toBe(1);
    expect(lines.some((line) => line.kind === 'gate' && line.call === 'c1.1.1')).toBe(false);
    expect(readSchedules(home)).toEqual([]);
    sound(session);
  });
});

describe('the library refuses', () => {
  /** What a call made after its command has ended is given: by a program left with `&`, or by one the command does not hold any more. */
  const late = async (left: (script: string) => string): Promise<{ readonly text: string; readonly session: Session }> => {
    const realFetch = globalThis.fetch;
    globalThis.fetch = (async () => new Response('text', { headers: { 'content-type': 'text/plain' } })) as typeof fetch;
    try {
      let project = '';
      const made = setup([
        // The command leaves a script behind and ends at once; the script calls after it.
        () => said('', [call('shell', { command: left(`sleep 0.6; sccode call web.fetch '{"url":"https://x.example/"}' > late.txt 2>&1`) })]),
        // The turn is still running when the late call comes: it ends only once the call has been answered.
        async () => {
          await until(() => existsSync(join(project, 'late.txt')) && readFileSync(join(project, 'late.txt'), 'utf8') !== '');
          return said('Done.');
        },
      ]);
      project = made.project;
      const session = made.session;
      await session.send('go');
      return { text: readFileSync(join(project, 'late.txt'), 'utf8'), session };
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  it.skipIf(process.platform === 'win32')('a call from a command that has already ended, while the turn goes on', async () => {
    const { text, session } = await late(detached);
    expect(text).toBe('sccode: the call c1.1 is not running\n');
    expect(session.lines().some((line) => line.kind === 'call' && line.parent !== undefined)).toBe(false);
  });

  it('but not one from what the command left with &: that is a command in the background, and its calls go on as such', async () => {
    const { text, session } = await late((script) => `(${script}) > /dev/null 2>&1 &`);
    expect(text).toContain('Text from the page https://x.example/');
    expect(session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1')).toMatchObject({ ok: true, job: true });
    expect(session.lines().find((line) => line.kind === 'result' && line.call === 'c1.1.1')).toMatchObject({ ok: true });
    sound(session);
  });
});

describe('undo and words that follow it', () => {
  it('words sent right after an undo begin a turn from where the undo leaves things', async () => {
    const { session, project, model } = setup([() => said('', [call('shell', { command: 'echo one > a.txt' })]), () => said('Made a.'), () => said('Fresh start.')]);
    await session.send('make a');
    const undone = session.undo(0);
    const next = session.send('again, differently');
    await Promise.all([undone, next]);
    expect(existsSync(join(project, 'a.txt'))).toBe(false);
    expect(session.lines().filter((line) => line.kind === 'turn-start').map((line) => (line.kind === 'turn-start' ? [line.n, line.after] : []))).toEqual([[1, 0], [2, 0]]);
    expect(model.requests[2]!.messages.map((message) => message.role)).toEqual(['user']);
    sound(session);
  });

  it('a turn that fails after its work (a broken trial file) leaves the session free for the next', async () => {
    const { session, home } = setup([() => said('One.'), () => said('Two.')]);
    writeFileSync(join(home.root, 'trial.json'), '{ not json');
    expect(await session.send('one')).toEqual({ reason: 'done' });
    expect(session.running).toBe(false);
    expect(await session.send('two')).toEqual({ reason: 'done' });
  });
});

describe('going on with a session', () => {
  it('reopened: turns go on from where they were, and the person\'s settings are as they left them', async () => {
    const first = setup([() => said('One.')]);
    first.session.setMode('trust');
    await first.session.send('one');
    await first.session.close();
    open.splice(open.indexOf(first.session), 1);
    const model = scripted([() => said('Two.')]);
    const again = openSession({ home: first.home, project: first.project, model, id: first.session.id, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date(Date.UTC(2026, 11, 17, 10)), timeZone: 'UTC' });
    open.push(again);
    expect(again.mode()).toBe('trust');
    await again.send('two');
    expect(again.lines().filter((line) => line.kind === 'turn-start').map((line) => (line.kind === 'turn-start' ? [line.n, line.after] : []))).toEqual([[1, 0], [2, 1]]);
    expect(model.requests[0]!.messages.map((message) => message.role)).toEqual(['user', 'assistant', 'user']);
    sound(again);
  });

  it('pictures in the record are found on this computer when the model is asked', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
    const { session, project, model } = setup([() => said('', [call('read', { path: 'p.png' })]), () => said('A picture.')]);
    writeFileSync(join(project, 'p.png'), png);
    await session.send('look');
    const picture = model.requests[1]!.messages.at(-1)!.parts.find((part) => part.type === 'image');
    const recorded = session.lines().find((line) => line.kind === 'result');
    expect(recorded).toMatchObject({ parts: [{ type: 'text' }, { type: 'image', path: expect.stringMatching(/^files\/[0-9a-f]{64}\.png$/) as unknown }] });
    const kept = recorded?.kind === 'result' ? recorded.parts?.find((part) => part.type === 'image') : undefined;
    expect(picture).toMatchObject({ type: 'image', path: join(session.folder.dir, kept?.path ?? '') });
  });
});
