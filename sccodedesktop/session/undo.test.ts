/** Undo: the files the hands changed go back as they were after the turn chosen, on this branch or another. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { check, type Fact, type Line } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import { real, type Confinement } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell } from './testing.ts';
import { planUndo } from './undo.ts';

/** A fact before it is stamped with its time: each kind keeps its own fields. */
type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> : never) : never;

/** A record from facts, numbered as lines. */
function record(...facts: Draft[]): Line[] {
  return facts.map((fact, line) => ({ ...fact, at: '2026-12-17T09:00:00.000Z', line }) as Line);
}
const turn = (n: number, after: number, ...changes: { path: string; before?: string; after?: string }[]): Draft[] => [
  { kind: 'turn-start', n, after, by: 'person' },
  ...changes.flatMap((change, k): Draft[] => [
    { kind: 'call', id: `c${String(n)}.${String(k + 1)}`, tool: 'write', args: {} },
    { kind: 'result', call: `c${String(n)}.${String(k + 1)}`, ok: true, changed: [change] },
  ]),
  { kind: 'turn-end', n, reason: 'done' },
];

describe('the plan', () => {
  // Turn 1 creates a; turn 2 changes a and creates b.
  const linear = record(...turn(1, 0, { path: '/a', after: 'files/a1' }), ...turn(2, 1, { path: '/a', before: 'files/a1', after: 'files/a2' }, { path: '/b', after: 'files/b1' }));

  it('back along this branch: each file to how it was before this branch first changed it', () => {
    expect(planUndo(linear, 2, 1)).toEqual([
      { path: '/a', to: 'files/a1', now: 'files/a2' },
      { path: '/b', now: 'files/b1' },
    ]);
    expect(planUndo(linear, 2, 0)).toEqual([
      { path: '/a', now: 'files/a2' },
      { path: '/b', now: 'files/b1' },
    ]);
    expect(planUndo(linear, 2, 2)).toEqual([]);
  });

  it('a file changed and changed back on the way needs nothing', () => {
    const back = record(...turn(1, 0, { path: '/f', after: 'files/f1' }), ...turn(2, 1, { path: '/f', before: 'files/f1', after: 'files/f2' }, { path: '/f', before: 'files/f2', after: 'files/f1' }));
    expect(planUndo(back, 2, 1)).toEqual([]);
  });

  it('a file only the other branch changed should now be as it was where the branches part', () => {
    // d was made in turn 1; turn 2 changed it; turn 3, grown from 1, left it alone.
    const tree = record(...turn(1, 0, { path: '/d', after: 'files/d1' }), ...turn(2, 1, { path: '/d', before: 'files/d1', after: 'files/d2' }), ...turn(3, 1));
    expect(planUndo(tree, 3, 2)).toEqual([{ path: '/d', to: 'files/d2', now: 'files/d1' }]);
  });

  it('to another branch: back to where they part, then forward along the other', () => {
    // After an undo to 1, turn 3 grew from 1 and changed a again.
    const tree = [...linear, ...record(...turn(3, 1, { path: '/a', before: 'files/a1', after: 'files/a3' }))].map((line, i) => ({ ...line, line: i }));
    expect(planUndo(tree, 3, 2)).toEqual([
      { path: '/a', to: 'files/a2', now: 'files/a3' },
      { path: '/b', to: 'files/b1' },
    ]);
    expect(planUndo(tree, 2, 3)).toEqual([
      { path: '/a', to: 'files/a3', now: 'files/a2' },
      { path: '/b', now: 'files/b1' },
    ]);
  });
});

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };

describe('undo in a session', () => {
  function setup(answers: Answer[]) {
    const root = mkdtempSync(join(tmpdir(), 'sccode-undo-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = real(join(root, 'project'));
    mkdirSync(project);
    const model: Model = {
      async ask() {
        const next = answers.shift();
        if (next === undefined) throw new Error('the script ran out');
        return next;
      },
    };
    const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC' });
    open.push(session);
    return { project, session };
  }

  it('files go back; a file made in an undone turn goes away; the person\'s later change is kept unless they say so', async () => {
    const { project, session } = setup([
      said('', [{ tool: 'write', args: { path: 'a.txt', content: 'one\n' } }]),
      said('Made a.'),
      said('', [
        { tool: 'edit', args: { path: 'a.txt', old_string: 'one', new_string: 'two' } },
        { tool: 'write', args: { path: 'b.txt', content: 'bee\n' } },
        { tool: 'write', args: { path: 'c.txt', content: 'sea\n' } },
      ]),
      said('Changed a, made b and c.'),
    ]);
    await session.send('make a');
    await session.send('change a, make b and c');
    // The person edits c by hand afterwards.
    writeFileSync(join(project, 'c.txt'), 'the person\'s sea\n');

    const undone = await session.undo(1);
    expect(readFileSync(join(project, 'a.txt'), 'utf8')).toBe('one\n');
    expect(existsSync(join(project, 'b.txt'))).toBe(false);
    expect(readFileSync(join(project, 'c.txt'), 'utf8')).toBe('the person\'s sea\n');
    expect(undone).toEqual({ restored: [join(project, 'a.txt'), join(project, 'b.txt')], kept: [{ path: join(project, 'c.txt'), why: 'it was changed after the agent last changed it', reason: 'changed' }] });
    expect(session.lines().at(-1)).toMatchObject({ kind: 'undo', to: 1, by: 'person', restored: [join(project, 'a.txt'), join(project, 'b.txt')] });
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('the person may say: put it back anyway; and the next turn grows from the turn undone to', async () => {
    const { project, session } = setup([
      said('', [{ tool: 'write', args: { path: 'c.txt', content: 'sea\n' } }]),
      said('Made c.'),
      said('Next.'),
    ]);
    await session.send('make c');
    writeFileSync(join(project, 'c.txt'), 'the person\'s sea\n');
    const forced = await session.undo(0, [join(project, 'c.txt')]);
    expect(forced.restored).toEqual([join(project, 'c.txt')]);
    expect(existsSync(join(project, 'c.txt'))).toBe(false);
    await session.send('again');
    expect(session.lines().filter((line) => line.kind === 'turn-start').map((line) => (line.kind === 'turn-start' ? [line.n, line.after] : []))).toEqual([[1, 0], [2, 0]]);
    await expect(session.undo(9)).rejects.toThrow('there is no turn 9');
  });
});
