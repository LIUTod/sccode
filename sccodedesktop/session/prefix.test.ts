/**
 * The head of a request stays the same within a stretch,
 * so a model service's cache holds: each question's request is the one before it with more after it. What changed in
 * the system text meanwhile is said after the conversation instead, and what the model did itself is not said again.
 */

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it, vi } from 'vitest';

import type { Confinement } from '@sccode/hands';
import { openHome } from '@sccode/home/store';
import type { Answer, Model, Request } from '@sccode/kernel';
import { connect } from '@sccode/model';

import { APP_SEED, openSession, type Session } from './session.ts';
import { LONG_MS, posixShell } from './testing.ts';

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
  session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date((clock += 1000)), timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS, mode: 'ask' });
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
      const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date(Date.UTC(2026, 11, day, 9)), timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS, ...(id === undefined ? {} : { id }) });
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

  describe('opened again, with what it was told changed meanwhile', () => {
    const NOTE = (text: string): string => `- 2026-12-22 · fact · ${text} · said "x" · from s-1#1`;
    /** A project with instructions and a skill, a home with a seed and notes, and a model that does as `steps` say. */
    function place(steps: readonly Answer[] = []) {
      const root = mkdtempSync(join(tmpdir(), 'sccode-again-'));
      made.push(root);
      const home = openHome(join(root, '.sccode'), APP_SEED);
      const project = join(root, 'project');
      mkdirSync(join(project, '.agents', 'skills', 'ship'), { recursive: true });
      mkdirSync(join(project, '.git'));
      writeFileSync(join(project, '.git', 'HEAD'), 'ref: refs/heads/main\n');
      writeFileSync(join(project, 'AGENTS.md'), '# Skills\n\nThe rules.\n\n# Now\n\nTidy.');
      writeFileSync(join(project, '.agents', 'skills', 'ship', 'SKILL.md'), '---\nname: ship\ndescription: How it is shipped.\n---\n');
      mkdirSync(home.notes, { recursive: true });
      const person = join(home.notes, 'person.md');
      writeFileSync(home.seed, 'Be brief.\n');
      writeFileSync(person, `${NOTE('Likes tabs.')}\n${NOTE('Works at night.')}\n`);
      const requests: Request[] = [];
      const left = [...steps];
      const model: Model = { ask: async (request) => (requests.push(JSON.parse(JSON.stringify(request)) as Request), left.shift() ?? said('Done.')) };
      const at = (day: number, more: Partial<Parameters<typeof openSession>[0]> = {}): Session => {
        const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date(Date.UTC(2026, 11, day, 9)), timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS, ...more });
        open.push(session);
        return session;
      };
      /** What the program told in the last request, after what the model had before it. */
      const told = (): string => {
        const { messages } = requests.at(-1)!;
        const from = messages.findLastIndex((message) => message.role === 'assistant');
        return messages.slice(from + 1).flatMap((message) => (message.role === 'user' && message.who === 'app' ? message.parts.map((part) => (part.type === 'text' ? part.text : '')) : [])).join('\n');
      };
      const same = (): void => {
        for (let i = 1; i < requests.length; i += 1) expect(differs(requests[i - 1]!, requests[i]!), `question ${String(i)}`).toBeUndefined();
      };
      return { home, project, person, requests, at, told, same };
    }

    it('it begins as it did, word for word, and what changed is told after it, once', async () => {
      const { home, project, person, requests, at, told, same } = place();
      const first = at(22);
      await first.send('Hello.');
      await first.close();
      // Another session kept a note and let one go, learnt a skill and moved the branch; the person changed the seed and the rules.
      writeFileSync(person, `${NOTE('Likes tabs.')}\n${NOTE('Speaks French.')}\n`);
      writeFileSync(home.seed, 'Be very brief.\n');
      writeFileSync(join(project, 'AGENTS.md'), 'Other rules.');
      mkdirSync(join(home.root, 'skills', 'draw'), { recursive: true });
      writeFileSync(join(home.root, 'skills', 'draw', 'SKILL.md'), '---\nname: draw\ndescription: How it draws.\n---\n');
      writeFileSync(join(project, '.git', 'HEAD'), 'ref: refs/heads/fix\n');
      const second = at(23, { id: first.id });
      await second.send('Go on.');
      same();
      expect(told()).toMatch(/# How you work[^\n]*\n\nBe very brief\./);
      expect(told()).toMatch(/About the person, new:\n[^\n]*Speaks French[^\n]*\n\nAbout the person, no longer there:\n[^\n]*Works at night/);
      expect(told()).toContain('- draw: How it draws.');
      expect(told()).toMatch(/# Instructions for agents \([^)]*AGENTS\.md\): changed; the file holds what it says now\./);
      expect(told()).toContain('on branch fix.');
      expect(told()).toContain('- Today is Wednesday, 23 December 2026 (UTC).');
      // Nothing that stayed as it was.
      for (const stayed of ['Likes tabs', 'How it is shipped', 'This computer']) expect(told()).not.toContain(stayed);
      await second.send('And on.');
      expect(told()).toBe('');
      await second.close();

      // What was told in the session before this one is not told again; what is as it was at first again, is.
      writeFileSync(join(project, '.git', 'HEAD'), 'ref: refs/heads/main\n');
      const third = at(23, { id: first.id });
      await third.send('Once more.');
      same();
      expect(told()).toMatch(/^Since this part of the conversation began[^\n]*\n\n# This project, what is different:\n\n- The project: [^\n]* on branch main\.$/);
      expect(requests).toHaveLength(4);
    });

    it('what it did itself in the last turn is not told to it', async () => {
      const { at, told, same, person } = place([said('', [{ tool: 'remember', args: { kind: 'fact', about: 'person', note: 'Drinks tea.', quote: 'I drink tea' } }]), said('Noted.')]);
      const first = at(22);
      await first.send('I drink tea.');
      expect(readFileSync(person, 'utf8')).toContain('Drinks tea.');
      await first.close();
      await at(22, { id: first.id }).send('Go on.');
      same();
      expect(told()).toBe('');
    });

    it('gone back from: as it was told by then', async () => {
      const { home, at, told, same, requests } = place();
      const first = at(22);
      await first.send('One.');
      writeFileSync(home.seed, 'Be very brief.\n');
      await first.send('Two.');
      expect(told()).toContain('Be very brief.');
      await first.close();
      const second = at(22, { id: first.id });
      await second.undo(1);
      await second.send('Another two.');
      expect(told()).toContain('Be very brief.');
      expect(differs(requests[0]!, requests.at(-1)!)).toBeUndefined();
      expect(textOf(requests.at(-1)!).join()).not.toContain('Two.');
      requests.splice(1, 1);
      same();
    });

    it('gone on from in another session: as it was told by the turn it goes on from', async () => {
      const { home, at, told, requests } = place();
      const first = at(22);
      await first.send('One.');
      writeFileSync(home.seed, 'Be very brief.\n');
      await first.send('Two.');
      await first.close();
      const [one, two] = [...requests];
      await at(22, { from: { session: first.id, turn: 2 } }).send('Three.');
      expect(differs(two!, requests.at(-1)!)).toBeUndefined();
      expect(told()).toBe('');
      await at(22, { from: { session: first.id, turn: 1 } }).send('Another two.');
      expect(differs(one!, requests.at(-1)!)).toBeUndefined();
      expect(told()).toContain('Be very brief.');
    });

    it('begun by a version that told other things of how it works, or with other tools: all of it anew', async () => {
      const { at, requests } = place();
      const first = at(22);
      await first.send('One.');
      await first.close();
      const { records, lock } = first.folder;
      const was = readFileSync(records, 'utf8');
      for (const [had, has] of [['You are sccode', 'You were sccode'], ['"name":"recall","description":"', '"name":"recall","description":"Older. ']] as const) {
        expect(was).toContain(had);
        writeFileSync(records, was.replace(had, has));
        rmSync(lock, { force: true });
        const again = at(22, { id: first.id });
        await again.send('Two.');
        await again.close();
        expect([requests.at(-1)!.system, requests.at(-1)!.tools]).toEqual([requests[0]!.system, requests[0]!.tools]);
      }
    });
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
      const session = openSession({ home, project, model, mode, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date(Date.UTC(2026, 11, day, 9)), timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS });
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
      const session = openSession({ home, project, model, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS, ...more });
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

  it('over each interface what is sent begins, word for word, with what was sent before the session was opened again, under the same name', async () => {
    const line = (data: unknown, event?: string): string => `${event === undefined ? '' : `event: ${event}\n`}data: ${typeof data === 'string' ? data : JSON.stringify(data)}\n\n`;
    const typed = (events: readonly (Readonly<Record<string, unknown>> & { readonly type: string })[]): string => events.map((one) => line(one, one.type)).join('');
    const COMMAND = JSON.stringify({ command: 'echo hi' });
    /** A call, then words, as each interface streams them. */
    const interfaces = [
      { protocol: 'openai_responses', baseUrl: 'https://relay.example/v1', named: ['headers.session-id', 'body.prompt_cache_key'], replies: [
        typed([{ type: 'response.output_item.added', output_index: 0, item: { type: 'function_call', id: 'f1', call_id: 'c1', name: 'shell', arguments: '' } }, { type: 'response.function_call_arguments.delta', item_id: 'f1', output_index: 0, delta: COMMAND }, { type: 'response.output_item.done', output_index: 0, item: { type: 'function_call', id: 'f1', call_id: 'c1', name: 'shell', arguments: COMMAND } }, { type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage: { input_tokens: 9, output_tokens: 1 } } }]),
        typed([{ type: 'response.output_text.delta', delta: 'Said.' }, { type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage: { input_tokens: 9, output_tokens: 1 } } }]),
      ] },
      { protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', named: ['body.prompt_cache_key'], replies: [
        line({ id: 'x', choices: [{ index: 0, delta: { tool_calls: [{ index: 0, id: 'c1', type: 'function', function: { name: 'shell', arguments: COMMAND } }] }, finish_reason: 'tool_calls' }] }) + line('[DONE]'),
        line({ id: 'x', choices: [{ index: 0, delta: { content: 'Said.' }, finish_reason: 'stop' }] }) + line('[DONE]'),
      ] },
      { protocol: 'anthropic', baseUrl: 'https://relay.example', named: ['body.metadata.user_id'], replies: [
        typed([{ type: 'message_start', message: { id: 'm', model: 'claude', usage: { input_tokens: 9, output_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: 'c1', name: 'shell', input: {} } }, { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: COMMAND } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 2 } }, { type: 'message_stop' }]),
        typed([{ type: 'message_start', message: { id: 'm', model: 'claude', usage: { input_tokens: 9, output_tokens: 1 } } }, { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Said.' } }, { type: 'content_block_stop', index: 0 }, { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 2 } }, { type: 'message_stop' }]),
      ] },
    ] as const;
    for (const { protocol, baseUrl, named, replies } of interfaces) {
      const sent: { readonly headers: Record<string, string>; readonly body: Record<string, any> }[] = [];
      const left: string[] = [...replies];
      vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
        const request = new globalThis.Request(...args);
        // Where a service is to keep what it read moves on with the conversation: it is no part of the words.
        sent.push({ headers: Object.fromEntries(request.headers), body: JSON.parse(await request.text(), (key, value: unknown) => (key === 'cache_control' ? undefined : value)) as Record<string, any> });
        return new Response(left.shift() ?? replies[1], { headers: { 'content-type': 'text/event-stream' } });
      });
      try {
        const root = mkdtempSync(join(tmpdir(), 'sccode-wire-'));
        made.push(root);
        const home = openHome(join(root, '.sccode'), APP_SEED);
        const project = join(root, 'project');
        mkdirSync(project);
        writeFileSync(join(project, 'AGENTS.md'), 'The rules.');
        const at = (day: number, id?: string): Session => {
          const session = openSession({ home, project, model: connect({ protocol, baseUrl, model: 'claude-or-another', key: 'k' }).model, confinement: notShutIn, shell: posixShell, env: process.env, now: () => new Date(Date.UTC(2026, 11, day, 9)), timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS, ...(id === undefined ? {} : { id }) });
          open.push(session);
          return session;
        };
        const first = at(22);
        await first.send('Say hi.');
        await first.close();
        mkdirSync(home.notes, { recursive: true });
        writeFileSync(join(home.notes, 'person.md'), '- 2026-12-22 · fact · Likes tabs. · said "x" · from s-1#1\n');
        writeFileSync(home.seed, 'Be brief.\n');
        writeFileSync(join(project, 'AGENTS.md'), 'Other rules.');
        await at(23, first.id).send('Go on.');
        expect(sent, protocol).toHaveLength(3);
        const said = ({ body }: (typeof sent)[number]): unknown[] => (body['input'] ?? body['messages']) as unknown[];
        const [before, after] = [sent[1]!, sent[2]!];
        expect([after.body['system'], after.body['instructions'], after.body['tools']], protocol).toEqual([before.body['system'], before.body['instructions'], before.body['tools']]);
        // The last of what was sent then may have more after it in the same message now.
        expect(JSON.stringify(said(after)), protocol).toContain(JSON.stringify(said(before)).slice(0, -3));
        expect(JSON.stringify(said(after)), protocol).toContain('Likes tabs.');
        expect(JSON.stringify([said(before), before.body['system']]), protocol).not.toContain('Likes tabs.');
        const names = sent.flatMap((one) => named.map((path) => path.split('.').reduce<any>((of, key) => of?.[key], one) as unknown));
        expect(new Set(names).size, protocol).toBe(1);
        expect(names[0], protocol).toMatch(/^[0-9a-f-]{36}$/);
      } finally {
        vi.unstubAllGlobals();
      }
    }
  });

  it('another level of thinking: what is sent goes on from what was sent, opened again as well; after a handoff all of it has the level there is', async () => {
    const event = (one: Readonly<Record<string, unknown>> & { readonly type: string }): string => `event: ${one.type}\ndata: ${JSON.stringify(one)}\n\n`;
    const reply = event({ type: 'response.output_text.delta', delta: 'Said.' }) + event({ type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage: { input_tokens: 9, output_tokens: 1 } } });
    const sent: { readonly level: unknown; readonly input: readonly Record<string, any>[] }[] = [];
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const body = JSON.parse(await new globalThis.Request(...args).text()) as Record<string, any>;
      sent.push({ level: body['reasoning']?.effort, input: body['input'] });
      return new Response(reply, { headers: { 'content-type': 'text/event-stream' } });
    });
    const between = (one: (typeof sent)[number]): unknown[] => one.input.flatMap((its) => (its['type'] === 'configuration_update' ? [its['reasoning'].effort] : []));
    try {
      const root = mkdtempSync(join(tmpdir(), 'sccode-level-'));
      made.push(root);
      const home = openHome(join(root, '.sccode'), APP_SEED);
      const project = join(root, 'project');
      mkdirSync(project);
      const own = (thinking: 'low' | 'medium' | 'high'): Model => connect({ protocol: 'openai_responses', model: 'gpt-6-sol', key: 'k', thinking, ways: { efforts: ['low', 'medium', 'high'] } }).model;
      const NAME = 'own (gpt-6-sol)';
      const at = (thinking: 'low' | 'high', id?: string): Session => {
        const session = openSession({ home, project, model: own(thinking), modelName: NAME, confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS, ...(id === undefined ? {} : { id }) });
        open.push(session);
        return session;
      };
      const first = at('low');
      await first.send('One.');
      first.setModel(own('high'), `${NAME} thinking=high`);
      await first.send('Two.');
      await first.close();
      const again = at('high', first.id);
      await again.send('Three.');
      again.setModel(own('medium'), `${NAME} thinking=medium`);
      await again.send('Four.');
      expect(sent.map((one) => [one.level, between(one)])).toEqual([['low', []], ['low', ['high']], ['low', ['high']], ['low', ['high', 'medium']]]);
      for (let n = 1; n < sent.length; n += 1) expect(sent[n]!.input.slice(0, sent[n - 1]!.input.length)).toEqual(sent[n - 1]!.input);
      expect(again.lines().flatMap((line) => (line.kind === 'model' ? [line.thinking] : []))).toEqual(['low', 'high', 'high', 'medium']);
      await again.compact();
      await again.send('Five.');
      // The handoff is written at the end of the conversation as it was; what comes after it is another beginning.
      expect(sent.slice(4).map((one) => [one.level, between(one)])).toEqual([['low', ['high', 'medium']], ['medium', []]]);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('a handoff has it all before the conversation as it is by then, once; opened again, it goes on from that', async () => {
    const { home, project, session, requests, settled } = world(99);
    await session.send(`Hello: ${WORDS}.`);
    await settled();
    writeFileSync(home.seed, 'Be brief.\n');
    await session.compact();
    await session.send('Go on.');
    const after = requests.at(-1)!;
    expect(after.system).toContain('Be brief.');
    if (session.lines().some((line) => line.kind === 'result' && line.ok && /^Noted in/.test(line.text ?? ''))) expect(after.here).toMatch(/# What you know about this project/);
    expect(textOf(after).join()).not.toContain('Since this part of the conversation began');
    await session.close();
    const again: Request[] = [];
    const reopened = openSession({ home, project, model: { ask: async (request) => (again.push(request), said('Back.')) }, mode: 'ask', confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'sccode test', lookBackMs: LONG_MS, id: session.id });
    open.push(reopened);
    await reopened.send('Back again.');
    expect(differs(after, JSON.parse(JSON.stringify(again[0]!)) as Request)).toBeUndefined();
  }, 60_000);
});
