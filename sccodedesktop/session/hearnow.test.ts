/** What the person said to a turn at work: taken back while the model has not read it, or read now (`session.ts`, `steps.ts`, `kernel/turn.ts`). */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { check, type Line, type Part } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Failure, Model, ModelLive, Request } from '@sccode/kernel';
import { connect, forgetAnswered, type Connection } from '@sccode/model';

import { doingOf, follow } from './doing.ts';
import { ATTACHMENT_BYTES, openHost } from './host.ts';
import type { Attachment, Notice, Request as Asks, Response as Answered } from './protocol.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import type { Spoken } from './spoken.ts';
import { LONG_MS, posixShell, until } from './testing.ts';
import { transcript } from './transcript.ts';

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).toReversed()) await one();
  vi.unstubAllGlobals();
  forgetAnswered();
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const text = (words: string): Part => ({ type: 'text', text: words });
const said = (words: string, calls: Answer['calls'] = []): Answer => ({ said: words === '' ? [] : [text(words)], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const shell = (command: string) => ({ tool: 'shell', args: { command } });
type Step = (request: Request, signal: AbortSignal, live: (event: ModelLive) => void) => Answer | Failure | Promise<Answer | Failure>;
/** An answer that gets so far and no further: it ends by being broken off, and only then. */
const writing = (...parts: Part[]): Step => (_request, signal, live) =>
  new Promise((done) => {
    for (const part of parts) live({ kind: 'delta', part });
    signal.addEventListener('abort', () => done({ said: parts, calls: [], cost: { in: 10, out: 3 }, finish: 'stopped' }), { once: true });
  });

function folders() {
  const root = mkdtempSync(join(tmpdir(), 'sccode-hearnow-'));
  undo.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  const project = join(root, 'project');
  mkdirSync(project);
  return { root, project, home: openHome(join(root, '.sccode'), APP_SEED) };
}
function scripted(steps: Step[]): { readonly model: Model; readonly requests: Request[] } {
  const requests: Request[] = [];
  return {
    requests,
    model: {
      async ask(request, signal, live) {
        requests.push(request);
        const next = steps.shift();
        if (next === undefined) throw new Error('the script ran out');
        return next(request, signal, live);
      },
    },
  };
}
/** Nothing is let go of by its time alone here: a minute. */
function setup(steps: Step[], more: Partial<SessionSetup> = {}) {
  const { project, home } = folders();
  const { model, requests } = scripted(steps);
  const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', letGoMs: 60_000, ...more });
  undo.push(() => session.close());
  const told: (readonly Spoken[])[] = [];
  session.on((event: SessionEvent) => {
    if (event.kind === 'spoken') told.push(event.spoken);
  });
  return { session, requests, project, told };
}
const kinds = (lines: readonly Line[]): string[] =>
  lines.flatMap((line) => {
    if (line.kind === 'said') return [`${line.who}${line.stopped === true ? ' stopped' : ''}${line.heard === true ? ' heard' : ''}: ${line.text ?? (line.parts ?? []).map((part) => ('text' in part ? part.text : '')).join('|')}`];
    if (line.kind === 'model') return [`model ${line.finish ?? ''}`];
    if (line.kind === 'turn-start') return ['begins'];
    if (line.kind === 'turn-end') return [`ends ${line.reason}`];
    return line.kind === 'call' ? [`call ${line.id}`] : line.kind === 'result' ? [`result ${line.call}`] : [];
  });
const conversation = (request: Request): string[] => request.messages.map((message) => `${message.role}: ${message.parts.map((part) => ('text' in part ? part.text : '')).join('|')}`);
const personSaid = (session: Session): number => session.lines().filter((line) => line.kind === 'said' && line.who === 'person').length;
/** A call that asks for nothing is let through by a rule, which is in the record before it runs. */
const began = (session: Session, call = 'c1.1') => until(() => session.lines().some((line) => line.kind === 'gate' && line.call === call), LONG_MS);

describe('taken back before the model read it', () => {
  it('it is nowhere any more: not shown, not in the file, not in the next question; and the step is waited for as before', async () => {
    const { session, requests, project } = setup([() => said('', [shell('while [ ! -e go ]; do sleep 0.05; done; echo late')]), () => said('Done.')], { letGoMs: 300 });
    const turn = session.send('Go.');
    await began(session);
    void session.send('Wrong folder.');
    const file = join(session.folder.dir, 'later.json');
    expect(readFileSync(file, 'utf8')).toContain('Wrong folder.');
    expect(session.unsay(session.spoken()[0]!.at)).toMatchObject({ text: 'Wrong folder.' });
    expect([session.spoken(), existsSync(file)]).toEqual([[], false]);
    // Past the time after which the command would have been let go of for it.
    await new Promise((wait) => setTimeout(wait, 700));
    expect(session.jobList()).toEqual([]);
    writeFileSync(join(project, 'go'), '');
    expect(await turn).toEqual({ reason: 'done' });
    expect(kinds(session.lines())).toEqual(['begins', 'person: Go.', 'model calls', 'call c1.1', 'result c1.1', 'model end', 'agent: Done.', 'ends done']);
    expect(JSON.stringify(requests[1])).not.toContain('Wrong folder.');
  });

  it('of two, the other stays, and the step is still let go of for it; said at one moment, they are told apart', async () => {
    const { session, requests } = setup([() => said('', [shell('sleep 30')]), () => said('Done.')], { letGoMs: 400, now: () => new Date('2027-01-05T08:00:00.000Z') });
    const turn = session.send('Go.');
    await began(session);
    void session.send('One.');
    void session.send('Two.');
    const [one, two] = session.spoken();
    expect(one!.at).not.toBe(two!.at);
    expect(session.unsay(one!.at)).toMatchObject({ text: 'One.' });
    expect(session.unsay(one!.at)).toBeUndefined();
    await turn;
    expect(conversation(requests[1]!).at(-1)).toBe('user: Two.');
    expect(session.spoken()).toEqual([]);
  });

  it('read already, or in the same moment: it is not taken back, and it is in the record once', async () => {
    const { session, requests } = setup([() => said('', [shell('echo a')]), writing(text('Then'))]);
    let at = '';
    const tried: unknown[] = [];
    session.on((event) => {
      // In the moment the record takes it.
      if (event.kind === 'fact' && event.line.kind === 'said' && event.line.typedAt === at) tried.push(session.unsay(at));
    });
    const turn = session.send('Go.');
    void session.send('This too.');
    at = session.spoken().find((one) => one.joins)!.at;
    await until(() => requests.length === 2, LONG_MS);
    tried.push(session.unsay(at));
    expect(tried).toEqual([undefined, undefined]);
    expect(personSaid(session)).toBe(2);
    session.stop();
    await turn;
  });

  it('words that begin a turn are not; those said as the turn before was being stopped are, until it has ended', async () => {
    const { session, requests } = setup([writing(text('One')), () => said('Never.')]);
    const turn = session.send('Go.');
    expect(session.unsay(session.spoken()[0]!.at)).toBeUndefined();
    await until(() => requests.length >= 1);
    session.stop();
    void session.send('Something else.');
    expect(session.unsay(session.spoken()[0]!.at)).toMatchObject({ text: 'Something else.' });
    await turn;
    await new Promise((wait) => setTimeout(wait, 50));
    expect([personSaid(session), requests.length, session.running]).toEqual([1, 1, false]);
  });
});

describe('what the overview says of them', () => {
  it('words that join the turn are the last said, and marked as not read until they are; those that begin a turn are not', async () => {
    const { session, requests, project } = setup([() => said('', [shell('while [ ! -e go ]; do sleep 0.05; done')]), writing(text('Then'))]);
    const seen = follow();
    const turn = session.send('Go.');
    expect(doingOf(session, seen)?.person).toEqual({ text: 'Go.' });
    await began(session);
    void session.send('This too.');
    expect(doingOf(session, seen)?.person).toEqual({ text: 'This too.', waits: true });
    writeFileSync(join(project, 'go'), '');
    await until(() => requests.length === 2, LONG_MS);
    expect(doingOf(session, seen)?.person).toEqual({ text: 'This too.' });
    session.stop();
    await turn;
  });
});

describe('read now, while the model writes', () => {
  it('the answer is broken off there and stands; the next question has it and the words; it is one turn, that ends as any', async () => {
    const { session, requests, told } = setup([writing(text('The cause is that the par')), () => said('Then the other one.')]);
    const turn = session.send('Tell me.');
    await until(() => requests.length >= 1);
    void session.send('Look at the other file.');
    expect(session.spoken()).toMatchObject([{ joins: true, waits: 'answer' }]);
    expect(session.hearNow()).toBeUndefined();
    expect(await turn).toEqual({ reason: 'done' });
    expect(kinds(session.lines())).toEqual(['begins', 'person: Tell me.', 'model heard', 'agent heard: The cause is that the par', 'person: Look at the other file.', 'model end', 'agent: Then the other one.', 'ends done']);
    // Nothing is said to the model about it.
    expect(conversation(requests[1]!)).toEqual(['user: Tell me.', 'assistant: The cause is that the par', 'user: Look at the other file.']);
    expect(session.lines().find((line) => line.kind === 'model')).toMatchObject({ in: 10, out: 3 });
    expect(transcript(session.lines()).turns[0]!.items.flatMap((item) => (item.kind === 'words' ? [item.heard] : []))).toEqual([undefined, true, undefined, undefined]);
    expect(told.at(-1)).toEqual([]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('before its first word: nothing of it is in the record, and the words are in the next question', async () => {
    const { session, requests } = setup([writing(), () => said('Yes.')]);
    const turn = session.send('Tell me.');
    await until(() => requests.length >= 1);
    void session.send('In short.');
    session.hearNow();
    expect(await turn).toEqual({ reason: 'done' });
    expect(kinds(session.lines())).toEqual(['begins', 'person: Tell me.', 'model heard', 'person: In short.', 'model end', 'agent: Yes.', 'ends done']);
    expect(conversation(requests[1]!)).toEqual(['user: Tell me.', 'user: In short.']);
  });

  it('in the moment the record is made sure of, before the model is asked: that question is not waited for', async () => {
    let press: (() => void) | undefined;
    const { session, requests } = setup([() => said('Yes.')], { io: { sync: () => {}, flush: async () => (await new Promise((go) => setTimeout(go, 20)), press?.()) } });
    press = () => {
      // The question is made, and not asked yet.
      if (requests.length > 0 || !session.lines().some((line) => line.kind === 'shown')) return;
      press = undefined;
      void session.send('In short.');
      session.hearNow();
    };
    expect(await session.send('Tell me.')).toEqual({ reason: 'done' });
    expect(requests.map(conversation)).toEqual([['user: Tell me.', 'user: In short.']]);
    expect(session.spoken()).toEqual([]);
  });

  it('pressed twice, or with nothing waiting: the answer to the words is not broken off', async () => {
    const { session, requests } = setup([writing(text('One')), writing(text('Two')), () => said('Never.')]);
    const turn = session.send('Tell me.');
    await until(() => requests.length >= 1);
    expect(session.hearNow()).toBeUndefined();
    void session.send('In short.');
    session.hearNow();
    session.hearNow();
    await until(() => requests.length >= 2);
    session.hearNow();
    await new Promise((wait) => setTimeout(wait, 50));
    expect(requests).toHaveLength(2);
    session.stop();
    expect(await turn).toEqual({ reason: 'stopped' });
    expect(session.lines().filter((line) => line.kind === 'said' && line.who === 'agent')).toMatchObject([{ heard: true }, { stopped: true }]);
  });

  it('once the answer is broken off for them, they are being read: not taken back any more; what is said after that is', async () => {
    const { session, requests } = setup([writing(text('One')), writing(text('Two')), () => said('Yes.')]);
    const turn = session.send('Tell me.');
    await until(() => requests.length >= 1);
    void session.send('In short.');
    const [{ at }] = session.spoken() as [Spoken];
    session.hearNow();
    expect(session.unsay(at)).toBeUndefined();
    await until(() => requests.length >= 2);
    expect(conversation(requests[1]!)).toEqual(['user: Tell me.', 'assistant: One', 'user: In short.']);
    void session.send('In French.');
    expect(session.unsay(session.spoken()[0]!.at)).toEqual({ text: 'In French.' });
    void session.send('Shorter.');
    session.hearNow();
    await turn;
    expect(conversation(requests[2]!).slice(3)).toEqual(['assistant: Two', 'user: Shorter.']);
  });

  it.each(['before', 'after'] as const)('stopped in the same moment, %s it: the turn ends as stopped, and the words are in the record', async (which) => {
    const { session, requests } = setup([writing(text('One')), () => said('Never.')]);
    const turn = session.send('Tell me.');
    await until(() => requests.length >= 1);
    void session.send('In short.');
    if (which === 'before') session.stop();
    session.hearNow();
    if (which === 'after') session.stop();
    expect(await turn).toEqual({ reason: 'stopped' });
    expect(kinds(session.lines())).toEqual(['begins', 'person: Tell me.', 'model stopped', 'agent stopped: One', 'person: In short.', 'ends stopped']);
    expect(requests).toHaveLength(1);
  });

  it('a service that is waited for is asked again at once, with the words', async () => {
    const { session, requests } = setup([
      (_request, signal, live) =>
        new Promise((done) => {
          live({ kind: 'retry', attempt: 1, of: 5, inMs: 60_000, reason: 'overloaded' });
          signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true });
        }),
      () => said('Yes.'),
    ]);
    const turn = session.send('Tell me.');
    await until(() => requests.length >= 1);
    void session.send('In short.');
    session.hearNow();
    expect(await turn).toEqual({ reason: 'done' });
    expect(requests).toHaveLength(2);
  });

  it('a goal goes on: it is not paused, and its turn is the same one', async () => {
    const { session, requests } = setup([writing(text('First the par')), writing(text('The parser last, then')), () => said('Never.')]);
    session.setGoal('Get it all in.', { turns: 1 });
    await until(() => requests.length >= 1);
    void session.send('The parser last.');
    session.hearNow();
    await until(() => requests.length >= 2);
    expect(session.goal()).toMatchObject({ state: 'active' });
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(1);
    session.stop();
    await until(() => !session.running, LONG_MS);
    expect(session.goal()).toMatchObject({ state: 'paused' });
  });
});

describe('read now, while a step runs', () => {
  it('a command is let go of at once, and its end is told', async () => {
    const { session, requests, project } = setup([() => said('', [shell('echo early; while [ ! -e go ]; do sleep 0.05; done; echo late')]), () => said('Another folder, then.'), () => said('Seen.')]);
    const turn = session.send('Go.');
    await began(session);
    // Not before the command is there: until then a step is looked at once a second.
    await new Promise((wait) => setTimeout(wait, 200));
    void session.send('Wrong folder.');
    expect(session.spoken()).toMatchObject([{ joins: true, waits: 'step' }]);
    expect(session.hearNow()).toBeUndefined();
    expect(await turn).toEqual({ reason: 'done' });
    expect(session.jobList()).toMatchObject([{ id: 'c1.1', moved: 'heard' }]);
    expect(conversation(requests[1]!).at(-1)).toBe('user: Wrong folder.');
    writeFileSync(join(project, 'go'), '');
    await until(() => requests.length === 3 && !session.running, LONG_MS);
    expect(conversation(requests[2]!).at(-1)).toContain('Background job c1.1 ended with exit code 0');
  });

  it('what cannot be half done is waited for, and that is said; the words go with the question after it', async () => {
    const { session, requests } = setup([() => said('', [{ tool: 'python', args: { code: 'import time\ntime.sleep(1)\nprint("whole")' } }]), () => said('Done.')]);
    const turn = session.send('Go.');
    await until(() => session.steps.running === 1, LONG_MS);
    void session.send('And this.');
    expect([session.hearNow(), session.hearNow()]).toEqual(['step', 'step']);
    expect(await turn).toEqual({ reason: 'done' });
    expect(session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: true, text: 'whole' });
    expect(conversation(requests[1]!).at(-1)).toBe('user: And this.');
  });

  it('what they wait for is told as it changes', async () => {
    const { session, requests, told } = setup([writing(text('One')), () => said('', [shell('sleep 0.5')]), () => said('Done.')]);
    const turn = session.send('Go.');
    await until(() => requests.length >= 1);
    void session.send('Now.');
    session.hearNow();
    await began(session);
    void session.send('And this.');
    await turn;
    expect(told.map((spoken) => spoken.map(({ parts, waits }) => `${'text' in parts[0]! ? parts[0].text : ''} ${waits ?? '-'}`)).filter((one) => one.length > 0)).toEqual(expect.arrayContaining([['Now. answer'], ['And this. step']]));
    expect(told.at(-1)).toEqual([]);
  });

  it('said while the model writes, and the answer went on to a step: they wait for that one from then on', async () => {
    let answer!: () => void;
    const { session, requests, told } = setup([() => new Promise<Answer>((done) => (answer = () => done(said('', [shell('sleep 0.5')])))), () => said('Done.')]);
    const turn = session.send('Go.');
    await until(() => requests.length >= 1);
    void session.send('And this.');
    answer();
    await turn;
    expect(told.flatMap((spoken) => spoken.filter((one) => one.joins).map((one) => one.waits))).toEqual(['answer', 'step']);
  });

  it('said while the working memory is set aside: in the question that follows it', async () => {
    let write!: () => void;
    const { session, requests } = setup([() => said('Looked.'), () => said('', [shell('echo a')]), () => new Promise<Answer>((done) => (write = () => done(said('The handoff.')))), () => said('Done.')]);
    await session.send('Look.');
    const turn = session.send('Go on.');
    void session.compact();
    await until(() => requests.length === 3, LONG_MS);
    void session.send('In short.');
    expect(session.spoken()).toMatchObject([{ waits: 'step' }]);
    expect(session.hearNow()).toBe('step');
    write();
    expect(await turn).toEqual({ reason: 'done' });
    expect(conversation(requests[3]!).at(-1)).toBe('user: In short.');
  });

  it.each([['is written then', 'The handoff.'], ['is not written then either', '']])('said while a handoff that did not come is asked for once more, and it %s: in the question that follows', async (_how, words) => {
    let write!: () => void;
    const { session, requests, told } = setup([() => said('Looked.'), () => said('', [shell('echo a')]), () => said(''), () => new Promise<Answer>((done) => (write = () => done(said(words)))), () => said('Done.')]);
    await session.send('Look.');
    const turn = session.send('Go on.');
    void session.compact();
    // The second asking: of the conversation in short, with nothing to call.
    await until(() => requests.length === 4, LONG_MS);
    expect(requests[3]!.tools).toEqual([]);
    void session.send('In short.');
    expect(session.hearNow()).toBe('step');
    expect(session.spoken()).toMatchObject([{ waits: 'step' }]);
    write();
    expect(await turn).toEqual({ reason: 'done' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(words !== '');
    expect(requests).toHaveLength(5);
    expect(conversation(requests[4]!).at(-1)).toBe('user: In short.');
    expect(told.at(-1)).toEqual([]);
    expect(session.lines().filter((line) => line.kind === 'said' && line.who === 'person' && line.text === 'In short.')).toHaveLength(1);
  });
});

describe('through the host', () => {
  async function served(steps: Step[]) {
    const { root, project } = folders();
    const { model, requests } = scripted(steps);
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => void notices.push(notice));
    undo.push(() => host.close());
    let n = 0;
    const ask = async <T>(request: Record<string, unknown>): Promise<T> => {
      const answer = (await host.handle({ id: (n += 1), ...request } as Asks)) as Answered;
      if (!answer.ok) throw new Error(answer.error);
      return answer as T;
    };
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<{ session: string }>({ kind: 'open', project });
    const spoken = async (id = session): Promise<readonly Spoken[]> => (await ask<{ spoken?: readonly Spoken[] }>({ kind: 'open', session: id })).spoken ?? [];
    return { root, requests, notices, ask, session, spoken };
  }
  type Back = { readonly back?: boolean; readonly text: string; readonly attachments: readonly Attachment[] };
  type Waiting = { readonly later: readonly { readonly n: number; readonly text: string; readonly files: number; readonly parts: readonly Part[] }[] };

  it('what went with the words comes back as it was sent, and can be sent again; so does what was set for after the turn', async () => {
    const { root, requests, ask, session, spoken, notices } = await served([writing(text('One')), () => said('Seen.')]);
    writeFileSync(join(root, 'plan.md'), '# Plan');
    const large = join(root, 'large.bin');
    writeFileSync(large, Buffer.alloc(ATTACHMENT_BYTES + 1));
    const attachments: Attachment[] = [{ path: join(root, 'plan.md') }, { path: large }, { name: 'dot.png', base64: 'iVBORw0KGgo=' }, { name: 'Pasted', text: 'line\nline' }];
    await ask({ kind: 'send', session, text: 'Go.' });
    await until(() => requests.length === 1, LONG_MS);
    await ask({ kind: 'send', session, text: 'With these.', attachments });
    const [{ at }] = (await spoken()) as [Spoken];
    const back = await ask<Back>({ kind: 'unsay', session, at });
    const kept = expect.stringMatching(/^files\/[0-9a-f]{64}\.\w+$/) as unknown as string;
    expect(back).toMatchObject({ back: true, text: 'With these.' });
    expect(back.attachments).toEqual([{ name: 'plan.md', session, kept }, { path: large }, { name: 'dot.png', session, kept }, { name: 'Pasted', text: 'line\nline' }]);
    expect(await ask({ kind: 'unsay', session, at })).toMatchObject({ back: false });
    // As they were sent, given back once more.
    const [waits] = (await ask<Waiting>({ kind: 'later', session, add: { text: 'After.', attachments: back.attachments } })).later;
    expect(waits).toMatchObject({ text: 'After.', files: 4 });
    expect(waits!.parts.map((part) => [part.type, 'name' in part ? part.name : undefined])).toEqual([['text', undefined], ['file', 'plan.md'], ['file', 'large.bin'], ['image', 'dot.png'], ['text', 'Pasted']]);
    expect(notices.findLast((notice) => notice.notice === 'later')).toMatchObject({ later: [{ parts: waits!.parts }] });
    expect(await ask({ kind: 'later', session, drop: waits!.n })).toMatchObject({ later: [], text: 'After.', attachments: back.attachments });
    expect(await ask({ kind: 'later', session, drop: waits!.n })).toMatchObject({ later: [], gone: true });
    await ask({ kind: 'send', session, text: back.text, attachments: back.attachments });
    expect(await ask({ kind: 'hear-now', session })).not.toHaveProperty('waits');
    await until(() => requests.length >= 2);
    expect(requests[1]!.messages.at(-1)!.parts.map((part) => [part.type, 'name' in part ? part.name : undefined])).toEqual(waits!.parts.map((part) => [part.type, part.type === 'text' && part.text === 'After.' ? undefined : 'name' in part ? part.name : undefined]));
  });

  it('words set for after the turn, said now: read at once', async () => {
    const { requests, ask, session } = await served([writing(text('One')), () => said('Yes.')]);
    await ask({ kind: 'send', session, text: 'Go.' });
    await until(() => requests.length === 1, LONG_MS);
    const { later } = await ask<Waiting>({ kind: 'later', session, add: { text: 'In short.' } });
    const now = await ask<Waiting>({ kind: 'later', session, say: later[0]!.n, now: true });
    expect(now.later).toEqual([]);
    expect(now).not.toHaveProperty('waits');
    await until(() => requests.length >= 2);
    expect(conversation(requests[1]!)).toEqual(['user: Go.', 'assistant: One', 'user: In short.']);
  });

  it('a member\'s: the person\'s words to it are taken back and read now the same way', async () => {
    const { requests, notices, ask, session: lead, spoken } = await served([() => said('', [{ tool: 'member', args: { task: 'Read it all.', name: 'api' } }]), writing(text('So far')), () => said('Heard.'), () => said('Noted.')]);
    await ask({ kind: 'send', session: lead, text: 'Give it out.' });
    await until(() => requests.length === 2, LONG_MS);
    const members = async () => (await ask<{ members: readonly { session: string; task: string }[] }>({ kind: 'members', session: lead })).members;
    const member = (await members())[0]!.session;
    await ask({ kind: 'send', session: member, text: 'Only the first.' });
    const [first] = await spoken(member);
    expect(first).toMatchObject({ waits: 'answer' });
    // Its lead's faces are told at once, not with its next step.
    const latest = () => (notices.findLast((notice) => notice.notice === 'members' && notice.session === lead) as { members: readonly { latest?: { text: string } }[] } | undefined)?.members[0]?.latest?.text;
    await until(() => latest() === 'Only the first.');
    expect(await ask({ kind: 'unsay', session: member, at: first!.at })).toMatchObject({ back: true, text: 'Only the first.', attachments: [] });
    await until(() => latest() === undefined);
    expect((await members())[0]!.task).toBe('Read it all.');
    await ask({ kind: 'send', session: member, text: 'Only the last.' });
    expect(await ask({ kind: 'hear-now', session: member })).not.toHaveProperty('waits');
    await until(() => requests.length >= 3);
    expect(conversation(requests[2]!).slice(-2)).toEqual(['assistant: So far', 'user: Only the last.']);
    await until(() => requests.length === 4 && notices.some((notice) => notice.notice === 'turn' && notice.session === lead && !notice.running), LONG_MS);
    // Not at work any more: there is nothing to take back, or to be read.
    expect(await ask({ kind: 'unsay', session: member, at: first!.at })).toMatchObject({ back: false });
    expect(await ask({ kind: 'hear-now', session: member })).not.toHaveProperty('waits');
  });
});

describe('over each interface: where it was broken off, and what is asked next', () => {
  type Json = Record<string, unknown>;
  type Where = 'nothing' | 'thinking' | 'words' | 'call';
  const sse = (list: readonly Json[]): string => list.map((event) => `${typeof event['type'] === 'string' ? `event: ${event['type']}\n` : ''}data: ${JSON.stringify(event)}\n\n`).join('');
  const chunk = (delta: Json, finish: string | null = null): Json => ({ id: 'r', model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] });
  const begins = { type: 'message_start', message: { id: 'r', model: 'm', usage: { input_tokens: 7, output_tokens: 1 } } };
  const block = (index: number, start: Json, delta: Json): Json[] => [{ type: 'content_block_start', index, content_block: start }, { type: 'content_block_delta', index, delta }];
  const gives = (parts: readonly Json[], finish?: string): Json => ({ candidates: [{ content: { role: 'model', parts }, ...(finish === undefined ? {} : { finishReason: finish }) }], usageMetadata: { promptTokenCount: 7, candidatesTokenCount: 1 } });
  const CALL = '{"command":"touch ma';
  /** `half`: what it had written; `whole`: the answer after it; `said`: the conversation in a request, each with its role. */
  const WAYS: Readonly<Record<Connection['protocol'], { readonly model: string; readonly half: Readonly<Record<Where, readonly Json[]>>; readonly whole: readonly Json[]; readonly said: (body: Json) => readonly Json[] }>> = {
    openai: {
      model: 'm',
      half: {
        nothing: [],
        thinking: [chunk({ reasoning_content: 'Hm, the' })],
        words: [chunk({ reasoning_content: 'Hm, the' }), chunk({ content: 'The cause is' })],
        call: [chunk({ content: 'I look.' }), chunk({ tool_calls: [{ index: 0, id: 't0', type: 'function', function: { name: 'shell', arguments: CALL } }] })],
      },
      whole: [chunk({ content: 'Yes.' }, 'stop')],
      said: (body) => (body['messages'] as Json[]).filter(({ role }) => role !== 'system'),
    },
    openai_responses: {
      model: 'm',
      half: {
        nothing: [],
        thinking: [{ type: 'response.reasoning_summary_text.delta', delta: 'Hm, the', item_id: 'rs', output_index: 0, summary_index: 0 }],
        words: [{ type: 'response.reasoning_summary_text.delta', delta: 'Hm, the', item_id: 'rs', output_index: 0, summary_index: 0 }, { type: 'response.output_text.delta', delta: 'The cause is' }],
        call: [{ type: 'response.output_text.delta', delta: 'I look.' }, { type: 'response.output_item.added', output_index: 1, item: { type: 'function_call', id: 'fc', call_id: 't0', name: 'shell', arguments: '' } }, { type: 'response.function_call_arguments.delta', output_index: 1, item_id: 'fc', delta: CALL }],
      },
      whole: [{ type: 'response.output_text.delta', delta: 'Yes.' }, { type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage: { input_tokens: 7, output_tokens: 1 } } }],
      said: (body) => (body['input'] as Json[]).filter(({ role }) => role !== 'system' && role !== 'developer'),
    },
    anthropic: {
      model: 'claude-opus-5-6',
      half: {
        nothing: [begins],
        thinking: [begins, ...block(0, { type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: 'Hm, the' })],
        words: [begins, ...block(0, { type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: 'Signed.' }), { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'sig' } }, { type: 'content_block_stop', index: 0 }, ...block(1, { type: 'text', text: '' }, { type: 'text_delta', text: 'The cause is' })],
        call: [begins, ...block(0, { type: 'text', text: '' }, { type: 'text_delta', text: 'I look.' }), { type: 'content_block_stop', index: 0 }, ...block(1, { type: 'tool_use', id: 't0', name: 'shell', input: {} }, { type: 'input_json_delta', partial_json: CALL })],
      },
      whole: [begins, ...block(0, { type: 'text', text: '' }, { type: 'text_delta', text: 'Yes.' }), { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } }, { type: 'message_stop' }],
      said: (body) => body['messages'] as Json[],
    },
    'google-genai': {
      model: 'm',
      // Its calls come whole: one that came before the answer ended.
      half: { nothing: [], thinking: [gives([{ text: 'Hm, the', thought: true }])], words: [gives([{ text: 'Hm, the', thought: true }]), gives([{ text: 'The cause is' }])], call: [gives([{ text: 'I look.' }]), gives([{ functionCall: { name: 'shell', args: { command: 'touch made' } } }])] },
      whole: [gives([{ text: 'Yes.' }], 'STOP')],
      said: (body) => body['contents'] as Json[],
    },
  };
  /** Answers the first question as far as it is given and goes no further, the next one whole. */
  function service(protocol: Connection['protocol'], where: Where): Json[] {
    const sent: Json[] = [];
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const signal = args[1]?.signal;
      const body = (await new Request(...args).json()) as Json;
      const first = sent.push(body) === 1;
      const { half, whole } = WAYS[protocol];
      const stream = new ReadableStream<Uint8Array>({
        start(to) {
          to.enqueue(new TextEncoder().encode(sse(first ? half[where] : whole) + (!first && protocol === 'openai' ? 'data: [DONE]\n\n' : '')));
          if (!first) return to.close();
          signal?.addEventListener('abort', () => to.error(signal.reason));
        },
      });
      return new Response(stream, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    return sent;
  }

  const cases = (Object.keys(WAYS) as Connection['protocol'][]).flatMap((protocol) => (['nothing', 'thinking', 'words', 'call'] as const).map((where) => [protocol, where] as const));
  it.each(cases)('%s, at %s', async (protocol, where) => {
    const { project, home } = folders();
    const sent = service(protocol, where);
    const { model } = connect({ protocol, model: WAYS[protocol].model, baseUrl: 'https://made.example', key: 'k' }, { retries: 0, sleep: async () => undefined });
    const session = openSession({ home, project, model, confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
    undo.push(() => session.close());
    const seen: string[] = [];
    session.on((event) => {
      if (event.kind === 'live') seen.push(event.event.kind === 'delta' && 'text' in event.event.part ? event.event.part.text : event.event.kind);
    });
    const turn = session.send('Tell me.');
    const last = { nothing: undefined, thinking: 'Hm, the', words: 'The cause is', call: 'I look.' }[where];
    await until(() => sent.length === 1 && (last === undefined || seen.includes(last)), LONG_MS);
    // What comes after the words shown last, half a call, is heard of as well.
    await new Promise((wait) => setTimeout(wait, 100));
    void session.send('In short.');
    expect(session.hearNow()).toBeUndefined();
    expect(await turn).toEqual({ reason: 'done' });
    expect(sent).toHaveLength(2);
    // No call of it was made, and none is in the record.
    expect(session.lines().some((line) => line.kind === 'call')).toBe(false);
    expect(check(session.lines()).broken).toEqual([]);
    const all = WAYS[protocol].said(sent[1]!).map((one) => ({ role: String(one['role'] ?? one['type']), holds: JSON.stringify(one) }));
    const since = all.slice(all.findIndex(({ holds }) => holds.includes('Tell me.')));
    const answerer = protocol === 'google-genai' ? 'model' : 'assistant';
    expect(since.filter(({ role }) => role !== 'user').map(({ role }) => role)).toEqual(where === 'words' || where === 'call' ? [answerer] : []);
    if (where === 'words' || where === 'call') expect([since[1]!.holds.includes(last!), since[2]!.role]).toEqual([true, 'user']);
    expect(since.at(-1)!.role).toBe('user');
    expect(since.at(-1)!.holds).toContain('In short.');
    // Neither a call that was not whole nor thinking that was not signed goes to a service that signs it; what was signed does.
    expect(since.map(({ holds }) => holds).join('')).not.toMatch(/touch ma|Hm, the/);
    if (protocol === 'anthropic' && where === 'words') expect(since[1]!.holds).toContain('"signature":"sig"');
  });
});
