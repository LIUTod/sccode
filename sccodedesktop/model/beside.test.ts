/** What goes beside a question: the conversation's name where a service finds by it what it has read, and what it refuses of it. */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Message, Part } from '@sccode/home/format';
import type { Request as Asked } from '@sccode/kernel';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';

import { nameOf, namingOf } from './beside.ts';
import { connect, forgetAnswered, keepsReading, type Connection } from './connect.ts';

const NAME = nameOf('s-1');
const instant = { retries: 3, sleep: async () => {} };

interface Sent {
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Readonly<Record<string, any>>;
}
/** A service that answers in words, or what `refuses` says of a request. Everything it was sent. */
function service(refuses: (sent: Sent, n: number) => { readonly status: number; readonly message: string } | undefined = () => undefined): Sent[] {
  const all: Sent[] = [];
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const request = new Request(...args);
    const sent = { headers: Object.fromEntries(request.headers), body: (await request.json()) as Record<string, any> };
    all.push(sent);
    const no = refuses(sent, all.length);
    if (no !== undefined) return new Response(JSON.stringify({ error: { message: no.message, type: 'invalid_request_error' } }), { status: no.status, headers: { 'content-type': 'application/json' } });
    const events = [{ type: 'response.output_text.delta', delta: 'Yes.' }, { type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage: { input_tokens: 1, output_tokens: 1 } } }];
    return new Response(events.map((one) => `event: ${one.type}\ndata: ${JSON.stringify(one)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
  });
  return all;
}
afterEach(() => (vi.unstubAllGlobals(), forgetAnswered()));

const RELAY: Connection = { protocol: 'openai_responses', baseUrl: 'https://relay.example/v1', model: 'gpt-6-sol', key: 'k' };
const source = { session: 's-1', line: 0 };
const asking = (parts: readonly Part[] = [{ type: 'text', text: 'Hm.' }]): Message[] => [
  { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hello.' }], source },
  { role: 'assistant', parts, calls: [], source },
  { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Go on.' }], source },
];
const MARKED: readonly Part[] = [{ type: 'text', text: 'Looking.', phase: 'commentary' }, { type: 'text', text: 'Found it.', phase: 'final_answer' }];
const ask = (connection: Connection, { conversation = 's-1', messages = asking() }: { readonly conversation?: string | undefined; readonly messages?: Message[] } = {}, alone = false) => {
  const request: Asked = { system: 'S', tools: [], messages, ...(alone ? {} : { conversation }) };
  return connect(connection, instant).model.ask(request, new AbortController().signal, () => {});
};
const nameIn = ({ headers, body }: Sent): unknown[] => [headers['session-id'], headers['x-client-request-id'], body['prompt_cache_key'], body['metadata']?.user_id];
const phasesIn = ({ body }: Sent): unknown[] => (body['input'] as Record<string, unknown>[]).flatMap((one) => (one['role'] === 'assistant' ? [one['phase']] : []));

describe('where a conversation is named', () => {
  const told = (protocol: Connection['protocol'], model: string, baseUrl?: string, signedIn = false): string => {
    const naming = namingOf({ protocol, model, baseUrl, signedIn })?.('n');
    return naming === undefined ? 'nowhere' : [...Object.keys(naming.headers ?? {}), ...Object.keys(naming.body)].join(' ');
  };

  it('a sign-in, and a relay over the Responses interface: by the headers and by the field', () => {
    const all = 'session-id x-client-request-id prompt_cache_key';
    expect(told('openai_responses', 'gpt-6.2-sol', 'https://api.openai.com/v1', true)).toBe(all);
    expect(told('openai_responses', 'gpt-6.2-sol', 'https://relay.example/v1')).toBe(all);
    expect(told('openai_responses', 'gpt-5.5', 'https://relay.example/api.openai.com/v1')).toBe(all);
  });

  it('with a key of the person\'s own: only for the models that find by it what they have read', () => {
    for (const model of ['gpt-4o', 'gpt-4.1-mini', 'gpt-5', 'gpt-5-2025-08-07', 'gpt-5.5']) expect(told('openai_responses', model)).toBe('prompt_cache_key');
    expect(told('openai', 'gpt-5.4', 'https://api.openai.com/v1')).toBe('prompt_cache_key');
    for (const model of ['gpt-5.6', 'gpt-5.10', 'gpt-6-sol', 'o3']) expect(told('openai_responses', model)).toBe('nowhere');
  });

  it('where the service\'s own pages ask for one, or a relay keeps a conversation at one account by it', () => {
    for (const at of ['https://api.moonshot.cn/v1', 'https://api.moonshot.ai/v1', 'https://api.kimi.com/coding/v1']) expect(told('openai', 'k3', at)).toBe('prompt_cache_key');
    expect(told('anthropic', 'k3', 'https://api.kimi.com/coding/')).toBe('metadata');
    expect(told('anthropic', 'claude-opus-5-6', 'https://relay.example')).toBe('metadata');
  });

  it('and to no other: they find it by themselves, or might refuse a field they do not know', () => {
    for (const at of ['https://api.deepseek.com/v1', 'https://api.example.com/v1', 'https://notmoonshot.cn/v1', 'not an address']) expect(told('openai', 'm', at)).toBe('nowhere');
    for (const [model, at] of [['claude-opus-5-6', undefined], ['claude-opus-5-6', 'https://api.anthropic.com'], ['MiniMax-M3', 'https://api.minimax.io/anthropic/v1'], ['deepseek-v4', 'https://api.deepseek.com/anthropic']] as const) expect(told('anthropic', model, at)).toBe('nowhere');
    expect(told('google-genai', 'gemini-3', 'https://relay.example')).toBe('nowhere');
  });

  it('it is the same each time, and says nothing of the conversation', () => {
    expect(nameOf('s-1')).toBe(NAME);
    expect(NAME).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-a[0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(nameOf('s-2')).not.toBe(NAME);
  });
});

describe('a question with the conversation\'s name', () => {
  it('goes with it over each interface that has a place for it, connected again or not; one that is of no conversation, without', async () => {
    const sent = service();
    await ask(RELAY);
    await ask({ ...RELAY, thinking: 'high' });
    await ask(RELAY, {}, true);
    expect(sent.map(nameIn)).toEqual([[NAME, NAME, NAME, undefined], [NAME, NAME, NAME, undefined], [undefined, undefined, undefined, undefined]]);

    await ask({ protocol: 'openai', baseUrl: 'https://api.moonshot.cn/v1', model: 'k3', key: 'k' });
    await ask({ protocol: 'anthropic', baseUrl: 'https://relay.example', model: 'claude-opus-5-6', key: 'k' });
    await ask({ protocol: 'openai', baseUrl: 'https://api.deepseek.com/v1', model: 'deepseek-v4', key: 'k' });
    expect(nameIn(sent[3]!)).toEqual([undefined, undefined, NAME, undefined]);
    expect(nameIn(sent.find(({ body }) => String(body['model']).startsWith('claude'))!)).toEqual([undefined, undefined, undefined, NAME]);
    expect(nameIn(sent.at(-1)!)).toEqual([undefined, undefined, undefined, undefined]);
  });

  it('with a sign-in: the key of now and the name; of no conversation, a name of its own, as before', async () => {
    const sent = service();
    const signedIn: Connection = { protocol: 'openai_responses', baseUrl: 'https://api.openai.com/v1', model: 'gpt-6.2-sol', token: async () => 'now' };
    await ask(signedIn);
    await ask(signedIn, {}, true);
    expect(nameIn(sent[0]!)).toEqual([NAME, NAME, NAME, undefined]);
    expect(sent[0]!.headers['authorization']).toBe('Bearer now');
    expect(sent[1]!.headers['session-id']).toMatch(/^[0-9a-f-]{36}$/);
    expect(sent[1]!.headers['session-id']).not.toBe(NAME);
    expect(sent[1]!.body['prompt_cache_key']).toBeUndefined();
  });
});

describe('a service that does not take it', () => {
  const named = (sent: Sent): boolean => sent.body['prompt_cache_key'] !== undefined;

  it('says so: the same question at once without, and no more with it; what the messages were still goes', async () => {
    const sent = service((one) => (named(one) ? { status: 400, message: 'Unknown parameter: prompt_cache_key' } : undefined));
    expect(await ask(RELAY, { messages: asking(MARKED) })).toMatchObject({ finish: 'end' });
    expect(await ask(RELAY, { messages: asking(MARKED) })).toMatchObject({ finish: 'end' });
    expect(sent.map(named)).toEqual([true, false, false]);
    expect(sent.map(phasesIn)).toEqual([['commentary', 'final_answer'], ['commentary', 'final_answer'], ['commentary', 'final_answer']]);
  });

  it('only refuses: without it, and it is taken for that when the question then goes through', async () => {
    const sent = service((one) => (named(one) ? { status: 400, message: 'Bad request' } : undefined));
    expect(await ask(RELAY)).toMatchObject({ finish: 'end' });
    expect(await ask(RELAY)).toMatchObject({ finish: 'end' });
    expect(sent.map(named)).toEqual([true, false, false]);
  });

  it('refuses the question either way: that is the answer, and the next one is asked with it again', async () => {
    let refuses = true;
    const sent = service(() => (refuses ? { status: 400, message: 'Bad request' } : undefined));
    expect(await ask(RELAY)).toMatchObject({ failure: 'refused' });
    refuses = false;
    expect(await ask(RELAY)).toMatchObject({ finish: 'end' });
    expect(sent.map(named)).toEqual([true, false, true]);
    // It has answered with it: a refusal later is about something else, and is not asked twice.
    refuses = true;
    expect(await ask(RELAY)).toMatchObject({ failure: 'refused' });
    expect(sent).toHaveLength(4);
  });

  it('fails by itself instead: the next attempt is without; once may be only that, twice is not', async () => {
    const sent = service((one) => (named(one) ? { status: 500, message: 'upstream error' } : undefined));
    for (let n = 0; n < 3; n += 1) expect(await ask(RELAY)).toMatchObject({ finish: 'end' });
    expect(sent.map(named)).toEqual([true, false, true, false, false]);
  });

  it('says so inside an answer it had opened: the same', async () => {
    const all: Sent[] = [];
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const request = new Request(...args);
      const sent = { headers: Object.fromEntries(request.headers), body: (await request.json()) as Record<string, any> };
      all.push(sent);
      const events = named(sent) ? [{ type: 'error', code: 'invalid_request_error', message: 'Unsupported parameter: prompt_cache_key', param: null }] : [{ type: 'response.output_text.delta', delta: 'Yes.' }, { type: 'response.completed', response: { id: 'r', status: 'completed', output: [], usage: { input_tokens: 1, output_tokens: 1 } } }];
      return new Response(events.map((one) => `event: ${one.type}\ndata: ${JSON.stringify(one)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
    });
    expect(await ask(RELAY)).toMatchObject({ finish: 'end' });
    expect(await ask(RELAY)).toMatchObject({ finish: 'end' });
    expect(all.map(named)).toEqual([true, false, false]);
  });

  describe('and a picture with the words', () => {
    const folder = mkdtempSync(join(tmpdir(), 'sccode-beside-'));
    afterAll(() => rmSync(folder, { recursive: true, force: true }));
    const path = join(folder, 'one.png');
    writeFileSync(path, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
    const withOne = (): Message[] => [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'What is it?' }, { type: 'image', path, mime: 'image/png' }], source }];
    const pictured = ({ body }: Sent): boolean => JSON.stringify(body['input']).includes('input_image');

    it('only refused, for the name: the picture is not taken to be the reason, and goes with the next', async () => {
      const sent = service((one) => (named(one) ? { status: 400, message: 'Bad request' } : undefined));
      expect(await ask(RELAY, { messages: withOne() })).toMatchObject({ finish: 'end' });
      expect(await ask(RELAY, { messages: withOne() })).toMatchObject({ finish: 'end' });
      expect([pictured(sent.at(-2)!), named(sent.at(-2)!)]).toEqual([true, false]);
      expect([pictured(sent.at(-1)!), named(sent.at(-1)!)]).toEqual([true, false]);
    });

    it('only refused, for the picture: the name is not taken to be the reason, and goes with the next', async () => {
      const sent = service((one) => (pictured(one) ? { status: 400, message: 'Bad request' } : undefined));
      expect(await ask(RELAY, { messages: withOne() })).toMatchObject({ finish: 'end' });
      expect(await ask(RELAY, { messages: withOne() })).toMatchObject({ finish: 'end' });
      expect([pictured(sent.at(-1)!), named(sent.at(-1)!)]).toEqual([false, true]);
    });

    it('only refused, for both: it is answered without them', async () => {
      const sent = service((one) => (named(one) || pictured(one) ? { status: 400, message: 'Bad request' } : undefined));
      expect(await ask(RELAY, { messages: withOne() })).toMatchObject({ finish: 'end' });
      expect([pictured(sent.at(-1)!), named(sent.at(-1)!)]).toEqual([false, false]);
    });
  });

  it('refuses what an answer\'s messages were: the words go back without, in their places as before', async () => {
    const sent = service((one) => (phasesIn(one).some((phase) => phase !== undefined) ? { status: 400, message: "Unknown parameter: 'input[2].phase'." } : undefined));
    expect(await ask(RELAY, { messages: asking(MARKED) })).toMatchObject({ finish: 'end' });
    expect(sent.map(phasesIn)).toEqual([['commentary', 'final_answer'], [undefined, undefined]]);
    expect(sent.map(named)).toEqual([true, true]);
    const [first, again] = sent.map(({ body }) => JSON.stringify(body['input']).replaceAll(/,?"phase":"[a-z_]+"/g, ''));
    expect(again).toBe(first);
  });
});

describe('another level of thinking in the middle of a conversation', () => {
  const six = (level: string, more: Partial<Connection> = {}): Connection => ({ protocol: 'openai_responses', model: 'gpt-6-sol', key: 'k', thinking: level as NonNullable<Connection['thinking']>, ways: { efforts: ['none', 'low', 'medium', 'high', 'xhigh'] }, ...more });
  const say = (role: 'person' | 'agent', text: string, calls: readonly string[] = []): Message =>
    role === 'person' ? { role: 'user', who: 'person', parts: [{ type: 'text', text }], source } : { role: 'assistant', parts: text === '' ? [] : [{ type: 'text', text }], calls: calls.map((id) => ({ id, tool: 'shell', args: {} })), source };
  const came = (call: string): Message => ({ role: 'tool', call, ok: true, parts: [{ type: 'text', text: 'ok' }], source });
  /** Two questions and their answers, and a third. */
  const THREE = [say('person', 'One.'), say('agent', '1'), say('person', 'Two.'), say('agent', '2'), say('person', 'Three.')];
  const put = async (connection: Connection, thought: Asked['thought'], messages = THREE): Promise<unknown> =>
    await connect(connection, instant).model.ask({ system: 'S', tools: [], messages, conversation: 's-1', ...(thought === undefined ? {} : { thought }) }, new AbortController().signal, () => {});
  /** The level of the whole, and what is said between, with a word for each message. */
  const levels = ({ body }: Sent): unknown[] => [body['reasoning']?.effort, ...(body['input'] as Record<string, any>[]).flatMap((one) => (one['type'] === 'configuration_update' ? [one['reasoning']] : one['type'] === 'function_call_output' ? ['came'] : one['role'] === 'user' ? ['said'] : one['role'] === 'assistant' || one['type'] === 'function_call' ? ['answered'] : []))];

  it('stands before the next words, and the whole keeps the one it began with', async () => {
    const sent = service();
    expect(await put(six('high'), [{ thinking: 'low', from: 1 }])).toMatchObject({ finish: 'end', cost: { thinking: 'high' } });
    expect(levels(sent[0]!)).toEqual(['low', 'said', 'answered', 'said', 'answered', { effort: 'high' }, 'said']);
    // Later: the same, in its place, and what came of it since.
    await put(six('medium'), [{ thinking: 'low', from: 1 }, { thinking: 'high', from: 3 }]);
    expect(levels(sent[1]!)).toEqual(['low', 'said', 'answered', { effort: 'high' }, 'said', 'answered', { effort: 'medium' }, 'said']);
    await put(six('high'), [{ thinking: 'low', from: 1 }, { thinking: 'high', from: 3 }]);
    expect(levels(sent[2]!)).toEqual(['low', 'said', 'answered', { effort: 'high' }, 'said', 'answered', 'said']);
  });

  it('unchanged, or nothing known of the ones before: as any question', async () => {
    const sent = service();
    await put(six('high'), [{ thinking: 'high', from: 1 }]);
    await put(six('high'), undefined);
    await put(six('high'), [{ from: 1 }]);
    for (const one of sent) expect(levels(one)).toEqual(['high', 'said', 'answered', 'said', 'answered', 'said']);
  });

  it('changed while a call was out, with no words between: the whole has it from there on', async () => {
    const sent = service();
    const messages = [say('person', 'One.'), say('agent', '', ['c1']), came('c1')];
    await put(six('high'), [{ thinking: 'low', from: 1 }], messages);
    expect(levels(sent[0]!)).toEqual(['high', 'said', 'answered', 'came']);
    const later = [...messages, say('agent', 'Done.'), say('person', 'Two.')];
    await put(six('high'), [{ thinking: 'low', from: 1 }, { thinking: 'high', from: 3 }], later);
    expect(levels(sent[1]!)).toEqual(['high', 'said', 'answered', 'came', 'answered', 'said']);
    await put(six('low'), [{ thinking: 'low', from: 1 }, { thinking: 'high', from: 3 }], later);
    expect(levels(sent[2]!)).toEqual(['high', 'said', 'answered', 'came', 'answered', { effort: 'low' }, 'said']);
  });

  it('turned on or off: the whole says so', async () => {
    const sent = service();
    await put(six('off'), [{ thinking: 'low', from: 1 }]);
    await put(six('low'), [{ thinking: 'off', from: 1 }]);
    await put(six('high'), [{ thinking: 'low', from: 1 }, { thinking: 'off', from: 3 }]);
    expect(sent.map((one) => levels(one).filter((its) => typeof its !== 'string' || !['said', 'answered'].includes(its)))).toEqual([['none'], ['low'], ['high']]);
  });

  it('only where the service\'s own pages say it is so: not an earlier model, a relay, a sign-in', async () => {
    const sent = service();
    const before = [{ thinking: 'low', from: 1 }];
    await put(six('high', { model: 'gpt-5.6-sol' }), before);
    await put(six('high', { baseUrl: 'https://relay.example/v1' }), before);
    await put(six('high', { token: async () => 'signed' }), before);
    for (const one of sent) expect(levels(one)).toEqual(['high', 'said', 'answered', 'said', 'answered', 'said']);
    await put(six('high', { model: 'gpt-7' }), before);
    expect(levels(sent.at(-1)!)).toContainEqual({ effort: 'high' });
    expect([keepsReading(six('high'), false), keepsReading(six('high'), true), keepsReading(six('high', { model: 'gpt-5.6-sol' }), false), keepsReading(six('high', { baseUrl: 'https://relay.example/v1' }), false)]).toEqual([true, false, false, false]);
  });

  it('asked without thinking, this question alone: the whole says so, and nothing is said between', async () => {
    const sent = service((one) => (levels(one)[0] === 'none' ? undefined : { status: 400, message: 'The reasoning_content in the thinking mode must be passed back to the API.' }));
    expect(await put(six('high'), [{ thinking: 'low', from: 1 }])).toMatchObject({ finish: 'end', cost: { thinking: 'off' } });
    expect(levels(sent.at(-1)!)).toEqual(['none', 'said', 'answered', 'said', 'answered', 'said']);
  });

  it('refused: the whole has it at once, and no more is said between', async () => {
    const between = (one: Sent): boolean => levels(one).some((its) => typeof its === 'object');
    for (const message of ["Invalid value: 'configuration_update'. Supported values are: 'message', 'reasoning'.", 'Configuration updates are not supported with this model.', "Unknown parameter: 'input[5].reasoning'.", 'Bad request']) {
      forgetAnswered();
      const sent = service((one) => (between(one) ? { status: 400, message } : undefined));
      for (let n = 0; n < 2; n += 1) expect(await put(six('high'), [{ thinking: 'low', from: 1 }])).toMatchObject({ finish: 'end', cost: { thinking: 'high' } });
      expect(sent.map(between), message).toEqual([true, false, false]);
      expect(keepsReading(six('high'), false), message).toBe(false);
      expect(sent.map((one) => levels(one)[0]), message).toEqual(['low', 'high', 'high']);
    }
  });

  it('a level refused there gives way to the nearest, there as well', async () => {
    const sent = service((one) => (levels(one).some((its) => (its as { effort?: string }).effort === 'xhigh') ? { status: 400, message: "Unsupported value: 'xhigh' is not supported with this model. Supported values are: 'low', 'medium', and 'high'. (reasoning.effort)" } : undefined));
    expect(await put(six('xhigh'), [{ thinking: 'low', from: 1 }])).toMatchObject({ finish: 'end', cost: { thinking: 'high' } });
    expect(levels(sent.at(-1)!)).toEqual(['low', 'said', 'answered', 'said', 'answered', { effort: 'high' }, 'said']);
  });
});
