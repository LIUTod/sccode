/**
 * Thinking given back (`model/thinking-back.ts`), from the stream through the record to the next request, with a session
 * at work: the service here keeps the rule some do, that while it thinks no earlier answer comes back without its
 * thinking. One test for each way in which one could.
 */

import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openHome } from '@sccode/home/store';
import type { Model } from '@sccode/kernel';
import { connect, forgetAnswered, type Connection } from '@sccode/model';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { posixShell } from './testing.ts';

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).toReversed()) await one();
  vi.unstubAllGlobals();
  forgetAnswered();
});
const notShutIn = { kind: 'none', working: false, why: 'test', wrap: (argv: readonly string[]) => [...argv] } as const;

interface Said {
  readonly think?: string;
  readonly text?: string;
  /** A command it runs. */
  readonly runs?: string;
}
interface Sent {
  readonly model: string;
  readonly thinking?: { readonly type: string };
  readonly reasoning_effort?: string;
  readonly messages: readonly { readonly role: string; readonly tool_calls?: unknown; readonly reasoning_content?: string }[];
}
const MISSING = 'The `reasoning_content` in the thinking mode must be passed back to the API.';

/** Answers from a script, in order, whoever asks; `refused`: how often it was asked without what it wants back. */
function service(...script: Said[]) {
  const sent: Sent[] = [];
  let refused = 0;
  /** Whatever it is asked with, it refuses. */
  let always = false;
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const body = (await new Request(...args).json()) as Sent;
    sent.push(body);
    if (always || (body.thinking?.type !== 'disabled' && body.messages.some((message) => message.role === 'assistant' && message.reasoning_content === undefined))) {
      refused += 1;
      return new Response(JSON.stringify({ error: { message: MISSING, type: 'invalid_request_error', param: null, code: 'invalid_request_error' } }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    const { think, text, runs } = script.shift() ?? { text: 'The script ran out.' };
    const deltas = [
      ...(think === undefined ? [] : [...think].map((piece) => ({ reasoning_content: piece }))),
      ...(text === undefined ? [] : [{ content: text }]),
      ...(runs === undefined ? [] : [{ tool_calls: [{ index: 0, id: 'theirs', type: 'function', function: { name: 'shell', arguments: JSON.stringify({ command: runs }) } }] }]),
    ];
    const events = [...deltas.map((delta) => ({ index: 0, delta, finish_reason: null })), { index: 0, delta: {}, finish_reason: runs === undefined ? 'stop' : 'tool_calls' }].map((choice) => JSON.stringify({ id: 'r', model: body.model, choices: [choice] }));
    return new Response([...events, '[DONE]'].map((event) => `data: ${event}\n\n`).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  /** Each answer in the last request, by its thinking. */
  const back = (): (string | undefined)[] => sent.at(-1)!.messages.filter(({ role }) => role === 'assistant').map((message) => message.reasoning_content);
  return { sent, back, refused: () => refused, refuse: (yes: boolean) => void (always = yes) };
}

const WAYS = { toggle: true, efforts: ['low', 'high', 'max'] } as const;
const at = (model: string, more: Partial<Connection> = {}): Model => connect({ protocol: 'openai', baseUrl: 'https://api.deepseek.com', model, key: 'k', thinking: 'max', ways: WAYS, ...more }, { retries: 0, sleep: async () => undefined }).model;

const root = (): string => {
  const made = mkdtempSync(join(tmpdir(), 'sccode-thinkingback-'));
  undo.push(() => rmSync(made, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  mkdirSync(join(made, 'project'));
  return made;
};
function start(more: Partial<SessionSetup> = {}, folder = root()): { readonly session: Session; readonly folder: string } {
  const session = openSession({ home: openHome(join(folder, '.sccode'), APP_SEED), project: join(folder, 'project'), model: at('deepseek-flash'), modelName: 'one (deepseek-flash)', window: 200_000, mode: 'trust', confinement: notShutIn, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'test', ...more });
  undo.push(() => session.close());
  return { session, folder };
}

describe('every answer comes back with its thinking', () => {
  it('called without having thought, in the middle of a turn that thought', async () => {
    const { back, refused } = service({ think: 'First a.', runs: 'echo a' }, { runs: 'echo b' }, { think: 'Now c.', runs: 'exit 3' }, { text: 'Done.' });
    const { session } = start();
    expect(await session.send('Go.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['First a.', '', 'Now c.']);
    expect(refused()).toBe(0);
  });

  it('answered in words alone: with what it thought, and without', async () => {
    const { back, refused } = service({ think: 'Easy.', text: 'Hello.' }, { text: 'Hello again.' }, { text: 'Bye.' });
    const { session } = start();
    for (const words of ['Hi.', 'Hi?', 'Bye.']) expect(await session.send(words)).toEqual({ reason: 'done' });
    expect(back()).toEqual(['Easy.', '']);
    expect(refused()).toBe(0);
  });

  it('another model answered before, or the same under another name: its thinking is not handed on', async () => {
    const { back, refused } = service({ think: 'A.', runs: 'echo a' }, { think: 'B.', text: 'One.' }, { think: 'C.', runs: 'echo c' }, { text: 'Two.' }, { text: 'Three.' });
    const { session } = start();
    expect(await session.send('One.')).toEqual({ reason: 'done' });
    session.setModel(at('deepseek-v4-flash'), 'two (deepseek-v4-flash) thinking=max');
    expect(await session.send('Two.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['', '', 'C.']);
    session.setModel(at('deepseek-flash'), 'renamed (deepseek-flash) thinking=max');
    expect(await session.send('Three.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['', '', '', '']);
    expect(refused()).toBe(0);
  });

  it('thinking was off, and is turned on', async () => {
    const { sent, back, refused } = service({ runs: 'echo a' }, { text: 'One.' }, { think: 'Now.', runs: 'echo b' }, { text: 'Two.' });
    const { session } = start({ model: at('deepseek-flash', { thinking: 'off' }) });
    await session.send('One.');
    expect(sent.at(-1)!.thinking).toEqual({ type: 'disabled' });
    session.setModel(at('deepseek-flash'), 'one (deepseek-flash) thinking=max');
    expect(await session.send('Two.')).toEqual({ reason: 'done' });
    expect(sent.at(-1)!.thinking).toEqual({ type: 'enabled' });
    expect(back()).toEqual(['', '', 'Now.']);
    expect(refused()).toBe(0);
  });

  it('opened again from its record, forked from a turn, a turn undone', async () => {
    const { back, refused } = service({ think: 'A.', runs: 'echo a' }, { runs: 'echo b' }, { text: 'One.' }, { text: 'Two.' }, { text: 'Two, forked.' }, { text: 'Two, anew.' });
    const { session, folder } = start();
    await session.send('One.');
    await session.close();
    const { session: again } = start({ id: session.id }, folder);
    expect(await again.send('Two.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['A.', '', '']);
    const { session: forked } = start({ from: { session: session.id, turn: 1 } }, folder);
    expect(await forked.send('Two, forked.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['A.', '', '']);
    await again.undo(1);
    expect(await again.send('Two, anew.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['A.', '', '']);
    expect(refused()).toBe(0);
  });

  it('its working memory set aside: the handoff, and what stays beside it', async () => {
    const { back, refused } = service({ think: 'A.', runs: 'echo a' }, { runs: 'echo b' }, { text: 'One.' }, { text: 'Handoff: a and b were printed.' }, { runs: 'echo c' }, { text: 'Two.' });
    const { session } = start();
    await session.send('One.');
    expect(await session.compact()).toEqual({ reason: 'done' });
    expect(await session.send('Two.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['']);
    expect(refused()).toBe(0);
  });

  it('it stands in for one of another service, which had begun the turn', async () => {
    const { back, refused } = service({ text: 'It says a.' });
    let asked = 0;
    const other: Model = { ask: async () => ((asked += 1) === 1 ? { said: [{ type: 'think', text: 'Signed.', opaque: 'signature' }], calls: [{ tool: 'shell', args: { command: 'echo a' } }], cost: {}, finish: 'calls' } : { failure: 'unavailable', kind: 'key', message: '401 · invalid key' }) };
    const { session } = start({ model: other, modelName: 'theirs (large)', standIn: () => ({ model: at('deepseek-flash'), label: 'one (deepseek-flash)' }) });
    expect(await session.send('Go.')).toEqual({ reason: 'done' });
    expect(back()).toEqual(['']);
    expect(refused()).toBe(0);
  });

  it('a turn that was refused for it is asked again, and thinks as hard as before', async () => {
    const { sent, back, refuse } = service({ think: 'A.', runs: 'echo a' }, { runs: 'echo b' }, { text: 'Done.' });
    const { session } = start();
    let answered = 0;
    session.on((event) => void (event.kind === 'fact' && event.line.kind === 'model' && (answered += 1) === 2 && refuse(true)));
    expect(await session.send('Go.')).toMatchObject({ reason: 'failed', failure: 'request' });
    refuse(false);
    expect(await session.again()).toEqual({ reason: 'done' });
    // Every way was refused: what stands in the empty one is the last of them.
    expect(back()).toEqual(['A.', ' ']);
    expect(sent.at(-1)).toMatchObject({ thinking: { type: 'enabled' }, reasoning_effort: 'max' });
  });
});
