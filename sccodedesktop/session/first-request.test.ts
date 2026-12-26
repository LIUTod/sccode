/** The model is asked while the snapshot from before the turn is still being taken; nothing is touched before it is there. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { real, type Confinement } from '@sccode/hands';
import { check } from '@sccode/home/format';
import { openHome } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';

import { atLeast } from '../limits.ts';
import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { openSnapshots, type Snapshots } from './snapshot.ts';
import { LONG_MS, posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const done: Answer = { said: [{ type: 'text', text: 'Done.' }], calls: [], cost: {}, finish: 'end' };
const calls = (...all: Answer['calls']): Answer => ({ said: [], calls: all, cost: {}, finish: 'calls' });
const isMember = (request: Request): boolean => request.messages[0]?.role === 'user' && request.messages[0].who === 'lead';
const wait = (ms: number): Promise<void> => new Promise((over) => setTimeout(over, ms));

/** A project with one file, and snapshots of it that are taken only once `let` is called (`taken`: none ever, or late). */
function setup(answers: Answer[], members: Answer[] = [], more: Partial<SessionSetup> = {}, taken?: (store: Snapshots) => Snapshots) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-first-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const at = join(real(project), 'a.txt');
  writeFileSync(at, 'before\n');
  let go!: () => void;
  const gone = new Promise<void>((over) => (go = over));
  const store = openSnapshots(join(root, 'store'), real(project));
  const slow: Snapshots = { ...store, take: async () => (await gone, store.take()) };
  let asked = 0;
  const model: Model = {
    async ask(request) {
      if (isMember(request)) return members.shift() ?? done;
      asked += 1;
      return answers.shift() ?? done;
    },
  };
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const person = join(home.notes, 'person.md');
  const session = openSession({ home, project: real(project), model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', mode: 'trust', snapshots: taken === undefined ? slow : taken(store), ...more });
  open.push(session);
  return { project: real(project), at, session, let: go, asked: () => asked, notes: () => (existsSync(person) ? readFileSync(person, 'utf8') : ''), now: () => (existsSync(at) ? readFileSync(at, 'utf8') : undefined) };
}
const called = (session: Session): Promise<void> => expect.poll(() => session.lines().some((line) => line.kind === 'call'), { timeout: LONG_MS }).toBe(true);
const placeOf = (session: Session, kind: string): number => session.lines().findIndex((line) => line.kind === kind);

describe('a snapshot that is slow', () => {
  // A file that is there is written over only once it was read, which waits for nothing.
  const reads = { tool: 'read', args: { path: 'a.txt' } };
  const touches: readonly { readonly name: string; readonly before?: typeof reads; readonly call: Answer['calls'][number]; readonly member?: Answer }[] = [
    { name: 'a file written', before: reads, call: { tool: 'write', args: { path: 'a.txt', content: 'after\n' } } },
    { name: 'a file edited', call: { tool: 'edit', args: { path: 'a.txt', old_string: 'before', new_string: 'after' } } },
    { name: 'a command', call: { tool: 'shell', args: { command: 'echo after > a.txt' } } },
    { name: 'Python', call: { tool: 'python', args: { code: "open('a.txt', 'w', newline='\\n').write('after\\n')" } } },
    { name: 'a member', call: { tool: 'member', args: { task: 'Change it.' } }, member: calls({ tool: 'shell', args: { command: 'echo after > a.txt' } }) },
  ];
  it.each(touches)('$name, the model is asked at once, the file is touched only once it is there, and an undo puts it back', async ({ before, call, member }) => {
    const { session, at, let: go, asked, now } = setup([calls(...(before === undefined ? [] : [before]), call)], member === undefined ? [] : [member]);
    const turn = session.send('Change it.');
    await called(session);
    await wait(300);
    expect([asked(), now(), placeOf(session, 'snapshot')]).toEqual([1, 'before\n', -1]);
    go();
    expect(await turn).toEqual({ reason: 'done' });
    expect(now()).toBe('after\n');
    const lines = session.lines();
    expect(check(lines).broken).toEqual([]);
    expect(lines.filter((line) => line.kind === 'snapshot').map((line) => (line.kind === 'snapshot' ? [line.turn, line.edge] : []))).toEqual([[1, 'start'], [1, 'end']]);
    expect(placeOf(session, 'turn-start')).toBeLessThan(placeOf(session, 'snapshot'));
    expect(placeOf(session, 'snapshot')).toBeLessThan(session.lines().findLastIndex((line) => line.kind === 'result'));
    expect(await session.undo(0)).toMatchObject({ restored: [at], kept: [] });
    expect(now()).toBe('before\n');
  }, atLeast(LONG_MS * 2));

  it('reading goes on meanwhile, and an answer without a hand ends the turn once it is there', async () => {
    const { session, let: go, asked } = setup([calls({ tool: 'read', args: { path: 'a.txt' } })]);
    const turn = session.send('What is in it?');
    await expect.poll(asked, { timeout: LONG_MS }).toBe(2);
    expect(session.lines().find((line) => line.kind === 'result')).toMatchObject({ ok: true });
    await expect.poll(() => placeOf(session, 'turn-end') > 0, { timeout: LONG_MS }).toBe(true);
    expect(session.running).toBe(true);
    go();
    expect(await turn).toEqual({ reason: 'done' });
    expect(session.lines().filter((line) => line.kind === 'snapshot').map((line) => (line.kind === 'snapshot' ? line.edge : ''))).toEqual(['start', 'end']);
    expect(check(session.lines()).broken).toEqual([]);
  });

  it('stopped while a hand waits: nothing was touched, and the next turn has both of its own', async () => {
    const { session, let: go, now } = setup([calls({ tool: 'shell', args: { command: 'echo after > a.txt' } }), calls({ tool: 'shell', args: { command: 'echo later > a.txt' } })]);
    const turn = session.send('Change it.');
    await called(session);
    session.stop();
    await expect.poll(() => session.lines().find((line) => line.kind === 'result'), { timeout: LONG_MS }).toMatchObject({ ok: false });
    go();
    expect(await turn).toMatchObject({ reason: 'stopped' });
    expect(now()).toBe('before\n');
    expect(await session.send('Now.')).toEqual({ reason: 'done' });
    expect(now()).toBe('later\n');
    expect(check(session.lines()).broken).toEqual([]);
    await session.undo(1);
    expect(now()).toBe('before\n');
  });

  it('one that never comes: the hands wait until that is known, and an undo goes by what they recorded', async () => {
    let say!: () => void;
    const known = new Promise<void>((over) => (say = over));
    const { session, at, now } = setup([calls(reads, { tool: 'write', args: { path: 'a.txt', content: 'after\n' } }, { tool: 'shell', args: { command: 'echo x > b.txt' } })], [], {}, (store) => ({ ...store, take: async () => (await known, undefined), why: () => 'the snapshot could not be taken: it takes longer than 8 s' }));
    const turn = session.send('Change it.');
    await called(session);
    await wait(300);
    expect(now()).toBe('before\n');
    say();
    expect(await turn).toEqual({ reason: 'done' });
    expect(session.lines().some((line) => line.kind === 'snapshot')).toBe(false);
    expect(await session.undo(0)).toMatchObject({ restored: [at], partial: { turns: [1] } });
    expect(now()).toBe('before\n');
  });

  it('a note waits as well: what the person changed in the home before the turn is kept apart from it', async () => {
    const { session, let: go, notes } = setup([calls({ tool: 'remember', args: { kind: 'fact', about: 'person', note: 'Lives by the sea.', quote: 'I live by the sea' } })]);
    const turn = session.send('I live by the sea.');
    await called(session);
    await wait(300);
    expect(notes()).not.toContain('Lives by the sea.');
    go();
    expect(await turn).toEqual({ reason: 'done' });
    expect(notes()).toContain('Lives by the sea.');
  });
});
