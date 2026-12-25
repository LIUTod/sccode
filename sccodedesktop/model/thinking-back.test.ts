/** What goes back of the thinking of earlier answers, in the body of the request, to each kind of service; and a service that wants it otherwise. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Message as Said, Part } from '@sccode/home/format';

import { connect, forgetAnswered, type Connection } from './connect.ts';
import { saidOfThinking } from './thinking-back.ts';

const source = { session: 's', line: 0 };
const person = (text: string): Said => ({ role: 'user', who: 'person', parts: [{ type: 'text', text }], source });
const answer = (n: number, parts: readonly Part[], runs = false): Said[] => [
  { role: 'assistant', parts, calls: runs ? [{ id: `c1.${String(n)}`, tool: 'read', args: {} }] : [], source },
  ...(runs ? [{ role: 'tool', call: `c1.${String(n)}`, ok: true, parts: [{ type: 'text', text: 'x' }], source } as Said] : []),
];
const thought = (text: string, field?: string): Part => ({ type: 'think', text, ...(field === undefined ? {} : { field }) });
const text = (words: string): Part => ({ type: 'text', text: words });
/** A call with its thinking, one without, one whose thinking was empty; then words with theirs, and words without. */
const conversation = [person('Look.'), ...answer(1, [thought('Hm.'), text('Looking.')], true), ...answer(2, [], true), ...answer(3, [thought(''), text('And here.')], true), ...answer(4, [thought('Well.'), text('Found.')]), person('And?'), ...answer(5, [text('That is all.')]), person('Go on.')];

type Body = { readonly messages: readonly Record<string, unknown>[] } & Record<string, unknown>;
const refusal = (message: string) => (): Response => new Response(JSON.stringify({ error: { message, type: 'invalid_request_error' } }), { status: 400, headers: { 'content-type': 'application/json' } });
/** `refuses`: the words it refuses a request with, if it does. */
function service(refuses: (body: Body) => string | undefined = () => undefined): Body[] {
  const sent: Body[] = [];
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const request = new Request(...args);
    const body = (await request.json()) as Body;
    sent.push(body);
    const no = refuses(body);
    if (no !== undefined) return refusal(no)();
    const chat = [{ id: 'r', choices: [{ index: 0, delta: { content: 'ok' }, finish_reason: 'stop' }] }].map((event) => `data: ${JSON.stringify(event)}\n\n`);
    const messages = [
      { type: 'message_start', message: { id: 'r', model: 'm', usage: { input_tokens: 1, output_tokens: 1 } } },
      { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } },
      { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
      { type: 'content_block_stop', index: 0 },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 1 } },
      { type: 'message_stop' },
    ].map((event) => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
    return new Response((request.url.endsWith('/messages') ? messages : [...chat, 'data: [DONE]\n\n']).join(''), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  return sent;
}
afterEach(() => {
  vi.unstubAllGlobals();
  forgetAnswered();
});

const chat = (baseUrl: string, model: string, more: Partial<Connection> = {}): Connection => ({ protocol: 'openai', baseUrl, model, key: 'k', ...more });
const ask = (connection: Connection, messages: readonly Said[] = conversation) => connect(connection, { retries: 0, sleep: async () => undefined }).model.ask({ system: 'S', tools: [], messages: [...messages] }, new AbortController().signal, () => {});
const answers = (body: Body): Record<string, unknown>[] => body.messages.filter(({ role }) => role === 'assistant');
const thinking = (body: Body, field = 'reasoning_content'): unknown[] => answers(body).map((message) => (field in message ? message[field] : undefined));

describe('chat: what goes back in each answer', () => {
  it.each([
    ['https://api.deepseek.com', 'deepseek-flash'],
    ['https://api.deepseek.com/v1', 'deepseek-v4-pro'],
    ['https://openrouter.ai/api/v1', 'deepseek/deepseek-v4-flash'],
    ['https://api.moonshot.cn/v1', 'kimi-k3'],
    ['https://api.kimi.com/coding/v1', 'k3.1-pro'],
    ['https://api.kimi.ai/coding/v1', 'k3.1-pro'],
    ['https://api.xiaomimimo.com/v1', 'mimo-v2.5-pro'],
    ['https://token-plan-cn.xiaomimimo.com/v1', 'mimo-v2.5-pro'],
    ['https://gateway.example/v1', 'Kimi-K3'],
  ])('%s %s: that of every answer, of earlier turns and with words alone too, and an empty one where there is none', async (at, model) => {
    const sent = service();
    expect(await ask(chat(at, model))).toMatchObject({ finish: 'end' });
    expect(thinking(sent[0]!)).toEqual(['Hm.', '', '', 'Well.', '']);
    // Beside it, everything as it was.
    expect(answers(sent[0]!)[1]).toEqual({ role: 'assistant', reasoning_content: '', tool_calls: [{ type: 'function', id: 'c1_2', function: { name: 'read', arguments: '{}' } }] });
  });

  it.each([
    ['https://open.bigmodel.cn/api/paas/v4', 'glm-5.4'],
    ['https://api.z.ai/api/paas/v4', 'glm-5.4'],
    ['https://ark.cn-beijing.volces.com/api/v3', 'doubao-seed-2.0'],
    ['https://api.minimax.io/v1', 'MiniMax-M4'],
  ])('%s %s: its thinking, of every answer, and nothing where there is none', async (at, model) => {
    const sent = service();
    await ask(chat(at, model));
    expect(thinking(sent[0]!)).toEqual(['Hm.', undefined, undefined, 'Well.', undefined]);
  });

  it.each([
    ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'qwen3.8-max'],
    ['https://api.openai.com/v1', 'gpt-6'],
    ['https://api.groq.com/openai/v1', 'moonshotai/kimi-k3'],
    ['https://api.x.ai/v1', 'grok-5'],
    ['http://localhost:1234/v1', 'local-1'],
  ])('%s %s: of the answers with calls alone', async (at, model) => {
    const sent = service();
    await ask(chat(at, model));
    expect(thinking(sent[0]!)).toEqual(['Hm.', undefined, undefined, undefined, undefined]);
  });

  it.each(['claude-opus-5-6', 'anthropic/claude-sonnet-5-6'])('%s behind a gateway: none, which it takes signed or not at all', async (model) => {
    const sent = service();
    await ask(chat('https://gateway.example/v1', model));
    expect(thinking(sent[0]!)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(JSON.stringify(sent[0])).not.toMatch(/Hm\.|Well\./);
    expect(answers(sent[0]!).map((message) => message['content'])).toEqual(['Looking.', undefined, 'And here.', 'Found.', 'That is all.']);
  });

  it('an empty one goes in the field the rest of the thinking came in', async () => {
    const sent = service();
    await ask(chat('https://openrouter.ai/api/v1', 'deepseek/deepseek-v4-flash'), [person('Look.'), ...answer(1, [], true), ...answer(2, [thought('Hm.', 'reasoning')], true)]);
    expect(thinking(sent[0]!, 'reasoning')).toEqual(['', 'Hm.']);
    expect(thinking(sent[0]!)).toEqual([undefined, undefined]);
  });
});

describe('messages: a block of thinking before the calls', () => {
  const blocks = (body: Body): unknown[] => answers(body).map((message) => (message['content'] as { type: string; thinking?: string; signature?: string }[]).filter(({ type }) => type === 'thinking').map(({ thinking, signature }) => [thinking, ...(signature === undefined ? [] : [signature])]));
  const signed: Said[] = [person('Look.'), ...answer(1, [{ type: 'think', text: 'Hm.', opaque: 'sig' }], true), ...answer(2, [], true), ...answer(3, [thought('Cut off'), text('I will')]), person('Go on.')];

  it.each([['https://api.deepseek.com/anthropic', 'deepseek-flash'], ['https://api.moonshot.cn/anthropic', 'kimi-k3']])('%s: an empty one where there is none', async (baseUrl, model) => {
    const sent = service();
    expect(await ask({ protocol: 'anthropic', baseUrl, model, key: 'k' }, signed)).toMatchObject({ finish: 'end' });
    expect(blocks(sent[0]!)).toEqual([[['Hm.', 'sig']], [['']], [['Cut off']]]);
  });

  it.each([['https://api.anthropic.com', 'claude-opus-5-6'], ['https://gateway.example', 'claude-opus-5-6'], ['https://gateway.example', 'some-model']])('%s %s: none is made up, which a service that signs refuses', async (baseUrl, model) => {
    const sent = service();
    await ask({ protocol: 'anthropic', baseUrl, model, key: 'k' }, signed);
    expect(blocks(sent[0]!)).toEqual([[['Hm.', 'sig']], [], []]);
  });
});

/** Two questions, the second with the answer to the first and what its call gave; `streams`: that answer, as the service sends it. */
async function twice(connection: Connection, streams: readonly unknown[], end = ''): Promise<{ readonly answer: Extract<Said, { role: 'assistant' }>; readonly sent: Body[] }> {
  const sent: Body[] = [];
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    sent.push((await new Request(...args).json()) as Body);
    return new Response(`${streams.map((event) => `data: ${JSON.stringify(event)}\n\n`).join('')}${end}`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
  });
  const first = await ask(connection, [person('Look.')]);
  if ('failure' in first) throw new Error(JSON.stringify(first));
  // As the record keeps it: JSON, and nothing the format does not have.
  const answer = JSON.parse(JSON.stringify({ role: 'assistant', parts: first.said, calls: first.calls.map(({ tool, args }, at) => ({ id: `c1.${String(at + 1)}`, tool, args })), source })) as Extract<Said, { role: 'assistant' }>;
  await ask(connection, [person('Look.'), answer, ...answer.calls.map(({ id }): Said => ({ role: 'tool', call: id, ok: true, parts: [text('x')], source }))]);
  return { answer, sent };
}

describe('chat: a call its service signed goes back with the signature', () => {
  const piece = (delta: object, finish: string | null = null) => ({ id: 'r', choices: [{ index: 0, delta, finish_reason: finish }] });
  const call = (index: number, name: string, more: object = {}) => ({ index, id: `call-${String(index)}`, type: 'function', function: { name, arguments: '{"a":1}' }, ...more });
  const signed = { extra_content: { google: { thought_signature: 'sig A' } } };
  const google = chat('https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-3.1-pro-preview');
  const extras = (body: Body): unknown[] => answers(body).flatMap((message) => (message['tool_calls'] as { extra_content?: unknown }[]).map((one) => one.extra_content));

  it.each([
    ['one', [piece({ tool_calls: [call(0, 'read', signed)] })]],
    ['two at once, the first signed', [piece({ tool_calls: [call(0, 'read', signed), call(1, 'list')] })]],
    ['after thinking in words', [piece({ reasoning_content: 'Hm.' }), piece({ tool_calls: [call(0, 'read', signed)] })]],
    ['the signature in a piece of its own', [piece({ tool_calls: [call(0, 'read')] }), piece({ tool_calls: [{ index: 0, ...signed }] })]],
  ])('%s', async (_, pieces) => {
    const { answer, sent } = await twice(google, [...pieces, piece({}, 'tool_calls')], 'data: [DONE]\n\n');
    expect(answer.calls.every(({ args }) => JSON.stringify(args) === '{"a":1}')).toBe(true);
    expect(extras(sent[1]!)).toEqual([signed.extra_content, ...answer.calls.slice(1).map(() => undefined)]);
    // Only what the record has had a place for: an older version reads it.
    for (const part of answer.parts) expect(['type', 'text', 'opaque', 'field']).toEqual(expect.arrayContaining(Object.keys(part)));
  });

  it('one it never signed (another model\u2019s) goes with the word its maker has for that; to other services nothing is added', async () => {
    const sent = service();
    await ask(google, [person('Look.'), ...answer(1, [], true)]);
    await ask(chat('https://gateway.example/v1', 'gemini-3.1-pro-preview'), [person('Look.'), ...answer(1, [], true)]);
    await ask(chat('https://generativelanguage.googleapis.com/v1beta/openai', 'gemini-2.5-pro'), [person('Look.'), ...answer(1, [], true)]);
    expect(sent.map(extras)).toEqual([[{ google: { thought_signature: 'skip_thought_signature_validator' } }], [undefined], [undefined]]);
  });

  it('stays when the thinking beside it is refused as a field not known there', async () => {
    const sent = service((body) => (answers(body).some((message) => 'reasoning_content' in message) ? 'Unknown name "reasoning_content" at \'messages[1]\': Cannot find field.' : undefined));
    expect(await ask(google, [person('Look.'), ...answer(1, [{ type: 'think', text: 'Hm.', opaque: 'sig A' }], true)])).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => [thinking(body)[0], extras(body)[0]])).toEqual([['Hm.', signed.extra_content], [undefined, signed.extra_content]]);
  });
});

describe('responses: thinking given itself, not a summary of it', () => {
  const at = { protocol: 'openai_responses', key: 'k' } as const;
  const reasoning = { type: 'reasoning', id: 'rs', summary: [], content: [{ type: 'reasoning_text', text: 'Hm. So.' }] };
  const run = { type: 'function_call', id: 'fc', call_id: 'x', name: 'read', arguments: '{}' };
  const events = [
    { type: 'response.created', response: { id: 'r' } },
    { type: 'response.output_item.added', output_index: 0, item: { type: 'reasoning', id: 'rs', summary: [], content: [] } },
    { type: 'response.reasoning_text.delta', item_id: 'rs', output_index: 0, content_index: 0, delta: 'Hm.' },
    { type: 'response.reasoning_text.delta', item_id: 'rs', output_index: 0, content_index: 0, delta: ' So.' },
    { type: 'response.reasoning_text.done', item_id: 'rs', output_index: 0, content_index: 0, text: 'Hm. So.' },
    { type: 'response.output_item.done', output_index: 0, item: reasoning },
    { type: 'response.output_item.added', output_index: 1, item: { ...run, arguments: '' } },
    { type: 'response.function_call_arguments.delta', item_id: 'fc', output_index: 1, delta: '{}' },
    { type: 'response.output_item.done', output_index: 1, item: run },
    { type: 'response.completed', response: { id: 'r', status: 'completed', output: [reasoning, run], usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } } },
  ];
  const given = (body: Body): unknown[] => (body as unknown as { input: { type: string }[] }).input.filter(({ type }) => type === 'reasoning');

  it('is there as it comes, once, and goes back as what it was', async () => {
    const { answer, sent } = await twice({ ...at, baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' }, events);
    expect(answer.parts).toEqual([{ type: 'think', text: 'Hm. So.', field: 'reasoning_text' }]);
    expect(given(sent[1]!)).toEqual([{ type: 'reasoning', summary: [], content: [{ type: 'reasoning_text', text: 'Hm. So.' }] }]);
  });

  it('that of answers with words alone too, where every answer\u2019s is wanted; elsewhere of steps, and a summary as a summary', async () => {
    const messages = [person('Look.'), ...answer(1, [thought('Hm.', 'reasoning_text'), text('Found.')]), person('And?'), ...answer(2, [{ type: 'think', text: 'Sum.', opaque: 'sig' }], true)];
    const sent = service();
    for (const [baseUrl, model] of [['https://api.deepseek.com', 'deepseek-flash'], ['https://gateway.example/v1', 'some-model']] as const) await ask({ ...at, baseUrl, model }, messages).catch(() => undefined);
    const summary = { type: 'reasoning', summary: [{ type: 'summary_text', text: 'Sum.' }], encrypted_content: 'sig' };
    expect(sent.map(given)).toEqual([[{ type: 'reasoning', summary: [], content: [{ type: 'reasoning_text', text: 'Hm.' }] }, summary], [summary]]);
  });
});

const PASSED_BACK = 'The `reasoning_content` in the thinking mode must be passed back to the API.';
const lacking = (body: Body): boolean => answers(body).some((message) => message['reasoning_content'] === undefined);
const empty = (body: Body): boolean => answers(body).some((message) => (message['reasoning_content'] ?? '') === '');

describe('a service that wants it otherwise', () => {
  const ways = { toggle: true, efforts: ['low', 'high', 'max'] } as const;

  it('under a name nothing is known of: asked again at once with an empty one, and so from then on; how hard it thinks stays', async () => {
    const sent = service((body) => (lacking(body) ? PASSED_BACK : undefined));
    const connection = chat('https://gateway.example/v1', 'fast', { ways, thinking: 'max' });
    expect(await ask(connection)).toMatchObject({ finish: 'end', cost: { before: { tries: 1, why: 'request' } } });
    expect(await ask(connection)).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => [body['reasoning_effort'], lacking(body)])).toEqual([['max', true], ['max', false], ['max', false]]);
  });

  it('empty is not enough: a space stands in it, and so from then on', async () => {
    const sent = service((body) => (empty(body) ? PASSED_BACK : undefined));
    const connection = chat('https://api.deepseek.com', 'deepseek-flash', { ways, thinking: 'max' });
    expect(await ask(connection)).toMatchObject({ finish: 'end' });
    expect(await ask(connection)).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => thinking(body)[1])).toEqual(['', ' ', ' ']);
    expect(sent.every((body) => body['reasoning_effort'] === 'max')).toBe(true);
  });

  it('neither will do: this question is asked without thinking, the next with it again', async () => {
    const sent = service((body) => ((body['thinking'] as { type?: string } | undefined)?.type !== 'disabled' && answers(body).some((message) => String(message['reasoning_content'] ?? '').trim() === '') ? PASSED_BACK : undefined));
    const connection = chat('https://api.deepseek.com', 'deepseek-flash', { ways, thinking: 'max' });
    expect(await ask(connection)).toMatchObject({ finish: 'end' });
    expect(await ask(connection, [person('Afresh.')])).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => [body['thinking'], body['reasoning_effort']])).toEqual([[{ type: 'enabled' }, 'max'], [{ type: 'enabled' }, 'max'], [{ type: 'disabled' }, undefined], [{ type: 'enabled' }, 'max']]);
  });

  it('refused whatever is tried, it ends, in the words of the service', async () => {
    const sent = service(() => PASSED_BACK);
    expect(await ask(chat('https://gateway.example/v1', 'fast', { ways, thinking: 'max' }))).toMatchObject({ failure: 'refused', kind: 'request', message: expect.stringContaining('must be passed back') });
    expect(sent).toHaveLength(4);
  });

  it('one without the field gets none, from then on', async () => {
    const sent = service((body) => (answers(body).some((message) => 'reasoning_content' in message) ? "'messages.2' : for 'role:assistant' the following must be satisfied[('messages.2' : property 'reasoning_content' is unsupported)]" : undefined));
    const connection = chat('https://strict.example/v1', 'deepseek-v4-flash', { ways, thinking: 'high' });
    expect(await ask(connection)).toMatchObject({ finish: 'end' });
    expect(await ask(connection)).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => [body['reasoning_effort'], thinking(body).some((one) => one !== undefined)])).toEqual([['high', true], ['high', false], ['high', false]]);
  });

  it('Claude, given the middle of a turn another model began: this question without thinking, the level kept', async () => {
    const sent = service((body) => ((body['thinking'] as { type: string }).type === 'enabled' && answers(body).length > 0 ? 'messages.1.content.0.type: Expected `thinking` or `redacted_thinking`, but found `tool_use`. When `thinking` is enabled, a final `assistant` message must start with a thinking block.' : undefined));
    const connection: Connection = { protocol: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-opus-4-1', key: 'k', thinking: 'high' };
    expect(await ask(connection, [person('Look.'), ...answer(1, [], true)])).toMatchObject({ finish: 'end' });
    expect(await ask(connection, [person('Afresh.')])).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => (body['thinking'] as { type: string }).type)).toEqual(['enabled', 'disabled', 'enabled']);
  });
});

describe('what a refusal is about', () => {
  it.each([
    PASSED_BACK,
    'The `content[].thinking` in the thinking mode must be passed back to the API.',
    'thinking is enabled but reasoning_content is missing in assistant tool call message at index 4',
    'Missing `reasoning_content` field in the assistant message at message index 2.',
  ])('missing: %s', (words) => expect(saidOfThinking(words)).toBe('missing'));
  it.each([
    "property 'reasoning_content' is unsupported",
    'messages.1.assistant.reasoning_content: Extra inputs are not permitted',
    'Unrecognized field: reasoning_details',
    'messages.3.assistant.reasoning: Extra inputs are not permitted',
  ])('unknown: %s', (words) => expect(saidOfThinking(words)).toBe('unknown'));
  it.each([
    'unknown field `reasoning_effort`',
    'Unrecognized request argument supplied: reasoning',
    "Unsupported value: 'max' is not supported with this model. Supported values are: 'low', 'medium', and 'high'. (reasoning_effort)",
    'Reasoning is mandatory for this endpoint and cannot be disabled.',
    'think value "medium" is not supported for this model',
    'thinking.budget_tokens: Field required',
  ])('neither, but how hard it is to think: %s', (words) => expect(saidOfThinking(words)).toBeUndefined());
});
