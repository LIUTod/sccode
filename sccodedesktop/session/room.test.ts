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
    expect(transcript(session.lines()).turns.at(-1)!.items.map((item) => item.kind).filter((kind) => kind !== 'work' && kind !== 'words')).toEqual(['handoff']);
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
    expect(notes(session)).toEqual([expect.stringContaining('Handoff: whole.')]);
  });
});
