/** The host, through the protocol a face speaks: settings, sessions, notices, questions. */

import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, truncateSync, utimesSync, writeFileSync } from 'node:fs';

import type { Fact } from '@sccode/home/format';
import { VERSION } from '@sccode/home/identity';
import { openHistory, openHome, openWriter, readRecord, sessionFolder } from '@sccode/home/store';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import { layOver } from '@sccode/hands/shell';
import type { Answer, Failure, Model, Request as ModelRequest } from '@sccode/kernel';
import { useSystemProxy } from '@sccode/model/proxy';

import { atLeast } from '../limits.ts';
import { LIVE_CHARACTERS, openHost, type Host } from './host.ts';
import { maskOf } from './keys.ts';
import type { Notice, Request, Response } from './protocol.ts';
import { LONG_MS, posixShell, until } from './testing.ts';
import { ASK_NO_ONE, ASK_SKIPPED } from './words.ts';

const made: string[] = [];
const hosts: Host[] = [];
afterAll(async () => {
  for (const host of hosts) await host.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

function setup(answers: Answer[] = [], answering?: (request: ModelRequest, signal: AbortSignal) => Answer | Failure | Promise<Answer | Failure>) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
  made.push(root);
  const project = join(root, 'project');
  mkdirSync(project);
  const notices: Notice[] = [];
  const model: Model = {
    async ask(request, signal) {
      if (answering !== undefined) return answering(request, signal);
      const next = answers.shift();
      if (next === undefined) throw new Error('the script ran out');
      return next;
    },
  };
  const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => notices.push(notice));
  hosts.push(host);
  let id = 0;
  const ask = async <R extends Response>(request: Record<string, unknown>): Promise<R> => (await host.handle({ id: (id += 1), ...request } as Request)) as R;
  return { root, project, host, notices, ask, home: openHome(join(root, '.sccode'), '') };
}

/** The number of a question the faces were asked: the first, or a later one. */
const numbered = (notices: readonly Notice[], at = 0): number => notices.filter((notice) => notice.notice === 'question')[at]!.question;

describe('a window found to be smaller than it is said to be', () => {
  it('is told to the faces, for every session open with that model: what is full is measured by it', async () => {
    let refuses = true;
    const { ask, project, notices } = setup([], (request) => {
      const words = request.messages.flatMap((message) => message.parts.map((part) => (part.type === 'text' ? part.text : ''))).join('');
      if (words.includes('x'.repeat(1000)) && refuses) return ((refuses = false), { failure: 'full', message: 'maximum context length', cost: {} });
      return said('Handoff: read.');
    });
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'sk' } });
    const { session } = await ask<Response & { session: string }>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'Hello.' });
    await until(() => notices.some((notice) => notice.notice === 'fact' && notice.line.kind === 'turn-end'));
    await ask({ kind: 'send', session, text: `Read this: ${'x'.repeat(240_000)}` });
    await until(() => notices.some((notice) => notice.notice === 'model'));
    const told = notices.find((notice) => notice.notice === 'model');
    expect(told).toMatchObject({ session, name: 'main', model: 'main (m)' });
    expect((told as { window?: number }).window).toBeLessThan(80_000);
  });
});

describe('a goal set while a turn runs', () => {
  it('is told to the faces, and to one that opens the session again before the turn has ended; ended, it is gone from both', async () => {
    let answer!: (answer: Answer) => void;
    const { ask, project, notices } = setup([], () => new Promise<Answer>((resolve) => (answer = resolve)));
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'sk' } });
    const { session } = await ask<Response & { session: string }>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'Hello.' });
    await until(() => answer !== undefined);
    const told = (): unknown[] => notices.flatMap((notice) => (notice.notice === 'goal-next' ? [notice.goal ?? null] : []));
    await ask({ kind: 'goal', session, set: { text: 'Tidy up.', budget: { turns: 3 } } });
    expect(told()).toMatchObject([{ text: 'Tidy up.', budget: { turns: 3 } }]);
    expect(await ask({ kind: 'open', session })).toMatchObject({ goalNext: { text: 'Tidy up.', budget: { turns: 3 } } });
    await ask({ kind: 'goal', session, state: 'ended' });
    expect(told().at(-1)).toBeNull();
    expect(await ask({ kind: 'open', session })).not.toHaveProperty('goalNext');
    answer(said('Hello.'));
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
  });
});

describe('model settings', () => {
  it('none yet: said plainly; saved: written, keys kept private and never shown back', async () => {
    const { ask, host } = setup();
    expect(await ask({ kind: 'settings' })).toMatchObject({ ok: true, settings: { default: '', models: {}, problem: expect.stringContaining('say which model services to use') as unknown } });
    const saved = await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm', window: 200000 } } }, keys: { main: 'sk-secret' } });
    expect(saved).toEqual({ id: 2, ok: true, settings: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm', window: 200000, hasKey: true, keyMask: '····' } } } });
    expect(JSON.stringify(saved)).not.toContain('sk-secret');
    expect(JSON.parse(readFileSync(host.home.keys, 'utf8'))).toEqual({ main: 'sk-secret' });
    // On Windows who may read it is said by the person's own folder, not by the file.
    if (process.platform !== 'win32') expect(statSync(host.home.keys).mode & 0o777).toBe(0o600);
    // A key not named is left as it is; null removes one; a model removed takes its key with it.
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm2' }, other: { protocol: 'openai', model: 'o' } } }, keys: { other: 'sk-o' } });
    expect(JSON.parse(readFileSync(host.home.keys, 'utf8'))).toEqual({ main: 'sk-secret', other: 'sk-o' });
    await ask({ kind: 'save-settings', models: { default: 'other', models: { other: { protocol: 'openai', model: 'o' } } }, keys: { other: null } });
    expect(JSON.parse(readFileSync(host.home.keys, 'utf8'))).toEqual({});
  });

  it('saved whole in place of the old ones, and what a later version put beside the models stays', async () => {
    const { ask, host } = setup();
    writeFileSync(host.home.models, JSON.stringify({ default: 'a', models: { a: { protocol: 'openai', model: 'm' }, b: { protocol: 'openai', model: 'n' } }, background: 'b', fallback: 'a', later: { kept: true } }));
    const was = statSync(host.home.models).ino;
    await ask({ kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'openai', model: 'm2' } } } });
    expect(JSON.parse(readFileSync(host.home.models, 'utf8'))).toEqual({ default: 'a', models: { a: { protocol: 'openai', model: 'm2' } }, fallback: 'a', later: { kept: true } });
    // Another file, moved into its place: at no moment was the old one half written over.
    expect(statSync(host.home.models).ino).not.toBe(was);
  });

  it('settings that cannot work are refused with the reason', async () => {
    const { ask } = setup();
    expect(await ask({ kind: 'save-settings', models: { default: 'x', models: {} } })).toMatchObject({ ok: false, error: 'add at least one model' });
    expect(await ask({ kind: 'save-settings', models: { default: 'y', models: { x: { protocol: 'openai', model: 'm' } } } })).toMatchObject({ ok: false, error: 'the default "y" is not one of the models' });
    expect(await ask({ kind: 'save-settings', models: { default: 'x', models: { x: { protocol: 'smoke-signals', model: 'm' } } } })).toMatchObject({ ok: false, error: expect.stringContaining('protocol "smoke-signals" is not one of') as unknown });
  });
});

describe('the model\'s words', () => {
  it('words within a frame go out as one; held words go out before any fact that follows them', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const notices: Notice[] = [];
    const model: Model = {
      async ask(_request, _signal, live) {
        for (const text of ['Hel', 'lo, ', 'world']) live({ kind: 'delta', part: { type: 'text', text } });
        live({ kind: 'delta', part: { type: 'think', text: 'hmm' } });
        return said('Hello, world');
      },
    };
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const opened = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    await host.handle({ id: 3, kind: 'send', session: opened.session, text: 'hi' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const order = notices.map((notice) => (notice.notice === 'live' && notice.live.kind === 'delta' ? `${notice.live.part.type}:${notice.live.part.type === 'text' || notice.live.part.type === 'think' ? notice.live.part.text : ''}` : notice.notice === 'fact' ? notice.line.kind : notice.notice));
    // One text, then the thinking (a different kind of words), both before the answer's facts.
    expect(order.slice(order.indexOf('text:Hello, world') - 0, order.indexOf('text:Hello, world') + 3)).toEqual(['text:Hello, world', 'think:hmm', 'model']);
    expect(order.filter((entry) => entry.startsWith('text:'))).toEqual(['text:Hello, world']);
  });
});

describe('a call the model is writing', () => {
  it('how it stands goes out at most once a frame, after the words before it and before the facts of the answer', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const notices: Notice[] = [];
    const model: Model = {
      async ask(_request, _signal, live) {
        live({ kind: 'delta', part: { type: 'think', text: 'hmm' } });
        for (let lines = 1; lines <= 200; lines += 1) live({ kind: 'writing', tool: 'write', lines, path: 'a.ts' });
        live({ kind: 'delta', part: { type: 'text', text: 'after' } });
        live({ kind: 'writing', tool: 'shell', lines: 1 });
        return said('Done.');
      },
    };
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const opened = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    await host.handle({ id: 3, kind: 'send', session: opened.session, text: 'hi' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const order = notices.flatMap((notice) => (notice.notice === 'live' ? [notice.live.kind === 'writing' ? `${notice.live.tool} ${String(notice.live.lines)}` : notice.live.kind] : notice.notice === 'fact' && notice.line.kind === 'model' ? ['model'] : []));
    expect(order).toEqual(['delta', 'write 200', 'delta', 'shell 1', 'model']);
  });
});

describe('a command that prints without end', () => {
  it('its live output goes out at most once a frame, each the latest part, the rest marked as not shown; all before its result', async () => {
    const { ask, notices, project } = setup([said('', [{ tool: 'shell', args: { command: 'yes x | head -c 4000000' } }]), said('Done.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const opened = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session: opened.session, text: 'print a lot' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const progress = notices.flatMap((notice) => (notice.notice === 'live' && notice.live.kind === 'progress' ? [notice.live.text] : []));
    expect(progress.length).toBeGreaterThan(0);
    for (const text of progress) expect(text.length).toBeLessThanOrEqual(LIVE_CHARACTERS + 100);
    expect(progress.some((text) => /^\[… \d+ characters not shown …\]\n/.test(text))).toBe(true);
    const result = notices.findIndex((notice) => notice.notice === 'fact' && notice.line.kind === 'result');
    const lastProgress = notices.findLastIndex((notice) => notice.notice === 'live' && notice.live.kind === 'progress');
    expect(lastProgress).toBeLessThan(result);
  });
});

describe('what a face may read', () => {
  it('a session\'s kept contents by their names only; what it knows, with where each file is', async () => {
    const { ask, project, host, notices } = setup([{ said: [], calls: [{ tool: 'write', args: { path: 'a.txt', content: 'hello\n' } }], cost: {}, finish: 'calls' }, said('Wrote.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'write a' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const opened = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session });
    const result = opened.lines.find((line) => line.kind === 'result');
    const after = result?.kind === 'result' ? result.changed?.[0]?.after : undefined;
    expect(await ask({ kind: 'kept', session, path: after })).toMatchObject({ ok: true, text: 'hello\n', bytes: 6 });
    // In the encoding the file was in: what a step changed in a file in GBK is shown too.
    writeFileSync(join(host.home.sessions, session, 'files', 'f'.repeat(64)), Buffer.from('d6d0cec40a', 'hex'));
    expect(await ask({ kind: 'kept', session, path: `files/${'f'.repeat(64)}` })).toEqual({ id: expect.any(Number), ok: true, text: '中文\n', bytes: 5 });
    expect(await ask({ kind: 'kept', session, path: '../../keys.json' })).toMatchObject({ ok: false, error: '../../keys.json is not something a session keeps' });
    expect(await ask({ kind: 'kept', session, path: `files/${'0'.repeat(64)}` })).toMatchObject({ ok: false });
    mkdirSync(join(host.home.skills, 'review'), { recursive: true });
    writeFileSync(join(host.home.skills, 'review', 'SKILL.md'), '---\nname: review\ndescription: Review a change.\n---\n');
    const memory = await ask<Extract<Response, { memory: unknown }>>({ kind: 'memory', project });
    expect(memory.memory.skills).toEqual([{ name: 'review', description: 'Review a change.', path: join(host.home.skills, 'review', 'SKILL.md') }]);
    expect(memory.memory.seed.path).toBe(host.home.seed);
    expect(memory.memory.seed.text).toContain('行为准则');
    expect(memory.memory).not.toHaveProperty('person');
    expect(memory.memory.corrections).toEqual({ total: 0, share: 0, repeated: [] });
    // The memory's ruler: a correction said again shows, with the one it repeats.
    writeFileSync(join(host.home.notes, 'person.md'), '- 2026-12-16 · correction · Answer in English, please. · said "answer me in English" · from s1#1\n- 2026-12-18 · correction · Please answer in English. · said "in English I said" · from s2#3 · again s1#1\n');
    const again = await ask<Extract<Response, { memory: unknown }>>({ kind: 'memory', project });
    expect(again.memory.corrections).toEqual({ total: 2, share: 0.5, repeated: [{ earlier: 'Answer in English, please.', later: 'Please answer in English.' }] });
  });
});

describe('a session through the host', () => {
  it('opened, spoken to, every fact and the turn\'s end told as it happens, listed with its title', async () => {
    const { ask, project, notices } = setup([said('Hello.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const opened = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    expect(opened).toMatchObject({ ok: true, running: false, mode: 'ask', model: 'main (m)' });
    expect(opened.lines.map((line) => line.kind)).toEqual(['session']);
    expect(await ask({ kind: 'send', session: opened.session, text: 'Say `hello`, please.' })).toMatchObject({ ok: true });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const told = notices.flatMap((notice) => (notice.notice === 'fact' ? [notice.line] : []));
    // The snapshot from before the turn comes when it is taken: the turn does not wait for it.
    expect(told.filter((line) => !(line.kind === 'snapshot' && line.edge === 'start')).map((line) => line.kind)).toEqual(['set', 'turn-start', 'said', 'shown', 'model', 'said', 'turn-end', 'snapshot']);
    expect(told.flatMap((line) => (line.kind === 'snapshot' ? [line.edge] : []))).toEqual(['start', 'end']);
    // The model it began with, which no one chose in it.
    expect(notices.find((notice) => notice.notice === 'fact' && notice.line.kind === 'set')).toMatchObject({ line: { what: 'model', to: 'main (m)', by: 'app' } });
    expect(notices.find((notice) => notice.notice === 'turn' && !notice.running)).toMatchObject({ end: { reason: 'done' } });
    const listed = await ask<Extract<Response, { sessions: unknown }>>({ kind: 'sessions' });
    expect(listed.sessions).toEqual([{ id: opened.session, project: expect.any(String) as unknown, title: 'Say hello, please.', updated: expect.any(String) as unknown, running: false, turn: 1, last: { n: 1, by: 'person', state: 'done', at: expect.any(String) as unknown }, said: 'Hello.' }]);
    // Opening it again gives the same session, as it stands.
    const again = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session: opened.session });
    expect(again.lines.length).toBe(10);
  });

  it('opened in the middle of an answer: with the words so far, and none of them told twice', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    let go: () => void = () => undefined;
    let times = 0;
    const model: Model = {
      ask: async (_request, _signal, live) => {
        times += 1;
        live({ kind: 'delta', part: { type: 'text', text: 'Dropped.' } });
        live({ kind: 'retry', attempt: 1, inMs: 0, reason: 'broke off' });
        live({ kind: 'delta', part: { type: 'think', text: 'hmm' } });
        live({ kind: 'delta', part: { type: 'text', text: 'Hello, ' } });
        await new Promise<void>((done) => (go = done));
        live({ kind: 'delta', part: { type: 'text', text: 'world' } });
        return said('Hello, world');
      },
    };
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma' } } } });
    const { session } = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    await host.handle({ id: 3, kind: 'send', session, text: 'hi' });
    await until(() => times >= 1);
    const opened = (await host.handle({ id: 4, kind: 'open', session })) as Extract<Response, { lines: unknown }>;
    expect(opened).toMatchObject({ running: true, live: { text: 'Hello, ', thought: 'hmm' } });
    const after = notices.length;
    go();
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(notices.slice(after).flatMap((notice) => (notice.notice === 'live' && notice.live.kind === 'delta' ? [notice.live.part.type === 'text' ? notice.live.part.text : ''] : []))).toEqual(['world']);
    // Written: nothing of it is on its way any more.
    expect(await host.handle({ id: 5, kind: 'open', session })).not.toHaveProperty('live');
  });

  it('the person sets the working memory aside from a face: nothing at first, then a turn of its own', async () => {
    const { ask, project, notices } = setup([said('Read it.'), said('Handoff: it was read.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    expect(await ask({ kind: 'compact', session })).toEqual({ id: expect.any(Number) as unknown, ok: true, compacting: 'nothing' });
    await ask({ kind: 'send', session, text: 'read it' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(await ask({ kind: 'compact', session })).toMatchObject({ ok: true, compacting: 'turn' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    expect(notices.some((notice) => notice.notice === 'fact' && notice.line.kind === 'forgot' && notice.line.note === 'Handoff: it was read.')).toBe(true);
  });

  it('a fork opens with the turns it carries: its parent\'s record, up to the turn it was made from', async () => {
    const { ask, project, notices } = setup([said('One.'), said('Two.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'first' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 1);
    await ask({ kind: 'send', session, text: 'second' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    const { forked } = await ask<Extract<Response, { forked: unknown }>>({ kind: 'fork', session, turn: 1 });
    const opened = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session: forked });
    expect(opened.carried).toEqual([{ session, turn: 1, title: 'first', lines: expect.any(Array) as unknown }]);
    expect(opened.carried![0]!.lines.some((line) => line.kind === 'said' && line.text === 'second')).toBe(true);
    // Its own session carries nothing.
    expect((await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session })).carried).toBeUndefined();
  });

  it('a fork of a session that is not open has the leave its record keeps, that for a server too', async () => {
    const { ask, project, notices, home } = setup([said('One.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'first' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    await ask({ kind: 'close', session });
    // The second as a version before wrote it.
    const kept = [{ allow: 'run-on', command: 'pm2 restart', on: 'web-1' }, { allow: 'run', command: 'pm2 reload', on: 'web-1' }, { allow: 'run', command: 'npm test' }];
    const writer = openWriter(home, session);
    writer.append({ kind: 'set', at: new Date().toISOString(), what: 'allowed', to: kept, by: 'person' });
    writer.close();
    const { forked } = await ask<Extract<Response, { forked: unknown }>>({ kind: 'fork', session, turn: 1 });
    expect(await ask({ kind: 'session-rules', session: forked })).toMatchObject({ allowed: [{ session: forked, rules: kept.map((one) => ({ ...one, allow: 'run' })) }] });
    expect(readRecord(sessionFolder(home, forked)).lines.findLast((line) => line.kind === 'set' && line.what === 'allowed')).toMatchObject({ to: [kept[0], { ...kept[1], allow: 'run-on' }, kept[2]] });
  });

  it('a fork begins with the model, the thinking and the permission its session has now, whatever turn it is cut at, and its own record says them', async () => {
    const { ask, project, notices, home } = setup([said('One.'), said('Two.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' }, other: { protocol: 'anthropic', model: 'n' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'close', session });
    const allowed = { allow: 'run', command: 'npm test', at: '2026-12-24T00:00:00.000Z' };
    const writer = openWriter(home, session);
    writer.append({ kind: 'set', at: new Date().toISOString(), what: 'allowed', to: [allowed], by: 'person' });
    writer.close();
    await ask({ kind: 'open', session });
    for (const [k, text] of ['first', 'second'].entries()) {
      await ask({ kind: 'send', session, text });
      await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === k + 1);
    }
    // Since the turn it is cut at: another model that thinks harder, less allowed.
    await ask({ kind: 'model', session, name: 'other' });
    await ask({ kind: 'thinking', session, level: 'high' });
    await ask({ kind: 'mode', session, mode: 'read-only' });
    await ask({ kind: 'session-rules', session, remove: allowed });
    const now = { model: 'other (n) thinking=high', permission: 'read-only', allowed: [] };
    const its = (id: string): Record<string, unknown> => Object.fromEntries(readRecord(sessionFolder(home, id)).lines.flatMap((line) => (line.kind === 'set' ? [[line.what, line.to]] : [])));
    const open = await ask<Extract<Response, { forked: unknown }>>({ kind: 'fork', session, turn: 1 });
    expect(its(open.forked)).toEqual(now);
    expect(await ask({ kind: 'open', session: open.forked })).toMatchObject({ mode: 'read-only', model: 'other (n)', thinking: 'high' });
    // The same from one that is not open: from its record.
    await ask({ kind: 'close', session });
    const closed = await ask<Extract<Response, { forked: unknown }>>({ kind: 'fork', session, turn: 1 });
    expect(its(closed.forked)).toEqual(now);
    expect((await ask<Extract<Response, { allowed: unknown }>>({ kind: 'session-rules', session: closed.forked })).allowed).toEqual([]);
  });

  it('a fork of a session let work on a goal without being asked is asked as the person set it', async () => {
    let turns = 0;
    let end: ((answer: Answer) => void) | undefined;
    const { ask, project, notices } = setup([], () => ((turns += 1), turns === 1 ? said('One.') : new Promise((done) => (end = done))));
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'careful' });
    await ask({ kind: 'send', session, text: 'first' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    await ask({ kind: 'goal', session, set: { text: 'go on', budget: { turns: 5 }, auto: true } });
    await until(() => turns >= 2);
    const { forked } = await ask<Extract<Response, { forked: unknown }>>({ kind: 'fork', session, turn: 1 });
    expect(await ask({ kind: 'open', session: forked })).toMatchObject({ mode: 'careful' });
    expect(await ask({ kind: 'open', session })).toMatchObject({ mode: 'ask' });
    await ask({ kind: 'stop', session });
    end!(said(''));
  });

  it('members through the host: listed as they change; one opened shows its work; the person speaks to it and stops it', async () => {
    let hold: (() => void) | undefined;
    let memberTurn = 0;
    const { ask, project, notices, home } = setup([], (request) => {
      if (request.messages[0]?.role !== 'user' || request.messages[0].who !== 'lead') return request.messages.length > 2 ? said('Ok.') : said('', [{ tool: 'member', args: { name: 'api', task: 'Look around.', wait: false } }]);
      memberTurn += 1;
      return memberTurn === 1 ? new Promise((done) => (hold = () => done(said('Looked.')))) : said('Looked again.');
    });
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => hold !== undefined);
    const listed = await ask<Extract<Response, { members: unknown }>>({ kind: 'members', session });
    expect(listed.members).toMatchObject([{ name: 'api', working: true, model: 'main' }]);
    const member = listed.members[0]!.session;
    // Opened while it works: its record as it stands, and what it does from then on; it is written by its lead's session only.
    const opened = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', session: member });
    expect(opened).toMatchObject({ ok: true, session: member, running: true, member: { lead: session, name: 'api' } });
    hold!();
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.session === member && !notice.running));
    expect(notices.some((notice) => notice.notice === 'fact' && notice.session === member && notice.line.kind === 'said')).toBe(true);
    await until(() => notices.some((notice) => notice.notice === 'members' && notice.session === session && notice.members[0]?.working === false));
    // The person's words to it are theirs.
    expect(await ask({ kind: 'send', session: member, text: 'Again, please.' })).toMatchObject({ ok: true });
    await until(() => readRecord(sessionFolder(home, member)).lines.filter((line) => line.kind === 'turn-end').length >= 2);
    expect(readRecord(sessionFolder(home, member)).lines.some((line) => line.kind === 'said' && line.who === 'person' && line.text === 'Again, please.')).toBe(true);
    expect(await ask({ kind: 'stop', session: member })).toMatchObject({ ok: true });
  });

  it('the lock\'s question goes to the faces; the first answer settles it', async () => {
    const { ask, project, notices } = setup([said('', [{ tool: 'shell', args: { command: 'cp ok.txt out.txt', unconfined: true } }]), said('Done.')]);
    writeFileSync(join(project, 'ok.txt'), 'ok\n');
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const opened = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session: opened.session, text: 'run it' });
    await until(() => notices.some((notice) => notice.notice === 'question'));
    const question = notices.find((notice) => notice.notice === 'question');
    // With the rule a yes "from now on" or "for this session" would become, and since when it waits.
    expect(question).toEqual({ notice: 'question', question: numbered(notices), at: expect.stringMatching(/^\d{4}-\d\d-\d\dT[\d:.]+Z$/), session: opened.session, kind: 'key', text: 'run without the lock: cp ok.txt out.txt', rule: 'commands beginning "cp", run without the lock' });
    // A face that connects now still learns of it.
    expect(await ask({ kind: 'questions' })).toMatchObject({ questions: [{ question: numbered(notices), session: opened.session, kind: 'key', text: 'run without the lock: cp ok.txt out.txt', rule: 'commands beginning "cp", run without the lock' }] });
    await ask({ kind: 'answer', question: numbered(notices), value: true });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(notices).toContainEqual({ notice: 'settled', question: numbered(notices) });
    expect(await ask({ kind: 'questions' })).toMatchObject({ questions: [] });
    expect(readFileSync(join(project, 'out.txt'), 'utf8')).toBe('ok\n');
  });

  it('two questions asked at once wait together, and each answer goes back to its own', async () => {
    const { ask, project, notices } = setup([said('', [{ tool: 'ask', args: { question: 'Which language?', options: ['Python', 'Go'] } }, { tool: 'ask', args: { question: 'Kept where?', options: ['here', 'home'] } }]), said('Ok.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'build it' });
    const put = () => notices.flatMap((notice) => (notice.notice === 'question' ? [notice] : []));
    await until(() => put().length >= 2);
    expect(put().map((one) => one.text)).toEqual(['Which language?', 'Kept where?']);
    await ask({ kind: 'answer', question: put()[1]!.question, value: 'home' });
    await ask({ kind: 'answer', question: put()[0]!.question, value: 'Go' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const results = notices.flatMap((notice) => (notice.notice === 'fact' && notice.line.kind === 'result' ? [[notice.line.call, notice.line.text]] : []));
    expect(Object.fromEntries(results)).toMatchObject({ 'c1.1': 'Go', 'c1.2': 'home' });
  });

  it('a question that allows several answers says so, and takes those chosen with what was written beside them', async () => {
    const several = { question: 'Which systems?', options: ['macOS', 'Windows', 'Linux'], multiple: true };
    const { ask, project, notices } = setup([said('', [{ tool: 'ask', args: several }, { tool: 'ask', args: several }, { tool: 'ask', args: { question: 'Which one?', options: ['a', 'b'] } }]), said('Ok.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'build it' });
    const put = () => notices.flatMap((notice) => (notice.notice === 'question' ? [notice] : []));
    await until(() => put().length >= 3);
    expect(put().map((one) => one.multiple)).toEqual([true, true, undefined]);
    await ask({ kind: 'answer', question: put()[0]!.question, value: ['Linux', 'macOS'], words: 'x64 first' });
    await ask({ kind: 'answer', question: put()[1]!.question, value: null });
    await ask({ kind: 'answer', question: put()[2]!.question, value: ['b'], words: 'for now' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const results = notices.flatMap((notice) => (notice.notice === 'fact' && notice.line.kind === 'result' ? [[notice.line.call, notice.line.text]] : []));
    expect(Object.fromEntries(results)).toMatchObject({ 'c1.1': 'Chosen:\n- macOS\n- Linux\nWritten: x64 first', 'c1.2': ASK_SKIPPED, 'c1.3': 'Chosen:\n- b\nWritten: for now' });
  });

  it('a question of a host that has ended is not answered by the number it had: the next host starts elsewhere', async () => {
    const asks = [said('', [{ tool: 'shell', args: { command: 'true', unconfined: true } }]), said('Done.')];
    const numbers: number[] = [];
    for (let host = 0; host < 2; host += 1) {
      const { ask, project, notices } = setup([...asks]);
      await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
      const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
      await ask({ kind: 'send', session, text: 'run it' });
      await until(() => notices.some((notice) => notice.notice === 'question'));
      // A window still showing the card of the host before answers it.
      if (numbers[0] !== undefined) await ask({ kind: 'answer', question: numbers[0], value: true });
      expect((await ask<Extract<Response, { questions: unknown }>>({ kind: 'questions' })).questions).toHaveLength(1);
      numbers.push(numbered(notices));
      await ask({ kind: 'stop', session });
    }
    expect(numbers[1]).not.toBe(numbers[0]);
  });

  it('a question the person passes over is said to be passed over', async () => {
    const { ask, project, notices } = setup([said('', [{ tool: 'ask', args: { question: 'Which?', options: ['a', 'b'] } }]), said('Ok.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => notices.some((notice) => notice.notice === 'question'));
    await ask({ kind: 'answer', question: numbered(notices), value: null });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(notices.some((notice) => notice.notice === 'fact' && notice.line.kind === 'result' && notice.line.text === 'The person passed over the question.')).toBe(true);
  });

  it('questions of one step as the person leaves: each is told that no one can answer; those of the next step are not put', async () => {
    const two = [{ tool: 'ask', args: { question: 'Which systems?', options: ['macOS', 'Linux'], multiple: true } }, { tool: 'ask', args: { question: 'Which name?' } }];
    const { ask, project, notices } = setup([said('', two), said('', two), said('Went on without.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => notices.filter((notice) => notice.notice === 'question').length >= 2);
    await ask({ kind: 'presence', away: true });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(notices.filter((notice) => notice.notice === 'question')).toHaveLength(2);
    expect(notices.flatMap((notice) => (notice.notice === 'fact' && notice.line.kind === 'result' ? [notice.line.text] : []))).toEqual([ASK_NO_ONE, ASK_NO_ONE, ASK_NO_ONE, ASK_NO_ONE]);
    expect(notices.find((notice) => notice.notice === 'turn' && !notice.running)).toMatchObject({ end: { reason: 'done' } });
  });

  it('its tab closed, a session still waits for its answers; answers to questions a stop withdrew are taken without an error and change nothing', async () => {
    const { ask, project, notices, home } = setup([said('', [{ tool: 'ask', args: { question: 'Which systems?', options: ['macOS', 'Linux'], multiple: true } }, { tool: 'ask', args: { question: 'Which name?' } }]), said('Not reached.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => notices.filter((notice) => notice.notice === 'question').length >= 2);
    await ask({ kind: 'close', session });
    expect(await ask({ kind: 'questions' })).toMatchObject({ questions: [{ session }, { session }] });
    await ask({ kind: 'stop', session });
    await until(() => notices.filter((notice) => notice.notice === 'settled').length >= 2);
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const before = readRecord(sessionFolder(home, session)).lines;
    expect(await ask({ kind: 'answer', question: numbered(notices), value: ['macOS'], words: 'x64 first' })).toMatchObject({ ok: true });
    expect(await ask({ kind: 'answer', question: numbered(notices, 1), value: 'shop' })).toMatchObject({ ok: true });
    expect(await ask({ kind: 'questions' })).toMatchObject({ questions: [] });
    expect(readRecord(sessionFolder(home, session)).lines).toEqual(before);
    expect(before.flatMap((line) => (line.kind === 'result' ? [line.ok] : []))).toEqual([false, false]);
  });

  it('a stop settles a waiting question; undo, modes and closing go through', async () => {
    const { ask, project, notices } = setup([said('', [{ tool: 'shell', args: { command: 'true', unconfined: true } }]), said('', [{ tool: 'write', args: { path: 'a.txt', content: 'x' } }]), said('Wrote.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'try' });
    await until(() => notices.some((notice) => notice.notice === 'question'));
    await ask({ kind: 'stop', session });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(notices).toContainEqual({ notice: 'settled', question: numbered(notices) });
    await ask({ kind: 'send', session, text: 'write a' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    expect(await ask({ kind: 'undo', session, to: 1 })).toMatchObject({ ok: true, restored: [expect.stringMatching(/a\.txt$/) as unknown], kept: [] });
    expect(await ask({ kind: 'mode', session, mode: 'read-only' })).toMatchObject({ ok: true });
    expect(await ask({ kind: 'close', session })).toMatchObject({ ok: true });
    expect(await ask({ kind: 'send', session, text: 'after closing' })).toMatchObject({ ok: false, error: `session ${session} is not open` });
  });

  it('while the person is away, no question waits: the lock refuses by rule and the work goes on', async () => {
    const { ask, project, notices } = setup([
      said('', [{ tool: 'shell', args: { command: 'true', unconfined: true } }]),
      said('', [{ tool: 'shell', args: { command: 'echo after > after.txt', unconfined: true } }]),
      said('Did what I could.'),
    ]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'work while I am gone' });
    await until(() => notices.some((notice) => notice.notice === 'question'));
    // Leaving settles the question waiting now; the next one is not even put.
    await ask({ kind: 'presence', away: true });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(notices.filter((notice) => notice.notice === 'question')).toHaveLength(1);
    expect(notices).toContainEqual({ notice: 'settled', question: numbered(notices) });
    const gates = notices.flatMap((notice) => (notice.notice === 'fact' && notice.line.kind === 'gate' ? [notice.line] : []));
    expect(gates.map((gate) => (gate.kind === 'gate' ? [gate.allow, gate.rule] : []))).toEqual([
      [false, 'no-one-to-ask'],
      [false, 'no-one-to-ask'],
    ]);
    expect(notices.find((notice) => notice.notice === 'turn' && !notice.running)).toMatchObject({ end: { reason: 'done' } });
    // Back: questions wait again.
    await ask({ kind: 'presence', away: false });
  });

  it('the report: every session that moved since a moment, with its turns since', async () => {
    const { ask, project, notices } = setup([said('Done.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const before = new Date(Date.now() - 1000).toISOString();
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: 'Do it overnight.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const report = await ask<Extract<Response, { report: unknown }>>({ kind: 'report', since: before });
    expect(report.report).toEqual([expect.objectContaining({ id: session, title: 'Do it overnight.', turns: [expect.objectContaining({ n: 1, state: 'done' })], refused: [], running: false })]);
    const later = await ask<Extract<Response, { report: unknown }>>({ kind: 'report', since: new Date(Date.now() + 60_000).toISOString() });
    expect(later.report).toEqual([]);
  });

  it('another model from the next question on; reopened, the session goes on with it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const used: string[] = [];
    // b says how much it can read at once; a does not.
    const connect = (name: string) => ({ model: { ask: async () => (used.push(name), said(`from ${name}`)) } as Model, ...(name === 'b' ? { window: 200_000 } : {}) });
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect, shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma' }, b: { protocol: 'openai', model: 'mb' } } } });
    const opened = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    expect(opened.model).toBe('a (ma)');
    expect(opened.window).toBe(128_000);
    await host.handle({ id: 3, kind: 'send', session: opened.session, text: 'one' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 1);
    expect(await host.handle({ id: 4, kind: 'model', session: opened.session, name: 'b' })).toEqual({ id: 4, ok: true, window: 200_000 });
    await host.handle({ id: 5, kind: 'send', session: opened.session, text: 'two' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    expect(used).toEqual(['a', 'b']);
    expect(await host.handle({ id: 6, kind: 'model', session: opened.session, name: 'zzz' })).toMatchObject({ ok: false, error: 'there is no model "zzz"; there are: a, b' });
    await host.handle({ id: 7, kind: 'close', session: opened.session });
    const again = (await host.handle({ id: 8, kind: 'open', session: opened.session })) as Extract<Response, { lines: unknown }>;
    expect(again.model).toBe('b (mb)');
    expect(again.window).toBe(200_000);
    expect(again.lines.findLast((line) => line.kind === 'set' && line.what === 'model')).toMatchObject({ to: 'b (mb)', by: 'person' });
  });

  it('a model whose window the conversation does not fit: the answer says it waits, a notice says what came of it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const answers = [(): Answer => ({ ...said('Read.'), cost: { in: 50_000, out: 10 } }), (): Failure => ({ failure: 'other', message: 'the service is down' }), (): Answer => said('Handoff: read.')];
    const connect = (name: string) => ({ window: name === 'a' ? 200_000 : 32_000, model: { ask: async () => answers.shift()!() } as Model });
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma' }, b: { protocol: 'openai', model: 'mb' }, c: { protocol: 'openai', model: 'mc' } } } });
    const { session } = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    const turns = (n: number) => until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === n);
    const told = () => notices.filter((notice) => notice.notice === 'model');
    await host.handle({ id: 3, kind: 'send', session, text: 'one' });
    await turns(1);
    expect(await host.handle({ id: 4, kind: 'model', session, name: 'b' })).toEqual({ id: 4, ok: true, window: 200_000, waits: true });
    await turns(2);
    expect(told()).toEqual([{ notice: 'model', session, name: 'b', stays: 'failed', error: 'the service is down' }]);
    expect(await host.handle({ id: 5, kind: 'model', session, name: 'c' })).toMatchObject({ waits: true });
    await turns(3);
    expect(told()[1]).toEqual({ notice: 'model', session, name: 'c', model: 'c (mc)', window: 32_000 });
  });

  it('how hard the model thinks, per session: made with it, kept across a model switch and a reopening, cleared back to the settings', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const made_: string[] = [];
    const connect = (name: string, settings: { thinking?: unknown }) => (made_.push(`${name}:${String(settings.thinking ?? '-')}`), { model: { ask: async () => said('ok') } as Model });
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => {});
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma', thinking: 'low' }, b: { protocol: 'openai', model: 'mb' } } } });
    const opened = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    expect(opened.thinking).toBeUndefined();
    expect(await host.handle({ id: 3, kind: 'thinking', session: opened.session, level: 'high' })).toEqual({ id: 3, ok: true });
    await host.handle({ id: 4, kind: 'model', session: opened.session, name: 'b' });
    await host.handle({ id: 5, kind: 'close', session: opened.session });
    const again = (await host.handle({ id: 6, kind: 'open', session: opened.session })) as Extract<Response, { lines: unknown }>;
    expect([again.model, again.thinking]).toEqual(['b (mb)', 'high']);
    await host.handle({ id: 7, kind: 'thinking', session: opened.session, level: null });
    expect(made_).toEqual(['a:low', 'a:high', 'b:high', 'b:high', 'b:-']);
    expect(again.lines.filter((line) => line.kind === 'set' && line.what === 'model').map((line) => (line.kind === 'set' ? line.to : ''))).toEqual(['a (ma) thinking=high', 'b (mb) thinking=high', 'b (mb)']);
  });

  it('what goes with the words: kept in the session, a picture as a picture, a file by its name; too big, refused', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 7, 7]);
    writeFileSync(join(root, 'shot.png'), png);
    const asked: Parameters<Model['ask']>[0][] = [];
    const model: Model = { ask: async (request) => (asked.push(request), said('ok')) };
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma' } } } });
    const opened = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    const answer = await host.handle({ id: 3, kind: 'send', session: opened.session, text: 'why does it fail', attachments: [{ path: join(root, 'shot.png') }, { name: 'notes.txt', base64: Buffer.from('it fails on save\n').toString('base64') }] });
    expect(answer).toEqual({ id: 3, ok: true });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const words = readRecord(sessionFolder(host.home, opened.session)).lines.find((line) => line.kind === 'said' && line.who === 'person');
    expect(words).toMatchObject({ parts: [{ type: 'text', text: 'why does it fail' }, { type: 'image', mime: 'image/png', path: expect.stringMatching(/^files\/[0-9a-f]{64}\.png$/) as unknown }, { type: 'file', name: 'notes.txt', path: expect.stringMatching(/^files\/[0-9a-f]{64}\.txt$/) as unknown }] });
    const parts = words?.kind === 'said' ? words.parts ?? [] : [];
    const dir = sessionFolder(host.home, opened.session).dir;
    expect(readFileSync(join(dir, (parts[1] as { path: string }).path))).toEqual(png);
    expect(readFileSync(join(dir, (parts[2] as { path: string }).path), 'utf8')).toBe('it fails on save\n');
    // The model gets them where this computer keeps them.
    expect(asked[0]!.messages[0]!.parts).toMatchObject([{ type: 'text' }, { type: 'image', path: join(dir, (parts[1] as { path: string }).path) }, { type: 'file', name: 'notes.txt' }]);
    // Sent again elsewhere by the copy kept here: kept there as well, whatever kind it is.
    const other = (await host.handle({ id: 6, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    const again = parts.flatMap((part) => (part.type === 'image' || part.type === 'file' ? [{ name: part.name!, session: opened.session, kept: part.path }] : []));
    expect(await host.handle({ id: 7, kind: 'send', session: other.session, text: 'once more', attachments: again })).toEqual({ id: 7, ok: true });
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.session === other.session && !notice.running));
    const more = readRecord(sessionFolder(host.home, other.session)).lines.find((line) => line.kind === 'said' && line.who === 'person');
    expect(more?.kind === 'said' ? more.parts?.slice(1) : undefined).toEqual(parts.slice(1));
    expect(readFileSync(join(sessionFolder(host.home, other.session).dir, again[0]!.kept))).toEqual(png);
    // Only what a session kept, by the name it was kept under.
    expect(await host.handle({ id: 8, kind: 'send', session: other.session, text: 'x', attachments: [{ name: 'models.json', session: opened.session, kept: '../../models.json' }] })).toMatchObject({ ok: false, error: '../../models.json is not something a session keeps' });
    // Listed by its words, pictures or not.
    const listed = (await host.handle({ id: 5, kind: 'sessions' })) as Extract<Response, { sessions: unknown }>;
    expect(listed.sessions.find((one) => one.id === opened.session)?.title).toBe('why does it fail');
    const big = await host.handle({ id: 4, kind: 'send', session: opened.session, text: 'x', attachments: [{ name: 'huge.bin', base64: Buffer.alloc(21 * 1_048_576).toString('base64') }] });
    expect(big).toEqual({ id: 4, ok: false, error: 'huge.bin is 21 MB; at most 20 MB can go with words' });
  });

  it('a large file with a place on this computer goes by that place, unread and not copied; a picture that large is refused before it is read', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const large = (name: string): string => {
      const path = join(root, name);
      writeFileSync(path, '');
      truncateSync(path, 21 * 1_048_576);
      // Its size can be told, and what it holds cannot be read.
      chmodSync(path, 0o200);
      return path;
    };
    const asked: Parameters<Model['ask']>[0][] = [];
    const model: Model = { ask: async (request) => (asked.push(request), said('ok')) };
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma' } } } });
    const { session } = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    const path = large('服务器 日志.log');
    expect(await host.handle({ id: 3, kind: 'send', session, text: 'why does it fail', attachments: [{ path }] })).toEqual({ id: 3, ok: true });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    const part = { type: 'file', path, name: '服务器 日志.log', bytes: 21 * 1_048_576 };
    const folder = sessionFolder(host.home, session);
    expect(readRecord(folder).lines.find((line) => line.kind === 'said' && line.who === 'person')).toMatchObject({ parts: [{ type: 'text' }, part] });
    expect(asked[0]!.messages[0]!.parts[1]).toEqual(part);
    expect(existsSync(folder.files) ? readdirSync(folder.files).filter((name) => name.endsWith('.log')) : []).toEqual([]);
    expect(await host.handle({ id: 4, kind: 'send', session, text: 'x', attachments: [{ path: large('shot.png') }] })).toEqual({ id: 4, ok: false, error: 'shot.png is 21 MB; at most 20 MB can go with words' });
  });

  it('what was spent: today by session, by model, the last 14 days', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const model: Model = { ask: async () => ({ said: [{ type: 'text', text: 'ok' }], calls: [], cost: { in: 100, out: 20, cacheRead: 5 }, finish: 'end' }) };
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    expect(await host.handle({ id: 1, kind: 'usage' })).toMatchObject({ ok: true, usage: { today: { tokens: 0, turns: 0, sessions: [] } } });
    await host.handle({ id: 2, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma' }, b: { protocol: 'openai', model: 'mb' } } } });
    const opened = (await host.handle({ id: 3, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    await host.handle({ id: 4, kind: 'send', session: opened.session, text: 'one' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 1);
    await host.handle({ id: 5, kind: 'model', session: opened.session, name: 'b' });
    await host.handle({ id: 6, kind: 'send', session: opened.session, text: 'two' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    const { usage } = (await host.handle({ id: 7, kind: 'usage' })) as Extract<Response, { usage: unknown }>;
    expect(usage.today).toEqual({ tokens: 250, turns: 2, sessions: [{ id: opened.session, title: 'one', project: expect.any(String) as unknown, tokens: 250 }] });
    expect(usage.models).toEqual([{ model: 'a', tokens: 125 }, { model: 'b', tokens: 125 }]);
    expect(usage.days).toHaveLength(14);
    expect(usage.days.at(-1)!.tokens).toBe(250);
  });

  it('a key is shown by its kind and its last four letters, a short one not at all', () => {
    expect(['sk-0123456789abcdef7f2a', '0123456789abcdef7f2a', 'sk-short'].map(maskOf)).toEqual(['sk-····7f2a', '····7f2a', '····']);
  });

  it('what this computer gives sccode; a proxy shown without its password', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, env: { ...process.env, SCCODE_BROWSER: process.execPath, HTTPS_PROXY: 'http://me:secret@proxy.example:7890' }, shell: '/bin/zsh' }, () => {});
    hosts.push(host);
    const { computer } = (await host.handle({ id: 1, kind: 'computer' })) as Extract<Response, { computer: unknown }>;
    expect(computer).toMatchObject({ sandbox: { working: false, kind: 'none', why: 'test' }, git: true, browser: 'node', shell: '/bin/zsh', models: { ready: false, problem: expect.stringContaining('say which model services to use') as unknown }, proxy: 'http://proxy.example:7890' });
  });

  it('a fork carries on from a turn of another session, reading its record; the history of what grew', async () => {
    const seen: string[][] = [];
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    const model: Model = {
      async ask(request) {
        seen.push(request.messages.map((message) => (message.role === 'tool' ? 'tool' : `${message.role}:${message.parts[0]?.type === 'text' ? message.parts[0].text : ''}`)));
        return said(`answer ${String(seen.length)}`);
      },
    };
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    for (const [k, text] of ['one', 'two'].entries()) {
      await host.handle({ id: 3 + k, kind: 'send', session, text });
      await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === k + 1);
    }
    const { forked } = (await host.handle({ id: 5, kind: 'fork', session, turn: 1 })) as Extract<Response, { forked: unknown }>;
    await host.handle({ id: 6, kind: 'send', session: forked, text: 'three' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 3);
    // The fork sees turn 1 of the session it came from, not turn 2, then its own words.
    expect(seen.at(-1)).toEqual(['user:one', 'assistant:answer 1', 'user:three']);
    expect(readRecord(sessionFolder(host.home, forked)).lines[0]).toMatchObject({ from: { session, turn: 1 } });
    expect(await host.handle({ id: 7, kind: 'fork', session, turn: 9 })).toMatchObject({ ok: false, error: `session ${session} has no turn 9` });
    const { history } = (await host.handle({ id: 8, kind: 'history' })) as Extract<Response, { history: unknown }>;
    expect(Array.isArray(history)).toBe(true);
  });

  it.skipIf(process.platform === 'win32')('what is on this computer is looked for where the person\'s own terminal finds it, not only on this process\'s PATH', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    const bin = join(root, 'bin');
    mkdirSync(bin);
    for (const name of ['git', 'python3']) writeFileSync(join(bin, name), '#!/bin/sh\n', { mode: 0o755 });
    layOver((env) => ({ ...env, PATH: bin }));
    try {
      const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, shell: posixShell }, () => {});
      hosts.push(host);
      const { computer } = (await host.handle({ id: 1, kind: 'computer' })) as Extract<Response, { computer: unknown }>;
      expect(computer).toMatchObject({ git: true, python: join(bin, 'python3') });
    } finally {
      layOver((env) => env);
    }
  });

  it('the system\'s proxy is told of as it holds: for what it is, and what it names that cannot be used', async () => {
    const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !/proxy/i.test(name)));
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, env, shell: posixShell }, () => {});
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' }, near: { protocol: 'openai', model: 'n', baseUrl: 'https://one.example/v1' }, same: { protocol: 'openai', model: 'o', baseUrl: 'https://one.example/v2' } } } });
    expect(host.addresses()).toEqual(['https://api.anthropic.com', 'https://one.example']);
    const said = async (): Promise<unknown> => {
      const { computer } = (await host.handle({ id: 2, kind: 'computer' })) as Extract<Response, { computer: unknown }>;
      return Object.fromEntries(Object.entries(computer).filter(([name]) => name.startsWith('proxy')));
    };
    try {
      useSystemProxy({ '*': 'PROXY 127.0.0.1:7890' });
      expect(await said()).toEqual({ proxy: 'http://127.0.0.1:7890' });
      useSystemProxy({ '*': 'DIRECT', 'https://api.anthropic.com': 'PROXY 127.0.0.1:7890', 'https://one.example': 'DIRECT' });
      expect(await said()).toEqual({ proxy: 'http://127.0.0.1:7890', proxyFor: ['api.anthropic.com'] });
      useSystemProxy({ '*': 'SOCKS5 127.0.0.1:1080' });
      expect(await said()).toEqual({ proxyUnusable: 'socks5://127.0.0.1:1080' });
    } finally {
      useSystemProxy({});
    }
    expect(await said()).toEqual({});
  });

  it('what cannot be done is answered as an error, never thrown', async () => {
    const { ask } = setup();
    expect(await ask({ kind: 'open', session: '20990101T000000Z-0000' })).toMatchObject({ ok: false, error: 'there is no session 20990101T000000Z-0000' });
    expect(await ask({ kind: 'open' })).toMatchObject({ ok: false, error: 'say which project to work in' });
    expect(await ask({ kind: 'answer', question: 99, value: true })).toMatchObject({ ok: true });
  });
});

/** What names a session, as a window asks it. */
type Named = Request extends infer R ? (R extends { readonly kind: infer K; readonly session: string } ? K : never) : never;
/** What each has besides, of those that need the session open; the others go by its record, or open it. */
const NEEDS_OPEN: Readonly<Record<Named, object | 'no'>> = {
  // From the workbench, for one with no tab (`askOf` in the window's store).
  send: { text: 'x' },
  goal: { state: 'paused' },
  compact: {},
  model: { name: 'other' },
  thinking: { level: 'high' },
  mode: { mode: 'ask' },
  budget: { tokens: 1000 },
  'run-command': { command: 'true' },
  'stop-command': { command: 'p1' },
  'stop-step': { call: 'c1.1' },
  'background-step': { call: 'c1.1' },
  'stop-job': { job: 'c1.1' },
  'retry-now': {},
  'retry-turn': {},
  'continue-turn': {},
  // From its own page.
  stop: {},
  undo: { to: 0 },
  members: {},
  later: {},
  unsay: { at: '2026-12-27T00:00:00.000Z' },
  'hear-now': {},
  aside: { text: 'x' },
  folders: {},
  'session-servers': {},
  composition: {},
  told: {},
  changed: {},
  sides: { path: 'a.txt' },
  'undo-plan': { to: 0 },
  'take-back': { what: {} },
  'save-file': { path: 'a.txt', text: 'x' },
  close: 'no',
  record: 'no',
  export: 'no',
  asides: 'no',
  'aside-read': 'no',
  fork: 'no',
  kept: 'no',
  output: 'no',
  went: 'no',
  track: 'no',
  'import-read': 'no',
  'keep-session': 'no',
  'delete-session': 'no',
  'restore-session': 'no',
  'server-checked': 'no',
  'terminal-open': 'no',
  'terminal-front': 'no',
  browser: 'no',
  'browser-sites': 'no',
  'browser-watch': 'no',
  'browser-drawn': 'no',
  'browser-do': 'no',
  'browser-input': 'no',
  'limbs-of': 'no',
  'browser-point': 'no',
};

describe('a session that was put away, asked for something by its name', () => {
  it('says that it is not open, whatever is asked: by these words a window opens it and asks again', async () => {
    const { ask, project } = setup([]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' }, other: { protocol: 'openai', model: 'o' } } }, keys: { main: 'k', other: 'k' } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'close', session });
    const needs = Object.entries(NEEDS_OPEN).flatMap(([kind, more]) => (more === 'no' ? [] : [{ kind, ...(more as object) }]));
    const said: Record<string, unknown> = {};
    for (const one of needs) said[one.kind] = ((await ask({ ...one, session })) as { error?: string }).error;
    expect(said).toEqual(Object.fromEntries(needs.map(({ kind }) => [kind, `session ${session} is not open`])));
  });
});

describe('a session put away and opened again at once', () => {
  it('opens once the first is wholly closed: its record is written by one at a time', async () => {
    const { ask, project } = setup([said('done')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'k' } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    for (let i = 0; i < 3; i += 1) {
      const [closed, again] = await Promise.all([ask({ kind: 'close', session }), ask({ kind: 'open', session })]);
      expect(closed).toMatchObject({ ok: true });
      expect(again).toMatchObject({ ok: true, session });
      // It is the open one, not the one that was closed: it takes what is asked of it.
      expect(await ask({ kind: 'mode', session, mode: 'ask' })).toMatchObject({ ok: true });
    }
  });

  it('one still being closed as sccode closes is waited for: its record is let go of before the end', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    let answer: (answer: Answer) => void = () => undefined;
    let asked = 0;
    const model: Model = { ask: () => ((asked += 1), new Promise<Answer>((done) => (answer = done))) };
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => {});
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'openai', model: 'm' } } }, keys: { main: 'k' } });
    const { session } = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    const { aside } = (await host.handle({ id: 3, kind: 'aside', session, text: 'Hm?' })) as { aside: string };
    await until(() => asked >= 1);
    // Its side question ends only once the model does.
    const deleting = host.handle({ id: 4, kind: 'delete-session', session, stop: true });
    await until(async () => (await host.handle({ id: 5, kind: 'aside-stop', aside })).ok === false);
    let over = false;
    const closing = host.close().then(() => (over = true));
    await new Promise((done) => setTimeout(done, 100));
    expect(over).toBe(false);
    answer(said('x'));
    await Promise.all([closing, deleting]);
  });
});

describe('the history of what grows, from a face', () => {
  it('lists the changes and takes one back; what cannot be taken back is said', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), 'seed\n');
    const kept = openHistory(home);
    writeFileSync(join(home.notes, 'person.md'), '- answers in English\n');
    await kept.keep('remember (person): answers in English');
    const host = openHost({ home: home.root, confinement: notShutIn, connect: () => ({ model: { ask: async () => said('ok') } as Model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, () => undefined);
    hosts.push(host);
    const listed = (await host.handle({ id: 1, kind: 'history' })) as Extract<Response, { history: unknown }>;
    const note = listed.history.find((entry) => entry.message.startsWith('remember'))!;
    expect(await host.handle({ id: 2, kind: 'revert', change: note.id })).toEqual({ id: 2, ok: true });
    // The note file came with that change, so it goes with it.
    expect(existsSync(join(home.notes, 'person.md'))).toBe(false);
    const after = (await host.handle({ id: 3, kind: 'history' })) as Extract<Response, { history: unknown }>;
    expect(after.history[0]!.message).toBe('the person took back: remember (person): answers in English');
    expect(await host.handle({ id: 4, kind: 'revert', change: note.id })).toMatchObject({ ok: false, error: 'that change is already undone' });
  });
});

describe('forgetting a note, from a face', () => {
  it('takes the one line out, keeps the rest and lines written by hand, and the history can bring it back', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), 'seed\n');
    const note = '- 2026-12-17 · decision · 用 pnpm，不用 npm · said "以后都用 pnpm" · from 20261217T063759Z-5525#1';
    const kept = '- 2026-12-17 · correction · 先给结论 · said "回答先说结论" · from 20261217T063759Z-5525#2';
    writeFileSync(join(home.notes, 'person.md'), `my own line, written by hand\n${note}\n${kept}\n`);
    await openHistory(home).keep('notes before');
    const host = openHost({ home: home.root, confinement: notShutIn, connect: () => ({ model: { ask: async () => said('ok') } as Model }), shell: posixShell, env: process.env, timeZone: 'UTC' }, () => undefined);
    hosts.push(host);
    expect(await host.handle({ id: 1, kind: 'forget', about: 'person', line: note })).toEqual({ id: 1, ok: true });
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toBe(`my own line, written by hand\n${kept}\n`);
    const log = (await host.handle({ id: 2, kind: 'history' })) as Extract<Response, { history: unknown }>;
    expect(log.history[0]!.message).toBe('the person forgot (person): 用 pnpm，不用 npm');
    expect(await host.handle({ id: 3, kind: 'forget', about: 'person', line: note })).toMatchObject({ ok: false, error: 'that note is not there any more' });
    expect(await host.handle({ id: 4, kind: 'revert', change: log.history[0]!.id })).toEqual({ id: 4, ok: true });
    expect(readFileSync(join(home.notes, 'person.md'), 'utf8')).toContain(note);
  });
});

describe('trying a model, from a face', () => {
  it('one short question: how long, how soon, its words; a model that fails says why; an unknown name is refused', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    const asked: string[] = [];
    const connect = (name: string) => ({
      model: {
        ask: async (request: Parameters<Model['ask']>[0]) => {
          asked.push(JSON.stringify(request.messages));
          return name === 'good' ? { ...said('OK'), cost: { ms: 900, firstMs: 400 } } : { failure: 'unavailable' as const, message: '401: the key is not valid' };
        },
      } as Model,
    });
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect, shell: posixShell, env: process.env, timeZone: 'UTC' }, () => undefined);
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'good', models: { good: { protocol: 'anthropic', model: 'g' }, bad: { protocol: 'anthropic', model: 'b' } } } });
    expect(await host.handle({ id: 2, kind: 'test-model', name: 'good' })).toEqual({ id: 2, ok: true, tested: { ms: 900, firstMs: 400, said: 'OK' } });
    expect(asked).toHaveLength(1);
    expect(await host.handle({ id: 3, kind: 'test-model', name: 'bad' })).toEqual({ id: 3, ok: false, error: '401: the key is not valid' });
    expect(await host.handle({ id: 4, kind: 'test-model', name: 'nope' })).toMatchObject({ ok: false, error: 'there is no model "nope"' });
  });
});

describe('the person\'s sessions, over a long time', () => {
  it('a member\'s session is not one of them; one carried on from a turn of another says so', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    mkdirSync(join(root, 'project'));
    // The lead asks one member, then ends; the member answers at once.
    let lead = 0;
    const connect = () => ({
      model: {
        ask: async (request: Parameters<Model['ask']>[0]) => {
          const member = request.messages.some((message) => message.role === 'user' && message.who === 'lead');
          if (member) return said('counted');
          lead += 1;
          return lead === 1 ? said('', [{ tool: 'member', args: { task: 'Count the files.' } }]) : said('done');
        },
      } as Model,
    });
    const notices: Notice[] = [];
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect, shell: posixShell, env: process.env, timeZone: 'UTC' }, (notice) => notices.push(notice));
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'a', models: { a: { protocol: 'anthropic', model: 'ma' } } } });
    const opened = (await host.handle({ id: 2, kind: 'open', project: join(root, 'project') })) as Extract<Response, { lines: unknown }>;
    await host.handle({ id: 3, kind: 'send', session: opened.session, text: 'Look at it.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && notice.session === opened.session && !notice.running));
    expect(readFileSync(join(root, '.sccode', 'sessions', opened.session, 'records.jsonl'), 'utf8')).toContain('"tool":"member"');
    // Two sessions on disk, the lead's and its member's; one of them the person's.
    expect(readdirSync(join(root, '.sccode', 'sessions')).filter((name) => !name.startsWith('.'))).toHaveLength(2);
    const listed = (await host.handle({ id: 4, kind: 'sessions' })) as Extract<Response, { sessions: unknown }>;
    expect(listed.sessions.map((summary) => summary.id)).toEqual([opened.session]);

    const forked = (await host.handle({ id: 5, kind: 'fork', session: opened.session, turn: 1 })) as Extract<Response, { forked: unknown }>;
    const after = (await host.handle({ id: 6, kind: 'sessions' })) as Extract<Response, { sessions: unknown }>;
    expect(after.sessions.find((summary) => summary.id === forked.forked)?.from).toEqual({ session: opened.session, turn: 1 });
    expect(after.sessions.find((summary) => summary.id === opened.session)?.from).toBeUndefined();
  });
});


describe('carrying on after the program stopped', () => {
  it('a turn no one watched, cut off: carried on once, by the app, saying what happened; a watched one is not', async () => {
    const { ask, host, project } = setup([said('Carried on.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const base = Date.now() - 60_000;
    const at = (s: number): string => new Date(base + s * 1000).toISOString();
    /** A record as a program that stopped in the middle of a turn leaves it. */
    const cutOff = (id: string, start: Record<string, unknown>): void => {
      const folder = sessionFolder(host.home, id);
      mkdirSync(folder.files, { recursive: true });
      const lines = [
        { kind: 'session', at: at(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
        { kind: 'turn-start', at: at(1), n: 1, after: 0, ...start },
        { kind: 'said', at: at(1), who: 'app', text: 'A scheduled task. No one is watching this run. Tidy the logs.' },
        { kind: 'call', at: at(2), id: 'c1.1', tool: 'shell', args: { command: 'echo tidy' } },
        { kind: 'gate', at: at(2), call: 'c1.1', allow: true, by: 'rule' },
      ];
      writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    };
    cutOff('20261222T000001Z-aaaa', { by: 'schedule' });
    cutOff('20261222T000002Z-bbbb', { by: 'person' });
    cutOff('20261222T000003Z-cccc', { by: 'app', continues: 0 });

    expect(host.carryOn()).toEqual(['20261222T000001Z-aaaa']);
    const folder = sessionFolder(host.home, '20261222T000001Z-aaaa');
    await until(() => readRecord(folder).lines.some((line) => line.kind === 'turn-end' && line.n === 2));
    const lines = readRecord(folder).lines;
    expect(lines.find((line) => line.kind === 'result' && line.call === 'c1.1')).toMatchObject({ lost: true, text: `No result: sccode stopped at ${at(2)} while this ran; it may have done part of its work.` });
    expect(lines.find((line) => line.kind === 'turn-start' && line.n === 2)).toMatchObject({ by: 'app', continues: 1 });
    const told = lines.find((line) => line.kind === 'said' && line.who === 'app' && line.text?.startsWith('sccode stopped'));
    expect(told?.kind === 'said' ? told.text : '').toMatch(new RegExp(`^sccode stopped at ${at(2).replace(/[.]/g, '\\.')} and started again at .+; turn 1 did not finish\\. No one is watching this run\\.$`));
    expect(lines.find((line) => line.kind === 'turn-end' && line.n === 2)).toMatchObject({ reason: 'done' });
    // An export says of each how it began.
    const { markdown } = await ask<Extract<Response, { markdown: string }>>({ kind: 'export', session: '20261222T000001Z-aaaa', language: 'zh' });
    expect(markdown.split('\n').filter((line) => line.startsWith('## 第')).map((line) => line.split(' · ').at(-1))).toEqual(['定时任务', '程序重启后继续第 1 轮']);
    // The person's turn is theirs to pick up; one that was itself carried on is not carried on again; nor this one twice.
    expect(readRecord(sessionFolder(host.home, '20261222T000002Z-bbbb')).lines.some((line) => line.kind === 'turn-end')).toBe(false);
    expect(host.carryOn()).toEqual([]);
  });

  it('a goal still being worked on when the program stopped between its turns goes on; one paused does not', async () => {
    const { ask, host, project } = setup([said('Next turn of the goal.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const base = Date.now() - 60_000;
    const at = (s: number): string => new Date(base + s * 1000).toISOString();
    const between = (id: string, state: string): void => {
      const folder = sessionFolder(host.home, id);
      mkdirSync(folder.files, { recursive: true });
      const lines = [
        { kind: 'session', at: at(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
        { kind: 'set', at: at(1), what: 'goal', to: { text: 'Keep the docs current.', budget: { turns: 5 }, state, from: 0 }, by: 'person' },
        { kind: 'turn-start', at: at(2), n: 1, after: 0, by: 'app' },
        { kind: 'said', at: at(2), who: 'app', text: 'The goal the person set: Keep the docs current.' },
        { kind: 'turn-end', at: at(3), n: 1, reason: 'done' },
      ];
      writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    };
    between('20261222T000004Z-dddd', 'active');
    between('20261222T000005Z-eeee', 'paused');
    expect(host.carryOn()).toEqual(['20261222T000004Z-dddd']);
    const folder = sessionFolder(host.home, '20261222T000004Z-dddd');
    await until(() => readRecord(folder).lines.some((line) => line.kind === 'turn-end' && line.n === 2));
    // Nothing was said in either: a session set to work on a goal is called by it.
    const { sessions } = await ask<Extract<Response, { sessions: unknown }>>({ kind: 'sessions' });
    expect(sessions.map((one) => one.title)).toEqual(['Keep the docs current.', 'Keep the docs current.']);
    const news = readRecord(folder).lines.find((line) => line.kind === 'said' && line.who === 'app' && line.text?.includes('Turn 2 of it') === true);
    expect(news).toBeDefined();
  });

  it('a goal taken up again that no one opened: once it has ended, its session is closed', async () => {
    const { ask, host, project } = setup([{ said: [], calls: [{ tool: 'shell', args: { command: `sccode call goal.done '{"summary":"All current."}'` } }], cost: {}, finish: 'calls' }, said('Done.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const at = (s: number): string => new Date(Date.now() - 60_000 + s * 1000).toISOString();
    const id = '20261222T000007Z-abcd';
    const folder = sessionFolder(host.home, id);
    mkdirSync(folder.files, { recursive: true });
    const lines = [
      { kind: 'session', at: at(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
      { kind: 'set', at: at(1), what: 'goal', to: { text: 'Keep the docs current.', budget: { turns: 5 }, state: 'active', from: 0 }, by: 'person' },
      { kind: 'turn-start', at: at(2), n: 1, after: 0, by: 'app' },
      { kind: 'said', at: at(2), who: 'app', text: 'The goal the person set: Keep the docs current.' },
      { kind: 'turn-end', at: at(3), n: 1, reason: 'done' },
    ];
    writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    expect(host.carryOn()).toEqual([id]);
    await until(() => readRecord(folder).lines.some((line) => line.kind === 'set' && line.what === 'goal' && (line.to as { state: string }).state === 'done'));
    await expect.poll(() => existsSync(folder.lock), { timeout: LONG_MS }).toBe(false);
  });

  it('a goal taken up again that waits for a member keeps its session open, watched or not, until it is done', async () => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let lead = 0;
    const { ask, host, project } = setup([], async (request) => {
      if (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead') {
        await held;
        return said('12 files.');
      }
      lead += 1;
      if (lead === 1) return { said: [], calls: [{ tool: 'member', args: { task: 'Count the files.', wait: false, wake: true } }], cost: {}, finish: 'calls' };
      if (lead === 2) return said('Waiting.');
      return lead === 3 ? { said: [], calls: [{ tool: 'shell', args: { command: `sccode call goal.done '{"summary":"Counted."}'` } }], cost: {}, finish: 'calls' } : said('Done.');
    });
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const at = (s: number): string => new Date(Date.now() - 60_000 + s * 1000).toISOString();
    const id = '20261222T000006Z-ffff';
    const folder = sessionFolder(host.home, id);
    mkdirSync(folder.files, { recursive: true });
    const lines = [
      { kind: 'session', at: at(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
      { kind: 'set', at: at(1), what: 'goal', to: { text: 'Count the files.', budget: { turns: 9 }, state: 'active', from: 0 }, by: 'person' },
      { kind: 'turn-start', at: at(2), n: 1, after: 0, by: 'app' },
      { kind: 'said', at: at(2), who: 'app', text: 'The goal the person set: Count the files.' },
    ];
    writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    expect(host.carryOn()).toEqual([id]);
    await until(() => readRecord(folder).lines.some((line) => line.kind === 'turn-end' && line.n === 2));
    await new Promise((wait) => setTimeout(wait, 200));
    release();
    const goal = (): unknown => readRecord(folder).lines.findLast((line) => line.kind === 'set' && line.what === 'goal');
    await expect.poll(goal, { timeout: LONG_MS }).toMatchObject({ to: { state: 'done', why: 'Counted.' } });
  });

  it('at rest, a goal begins no turn and no schedule runs; closed so, it is taken up again however long that is after', async () => {
    let asked = 0;
    let end: ((answer: Answer) => void) | undefined;
    const { ask, host, project, root } = setup([], () => ((asked += 1), new Promise((done) => (end = done))));
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
    await ask({ kind: 'goal', session, set: { text: 'Keep the docs current.', budget: { turns: 9 } } });
    await until(() => asked >= 1);
    expect(await ask({ kind: 'save-schedule', set: { task: 'Look.', project, every: { kind: 'hour', minute: 0 }, budget: 5000 } })).toMatchObject({ ok: true });
    host.rest(true);
    end!(said('One.'));
    const folder = sessionFolder(host.home, session);
    await until(() => readRecord(folder).lines.some((line) => line.kind === 'turn-end'));
    await host.tick(new Date(Date.now() + 2 * 3600_000));
    await new Promise((wait) => setTimeout(wait, 100));
    expect(asked).toBe(1);
    await host.close();
    const old = new Date(Date.now() - 200 * 3600_000);
    utimesSync(folder.records, old, old);
    const later = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async () => ((asked += 1), new Promise<Answer>((done) => (end = done))) } }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => {});
    hosts.push(later);
    // No window yet: it is open, and waits for one.
    later.rest(true);
    expect(later.carryOn()).toEqual([session]);
    await new Promise((wait) => setTimeout(wait, 100));
    expect(asked).toBe(1);
    later.rest(false);
    await until(() => asked >= 2);
    end!(said('Two.'));
    await until(() => asked >= 3);
    expect(readRecord(folder).lines.filter((line) => line.kind === 'set' && line.what === 'goal').every((line) => line.kind === 'set' && (line.to as { state: string }).state === 'active')).toBe(true);
    await later.handle({ id: 1, kind: 'stop', session });
    end!(said(''));
  });

  it('closed in the turn a goal waits for, it is taken up again however long that is after; not one the person paused before it began', async () => {
    for (const held of [false, true]) {
      let asked = 0;
      const { ask, host, project, root } = setup([], (_request, signal) => ((asked += 1), new Promise<Answer>((done) => signal.addEventListener('abort', () => done({ ...said(''), finish: 'stopped' }), { once: true }))));
      await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
      const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
      await ask({ kind: 'send', session, text: 'Look around.' });
      await until(() => asked >= 1);
      await ask({ kind: 'goal', session, set: { text: 'Keep the docs current.', budget: { turns: 1 } } });
      if (held) await ask({ kind: 'goal', session, state: 'paused' });
      await host.close();
      const folder = sessionFolder(host.home, session);
      const old = new Date(Date.now() - 200 * 3600_000);
      utimesSync(folder.records, old, old);
      const later = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model: { ask: async () => said('Done.') } }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0 }, () => {});
      hosts.push(later);
      expect(later.carryOn()).toEqual(held ? [] : [session]);
      if (!held) await until(() => readRecord(folder).lines.some((line) => line.kind === 'said' && line.who === 'app' && line.text?.startsWith('The goal the person set: Keep the docs current.\nTurn 1 of it.') === true));
    }
  });

  it('a goal no one took up again, opened by the person: paused, and said why; one whose session is closed by them does not begin by itself', async () => {
    const { ask, host, project } = setup([]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const at = (s: number): string => new Date(Date.now() - 72 * 3600_000 + s * 1000).toISOString();
    const id = '20261219T000004Z-dddd';
    const folder = sessionFolder(host.home, id);
    mkdirSync(folder.files, { recursive: true });
    const lines = [
      { kind: 'session', at: at(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
      { kind: 'set', at: at(1), what: 'permission', to: 'ask', by: 'app' },
      { kind: 'set', at: at(1), what: 'goal', to: { text: 'Keep the docs current.', budget: { turns: 5 }, state: 'active', from: 0, before: 'careful' }, by: 'person' },
      { kind: 'turn-start', at: at(2), n: 1, after: 0, by: 'app' },
      { kind: 'said', at: at(2), who: 'app', text: 'The goal the person set: Keep the docs current.' },
      { kind: 'turn-end', at: at(3), n: 1, reason: 'stopped', by: 'app' },
    ];
    writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    const old = new Date(Date.now() - 72 * 3600_000);
    utimesSync(folder.records, old, old);
    expect(host.carryOn()).toEqual([]);
    // Neither at work nor paused would be said of it otherwise; and the session would stay in the goal's own mode.
    expect(await ask({ kind: 'open', session: id })).toMatchObject({ ok: true, running: false, mode: 'careful' });
    expect(await ask({ kind: 'goal', session: id })).toMatchObject({ ok: true, goal: { state: 'paused', why: 'sccode was closed, and it was not taken up again' } });
  });

  it('a goal that waited for the turn sccode stopped in, opened by the person: paused, and said why, in the place of the one before; the person\'s turn is not gone on with', async () => {
    const { ask, host, project } = setup([said('Tidied.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const at = (s: number): string => new Date(Date.now() - 60_000 + s * 1000).toISOString();
    const id = '20261222T000008Z-beef';
    const folder = sessionFolder(host.home, id);
    mkdirSync(folder.files, { recursive: true });
    const lines = [
      { kind: 'session', at: at(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
      { kind: 'set', at: at(1), what: 'goal', to: { text: 'The one before.', budget: { turns: 5 }, state: 'done', from: 0 }, by: 'person' },
      { kind: 'turn-start', at: at(2), n: 1, after: 0, by: 'person' },
      { kind: 'said', at: at(2), who: 'person', text: 'Look around.' },
    ];
    writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    writeFileSync(join(folder.dir, 'next-goal.json'), JSON.stringify({ text: 'Tidy up.', budget: { turns: 1 } }));
    expect(host.carryOn()).toEqual([]);
    const opened = await ask({ kind: 'open', session: id });
    expect(opened).toMatchObject({ ok: true, running: false });
    expect(opened).not.toHaveProperty('goalNext');
    expect(await ask({ kind: 'goal', session: id })).toMatchObject({ goal: { text: 'Tidy up.', state: 'paused', why: 'sccode was closed, and it was not taken up again' }, used: { turns: 0 } });
    expect(existsSync(join(folder.dir, 'next-goal.json'))).toBe(false);
    await ask({ kind: 'goal', session: id, state: 'active' });
    await until(() => readRecord(folder).lines.some((line) => line.kind === 'set' && line.what === 'goal' && (line.to as { state: string }).state === 'out'));
  });

  it('a tab closed leaves what goes on in it: a command left running, a goal; once nothing does, the session is closed', async () => {
    // It ends when the test lets it: on a slow computer a turn takes longer than a command of a second or two.
    const { ask, project, notices } = setup([said('', [{ tool: 'shell', args: { command: 'until [ -e go ]; do sleep 0.1; done; echo built > built.txt', background: true } }]), said('Started.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'Build it in the background.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    await ask({ kind: 'close', session });
    // Still there: its face can come back to it, and the command goes on.
    expect(await ask({ kind: 'mode', session, mode: 'trust' })).toMatchObject({ ok: true });
    writeFileSync(join(project, 'go'), '');
    // The file is there a moment before what is written into it, and that before the command has ended.
    await until(() => existsSync(join(project, 'built.txt')) && readFileSync(join(project, 'built.txt'), 'utf8') === 'built\n');
    await expect.poll(async () => await ask({ kind: 'mode', session, mode: 'trust' }), { timeout: LONG_MS }).toMatchObject({ ok: false, error: `session ${session} is not open` });
  });

  it('a look at its pages that ends after its tab was closed does not open it again, nor keep it', async () => {
    const { ask, project, notices } = setup([said('', [{ tool: 'shell', args: { command: 'sleep 1', background: true } }]), said('Started.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const closed = async (session: string): Promise<void> => {
      // As a window does: the tab goes first, then what was in it.
      await Promise.all([ask({ kind: 'close', session }), ask({ kind: 'browser-watch', session, view: 'window' }), ask({ kind: 'browser-drawn', session, frame: 1 })]);
      expect(await ask({ kind: 'browser-watch', session, view: 'window' })).toMatchObject({ ok: true });
    };
    const quiet = (await ask({ kind: 'open', project })) as unknown as { session: string };
    await closed(quiet.session);
    expect(await ask({ kind: 'mode', session: quiet.session, mode: 'trust' })).toMatchObject({ ok: false, error: `session ${quiet.session} is not open` });
    // One in which something goes on: closed after that.
    const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'Run it.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    await closed(session);
    await expect.poll(async () => await ask({ kind: 'mode', session, mode: 'trust' }), { timeout: 10_000 }).toMatchObject({ ok: false, error: `session ${session} is not open` });
  }, atLeast(20_000));

  it('opened again before that, it stays open', async () => {
    const { ask, project, notices } = setup([said('', [{ tool: 'shell', args: { command: 'sleep 1.5', background: true } }]), said('Started.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'Run it.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    await ask({ kind: 'close', session });
    await ask({ kind: 'open', session });
    await new Promise((wait) => setTimeout(wait, 1500));
    expect(await ask({ kind: 'mode', session, mode: 'trust' })).toMatchObject({ ok: true });
  });

  it('a goal at work goes on though its tab is closed, and is paused with a session taken away', async () => {
    const { ask, host, project } = setup([], () => new Promise((resolve) => setTimeout(() => resolve(said('Working.')), 200)));
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
    await ask({ kind: 'goal', session, set: { text: 'Keep going.', budget: { turns: 5 } } });
    await ask({ kind: 'close', session });
    const goal = (): unknown => readRecord(sessionFolder(host.home, session)).lines.findLast((line) => line.kind === 'set' && line.what === 'goal');
    await until(() => readRecord(sessionFolder(host.home, session)).lines.filter((line) => line.kind === 'turn-start').length >= 2);
    expect(goal()).toMatchObject({ to: { state: 'active' } });
  });

  it('a goal at work, or one waiting on the model service, is paused as its session is archived', async () => {
    let asked = 0;
    const away = { failure: 'other', message: 'rate limited', transient: true, cost: {} } as unknown as Answer;
    for (const answer of [said('Working.'), away]) {
      const { ask, project } = setup([], () => new Promise((resolve) => setTimeout(() => resolve(((asked += 1), answer)), 50)));
      await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
      const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
      await ask({ kind: 'goal', session, set: { text: 'Keep going.', budget: { turns: 500 } } });
      const was = asked;
      await until(() => asked > was);
      if (answer === away) await expect.poll(async () => await ask({ kind: 'goal', session }), { timeout: LONG_MS }).toMatchObject({ goal: { resumeAt: expect.any(String) as unknown } });
      await ask({ kind: 'keep-session', session, archived: true });
      const { goal } = (await ask({ kind: 'goal', session })) as unknown as { goal: object };
      expect(goal).toMatchObject({ state: 'paused' });
      expect(goal).not.toHaveProperty('resumeAt');
    }
  }, atLeast(30_000));

  it('a goal that waits for the turn at work does not begin in a session archived or deleted meanwhile', async () => {
    for (const away of [{ kind: 'keep-session', archived: true }, { kind: 'delete-session', stop: true }]) {
      let end!: () => void;
      const { ask, host, project, notices } = setup([], (_request, signal) => new Promise<Answer>((done) => ((end = () => done(said('Done.'))), signal.addEventListener('abort', () => done({ ...said(''), finish: 'stopped' }), { once: true }))));
      await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
      const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
      await ask({ kind: 'send', session, text: 'Look around.' });
      await until(() => end !== undefined);
      await ask({ kind: 'goal', session, set: { text: 'Keep going.', budget: { turns: 5 } } });
      expect(await ask({ ...away, session })).toMatchObject({ ok: true });
      end();
      if (away.kind === 'delete-session') expect(await ask({ kind: 'restore-session', session })).toMatchObject({ ok: true });
      else await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
      const { lines } = readRecord(sessionFolder(host.home, session));
      expect(lines.findLast((line) => line.kind === 'set' && line.what === 'goal')).toMatchObject({ to: { text: 'Keep going.', state: 'paused' } });
      expect(lines.filter((line) => line.kind === 'turn-start')).toHaveLength(1);
    }
  });

  it('a goal waiting on the model service when the program stopped: its time come, it goes on', async () => {
    const { ask, host, project } = setup([said('Back at it.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const base = Date.now() - 60_000;
    const at = (s: number): string => new Date(base + s * 1000).toISOString();
    const id = '20261222T000006Z-ffff';
    const folder = sessionFolder(host.home, id);
    mkdirSync(folder.files, { recursive: true });
    const lines = [
      { kind: 'session', at: at(0), format: 1, id, project, app: 'sccode test', parent: null, from: null },
      { kind: 'turn-start', at: at(1), n: 1, after: 0, by: 'app' },
      { kind: 'said', at: at(1), who: 'app', text: 'The goal the person set: Keep going.' },
      { kind: 'turn-end', at: at(2), n: 1, reason: 'failed', error: 'rate limited' },
      { kind: 'set', at: at(3), what: 'goal', to: { text: 'Keep going.', budget: { turns: 5 }, state: 'paused', from: 0, waits: 1, resumeAt: at(10), why: 'the model service could not be reached' }, by: 'app' },
    ];
    writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
    expect(host.carryOn()).toEqual([id]);
    await until(() => readRecord(folder).lines.some((line) => line.kind === 'turn-end' && line.n === 2));
    expect(readRecord(folder).lines.find((line) => line.kind === 'turn-start' && line.n === 2)).toMatchObject({ by: 'app' });
  });

  it('a turn the person set to go on by itself: it does after a restart, its time come, and keeps its session open until then', async () => {
    const { ask, host, project } = setup([said('Back at it.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const at = (s: number): string => new Date(Date.now() + s * 1000).toISOString();
    const waiting = (id: string, resume: string, ...more: Record<string, unknown>[]): ReturnType<typeof sessionFolder> => {
      const folder = sessionFolder(host.home, id);
      mkdirSync(folder.files, { recursive: true });
      const lines = [
        { kind: 'session', at: at(-60), format: 1, id, project, app: 'sccode test', parent: null, from: null },
        { kind: 'turn-start', at: at(-59), n: 1, after: 0, by: 'person' },
        { kind: 'said', at: at(-59), who: 'person', text: 'Go.' },
        { kind: 'turn-end', at: at(-58), n: 1, reason: 'failed', failure: 'rate', error: '429', until: resume },
        { kind: 'set', at: at(-57), what: 'resume', to: { turn: 1, at: resume }, by: 'person' },
        ...more,
      ];
      writeFileSync(folder.records, `${lines.map((line) => JSON.stringify(line)).join('\n')}\n`);
      return folder;
    };
    const due = waiting('20261222T000011Z-aaaa', at(1));
    waiting('20261222T000012Z-bbbb', at(-10), { kind: 'set', at: at(-56), what: 'resume', to: null, by: 'person' });
    expect(host.carryOn()).toEqual(['20261222T000011Z-aaaa']);
    expect(host.atWork()).toBe(true);
    expect(await ask({ kind: 'doing' })).toMatchObject({ doing: { '20261222T000011Z-aaaa': { resumeAt: expect.any(String) as unknown } } });
    expect(readRecord(due).lines.some((line) => line.kind === 'turn-start' && line.n === 2)).toBe(false);
    await until(() => readRecord(due).lines.some((line) => line.kind === 'turn-end' && line.n === 2));
    expect(readRecord(due).lines.find((line) => line.kind === 'turn-start' && line.n === 2)).toMatchObject({ by: 'app', continues: 1 });
    // Done, and no one has it open: closed.
    await until(() => !host.atWork());
    await expect.poll(async () => ((await ask({ kind: 'mode', session: '20261222T000011Z-aaaa', mode: 'ask' })) as { ok: boolean }).ok).toBe(false);
  });

  it('a face has a turn cut off go on, now or at the time the service gave', async () => {
    const until1 = new Date(Date.now() + 3600_000).toISOString();
    let asked = 0;
    const { ask, host, project, notices } = setup([], async () => ((asked += 1) === 1 ? { failure: 'other', kind: 'rate', message: '429', transient: true, until: until1 } : said('On.')));
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const { session } = (await ask({ kind: 'open', project })) as unknown as { session: string };
    await ask({ kind: 'send', session, text: 'Go.' });
    await until(() => notices.some((notice) => notice.notice === 'turn' && !notice.running));
    expect(await ask({ kind: 'continue-turn', session, later: true })).toMatchObject({ ok: true, done: true });
    expect(host.atWork()).toBe(true);
    expect(await ask({ kind: 'continue-turn', session, later: false })).toMatchObject({ ok: true, done: true });
    expect(host.atWork()).toBe(false);
    // Archived, it is out of sight: it does not begin there.
    await ask({ kind: 'continue-turn', session, later: true });
    await ask({ kind: 'keep-session', session, archived: true });
    expect(host.atWork()).toBe(false);
    await ask({ kind: 'keep-session', session, archived: false });
    expect(await ask({ kind: 'continue-turn', session })).toMatchObject({ ok: true, done: true });
    await until(() => readRecord(sessionFolder(host.home, session)).lines.some((line) => line.kind === 'turn-end' && line.n === 2));
    await expect.poll(() => ask({ kind: 'continue-turn', session }), { timeout: 4000 }).toMatchObject({ ok: false, error: 'the last turn was not cut off' });
  });

  it('a face sets a goal, pauses it, ends it; each answer is the goal as it stands', async () => {
    const { ask, project } = setup([said('Working.'), said('Working.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const opened = await ask<{ id: number; ok: true; session: string }>({ kind: 'open', project });
    const set = await ask({ kind: 'goal', session: opened.session, set: { text: 'Write the changelog.', budget: { turns: 1 } } });
    expect(set).toMatchObject({ ok: true, goal: { text: 'Write the changelog.', state: 'active', budget: { turns: 1 } } });
    const ended = await ask({ kind: 'goal', session: opened.session, state: 'ended' });
    expect(ended).toMatchObject({ ok: true, goal: { state: 'ended' } });
  });
});

describe('the model catalogue, from a face', () => {
  it('pulled when asked to, a second time when the first failed, and kept; asked for again, the kept one; when it cannot be pulled, the kept one and why', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    let pulls = 0;
    let fail = true;
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0, pullCatalog: async () => {
      pulls += 1;
      const failed = fail;
      if (pulls === 1) fail = false;
      if (failed) throw new Error('no network');
      return { compatible: { id: 'compatible', name: 'Compatible', npm: '@ai-sdk/openai-compatible', api: 'https://api.compatible.example/v1', models: { 'c-1': { id: 'c-1', limit: { context: 64000 } } } } };
    } }, () => undefined);
    hosts.push(host);
    // Before anything was pulled: the one that comes with the program (`catalogue.test.ts`), and nobody is asked.
    await host.handle({ id: 0, kind: 'catalog' } as Request);
    expect(pulls).toBe(0);
    const first = (await host.handle({ id: 1, kind: 'catalog', refresh: true } as Request)) as unknown as { catalog: { id: string }[]; problem?: string };
    // The connection failed once: tried again, and nothing is said of it.
    expect(pulls).toBe(2);
    expect(first.problem).toBeUndefined();
    expect(first.catalog.map((one) => one.id)).toEqual(['compatible']);
    expect(existsSync(join(host.home.derived, 'model-catalog.json'))).toBe(true);
    await host.handle({ id: 2, kind: 'catalog' } as Request);
    expect(pulls).toBe(2);
    fail = true;
    const again = (await host.handle({ id: 3, kind: 'catalog', refresh: true } as Request)) as unknown as { catalog: { id: string }[]; problem?: string };
    expect(pulls).toBe(4);
    expect(again.catalog.map((one) => one.id)).toEqual(['compatible']);
    expect(again.problem).toBe('the catalogue could not be pulled now (no network); this is the one from before');
  });
});

describe('the person\'s rules, from a face', () => {
  const push = (where: string) => ({ said: [], calls: [{ tool: 'shell', args: { command: `git push origin ${where}` } }], cost: { in: 10, out: 1 }, finish: 'calls' }) as Answer;
  it('a yes "from now on" becomes a rule in the home: the same is not asked again, anywhere; the rules can be listed and taken away', async () => {
    const { ask, project, notices, host } = setup([push('main'), said('Pushed.'), push('dev'), said('Again.')]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const opened = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session: opened.session, text: 'push it' });
    await until(() => notices.some((notice) => notice.notice === 'question'));
    expect(notices.find((notice) => notice.notice === 'question')).toMatchObject({ rule: 'commands beginning "git push"' });
    await ask({ kind: 'answer', question: numbered(notices), value: true, remember: 'always' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 1);
    expect((await ask<Extract<Response, { rules: unknown }>>({ kind: 'rules' })).rules).toMatchObject([{ allow: 'run', command: 'git push' }]);
    await ask({ kind: 'send', session: opened.session, text: 'push the other one' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    expect(notices.filter((notice) => notice.notice === 'question')).toHaveLength(1);
    const gates = readRecord(sessionFolder(host.home, opened.session)).lines.filter((line) => line.kind === 'gate');
    expect(gates.at(-1)).toMatchObject({ allow: true, by: 'rule', rule: 'yours', note: 'the person\'s rule: commands beginning "git push"' });
    expect((await ask<Extract<Response, { rules: unknown }>>({ kind: 'rules', remove: 0 })).rules).toEqual([]);
  });

  it('a yes "for this session" holds in that session (and its record), not in another', async () => {
    const { ask, project, notices, host } = setup([
      push('main'),
      said('Pushed.'),
      push('dev'),
      said('Again.'),
      // The same model is asked first what the new session's words are about: the script holds that answer too.
      said('{"about":[]}'),
      push('x'),
      said('Other.'),
    ]);
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    const first = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session: first.session, text: 'push it' });
    await until(() => notices.some((notice) => notice.notice === 'question'));
    await ask({ kind: 'answer', question: numbered(notices), value: true, remember: 'session' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 1);
    await ask({ kind: 'send', session: first.session, text: 'again' });
    await until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length === 2);
    expect(notices.filter((notice) => notice.notice === 'question')).toHaveLength(1);
    expect(readRecord(sessionFolder(host.home, first.session)).lines.find((line) => line.kind === 'set' && line.what === 'allowed')).toMatchObject({ to: [{ allow: 'run', command: 'git push' }] });
    expect((await ask<Extract<Response, { rules: unknown }>>({ kind: 'rules' })).rules).toEqual([]);
    const second = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session: second.session, text: 'push here' });
    await until(() => notices.filter((notice) => notice.notice === 'question').length >= 2);
    await ask({ kind: 'answer', question: numbered(notices, 1), value: false });
  });
});

describe('tidying the notes, from a face and at night', () => {
  const draft = (ops: unknown[]): Answer => ({ said: [{ type: 'text', text: JSON.stringify({ ops }) }], calls: [], cost: { in: 500, out: 50 }, finish: 'end' });
  const NOTES = '- 2026-12-01 · fact · Lives in Singapore. · said "I live in Singapore now" · from s1#1\n- 2026-12-03 · fact · Lives in Singapore now. · said "I am in Singapore now" · from s2#1\n';
  it('asked for: with no model set up, said; with one, the draft checked and applied, and kept in the history', async () => {
    const { ask, host } = setup([draft([{ op: 'merge', file: 'person.md', keep: '- 2026-12-01 · fact · Lives in Singapore. · said "I live in Singapore now" · from s1#1', drop: ['- 2026-12-03 · fact · Lives in Singapore now. · said "I am in Singapore now" · from s2#1'] }])]);
    writeFileSync(join(host.home.notes, 'person.md'), NOTES);
    expect(await ask({ kind: 'tidy' })).toMatchObject({ ok: true, tidied: { applied: false, refused: 'no model is set up' } });
    await ask({ kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } });
    expect(await ask({ kind: 'tidy' })).toMatchObject({ ok: true, tidied: { applied: true, merged: 1, tokens: 550 } });
    expect(readFileSync(join(host.home.notes, 'person.md'), 'utf8')).toBe(`${NOTES.split('\n')[0]!}\n`);
    expect((await openHistory(host.home).log())[0]?.message).toBe('notes tidied: 0 moved, 1 merged, 0 retired');
  });

  it('at night: once after three when the notes changed since; not again for the same notes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-host-'));
    made.push(root);
    let asked = 0;
    const model: Model = { ask: async () => ((asked += 1), draft([])) };
    const host = openHost({ home: join(root, '.sccode'), confinement: notShutIn, connect: () => ({ model }), shell: posixShell, env: process.env, timeZone: 'UTC', scheduleEveryMs: 0, now: () => new Date(2026, 11, 22, 3, 30) }, () => undefined);
    hosts.push(host);
    await host.handle({ id: 1, kind: 'save-settings', models: { default: 'main', models: { main: { protocol: 'anthropic', model: 'm' } } } } as Request);
    writeFileSync(join(host.home.notes, 'person.md'), NOTES);
    await host.tidyTonight();
    expect(asked).toBe(1);
    await host.tidyTonight();
    expect(asked).toBe(1);
  });
});

describe('exporting a session, from a face', () => {
  type Exported = Extract<Response, { markdown: unknown }>;
  const MAIN = { default: 'main', models: { main: { protocol: 'openai', model: 'large-2026', baseUrl: 'https://model.test/v1' } } };
  const over = (notices: readonly Notice[], n = 1): Promise<true> => until(() => notices.filter((notice) => notice.notice === 'turn' && !notice.running).length >= n);

  it('as Markdown: what it was done with, by the session and this computer; open or not, the same', async () => {
    const { root, ask, project, notices, host } = setup([said('Hello there.')]);
    await ask({ kind: 'save-settings', models: MAIN });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'careful' });
    await ask({ kind: 'send', session, text: 'Say hello, please.' });
    await over(notices);
    const { markdown, title } = await ask<Exported>({ kind: 'export', session });
    // What this computer is stands there as far as it says so (`machine.test.ts`).
    expect(markdown.replace(/^- System: .+\n/m, '')).toMatch(
      new RegExp(`^# Say hello, please\\.\\n\\n- Version: sccode ${VERSION.replaceAll('.', '\\.')}\\n- Model: main \\(large-2026\\) · model\\.test\\n- Permission: Default\\n- Project: .+\\n- Time: .+\\n- Usage: 1 turn, 0 steps, 11 tokens\\n- Session: ${session}\\n- Hidden: .+\\n\\n## Turn 1 · .+\\n\\n\\*\\*User:\\*\\* Say hello, please\\.\\n\\n\\*\\*Agent:\\*\\* Hello there\\.\\n\\n\\*Done\\. 1 request, 10 tokens read, 1 written\\*\\n$`),
    );
    expect(title).toBe('Say hello, please.');
    await host.close();
    const later = openHost({ home: join(root, '.sccode'), confinement: notShutIn, shell: posixShell, env: process.env }, () => undefined);
    hosts.push(later);
    expect(await later.handle({ id: 1, kind: 'export', session })).toEqual({ id: 1, ok: true, markdown, title });
    expect(await later.handle({ id: 2, kind: 'export', session: 'none' })).toMatchObject({ ok: false });
  });

  it('one at work goes on, one the model never answered says why; no key of their settings in it, nor in what it is called', async () => {
    const key = ['relay', '2026', 'spring'].join('-');
    let end!: (answer: Answer) => void;
    const { ask, project, notices } = setup([], (request) => (JSON.stringify(request.messages).includes('Again') ? new Promise<Answer>((done) => (end = done)) : { failure: 'unavailable', kind: 'key', message: `HTTP 401: ${key} is not valid`, cost: {} }));
    await ask({ kind: 'save-settings', models: MAIN, keys: { main: key } });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'send', session, text: `Try ${key}.` });
    await over(notices);
    await ask({ kind: 'send', session, text: 'Again.' });
    await until(() => end !== undefined);
    const { markdown, title } = await ask<Exported>({ kind: 'export', session, language: 'zh' });
    expect(title).toBe('Try •••.');
    expect(markdown).not.toContain(key);
    expect(markdown).toMatch(/\n\| 第 1 轮 \| \d\d:\d\d \| 整轮 \| 失败 \| 密钥无效（HTTP 401: ••• is not valid） \|\n\n/);
    expect(markdown).toMatch(/\*\*用户：\*\* Again\.\n\n\*进行中\*\n$/);
    end(said('Hello.'));
    await over(notices, 2);
  });

  it('a member\'s: its own model and words, and what its lead may do', async () => {
    let hold: ((answer: Answer) => void) | undefined;
    const { ask, project } = setup([], (request) => {
      if (request.messages[0]?.role === 'user' && request.messages[0].who === 'lead') return new Promise<Answer>((done) => (hold = done));
      return request.messages.length > 2 ? said('Ok.') : said('', [{ tool: 'member', args: { name: 'api', task: 'Look around.', wait: false } }]);
    });
    await ask({ kind: 'save-settings', models: MAIN });
    const { session } = await ask<Extract<Response, { lines: unknown }>>({ kind: 'open', project });
    await ask({ kind: 'mode', session, mode: 'trust' });
    await ask({ kind: 'send', session, text: 'go' });
    await until(() => hold !== undefined);
    const { members } = await ask<Extract<Response, { members: unknown }>>({ kind: 'members', session });
    const { markdown } = await ask<Exported>({ kind: 'export', session: members[0]!.session });
    expect(markdown).toContain('\n- Model: main (large-2026) · model.test\n- Permission: Full access\n');
    expect(markdown).toMatch(/\*\*Main session:\*\* Look around\.\n\n\*In progress\*\n$/);
    hold!(said('Looked.'));
  });

  it('others are answered while a long one is written, open or not; it says how things stood when it was asked for', async () => {
    const { ask, home, project, notices } = setup([said('Hello.')]);
    await ask({ kind: 'save-settings', models: MAIN });
    const at = new Date(0).toISOString();
    const writer = openWriter(home, 'long', { kind: 'session', at, format: 1, id: 'long', project, app: 'test', parent: null, from: null } as Fact);
    writer.append({ kind: 'turn-start', at, n: 1, after: 0, by: 'person' });
    writer.append({ kind: 'said', at, who: 'person', text: 'Look at all of it.' });
    for (let k = 1; k <= 60; k += 1) {
      writer.append({ kind: 'call', at, id: `c1.${String(k)}`, tool: 'shell', args: { command: 'cat a.log' } });
      writer.append({ kind: 'result', at, call: `c1.${String(k)}`, ok: true, text: 'fetched 192.168.1.20 in 12 ms, all of it was there\n'.repeat(400) });
    }
    writer.append({ kind: 'turn-end', at, n: 1, reason: 'done' });
    writer.close();
    const exported = (): Promise<Exported> => ask<Exported>({ kind: 'export', session: 'long' });
    /** Asked for once the export is under way; whether it was answered first, and the export. */
    const beside = async (request: Record<string, unknown>): Promise<{ readonly first: boolean; readonly its: Exported }> => {
      let over = false;
      const its = exported().finally(() => (over = true));
      await new Promise(setImmediate);
      await ask(request);
      const first = !over;
      return { first, its: await its };
    };
    // What this computer is has been asked for by then.
    const closed = await exported();
    expect(await beside({ kind: 'questions' })).toMatchObject({ first: true, its: { markdown: closed.markdown } });
    await ask({ kind: 'open', session: 'long' });
    const { markdown } = await exported();
    expect(markdown).toContain('\n- Permission: Auto\n');
    const asked = exported();
    await ask({ kind: 'mode', session: 'long', mode: 'trust' });
    expect((await asked).markdown).toBe(markdown);
    const later = await beside({ kind: 'send', session: 'long', text: 'One more thing.' });
    expect([later.first, later.its.markdown]).toEqual([true, markdown.replace('Permission: Auto', 'Permission: Full access')]);
    await over(notices);
    expect((await exported()).markdown).toContain('**User:** One more thing.');
  });
});
