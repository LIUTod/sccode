/** The connection that answers when the session's own keeps failing (`standin.ts`), in a session at work. */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { check, type Line } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Answer, Failure, Model, ModelLive, Request } from '@sccode/kernel';
import { afterEach, describe, expect, it } from 'vitest';

import { openDigests } from './digest.ts';
import { APP_SEED, openSession, type Session, type SessionEvent, type SessionSetup } from './session.ts';
import { transcript } from './transcript.ts';
import { posixShell } from './testing.ts';

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).toReversed()) await one();
});
const notShutIn = { kind: 'none', working: false, why: 'test', wrap: (argv: readonly string[]) => [...argv] } as const;

type Step = Answer | Failure | ((live: (event: ModelLive) => void, signal: AbortSignal) => Promise<Answer | Failure>);
const say = (text: string, more: Partial<Answer> = {}): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 100, out: 10 }, finish: 'end', ...more });
/** Answers from a script; what it was asked is kept. */
function scripted(...steps: Step[]): Model & { readonly asked: Request[] } {
  const asked: Request[] = [];
  return {
    asked,
    async ask(request, signal, live) {
      asked.push(request);
      const next = steps.shift();
      if (next === undefined) throw new Error('the script ran out');
      return typeof next === 'function' ? next(live, signal) : next;
    },
  };
}
/** Fails as a service that is overloaded does, waiting longer each time, until it is left or has tried five times. */
const overloaded: Step = async (live, signal) => {
  for (let attempt = 1; attempt <= 5; attempt += 1) {
    live({ kind: 'delta', part: { type: 'text', text: 'half a sen' } });
    live({ kind: 'retry', attempt, of: 5, inMs: 1000 * 2 ** (attempt - 1), why: 'overloaded', reason: '529 · overloaded_error: Overloaded' });
    if (signal.aborted) return { said: [{ type: 'text', text: 'half a sen' }], calls: [], cost: {}, finish: 'stopped' };
  }
  return { failure: 'other', kind: 'overloaded', message: '529 · overloaded_error: Overloaded', transient: true };
};
const key: Failure = { failure: 'unavailable', kind: 'key', message: '401 · invalid key' };

function start(main: Model, spare: Model | undefined, more: Partial<SessionSetup> = {}, window?: number) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-standin-'));
  undo.push(() => rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  mkdirSync(join(root, 'project'));
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const session = openSession({ home, project: join(root, 'project'), model: main, modelName: 'main (large)', window: 200_000, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'test', ...(spare === undefined ? {} : { standIn: () => ({ model: spare, label: 'spare (small)', ...(window === undefined ? {} : { window }) }) }), ...more });
  undo.push(() => session.close());
  const events: SessionEvent[] = [];
  session.on((event) => events.push(event));
  return { session, home, retries: () => events.flatMap((event) => (event.kind === 'live' && event.event.kind === 'retry' ? [event.event.inMs] : [])) };
}
const models = (session: Session) => session.lines().filter((line): line is Extract<Line, { kind: 'model' }> => line.kind === 'model');
const words = (request: Request): string => JSON.stringify(request.messages);

describe('a connection that keeps failing', () => {
  it('is left at the third failure; the other answers the same question, and the rest of the turn; the next turn begins with its own', async () => {
    const main = scripted(overloaded, say('Back again.'));
    const spare = scripted(say('Looking.', { calls: [{ tool: 'shell', args: { command: 'echo hi' } }], finish: 'calls' }), say('It says hi.'));
    const { session, home, retries } = start(main, spare);
    expect(await session.send('What does echo say?')).toEqual({ reason: 'done' });
    // Told as asked again at once, not as a third wait.
    expect(retries()).toEqual([1000, 2000, 0]);
    expect(main.asked).toHaveLength(1);
    expect(spare.asked).toHaveLength(2);
    expect(spare.asked[0]!.messages).toEqual(main.asked[0]!.messages);
    expect(spare.asked[0]!.system).toBe(main.asked[0]!.system);
    const own = { by: 'spare (small)', of: 'main (large)' };
    expect(models(session).map((line) => [line.finish, line.standIn])).toEqual([
      ['other', undefined],
      ['calls', { ...own, why: 'overloaded', error: '529 · overloaded_error: Overloaded' }],
      ['end', own],
    ]);
    expect(session.lines().flatMap((line) => (line.kind === 'said' && line.who === 'agent' ? [line.model] : []))).toEqual(['spare (small)', 'spare (small)']);
    expect(JSON.stringify(session.lines())).not.toContain('half a sen');

    await session.send('Again?');
    expect(main.asked).toHaveLength(2);
    expect(models(session).at(-1)!.standIn).toBeUndefined();
    expect(check(session.lines()).broken).toEqual([]);
    // What each spent is under its own name.
    const digest = openDigests(home, 'UTC').of(session.id)!;
    expect(Object.values(digest.days)[0]!.by).toMatchObject({ spare: [200, 20, 0, 0, 2] });
  });

  it('is left at once when asking again cannot help; the thinking of one is not sent to the other', async () => {
    const main = scripted(say('First.', { said: [{ type: 'think', text: 'hm', opaque: 'signed' }, { type: 'text', text: 'First.' }] }), key, say('Mine.'));
    const spare = scripted(say('Second.', { said: [{ type: 'think', text: 'so', opaque: 'theirs' }, { type: 'text', text: 'Second.' }] }));
    const { session } = start(main, spare);
    await session.send('One');
    expect(await session.send('Two')).toEqual({ reason: 'done' });
    expect(words(main.asked[1]!)).toContain('signed');
    expect(words(spare.asked[0]!)).not.toContain('signed');
    expect(words(spare.asked[0]!)).toContain('First.');
    await session.send('Three');
    expect(words(main.asked[2]!)).toContain('signed');
    expect(words(main.asked[2]!)).not.toContain('theirs');
    expect(words(main.asked[2]!)).toContain('Second.');
  });

  it('a call made without a word before it: the id the service of the one gave it is not sent to the other', async () => {
    const calls = (given: string): Partial<Answer> => ({ said: [], calls: [{ tool: 'shell', args: { command: 'echo hi' }, given }], finish: 'calls' });
    const main = scripted(say('', calls('fc-main')), key, say('Mine.'));
    const spare = scripted(say('', calls('fc-spare')), say('It says hi.'));
    const { session } = start(main, spare);
    expect(await session.send('One')).toEqual({ reason: 'done' });
    expect(words(main.asked[1]!)).toContain('fc-main');
    expect(words(spare.asked[0]!)).not.toContain('fc-main');
    expect(words(spare.asked[1]!)).toContain('fc-spare');
    await session.send('Two');
    expect(words(main.asked[2]!)).toContain('fc-main');
    expect(words(main.asked[2]!)).not.toContain('fc-spare');
  });

  it('is not left for a question it refused, nor when nothing else was named, or the same', async () => {
    const refused: Failure = { failure: 'refused', kind: 'request', message: '400 · bad schema' };
    const spare = scripted();
    expect(await start(scripted(refused), spare).session.send('x')).toMatchObject({ reason: 'failed', failure: 'request' });
    expect(await start(scripted({ ...refused, kind: 'blocked' }), spare).session.send('x')).toMatchObject({ reason: 'failed', failure: 'blocked' });
    expect(await start(scripted(key), undefined).session.send('x')).toMatchObject({ reason: 'failed', failure: 'key' });
    expect(await start(scripted(key), spare, { modelName: 'spare (small)' }).session.send('x')).toMatchObject({ reason: 'failed', failure: 'key' });
    expect(spare.asked).toHaveLength(0);
  });

  it('both failing: the failure is its own, with what the other said; and the next turn asks its own first', async () => {
    const main = scripted(overloaded, say('Up again.'));
    const { session } = start(main, scripted({ failure: 'unavailable', kind: 'key', message: '401 · no key' }));
    expect(await session.send('x')).toEqual({ reason: 'failed', failure: 'overloaded', error: '529 · overloaded_error: Overloaded; spare (small): 401 · no key' });
    expect(await session.send('y')).toEqual({ reason: 'done' });
    expect(main.asked).toHaveLength(2);
  });

  it('another model chosen while a busy one is waited for answers at once, not after the wait', async () => {
    let waits!: () => void;
    const waiting = new Promise<void>((done) => (waits = done));
    const busy: Model = {
      ask: (_request, signal, live, wait) =>
        new Promise((done) => {
          live({ kind: 'retry', attempt: 1, since: '2026-01-01T10:00:00.000Z', inMs: 30_000, why: 'overloaded', reason: '529 · Overloaded' });
          wait?.(() => undefined);
          signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }), { once: true });
          waits();
        }),
    };
    const other = scripted(say('Here.'));
    const { session } = start(busy, undefined);
    const turn = session.send('hello');
    await waiting;
    session.setModel(other, 'other (small)', 200_000, 'person');
    expect(await turn).toMatchObject({ reason: 'done' });
    expect(other.asked).toHaveLength(1);
    expect(check(session.lines())).toMatchObject({ broken: [], unfinished: false });
  });

  /** The network is away: neither is reached, however often it is asked, until `back` of these questions; then `answer`. */
  const outOfReach = (since: string, tries: number, answer?: Answer): Step => async (live, signal) => {
    for (let attempt = 1; attempt <= tries; attempt += 1) {
      live({ kind: 'retry', attempt, since, inMs: 1000, why: 'unreachable', reason: 'Connection error. (getaddrinfo ENOTFOUND)' });
      if (signal.aborted) return { said: [], calls: [], cost: {}, finish: 'stopped' };
    }
    return answer ?? { failure: 'other', kind: 'unreachable', message: 'Connection error. (getaddrinfo ENOTFOUND)', transient: true, since };
  };

  it('failing while a handoff is asked for: the record says of that question too what it was, and the handoff is told as one', async () => {
    const large = say('Looking.', { calls: [{ tool: 'shell', args: { command: 'echo hi' } }], cost: { in: 170_000, out: 10 }, finish: 'calls' });
    const { session } = start(scripted(large, overloaded), scripted(say('Handoff: by the other.'), say('It says hi.')), {}, 200_000);
    expect(await session.send('What does echo say?')).toEqual({ reason: 'done' });
    expect(models(session).map((line) => [line.finish, line.handoff])).toEqual([['calls', undefined], ['other', true], ['end', true], ['end', undefined]]);
    const { items } = transcript(session.lines()).turns.at(-1)!;
    expect(items.filter((item) => item.kind !== 'words' && item.kind !== 'work')).toMatchObject([{ kind: 'handoff', why: 'full', note: 'Handoff: by the other.' }]);
    expect(items.filter((item) => item.kind === 'words' && item.handoff === true)).toEqual([]);
  });

  it('neither is reached: its own is waited for, and answers when the network is back', async () => {
    const main = scripted(outOfReach('2026-01-01T10:00:00.000Z', 20), outOfReach('2026-01-01T10:00:06.000Z', 20, say('Back.', { calls: [{ tool: 'shell', args: { command: 'echo hi' } }], finish: 'calls' })), say('It says hi.'));
    const spare = scripted(outOfReach('2026-01-01T10:00:03.000Z', 20));
    const { session } = start(main, spare);
    expect(await session.send('x')).toEqual({ reason: 'done' });
    expect([main.asked.length, spare.asked.length]).toEqual([3, 1]);
    expect(main.asked[1]!.messages).toEqual(main.asked[0]!.messages);
    // One line for each that was left, however often it was asked; what answers is its own.
    expect(models(session).map((line) => [line.finish, line.standIn?.by])).toEqual([['other', undefined], ['other', 'spare (small)'], ['calls', undefined], ['end', undefined]]);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('neither is reached for as long as is waited: the turn ends, saying since when its own was not', async () => {
    const main = scripted(outOfReach('2026-01-01T10:00:00.000Z', 20), outOfReach('2026-01-01T10:00:06.000Z', 20));
    const { session } = start(main, scripted(outOfReach('2026-01-01T10:00:03.000Z', 20)));
    expect(await session.send('x')).toMatchObject({ reason: 'failed', failure: 'unreachable' });
    expect(session.lines().findLast((line) => line.kind === 'turn-end')).toMatchObject({ failure: 'unreachable', since: '2026-01-01T10:00:06.000Z' });
  });

  it('only its own is out of reach: the other takes over at the third failure, as ever; with no key that its own takes, the other is waited for', async () => {
    const main = scripted(outOfReach('2026-01-01T10:00:00.000Z', 20), key);
    const spare = scripted(say('Here.'), outOfReach('2026-01-01T10:00:03.000Z', 20, say('Late.')));
    const { session, retries } = start(main, spare);
    expect(await session.send('x')).toEqual({ reason: 'done' });
    expect(retries()).toEqual([1000, 1000, 0]);
    expect(await session.send('y')).toEqual({ reason: 'done' });
    expect([main.asked.length, spare.asked.length]).toEqual([2, 2]);
  });

  it('the conversation does not fit the other: it is not asked, its own goes on trying, and the record says why', async () => {
    const main = scripted(say('Long.', { cost: { in: 150_000, out: 1000 } }), overloaded, say('Fine.', { cost: { in: 150_000, out: 1000 } }), key);
    const spare = scripted();
    const { session, retries } = start(main, spare, {}, 128_000);
    await session.send('One');
    const end = await session.send('Two');
    expect(retries()).toEqual([1000, 2000, 4000, 8000, 16_000]);
    expect(end).toEqual({ reason: 'failed', failure: 'overloaded', error: '529 · overloaded_error: Overloaded' });
    expect(models(session).at(-1)!.noStandIn).toMatchObject({ by: 'spare (small)', window: 128_000 });
    expect(models(session).at(-1)!.noStandIn!.used).toBeGreaterThan(151_000);
    expect(spare.asked).toHaveLength(0);
    await session.send('Three');
    expect(models(session).at(-1)!.noStandIn).toBeUndefined();
  });

  it('the other finds the conversation too long: nothing is set aside for that', async () => {
    const main = scripted(say('Here.', { cost: { in: 100_000, out: 10 } }), key);
    const spare = scripted({ failure: 'full', kind: 'too-large', message: 'prompt is too long' });
    const { session } = start(main, spare, {}, 128_000);
    await session.send('One');
    expect(await session.send('Two')).toEqual({ reason: 'failed', failure: 'key', error: '401 · invalid key' });
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    expect(models(session).at(-1)!.noStandIn).toMatchObject({ window: 128_000 });
  });

  it('stopped while the other answers: stopped, as any turn', async () => {
    const spare: Model = { ask: (_request, signal) => new Promise((done) => signal.addEventListener('abort', () => done(say('Half', { finish: 'stopped' })))) };
    const { session } = start(scripted(key), spare);
    const turn = session.send('x');
    while (!session.lines().some((line) => line.kind === 'model')) await new Promise((done) => setTimeout(done, 5));
    session.stop();
    expect(await turn).toEqual({ reason: 'stopped' });
  });

  it('a member works with the one its lead works with now, and has one to stand in of its own', async () => {
    // The lead's own is down: its member is asked of the other from the start.
    const spare = scripted(say('Split.', { calls: [{ tool: 'member', args: { name: 'api', task: 'Look at the api.' } }], finish: 'calls' }), say('Looked.'), say('All done.'));
    const main = scripted(key);
    const { session } = start(main, spare);
    expect(await session.send('Split it')).toEqual({ reason: 'done' });
    expect(main.asked).toHaveLength(1);
    expect(spare.asked).toHaveLength(3);
    // And one whose lead's own fails only for the member goes over by itself.
    const flaky = scripted(say('Split.', { calls: [{ tool: 'member', args: { name: 'api', task: 'Look at the api.' } }], finish: 'calls' }), key, say('Done too.'));
    const other = scripted(say('Looked, in its place.'));
    const second = start(flaky, other);
    expect(await second.session.send('Split it')).toEqual({ reason: 'done' });
    expect(other.asked).toHaveLength(1);
  });
});

describe('another model chosen while a turn runs', () => {
  it('has the next question; the answer at work, its thinking and its cost stay the one\'s it was asked of', async () => {
    let session!: Session;
    const second = scripted(say('Second.', { cost: { in: 7, out: 3, model: 'small-2026' } }), say('Third.', { cost: { in: 7, out: 3 } }));
    const first = scripted((): Promise<Answer> => {
      session.setModel(second, 'other (small) thinking=low', 50_000);
      return Promise.resolve(say('', { said: [{ type: 'think', text: 'hm', opaque: 'signed' }, { type: 'text', text: 'Looking.' }], calls: [{ tool: 'shell', args: { command: 'echo hi' } }], finish: 'calls' }));
    });
    const made = start(first, undefined);
    ({ session } = made);
    await session.send('Look.');
    expect(session.lines().flatMap((line) => ((line.kind === 'said' && line.who === 'agent') || line.kind === 'model' ? [[line.kind, line.kind === 'said' ? line.model : line.asked]] : []))).toEqual([
      ['model', 'main (large)'],
      ['said', 'main (large)'],
      ['model', 'other (small)'],
      ['said', 'other (small)'],
    ]);
    // What the service calls it stays as the service said it.
    expect(models(session).at(-1)).toMatchObject({ asked: 'other (small)', model: 'small-2026' });
    // Written with a signature the other does not accept.
    expect(words(second.asked[0]!)).not.toContain('signed');
    expect(words(second.asked[0]!)).toContain('Looking.');
    expect(session.window()).toBe(50_000);
    await session.send('Go on.');
    expect(second.asked).toHaveLength(2);
    expect(check(session.lines()).broken).toEqual([]);
    expect(Object.values(openDigests(made.home, 'UTC').of(session.id)!.days)[0]!.by).toEqual({ main: [100, 10, 0, 0, 1], other: [14, 6, 0, 0, 2] });
  });

  it('while the one before keeps failing: the stand-in is said to answer for the one that failed, and the next question is the new one\'s', async () => {
    let session!: Session;
    const second = scripted(say('Mine from here on.'));
    const first = scripted((live, signal) => {
      session.setModel(second, 'other (small)', 50_000);
      return (overloaded as (live: (event: ModelLive) => void, signal: AbortSignal) => Promise<Answer | Failure>)(live, signal);
    });
    const spare = scripted(say('Looking.', { calls: [{ tool: 'shell', args: { command: 'echo hi' } }], finish: 'calls' }));
    ({ session } = start(first, spare));
    expect(await session.send('Look.')).toEqual({ reason: 'done' });
    expect(models(session).map((line) => [line.asked, line.standIn?.by, line.standIn?.of])).toEqual([
      ['main (large)', undefined, undefined],
      [undefined, 'spare (small)', 'main (large)'],
      ['other (small)', undefined, undefined],
    ]);
  });

  it('a question beside the turn and a member begun in it have the new one', async () => {
    let session!: Session;
    const second = scripted(say('The member\'s.'), say('Done.'));
    const first = scripted((): Promise<Answer> => {
      session.setModel(second, 'other (small)', 50_000);
      expect(session.aside()).toMatchObject({ model: second, speaking: 'other (small)', label: 'other (small)' });
      return Promise.resolve(say('', { said: [], calls: [{ tool: 'member', args: { task: 'Look around.', name: 'scout' } }], finish: 'calls' }));
    });
    ({ session } = start(first, undefined));
    await session.send('Have it looked at.');
    expect(session.members()[0]).toMatchObject({ model: 'other' });
    expect(session.member(session.members()[0]!.session)!.lines.find((line) => line.kind === 'model')).toMatchObject({ asked: 'other (small)' });
  });
});

describe('a model chosen whose window the conversation does not fit', () => {
  const long = { cost: { in: 50_000, out: 10 } };
  const refused: Failure = { failure: 'full', message: 'too many tokens' };
  const noKey: Failure = { failure: 'other', kind: 'key', message: '401 · invalid key' };

  it('the one at work writes the handoff, then the other goes on', async () => {
    const main = scripted(say('Read.', long), say('Handoff: read.'));
    const small = scripted(say('On it.'));
    const { session } = start(main, undefined);
    await session.send('Read it.');
    const change = session.changeModel(small, 'other (small)', 32_000);
    // Until it is taken, the window is told of the one in use.
    expect(session.window()).toBe(200_000);
    expect(await change).toBe('taken');
    expect(session.window()).toBe(32_000);
    await expect.poll(() => session.running).toBe(false);
    await session.send('Go on.');
    expect([main.asked.length, small.asked.length]).toEqual([2, 1]);
    expect(words(small.asked[0]!)).toContain('Handoff: read.');
    expect(session.lines().filter((line) => line.kind === 'set' && line.what === 'model').map((line) => line.kind === 'set' && line.to)).toEqual(['main (large)', 'other (small)']);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('one it fits is taken at once', async () => {
    const main = scripted(say('Read.'));
    const { session } = start(main, undefined);
    await session.send('Read it.');
    expect(session.changeModel(scripted(), 'other (small)', 32_000)).toBeUndefined();
    expect(session.window()).toBe(32_000);
  });

  it('while a turn runs: before its next question, the handoff by the one at work', async () => {
    let change: unknown;
    const small = scripted(say('Done.'));
    const main = scripted(say('Ready.', long), async () => {
      change = session.changeModel(small, 'other (small)', 32_000);
      return { said: [], calls: [{ tool: 'shell', args: { command: 'echo one' } }], ...long, finish: 'calls' };
    }, say('Handoff: one printed.'));
    const { session } = start(main, undefined);
    await session.send('Hello.');
    expect(await session.send('Print one.')).toEqual({ reason: 'done' });
    expect(await change).toBe('taken');
    expect([main.asked.length, small.asked.length]).toEqual([3, 1]);
    expect(session.lines().filter((line) => line.kind === 'turn-start')).toHaveLength(2);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('chosen as the last answer of a turn came: after the turn', async () => {
    let change: unknown;
    const small = scripted();
    const main = scripted(say('Ready.', long), async () => {
      change = session.changeModel(small, 'other (small)', 32_000);
      return say('Read.', long);
    }, say('Handoff: read.'));
    const { session } = start(main, undefined);
    await session.send('Hello.');
    await session.send('Read it.');
    expect(await change).toBe('taken');
    expect(session.window()).toBe(32_000);
  });

  it('no handoff could be written: it stays, and the same chosen again is taken and writes it itself, of the conversation in short', async () => {
    const main = scripted(say('Read.', long), noKey);
    const small = scripted(say('Handoff: read, in short.'), say('On it.'));
    const { session } = start(main, undefined);
    await session.send('Read it.');
    expect(await session.changeModel(small, 'other (small)', 32_000)).toEqual({ stays: 'failed', error: noKey.message });
    await expect.poll(() => session.running).toBe(false);
    expect([session.running, session.window()]).toEqual([false, 200_000]);
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
    expect(session.changeModel(small, 'other (small)', 32_000)).toBeUndefined();
    expect(await session.send('Go on.')).toEqual({ reason: 'done' });
    expect([main.asked.length, small.asked.length]).toEqual([2, 2]);
    expect(small.asked[0]!.tools).toEqual([]);
    expect(words(small.asked[1]!)).toContain('Handoff: read, in short.');
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('the one before was removed from the settings: the other is taken at the first choice, and writes the handoff itself', async () => {
    const main = scripted(say('Read.', long));
    const small = scripted(say('Handoff: read, in short.'), say('On it.'));
    const { session } = start(main, undefined);
    await session.send('Read it.');
    expect(session.changeModel(small, 'other (small)', 32_000, true)).toBeUndefined();
    expect(await session.send('Go on.')).toEqual({ reason: 'done' });
    expect([main.asked.length, small.asked.length]).toEqual([1, 2]);
    expect(words(small.asked[1]!)).toContain('Handoff: read, in short.');
  });

  it('one it fits chosen instead, before the handoff is asked for or while it is written: taken at once, and nothing is set aside', async () => {
    const waits: Step = (_live, signal) => new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' })));
    for (const begun of [false, true]) {
      const main = scripted(say('Read.', long), waits);
      const { session } = start(main, undefined);
      await session.send('Read it.');
      const first = session.changeModel(scripted(), 'other (small)', 32_000);
      if (begun) await expect.poll(() => main.asked.length).toBe(2);
      expect(session.changeModel(scripted(), 'third (large)', 200_000)).toBeUndefined();
      expect(await first).toBe('replaced');
      await expect.poll(() => session.running).toBe(false);
      expect(main.asked).toHaveLength(begun ? 2 : 1);
      expect(session.lines().some((line) => line.kind === 'forgot')).toBe(false);
      expect(check(session.lines()).broken).toEqual([]);
    }
  });

  it('an error thrown while it is written is a failure like any other, once', async () => {
    const main = scripted(say('Read.', long));
    const { session } = start(main, undefined);
    await session.send('Read it.');
    expect(await session.changeModel(scripted(), 'other (small)', 32_000)).toMatchObject({ stays: 'failed' });
    await expect.poll(() => session.running).toBe(false);
    expect(session.running).toBe(false);
    expect(main.asked).toHaveLength(2);
  });

  it('stopped while it is written, it stays; another chosen meanwhile takes its place', async () => {
    const waits: Step = (_live, signal) => new Promise((done) => signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' })));
    const main = scripted(say('Read.', long), waits, say('Handoff: read.'), waits);
    const { session } = start(main, undefined);
    await session.send('Read it.');
    const first = session.changeModel(scripted(), 'other (small)', 32_000);
    await expect.poll(() => main.asked.length).toBe(2);
    session.stop();
    expect(await first).toEqual({ stays: 'stopped' });
    await expect.poll(() => session.running).toBe(false);
    expect(session.window()).toBe(200_000);
    const second = session.changeModel(scripted(), 'other (small)', 32_000);
    expect(session.changeModel(scripted(), 'third (large)', 400_000)).toBeUndefined();
    expect(await second).toBe('replaced');
  });
});
