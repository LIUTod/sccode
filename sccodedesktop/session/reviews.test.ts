/** When a session is looked back over: quiet ten minutes, one at a time, never one at work; off when the person says so. */

import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { openHome, sessionFolder } from '@sccode/home/store';
import type { Confinement } from '@sccode/hands';
import type { Answer, Failure, Request as ModelRequest } from '@sccode/kernel';

import { openHost, type Host } from './host.ts';
import type { Notice, Request, Response } from './protocol.ts';
import { MOST_FOUND } from './reviews.ts';
import { reviewsOf } from './reflect.ts';
import { APP_SEED } from './session.ts';
import { posixShell, until } from './testing.ts';
import { readSpent } from './usage.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const say = (text: string): Answer => ({ said: [{ type: 'text', text }], calls: [], cost: { in: 10, out: 1 }, finish: 'end' });
const NOTE = JSON.stringify({ notes: [{ kind: 'fact', about: 'person', note: 'Works in the evening.', quote: 'I only work in the evening' }] });
const MINUTE = 60_000;

/** A host whose clock the test moves; looks are asked of `looking`, everything else answered at once. */
async function world(looking: (request: ModelRequest, signal: AbortSignal) => Answer | Failure | Promise<Answer | Failure> = () => say(NOTE), before?: (home: ReturnType<typeof openHome>, project: string) => void) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-reviews-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  before?.(home, project);
  const notices: Notice[] = [];
  const looks: string[] = [];
  /** By the names of the models: who was asked to look. */
  const lookedBy: string[] = [];
  const clock = { now: Date.now() };
  const host = openHost(
    {
      home: home.root,
      confinement: notShutIn,
      connect: (name) => ({
        model: {
          ask: async (request, signal) => {
            if (!request.system.startsWith('You look back over')) return request.system.startsWith('You tidy') ? say('{"ops":[]}') : say('Done.');
            lookedBy.push(name);
            looks.push(request.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : '')).join('')).join(''));
            return looking(request, signal);
          },
        },
      }),
      shell: posixShell,
      env: process.env,
      timeZone: 'UTC',
      scheduleEveryMs: 10,
      now: () => new Date(clock.now),
    },
    (notice) => notices.push(notice),
  );
  hosts.push(host);
  let id = 0;
  const ask = async <R extends Response>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'k' } });
  /** A few beats go by. */
  const beats = (): Promise<void> => new Promise((wait) => setTimeout(wait, 80));
  const send = async (text: string, session?: string): Promise<string> => {
    const opened = session ?? (await ask<Extract<Response, { readonly lines: unknown }>>({ kind: 'open', project })).session;
    const ended = (): number => notices.filter((notice) => notice.notice === 'turn' && notice.session === opened && !notice.running).length;
    const was = ended();
    await ask({ kind: 'send', session: opened, text });
    await until(() => ended() > was);
    return opened;
  };
  const notes = (): string => (existsSync(join(home.notes, 'person.md')) ? readFileSync(join(home.notes, 'person.md'), 'utf8') : '');
  return { home, host, project, clock, looks, lookedBy, notices, ask, until, beats, send, notes };
}

/** A session of some days ago, as an earlier run of the program left it. */
const old = (home: ReturnType<typeof openHome>, project: string, id: string, daysAgo: number): void => {
  const folder = sessionFolder(home, id);
  mkdirSync(folder.dir, { recursive: true });
  const at = new Date(Date.now() - daysAgo * 86_400_000);
  const facts = [
    { kind: 'session', at, format: 1, id, project, app: 'test', parent: null, from: null },
    { kind: 'turn-start', at, n: 1, after: 0, by: 'person' },
    { kind: 'said', at, who: 'person', text: `This is what I asked in session ${id}.` },
    { kind: 'turn-end', at, n: 1, reason: 'done' },
  ];
  writeFileSync(folder.records, facts.map((fact) => `${JSON.stringify(fact)}\n`).join(''));
  utimesSync(folder.records, at, at);
};

describe('looking back over sessions gone quiet', () => {
  it('a session with a model at hand is looked over by that one, open or closed; another one by the usual', async () => {
    const { clock, lookedBy, until, ask, send } = await world(() => say('{"notes":[]}'));
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' }, here: { protocol: 'openai', model: 'h', baseUrl: 'http://127.0.0.1:11434/v1' } } } });
    const far = await send('Said to the service.');
    clock.now += 11 * MINUTE;
    await until(() => lookedBy.length >= 1);
    const { session } = await ask<Extract<Response, { readonly lines: unknown }>>({ kind: 'open', session: far }).then((answer) => ask<Extract<Response, { readonly lines: unknown }>>({ kind: 'open', project: (answer.lines[0] as { project: string }).project }));
    await ask({ kind: 'model', session, name: 'here' });
    await send('Said to the model at hand.', session);
    clock.now += 11 * MINUTE;
    await until(() => lookedBy.length >= 2);
    await send('And this.', session);
    await ask({ kind: 'close', session });
    clock.now += 11 * MINUTE;
    await until(() => lookedBy.length >= 3);
    expect(lookedBy).toEqual(['main', 'here', 'here']);
  });

  it('ten minutes after its last turn, once; what is kept is told to the face', async () => {
    const { home, clock, looks, notices, until, beats, send, notes } = await world();
    const session = await send('I only work in the evening, so plan for that.');
    clock.now += 9 * MINUTE;
    await beats();
    expect(looks).toHaveLength(0);
    clock.now += 2 * MINUTE;
    expect(await until(() => notes() !== '')).toBe(true);
    expect(notes()).toContain(`Works in the evening. · said "I only work in the evening" · from ${session}#1 · by review`);
    expect(await until(() => notices.some((notice) => notice.notice === 'notes'))).toBe(true);
    clock.now += 60 * MINUTE;
    await beats();
    expect(looks).toHaveLength(1);
    // What it cost is in no session's record: it is counted with the rest of what was spent.
    expect((readSpent(home) as { what?: string }[]).filter((entry) => entry.what === 'review')).toMatchObject([{ what: 'review', model: 'main', project: expect.stringMatching(/project$/) as unknown, spent: [10, 1, 0, 0, 1] }]);
  });

  it('a session that goes on is left alone, and stops the look at it; it is looked at again when quiet', async () => {
    let answer: ((value: Answer) => void) | undefined;
    let stopped = false;
    const { clock, looks, until, beats, send, notes } = await world((_, signal) => {
      if (looks.length > 1) return say(NOTE);
      return new Promise<Answer>((done) => {
        answer = done;
        signal.addEventListener('abort', () => {
          stopped = true;
          done({ said: [], calls: [], cost: {}, finish: 'stopped' });
        });
      });
    });
    const session = await send('I only work in the evening, so plan for that.');
    clock.now += 11 * MINUTE;
    await until(() => answer !== undefined);
    await send('And one more thing about the plan.', session);
    expect(stopped).toBe(true);
    await beats();
    expect(notes()).toBe('');
    clock.now += 11 * MINUTE;
    expect(await until(() => notes() !== '')).toBe(true);
    expect(looks[1]).toContain('one more thing about the plan');
    expect(looks[1]).toContain('I only work in the evening');
  });

  it('off by the person’s setting, which the face reads and changes; a setting that cannot be read is off too', async () => {
    const { home, clock, looks, ask, until, beats, send } = await world();
    expect(await ask({ kind: 'memory-settings' })).toMatchObject({ ok: true, memorySettings: { keep: true, look: true } });
    expect(await ask({ kind: 'memory-settings', keep: false })).toMatchObject({ memorySettings: { keep: false } });
    await send('I only work in the evening, so plan for that.');
    clock.now += 11 * MINUTE;
    await beats();
    writeFileSync(join(home.root, 'settings.json'), '{ broken');
    await beats();
    expect(looks).toHaveLength(0);
    expect(await ask({ kind: 'memory-settings' })).toMatchObject({ memorySettings: { keep: false, problem: expect.stringContaining('settings.json') as unknown } });
    writeFileSync(join(home.root, 'settings.json'), '{}');
    expect(await until(() => looks.length >= 1)).toBe(true);
  });

  it('turned off while a session is looked at: that look keeps nothing; turned on again, the session is looked at anew', async () => {
    let answer: ((value: Answer) => void) | undefined;
    const { clock, looks, ask, until, beats, send, notes } = await world((_, signal) => {
      if (looks.length > 1) return say(NOTE);
      return new Promise<Answer>((done) => {
        answer = done;
        signal.addEventListener('abort', () => done({ said: [], calls: [], cost: {}, finish: 'stopped' }));
      });
    });
    await send('I only work in the evening, so plan for that.');
    clock.now += 11 * MINUTE;
    await until(() => answer !== undefined);
    await ask({ kind: 'memory-settings', keep: false });
    answer!(say(NOTE));
    await beats();
    expect(notes()).toBe('');
    expect(looks).toHaveLength(1);
    await ask({ kind: 'memory-settings', keep: true });
    expect(await until(() => notes() !== '')).toBe(true);
    expect(looks).toHaveLength(2);
  });

  it('a model that does not answer is asked again a day later, not before', async () => {
    const { clock, looks, until, beats, send, notes } = await world(() => (looks.length === 1 ? { failure: 'other', message: 'down', transient: true } : say(NOTE)));
    await send('I only work in the evening, so plan for that.');
    clock.now += 11 * MINUTE;
    await until(() => looks.length >= 1);
    clock.now += 23 * 60 * MINUTE;
    await beats();
    expect(looks).toHaveLength(1);
    clock.now += 2 * 60 * MINUTE;
    expect(await until(() => notes() !== '')).toBe(true);
    expect(looks).toHaveLength(2);
  });

  it('that nothing is kept, since when and why, is with the notes, until something is looked back over; each change is told', async () => {
    const { clock, looks, notices, ask, until, send } = await world(() => (looks.length === 1 ? { failure: 'other', message: 'down', transient: true } : say('{"notes":[]}')));
    const told = (): number => notices.filter((notice) => notice.notice === 'notes').length;
    const failing = async () => (await ask<Extract<Response, { readonly notes: unknown }>>({ kind: 'notes' })).notes.failing;
    const session = await send('I only work in the evening, so plan for that.');
    clock.now += 11 * MINUTE;
    const since = new Date(clock.now).toISOString();
    expect(await until(() => told() >= 1)).toBe(true);
    expect(await failing()).toEqual({ since, why: 'service', said: 'down' });
    await send('And one more thing about the plan.', session);
    clock.now += 11 * MINUTE;
    expect(await until(() => told() >= 2)).toBe(true);
    expect(await failing()).toBeUndefined();
  });

  it('after a start: the latest sessions first, and a few in all', async () => {
    const { home, looks, until, beats } = await world(
      () => say('{"notes":[]}'),
      (at, project) => {
        for (let k = 0; k < MOST_FOUND + 5; k += 1) old(at, project, `s${String(k).padStart(2, '0')}`, 1 + k / 10);
      },
    );
    expect(await until(() => looks.length === MOST_FOUND)).toBe(true);
    await beats();
    expect(looks).toHaveLength(MOST_FOUND);
    expect(looks[0]).toContain('session s00');
    expect([...reviewsOf(home).keys()].sort()).toEqual(Array.from({ length: MOST_FOUND }, (_, k) => `s${String(k).padStart(2, '0')}`));
  });

  it('after a start: none older than a week', async () => {
    const { looks, until, beats } = await world(
      () => say('{"notes":[]}'),
      (at, project) => {
        old(at, project, 'six-days', 6);
        old(at, project, 'eight-days', 8);
      },
    );
    expect(await until(() => looks.length >= 1)).toBe(true);
    await beats();
    expect(looks).toHaveLength(1);
    expect(looks[0]).toContain('session six-days');
  });
});
