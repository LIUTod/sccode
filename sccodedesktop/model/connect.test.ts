/** The model layer against a scripted service: what goes out, what comes back, and how failures are told. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { Message as Said } from '@sccode/home/format';
import type { ModelLive, Request } from '@sccode/kernel';

import { openLength, type Length } from './answer-length.ts';
import { connect, forgetAnswered, modelOf, type Connection, type RetryPolicy } from './connect.ts';
import { createKeyRing } from './wire/keys.ts';
import { APIConnectionError, APIContextOverflowError, APIProviderRateLimitError, APIStatusError } from './wire/errors.ts';
import type { Message, StreamedMessagePart } from './wire/message.ts';
import type { ChatProvider, FinishReason, StreamedMessage } from './wire/provider.ts';
import type { TokenUsage } from './wire/usage.ts';

type Reply = { parts: StreamedMessagePart[]; finish?: FinishReason | null; usage?: TokenUsage } | Error | ((signal: AbortSignal) => AsyncIterable<StreamedMessagePart>);

/** A service that answers from a script, one reply per request, and remembers what it was sent. */
function service(replies: Reply[], keys = 1) {
  const sent: Message[][] = [];
  let key = 0;
  const provider: ChatProvider = {
    name: 'scripted',
    modelName: 'scripted-model',
    thinkingEffort: null,
    withThinking: () => provider,
    rotateApiKey: () => (key + 1 < keys ? ((key += 1), true) : false),
    async generate(_system, _tools, history, options): Promise<StreamedMessage> {
      sent.push(history);
      const reply = replies.shift();
      if (reply === undefined) throw new Error('script ran out');
      if (reply instanceof Error) throw reply;
      const parts = typeof reply === 'function' ? reply(options?.signal ?? new AbortController().signal) : (async function* () { yield* reply.parts; })();
      return {
        [Symbol.asyncIterator]: () => parts[Symbol.asyncIterator](),
        id: 'r1',
        model: 'scripted-model',
        usage: typeof reply === 'function' ? null : (reply.usage ?? null),
        finishReason: typeof reply !== 'function' && 'finish' in reply ? (reply.finish ?? null) : 'completed',
        rawFinishReason: null,
      };
    },
  };
  return { provider, sent };
}

const waits: number[] = [];
const instant: RetryPolicy = { retries: 2, sleep: async (ms) => { waits.push(ms); } };

const request = (messages: Said[] = []): Request => ({ system: 'S', tools: [], messages });
const source = { session: 's', line: 0 };

describe('a question that filled the window', () => {
  const usage = (inputOther: number, output: number): TokenUsage => ({ inputOther, output, inputCacheRead: 0, inputCacheCreation: 0 });
  const ask = (reply: Reply) => modelOf(service([reply]).provider, instant).ask(request(), new AbortController().signal, () => {});

  it('cut down by the service until no word fitted after it: it did not fit; not where a word came, nor of a small one, nor where nothing is said of it', async () => {
    expect(await ask({ parts: [], finish: 'truncated', usage: usage(131_072, 0) })).toMatchObject({ failure: 'full', kind: 'too-large', message: expect.stringMatching(/context/) as unknown });
    expect(await ask({ parts: [{ type: 'text', text: 'It' }], finish: 'truncated', usage: usage(131_072, 1) })).toMatchObject({ finish: 'cut' });
    expect(await ask({ parts: [], finish: 'truncated', usage: usage(900, 0) })).toMatchObject({ finish: 'cut' });
    expect(await ask({ parts: [], finish: 'truncated', usage: usage(131_072, 16_384) })).toMatchObject({ finish: 'cut' });
    expect(await ask({ parts: [], finish: 'truncated' })).toMatchObject({ finish: 'cut' });
  });
});

describe('what goes out', () => {
  it('marks who said what: the person bare, the app and the lead wrapped; calls carry the record\'s ids', async () => {
    const { provider, sent } = service([{ parts: [{ type: 'text', text: 'ok' }] }]);
    await modelOf(provider, instant).ask(
      request([
        { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Fix it.' }], source },
        { role: 'assistant', parts: [{ type: 'text', text: 'Looking.' }], calls: [{ id: 'c1.1', tool: 'shell', args: { command: 'ls' } }], source },
        { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: 'a.ts' }], source },
        { role: 'user', who: 'app', parts: [{ type: 'text', text: 'Memory nearly full.' }], source },
        { role: 'user', who: 'lead', parts: [{ type: 'text', text: 'Run the tests.' }], source },
      ]),
      new AbortController().signal,
      () => {},
    );
    const [history] = sent;
    expect(history?.map((message) => [message.role, message.content.map((part) => (part.type === 'text' ? part.text : part.type)).join('')])).toEqual([
      ['user', 'Fix it.'],
      ['assistant', 'Looking.'],
      ['tool', 'a.ts'],
      ['user', '<sccode>Memory nearly full.</sccode>'],
      ['user', '<lead>Run the tests.</lead>'],
    ]);
    expect(history?.[1]?.toolCalls).toEqual([{ type: 'function', id: 'c1.1', name: 'shell', arguments: '{"command":"ls"}' }]);
    expect(history?.[2]?.toolCallId).toBe('c1.1');
  });

  it('thinking cut off before its signature is not sent back with words alone; with calls, or signed, it is', async () => {
    const { provider, sent } = service([{ parts: [{ type: 'text', text: 'ok' }] }]);
    await modelOf(provider, instant).ask(
      request([
        { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Fix it.' }], source },
        { role: 'assistant', parts: [{ type: 'think', text: 'Cut off by a stop' }, { type: 'text', text: 'I will' }], calls: [], source },
        { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Go on.' }], source },
        { role: 'assistant', parts: [{ type: 'think', text: 'Signed', opaque: 'sig' }, { type: 'text', text: 'Done.' }], calls: [], source },
        { role: 'user', who: 'person', parts: [{ type: 'text', text: 'And the tests.' }], source },
        { role: 'assistant', parts: [{ type: 'think', text: 'A service that never signs' }], calls: [{ id: 'c3.1', tool: 'shell', args: { command: 'pnpm test' } }], source },
        { role: 'tool', call: 'c3.1', ok: true, parts: [{ type: 'text', text: 'passed' }], source },
      ]),
      new AbortController().signal,
      () => {},
    );
    const [history] = sent;
    expect(history?.[1]?.content).toEqual([{ type: 'text', text: 'I will' }]);
    expect(history?.[3]?.content).toEqual([{ type: 'think', think: 'Signed', encrypted: 'sig' }, { type: 'text', text: 'Done.' }]);
    expect(history?.[5]?.content).toEqual([{ type: 'think', think: 'A service that never signs' }]);
  });

  it.each(['anthropic', 'openai', 'openai_responses', 'google-genai'] as const)('%s: an answer that came to nothing but thinking is not sent back: a message with nothing in it is refused, and every question after it', async (protocol) => {
    const sent = network([json(401, { error: { message: 'no' } })]);
    const person = (text: string) => ({ role: 'user', who: 'person', parts: [{ type: 'text', text }], source }) as const;
    const { model } = connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'conf-key' }, instant);
    await model.ask(
      request([
        person('One.'),
        { role: 'assistant', parts: [{ type: 'think', text: 'Stopped while thinking' }], calls: [], source },
        person('Two.'),
        { role: 'assistant', parts: [{ type: 'think', text: 'Cut off by its length', opaque: 'sig' }, { type: 'text', text: '\n\n' }], calls: [], source },
        person('Three.'),
      ]),
      new AbortController().signal,
      () => {},
    );
    const body = sent[0]!.body as Record<string, readonly { role?: string; type?: string }[] | undefined>;
    const messages = body['messages'] ?? body['input'] ?? body['contents'] ?? [];
    expect(messages.filter((message) => message.role !== 'system' && message.role !== 'developer').map((message) => message.role)).toEqual(protocol === 'openai' ? ['user'] : ['user', 'user', 'user']);
    expect(JSON.stringify(body)).toMatch(/One\..*Two\..*Three\./);
  });

  it.each(['anthropic', 'openai', 'openai_responses', 'google-genai'] as const)('%s: a call whose arguments were cut off, or are no object, goes back as an object that holds what was written', async (protocol) => {
    const sent = network([json(401, { error: { message: 'no' } })]);
    const { model } = connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'conf-key' }, instant);
    await model.ask(
      request([
        { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Write it.' }], source },
        { role: 'assistant', parts: [], calls: [{ id: 'c1.1', tool: 'write', args: undefined, argsText: '{"path":"a.md","content":"one' }, { id: 'c1.2', tool: 'read', args: ['a.md'] }, { id: 'c1.3', tool: 'look', args: null }], source },
        ...['c1.1', 'c1.2', 'c1.3'].map((call) => ({ role: 'tool', call, ok: false, parts: [{ type: 'text', text: 'Not run.' }], source }) as const),
      ]),
      new AbortController().signal,
      () => {},
    );
    expect(sent).toHaveLength(1);
    const given: unknown[] = [];
    JSON.stringify(sent[0]!.body, (name, value: unknown) => {
      if (name === 'arguments') given.push(JSON.parse(value as string));
      if (name === 'input' && protocol === 'anthropic') given.push(value);
      if (name === 'args') given.push(value);
      return value;
    });
    expect(given).toEqual([{ as_written: '{"path":"a.md","content":"one' }, { as_written: '["a.md"]' }, {}]);
  });

  it.each(['anthropic', 'openai', 'openai_responses', 'google-genai'] as const)('%s: a name the model made up goes back as one every service takes: refused for it once, every later question would be too', async (protocol) => {
    // What services say they take, and check in the calls of earlier answers as well.
    const takes = /^[a-zA-Z_][a-zA-Z0-9_-]{0,63}$/;
    const namesIn = (body: unknown): string[] => {
      const names: string[] = [];
      const read = (value: unknown, of = ''): void => {
        if (typeof value !== 'object' || value === null) return;
        const one = value as Record<string, unknown>;
        if (typeof one['name'] === 'string' && (['function', 'functionCall', 'functionResponse'].includes(of) || one['type'] === 'tool_use' || one['type'] === 'function_call')) names.push(one['name']);
        for (const [name, within] of Object.entries(one)) read(within, Array.isArray(value) ? of : name);
      };
      read(body);
      return names;
    };
    const sent: unknown[] = [];
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
      const body: unknown = await new Request(...args).json();
      sent.push(body);
      const wrong = namesIn(body).find((name) => !takes.test(name));
      return wrong === undefined ? json(401, { error: { message: 'names taken' } })() : json(400, { error: { message: `Invalid name: '${wrong}' does not match the pattern` } })();
    });
    const made = ['browser.open', 'multi_tool_use.parallel', '', '1st', '工具', `mcp.${'x'.repeat(80)}`, 'shell'];
    const { model } = connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'conf-key' }, instant);
    const asked = request([
      { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Open it.' }], source },
      { role: 'assistant', parts: [], calls: made.map((tool, at) => ({ id: `c1.${String(at)}`, tool, args: {} })), source },
      ...made.map((tool, at) => ({ role: 'tool', call: `c1.${String(at)}`, ok: false, parts: [{ type: 'text', text: `There is no tool named ${tool}.` }], source }) as const),
    ]);
    expect(await model.ask(asked, new AbortController().signal, () => {})).toMatchObject({ kind: 'key' });
    const names = namesIn(sent[0]);
    expect(names).toContain('browser_open');
    expect(names).toContain('shell');
    // Only the name: what it was called by is still in the result, and in the record.
    expect(JSON.stringify(sent[0])).toContain('There is no tool named browser.open.');
    expect(asked.messages[1]).toMatchObject({ calls: made.map((tool) => ({ tool })) });
  });

  it.each(['anthropic', 'openai', 'openai_responses', 'google-genai'] as const)('%s: half a character, where a long text was cut, does not leave: a request with one in it is refused', async (protocol) => {
    const sent = network([json(401, { error: { message: 'no' } })]);
    const { model } = connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'conf-key' }, instant);
    const [start, end] = ['\ud83d', '\ude00'];
    await model.ask(
      {
        system: `System ${start}`,
        here: `Here ${start}`,
        tools: [{ name: 'find', description: `Finds ${start}`, parameters: { type: 'object', properties: {} } }],
        messages: [
          { role: 'user', who: 'person', parts: [{ type: 'text', text: `Find ${start}` }], source },
          { role: 'assistant', parts: [{ type: 'text', text: `Whole ${start}${end}, half ${end}` }], calls: [{ id: 'c1.1', tool: 'find', args: { what: `${start}`, deep: [{ in: `${end}` }] } }, { id: 'c1.2', tool: 'find', args: undefined, argsText: `{"what":"${start}` }], source },
          { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: `Found ${start}` }], source },
          { role: 'tool', call: 'c1.2', ok: false, parts: [{ type: 'text', text: 'Not run.' }], source },
        ],
      },
      new AbortController().signal,
      () => {},
    );
    // As the service reads it: the arguments of a call are, on two protocols, JSON inside the JSON.
    const texts: string[] = [];
    const read = (value: unknown, name = ''): void => {
      if (typeof value === 'string') {
        texts.push(value);
        if (name === 'arguments') read(JSON.parse(value));
      } else if (typeof value === 'object' && value !== null) for (const [key, one] of Object.entries(value)) read(one, key);
    };
    read(sent[0]!.body);
    expect(texts.filter((text) => /\p{Cs}/u.test(text))).toEqual([]);
    expect(texts.join('\n')).toContain(`Whole ${start}${end}, half \ufffd`);
  });
});

describe('what comes back', () => {
  it('words, thinking (with what must go back unchanged), calls, and what it cost', async () => {
    const { provider } = service([
      {
        parts: [
          { type: 'think', think: 'Hmm.', encrypted: 'sig' },
          { type: 'text', text: 'Running ' },
          { type: 'text', text: 'it.' },
          { type: 'function', id: 'x', name: 'shell', arguments: '{"command":"pnpm test"}' },
          { type: 'function', id: 'y', name: 'edit', arguments: '{"path":' },
        ],
        finish: 'tool_calls',
        usage: { inputOther: 100, output: 20, inputCacheRead: 900, inputCacheCreation: 5 },
      },
    ]);
    const live: ModelLive[] = [];
    const answer = await modelOf(provider, instant).ask(request(), new AbortController().signal, (event) => live.push(event));
    expect(answer).toMatchObject({
      said: [{ type: 'think', text: 'Hmm.', opaque: 'sig' }, { type: 'text', text: 'Running it.' }],
      calls: [{ tool: 'shell', args: { command: 'pnpm test' } }, { tool: 'edit', argsText: '{"path":' }],
      cost: { in: 100, out: 20, cacheRead: 900, cacheWrite: 5, model: 'scripted-model' },
      finish: 'calls',
    });
    expect(live.filter((event) => event.kind === 'delta')).toHaveLength(3);
  });

  it('several messages in one answer stay several, with what the service says each is; coming in, a blank line stands between them', async () => {
    const parts = (): StreamedMessagePart[] => [
      { type: 'text', text: 'Both ', phase: 'commentary' },
      { type: 'text', text: 'files.', phase: 'commentary' },
      { type: 'function', id: 'x', name: 'shell', arguments: '{}' },
      { type: 'think', think: 'Then the test.', after: 1 },
      { type: 'text', text: 'And the ', after: 1, _message: 2 },
      { type: 'text', text: 'test.', after: 1, _message: 2 },
      { type: 'text', text: '', phase: 'commentary', after: 1, _message: 2 },
    ];
    const said = [{ type: 'text', text: 'Both files.', phase: 'commentary' }, { type: 'think', text: 'Then the test.', after: 1 }, { type: 'text', text: 'And the test.', phase: 'commentary', after: 1 }];
    const live: ModelLive[] = [];
    const whole = service([{ parts: parts(), finish: 'tool_calls' }]);
    expect(await modelOf(whole.provider, instant).ask(request(), new AbortController().signal, (event) => live.push(event))).toMatchObject({ said, finish: 'calls' });
    expect(live.map((event) => (event.kind === 'delta' && event.part.type === 'text' ? event.part.text : '')).join('')).toBe('Both files.\n\nAnd the test.');
    // Stopped as the last of it came: the same, as far as it got.
    const controller = new AbortController();
    const stopped = service([async function* () { yield* parts(); controller.abort(); yield { type: 'text', text: ' never seen', after: 1, _message: 2 } as StreamedMessagePart; }]);
    const answer = await modelOf(stopped.provider, instant).ask(request(), controller.signal, () => {});
    expect('said' in answer ? answer.said : []).toEqual(said);
  });

  it('how long until the first thing came back, and the whole call', async () => {
    const { provider } = service([
      async function* () {
        await new Promise((done) => setTimeout(done, 40));
        yield { type: 'text', text: 'Late ' };
        await new Promise((done) => setTimeout(done, 40));
        yield { type: 'text', text: 'words.' };
      },
    ]);
    const answer = await modelOf(provider, instant).ask(request(), new AbortController().signal, () => undefined);
    if (!('cost' in answer) || answer.cost.firstMs === undefined || answer.cost.ms === undefined) throw new Error(`no times: ${JSON.stringify(answer)}`);
    expect(answer.cost.firstMs).toBeGreaterThanOrEqual(35);
    expect(answer.cost.ms - answer.cost.firstMs).toBeGreaterThanOrEqual(35);
  });

  it('a call being written is told as it comes, and is no part of how long it thought', async () => {
    const { provider } = service([
      async function* () {
        yield { type: 'think', think: 'Let me write it.' };
        await new Promise((done) => setTimeout(done, 30));
        yield { type: 'function', id: 'w', name: 'write', arguments: null };
        for (const piece of ['{"path":"a.md",', '"content":"one\\n', 'two\\n"}']) {
          await new Promise((done) => setTimeout(done, 40));
          yield { type: 'tool_call_part', argumentsPart: piece };
        }
      },
    ]);
    const live: ModelLive[] = [];
    const answer = await modelOf(provider, instant).ask(request(), new AbortController().signal, (event) => live.push(event));
    expect(live.slice(1)).toEqual([
      { kind: 'writing', tool: 'write', lines: 1 },
      { kind: 'writing', tool: 'write', lines: 1, path: 'a.md' },
      { kind: 'writing', tool: 'write', lines: 2, path: 'a.md' },
      { kind: 'writing', tool: 'write', lines: 3, path: 'a.md' },
    ]);
    if (!('cost' in answer) || answer.cost.thinkMs === undefined || answer.cost.ms === undefined) throw new Error(`no times: ${JSON.stringify(answer)}`);
    expect(answer.cost.thinkMs).toBeGreaterThanOrEqual(25);
    expect(answer.cost.ms - answer.cost.thinkMs).toBeGreaterThanOrEqual(100);
  });

  it('cut by the output limit, or paused by the service: cut; withheld by a content filter: refused', async () => {
    const { provider } = service([
      { parts: [{ type: 'text', text: 'long' }], finish: 'truncated' },
      { parts: [{ type: 'text', text: 'searching' }], finish: 'paused' },
      { parts: [{ type: 'text', text: 'x' }], finish: 'filtered' },
    ]);
    const model = modelOf(provider, instant);
    const signal = new AbortController().signal;
    expect(await model.ask(request(), signal, () => {})).toMatchObject({ finish: 'cut' });
    expect(await model.ask(request(), signal, () => {})).toMatchObject({ finish: 'cut' });
    expect(await model.ask(request(), signal, () => {})).toMatchObject({ failure: 'refused' });
  });
});

describe('when it fails', () => {
  it('a broken connection is retried, and the person can see it', async () => {
    waits.length = 0;
    const { provider } = service([new APIConnectionError('socket hang up'), { parts: [{ type: 'text', text: 'back' }] }]);
    const live: ModelLive[] = [];
    const answer = await modelOf(provider, instant).ask(request(), new AbortController().signal, (event) => live.push(event));
    expect(answer).toMatchObject({ finish: 'end' });
    expect(waits).toEqual([1000]);
    expect(live.find((event) => event.kind === 'retry')).toMatchObject({ attempt: 1, inMs: 1000 });
  });

  it('what was asked in vain before the answer stays with it: how often, how long, why; an answer at once has none', async () => {
    const slow: RetryPolicy = { retries: 3, sleep: (ms) => new Promise((done) => setTimeout(done, ms / 50)) };
    const { provider } = service([new APIConnectionError('socket hang up'), new APIProviderRateLimitError('slow down', null, 'UNKNOWN', 1000), { parts: [{ type: 'text', text: 'back' }] }, { parts: [{ type: 'text', text: 'at once' }] }]);
    const model = modelOf(provider, slow);
    const late = await model.ask(request(), new AbortController().signal, () => {});
    // Two waits of 20 ms: in `before`, not in the time of the attempt that was answered.
    expect(late.cost?.before).toEqual({ tries: 2, ms: expect.any(Number) as unknown, why: 'rate' });
    expect(late.cost!.before!.ms).toBeGreaterThanOrEqual(38);
    expect(late.cost!.ms).toBeLessThan(late.cost!.before!.ms);
    expect((await model.ask(request(), new AbortController().signal, () => {})).cost).not.toHaveProperty('before');
  });

  it('after the last retry it fails honestly with the reason', async () => {
    const { provider } = service([new APIConnectionError('down'), new APIConnectionError('down'), new APIConnectionError('still down')]);
    // Of the kind that may pass later: said, so that work no one watches can try again then.
    expect(await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {})).toEqual({ failure: 'other', kind: 'unreachable', message: 'still down', transient: true, cost: { before: { tries: 2, ms: expect.any(Number) as unknown, why: 'unreachable' } } });
  });

  it('broken off for good, it comes with the last words that were on the screen', async () => {
    const breaks = (words: string) =>
      async function* (): AsyncGenerator<{ type: 'text'; text: string }> {
        yield { type: 'text', text: words };
        throw new APIConnectionError('socket hang up');
      };
    const { provider } = service([breaks('First try'), breaks('Second try, '), new APIConnectionError('down')]);
    expect(await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ failure: 'other', said: [{ type: 'text', text: 'Second try, ' }] });
  });

  it('a rate-limited key gives way to the next at once; the service\'s own wait is honoured', async () => {
    waits.length = 0;
    const rotating = service([new APIProviderRateLimitError('slow down'), { parts: [{ type: 'text', text: 'ok' }] }], 2);
    expect(await modelOf(rotating.provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    expect(waits).toEqual([]);
    const empty = service([new APIProviderRateLimitError('insufficient balance'), { parts: [{ type: 'text', text: 'ok' }] }], 2);
    expect(await modelOf(empty.provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    const waiting = service([new APIProviderRateLimitError('slow down', null, 'UNKNOWN', 7000), { parts: [{ type: 'text', text: 'ok' }] }]);
    await modelOf(waiting.provider, instant).ask(request(), new AbortController().signal, () => {});
    expect(waits).toEqual([7000]);
  });

  it('told to come back later than its attempts reach: not asked again before then, and when is said', async () => {
    waits.length = 0;
    const hours = service([new APIProviderRateLimitError('usage limit reached', null, 'UNKNOWN', 3 * 3600_000), { parts: [{ type: 'text', text: 'ok' }] }]);
    const before = Date.now();
    const ended = await modelOf(hours.provider, instant).ask(request(), new AbortController().signal, () => {});
    expect(ended).toMatchObject({ failure: 'other', kind: 'quota', transient: true, until: expect.any(String) as unknown });
    const until = Date.parse(('until' in ended ? ended.until : undefined) ?? '');
    expect(until).toBeGreaterThanOrEqual(before + 3 * 3600_000);
    expect(until).toBeLessThan(Date.now() + 3 * 3600_000 + 2000);
    expect(hours.sent).toHaveLength(1);
    expect(waits).toEqual([]);
    // Another key is asked all the same; a wait the attempts reach is waited in them, a minute at a time.
    const rotating = service([new APIProviderRateLimitError('usage limit reached', null, 'UNKNOWN', 3 * 3600_000), { parts: [{ type: 'text', text: 'ok' }] }], 2);
    expect(await modelOf(rotating.provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    const slow = (): Error => new APIProviderRateLimitError('slow down', null, 'UNKNOWN', 90_000);
    const twice = service([slow(), slow(), slow()]);
    expect(await modelOf(twice.provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ kind: 'rate', until: expect.any(String) as unknown });
    expect(waits).toEqual([60_000, 60_000]);
    // Of a wait within one attempt's there is nothing to say.
    const short = service([1, 2, 3].map(() => new APIProviderRateLimitError('slow down', null, 'UNKNOWN', 7000)));
    expect(await modelOf(short.provider, instant).ask(request(), new AbortController().signal, () => {})).not.toHaveProperty('until');
  });

  it('too long for the window is "full", told at once, never retried', async () => {
    const { provider, sent } = service([new APIContextOverflowError(400, 'prompt is too long')]);
    expect(await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {})).toEqual({ failure: 'full', kind: 'too-large', message: 'prompt is too long' });
    expect(sent).toHaveLength(1);
  });

  it('a key that is wrong is "unavailable"; a request the service rejects is "refused"; neither is retried', async () => {
    const { provider, sent } = service([new APIStatusError(401, 'bad key'), new APIStatusError(400, 'bad request')]);
    const model = modelOf(provider, instant);
    expect(await model.ask(request(), new AbortController().signal, () => {})).toEqual({ failure: 'unavailable', kind: 'key', message: 'bad key' });
    expect(await model.ask(request(), new AbortController().signal, () => {})).toEqual({ failure: 'refused', kind: 'request', message: 'bad request' });
    expect(sent).toHaveLength(2);
  });

  it('stopped while it wrote: what it had written comes back, marked stopped', async () => {
    const controller = new AbortController();
    const { provider } = service([
      async function* () {
        yield { type: 'text', text: 'The first ' } as StreamedMessagePart;
        yield { type: 'text', text: 'half' } as StreamedMessagePart;
        controller.abort();
        yield { type: 'text', text: ' never seen' } as StreamedMessagePart;
      },
    ]);
    const answer = await modelOf(provider, instant).ask(request(), controller.signal, () => {});
    expect(answer).toMatchObject({ finish: 'stopped', calls: [] });
    expect('said' in answer ? answer.said : []).toEqual([{ type: 'text', text: 'The first half' }]);
  });

  it('stopped after the thinking was signed: the signature, which comes in a later piece, is kept', async () => {
    const controller = new AbortController();
    const { provider } = service([
      async function* () {
        yield { type: 'think', think: 'Let me ' } as StreamedMessagePart;
        yield { type: 'think', think: 'look.' } as StreamedMessagePart;
        yield { type: 'think', think: '', encrypted: 'sig' } as StreamedMessagePart;
        yield { type: 'text', text: 'I will' } as StreamedMessagePart;
        controller.abort();
        yield { type: 'text', text: ' never seen' } as StreamedMessagePart;
      },
    ]);
    const answer = await modelOf(provider, instant).ask(request(), controller.signal, () => {});
    expect('said' in answer ? answer.said : []).toEqual([{ type: 'think', text: 'Let me look.', opaque: 'sig' }, { type: 'text', text: 'I will' }]);
  });

  it('stopped after several blocks of thinking: each keeps its own words and signature, a hidden one its own too', async () => {
    const controller = new AbortController();
    const { provider } = service([
      async function* () {
        yield { type: 'think', think: 'One. ' } as StreamedMessagePart;
        yield { type: 'think', think: '', encrypted: 'sig 1' } as StreamedMessagePart;
        yield { type: 'think', think: 'Two.' } as StreamedMessagePart;
        yield { type: 'think', think: '', encrypted: 'sig 2' } as StreamedMessagePart;
        yield { type: 'think', think: '', encrypted: 'hidden' } as StreamedMessagePart;
        yield { type: 'text', text: 'I will' } as StreamedMessagePart;
        controller.abort();
        yield { type: 'text', text: ' never seen' } as StreamedMessagePart;
      },
    ]);
    const answer = await modelOf(provider, instant).ask(request(), controller.signal, () => {});
    expect('said' in answer ? answer.said : []).toEqual([{ type: 'think', text: 'One. ', opaque: 'sig 1' }, { type: 'think', text: 'Two.', opaque: 'sig 2' }, { type: 'think', text: '', opaque: 'hidden' }, { type: 'text', text: 'I will' }]);
  });
});

describe('when nothing is reached', () => {
  const name = (): Error => Object.assign(new APIConnectionError('Connection error.'), { cause: Object.assign(new Error('getaddrinfo ENOTFOUND service.example'), { code: 'ENOTFOUND' }) });
  const ok: Reply = { parts: [{ type: 'text', text: 'Here.' }] };
  /** As a turn asks: the person can end each wait. */
  const watched = async (replies: Reply[], waiting: (askNow: () => void) => void = () => undefined, policy = instant) => {
    waits.length = 0;
    const live: ModelLive[] = [];
    const { provider, sent } = service(replies);
    const outcome = await modelOf(provider, policy).ask(request(), new AbortController().signal, (event) => live.push(event), waiting);
    return { outcome, sent, retries: live.flatMap((event) => (event.kind === 'retry' ? [event] : [])) };
  };

  it('a turn waits for the network, calmly, far past the retries, and goes on when it is back; since when is told all the while', async () => {
    const before = Date.now();
    const { outcome, sent, retries } = await watched([...Array.from({ length: 9 }, name), ok]);
    expect(outcome).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'Here.' }], cost: { before: { tries: 9, why: 'unreachable' } } });
    expect(sent).toHaveLength(10);
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000, 30_000]);
    // No number it ends at: it is not one of so many.
    expect(retries.map(({ attempt, of, why }) => [attempt, of, why])).toEqual(waits.map((_, n) => [n + 1, undefined, 'unreachable']));
    const since = new Set(retries.map((one) => one.since));
    expect(since.size).toBe(1);
    expect(Date.parse([...since][0]!)).toBeGreaterThanOrEqual(before);
  });

  it('after ten minutes of waiting it ends, saying since when; waits the person cut short do not count', async () => {
    const never = Array.from({ length: 200 }, name);
    const { outcome, retries } = await watched([...never]);
    expect(waits.reduce((sum, ms) => sum + ms, 0)).toBeGreaterThanOrEqual(600_000);
    expect(waits.reduce((sum, ms) => sum + ms, 0)).toBeLessThan(631_000);
    expect(outcome).toMatchObject({ failure: 'other', kind: 'unreachable', transient: true, since: retries[0]!.since, message: 'Connection error. (getaddrinfo ENOTFOUND service.example)' });
    let pressed = 0;
    const patient = await watched([...never.slice(0, 60), ok], (askNow) => ((pressed += 1) <= 50 ? askNow() : undefined));
    expect(patient.outcome).toMatchObject({ finish: 'end' });
    expect(patient.sent).toHaveLength(61);
  });

  it('what the service answered in between counts as ever, and the time before it does not', async () => {
    const fails = (): Error => new APIStatusError(500, 'internal error');
    const { outcome, sent, retries } = await watched([name(), name(), name(), fails(), name(), fails(), name(), fails(), ok]);
    expect(outcome).toMatchObject({ failure: 'other', kind: 'service' });
    expect(outcome).not.toHaveProperty('since');
    expect(sent).toHaveLength(8);
    expect(retries.map(({ attempt, of }) => [attempt, of])).toEqual([[1, undefined], [2, undefined], [3, undefined], [1, 2], [1, undefined], [2, 2], [1, undefined]]);
  });

  it('a busy service, or a limit by the minute, is waited for as the network is, past the retries; each session a little longer than another', async () => {
    const busy = (): Error => new APIStatusError(529, 'overloaded');
    const often = (): Error => new APIProviderRateLimitError('Rate limit reached for requests per minute');
    for (const [one, why] of [[busy, 'overloaded'], [often, 'rate']] as const) {
      const { outcome, retries } = await watched([...Array.from({ length: 8 }, one), ok]);
      expect(outcome, why).toMatchObject({ finish: 'end' });
      expect(waits, why).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000, 30_000]);
      expect(retries.every((each) => each.since !== undefined && each.of === undefined && each.why === why), why).toBe(true);
    }
    // A minute's limit with the network gone in between is one wait.
    expect((await watched([often(), name(), often(), name(), name(), often(), name(), ok])).outcome).toMatchObject({ finish: 'end' });
    await watched([...Array.from({ length: 3 }, busy), name(), ok], undefined, { ...instant, spread: () => 1 });
    expect(waits).toEqual([1250, 2500, 5000, 8000]);
    // Not without end; and where no one waits beside it, the retries alone.
    const never = await watched(Array.from({ length: 200 }, busy));
    expect(never.outcome).toMatchObject({ failure: 'other', kind: 'overloaded', transient: true });
    expect(waits.reduce((sum, ms) => sum + ms, 0)).toBeLessThan(631_000);
    const small = service(Array.from({ length: 50 }, busy));
    expect(await modelOf(small.provider, instant).ask(request(), new AbortController().signal, () => undefined)).toMatchObject({ kind: 'overloaded' });
    expect(small.sent).toHaveLength(3);
  });

  it('several keys, all of them at their limit: each is tried, and then it waits', async () => {
    waits.length = 0;
    const { provider, sent } = service([...Array.from({ length: 20 }, () => new APIProviderRateLimitError('Too many requests')), ok]);
    const keys: ChatProvider = { ...provider, withThinking: () => keys, rotateApiKey: () => true };
    expect(await modelOf(keys, instant).ask(request(), new AbortController().signal, () => undefined, () => undefined)).toMatchObject({ finish: 'end' });
    expect(sent).toHaveLength(21);
    expect(waits.length).toBeGreaterThan(5);
  });

  it('a key whose limit is over again is come back to while another is still at its own', async () => {
    waits.length = 0;
    const { provider } = service([]);
    const passed = (): number => waits.reduce((sum, ms) => sum + ms, 0);
    const ring = createKeyRing(['first', 'second'], { now: passed });
    const keys: ChatProvider = {
      ...provider,
      withThinking: () => keys,
      rotateApiKey: () => {
        const was = ring.current()!;
        if (!ring.rotate() || ring.current() === was) return false;
        ring.markCooldown(was, 30_000);
        return true;
      },
      // The first is at its limit for this minute, the second for today.
      generate: async (...asked) => {
        if (ring.current() === 'second' || passed() < 60_000) throw new APIProviderRateLimitError('Rate limit reached');
        return service([ok]).provider.generate(...asked);
      },
    };
    expect(await modelOf(keys, instant).ask(request(), new AbortController().signal, () => undefined, () => undefined)).toMatchObject({ finish: 'end' });
    expect(passed()).toBeLessThan(180_000);
  });

  it('an answer broken off counts among the retries, however long the network was away before and after', async () => {
    const breaks = (): Reply => async function* () {
      yield { type: 'text', text: 'Half' };
      throw new APIConnectionError('socket hang up');
    };
    const { outcome, sent } = await watched([breaks(), name(), name(), name(), breaks(), name(), breaks(), ok]);
    expect(outcome).toMatchObject({ failure: 'other', kind: 'unreachable', said: [{ type: 'text', text: 'Half' }] });
    expect(outcome).not.toHaveProperty('since');
    expect(sent).toHaveLength(7);
  });

  it('a request that stood for long before it was cut had reached something: it counts among the retries', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const stood = Array.from({ length: 5 }, name);
      const { provider, sent } = service(stood);
      const slow: ChatProvider = { ...provider, withThinking: () => slow, generate: async (...asked) => (vi.setSystemTime(Date.now() + 60_000), provider.generate(...asked)) };
      const outcome = await modelOf(slow, instant).ask(request(), new AbortController().signal, () => undefined, () => undefined);
      expect(outcome).toMatchObject({ failure: 'other', kind: 'unreachable' });
      expect(sent).toHaveLength(3);
    } finally {
      vi.useRealTimers();
    }
  });

  it('stopped while it waits: at once; a question no one waits beside has the retries alone', async () => {
    const controller = new AbortController();
    const { provider, sent } = service(Array.from({ length: 50 }, name));
    const stopping: RetryPolicy = { retries: 2, sleep: async () => (sent.length === 7 ? controller.abort() : undefined) };
    expect(await modelOf(provider, stopping).ask(request(), controller.signal, () => undefined, () => undefined)).toMatchObject({ finish: 'stopped', said: [] });
    expect(sent).toHaveLength(7);
    const small = service(Array.from({ length: 50 }, name));
    expect(await modelOf(small.provider, instant).ask(request(), new AbortController().signal, () => undefined)).toMatchObject({ kind: 'unreachable', transient: true });
    expect(small.sent).toHaveLength(3);
  });
});

// ---------------------------------------------------------------------------------------------------------------------
// Through the real protocol adapters: every request the SDKs make goes to `network` instead of the network.
// ---------------------------------------------------------------------------------------------------------------------

interface Sent {
  readonly url: string;
  readonly headers: Readonly<Record<string, string>>;
  readonly body: Record<string, unknown>;
}

/** Replies to the SDKs' requests in order (the last reply repeats), and remembers each request. */
function network(replies: readonly (() => Response)[]): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
    const request = new Request(...args);
    const body = request.method === 'GET' ? {} : ((await request.clone().json()) as Record<string, unknown>);
    sent.push({ url: request.url, headers: Object.fromEntries(request.headers), body });
    const reply = replies[Math.min(sent.length - 1, replies.length - 1)];
    if (reply === undefined) throw new Error('no reply');
    return reply();
  });
  return sent;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => (): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });

/** Server-sent events; `event` names the event (the Anthropic protocol does), else only `data:` lines. */
const sse = (events: readonly ({ readonly event?: string; readonly data: unknown } | string)[]) => (): Response =>
  new Response(
    events.map((one) => (typeof one === 'string' ? `data: ${one}\n\n` : `${one.event === undefined ? '' : `event: ${one.event}\n`}data: ${JSON.stringify(one.data)}\n\n`)).join(''),
    { status: 200, headers: { 'content-type': 'text/event-stream' } },
  );

/** An OpenAI-compatible chat stream: the words, then the finish reason, then the usage. */
const chat = (text: string, finish: string, usage = { prompt_tokens: 100, completion_tokens: 20 }) =>
  sse([
    { data: { id: 'c1', model: 'served-model', choices: [{ index: 0, delta: { content: text }, finish_reason: null }] } },
    { data: { id: 'c1', choices: [{ index: 0, delta: {}, finish_reason: finish }] } },
    { data: { id: 'c1', choices: [], usage } },
    '[DONE]',
  ]);

const anthropicEvents = (stopReason: string, text = 'ok') => [
  { event: 'message_start', data: { type: 'message_start', message: { id: 'msg_1', model: 'served-model', usage: { input_tokens: 120, output_tokens: 1 } } } },
  { event: 'content_block_start', data: { type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } } },
  { event: 'content_block_delta', data: { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } } },
  { event: 'content_block_stop', data: { type: 'content_block_stop', index: 0 } },
  { event: 'message_delta', data: { type: 'message_delta', delta: { stop_reason: stopReason }, usage: { output_tokens: 7 } } },
  { event: 'message_stop', data: { type: 'message_stop' } },
];

const ask = (connection: Connection, signal = new AbortController().signal, live: (event: ModelLive) => void = () => {}) =>
  connect(connection, instant).model.ask(request([{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi.' }], source }]), signal, live);

describe('a connection uses only what the person configured', () => {
  // Every variable the four SDKs read (their sources under node_modules), set to values a request must never carry.
  const ENVIRONMENT: Record<string, string> = {
    OPENAI_API_KEY: 'env-key',
    OPENAI_ADMIN_KEY: 'env-admin-key',
    OPENAI_BASE_URL: 'https://env.invalid/v1',
    OPENAI_ORG_ID: 'env-org',
    OPENAI_PROJECT_ID: 'env-project',
    OPENAI_CUSTOM_HEADERS: 'X-From-Env: env-header\nAuthorization: Bearer env-header-key',
    ANTHROPIC_API_KEY: 'env-key',
    ANTHROPIC_AUTH_TOKEN: 'env-token',
    ANTHROPIC_BASE_URL: 'https://env.invalid',
    ANTHROPIC_CUSTOM_HEADERS: 'X-From-Env: env-header\nX-Api-Key: env-header-key',
    ANTHROPIC_CONFIG_DIR: '/nonexistent/sccode-test-config',
    ANTHROPIC_PROFILE: 'env-profile',
    ANTHROPIC_FEDERATION_RULE_ID: 'env-rule',
    ANTHROPIC_ORGANIZATION_ID: 'env-org',
    ANTHROPIC_IDENTITY_TOKEN: 'env-identity',
    GOOGLE_API_KEY: 'env-key',
    GEMINI_API_KEY: 'env-key',
    GOOGLE_GEMINI_BASE_URL: 'https://env.invalid/',
    GOOGLE_VERTEX_BASE_URL: 'https://env.invalid/',
    GOOGLE_GENAI_USE_VERTEXAI: 'true',
    GOOGLE_CLOUD_PROJECT: 'env-project',
    GOOGLE_CLOUD_LOCATION: 'env-location',
  };
  const unauthorized = json(401, { error: { code: 401, message: 'no', status: 'UNAUTHENTICATED', type: 'authentication_error' } });
  const fromEnvironment = (sent: Sent): string[] =>
    Object.entries(sent.headers).filter(([name, value]) => name === 'x-from-env' || value.includes('env-')).map(([name]) => name);

  it.each([
    { protocol: 'openai', base: 'https://conf.example/v1', url: 'https://conf.example/v1/chat/completions', key: ['authorization', 'Bearer conf-key'] },
    { protocol: 'openai_responses', base: 'https://conf.example/v1', url: 'https://conf.example/v1/responses', key: ['authorization', 'Bearer conf-key'] },
    { protocol: 'anthropic', base: 'https://conf.example', url: 'https://conf.example/v1/messages', key: ['x-api-key', 'conf-key'] },
    { protocol: 'google-genai', base: 'https://conf.example/', url: 'https://conf.example/v1beta/models/m:streamGenerateContent', key: ['x-goog-api-key', 'conf-key'] },
  ] as const)('$protocol: the configured key and address, nothing from the environment', async ({ protocol, base, url, key }) => {
    for (const [name, value] of Object.entries(ENVIRONMENT)) vi.stubEnv(name, value);
    const sent = network([unauthorized]);
    expect(await ask({ protocol, model: 'm', baseUrl: base, key: 'conf-key' })).toMatchObject({ failure: 'unavailable' });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url.startsWith(url)).toBe(true);
    expect(sent[0]?.headers[key[0]]).toBe(key[1]);
    expect(fromEnvironment(sent[0]!)).toEqual([]);
    if (protocol === 'anthropic') expect(sent[0]?.headers['authorization']).toBeUndefined();
  });

  // The clients of these two add the version themselves; people write it, and settings kept earlier may have it.
  it.each([
    { protocol: 'anthropic', bases: ['https://conf.example/v1', 'https://conf.example/v1/'], url: 'https://conf.example/v1/messages' },
    { protocol: 'anthropic', bases: ['https://conf.example/api/v1', 'https://conf.example/api/', 'https://conf.example/api'], url: 'https://conf.example/api/v1/messages' },
    { protocol: 'google-genai', bases: ['https://conf.example/v1beta', 'https://conf.example/v1beta/', 'https://conf.example/v1'], url: 'https://conf.example/v1beta/models/m:streamGenerateContent' },
  ] as const)('$protocol: an address with the version at its end goes where the one without it does: $url', async ({ protocol, bases, url }) => {
    const sent = network([unauthorized]);
    for (const baseUrl of bases) await ask({ protocol, model: 'm', baseUrl, key: 'conf-key' });
    expect(sent.map((one) => one.url.split('?')[0])).toEqual(bases.map(() => url));
  });

  it.each([
    { protocol: 'openai', url: 'https://api.openai.com/v1/chat/completions' },
    { protocol: 'openai_responses', url: 'https://api.openai.com/v1/responses' },
    { protocol: 'anthropic', url: 'https://api.anthropic.com/v1/messages' },
    { protocol: 'google-genai', url: 'https://generativelanguage.googleapis.com/v1beta/models/m:streamGenerateContent' },
  ] as const)('$protocol: without a key no key is sent, and the address is the protocol\'s own', async ({ protocol, url }) => {
    for (const [name, value] of Object.entries(ENVIRONMENT)) vi.stubEnv(name, value);
    const sent = network([unauthorized]);
    expect(await ask({ protocol, model: 'm' })).toMatchObject({ failure: 'unavailable' });
    expect(sent).toHaveLength(1);
    expect(sent[0]?.url.startsWith(url)).toBe(true);
    expect(sent[0]?.headers['authorization']).toBeUndefined();
    expect(sent[0]?.headers['x-api-key']).toBeUndefined();
    // The Google SDK always writes its key header; without a key it carries nothing.
    expect(sent[0]?.headers['x-goog-api-key'] ?? '').toBe('');
    expect(fromEnvironment(sent[0]!)).toEqual([]);
  });
});

describe('what is told of the project and the conversation', () => {
  it.each(['anthropic', 'openai'] as const)('%s: a message of its own before the conversation, the system text without it', async (protocol) => {
    const sent = network([json(401, { error: { message: 'no' } })]);
    const { model } = connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'conf-key' }, instant);
    await model.ask({ system: 'Every one.', here: '# Now\n\n- Today.', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi.' }], source }] }, new AbortController().signal, () => {});
    const { system, messages } = sent[0]!.body as { system?: unknown; messages: { role: string; content: unknown }[] };
    const text = (content: unknown): string => (typeof content === 'string' ? content : (content as { text: string }[]).map((part) => part.text).join(''));
    if (protocol === 'anthropic') expect(text(system)).toBe('Every one.');
    const said = messages.map((message) => [message.role, text(message.content)]);
    if (protocol === 'anthropic') expect(said).toEqual([['user', '<sccode># Now\n\n- Today.</sccode>'], ['user', 'Hi.']]);
    else expect(said).toEqual([['system', 'Every one.'], ['user', '<sccode># Now\n\n- Today.</sccode>\n\nHi.']]);
  });

  it('openai: never two of the person\'s messages in a row, which some models refuse; what was sent stays the front of what is sent next', async () => {
    const sent = network([json(401, { error: { message: 'no' } })]);
    const { model } = connect({ protocol: 'openai', model: 'm', baseUrl: 'https://conf.example', key: 'conf-key' }, instant);
    const person = (text: string) => ({ role: 'user', who: 'person', parts: [{ type: 'text', text }], source }) as const;
    const messages = [person('One.'), { role: 'assistant', parts: [{ type: 'think', text: 'Stopped while thinking' }], calls: [], source }, { ...person('News.'), who: 'app' }, person('Two.')] as const;
    for (const length of [1, 4]) await model.ask(request(messages.slice(0, length)), new AbortController().signal, () => {});
    const told = sent.map(({ body }) => (body as { messages: { role: string; content: string | { text: string }[] }[] }).messages.map(({ role, content }) => [role, typeof content === 'string' ? content : content.map((part) => part.text).join('')]));
    expect(told[1]!.map(([role]) => role)).toEqual(told[0]!.map(([role]) => role));
    expect(told[0]!.at(-1)![1]).toBe('One.');
    expect(told[1]!.at(-1)![1]).toBe('One.\n\n<sccode>News.</sccode>\n\nTwo.');
  });
});

describe('what a service says of its messages', () => {
  const earlier: Said[] = [
    { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Fix the login.' }], source },
    {
      role: 'assistant',
      parts: [{ type: 'text', text: 'I read both.', phase: 'commentary' }, { type: 'text', text: 'Now the test.', phase: 'commentary', after: 1 }],
      calls: [{ id: 'c1.1', tool: 'read', args: { path: 'a' } }, { id: 'c1.2', tool: 'read', args: { path: 'b' } }],
      source,
    },
    { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: 'A' }], source },
    { role: 'tool', call: 'c1.2', ok: true, parts: [{ type: 'text', text: 'B' }], source },
  ];
  const bodyOf = async (connection: Connection): Promise<Record<string, unknown>> => {
    const sent = network([json(400, { error: { message: 'no' } })]);
    await connect(connection, instant).model.ask(request(earlier), new AbortController().signal, () => {});
    return sent[0]!.body;
  };

  it('goes back over the interface that has a place for it, each message and call where it stood', async () => {
    const input = (await bodyOf({ protocol: 'openai_responses', model: 'gpt-5.6', key: 'k' }))['input'] as Record<string, unknown>[];
    expect(input.slice(2).map((one) => [one['type'], one['phase'] ?? one['call_id']])).toEqual([
      ['message', 'commentary'],
      ['function_call', 'c1_1'],
      ['message', 'commentary'],
      ['function_call', 'c1_2'],
      ['function_call_output', 'c1_1'],
      ['function_call_output', 'c1_2'],
    ]);
  });

  it('and nowhere else: the others would refuse a field they do not know', async () => {
    for (const protocol of ['openai', 'anthropic', 'google-genai'] as const) {
      const body = JSON.stringify(await bodyOf({ protocol, model: 'm', baseUrl: 'https://conf.example/v1', key: 'k' }));
      expect(body).toContain('Now the test.');
      expect(body).not.toMatch(/commentary|phase|"after"/);
    }
  });
});

describe('a service that says the key back', () => {
  it.each(['openai', 'openai_responses', 'anthropic', 'google-genai'] as const)('%s: what failed is told without it, the attempts told live as well', async (protocol) => {
    const key = 'sk-0123456789abcdef7f2a';
    network([json(500, { error: { message: `upstream: key ${key} is busy` } }), json(401, { error: { code: 401, message: `Incorrect API key provided: ${key}`, status: 'UNAUTHENTICATED' } })]);
    const told: unknown[] = [];
    const answer = await connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key }, { retries: 1, sleep: async () => undefined }).model.ask(request([{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi.' }], source }]), new AbortController().signal, (event) => told.push(event));
    expect(answer).toMatchObject({ failure: 'unavailable', message: expect.stringContaining('provided: ····') });
    expect(told).toHaveLength(1);
    expect(JSON.stringify([answer, told])).not.toContain(key);
  });

  it('nor the start of it, where long words are cut', async () => {
    const key = 'sk-0123456789abcdef7f2a';
    network([json(401, { error: { message: `${'x'.repeat(585)} ${key} is not known` } })]);
    const answer = await ask({ protocol: 'openai', model: 'm', baseUrl: 'https://conf.example/v1', key });
    expect(answer).toMatchObject({ failure: 'unavailable', message: expect.not.stringContaining('sk-') });
  });
});

describe('too long for the window: "full", told at once, never retried', () => {
  it.each([
    {
      name: 'a 400 saying the input and max_tokens exceed the context limit',
      connection: { protocol: 'anthropic', model: 'm', key: 'k' },
      reply: json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'input length and `max_tokens` exceed context limit: 197000 + 21333 > 200000, decrease input length or `max_tokens` and try again' } }),
    },
    {
      name: '"Range of input length should be [1, N]"',
      connection: { protocol: 'openai', model: 'm', key: 'k' },
      reply: json(400, { error: { message: 'Range of input length should be [1, 129024]', type: 'invalid_request_error', code: 'invalid_parameter_error' } }),
    },
    {
      name: 'Chinese wording ("Prompt 超长")',
      connection: { protocol: 'openai', model: 'm', key: 'k' },
      reply: json(400, { error: { code: '1261', message: 'Prompt 超长' } }),
    },
    {
      name: 'Chinese wording ("输入内容超出最大长度")',
      connection: { protocol: 'openai', model: 'm', key: 'k' },
      reply: json(400, { error: { message: '输入内容超出最大长度限制', type: 'invalid_request_error' } }),
    },
    {
      name: 'an error inside a stream already open, with overflow wording',
      connection: { protocol: 'openai', model: 'm', key: 'k' },
      reply: sse([
        { data: { id: 'c1', choices: [{ index: 0, delta: { content: 'Part' }, finish_reason: null }] } },
        { data: { error: { message: 'This model\'s maximum context length is 8192 tokens. However, your messages resulted in 9000 tokens.', type: 'invalid_request_error' } } },
      ]),
    },
    {
      name: 'an error inside a stream already open, with only the overflow code',
      connection: { protocol: 'openai', model: 'm', key: 'k' },
      reply: sse([{ data: { error: { message: 'request rejected', code: 'context_length_exceeded' } } }]),
    },
    {
      name: 'an error event inside an Anthropic stream, with overflow wording',
      connection: { protocol: 'anthropic', model: 'm', key: 'k' },
      reply: sse([
        anthropicEvents('end_turn')[0]!,
        { event: 'error', data: { type: 'error', error: { type: 'invalid_request_error', message: 'prompt is too long: 210000 tokens > 200000 maximum' } } },
      ]),
    },
  ] as const)('$name', async ({ connection, reply }) => {
    const sent = network([reply]);
    expect(await ask(connection)).toMatchObject({ failure: 'full' });
    expect(sent).toHaveLength(1);
  });
});

describe('how the answer ended', () => {
  it('a stream that ended with nothing and without saying it was done is a broken connection: retried', async () => {
    waits.length = 0;
    const { provider, sent } = service([{ parts: [], finish: null }, { parts: [{ type: 'text', text: 'whole' }] }]);
    const answer = await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {});
    expect(answer).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'whole' }] });
    expect(sent).toHaveLength(2);
    expect(waits).toEqual([1000]);
  });

  it('words with no finish reason twice running (a compatible service that never sends one) are taken as the answer', async () => {
    const unmarked = { parts: [{ type: 'text' as const, text: 'All of it.' }], finish: null };
    const { provider, sent } = service([unmarked, unmarked]);
    expect(await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'All of it.' }] });
    expect(sent).toHaveLength(2);
  });

  it('a stream that keeps ending with nothing fails as "other" after the last retry', async () => {
    const { provider, sent } = service([{ parts: [], finish: null }, { parts: [], finish: null }, { parts: [], finish: null }]);
    expect(await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ failure: 'other' });
    expect(sent).toHaveLength(3);
  });

  it.each(['insufficient_system_resource', 'network_error', 'error', 'repeat'])('the service reports its own failure ("%s"): retried, then "other" with what the last request cost', async (reason) => {
    const sent = network([chat('par', reason)]);
    expect(await ask({ protocol: 'openai', model: 'm', key: 'k' })).toMatchObject({ failure: 'other', cost: { in: 100, out: 20 } });
    expect(sent).toHaveLength(3);
  });

  it('the service reports its own failure once, then answers', async () => {
    const sent = network([chat('par', 'network_error'), chat('Done.', 'stop')]);
    expect(await ask({ protocol: 'openai', model: 'm', key: 'k' })).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'Done.' }] });
    expect(sent).toHaveLength(2);
  });

  it('the service breaks an answer off that says the same over and over: it is no end, and is asked for again', async () => {
    const sent = network([chat('Three are done, two are left. Now the fourth. Now the fourth. Now the', 'repeat'), chat('All five are done.', 'stop')]);
    expect(await ask({ protocol: 'openai', model: 'm', key: 'k' })).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'All five are done.' }] });
    expect(sent).toHaveLength(2);
  });

  it('a piece with nothing in it (`null`) in a stream is passed over', async () => {
    const delta = (content: string, finish_reason: string | null = null) => ({ data: { id: 'c1', choices: [{ index: 0, delta: { content }, finish_reason }] } });
    const sent = network([sse([{ data: null }, delta('It '), { data: null }, delta('works.'), delta('', 'stop'), { data: null }, '[DONE]'])]);
    expect(await ask({ protocol: 'openai', model: 'm', key: 'k' })).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'It works.' }] });
    expect(sent).toHaveLength(1);
  });

  it('a content-safety finish ("sensitive") is "refused"', async () => {
    const sent = network([chat('par', 'sensitive')]);
    expect(await ask({ protocol: 'openai', model: 'm', key: 'k' })).toMatchObject({ failure: 'refused', cost: { in: 100, out: 20 } });
    expect(sent).toHaveLength(1);
  });

  it.each([
    { connection: { protocol: 'openai', model: 'm', key: 'k' }, reply: chat('par', 'model_context_window_exceeded') },
    { connection: { protocol: 'anthropic', model: 'm', key: 'k' }, reply: sse(anthropicEvents('model_context_window_exceeded')) },
  ] as const)('the context window ran out while it wrote ($connection.protocol): "full"', async ({ connection, reply }) => {
    const sent = network([reply]);
    expect(await ask(connection)).toMatchObject({ failure: 'full' });
    expect(sent).toHaveLength(1);
  });

  it('a call the service could not read: asked again, and "other", saying so, when it never can', async () => {
    const unread = sse([{ data: { candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'MALFORMED_FUNCTION_CALL' }], usageMetadata: { promptTokenCount: 50, candidatesTokenCount: 3 } } }]);
    const fine = sse([{ data: { candidates: [{ content: { role: 'model', parts: [{ text: 'Done.' }] }, finishReason: 'STOP' }] } }]);
    const once = network([unread, fine]);
    expect(await ask({ protocol: 'google-genai', model: 'm', key: 'k' })).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'Done.' }] });
    expect(once).toHaveLength(2);
    const never = network([unread]);
    expect(await ask({ protocol: 'google-genai', model: 'm', key: 'k' })).toMatchObject({ failure: 'other', kind: 'service', transient: true, message: expect.stringMatching(/call the service could not read/) as unknown, cost: { in: 50, out: 3 } });
    expect(never).toHaveLength(3);
  });

  it('a finish reason this layer does not know is taken as the end of the answer, not retried: the failing ones are all named', async () => {
    const sent = network([chat('All of it.', 'mystery_reason')]);
    expect(await ask({ protocol: 'openai', model: 'm', key: 'k' })).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'All of it.' }] });
    expect(sent).toHaveLength(1);
  });
});

describe.each(['anthropic', 'openai', 'openai_responses', 'google-genai'] as const)('%s: a whole body, with status 200, where a stream was asked for', (protocol) => {
  const answered = async (body: unknown) => {
    waits.length = 0;
    const sent = network([json(200, body)]);
    return { ended: await ask({ protocol, model: 'm', baseUrl: 'https://conf.example/v1', key: 'k' }), times: sent.length };
  };

  it('its error is told in the words of the service, and it is not asked again', async () => {
    const { ended, times } = await answered({ error: { message: 'Insufficient balance, please top up', code: 'insufficient_quota' } });
    expect(ended).toMatchObject({ failure: 'other', kind: 'quota', message: 'insufficient_quota: Insufficient balance, please top up' });
    expect([times, waits]).toEqual([1, []]);
    expect(ended).not.toHaveProperty('transient');
  });

  it('also one that calls it no error, and one whose words are of no known kind', async () => {
    expect(await answered({ code: 1113, msg: '您的账户已欠费，请充值后重试' })).toMatchObject({ ended: { kind: 'quota', message: expect.stringContaining('您的账户已欠费') as unknown }, times: 1 });
    expect(await answered({ error: 'This group has no channel.' })).toMatchObject({ ended: { message: 'This group has no channel.' }, times: 1 });
  });

  it('one that says it may pass is asked again', async () => {
    expect(await answered({ error: { message: 'Overloaded', code: 503 } })).toMatchObject({ ended: { kind: 'overloaded', message: '503 · Overloaded', transient: true }, times: 3 });
    expect(await answered({ error: { message: 'The one behind this timed out' } })).toMatchObject({ ended: { message: 'The one behind this timed out', transient: true }, times: 3 });
  });
});

describe('chat: services that speak it in their own way', () => {
  it('a stream that calls itself one JSON body is read as the stream it is', async () => {
    const sent = network([() => new Response(chat('Here.', 'stop')().body, { status: 200, headers: { 'content-type': 'application/json' } })]);
    expect(await ask({ protocol: 'openai', model: 'm', baseUrl: 'https://conf.example/v1', key: 'k' })).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'Here.' }] });
    expect(sent).toHaveLength(1);
  });

  const chunks = (...choices: unknown[]) => sse([...choices.map((choice) => ({ data: { id: 'c1', model: 'served-model', choices: [choice] } })), '[DONE]']);
  const askChat = () => ask({ protocol: 'openai', model: 'm', baseUrl: 'https://conf.example/v1', key: 'k' });

  it('several calls under one number, each with an id and a name of its own, stay several', async () => {
    const call = (id: string, path: string) => ({ index: 0, delta: { tool_calls: [{ index: 0, id, type: 'function', function: { name: 'read', arguments: JSON.stringify({ path }) } }] } });
    // The second comes in pieces, some with the id again.
    const pieces = [
      { index: 0, delta: { tool_calls: [{ index: 0, id: 'b', type: 'function', function: { name: 'read', arguments: '{"path"' } }] } },
      { index: 0, delta: { tool_calls: [{ index: 0, id: 'b', function: { arguments: ':"b"' } }] } },
      { index: 0, delta: { tool_calls: [{ index: 0, function: { arguments: '}' } }] } },
    ];
    network([chunks(call('a', 'a'), ...pieces, call('c', 'c'), { index: 0, delta: {}, finish_reason: 'tool_calls' })]);
    expect(await askChat()).toMatchObject({ finish: 'calls', calls: ['a', 'b', 'c'].map((path) => ({ tool: 'read', args: { path } })) });
  });

  it('a last piece with only the reason in it ends the answer, and does not fail it', async () => {
    const sent = network([chunks({ index: 0, delta: { content: 'Done.' } }, { index: 0, finish_reason: 'stop' })]);
    expect(await askChat()).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'Done.' }] });
    expect(sent).toHaveLength(1);
  });
});

describe('chat: how hard to think, once it has thought', () => {
  it('a model that is only told to think, or not, is not given an effort because its thinking is in the conversation', async () => {
    const sent = network([chat('ok', 'stop')]);
    const { model } = connect({ protocol: 'openai', model: 'glm-9', baseUrl: 'https://conf.example/v1', key: 'k', ways: { toggle: true }, thinking: 'on' }, instant);
    const first: Said = { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Look.' }], source };
    const step: Said[] = [{ role: 'assistant', parts: [{ type: 'think', text: 'Hm.' }], calls: [{ id: 'c1.1', tool: 'read', args: {} }], source }, { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: 'x' }], source }];
    await model.ask(request([first]), new AbortController().signal, () => {});
    await model.ask(request([first, ...step]), new AbortController().signal, () => {});
    expect(sent.map(({ body }) => [body['thinking'], body['reasoning_effort']])).toEqual([[{ type: 'enabled' }, undefined], [{ type: 'enabled' }, undefined]]);
  });

  /** A question whose conversation holds a step with its thinking. */
  const thought: Said[] = [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Look.' }], source }, { role: 'assistant', parts: [{ type: 'think', text: 'Hm.' }], calls: [{ id: 'c1.1', tool: 'read', args: {} }], source }, { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: 'x' }], source }];

  it('of a model nothing is known of, with nothing chosen, nothing is said of it at any step', async () => {
    const sent = network([chat('ok', 'stop')]);
    const { model } = connect({ protocol: 'openai', model: 'local-1', baseUrl: 'https://nothing-chosen.example/v1', key: 'k' }, instant);
    expect(await model.ask(request(thought), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    expect(sent.map(({ body }) => [body['reasoning_effort'], body['reasoning'], body['thinking']])).toEqual([[undefined, undefined, undefined]]);
  });

  it('a level refused as a "think value" is taken back also where the conversation holds thinking', async () => {
    const no = json(400, { error: { message: 'think value "medium" is not supported for this model', type: 'invalid_request_error' } });
    const sent = network([no, chat('ok', 'stop')]);
    const { model } = connect({ protocol: 'openai', model: 'local-1', baseUrl: 'https://think-value.example/v1', key: 'k', thinking: 'medium' }, instant);
    expect(await model.ask(request(thought), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    expect(sent.map(({ body }) => body['reasoning_effort'])).toEqual(['medium', undefined]);
  });
});

describe('chat: thinking goes back in the field it came in', () => {
  it.each(['reasoning', 'reasoning_content'])('%s: a service that has one field for it refuses the other', async (field) => {
    const delta = (one: unknown, finish_reason: string | null = null) => ({ data: { id: 'c1', choices: [{ index: 0, delta: one, finish_reason }] } });
    const sent = network([sse([delta({ [field]: 'Let me ' }), delta({ [field]: 'look.' }), delta({ tool_calls: [{ index: 0, id: 'a', type: 'function', function: { name: 'read', arguments: '{}' } }] }), delta({}, 'tool_calls'), '[DONE]']), chat('ok', 'stop')]);
    const connection: Connection = { protocol: 'openai', model: 'm', baseUrl: 'https://conf.example/v1', key: 'k' };
    const person: Said = { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Look.' }], source };
    const answer = await connect(connection, instant).model.ask(request([person]), new AbortController().signal, () => {});
    if (!('calls' in answer)) throw new Error(JSON.stringify(answer));
    expect(answer.said).toMatchObject([{ type: 'think', text: 'Let me look.' }]);
    // From the record, by a program started anew: nothing is remembered beside it.
    const kept = JSON.parse(JSON.stringify(answer.said)) as Said['parts'];
    await connect(connection, instant).model.ask(request([person, { role: 'assistant', parts: kept, calls: [{ id: 'c1.1', tool: 'read', args: {} }], source }, { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: 'x' }], source }]), new AbortController().signal, () => {});
    const back = (sent[1]!.body as { messages: Record<string, unknown>[] }).messages.find(({ role }) => role === 'assistant')!;
    expect(Object.entries(back).filter(([name]) => name.startsWith('reasoning'))).toEqual([[field, 'Let me look.']]);
  });
});

describe('a refusal in words of its own', () => {
  it.each([
    { protocol: 'openai', reply: sse([{ data: { id: 'c1', choices: [{ index: 0, delta: { role: 'assistant', content: null, refusal: 'I cannot ' } }] } }, { data: { id: 'c1', choices: [{ index: 0, delta: { refusal: 'help.' } }] } }, { data: { id: 'c1', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] } }, '[DONE]']) },
    { protocol: 'openai_responses', reply: sse([{ data: { type: 'response.refusal.delta', item_id: 'i', output_index: 0, content_index: 0, delta: 'I cannot ' } }, { data: { type: 'response.refusal.delta', item_id: 'i', output_index: 0, content_index: 0, delta: 'help.' } }, { data: { type: 'response.completed', response: { id: 'r', status: 'completed', output: [] } } }]) },
  ] as const)('$protocol: is what the model said, not an answer with nothing in it', async ({ protocol, reply }) => {
    network([reply]);
    expect(await ask({ protocol, model: 'm', baseUrl: 'https://conf.example/v1', key: 'k' })).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'I cannot help.' }] });
  });
});

describe('google-genai: what its answers say beside the words', () => {
  const gemini = (...events: unknown[]) => sse(events.map((data) => ({ data })));

  it('a question its filter blocked is refused, once: there is no answer in it, only why', async () => {
    const sent = network([gemini({ promptFeedback: { blockReason: 'PROHIBITED_CONTENT' }, usageMetadata: { promptTokenCount: 9 } })]);
    expect(await ask({ protocol: 'google-genai', model: 'gemini-3-pro', baseUrl: 'https://conf.example', key: 'k' })).toMatchObject({ failure: 'refused', kind: 'blocked', message: expect.stringContaining('PROHIBITED_CONTENT') });
    expect(sent).toHaveLength(1);
  });

  it('its thinking is counted: the service reports it apart from the words', async () => {
    network([gemini({ candidates: [{ content: { parts: [{ text: 'ok' }] }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 100, cachedContentTokenCount: 40, candidatesTokenCount: 5, thoughtsTokenCount: 700, toolUsePromptTokenCount: 0, totalTokenCount: 805 } })]);
    expect(await ask({ protocol: 'google-genai', model: 'gemini-3-pro', baseUrl: 'https://conf.example', key: 'k' })).toMatchObject({ cost: { in: 60, cacheRead: 40, out: 705 } });
  });
});

describe('anthropic: thinking goes back as the block it came as', () => {
  it('hidden thinking as hidden thinking, signed thinking with its signature: another kind of block is refused', async () => {
    const block = (index: number, content_block: unknown, ...deltas: unknown[]) => [
      { event: 'content_block_start', data: { type: 'content_block_start', index, content_block } },
      ...deltas.map((delta) => ({ event: 'content_block_delta', data: { type: 'content_block_delta', index, delta } })),
      { event: 'content_block_stop', data: { type: 'content_block_stop', index } },
    ];
    const [start, ...rest] = anthropicEvents('end_turn');
    const events = [
      start!,
      ...block(0, { type: 'thinking', thinking: '', signature: '' }, { type: 'signature_delta', signature: 'signed' }),
      ...block(1, { type: 'redacted_thinking', data: 'hidden' }),
      ...block(2, { type: 'text', text: '' }, { type: 'text_delta', text: 'ok' }),
      ...rest.slice(-2),
    ];
    const sent = network([sse(events), sse(anthropicEvents('end_turn'))]);
    const model = connect({ protocol: 'anthropic', model: 'm', baseUrl: 'https://conf.example', key: 'k' }, instant).model;
    const person: Said = { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi.' }], source };
    const answer = await model.ask(request([person]), new AbortController().signal, () => {});
    if (!('calls' in answer)) throw new Error(JSON.stringify(answer));
    await model.ask(request([person, { role: 'assistant', parts: answer.said, calls: [], source }, person]), new AbortController().signal, () => {});
    expect((sent[1]!.body as { messages: { content: unknown }[] }).messages[1]!.content).toEqual([{ type: 'thinking', thinking: '', signature: 'signed' }, { type: 'redacted_thinking', data: 'hidden' }, expect.objectContaining({ type: 'text', text: 'ok' })]);
  });
});

describe('anthropic: a long call', () => {
  it('its own service holds a long argument back until it is whole, unless asked not to: silence would end the answer', async () => {
    vi.stubEnv('SCCODE_STREAM_IDLE_TIMEOUT_MS', '60');
    const line = (event: string, data: unknown): string => `event: ${event}\ndata: ${JSON.stringify({ type: event, ...(data as object) })}\n\n`;
    let requests = 0;
    vi.stubGlobal('fetch', async (...args: Parameters<typeof fetch>): Promise<Response> => {
      requests += 1;
      const { tools } = (await new Request(...args).json()) as { tools: { eager_input_streaming?: boolean }[] };
      const pieces = ['{"content":"', ...Array.from({ length: 10 }, () => 'a line of it. '), '"}'];
      const body = new ReadableStream<Uint8Array>({
        async start(stream) {
          const send = (event: string, data: unknown = {}): void => stream.enqueue(new TextEncoder().encode(line(event, data)));
          send('message_start', { message: { id: 'm', model: 'served', usage: { input_tokens: 1, output_tokens: 1 } } });
          send('content_block_start', { index: 0, content_block: { type: 'tool_use', id: 't', name: 'write', input: {} } });
          for (const piece of pieces) {
            await new Promise((done) => setTimeout(done, 15));
            if (tools[0]?.eager_input_streaming === true) send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: piece } });
            else send('ping');
          }
          if (tools[0]?.eager_input_streaming !== true) send('content_block_delta', { index: 0, delta: { type: 'input_json_delta', partial_json: pieces.join('') } });
          send('content_block_stop', { index: 0 });
          send('message_delta', { delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 90 } });
          send('message_stop');
          stream.close();
        },
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    const answer = await connect({ protocol: 'anthropic', model: 'm', key: 'k' }, { retries: 0, sleep: async () => undefined }).model.ask({ ...request([{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Write it.' }], source }]), tools: [{ name: 'write', description: 'Writes.', parameters: { type: 'object' } }] }, new AbortController().signal, () => {});
    expect(answer).toMatchObject({ finish: 'calls', calls: [{ tool: 'write', args: { content: 'a line of it. '.repeat(10) } }] });
    expect(requests).toBe(1);
  });

  it('a service of another address is not told of it: some refuse a field they do not know', async () => {
    const sent = network([sse(anthropicEvents('end_turn'))]);
    await connect({ protocol: 'anthropic', model: 'm', baseUrl: 'https://conf.example', key: 'k' }, instant).model.ask({ ...request([{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi.' }], source }]), tools: [{ name: 'write', description: 'Writes.', parameters: { type: 'object' } }] }, new AbortController().signal, () => {});
    expect((sent[0]!.body as { tools: object[] }).tools[0]).not.toHaveProperty('eager_input_streaming');
  });
});

describe('anthropic: words with nothing in them', () => {
  it('a line break before a call, or as a result, is not sent as a block of its own: such a block is refused', async () => {
    const sent = network([sse(anthropicEvents('end_turn'))]);
    await connect({ protocol: 'anthropic', model: 'm', baseUrl: 'https://conf.example', key: 'k' }, instant).model.ask(
      request([
        { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Look.' }], source },
        { role: 'assistant', parts: [{ type: 'think', text: '', opaque: 'signed' }, { type: 'text', text: '\n\n' }], calls: [{ id: 'c1.1', tool: 'read', args: {} }], source },
        { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: '\n' }], source },
      ]),
      new AbortController().signal,
      () => {},
    );
    const [, said, result] = (sent[0]!.body as { messages: { content: { type: string; content?: unknown }[] }[] }).messages;
    expect(said!.content.map((block) => block.type)).toEqual(['thinking', 'tool_use']);
    expect(result!.content[0]!.content).toEqual([]);
  });
});

describe('google-genai: what a call is signed with', () => {
  const calls = (...parts: unknown[]) => sse([{ data: { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 } } }]);
  const askGoogle = (messages: Said[], model = 'gemini-3-pro') => connect({ protocol: 'google-genai', model, baseUrl: 'https://conf.example', key: 'k' }, instant).model.ask(request(messages), new AbortController().signal, () => {});
  const person: Said = { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Look.' }], source };
  const parts = (sent: Sent | undefined): unknown[] => (sent?.body as { contents: { role: string; parts: unknown[] }[] }).contents.filter((one) => one.role === 'model').flatMap((one) => one.parts);

  it('comes with the answer and goes back with the call: without it the service refuses the next question', async () => {
    const sent = network([calls({ thought: true, text: 'Two files.' }, { functionCall: { name: 'read', args: { path: 'a' } }, thoughtSignature: 'signed' }, { functionCall: { name: 'read', args: { path: 'b' } } }), calls({ text: 'ok' })]);
    const answer = await askGoogle([person]);
    if (!('calls' in answer)) throw new Error(JSON.stringify(answer));
    // As the record keeps it, and gives it back.
    const kept = JSON.parse(JSON.stringify(answer.said)) as typeof answer.said;
    await askGoogle([
      person,
      { role: 'assistant', parts: kept, calls: answer.calls.map((call, k) => ({ id: `c1.${String(k + 1)}`, tool: call.tool, args: call.args })), source },
      ...answer.calls.map((_, k) => ({ role: 'tool', call: `c1.${String(k + 1)}`, ok: true, parts: [{ type: 'text', text: 'x' }], source }) as const),
    ]);
    expect(parts(sent[1])).toEqual([{ functionCall: { name: 'read', args: { path: 'a' } }, thoughtSignature: 'signed' }, { functionCall: { name: 'read', args: { path: 'b' } } }]);
  });

  it('a call another model made has none: said as the service wants it said, to the models that ask for one', async () => {
    const sent = network([calls({ text: 'ok' })]);
    const history: Said[] = [person, { role: 'assistant', parts: [], calls: [{ id: 'c1.1', tool: 'read', args: { path: 'a' } }], source }, { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: 'x' }], source }];
    await askGoogle(history);
    await askGoogle(history, 'gemini-2.5-pro');
    expect(parts(sent[0])).toEqual([{ functionCall: { name: 'read', args: { path: 'a' } }, thoughtSignature: 'skip_thought_signature_validator' }]);
    expect(parts(sent[1])).toEqual([{ functionCall: { name: 'read', args: { path: 'a' } } }]);
  });
});

describe('google-genai: the id its service gives a call', () => {
  const calls = (...parts: unknown[]) => sse([{ data: { candidates: [{ content: { role: 'model', parts }, finishReason: 'STOP' }], usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 2 } } }]);
  const person: Said = { role: 'user', who: 'person', parts: [{ type: 'text', text: 'Look.' }], source };
  const idsIn = (sent: Sent | undefined, of: 'functionCall' | 'functionResponse'): unknown[] =>
    (sent?.body as { contents: { parts: Record<string, { name: string; id?: string } | undefined>[] }[] }).contents.flatMap((one) => one.parts).flatMap((part) => (part[of] === undefined ? [] : [[part[of].name, 'id' in part[of] ? part[of].id : 'none']]));
  const googles = { protocol: 'google-genai', model: 'gemini-3-pro', baseUrl: 'https://conf.example', key: 'k' } as const;

  it('goes back as it came with the call and with its result; a call it gave none has none', async () => {
    const sent = network([calls({ functionCall: { id: 'fc-7/a', name: 'read', args: { path: 'a' } }, thoughtSignature: 'signed' }, { functionCall: { name: 'read', args: { path: 'b' } } }, { functionCall: { id: '', name: 'look', args: {} } }), calls({ text: 'ok' })]);
    const answer = await ask(googles);
    if (!('calls' in answer)) throw new Error(JSON.stringify(answer));
    expect(answer.calls).toEqual([{ tool: 'read', args: { path: 'a' }, given: 'fc-7/a' }, { tool: 'read', args: { path: 'b' } }, { tool: 'look', args: {} }]);
    const history: Said[] = [
      person,
      { role: 'assistant', parts: answer.said, calls: answer.calls.map((call, k) => ({ ...call, args: call.args, id: `c1.${String(k + 1)}` })), source },
      ...answer.calls.map((_, k): Said => ({ role: 'tool', call: `c1.${String(k + 1)}`, ok: true, parts: [{ type: 'text', text: 'x' }], source })),
    ];
    await connect(googles, instant).model.ask(request(history), new AbortController().signal, () => {});
    const ids = [['read', 'fc-7/a'], ['read', 'none'], ['look', 'none']];
    expect(idsIn(sent[1], 'functionCall')).toEqual(ids);
    expect(idsIn(sent[1], 'functionResponse')).toEqual(ids);
    // Over another protocol there is no place for it.
    for (const protocol of ['openai', 'openai_responses', 'anthropic'] as const) {
      const elsewhere = network([json(401, { error: { message: 'no' } })]);
      await connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'k' }, instant).model.ask(request(history), new AbortController().signal, () => {});
      expect(JSON.stringify(elsewhere[0]!.body)).toContain('c1_1');
      expect(JSON.stringify(elsewhere[0]!.body)).not.toContain('fc-7');
    }
  });
});

describe('empty answers, and what a request cost', () => {
  it('thinking only, cut by the output limit: "cut", with the thinking', async () => {
    const { provider, sent } = service([{ parts: [{ type: 'think', think: 'Long thought' }], finish: 'truncated' }]);
    expect(await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'cut', said: [{ type: 'think', text: 'Long thought' }], calls: [] });
    expect(sent).toHaveLength(1);
  });

  it('nothing written, withheld by a content filter: "refused"', async () => {
    const { provider, sent } = service([{ parts: [], finish: 'filtered' }]);
    expect(await modelOf(provider, instant).ask(request(), new AbortController().signal, () => {})).toMatchObject({ failure: 'refused' });
    expect(sent).toHaveLength(1);
  });

  it('nothing written, a normal finish: an answer with nothing in it, not retried', async () => {
    const { provider, sent } = service([{ parts: [], finish: 'completed' }, { parts: [{ type: 'text', text: '  \n' }], finish: 'completed' }]);
    const model = modelOf(provider, instant);
    expect(await model.ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end', calls: [] });
    expect(await model.ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end', calls: [] });
    expect(sent).toHaveLength(2);
  });

  it('a failure inside the stream still carries what the service reported', async () => {
    network([sse([anthropicEvents('end_turn')[0]!, { event: 'error', data: { type: 'error', error: { type: 'invalid_request_error', message: 'malformed thing' } } }])]);
    expect(await ask({ protocol: 'anthropic', model: 'm', key: 'k' })).toMatchObject({ failure: 'other', cost: { in: 120, model: 'served-model' } });
  });

  it('stopped: what it cost so far, when the service said', async () => {
    network([sse(anthropicEvents('end_turn', 'The first words'))]);
    const controller = new AbortController();
    const answer = await ask({ protocol: 'anthropic', model: 'm', key: 'k' }, controller.signal, (event) => {
      if (event.kind === 'delta' && event.part.type === 'text') controller.abort();
    });
    expect(answer).toMatchObject({ finish: 'stopped', cost: { in: 120, model: 'served-model' } });
  });
});

describe('a request that is given up is ended at the service', () => {
  const PROTOCOLS = ['openai', 'openai_responses', 'anthropic', 'google-genai'] as const;
  /** A service that answers and then says nothing more; which of its requests were ended. */
  function silent(first = ''): boolean[] {
    const ended: boolean[] = [];
    vi.stubGlobal('fetch', async (...[, init]: Parameters<typeof fetch>): Promise<Response> => {
      // As it was given: a `Request` made from it could be collected, and its own signal with it.
      const signal = init?.signal;
      const at = ended.push(false) - 1;
      const body = new ReadableStream<Uint8Array>({
        start: (stream) => {
          if (first !== '') stream.enqueue(new TextEncoder().encode(first));
          signal?.addEventListener('abort', () => {
            ended[at] = true;
            stream.error(signal.reason);
          });
        },
        cancel: () => void (ended[at] = true),
      });
      return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    });
    return ended;
  }

  it.each(PROTOCOLS)('%s: the one that went silent, before the same question is asked again', async (protocol) => {
    vi.stubEnv('SCCODE_STREAM_IDLE_TIMEOUT_MS', '30');
    vi.stubEnv('SCCODE_STREAM_FIRST_ITEM_TIMEOUT_MS', '30');
    const ended = silent();
    const answer = await connect({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'k' }, { retries: 1, sleep: async () => undefined }).model.ask(request([{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi.' }], source }]), new AbortController().signal, () => {});
    expect(answer).toMatchObject({ failure: 'other', transient: true });
    await vi.waitFor(() => expect(ended).toEqual([true, true]));
  });

  it.each(PROTOCOLS)('%s: the one a person stopped', async (protocol) => {
    const ended = silent();
    const controller = new AbortController();
    setTimeout(() => controller.abort(), 30);
    expect(await ask({ protocol, model: 'm', baseUrl: 'https://conf.example', key: 'k' }, controller.signal)).toMatchObject({ finish: 'stopped' });
    await vi.waitFor(() => expect(ended).toEqual([true]));
  });
});

describe('the service\'s own wait before a retry', () => {
  it.each([
    { protocol: 'openai', header: { 'retry-after-ms': '2500' }, wait: 2500, ok: chat('ok', 'stop') },
    { protocol: 'openai_responses', header: { 'retry-after': '7' }, wait: 7000, ok: sse([{ data: { type: 'response.output_text.delta', delta: 'ok' } }, { data: { type: 'response.completed', response: { id: 'r1', status: 'completed', usage: { input_tokens: 1, output_tokens: 1 } } } }]) },
  ] as const)('$protocol: Retry-After of a 429', async ({ protocol, header, wait, ok }) => {
    waits.length = 0;
    network([json(429, { error: { message: 'Rate limit reached for requests', type: 'requests' } }, header), ok]);
    expect(await ask({ protocol, model: 'm', key: 'k' })).toMatchObject({ finish: 'end' });
    expect(waits).toEqual([wait]);
  });

  it('of a service that is overloaded as well', async () => {
    waits.length = 0;
    network([json(503, { error: { message: 'Overloaded' } }, { 'retry-after': '20' }), chat('ok', 'stop')]);
    expect(await ask({ protocol: 'openai', model: 'm', key: 'k' })).toMatchObject({ finish: 'end' });
    expect(waits).toEqual([20_000]);
  });

  it('google-genai: the RetryInfo of a 429', async () => {
    waits.length = 0;
    network([
      json(429, { error: { code: 429, message: 'Resource has been exhausted (e.g. check quota).', status: 'RESOURCE_EXHAUSTED', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }] } }),
      sse([{ data: { candidates: [{ content: { role: 'model', parts: [{ text: 'ok' }] }, finishReason: 'STOP' }] } }]),
    ]);
    expect(await ask({ protocol: 'google-genai', model: 'm', key: 'k' })).toMatchObject({ finish: 'end' });
    expect(waits).toEqual([37000]);
  });
});

describe('services that take a call\'s id only in nine letters and digits, and give thinking as a block of the content', () => {
  const said = (text: string): Said => ({ role: 'user', who: 'person', parts: [{ type: 'text', text }], source });
  const step = (turn: number, k: number): Said[] => [
    { role: 'assistant', parts: [], calls: [{ id: `c${String(turn)}.${String(k)}`, tool: 'read', args: { path: 'a' } }, { id: `c${String(turn)}.${String(k + 1)}`, tool: 'read', args: { path: 'b' } }], source },
    { role: 'tool', call: `c${String(turn)}.${String(k)}`, ok: true, parts: [{ type: 'text', text: 'one' }], source },
    { role: 'tool', call: `c${String(turn)}.${String(k + 1)}`, ok: true, parts: [{ type: 'text', text: 'two' }], source },
  ];
  type Wire = { readonly role: string; readonly content?: unknown; readonly tool_call_id?: string; readonly tool_calls?: readonly { readonly id: string }[] };
  const messagesOf = (sent: Sent): readonly Wire[] => sent.body['messages'] as readonly Wire[];
  const asks = async (connection: Partial<Connection>, messages: Said[]) => connect({ protocol: 'openai', model: 'devstral-2', baseUrl: 'https://relay.example/v1', key: 'k', ...connection }, instant).model.ask(request(messages), new AbortController().signal, () => {});

  it('every call has one of its own, the same with each question, and its result names it; other models keep the ids they had', async () => {
    const sent = network([chat('ok', 'stop')]);
    const first = [said('Go.'), ...step(1, 1), ...step(1, 3)];
    const later = [...first, said('More.'), ...step(1, 11), ...step(11, 1), ...step(111, 1), ...step(1111, 35), ...step(1111, 1295)];
    await asks({}, first);
    await asks({}, later);
    await asks({ model: 'm', baseUrl: 'https://api.mistral.ai/v1' }, first);
    await asks({ model: 'm' }, first);
    const ids = sent.map((one) => messagesOf(one).flatMap((message) => message.tool_calls?.map(({ id }) => id) ?? []));
    const results = sent.map((one) => messagesOf(one).flatMap((message) => message.tool_call_id ?? []));
    for (const id of [...ids[0]!, ...ids[1]!, ...ids[2]!]) expect(id).toMatch(/^[a-zA-Z0-9]{9}$/);
    expect(new Set(ids[1]).size).toBe(14);
    expect(results).toEqual(ids);
    expect(ids[1]!.slice(0, 4)).toEqual(ids[0]);
    expect(ids[2]).toEqual(ids[0]);
    expect(ids[3]).toEqual(['c1_1', 'c1_2', 'c1_3', 'c1_4']);
  });

  it('the words of a block are its words, thinking told from text, and go back as they came', async () => {
    const piece = (content: unknown, more: object = {}) => ({ data: { id: 'c1', choices: [{ index: 0, delta: { role: 'assistant', content, ...more }, finish_reason: null }] } });
    const thinks = (text: string) => [{ type: 'thinking', thinking: [{ type: 'text', text }] }];
    const sent = network([
      sse([
        piece(''),
        piece(thinks('Two files ')),
        piece(thinks('to read.')),
        piece([{ type: 'text', text: 'I read ' }]),
        piece('both.', { tool_calls: [{ index: 0, id: 'a1b2c3d4e', function: { name: 'read', arguments: '{"path":"a"}' } }] }),
        { data: { id: 'c1', choices: [{ index: 0, delta: { content: '' }, finish_reason: 'tool_calls' }] } },
        '[DONE]',
      ]),
      chat('ok', 'stop'),
    ]);
    const answer = (await asks({}, [said('Go.')])) as Extract<Awaited<ReturnType<typeof asks>>, { finish: string }>;
    expect(answer).toMatchObject({ finish: 'calls', calls: [{ tool: 'read', args: { path: 'a' } }] });
    expect(answer.said.map((part) => [part.type, 'text' in part ? part.text : ''])).toEqual([['think', 'Two files to read.'], ['text', 'I read both.']]);
    await asks({}, [said('Go.'), { role: 'assistant', parts: answer.said, calls: [{ id: 'c1.1', tool: 'read', args: { path: 'a' } }], source }, { role: 'tool', call: 'c1.1', ok: true, parts: [{ type: 'text', text: 'one' }], source }]);
    const back = messagesOf(sent[1]!).find((message) => message.role === 'assistant');
    expect(back?.content).toEqual([{ type: 'thinking', thinking: [{ type: 'text', text: 'Two files to read.' }] }, { type: 'text', text: 'I read both.' }]);
    expect(Object.keys(back ?? {}).sort()).toEqual(['content', 'role', 'tool_calls']);
  });
});

describe('how long an answer may be', () => {
  const cutAt = (out: number): Reply => ({ parts: [{ type: 'think', think: 'Long thought' }], finish: 'truncated', usage: { inputOther: 5, output: out, inputCacheRead: 0, inputCacheCreation: 0 } });
  const fine: Reply = { parts: [{ type: 'text', text: 'ok' }] };
  const refused = (words: string): Error => new APIStatusError(400, words);
  /** The service, and what each request asked for: undefined where it said nothing. */
  function counted(replies: Reply[]): { readonly provider: ChatProvider; readonly asked: (number | undefined)[] } {
    const asked: (number | undefined)[] = [];
    const { provider } = service(replies);
    const saying = (most: number | undefined): ChatProvider => ({ ...provider, withThinking: () => saying(most), withMaxCompletionTokens: (n) => saying(n), generate: (...args) => (asked.push(most), provider.generate(...args)) });
    return { provider: saying(undefined), asked };
  }
  const ask = async (provider: ChatProvider, length: Length, times: number, messages: Said[] = []): Promise<unknown[]> => {
    const model = modelOf(provider, instant, undefined, undefined, length);
    const got: unknown[] = [];
    for (let i = 0; i < times; i += 1) got.push(await model.ask(request(messages), new AbortController().signal, () => {}));
    return got;
  };

  it('nothing is said where it is not known; once a service has cut an answer, the next asks for more', async () => {
    const { provider, asked } = counted([fine, cutAt(16_384), fine, fine]);
    const got = await ask(provider, openLength(), 4);
    expect(asked).toEqual([undefined, undefined, 65_536, 65_536]);
    expect(got[1]).toMatchObject({ finish: 'cut' });
  });

  it('known, it is said from the first request on, but never more than 65,536: some count what is asked for as spent', async () => {
    const some = counted([fine]);
    await ask(some.provider, openLength(32_000), 1);
    expect(some.asked).toEqual([32_000]);
    const much = counted([fine]);
    await ask(much.provider, openLength(384_000), 1);
    expect(much.asked).toEqual([65_536]);
  });

  it('refused for its length: the same question at once, as it was before; it is not tried again', async () => {
    const { provider, asked } = counted([cutAt(8192), refused('max_tokens must be less than or equal to 8192'), fine, fine]);
    const got = await ask(provider, openLength(8192), 3);
    expect(asked).toEqual([8192, 65_536, 8192, 8192]);
    expect(got[1]).toMatchObject({ finish: 'end' });
    const minute = counted([new APIProviderRateLimitError('Request too large for m on tokens per minute (TPM): Limit 30000, Requested 70000'), fine, fine]);
    await ask(minute.provider, openLength(64_000), 2);
    expect(minute.asked).toEqual([64_000, undefined, undefined]);
    // Some set the whole length aside from what is left to spend.
    const purse = counted([new APIStatusError(403, '预扣费额度失败, 用户剩余额度不足'), fine]);
    expect(await ask(purse.provider, openLength(64_000), 1)).toMatchObject([{ finish: 'end' }]);
    expect(purse.asked).toEqual([64_000, undefined]);
  });

  it('refused for its length by a service that gives more than was known: at once with the number it names, and with that from then on', async () => {
    waits.length = 0;
    for (const [known, words, named] of [
      [8192, 'max_tokens: 65536 > 64000, which is the maximum allowed number of output tokens for claude-sonnet-5-20260929 (request 111222x)', 64_000],
      [4096, 'max_tokens is too large: 65536. This model supports at most 16384 completion tokens, whereas you provided 65536.', 16_384],
      [8000, 'Range of max_tokens should be [1, 32768]', 32_768],
      [undefined, '请求的 max_tokens 超过模型最大输出长度 32768', 32_768],
    ] as const) {
      const { provider, asked } = counted([cutAt(known ?? 16_384), refused(words), fine, cutAt(named), fine]);
      const got = await ask(provider, openLength(known), 4);
      expect(asked).toEqual([known, 65_536, named, named, named]);
      expect(got).toMatchObject([{ finish: 'cut' }, { finish: 'end' }, { finish: 'cut' }, { finish: 'end' }]);
    }
    expect(waits).toEqual([]);
  });

  it('that names no number: half as much each time, not less than was known, and what was taken is kept', async () => {
    const no = refused('max_tokens is too large');
    const some = counted([cutAt(4096), no, no, fine, fine]);
    expect(await ask(some.provider, openLength(4096), 3)).toMatchObject([{ finish: 'cut' }, { finish: 'end' }, { finish: 'end' }]);
    expect(some.asked).toEqual([4096, 65_536, 32_768, 16_384, 16_384]);
    const none = counted([cutAt(4096), no, no, no, no, fine, fine]);
    expect(await ask(none.provider, openLength(4096), 3)).toMatchObject([{ finish: 'cut' }, { finish: 'end' }, { finish: 'end' }]);
    expect(none.asked).toEqual([4096, 65_536, 32_768, 16_384, 8192, 4096, 4096]);
  });

  it('refused for what may be spent, in a minute or at all: its numbers are not how long the model answers', async () => {
    for (const over of [
      new APIProviderRateLimitError('Request too large for m on tokens per minute (TPM): Limit 30000, Requested 70000'),
      new APIStatusError(402, 'This request requires more credits, or fewer max_tokens. You requested up to 65536 tokens, but can only afford 12000.'),
      new APIStatusError(403, '预扣费额度失败, 用户剩余额度: 20000, 需要预扣费额度: 65536'),
    ]) {
      const { provider, asked } = counted([cutAt(8192), over, fine, fine]);
      expect(await ask(provider, openLength(8192), 3)).toMatchObject([{ finish: 'cut' }, { finish: 'end' }, { finish: 'end' }]);
      expect(asked).toEqual([8192, 65_536, 8192, 8192]);
    }
  });

  it('over the tokens of a minute, which pass: waited for, with the length known or found kept', async () => {
    const often = () => new APIProviderRateLimitError('Rate limit reached for m in organization o on tokens per min (TPM): Limit 200000, Used 190000, Requested 67000. Please try again in 17.1s.');
    waits.length = 0;
    const known = counted([often(), fine, fine]);
    expect(await ask(known.provider, openLength(64_000), 2)).toMatchObject([{ finish: 'end' }, { finish: 'end' }]);
    expect(known.asked).toEqual([64_000, 64_000, 64_000]);
    const found = counted([cutAt(8192), refused('max_tokens: 65536 > 64000'), fine, often(), fine, fine]);
    expect(await ask(found.provider, openLength(8192), 4)).toMatchObject([{ finish: 'cut' }, { finish: 'end' }, { finish: 'end' }, { finish: 'end' }]);
    expect(found.asked).toEqual([8192, 65_536, 64_000, 64_000, 64_000, 64_000]);
    expect(waits).toHaveLength(2);
  });

  it('over the tokens of a minute by itself, or said in a refusal that no wait is for: at once with less', async () => {
    waits.length = 0;
    const alone = counted([cutAt(8192), new APIProviderRateLimitError('Rate limit reached for m on tokens per min (TPM): Limit 30,000, Used 0, Requested 65,636.'), fine, fine]);
    expect(await ask(alone.provider, openLength(8192), 3)).toMatchObject([{ finish: 'cut' }, { finish: 'end' }, { finish: 'end' }]);
    expect(alone.asked).toEqual([8192, 65_536, 8192, 8192]);
    const flat = counted([refused('当前请求 token 超过 TPM 限制'), fine]);
    expect(await ask(flat.provider, openLength(64_000), 1)).toMatchObject([{ finish: 'end' }]);
    expect(flat.asked).toEqual([64_000, undefined]);
    expect(waits).toEqual([]);
  });

  it('two questions at the same time, both refused: what was known stays', () => {
    const length = openLength(8192);
    length.cut(8192);
    expect([length.ask(request()), length.ask(request())]).toEqual([65_536, 65_536]);
    const words = 'max_tokens must be less than or equal to 8192';
    expect([length.refused(65_536, words, 0), length.refused(65_536, words, 0)]).toEqual([true, true]);
    expect(length.ask(request())).toBe(8192);
  });

  it('on the wire: what a relay was found to give is asked of it from the first question of the next session', async () => {
    const over = json(400, { error: { message: 'max_tokens is too large: 65536. This model supports at most 16384 completion tokens, whereas you provided 65536.', type: 'invalid_request_error' } });
    const sent = network([chat('half', 'length'), over, chat('whole', 'stop'), chat('whole', 'stop')]);
    const session = () => connect({ protocol: 'openai', model: 'm', key: 'k', baseUrl: 'https://longer.example/v1', output: 4096 }, instant).model;
    const first = session();
    expect(await first.ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'cut' });
    expect(await first.ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    expect(await session().ask(request(), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    expect(sent.map(({ body }) => body['max_tokens'])).toEqual([4096, 65_536, 16_384, 16_384]);
  });

  it('too long together with what is asked: asked without it before room is made', async () => {
    const { provider, asked } = counted([new APIContextOverflowError(400, "This model's maximum context length is 131072 tokens. However, you requested 140000 tokens (74464 in the messages, 65536 in the completion)."), fine, fine]);
    const got = await ask(provider, openLength(65_536), 2);
    expect(got[0]).toMatchObject({ finish: 'end' });
    // The next question may have room for it again.
    expect(asked).toEqual([65_536, undefined, 65_536]);
  });

  it('no more is asked for than the window has room for', async () => {
    const { provider, asked } = counted([fine]);
    await ask(provider, openLength(65_536, 100_000), 1, [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'x'.repeat(210_000) }], source }]);
    expect(asked[0]).toBeGreaterThan(20_000);
    expect(asked[0]).toBeLessThan(31_000);
  });

  it('on the wire: said to a relay; to the service that gives all a model has when nothing is said, nothing', async () => {
    const sent = network([chat('ok', 'stop'), chat('ok', 'stop')]);
    await connect({ protocol: 'openai', model: 'm', key: 'k', baseUrl: 'https://relay.example/v1', output: 40_000 }, instant).model.ask(request(), new AbortController().signal, () => {});
    expect(sent[0]!.body).toMatchObject({ max_tokens: 40_000 });
    await connect({ protocol: 'openai', model: 'm', key: 'k', output: 40_000 }, instant).model.ask(request(), new AbortController().signal, () => {});
    expect(sent[1]!.body).not.toHaveProperty('max_tokens');
  });
});

describe('how long an answer of Claude may be: its protocol has a length with every question', () => {
  const refusal = (message: string) => json(400, { type: 'error', error: { type: 'invalid_request_error', message } });
  const lengths = (sent: readonly Sent[]): unknown[] => sent.map(({ body }) => body['max_tokens']);
  const askClaude = (baseUrl: string, more: Partial<Connection> = {}) => ask({ protocol: 'anthropic', model: 'claude-sonnet-5', baseUrl, key: 'k', ...more });

  it('what its service or the person gives it; without one, what its name says', async () => {
    const sent = network([sse(anthropicEvents('end_turn'))]);
    await askClaude('https://some.example', { output: 64_000 });
    await askClaude('https://api.anthropic.com', { output: 20_000 });
    await askClaude('https://some.example');
    expect(lengths(sent)).toEqual([64_000, 20_000, 128_000]);
  });

  it('refused as too long: once more at once with the number the refusal names, which is kept', async () => {
    waits.length = 0;
    const sent = network([refusal('max_tokens: 128000 > 64000, which is the maximum allowed number of output tokens for claude-sonnet-5-20260929 (request 111222x)'), sse(anthropicEvents('end_turn'))]);
    expect(await askClaude('https://named.example')).toMatchObject({ finish: 'end' });
    expect(await askClaude('https://named.example')).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([128_000, 64_000, 64_000]);
    expect(waits).toEqual([]);
  });

  it('in Chinese, that names the request with it: the same, and not taken for a conversation that does not fit', async () => {
    const sent = network([refusal('请求的 max_tokens 超过模型最大输出长度 8192'), sse(anthropicEvents('end_turn'))]);
    expect(await askClaude('https://zh.example', { output: 64_000 })).toMatchObject({ finish: 'end' });
    expect(await askClaude('https://zh.example', { output: 64_000 })).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([64_000, 8192, 8192]);
  });

  it('refused for what may be asked in a minute: it is waited for, and the length stays', async () => {
    waits.length = 0;
    const often = () => json(429, { type: 'error', error: { type: 'rate_limit_error', message: 'This request would exceed your organization\'s rate limit of 30,000 input tokens per minute. Please reduce the prompt length or the maximum tokens requested, or try again later.' } }, { 'retry-after': '7' });
    const sent = network([often(), sse(anthropicEvents('end_turn')), often(), sse(anthropicEvents('end_turn')), sse(anthropicEvents('end_turn'))]);
    for (let i = 0; i < 3; i += 1) expect(await askClaude('https://minute.example')).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([128_000, 128_000, 128_000, 128_000, 128_000]);
    expect(waits).toEqual([7000, 7000]);
  });

  it('that names none: with half of it, once a question', async () => {
    const no = refusal('max_tokens is too large');
    const sent = network([no, no, sse(anthropicEvents('end_turn'))]);
    expect(await askClaude('https://unnamed.example')).toMatchObject({ failure: 'refused', message: expect.stringContaining('too large') as unknown });
    expect(await askClaude('https://unnamed.example')).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([128_000, 64_000, 32_000]);
  });
});

describe('how long an answer of another model may be, over the protocol that has a length with every question', () => {
  const refusal = (message: string) => json(400, { type: 'error', error: { type: 'invalid_request_error', message } });
  const lengths = (sent: readonly Sent[]): unknown[] => sent.map(({ body }) => body['max_tokens']);
  const askIt = (baseUrl: string, more: Partial<Connection> = {}) => ask({ protocol: 'anthropic', model: 'm', baseUrl, key: 'k', ...more });

  it('nothing known of it, and refused as too long: with the number the refusal names, which is kept', async () => {
    const sent = network([refusal('max_tokens: 32000 > 8192, which is the maximum allowed number of output tokens'), sse(anthropicEvents('end_turn'))]);
    expect(await askIt('https://small.example')).toMatchObject({ finish: 'end' });
    expect(await askIt('https://small.example')).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([32_000, 8192, 8192]);
  });

  it('that names none: half as much each time, at once', async () => {
    const no = refusal('max_tokens is too large');
    const sent = network([no, no, sse(anthropicEvents('end_turn'))]);
    expect(await askIt('https://halves.example')).toMatchObject({ finish: 'end' });
    expect(await askIt('https://halves.example')).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([32_000, 16_000, 8000, 8000]);
  });

  it('known to give more than its service does: the same, and one that takes none of them is told of', async () => {
    const sent = network([refusal('max_tokens: 64000 > 8192, which is the maximum allowed number of output tokens'), sse(anthropicEvents('end_turn'))]);
    expect(await askIt('https://less.example', { output: 64_000 })).toMatchObject({ finish: 'end' });
    expect(await askIt('https://less.example', { output: 64_000 })).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([64_000, 8192, 8192]);
    const never = network([refusal('max_tokens is too large')]);
    expect(await askIt('https://never.example')).toMatchObject({ failure: 'refused', message: expect.stringContaining('too large') as unknown });
    expect(lengths(never)).toEqual([32_000, 16_000, 8000, 4096]);
  });

  it('with little room left in the window: little is asked for, not the length that goes unasked; too long together with what is asked: it comes to an end', async () => {
    const over = refusal('max_tokens: 32000 > 8192, which is the maximum allowed number of output tokens');
    const long = 'x'.repeat(116_000);
    const model = (baseUrl: string) => connect({ protocol: 'anthropic', model: 'm', baseUrl, key: 'k', output: 8192, window: 40_000 }, instant).model;
    const sent = network([sse(anthropicEvents('end_turn'))]);
    expect(await model('https://room.example').ask(request([{ role: 'user', who: 'person', parts: [{ type: 'text', text: long }], source }]), new AbortController().signal, () => {})).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([4096]);
    const together = network([refusal('input length and `max_tokens` exceed context limit: 38000 + 8192 > 40000'), over]);
    expect(await model('https://together.example').ask(request(), new AbortController().signal, () => {})).toMatchObject({ failure: expect.any(String) as unknown });
    expect(lengths(together)).toEqual([8192, 32_000]);
  });

  it('an answer cut at what goes unasked: the next asks for more', async () => {
    const sent = network([sse(anthropicEvents('max_tokens')), sse(anthropicEvents('end_turn'))]);
    expect(await askIt('https://more.example')).toMatchObject({ finish: 'cut' });
    expect(await askIt('https://more.example')).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([32_000, 65_536]);
  });

  it('known, and refused once for what may be asked in a minute: the length stays', async () => {
    const sent = network([json(429, { type: 'error', error: { type: 'rate_limit_error', message: 'Rate limit reached: 30000 tokens per minute' } }), sse(anthropicEvents('end_turn'))]);
    expect(await askIt('https://known.example', { output: 8192 })).toMatchObject({ finish: 'end' });
    expect(await askIt('https://known.example', { output: 8192 })).toMatchObject({ finish: 'end' });
    expect(lengths(sent)).toEqual([8192, 8192, 8192]);
  });
});
