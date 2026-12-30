/**
 * A session's thinking over the three interfaces a service of one's own is set up with, from the stream through the
 * record to the next request. The service keeps the strictest rule there is for each: over chat completions, no answer
 * comes back without the field of its thinking; over messages, a block is signed for everything that stood before it;
 * over responses, what is sealed opens only for the model that sealed it.
 */

import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { openHome } from '@sccode/home/store';
import type { Model } from '@sccode/kernel';
import { connect, forgetAnswered, type Connection } from '@sccode/model';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { APP_SEED, openSession, type Session, type SessionSetup } from './session.ts';
import { openSide } from './side.ts';
import { LONG_MS, posixShell } from './testing.ts';

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const one of undo.splice(0).toReversed()) await one();
  vi.unstubAllGlobals();
  forgetAnswered();
});
const notShutIn = { kind: 'none', working: false, why: 'test', wrap: (argv: readonly string[]) => [...argv] } as const;

type Json = Record<string, unknown>;
interface Said {
  readonly think?: string;
  readonly text?: string;
  /** Commands it runs in one step. */
  readonly runs?: readonly string[];
  readonly member?: string;
  /** What the question took, in tokens. */
  readonly used?: number;
  /** The answer goes no further than its thinking. */
  readonly hangs?: true;
}
interface Refusal {
  readonly why: string;
  readonly message: string;
}
interface Interface {
  readonly protocol: Connection['protocol'];
  readonly at: string;
  readonly models: readonly [string, string];
  readonly events: (said: Said, body: Json) => Json[];
  readonly refuses: (body: Json) => Refusal | undefined;
  /** The thinking in a request, answer by answer; undefined: none is said of it. */
  readonly back: (body: Json) => (string | undefined)[];
}

/** Without the marks for the cache, which stand elsewhere in every request. */
const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value ?? null, (key, one: unknown) => (key === 'cache_control' ? undefined : one))).digest('hex').slice(0, 12);
const callsOf = ({ runs = [], member }: Said): { readonly name: string; readonly args: string }[] => [...runs.map((command) => ({ name: 'shell', args: JSON.stringify({ command }) })), ...(member === undefined ? [] : [{ name: 'member', args: JSON.stringify({ task: member }) }])];
const answersOf = (body: Json): Json[] => (body['messages'] as Json[]).filter(({ role }) => role === 'assistant');
const blocksOf = ({ content }: Json): Json[] => (typeof content === 'string' ? [{ type: 'text', text: content }] : (content as Json[]));

const CHAT: Interface = {
  protocol: 'openai',
  at: 'https://api.deepseek.com',
  models: ['deepseek-flash', 'deepseek-v4-pro'],
  events: (said, body) => {
    const calls = callsOf(said);
    const deltas: Json[] = [...(said.think === undefined ? [] : [{ reasoning_content: said.think }]), ...(said.text === undefined ? [] : [{ content: said.text }]), ...calls.map(({ name, args }, index) => ({ tool_calls: [{ index, id: `t${String(index)}`, type: 'function', function: { name, arguments: args } }] }))];
    const chunk = (delta: Json, finish: string | null = null): Json => ({ id: 'r', model: body['model'], choices: [{ index: 0, delta, finish_reason: finish }] });
    return [...deltas.map((delta) => chunk(delta)), ...(said.hangs ? [] : [{ ...chunk({}, calls.length > 0 ? 'tool_calls' : 'stop'), usage: { prompt_tokens: said.used ?? 10, completion_tokens: 1 } }])];
  },
  refuses: (body) => ((body['thinking'] as Json | undefined)?.['type'] !== 'disabled' && answersOf(body).some((message) => message['reasoning_content'] === undefined) ? { why: 'missing', message: 'The `reasoning_content` in the thinking mode must be passed back to the API.' } : undefined),
  back: (body) => answersOf(body).map((message) => message['reasoning_content'] as string | undefined),
};

const MESSAGES: Interface = {
  protocol: 'anthropic',
  at: 'https://api.anthropic.com',
  models: ['claude-opus-5-6', 'claude-sonnet-5-6'],
  events: (said, body) => {
    const calls = callsOf(said);
    const blocks: Json[][] = [
      ...(said.think === undefined ? [] : [[{ type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: said.think }, ...(said.hangs ? [] : [{ type: 'signature_delta', signature: `${String(body['model'])}|${headOf(body)}|${read(body).before}|${read(body).last}` }])]]),
      ...(said.text === undefined ? [] : [[{ type: 'text', text: '' }, { type: 'text_delta', text: said.text }]]),
      ...calls.map(({ name, args }, index) => [{ type: 'tool_use', id: `t${String(index)}`, name, input: {} }, { type: 'input_json_delta', partial_json: args }]),
    ];
    return [
      { type: 'message_start', message: { id: 'r', model: body['model'], usage: { input_tokens: said.used ?? 10, output_tokens: 1 } } },
      ...blocks.flatMap(([start, ...deltas], index) => [{ type: 'content_block_start', index, content_block: start }, ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })), ...(said.hangs ? [] : [{ type: 'content_block_stop', index }])]),
      ...(said.hangs ? [] : [{ type: 'message_delta', delta: { stop_reason: calls.length > 0 ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 5 } }, { type: 'message_stop' }]),
    ];
  },
  refuses: (body) => {
    const { bad } = read(body);
    return bad === undefined ? undefined : { why: bad.why, message: `${bad.path}: Invalid \`signature\` in \`thinking\` block. ${bad.why === 'another model' ? '' : 'The block is bound to a different conversation. '}Remove the block, or set \`thinking.block_binding.prefix_mismatch_behavior\` to "drop_block".` };
  },
  back: (body) => answersOf(body).map((message) => blocksOf(message).filter(({ type }) => type === 'thinking').map(({ thinking }) => thinking as string)[0]),
};
const headOf = (body: Json): string => digest([body['system'], body['tools']]);
/** Every block held against what it was signed for: what stands before it, and the thinking before it. */
function read(body: Json): { readonly before: string; readonly last: string; readonly bad?: { readonly path: string; readonly why: string } } {
  const seen: unknown[] = [];
  let last = '';
  for (const [m, message] of (body['messages'] as Json[]).entries())
    for (const [c, block] of blocksOf(message).entries()) {
      if (block['type'] !== 'thinking') {
        seen.push([message['role'], block]);
        continue;
      }
      const [model, head, before, previous] = String(block['signature']).split('|');
      const why = model !== body['model'] ? 'another model' : head !== headOf(body) ? 'the head' : before !== digest(seen) ? 'the messages' : previous !== last ? 'the thinking before' : undefined;
      if (why !== undefined) return { before: digest(seen), last, bad: { path: `messages.${String(m)}.content.${String(c)}`, why } };
      last = digest(block['signature']);
    }
  return { before: digest(seen), last };
}

const RESPONSES: Interface = {
  protocol: 'openai_responses',
  at: 'https://api.openai.com/v1',
  models: ['gpt-6.2', 'gpt-6.2-mini'],
  events: (said, body) => {
    const calls = callsOf(said);
    return [
      ...(said.think === undefined ? [] : [{ type: 'response.reasoning_summary_text.delta', item_id: 'rs_1', delta: said.think }, ...(said.hangs ? [] : [{ type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: said.think }], encrypted_content: `${String(body['model'])}|${said.think}` } }])]),
      ...(said.text === undefined ? [] : [{ type: 'response.output_text.delta', delta: said.text }]),
      ...calls.map(({ name, args }, index) => ({ type: 'response.output_item.added', output_index: index + 1, item: { type: 'function_call', id: `fc_${String(index)}`, call_id: `t${String(index)}`, name, arguments: args } })),
      ...(said.hangs ? [] : [{ type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage: { input_tokens: said.used ?? 10, output_tokens: 1 } } }]),
    ];
  },
  refuses: (body) => {
    const items = body['input'] as Json[];
    if (items.some((item) => 'id' in item)) return { why: 'an id', message: "Item with id 'rs_1' not found. Items are not persisted when `store` is set to false." };
    if (items.some((item, at) => item['type'] === 'reasoning' && !['function_call', 'reasoning'].includes(String(items[at + 1]?.['type'])) && items[at + 1]?.['role'] !== 'assistant')) return { why: 'alone', message: "Item 'rs_1' of type 'reasoning' was provided without its required following item." };
    return items.some((item) => item['type'] === 'reasoning' && !String(item['encrypted_content']).startsWith(`${String(body['model'])}|`)) ? { why: 'another model', message: 'The encrypted content for item rs_1 could not be verified.' } : undefined;
  },
  back: (body) => {
    const out: (string | undefined)[] = [];
    let thought: string | undefined;
    let calling = false;
    for (const item of body['input'] as Json[]) {
      if (item['type'] === 'reasoning') thought = (item['summary'] as { text: string }[])[0]?.text;
      else if (item['type'] === 'function_call' && !calling) [calling] = [true, out.push(thought), (thought = undefined)];
      else if (item['role'] === 'assistant') [out.push(thought), (thought = undefined)];
      if (item['type'] !== 'function_call') calling = false;
    }
    return out;
  },
};

/** Answers from a script, in order; a member's questions from one of their own. */
function service(its: Interface, script: Said[], members: Said[] = []) {
  const sent: Json[] = [];
  const refused: string[] = [];
  let hanging = (): void => {};
  const hung = new Promise<void>((done) => (hanging = done));
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const request = new Request(...args);
    const body = (await request.json()) as Json;
    sent.push(body);
    const no = its.refuses(body);
    if (no !== undefined) {
      refused.push(no.why);
      return new Response(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: no.message } }), { status: 400, headers: { 'content-type': 'application/json' } });
    }
    const said = (JSON.stringify(body).includes('<lead>') ? members : script).shift() ?? { text: 'The script ran out.' };
    const text = its.events(said, body).map((event) => `event: ${String(event['type'] ?? 'chunk')}\ndata: ${JSON.stringify(event)}\n\n`).join('');
    const stream = new ReadableStream<Uint8Array>({
      start(out) {
        out.enqueue(new TextEncoder().encode(text + (its === CHAT && !said.hangs ? 'data: [DONE]\n\n' : '')));
        if (!said.hangs) return out.close();
        (args[1]?.signal ?? request.signal).addEventListener('abort', () => out.error(new DOMException('The operation was aborted.', 'AbortError')));
        hanging();
      },
    });
    return new Response(stream, { headers: { 'content-type': 'text/event-stream' } });
  });
  return { sent, refused, hung, back: (at = -1) => its.back(sent.at(at)!) };
}

const EFFORTS = { efforts: ['low', 'high', 'max'], toggle: true } as const;
const at = (its: Interface, more: Partial<Connection> = {}): Model => connect({ protocol: its.protocol, baseUrl: its.at, model: its.models[0], key: 'k', thinking: 'high', ways: EFFORTS, ...more }, { retries: 0, sleep: async () => undefined }).model;
const nameOf = (model: string): string => `one (${model})`;
const root = (): string => {
  const made = mkdtempSync(join(tmpdir(), 'sccode-thinking-'));
  undo.push(() => rmSync(made, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }));
  mkdirSync(join(made, 'project'));
  return made;
};
function start(its: Interface, more: Partial<SessionSetup> = {}, folder = root()): { readonly session: Session; readonly folder: string } {
  const session = openSession({ home: openHome(join(folder, '.sccode'), APP_SEED), project: join(folder, 'project'), model: at(its), modelName: nameOf(its.models[0]), window: 200_000, mode: 'trust', confinement: notShutIn, snapshots: false, shell: posixShell, env: process.env, timeZone: 'UTC', app: 'test', ...more });
  undo.push(() => session.close());
  return { session, folder };
}
const DONE = { reason: 'done' };

describe.each([['chat completions', CHAT], ['messages', MESSAGES], ['responses', RESPONSES]] as const)('%s', (_name, its) => {
  /** What stands where there was no thinking, or none that goes on: over chat the empty field, over the others nothing. */
  const none = its === CHAT ? '' : undefined;

  it('with calls, several in a step, without thinking, in words: each answer with its own', async () => {
    const { back, refused } = service(its, [{ think: 'A.', runs: ['echo a', 'exit 3'] }, { runs: ['echo b'] }, { think: 'C.', text: 'One.' }, { text: 'Two.' }, { think: 'E.', text: 'Three.' }, { text: 'Four.' }]);
    const { session } = start(its);
    for (const words of ['One.', 'Two.', 'Three.', 'Four.']) expect(await session.send(words)).toEqual(DONE);
    expect(back()).toEqual(['A.', none, 'C.', none, 'E.']);
    expect(refused).toEqual([]);
  });

  it('thinking turned off in the middle, and on again', async () => {
    const { sent, back, refused } = service(its, [{ think: 'A.', runs: ['echo a'] }, { text: 'One.' }, { runs: ['echo b'] }, { text: 'Two.' }, { think: 'C.', runs: ['echo c'] }, { text: 'Three.' }]);
    const { session } = start(its);
    expect(await session.send('One.')).toEqual(DONE);
    session.setModel(at(its, { thinking: 'off' }), `${nameOf(its.models[0])} thinking=off`);
    expect(await session.send('Two.')).toEqual(DONE);
    expect(JSON.stringify(sent.at(-1))).toMatch(/"(?:type":"disabled|effort":"none)"/);
    session.setModel(at(its), `${nameOf(its.models[0])} thinking=high`);
    expect(await session.send('Three.')).toEqual(DONE);
    expect(back()).toEqual(['A.', none, none, none, 'C.']);
    expect(refused).toEqual([]);
  });

  it('another model in the middle, and the first again: neither is given what the other signed', async () => {
    const { back, refused } = service(its, [{ think: 'A.', runs: ['echo a'] }, { text: 'One.' }, { think: 'B.', runs: ['echo b'] }, { text: 'Two.' }, { think: 'C.', runs: ['echo c'] }, { text: 'Three.' }]);
    const { session } = start(its);
    expect(await session.send('One.')).toEqual(DONE);
    session.setModel(at(its, { model: its.models[1] }), nameOf(its.models[1]));
    expect(await session.send('Two.')).toEqual(DONE);
    expect(back()).toEqual([none, none, 'B.']);
    session.setModel(at(its), nameOf(its.models[0]));
    expect(await session.send('Three.')).toEqual(DONE);
    expect(back()).toEqual(['A.', none, none, none, 'C.']);
    expect(refused).toEqual([]);
  });

  it('stopped halfway through its thinking, in the first step and after a call: the next question is taken', async () => {
    const { back, refused, hung } = service(its, [{ think: 'A.', runs: ['echo a'] }, { think: 'Half', hangs: true }, { text: 'Two.' }, { text: 'Three.' }]);
    const { session } = start(its);
    const first = session.send('One.');
    await hung;
    // What was streamed has to be read before the stop.
    await expect.poll(() => session.lines().some((line) => line.kind === 'result'), { timeout: LONG_MS }).toBe(true);
    session.stop();
    expect(await first).toEqual({ reason: 'stopped' });
    expect(await session.send('Two.')).toEqual(DONE);
    expect(await session.send('Three.')).toEqual(DONE);
    expect(back()).toEqual(['A.', none]);
    expect(refused).toEqual([]);
  });

  it('a handoff, with the last steps kept as they were: the turn goes on, and thinks as deeply', async () => {
    const { sent, back, refused } = service(its, [{ think: 'A.', runs: ['echo a'] }, { think: 'B.', runs: ['echo b'] }, { think: 'C.', runs: ['echo c'], used: 190_000 }, { text: 'Handoff: a, b and c were printed.' }, { think: 'D.', runs: ['echo d'] }, { text: 'One.' }, { text: 'Two.' }]);
    const { session } = start(its);
    expect(await session.send('One.')).toEqual(DONE);
    expect(await session.send('Two.')).toEqual(DONE);
    expect(session.lines().some((line) => line.kind === 'forgot')).toBe(true);
    // Signed for what stood before it, a block kept does not hold behind the handoff: refused once, and left out.
    expect(back()).toEqual(its === MESSAGES ? [none, none, none, 'D.', none] : ['A.', 'B.', 'C.', 'D.', none]);
    expect(refused).toEqual(its === MESSAGES ? ['the messages'] : []);
    expect(new Set(sent.map((body) => JSON.stringify([body['thinking'], body['output_config'], body['reasoning'], body['reasoning_effort']]))).size).toBe(1);
  });

  it('a turn undone, forked from, opened again; and opened again with other instructions', async () => {
    const { back, refused } = service(its, [{ think: 'A.', runs: ['echo a'] }, { think: 'B.', text: 'One.' }, { think: 'Gone.', text: 'Two.' }, { think: 'C.', text: 'Two.' }, { think: 'F.', text: 'Forked.' }, { think: 'D.', text: 'Three.' }, { think: 'E.', text: 'Four.' }, { text: 'Five.' }, { text: 'Six.' }]);
    const { session, folder } = start(its);
    expect(await session.send('One.')).toEqual(DONE);
    expect(await session.send('Two.')).toEqual(DONE);
    await session.undo(1);
    expect(await session.send('Two, anew.')).toEqual(DONE);
    expect(back()).toEqual(['A.', 'B.']);
    const { session: forked } = start(its, { from: { session: session.id, turn: 1 } }, folder);
    expect(await forked.send('Forked.')).toEqual(DONE);
    expect(back()).toEqual(['A.', 'B.']);
    await session.close();
    const { session: again } = start(its, { id: session.id }, folder);
    expect(await again.send('Three.')).toEqual(DONE);
    expect(back()).toEqual(['A.', 'B.', 'C.']);
    expect(refused).toEqual([]);
    await again.close();
    writeFileSync(join(folder, 'project', 'AGENTS.md'), 'Answer in one word.');
    const { session: other } = start(its, { id: session.id }, folder);
    expect(await other.send('Four.')).toEqual(DONE);
    expect(await other.send('Five.')).toEqual(DONE);
    // They are told after the conversation: it begins as it did, and what was signed for that beginning holds.
    expect(back()).toEqual(['A.', 'B.', 'C.', 'D.', 'E.']);
    expect(refused).toEqual([]);
    await other.close();
    // Begun by a version that told another floor: it begins anew, and what was signed for the one before is refused once.
    writeFileSync(other.folder.records, readFileSync(other.folder.records, 'utf8').replace('"system":"You are sccode', '"system":"You were sccode'));
    rmSync(other.folder.lock, { force: true });
    const { session: newer } = start(its, { id: session.id }, folder);
    expect(await newer.send('Six.')).toEqual(DONE);
    expect(back()).toEqual(its === MESSAGES ? [none, none, none, none, none, none] : ['A.', 'B.', 'C.', 'D.', 'E.', none]);
    expect(refused).toHaveLength(its === MESSAGES ? 1 : 0);
  });

  it('a side question goes on from the same thinking; a member has its own', async () => {
    const { sent, back, refused } = service(its, [{ think: 'A.', runs: ['echo a'] }, { think: 'B.', text: 'One.' }, { think: 'S.', runs: ['echo s'] }, { text: 'Aside.' }, { think: 'C.', member: 'Count.' }, { text: 'Two.' }], [{ think: 'M.', runs: ['echo m'] }, { think: 'N.', runs: ['echo n'] }, { text: 'Three.' }]);
    const { session } = start(its);
    expect(await session.send('One.')).toEqual(DONE);
    const side = openSide(session.aside(), () => {});
    expect(await side.ask('And?')).toEqual(DONE);
    expect(back()).toEqual(['A.', 'B.', 'S.']);
    expect(await session.send('Two.')).toEqual(DONE);
    expect(back()).toEqual(['A.', 'B.', 'C.']);
    expect(its.back(sent.findLast((body) => JSON.stringify(body).includes('<lead>'))!)).toEqual(['M.', 'N.']);
    expect(refused).toEqual([]);
  });
});
