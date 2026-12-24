/** What a task takes and how far it is: the list the model keeps where the person sees it. */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome } from '@sccode/home/store';
import type { Answer, Model } from '@sccode/kernel';

import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell } from './testing.ts';
import { todoIn } from './todo.ts';
import { transcript } from './transcript.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const list = (...items: [string, string][]): Answer['calls'] => [{ tool: 'todo', args: { items: items.map(([text, state]) => ({ text, state })) } }];

function setup(answers: Answer[]): Session {
  const root = mkdtempSync(join(tmpdir(), 'sccode-todo-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const model: Model = { ask: async () => answers.shift()! };
  const session = openSession({ home: openHome(join(root, '.sccode'), APP_SEED), project, model, confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] }, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC' });
  open.push(session);
  return session;
}

describe('the list of what a task takes', () => {
  it('the last one given stands, whole; the model is told how much of it is done', async () => {
    const session = setup([said('', list(['Read the config', 'doing'], ['Fix it', 'todo'])), said('', list(['Read the config', 'done'], ['Fix it', 'doing'])), said('Half way.')]);
    expect(todoIn(transcript(session.lines()))).toBeUndefined();
    await session.send('fix the config');
    const results = session.lines().flatMap((line) => (line.kind === 'result' ? [line.text] : []));
    expect(results).toEqual(['Shown: 0 of 2 done.', 'Shown: 1 of 2 done.']);
    expect(todoIn(transcript(session.lines()))).toEqual({ items: [{ text: 'Read the config', state: 'done' }, { text: 'Fix it', state: 'doing' }], done: 1, turn: 1 });
  });

  it('its states in the words models have for them elsewhere are taken as what they mean; a long step is cut, not refused', async () => {
    const session = setup([said('', list(['Read the config', 'completed'], ['Fix it', 'in_progress'], ['x'.repeat(300), 'pending'])), said('', list(['Fix it', 'maybe'])), said('Half way.')]);
    await session.send('fix the config');
    expect(session.lines().flatMap((line) => (line.kind === 'result' ? [line.text] : []))).toEqual(['Shown: 1 of 3 done.', 'Not shown: give up to 40 items, each a text and a state: todo, doing or done.']);
    expect(todoIn(transcript(session.lines()))?.items).toEqual([{ text: 'Read the config', state: 'done' }, { text: 'Fix it', state: 'doing' }, { text: `${'x'.repeat(199)}…`, state: 'todo' }]);
  });

  it('unfinished, it stays in the turns after; finished, it goes when the next turn begins; an empty one takes it away', async () => {
    const session = setup([said('', list(['One', 'todo'])), said('Later.'), said('Ok.'), said('', list(['One', 'done'])), said('Done.'), said('Next.'), said('', list(['Two', 'todo'])), said('', list()), said('None.')]);
    await session.send('a');
    await session.send('b');
    expect(todoIn(transcript(session.lines()))?.turn).toBe(1);
    await session.send('c');
    expect(todoIn(transcript(session.lines()))).toMatchObject({ done: 1, turn: 3 });
    await session.send('d');
    expect(todoIn(transcript(session.lines()))).toBeUndefined();
    await session.send('e');
    expect(todoIn(transcript(session.lines()))).toBeUndefined();
  });

  it('undone with its turn, the one before stands again', async () => {
    const session = setup([said('', list(['One', 'todo'])), said('Ok.'), said('', list(['Two', 'todo'])), said('Ok.')]);
    await session.send('a');
    await session.send('b');
    expect(todoIn(transcript(session.lines()))?.items[0]?.text).toBe('Two');
    await session.undo(1, []);
    expect(todoIn(transcript(session.lines()))?.items[0]?.text).toBe('One');
  });

  it('what is not a list of items is refused, and changes nothing', async () => {
    const session = setup([said('', list(['One', 'todo'])), said('', [{ tool: 'todo', args: { items: [{ text: 'Two', state: 'almost' }] } }]), said('', [{ tool: 'todo', args: {} }]), said('Ok.')]);
    await session.send('a');
    const refused = session.lines().flatMap((line) => (line.kind === 'result' && !line.ok ? [line.text] : []));
    expect(refused).toEqual(['Not shown: give up to 40 items, each a text and a state: todo, doing or done.', 'Not shown: give up to 40 items, each a text and a state: todo, doing or done.']);
    expect(todoIn(transcript(session.lines()))?.items[0]?.text).toBe('One');
  });
});
