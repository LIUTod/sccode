/**
 * Thinking over the three interfaces a service of one's own is set up with: chat completions, messages, responses. The
 * same conversation in each, as the request says it; what each service refuses, and what it is asked instead.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Message as Said, Part } from '@sccode/home/format';

import { connect, forgetAnswered, type Connection } from './connect.ts';
import { saidOfThinking } from './thinking-back.ts';

type Protocol = 'openai' | 'anthropic' | 'openai_responses';
type Json = Record<string, unknown>;
type Body = Json & { readonly messages: readonly (Json & { readonly role: string })[]; readonly input: readonly Json[] };

const source = { session: 's', line: 0 };
const person = (text: string): Said => ({ role: 'user', who: 'person', parts: [{ type: 'text', text }], source });
type Call = { readonly args?: unknown; readonly argsText?: string };
const answer = (n: number, parts: readonly Part[], ...calls: readonly Call[]): Said[] => [
  { role: 'assistant', parts, calls: calls.map((call, at) => ({ id: `c${String(n)}.${String(at + 1)}`, tool: 'read', args: undefined, ...call })), source },
  ...calls.map((_call, at): Said => ({ role: 'tool', call: `c${String(n)}.${String(at + 1)}`, ok: true, parts: [{ type: 'text', text: 'x' }], source })),
];
const text = (words: string): Part => ({ type: 'text', text: words });
const thought = (words: string, more: { readonly opaque?: string; readonly field?: string } = {}): Part => ({ type: 'think', text: words, ...more });

const STREAM = { headers: { 'content-type': 'text/event-stream' } };
const events = (list: readonly Json[]): string => list.map((event) => `event: ${String(event['type'] ?? 'chunk')}\ndata: ${JSON.stringify(event)}\n\n`).join('');
const chunk = (delta: Json, finish: string | null = null): Json => ({ id: 'r', choices: [{ index: 0, delta, finish_reason: finish }] });
const block = (index: number, start: Json, ...deltas: readonly Json[]): Json[] => [{ type: 'content_block_start', index, content_block: start }, ...deltas.map((delta) => ({ type: 'content_block_delta', index, delta })), { type: 'content_block_stop', index }];
const whole = (blocks: readonly Json[], stop = 'end_turn'): Json[] => [{ type: 'message_start', message: { id: 'r', model: 'm', usage: { input_tokens: 1, output_tokens: 1 } } }, ...blocks, { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 1 } }, { type: 'message_stop' }];
const done = (...items: readonly Json[]): Json[] => [...items, { type: 'response.completed', response: { id: 'r', status: 'completed', output: [] } }];
const OK: Readonly<Record<Protocol, Json[]>> = {
  openai: [chunk({ content: 'ok' }, 'stop')],
  anthropic: whole(block(0, { type: 'text', text: '' }, { type: 'text_delta', text: 'ok' })),
  openai_responses: done({ type: 'response.output_text.delta', delta: 'ok' }),
};

/** `refuses`: the words it refuses a request with, if it does; `gives`: what it answers with otherwise. */
function service(refuses: (body: Body, headers: Headers) => string | undefined = () => undefined, gives?: readonly Json[]): Body[] {
  const sent: Body[] = [];
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const request = new Request(...args);
    const body = (await request.json()) as Body;
    sent.push(body);
    const no = refuses(body, request.headers);
    if (no !== undefined) return new Response(JSON.stringify({ type: 'error', error: { message: no, type: 'invalid_request_error' } }), { status: 400, headers: { 'content-type': 'application/json' } });
    const kind = request.url.endsWith('/messages') ? 'anthropic' : request.url.endsWith('/responses') ? 'openai_responses' : 'openai';
    return new Response(events(gives ?? OK[kind]) + (kind === 'openai' ? 'data: [DONE]\n\n' : ''), STREAM);
  });
  return sent;
}
afterEach(() => {
  vi.unstubAllGlobals();
  forgetAnswered();
});

const at = (protocol: Protocol, baseUrl: string, model: string, more: Partial<Connection> = {}): Connection => ({ protocol, baseUrl, model, key: 'k', ...more });
const ask = (connection: Connection, messages: readonly Said[]) => connect(connection, { retries: 0, sleep: async () => undefined }).model.ask({ system: 'S', tools: [], messages: [...messages] }, new AbortController().signal, () => {});
/** The answers of a request, as each interface has them, without the marks for the cache. */
const back = (body: Body): unknown => JSON.parse(JSON.stringify(body.messages === undefined ? body.input.filter((item) => item['role'] === 'assistant' || item['type'] === 'reasoning' || item['type'] === 'function_call') : body.messages.filter(({ role }) => role === 'assistant'), (key, value: unknown) => (key === 'cache_control' ? undefined : value)));
/** An answer as the record keeps it: JSON, and nothing the format does not have. */
async function recorded(connection: Connection, gives: readonly Json[]): Promise<Said[]> {
  service(undefined, gives);
  const got = await ask(connection, [person('Look.')]);
  if ('failure' in got) throw new Error(JSON.stringify(got));
  return JSON.parse(JSON.stringify(answer(1, got.said, ...got.calls.map(({ args }) => ({ args }))))) as Said[];
}

const use = (n: number, input: Json = {}, call = 1): Json => ({ type: 'tool_use', id: `c${String(n)}_${String(call)}`, name: 'read', input });
const called = (n: number, args = '{}', call = 1): Json => ({ type: 'function_call', call_id: `c${String(n)}_${String(call)}`, name: 'read', arguments: args });
const words = (said: string): Json => ({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: said, annotations: [] }] });

describe('messages: what goes back in each answer', () => {
  /** With calls and its thinking; with calls and none; words with theirs; words without. */
  const conversation = (signature?: string): Said[] => {
    const signed = signature === undefined ? {} : { opaque: signature };
    return [person('Look.'), ...answer(1, [thought('Hm.', signed)], { args: {} }), ...answer(2, [], { args: {} }), ...answer(3, [thought('Well.', signed), text('Found.')]), person('And?'), ...answer(4, [text('That is all.')]), person('Go on.')];
  };
  const said = (words: string): Json => ({ type: 'text', text: words });

  it('signed: every block as it came, and none made up', async () => {
    const sent = service();
    await ask(at('anthropic', 'https://gateway.example', 'some-model'), conversation('sig'));
    expect(back(sent[0]!)).toEqual([
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.', signature: 'sig' }, use(1)] },
      { role: 'assistant', content: [use(2)] },
      { role: 'assistant', content: [{ type: 'thinking', thinking: 'Well.', signature: 'sig' }, said('Found.')] },
      { role: 'assistant', content: [said('That is all.')] },
    ]);
  });

  it.each([
    ['https://dashscope.aliyuncs.com/apps/anthropic', 'qwen3.8-max'],
    ['https://api.minimax.io/anthropic', 'MiniMax-M4'],
    ['https://open.bigmodel.cn/api/anthropic', 'glm-5.4'],
  ])('%s %s: a signature that is empty goes back empty', async (baseUrl, model) => {
    const its = await recorded(at('anthropic', baseUrl, model), whole([...block(0, { type: 'thinking', thinking: '', signature: '' }, { type: 'thinking_delta', thinking: 'Hm.' }, { type: 'signature_delta', signature: '' }), ...block(1, { type: 'tool_use', id: 'theirs', name: 'read', input: {} })], 'tool_use'));
    const sent = service();
    await ask(at('anthropic', baseUrl, model), [person('Look.'), ...its]);
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.', signature: '' }, use(1)] }]);
  });

  it('a signature given as the block begins goes back too', async () => {
    const its = await recorded(at('anthropic', 'https://gateway.example', 'some-model'), whole([...block(0, { type: 'thinking', thinking: 'Hm.', signature: 'sig' }), ...block(1, { type: 'tool_use', id: 'theirs', name: 'read', input: {} })], 'tool_use'));
    const sent = service();
    await ask(at('anthropic', 'https://gateway.example', 'some-model'), [person('Look.'), ...its]);
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.', signature: 'sig' }, use(1)] }]);
  });

  it.each([
    ['https://open.bigmodel.cn/api/anthropic', 'glm-5.4', [['Hm.'], [], ['Well.'], []]],
    ['https://api.minimax.io/anthropic', 'MiniMax-M4', [['Hm.'], [], ['Well.'], []]],
    ['https://api.minimax.io/anthropic', 'DeepSeek-Flash', [['Hm.'], [''], ['Well.'], ['']]],
    ['https://api.kimi.com/coding', 'k3.1-pro', [['Hm.'], [''], ['Well.'], ['']]],
    ['https://gateway.example', 'some-model', [['Hm.'], [], [], []]],
  ])('%s %s: never signed, in words', async (baseUrl, model, expected) => {
    const sent = service();
    await ask(at('anthropic', baseUrl, model), conversation());
    const thinking = sent[0]!.messages.filter(({ role }) => role === 'assistant').map(({ content }) => (content as Json[]).filter(({ type }) => type === 'thinking'));
    expect(thinking.map((blocks) => blocks.map((one) => one['thinking']))).toEqual(expected);
    expect(JSON.stringify(thinking)).not.toContain('signature');
  });
});

describe('messages: refused', () => {
  const BOUND = 'messages.1.content.0: Invalid `signature` in `thinking` block. The block is bound to a different conversation. Remove the block, or set `thinking.block_binding.prefix_mismatch_behavior` to "drop_block".';
  const claude = at('anthropic', 'https://api.anthropic.com', 'claude-opus-5-6', { thinking: 'high' });
  const conversation = [person('Look.'), ...answer(1, [thought('Hm.', { opaque: 'old' }), text('Looking.')], { args: {} }), ...answer(2, [thought('', { opaque: 'redacted:hidden' }), thought('Two.', { opaque: 'older' })], { args: {} })];

  it('what it signed does not hold any more: asked at once without it, as deeply; what it signs from then on goes back', async () => {
    const sent = service((body) => (/"(?:old|older|hidden)"/.test(JSON.stringify(body)) ? BOUND : undefined));
    expect(await ask(claude, conversation)).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(2);
    expect(back(sent[1]!)).toEqual([{ role: 'assistant', content: [{ type: 'text', text: 'Looking.' }, use(1)] }, { role: 'assistant', content: [use(2)] }]);
    expect([sent[1]!['thinking'], sent[1]!['output_config']]).toEqual([sent[0]!['thinking'], sent[0]!['output_config']]);
    // The next question of the conversation, and one of another.
    expect(await ask(claude, [...conversation, ...answer(3, [thought('New.', { opaque: 'new' })], { args: {} })])).toMatchObject({ finish: 'end' });
    expect(await ask(claude, [person('Hi.'), ...answer(4, [thought('Its own.', { opaque: 'other' })], { args: {} })])).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(4);
    expect(back(sent[2]!)).toEqual([{ role: 'assistant', content: [{ type: 'text', text: 'Looking.' }, use(1)] }, { role: 'assistant', content: [use(2)] }, { role: 'assistant', content: [{ type: 'thinking', thinking: 'New.', signature: 'new' }, use(3)] }]);
    expect(back(sent[3]!)).toEqual([{ role: 'assistant', content: [{ type: 'thinking', thinking: 'Its own.', signature: 'other' }, use(4)] }]);
  });

  it('refused whatever it is sent: said once, and not asked for ever', async () => {
    const sent = service(() => BOUND);
    expect(await ask(claude, conversation)).toMatchObject({ failure: 'refused', message: expect.stringContaining('bound to a different conversation') as unknown });
    expect(sent).toHaveLength(2);
  });

  it('it wants thinking before the calls and does not take what it signed: this question without thinking', async () => {
    const sent = service((body) => (JSON.stringify(body).includes('"old"') ? BOUND : (body['thinking'] as Json)['type'] === 'disabled' ? undefined : 'messages.1.content.0.type: Expected `thinking` or `redacted_thinking`, but found `tool_use`.'));
    expect(await ask(claude, conversation)).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => (body['thinking'] as Json)['type'])).toEqual(['adaptive', 'adaptive', 'disabled']);
  });

  it('a signature is required: what has none stays out, what has one stays', async () => {
    const own = at('anthropic', 'https://gateway.example', 'some-model');
    const sent = service((body) => (body.messages.some(({ content }) => Array.isArray(content) && (content as Json[]).some((one) => one['type'] === 'thinking' && !one['signature'])) ? 'messages.3.content.0.thinking.signature: Field required' : undefined));
    const mixed = [person('Look.'), ...answer(1, [thought('Hm.', { opaque: 'sig' })], { args: {} }), ...answer(2, [thought('Unsigned.')], { args: {} }), ...answer(3, [thought('Empty.', { opaque: '' })], { args: {} })];
    expect(await ask(own, mixed)).toMatchObject({ finish: 'end' });
    expect(back(sent.at(-1)!)).toEqual([{ role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.', signature: 'sig' }, use(1)] }, { role: 'assistant', content: [use(2)] }, { role: 'assistant', content: [use(3)] }]);
    expect(await ask(own, mixed)).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(3);
  });

  it('it knows no such block: none goes back', async () => {
    const own = at('anthropic', 'https://gateway.example', 'some-model');
    const sent = service((body) => (JSON.stringify(body.messages).includes('"thinking"') ? "messages.1.content.0: Input tag 'thinking' found using 'type' does not match any of the expected tags: 'text', 'image', 'tool_use', 'tool_result'" : undefined));
    expect(await ask(own, [person('Look.'), ...answer(1, [thought('Hm.')], { args: {} })])).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(2);
    expect(back(sent[1]!)).toEqual([{ role: 'assistant', content: [use(1)] }]);
  });
});

describe('responses: what goes back in each answer', () => {
  const conversation = [person('Look.'), ...answer(1, [thought('Hm.', { opaque: 'enc-1' })], { args: {} }), ...answer(2, [], { args: {} }), ...answer(3, [thought('', { opaque: 'enc-3' }), text('Found.')]), person('And?'), ...answer(4, [text('That is all.')]), person('Go on.')];
  const item = (encrypted: string, ...summary: string[]): Json => ({ type: 'reasoning', summary: summary.map((one) => ({ type: 'summary_text', text: one })), encrypted_content: encrypted });

  it('each item of reasoning as it came, before what followed it; nothing kept at the service, and no id it would look for', async () => {
    const sent = service();
    await ask(at('openai_responses', 'https://api.openai.com/v1', 'gpt-6.2', { thinking: 'high' }), conversation);
    expect(back(sent[0]!)).toEqual([item('enc-1', 'Hm.'), called(1), called(2), item('enc-3', ''), words('Found.'), words('That is all.')]);
    expect(sent[0]).toMatchObject({ store: false, include: ['reasoning.encrypted_content'], reasoning: { effort: 'high', summary: 'auto' } });
    expect(sent[0]!.input.some((one) => 'id' in one)).toBe(false);
  });

  it('what is sealed comes only with the end of the answer: it goes back before the call all the same', async () => {
    const own = at('openai_responses', 'https://some.openai.azure.com/openai/v1', 'gpt-6.2');
    const its = await recorded(own, [
      { type: 'response.reasoning_summary_text.delta', item_id: 'rs_1', delta: 'Hm.' },
      { type: 'response.output_item.done', output_index: 0, item: { type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: 'Hm.' }] } },
      { type: 'response.output_item.added', output_index: 1, item: { type: 'function_call', id: 'fc_1', call_id: 'theirs', name: 'read', arguments: '{}' } },
      { type: 'response.completed', response: { id: 'r', status: 'completed', output: [{ type: 'reasoning', id: 'rs_1', summary: [{ type: 'summary_text', text: 'Hm.' }], encrypted_content: 'enc-1' }] } },
    ]);
    const sent = service();
    await ask(own, [person('Look.'), ...its]);
    expect(JSON.stringify(back(sent[0]!))).toContain('"encrypted_content":"enc-1"');
    expect((back(sent[0]!) as Json[]).at(-1)).toEqual(called(1));
  });
});

describe('responses: refused', () => {
  const own = at('openai_responses', 'https://gateway.example/v1', 'gpt-6.2', { thinking: 'high' });
  const conversation = [person('Look.'), ...answer(1, [thought('Hm.', { opaque: 'enc-1' })], { args: {} })];

  it.each([
    'The encrypted content for item rs_0a1 could not be verified. Reason: Encrypted content organization_id did not match the target organization.',
    'invalid_encrypted_content: The encrypted content gAAA...Vw== could not be decrypted or parsed.',
  ])('sealed by another account: asked at once without it, as deeply. %s', async (said) => {
    const sent = service((body) => (JSON.stringify(body).includes('enc-1') ? said : undefined));
    expect(await ask(own, conversation)).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => back(body))).toEqual([[{ type: 'reasoning', summary: [{ type: 'summary_text', text: 'Hm.' }], encrypted_content: 'enc-1' }, called(1)], [called(1)]]);
    expect(sent[1]!['reasoning']).toEqual({ effort: 'high', summary: 'auto' });
    await ask(own, [...conversation, ...answer(2, [thought('', { opaque: 'enc-2' })], { args: {} })]);
    expect(back(sent[2]!)).toEqual([called(1), { type: 'reasoning', summary: [{ type: 'summary_text', text: '' }], encrypted_content: 'enc-2' }, called(2)]);
  });

  it.each([
    "Invalid value: 'reasoning'. Supported values are: 'message', 'function_call', and 'function_call_output'.",
    'input[2]: unknown item type "reasoning"',
    'Unsupported input item type: reasoning',
  ])('it knows no such item: none goes back, sealed or not. %s', async (said) => {
    const sent = service((body) => (body.input.some(({ type }) => type === 'reasoning') ? said : undefined));
    expect(await ask(own, [...conversation, ...answer(2, [thought('In words.', { field: 'reasoning_text' })], { args: {} })])).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(2);
    expect(back(sent[1]!)).toEqual([called(1), called(2)]);
    expect(sent[1]!['reasoning']).toEqual({ effort: 'high', summary: 'auto' });
  });

  it('it gives no summaries: asked as deeply without them', async () => {
    const sent = service((body) => ((body['reasoning'] as Json | undefined)?.['summary'] === undefined ? undefined : 'Your organization must be verified to generate reasoning summaries. Please go to the settings.'));
    expect(await ask(own, conversation)).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => body['reasoning'])).toEqual([{ effort: 'high', summary: 'auto' }, { effort: 'high' }]);
    await ask(own, conversation);
    expect(sent.map((body) => body['reasoning'])[2]).toEqual({ effort: 'high' });
  });
});

describe('chat: thinking under other names', () => {
  const own = at('openai', 'https://gateway.example/v1', 'some-model');
  const call = { tool_calls: [{ index: 0, id: 'theirs', type: 'function', function: { name: 'read', arguments: '{}' } }] };
  const calling = { tool_calls: [{ type: 'function', id: 'c1_1', function: { name: 'read', arguments: '{}' } }] };

  it.each(['reasoning_content', 'reasoning', 'reasoning_text'])('%s: shown, and back under the same', async (field) => {
    const its = await recorded(own, [chunk({ [field]: 'H' }), chunk({ [field]: 'm.' }), chunk(call, 'tool_calls')]);
    expect((its[0] as Extract<Said, { role: 'assistant' }>).parts[0]).toMatchObject({ type: 'think', text: 'Hm.' });
    const sent = service();
    await ask(own, [person('Look.'), ...its]);
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', ...calling, [field]: 'Hm.' }]);
  });

  /** Pieces of one, a sealed one, and the signature last. */
  const details = [[{ type: 'reasoning.text', text: 'H', index: 0, format: 'f' }], [{ type: 'reasoning.text', text: 'm.', index: 0 }], [{ type: 'reasoning.text', signature: 'sig', index: 0 }], [{ type: 'reasoning.encrypted', data: 'sealed', id: 'theirs', index: 1, format: 'f' }]];
  const put = [{ type: 'reasoning.text', text: 'Hm.', index: 0, format: 'f', signature: 'sig' }, { type: 'reasoning.encrypted', data: 'sealed', id: 'theirs', index: 1, format: 'f' }];

  it.each(['openai/gpt-6.2', 'anthropic/claude-opus-5-6'])('reasoning_details with what is signed or sealed (%s): whole, in place of the words', async (model) => {
    const router = at('openai', 'https://openrouter.ai/api/v1', model);
    const its = await recorded(router, [...details.map((some, n) => chunk({ ...(n === 0 ? { reasoning: 'H' } : n === 1 ? { reasoning: 'm.' } : {}), reasoning_details: some })), chunk({ content: 'Looking.' }), chunk(call, 'tool_calls')]);
    expect((its[0] as Extract<Said, { role: 'assistant' }>).parts[0]).toMatchObject({ type: 'think', text: 'Hm.' });
    const sent = service();
    await ask(router, [person('Look.'), ...its]);
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', content: 'Looking.', ...calling, reasoning_details: put }]);
  });

  it('reasoning_details with words that are nowhere else: shown, and back as they came', async () => {
    const its = await recorded(own, [chunk({ reasoning_details: [{ type: 'reasoning.text', text: 'H', index: 0 }] }), chunk({ reasoning_details: [{ type: 'reasoning.summary', summary: 'm.', index: 1 }] }), chunk(call, 'tool_calls')]);
    expect((its[0] as Extract<Said, { role: 'assistant' }>).parts[0]).toMatchObject({ type: 'think', text: 'Hm.' });
    const sent = service();
    await ask(own, [person('Look.'), ...its]);
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', ...calling, reasoning_details: [{ type: 'reasoning.text', text: 'H', index: 0 }, { type: 'reasoning.summary', summary: 'm.', index: 1 }] }]);
  });

  it('reasoning_details that say the words of another field again, and no more: back in that field', async () => {
    const its = await recorded(own, [chunk({ reasoning: 'Hm.', reasoning_details: [{ type: 'reasoning.text', text: 'Hm.', index: 0, signature: null }] }), chunk(call, 'tool_calls')]);
    expect((its[0] as Extract<Said, { role: 'assistant' }>).parts).toEqual([{ type: 'think', text: 'Hm.', field: 'reasoning' }]);
    const sent = service();
    await ask(own, [person('Look.'), ...its]);
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', ...calling, reasoning: 'Hm.' }]);
  });

  it('what is sealed in them does not hold any more: asked without it', async () => {
    const router = at('openai', 'https://openrouter.ai/api/v1', 'openai/gpt-6.2');
    const its = await recorded(router, [...details.map((some) => chunk({ reasoning_details: some })), chunk(call, 'tool_calls')]);
    const sent = service((body) => (JSON.stringify(body).includes('sealed') ? 'The encrypted content for item rs_1 could not be verified.' : undefined));
    expect(await ask(router, [person('Look.'), ...its])).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(2);
    expect(JSON.stringify(back(sent[1]!))).not.toMatch(/sealed|sig/);
  });

  it.each([
    [['<think>\nH', 'm.\n</th', 'ink>\n\nLook', 'ing.'], 'Hm.', 'Looking.', '<think>\nHm.\n</think>\n\nLooking.'],
    [['<th', 'inking>Hm.</thinking>Looking.'], 'Hm.', 'Looking.', '<thinking>Hm.</thinking>\n\nLooking.'],
    [['<think>\n\n</think>\n\nLooking.'], undefined, 'Looking.', 'Looking.'],
    [['Looking', ' at <think>.'], undefined, 'Looking at <think>.', 'Looking at <think>.'],
    [['<thin', ' ice>'], undefined, '<thin ice>', '<thin ice>'],
  ])('in the text, between tags at its beginning %j', async (pieces, think, shown, expected) => {
    const its = await recorded(own, [...pieces.map((content) => chunk({ content })), chunk(call, 'tool_calls')]);
    const { parts } = its[0] as Extract<Said, { role: 'assistant' }>;
    expect(parts.flatMap((part) => (part.type === 'think' ? [part.text.trim()] : []))).toEqual(think === undefined ? [] : [think]);
    expect(parts.flatMap((part) => (part.type === 'text' ? [part.text] : []))).toEqual([shown]);
    const sent = service();
    await ask(own, [person('Look.'), ...its]);
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', content: expected, ...calling }]);
  });

  it('cut off inside the tags: thinking, and not words', async () => {
    service(undefined, [chunk({ content: '<think>Hm' }), chunk({ content: ' and </th' }, 'length')]);
    expect(await ask(own, [person('Look.')])).toMatchObject({ finish: 'cut', said: [{ type: 'think', text: 'Hm and </th' }] });
  });
});

describe('chat: refused in other places than the usual', () => {
  const own = at('openai', 'https://gateway.example/v1', 'some-model');
  const conversation = [person('Look.'), ...answer(1, [thought('Hm.')], { args: {} }), ...answer(2, [], { args: {} })];
  const SAID = 'The reasoning_content in the thinking mode must be passed back to the API.';
  it.each([
    ['the reason beside a word or two', 400, { error: { code: '400', message: 'Param Incorrect', param: SAID, type: '' } }],
    ['passed on as the failure of a gateway', 500, { error: { message: `bad_response_status_code: ${SAID}`, type: 'upstream_error' } }],
  ])('%s', async (_name, status, refusal) => {
    const sent: Body[] = [];
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const body = (await new Request(...args).json()) as Body;
      sent.push(body);
      const whole = body.messages.every((message) => message.role !== 'assistant' || 'reasoning_content' in message);
      return whole ? new Response(events(OK.openai) + 'data: [DONE]\n\n', STREAM) : new Response(JSON.stringify(refusal), { status, headers: { 'content-type': 'application/json' } });
    });
    expect(await ask(own, conversation)).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(2);
    expect((back(sent[1]!) as Json[]).map((message) => message['reasoning_content'])).toEqual(['Hm.', '']);
  });
});

describe('several calls in one step, and one written wrongly', () => {
  const both = (parts: readonly Part[]): Said[] => [person('Look.'), ...answer(1, parts, { args: { a: 1 } }, { argsText: '{"b": 2' })];
  const wrong = JSON.stringify({ as_written: '{"b": 2' });

  it('chat', async () => {
    const sent = service();
    await ask(at('openai', 'https://api.deepseek.com', 'deepseek-flash'), both([thought('Hm.')]));
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', reasoning_content: 'Hm.', tool_calls: [{ type: 'function', id: 'c1_1', function: { name: 'read', arguments: '{"a":1}' } }, { type: 'function', id: 'c1_2', function: { name: 'read', arguments: wrong } }] }]);
    expect(sent[0]!.messages.slice(-2)).toEqual([{ role: 'tool', tool_call_id: 'c1_1', content: 'x' }, { role: 'tool', tool_call_id: 'c1_2', content: 'x' }]);
  });

  it('messages: one block of thinking before both, and both results in one message', async () => {
    const sent = service();
    await ask(at('anthropic', 'https://api.anthropic.com', 'claude-opus-5-6'), both([thought('Hm.', { opaque: 'sig' })]));
    expect(back(sent[0]!)).toEqual([{ role: 'assistant', content: [{ type: 'thinking', thinking: 'Hm.', signature: 'sig' }, use(1, { a: 1 }), use(1, { as_written: '{"b": 2' }, 2)] }]);
    expect((sent[0]!.messages.at(-1)!['content'] as Json[]).map((one) => one['tool_use_id'])).toEqual(['c1_1', 'c1_2']);
  });

  it('responses', async () => {
    const sent = service();
    await ask(at('openai_responses', 'https://api.openai.com/v1', 'gpt-6.2'), both([thought('Hm.', { opaque: 'enc' })]));
    expect(back(sent[0]!)).toEqual([{ type: 'reasoning', summary: [{ type: 'summary_text', text: 'Hm.' }], encrypted_content: 'enc' }, called(1, '{"a":1}'), called(1, wrong, 2)]);
    expect(sent[0]!.input.slice(-2)).toEqual([{ type: 'function_call_output', call_id: 'c1_1', output: [{ type: 'input_text', text: 'x' }] }, { type: 'function_call_output', call_id: 'c1_2', output: [{ type: 'input_text', text: 'x' }] }]);
  });
});

describe('how hard it is to think', () => {
  const said = (body: Body): Json => Object.fromEntries(['thinking', 'enable_thinking', 'reasoning', 'reasoning_effort', 'output_config', 'include'].flatMap((name) => (name in body ? [[name, body[name]]] : [])));

  it.each([
    ['openai', 'https://gateway.example/v1', { reasoning_effort: 'high' }],
    ['anthropic', 'https://gateway.example', { thinking: { type: 'enabled', budget_tokens: 16000 } }],
    ['openai_responses', 'https://gateway.example/v1', { reasoning: { effort: 'high', summary: 'auto' }, include: ['reasoning.encrypted_content'] }],
  ] as const)('%s, to a service nothing is known of: the interface\'s own word; and when it is not known there, nothing', async (protocol, baseUrl, expected) => {
    const own = at(protocol, baseUrl, 'some-model', { thinking: 'high' });
    const known = service();
    await ask(own, [person('Hi.')]);
    expect(said(known[0]!)).toEqual(expected);
    forgetAnswered();
    const sent = service((body) => (Object.keys(said(body)).length > 0 ? `Unknown parameter: '${Object.keys(said(body))[0]!}'.` : undefined));
    expect(await ask(own, [person('Hi.')])).toMatchObject({ finish: 'end' });
    expect(said(sent.at(-1)!)).toEqual({});
    const before = sent.length;
    await ask(own, [person('Hi.')]);
    expect(sent).toHaveLength(before + 1);
  });

  it.each([
    ['openai', 'https://api.deepseek.com', { thinking: { type: 'disabled' } }],
    ['openai', 'https://openrouter.ai/api/v1', { reasoning: { enabled: false } }],
    ['anthropic', 'https://api.deepseek.com/anthropic', { thinking: { type: 'disabled' } }],
    ['openai_responses', 'https://api.deepseek.com', { reasoning: { effort: 'none' } }],
  ] as const)('%s %s, turned off: said, where a model thinks when nothing is', async (protocol, baseUrl, expected) => {
    const sent = service();
    const conversation = [person('Hi.'), ...answer(1, [thought('Hm.')], { args: {} })];
    await ask(at(protocol, baseUrl, 'deepseek-flash', { thinking: 'off', ways: { toggle: true, efforts: ['low', 'high', 'max'] } }), conversation);
    expect(said(sent[0]!)).toEqual(expected);
    // Turned on again it is the whole conversation, with what was thought before.
    await ask(at(protocol, baseUrl, 'deepseek-flash', { thinking: 'max', ways: { toggle: true, efforts: ['low', 'high', 'max'] } }), conversation);
    expect(JSON.stringify(said(sent[1]!))).toContain('max');
    expect(JSON.stringify(back(sent[1]!))).toContain('Hm.');
  });

  it.each([
    ['off', "Unsupported value: 'none' is not supported with the 'some-model' model. Supported values are: 'medium', 'high', and 'xhigh'.", 'none'],
    ['max', "Unsupported value: 'xhigh' is not supported with the 'some-model' model. Supported values are: 'low', 'medium', and 'high'.", 'xhigh'],
  ] as const)('responses, %s refused by its value alone: the question goes through without it', async (thinking, refusal, value) => {
    const own = at('openai_responses', 'https://gateway.example/v1', 'some-model', { thinking });
    const sent = service((body) => ((body['reasoning'] as Json | undefined)?.['effort'] === value ? refusal : undefined));
    expect(await ask(own, [person('Hi.')])).toMatchObject({ finish: 'end' });
    expect(sent.map((body) => (body['reasoning'] as Json | undefined)?.['effort'])).toEqual([value, undefined]);
  });

  it.each(['openai', 'anthropic', 'openai_responses'] as const)('%s, nothing chosen: nothing is said', async (protocol) => {
    const sent = service();
    await ask(at(protocol, 'https://gateway.example/v1', 'some-model'), [person('Hi.')]);
    expect(said(sent[0]!)).toEqual({});
  });
});

describe('what a refusal says', () => {
  it.each([
    ['messages.5.content.0: Invalid `signature` in `thinking` block', 'stale'],
    ['Unable to submit request because Thought signature is not valid.', 'stale'],
    ['Corrupted thought signature.', 'stale'],
    ["Item 'rs_1' of type 'reasoning' was provided without its required following item.", 'stale'],
    ['messages.1.content.0.thinking.signature: Field required', 'unsigned'],
    ["Input tag 'thinking' found using 'type' does not match any of the expected tags: 'text', 'tool_use'", 'unknown'],
    ['Unsupported input item type: reasoning', 'unknown'],
    // Of how hard to think, or of something else altogether.
    ["Unknown parameter: 'reasoning'.", undefined],
    ["Unsupported parameter: 'reasoning.effort' is not supported with this model.", undefined],
    ['adaptive thinking is not supported on this model', undefined],
    ['thinking type should be enabled or disabled', undefined],
    ['Your organization must be verified to generate reasoning summaries.', undefined],
    ['Invalid signature.', undefined],
  ])('%s', (said, expected) => {
    expect(saidOfThinking(said)).toBe(expected);
  });
});
