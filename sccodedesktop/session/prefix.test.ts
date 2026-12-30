/**
 * The head of a request stays the same within a stretch,
 * so a model service's cache holds: each question's request is the one before it with more after it. What changed in
 * the system text meanwhile is said after the conversation instead, and what the model did itself is not said again.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import type { Confinement } from '@sccode/hands';
import { openHome } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';

import { APP_SEED, openSession, type Session } from './session.ts';
import { posixShell } from './testing.ts';

const made: string[] = [];
const open: Session[] = [];
afterAll(async () => {
  for (const session of open) await session.close();
  for (const dir of made) rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

const notShutIn: Confinement = { kind: 'none', working: false, why: 'test', wrap: (argv) => [...argv] };
const said = (text: string, calls: Answer['calls'] = []): Answer => ({ said: text === '' ? [] : [{ type: 'text', text }], calls, cost: { in: 10, out: 1 }, finish: calls.length > 0 ? 'calls' : 'end' });

/** A small seeded random source, so a failing sequence can be run again. */
function random(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ACTIONS = ['echo', 'remember', 'mode', 'seed', 'agents', 'branch', 'day', 'interject'] as const;
type Action = (typeof ACTIONS)[number];

const WORDS = 'please keep notes of what I tell you about this project';

/** What the model sees in a message, as text. */
const textOf = (request: Request): string[] => request.messages.map((message) => message.parts.map((part) => (part.type === 'text' ? part.text : '')).join(''));

function world(seed: number) {
  const root = mkdtempSync(join(tmpdir(), 'sccode-prefix-'));
  made.push(root);
  const home = openHome(join(root, '.sccode'), APP_SEED);
  const project = join(root, 'project');
  mkdirSync(join(project, '.git'), { recursive: true });
  writeFileSync(join(project, '.git', 'HEAD'), 'ref: refs/heads/main\n');
  let clock = Date.UTC(2026, 11, 22, 9, 0, 0);
  const next = random(seed);
  const requests: Request[] = [];
  const done: Action[] = [];
  let session: Session | undefined;
  let left = 24;
  let mode: 'ask' | 'trust' = 'ask';
  let n = 0;
  const model: Model = {
    async ask(request) {
      // A copy, as it was sent: nothing later may change what was asked.
      requests.push(JSON.parse(JSON.stringify(request)) as Request);
      if (left === 0) return said('Done.');
      left -= 1;
      n += 1;
      const action = ACTIONS[Math.floor(next() * ACTIONS.length)]!;
      done.push(action);
      const echo = { tool: 'shell', args: { command: `echo ${String(n)}` } };
      switch (action) {
        case 'echo':
          return said('', [echo]);
        case 'remember':
          return said('', [{ tool: 'remember', args: { kind: 'fact', about: 'project', note: `Fact number ${String(n)} about this project.`, quote: 'keep notes of what I tell you' } }]);
        case 'mode':
          mode = mode === 'ask' ? 'trust' : 'ask';
          session!.setMode(mode);
          return said('', [echo]);
        case 'seed':
          writeFileSync(home.seed, `${readFileSync(home.seed, 'utf8')}\nSeed line ${String(n)}.\n`);
          return said('', [echo]);
        case 'agents':
          return said('', [{ tool: 'write', args: { path: 'AGENTS.md', content: `Instructions, version ${String(n)}.\n` } }]);
        case 'branch':
          writeFileSync(join(project, '.git', 'HEAD'), `ref: refs/heads/b${String(n)}\n`);
          return said('', [echo]);
        case 'day':
          clock += 24 * 3600 * 1000;
          return said('', [echo]);
        case 'interject':
          void session!.send(`More words, ${String(n)}.`);
          return said('', [echo]);
      }
    },
  };
  session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date((clock += 1000)), timeZone: 'UTC', app: 'sccode test', mode: 'ask' });
  open.push(session);
  let busy = false;
  session.on((event) => {
    if (event.kind === 'turn') busy = event.running;
  });
  /** The script played out and no turn running for a moment (words that came late begin a turn of their own). */
  const settled = async (): Promise<void> => {
    let quiet = 0;
    while (quiet < 10) {
      await new Promise((wait) => setTimeout(wait, 20));
      quiet = left === 0 && !busy ? quiet + 1 : 0;
    }
  };
  return { session, requests, done, home, project, settled };
}

/** Where the request after `before` begins to differ from it, or undefined when it only adds to it. */
function differs(before: Request, after: Request): string | undefined {
  if (after.system !== before.system) return 'the system text';
  if (after.here !== before.here) return 'what was told before the conversation';
  if (JSON.stringify(after.tools) !== JSON.stringify(before.tools)) return 'the tools';
  for (let i = 0; i < before.messages.length; i += 1) {
    if (JSON.stringify(after.messages[i]) !== JSON.stringify(before.messages[i])) return `message ${String(i)}`;
  }
  return undefined;
}

describe('the head of a request', () => {
  it('each question extends the one before it, whatever changes meanwhile; changes are said after, the model\'s own are not', async () => {
    for (let seed = 1; seed <= 8; seed += 1) {
      const { session, requests, done, settled } = world(seed);
      await session.send(`Hello: ${WORDS}.`);
      // Words that came as a turn ended begin a turn of their own, in the same stretch.
      await settled();
      await session.send('And one more.');
      expect(requests.length, `seed ${String(seed)}`).toBeGreaterThan(24);
      for (let i = 1; i < requests.length; i += 1) {
        expect(differs(requests[i - 1]!, requests[i]!), `seed ${String(seed)}: question ${String(i)} after ${done.slice(0, i).join(', ')}`).toBeUndefined();
      }
      const last = textOf(requests.at(-1)!).join('\n');
      // Changes the person made are said; the model's own notes are not said back to it.
      if (done.includes('seed')) expect(last, `seed ${String(seed)}`).toMatch(/# How you work[^]*Seed line/);
      if (done.includes('mode')) expect(last, `seed ${String(seed)}`).toMatch(/# This project/);
      expect(last).not.toMatch(/# What you know/);
    }
  }, 120_000);

  it('opened again another day, with files made since: it goes on as it began, and the day is told after it', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-prefix-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'project');
    mkdirSync(project);
    const requests: Request[] = [];
    const model: Model = { ask: async (request) => (requests.push(JSON.parse(JSON.stringify(request)) as Request), requests.length === 1 ? said('', [{ tool: 'write', args: { path: 'made.js', content: 'one\n' } }]) : said('Done.')) };
    const at = (day: number, id?: string): Session => {
      const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date(Date.UTC(2026, 11, day, 9)), timeZone: 'UTC', app: 'sccode test', ...(id === undefined ? {} : { id }) });
      open.push(session);
      return session;
    };
    const first = at(22);
    await first.send('Make it.');
    await first.close();
    const same = at(22, first.id);
    await same.send('Go on.');
    await same.close();
    await at(23, first.id).send('And today?');
    for (let i = 1; i < requests.length; i += 1) expect(differs(requests[i - 1]!, requests[i]!), `question ${String(i)}`).toBeUndefined();
    const told = textOf(requests.at(-1)!).filter((text) => text.includes('# Now'));
    expect(told).toEqual([expect.stringMatching(/# Now, what is different:\n\n- Today is Wednesday, 23 December 2026 \(UTC\)\.$/)]);
    // After a handoff nothing before it is sent again: the text is made anew.
    expect(first.lines().filter((line) => line.kind === 'shown')).toHaveLength(1);
  });

  it('sessions in different projects begin the same, and so do their members: a service answers a new one from what it kept', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-prefix-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const requests: Request[] = [];
    const model: Model = { ask: async (request) => (requests.push(request), request.messages.at(-1)?.role === 'user' && request.messages[0]?.role === 'user' && request.messages[0].who === 'person' ? said('', [{ tool: 'member', args: { task: 'Look.' } }]) : said('Done.')) };
    for (const [name, mode, day] of [['shop', 'ask', 22], ['web', 'trust', 23]] as const) {
      const project = join(root, name);
      mkdirSync(join(project, '.agents', 'skills', name), { recursive: true });
      writeFileSync(join(project, 'AGENTS.md'), `The rules of ${name}.`);
      writeFileSync(join(project, '.agents', 'skills', name, 'SKILL.md'), `---\nname: ${name}\ndescription: How ${name} is made.\n---\n`);
      const session = openSession({ home, project, model, mode, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date(Date.UTC(2026, 11, day, 9)), timeZone: 'UTC', app: 'sccode test' });
      open.push(session);
      await session.send(`Hello, ${name}.`);
    }
    const head = (request: Request): string => JSON.stringify([request.system, request.tools]);
    const [lead, member, , otherLead, otherMember] = requests;
    expect([member!.messages[0], otherMember!.messages[0]]).toMatchObject([{ who: 'lead' }, { who: 'lead' }]);
    expect(head(otherLead!)).toBe(head(lead!));
    expect(head(otherMember!)).toBe(head(member!));
    expect(otherLead!.here).toMatch(/The rules of web\.[^]*- web: How web is made\.[^]*The mode is 「完全放行/);
  });

  it('a conversation goes by one name: opened again, with another model, and in a fork of it; a member has its own', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sccode-prefix-'));
    made.push(root);
    const home = openHome(join(root, '.sccode'), APP_SEED);
    const project = join(root, 'project');
    mkdirSync(project);
    const asked: Request[] = [];
    const model: Model = { ask: async (request) => (asked.push(request), asked.length === 1 ? said('', [{ tool: 'member', args: { task: 'Look.' } }]) : said('Done.')) };
    const names = (): (string | undefined)[] => asked.map(({ conversation }) => conversation);
    const opened = (more: Partial<Parameters<typeof openSession>[0]> = {}): Session => {
      const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', ...more });
      open.push(session);
      return session;
    };
    const first = opened();
    await first.send('Hello.');
    const [lead, member, after] = names();
    expect([lead, after, asked.length]).toEqual([first.id, first.id, 3]);
    expect(member).toMatch(/\S/);
    expect(member).not.toBe(first.id);
    first.setModel({ ask: model.ask }, 'another (m2)');
    await first.send('Go on.');
    await first.close();
    const again = opened({ id: first.id });
    await again.send('Back.');
    const fork = opened({ from: { session: first.id, turn: 2 } });
    await fork.send('Another way.');
    const ofFork = opened({ from: { session: fork.id, turn: 3 } });
    await ofFork.send('And another.');
    expect(names().slice(3)).toEqual([first.id, first.id, first.id, first.id]);
    expect(new Set([first.id, fork.id, ofFork.id]).size).toBe(3);
  });

  it('a new stretch (the session opened again) has it all before the conversation, once', async () => {
    const { session, home, project, settled } = world(99);
    await session.send(`Hello: ${WORDS}.`);
    await settled();
    const id = session.id;
    await session.close();
    const again: Request[] = [];
    const reopened = openSession({ home, project, model: { ask: async (request) => (again.push(request), said('Back.')) }, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', id });
    open.push(reopened);
    await reopened.send('Back again.');
    const notes = session.lines().some((line) => line.kind === 'result' && line.ok && /^Noted in/.test(line.text ?? ''));
    if (notes) expect(again[0]!.here).toMatch(/# What you know about this project/);
    expect(reopened.lines().filter((line) => line.kind === 'shown').length).toBeGreaterThanOrEqual(1);
  }, 60_000);
});
