/** Room made in time: a handoff that does not come at the first asking, through a turn that goes on. */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Failure, Model, Request } from '@sccode/kernel';

import { posixShell } from './testing.ts';
import { roomIn } from './handoff.ts';
import { APP_SEED, HANDOFF, HANDOFF_ASKED, openSession, type Session, type SessionSetup } from './session.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const WINDOW = 100_000;
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const textsOf = (request: Request): string[] => request.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''));

/**
 * A model at work through a long turn: each step takes 2,000 tokens more, as its service counts them, from 70,000 on; a
 * request for a handoff is answered by `handoff`, in turn. It ends by itself after `steps` steps.
 */
function atWork(handoff: (request: Request, nth: number) => Answer | Failure, steps = 40, more: Partial<SessionSetup> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-room-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'project');
  mkdirSync(project);
  let used = 70_000;
  let asked = 0;
  let step = 0;
  /** What each question of the turn itself came to. */
  const questions: number[] = [];
  const model: Model = {
    async ask(request) {
      if (textsOf(request).some((text) => text === HANDOFF || text === HANDOFF_ASKED)) return handoff(request, (asked += 1));
      // Set aside: small again.
      if (session.lines().some((line) => line.kind === 'forgot') && used > 60_000) used = 8_000;
      questions.push((used += 2_000));
      step += 1;
      return step > steps
        ? { said: [{ type: 'text', text: 'All done.' }], calls: [], cost: { in: used, out: 10 }, finish: 'end' }
        : { said: [], calls: [{ tool: 'shell', args: { command: `echo ${String(step)}` } }], cost: { in: used, out: 10 }, finish: 'calls' };
    },
  };
  const session: Session = openSession({ home, project, model, window: WINDOW, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', snapshots: false, ...more });
  open.push(session);
  return { session, questions, asked: () => asked };
}

const words = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 80_000, out: 200 }, finish: 'end' });
const looks = (text = ''): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls: [{ tool: 'shell', args: { command: 'echo looking' } }], cost: { in: 80_000, out: 20 }, finish: 'calls' });
const notes = (session: Session): string[] => session.lines().flatMap((line) => (line.kind === 'forgot' ? [line.note] : []));

describe('when a handoff is asked for', () => {
  it('at four fifths of a window, of a large one later: with 32,768 tokens left; of a very large one at 300,000', () => {
    expect([32_000, 128_000, 163_840].map(roomIn)).toEqual([25_600, 102_400, 131_072]);
    expect([200_000, 256_000, 1_000_000].map(roomIn)).toEqual([167_232, 223_232, 300_000]);
  });
  it('a conversation in a window of 200,000 goes on past four fifths of it, and is not let grow to its end', async () => {
    const at: number[] = [];
    const { session, questions } = atWork(() => (at.push(questions.at(-1)!), words('Handoff: sixty steps, near the end.')), 60, { window: 200_000 });
    expect(await session.send('do sixty steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual(['Handoff: sixty steps, near the end.']);
    expect(at).toHaveLength(1);
    expect(at[0]).toBeGreaterThan(160_000);
    expect(at[0]).toBeLessThan(172_000);
  });
});

describe('a handoff that does not come at the first asking', () => {
  it('the model goes on calling instead of writing one', async () => {
    const { session, questions } = atWork((request) => (request.tools.length > 0 ? looks() : words('Handoff: forty steps, at the sixth.')));
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual(['Handoff: forty steps, at the sixth.']);
    expect(Math.max(...questions)).toBeLessThan(WINDOW);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('the service fails just then, and answers again after', async () => {
    const { session, questions } = atWork((_request, nth) => (nth === 1 ? { failure: 'other', message: '502 Bad Gateway', transient: true, cost: {} } : words('Handoff: written at the second asking.')));
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual(['Handoff: written at the second asking.']);
    expect(Math.max(...questions)).toBeLessThan(WINDOW);
  });

  it('it only thinks', async () => {
    const thinks: Answer = { said: [{ type: 'think', text: 'The handoff: …' }], calls: [], cost: { in: 80_000, out: 300 }, finish: 'end' };
    const { session, questions } = atWork((request) => (request.tools.length > 0 ? thinks : words('Handoff: in words.')));
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual(['Handoff: in words.']);
    expect(Math.max(...questions)).toBeLessThan(WINDOW);
  });

  it('asked for again as the conversation grows, not with every step; and it is said where it was not written', async () => {
    const down: Failure = { failure: 'other', kind: 'overloaded', message: '529', transient: true, cost: {} };
    const { session, questions, asked } = atWork(() => down);
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    // From 80,000 to 152,000 tokens, a twentieth of the window apart: the steps are of 2,000.
    expect(asked()).toBeGreaterThan(8);
    expect(asked()).toBeLessThan(16);
    expect(questions).toHaveLength(41);
    expect(notes(session)).toEqual([]);
    const items = transcript(session.lines()).turns.at(-1)!.items;
    expect(items.filter((item) => item.kind === 'crowded')).toHaveLength(asked());
    expect(items.find((item) => item.kind === 'crowded')).toMatchObject({ failure: 'overloaded' });
    expect(JSON.stringify(items)).not.toContain(HANDOFF);
  });

  it('one that is written says nothing of the askings before it that came to nothing in the same go', async () => {
    const { session } = atWork((request) => (request.tools.length > 0 ? looks() : words('Handoff: whole.')));
    await session.send('do forty steps');
    const { items } = transcript(session.lines()).turns.at(-1)!;
    expect(items.map((item) => item.kind).filter((kind) => kind !== 'work' && kind !== 'words')).toEqual(['handoff']);
    // Nor of what was said in them.
    expect(items.filter((item) => item.kind === 'words' && item.handoff === true)).toEqual([]);
  });

  it('what its service counted of a conversation it had no room for is what it takes, not what was thought', async () => {
    const { session } = atWork((request, nth) => {
      if (nth > 1) return words(`Handoff: ${request.tools.length === 0 ? 'in short' : 'whole'}.`);
      return { failure: 'full', kind: 'too-large', message: 'The context was full: the service had no room left for an answer (finish reason "length").', cost: { in: 40_000, out: 0 } };
    });
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    expect(notes(session)[0]).toBe('Handoff: in short.');
    expect(session.window()).toBe(34_000);
  });

  it('the service will not have the request, in words nobody knows: asked for of the conversation in short', async () => {
    const no: Failure = { failure: 'refused', kind: 'request', message: '400 · E1021', cost: {} };
    const { session } = atWork((request) => (request.tools.length > 0 ? no : words('Handoff: in short.')));
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual(['Handoff: in short.']);
  });

  it('nothing is set aside without one as long as the conversation fits', async () => {
    const { session, asked } = atWork(() => ({ said: [], calls: [], cost: { in: 80_000, out: 0 }, finish: 'end' }), 6);
    expect(await session.send('do six steps')).toEqual({ reason: 'done' });
    expect(asked()).toBe(2);
    expect(notes(session)).toEqual([]);
    // Nor when the person asks for it: that says what came of it.
    expect(await session.compact()).toEqual({ reason: 'failed', error: 'the model wrote no handoff' });
    expect(notes(session)).toEqual([]);
  });

  it('a word before a call is no handoff: nothing is set aside for it', async () => {
    const { session } = atWork((request, nth) => (nth === 1 ? looks('Let me look at the file first.') : words('Handoff: whole.')));
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual(['Handoff: whole.']);
  });

  const LOOK = 'Let me look at the file first.';
  const thinks: Answer = { said: [{ type: 'think', text: 'The handoff: …' }], calls: [], cost: { in: 80_000, out: 300 }, finish: 'end' };
  const cut = (text = ''): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls: [], cost: { in: 80_000, out: 300 }, finish: 'cut' });
  /** The call came as words, which its service did not read as one. */
  const written: Answer = { ...words(LOOK), written: true };
  it.each<[string, (request: Request, nth: number) => Answer]>([
    ['and then it only thinks', (request, nth) => (request.tools.length === 0 ? words('Handoff: in short.') : nth === 1 ? looks(LOOK) : thinks)],
    ['and then it is cut off with nothing said', (request, nth) => (request.tools.length === 0 ? words('Handoff: in short.') : nth === 1 ? looks(LOOK) : cut())],
    ['with the call written out as words', (request) => (request.tools.length === 0 ? words('Handoff: in short.') : written)],
    ['after the first half of one', (request, nth) => (request.tools.length === 0 ? words('Handoff: in short.') : nth === 1 ? cut('Handoff: the first half') : looks(LOOK))],
    ['also of the conversation in short', (request, nth) => (request.tools.length > 0 || nth === 3 ? looks(LOOK) : words('Handoff: in short.'))],
  ])('nor is one %s', async (_how, handoff) => {
    const { session } = atWork(handoff);
    expect(await session.send('do forty steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual(['Handoff: in short.']);
  });

  it('nothing but words before calls, of the conversation in short too: none was written', async () => {
    const { session } = atWork(() => looks(LOOK), 8);
    expect(await session.send('do eight steps')).toEqual({ reason: 'done' });
    expect(notes(session)).toEqual([]);
  });

  /** So many turns, each of two questions and 4,000 tokens more. */
  const shortTurns = async (handoff: (request: Request, nth: number) => Answer | Failure, turns: number) => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-room-'));
    made.push(root);
    const project = join(root, 'project');
    mkdirSync(project);
    let used = 74_000;
    const whole: number[] = [];
    const short: number[] = [];
    let nth = 0;
    const model: Model = {
      async ask(request) {
        if (textsOf(request).some((text) => text === HANDOFF)) {
          (request.tools.length > 0 ? whole : short).push(session.lines().filter((line) => line.kind === 'turn-start').length);
          return handoff(request, (nth += 1));
        }
        used += 2_000;
        return request.messages.at(-1)!.role === 'tool' ? { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: { in: used, out: 10 }, finish: 'end' } : { said: [], calls: [{ tool: 'shell', args: { command: 'echo a' } }], cost: { in: used, out: 10 }, finish: 'calls' };
      },
    };
    const session: Session = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project, model, window: WINDOW, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', snapshots: false });
    open.push(session);
    for (let turn = 1; turn <= turns; turn += 1) expect(await session.send(`step ${String(turn)}`)).toEqual({ reason: 'done' });
    return { session, whole, short, model };
  };

  it('one that writes none is not asked for one anew in every turn, and of the whole conversation once', async () => {
    const { session, whole, short, model } = await shortTurns(() => thinks, 5);
    // 78,000 tokens after the first turn, 94,000 after the last: at 80,000, and each 5,000 after it.
    expect(whole).toHaveLength(1);
    expect(short.length).toBeGreaterThan(1);
    expect(short.length).toBeLessThanOrEqual(4);
    // Another model has not been asked yet.
    session.setModel(model, 'other (m)', WINDOW);
    await session.send('one more');
    expect(whole).toHaveLength(2);
  });

  it('nor is one that stands in for a model that keeps failing, turn after turn; its own is asked of the whole once it answers', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-room-'));
    made.push(root);
    const project = join(root, 'project');
    mkdirSync(project);
    let used = 81_000;
    let away = true;
    const asked: string[] = [];
    const answers = (who: string): Model => ({
      async ask(request) {
        if (who === 'main' && away) return { failure: 'other', kind: 'overloaded', message: '529', transient: true, cost: {} };
        if (textsOf(request).some((text) => text === HANDOFF)) {
          asked.push(`${who} ${request.tools.length > 0 ? 'whole' : 'short'}`);
          return who === 'main' ? words('Handoff: by its own.') : thinks;
        }
        return { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: { in: (used += 100), out: 10 }, finish: 'end' };
      },
    });
    const session = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project, model: answers('main'), modelName: 'main', standIn: () => ({ model: answers('spare'), window: WINDOW, label: 'spare' }), window: WINDOW, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', snapshots: false });
    open.push(session);
    for (let turn = 1; turn <= 10; turn += 1) expect(await session.send(`step ${String(turn)}`)).toEqual({ reason: 'done' });
    expect(asked).toEqual(['spare whole', 'spare short']);
    away = false;
    used += 6_000;
    await session.send('one more');
    await session.send('and another');
    expect(asked).toEqual(['spare whole', 'spare short', 'main whole']);
    expect(notes(session)).toEqual(['Handoff: by its own.']);
  });

  it('one whose service failed is asked again in the next turn', async () => {
    const { whole } = await shortTurns(() => ({ failure: 'other', kind: 'overloaded', message: '529', transient: true, cost: {} }), 3);
    expect(new Set(whole)).toEqual(new Set([2, 3]));
  });

  it('nothing more is asked for once the budget is used up', async () => {
    const { session, asked } = atWork(() => {
      session.setBudget(1);
      return cut();
    }, 8);
    expect(await session.send('do eight steps')).toMatchObject({ reason: 'budget' });
    expect(asked()).toBe(1);
  });

  it('nor is the turn\'s own question asked once asking for one used it up', async () => {
    const { session, questions } = atWork(() => {
      session.setBudget(1);
      return words('Handoff: written with the last of it.');
    }, 8);
    let before = 0;
    session.on(() => {
      if (before === 0 && notes(session).length > 0) before = questions.length;
    });
    expect(await session.send('do eight steps')).toMatchObject({ reason: 'budget' });
    expect(questions.length).toBe(before);
    expect(notes(session)).toHaveLength(1);
  });

  it('asked for by the person while a turn runs, and none comes: it is said, once, and not as one to be asked for again', async () => {
    const { session } = atWork(() => thinks, 2);
    let done = false;
    session.on(() => {
      if (done || !session.lines().some((line) => line.kind === 'result')) return;
      done = true;
      void session.compact();
    });
    expect(await session.send('do two steps')).toEqual({ reason: 'done' });
    const said = transcript(session.lines()).turns.at(-1)!.items.filter((item) => item.kind === 'crowded');
    expect(said).toMatchObject([{ asked: true }]);
  });
});
