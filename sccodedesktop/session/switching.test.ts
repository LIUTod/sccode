/**
 * Whatever a person presses while a turn is at work, in whatever order and however fast, waited for or not: the last of
 * each holds, also after sccode was closed and opened again; no word of theirs is lost or there twice; nothing is
 * written once they chose read-only; and a session they deleted stays away until they take it back. The model answers
 * only when a step says so. A run that fails says its seed: `fc.assert(…, { seed, path })` runs it again.
 */

import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import fc from 'fast-check';
import { afterAll, expect, it } from 'vitest';

import type { Fact } from '@sccode/home/format';
import { real } from '@sccode/hands';
import type { Answer, Model } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import type { Request, Response } from './protocol.ts';
import { posixShell, until } from './testing.ts';

const made: string[] = [];
const hosts = new Set<Host>();
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const MODES = ['careful', 'ask', 'trust', 'read-only'] as const;
const press = fc.oneof(
  { weight: 5, arbitrary: fc.record({ does: fc.constant('mode' as const), to: fc.constantFrom(...MODES) }) },
  { weight: 3, arbitrary: fc.record({ does: fc.constant('model' as const), to: fc.constantFrom('one', 'two', 'three') }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant('thinking' as const), to: fc.constantFrom('low', 'high', null) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant('folder' as const), at: fc.constantFrom('a', 'b'), on: fc.boolean() }) },
  { weight: 5, arbitrary: fc.record({ does: fc.constantFrom('say' as const, 'later' as const) }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constant('unsay' as const) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant('stop' as const) }) },
  { weight: 2, arbitrary: fc.record({ does: fc.constant('undo' as const), back: fc.integer({ min: 0, max: 3 }) }) },
);
const step = fc.oneof(
  // Pressed, and the next at once or after it was answered.
  { weight: 20, arbitrary: fc.tuple(press, fc.boolean()).map(([one, waits]) => ({ ...one, waits })) },
  { weight: 9, arbitrary: fc.record({ does: fc.constant('answer' as const), writes: fc.boolean() }) },
  { weight: 1, arbitrary: fc.record({ does: fc.constantFrom('leave' as const, 'close' as const) }) },
  // Deleted and taken back: `stuck`, its folder cannot be moved aside just now; `again`, sccode is closed and opened between.
  { weight: 1, arbitrary: fc.record({ does: fc.constant('delete' as const), stuck: fc.boolean(), again: fc.boolean() }) },
);
type Step = typeof step extends fc.Arbitrary<infer T> ? T : never;
type Opened = Extract<Response, { lines: unknown }>;

/** Whether what is told of a question allows no writing: under read-only, unless the person says so, which they never do here. */
function wroteWhileReadOnly(lines: readonly Fact[]): readonly string[] {
  let mode = 'ask';
  const writes = new Map(lines.flatMap((line) => (line.kind === 'call' && line.tool === 'write' ? [[line.id, JSON.stringify(line.args)] as const] : [])));
  return lines.flatMap((line) => {
    if (line.kind === 'set' && line.what === 'permission') mode = String(line.to);
    return line.kind === 'gate' && line.allow && mode === 'read-only' && writes.has(line.call) ? [writes.get(line.call)!] : [];
  });
}

async function run(steps: readonly Step[]): Promise<void> {
  const root = real(mkdtempSync(join(tmpdir(), 'sccode-switching-')));
  made.push(root);
  const [home, project] = [join(root, 'home'), join(root, 'project')];
  for (const dir of [project, join(root, 'a'), join(root, 'b')]) mkdirSync(dir);

  // What the person chose last, what they said, and what is still on its way.
  const last = { mode: 'ask', model: 'one', thinking: undefined as string | undefined, folders: new Set<string>() };
  const words = new Map<string, 0 | 1>();
  let pressed: Promise<void>[] = [];
  const all = async (): Promise<void> => void (await Promise.all(pressed), (pressed = []));

  const waiting: ((answer: Answer) => void)[] = [];
  const answer = (text: string, calls: Answer['calls'] = []): Answer => ({ said: [{ type: 'text', text }], calls, cost: { in: 1, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });
  const model = (name: string): Model => ({
    ask: (request, signal) => {
      // A title and the like: nothing of the turn.
      if (request.tools.length === 0) return Promise.resolve(answer('Words'));
      if (name !== last.model && (elsewhere += 1) > 1) askedOther.push(`${name} was asked, and ${last.model} was chosen`);
      return new Promise((done) => {
        waiting.push(done);
        signal.addEventListener('abort', () => done({ ...answer(''), finish: 'stopped' }), { once: true });
      });
    },
  });
  /** Questions since the last choice of a model that went to another: one may have been on its way. */
  let elsewhere = 0;
  const askedOther: string[] = [];

  let running = false;
  /** Deleted, and not taken back yet; `cameBack`: told of as one of the list all the same. */
  let away = false;
  let cameBack = false;
  let host!: Host;
  let session = '';
  let id = 0;
  /** As the service sends it: what it says is as it was then. */
  const ask = async <R = Response>(request: Record<string, unknown>): Promise<R> => JSON.parse(JSON.stringify(await host.handle({ id: (id += 1), ...request } as Request))) as R;
  const start = (): void => {
    host = openHost(
      {
        home,
        // Without git: what a turn costs is then what is looked at here.
        env: { ...process.env, PATH: join(root, 'none') },
        user: join(root, 'none'),
        oldHome: join(root, 'none'),
        agents: join(root, 'none'),
        shell: posixShell,
        timeZone: 'UTC',
        scheduleEveryMs: 0,
        confinement: { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] },
        pullCatalog: () => Promise.reject(new Error('no network here')),
        connect: (name) => ({ model: model(name) }),
      },
      (notice) => {
        if (notice.notice === 'turn') running = notice.running;
        if (notice.notice === 'listed' && notice.session === session && notice.summary !== undefined && away) cameBack = true;
        // What it may not do by itself is not done.
        if (notice.notice === 'question') void ask({ kind: 'answer', question: notice.question, value: false });
      },
    );
    hosts.add(host);
  };
  const close = async (): Promise<void> => {
    await host.close();
    hosts.delete(host);
    running = false;
    waiting.length = 0;
  };
  start();
  const NAMES = ['one', 'two', 'three'];
  await ask({ kind: 'save-settings', models: { default: 'one', models: Object.fromEntries(NAMES.map((name) => [name, { protocol: 'anthropic', model: `m-${name}` }])) }, keys: Object.fromEntries(NAMES.map((name) => [name, 'k'])) });
  session = (await ask<Opened>({ kind: 'open', project })).session;
  const listed = async (): Promise<boolean> => (await ask<{ sessions: readonly { readonly id: string }[] }>({ kind: 'sessions' })).sessions.some((one) => one.id === session);

  let before: readonly Fact[] = [];
  /** The session as it is now, against what was chosen and said. */
  async function look(where: string): Promise<void> {
    const reads = async () => ({ now: await ask<Opened>({ kind: 'open', session }), later: (await ask<{ later: readonly { readonly text: string }[] }>({ kind: 'later', session })).later });
    // Of one moment: nothing went from one to the other between the two answers.
    let read = await reads();
    for (let next = await reads(); JSON.stringify([next.now.lines, next.now.spoken, next.later]) !== JSON.stringify([read.now.lines, read.now.spoken, read.later]); next = await reads()) read = next;
    const { now, later } = read;
    const { folders } = await ask<{ folders: readonly { readonly path: string }[] }>({ kind: 'folders', session });
    expect({ mode: now.mode, model: now.model, thinking: now.thinking, folders: folders.map(({ path }) => path).toSorted() }, where).toEqual({ mode: last.mode, model: `${last.model} (m-${last.model})`, thinking: last.thinking, folders: [...last.folders].toSorted() });
    // The record is only added to.
    expect(now.lines.slice(0, before.length), where).toEqual(before);
    before = now.lines;
    // Each of the person's words is in one place, once: the record, or what waits to be said or read.
    const there = [
      ...now.lines.flatMap((line) => (line.kind === 'said' && line.who === 'person' ? [`in the record: ${line.text ?? JSON.stringify(line.parts)}`] : [])),
      ...later.map(({ text }) => `for later: ${text}`),
      ...(now.spoken ?? []).map(({ parts }) => `said just now: ${JSON.stringify(parts)}`),
    ].join('\n');
    expect(Object.fromEntries([...words.keys()].map((text) => [text, there.split(text).length - 1])), `${where}: ${there}`).toEqual(Object.fromEntries(words));
    expect(wroteWhileReadOnly(now.lines), where).toEqual([]);
    expect(askedOther, where).toEqual([]);
  }

  async function presses(one: Extract<Step, { waits: boolean }>): Promise<void> {
    const done = async (request: Record<string, unknown>): Promise<void> => expect(await ask({ session, ...request }), JSON.stringify(request)).toMatchObject({ ok: true });
    switch (one.does) {
      case 'mode':
        last.mode = one.to;
        return done({ kind: 'mode', mode: one.to });
      case 'model':
        last.model = one.to;
        elsewhere = 0;
        return done({ kind: 'model', name: one.to });
      case 'thinking':
        last.thinking = one.to ?? undefined;
        return done({ kind: 'thinking', level: one.to });
      case 'folder':
        last.folders[one.on ? 'add' : 'delete'](join(root, one.at));
        return done({ kind: 'folders', [one.on ? 'add' : 'remove']: join(root, one.at) });
      case 'say':
      case 'later': {
        const text = `words-${String(words.size + 1)}.`;
        words.set(text, 1);
        return done(one.does === 'say' ? { kind: 'send', text } : { kind: 'later', add: { text } });
      }
      case 'unsay': {
        const at = (await ask<Opened>({ kind: 'open', session })).spoken?.at(-1)?.at;
        const { text } = at === undefined ? {} : await ask<{ text?: string }>({ kind: 'unsay', session, at });
        if (text !== undefined) words.set(text, 0);
        return;
      }
      case 'stop':
        return done({ kind: 'stop' });
      case 'undo': {
        const turn = (await ask<Opened>({ kind: 'open', session })).lines.findLast((line) => line.kind === 'turn-start');
        // It may be refused: nothing to go back over, or a turn at work.
        await ask({ kind: 'undo', session, to: Math.max(0, (turn?.kind === 'turn-start' ? turn.n : 0) - one.back) });
      }
    }
  }

  const trash = join(home, 'trash');
  async function deleted({ stuck, again }: Extract<Step, { does: 'delete' }>): Promise<void> {
    if (stuck) {
      if (existsSync(trash)) renameSync(trash, `${trash}-away`);
      writeFileSync(trash, '');
    }
    const free = (): void => {
      rmSync(trash);
      if (existsSync(`${trash}-away`)) renameSync(`${trash}-away`, trash);
    };
    // One in which nothing was ever said is in no list.
    const was = await listed();
    const busy = running;
    expect(await ask({ kind: 'delete-session', session, stop: true })).toMatchObject({ ok: true, removed: true });
    away = true;
    waiting.length = 0;
    expect(await listed(), 'it was deleted').toBe(false);
    // What its stopping changed is told a quarter of a second after.
    if (busy && !again) await new Promise((done) => setTimeout(done, 350));
    if (again) {
      await close();
      start();
      expect(await listed(), 'it was deleted, and sccode opened again').toBe(false);
    }
    if (stuck) free();
    away = false;
    expect(cameBack, 'it was deleted, and is told of as one that is there').toBe(false);
    expect(await ask({ kind: 'restore-session', session })).toMatchObject({ ok: true });
    expect(await listed(), 'it was taken back').toBe(was);
  }

  for (const one of steps) {
    if (one.does === 'answer') {
      waiting.shift()?.(one.writes ? answer('Writing.', [{ tool: 'write', args: { path: `made-${String((id += 1))}.txt`, content: 'x' } }]) : answer('Done.'));
      await new Promise((done) => setImmediate(done));
    } else if ('waits' in one) {
      pressed.push(presses(one));
      if (one.waits) await all();
    } else {
      await all();
      if (one.does === 'leave') await ask({ kind: 'close', session });
      else if (one.does === 'delete') await deleted(one);
      else {
        await close();
        start();
      }
      await look(one.does);
    }
  }
  await all();
  await look('all pressed');
  // The work comes to its end by itself.
  let still = 0;
  await until(() => {
    for (const done of waiting.splice(0)) done(answer('Done.'));
    still = running ? 0 : still + 1;
    return still > 5;
  });
  await look('all over');
  await close();
  start();
  await look('opened again');
}

it('the last of each press holds, each word is there once, nothing is written while read-only, one deleted stays away until it is taken back', { timeout: 60_000 }, async () => {
  await fc.assert(fc.asyncProperty(fc.array(step, { minLength: 10, maxLength: 30 }), run), { numRuns: 20, interruptAfterTimeLimit: 40_000 });
});
