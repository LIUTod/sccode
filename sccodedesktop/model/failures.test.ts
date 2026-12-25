/**
 * Why a model service could not answer, told apart (`failures.ts`), through the real libraries of the four protocols:
 * only `fetch` is a stand-in. The bodies are the shapes services document and send.
 */

import { afterEach, describe, expect, it, vi } from 'vitest';

import type { FailureKind } from '@sccode/home/format';
import type { Answer, Failure, ModelLive } from '@sccode/kernel';

import { connect, forgetAnswered, type Connection } from './connect.ts';
import { proxyRefused } from './failures.ts';

afterEach(() => {
  forgetAnswered();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** A reply made afresh for each request, as a service does. */
type Reply = () => Response;
const json = (status: number, body: unknown): Reply => () => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const page = (status: number, html: string): Reply => () => new Response(html, { status, headers: { 'content-type': 'text/html' } });

/** Answers each request with what is given, the last one again when asked more; or fails to reach the service. */
function network(replies: readonly (Reply | Error)[]): { count: number } {
  const seen = { count: 0 };
  vi.stubGlobal('fetch', async () => {
    const reply = replies[Math.min(seen.count, replies.length - 1)]!;
    seen.count += 1;
    if (reply instanceof Error) throw reply;
    return reply();
  });
  return seen;
}
const unreached = (code: string, message: string, more: Record<string, unknown> = {}): Error => new TypeError('fetch failed', { cause: Object.assign(new Error(message), { code, ...more }) });

const ask = (protocol: Connection['protocol'], live: (event: ModelLive) => void = () => undefined): Promise<Answer | Failure> =>
  connect({ protocol, model: 'm', key: 'k', baseUrl: 'https://service.example/v1' }, { retries: 2, sleep: async () => undefined }).model.ask({ system: 'S', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi' }], source: { session: 's', line: 0 } }] }, new AbortController().signal, live);
const kindOf = async (protocol: Connection['protocol'], reply: Reply | Error): Promise<FailureKind | undefined> => {
  network([reply]);
  const outcome = await ask(protocol);
  return 'failure' in outcome ? outcome.kind : undefined;
};

/** The `messages` protocol's body: `{type: error, error: {type, message}}`. */
const messages = (status: number, type: string, message: string): Reply => json(status, { type: 'error', error: { type, message }, request_id: 'req_1' });
/** The chat and responses protocols' body: `{error: {message, type, code}}`. */
const chat = (status: number, message: string, code: string | null, type = 'invalid_request_error'): Reply => json(status, { error: { message, type, param: null, code } });
/** The `generateContent` protocol's body: `{error: {code, message, status, details}}`. */
const generate = (code: number, status: string, message: string, reason?: string): Reply => json(code, { error: { code, message, status, ...(reason === undefined ? {} : { details: [{ '@type': 'type.googleapis.com/google.rpc.ErrorInfo', reason, domain: 'googleapis.com' }] }) } });

describe('why it could not answer, by protocol', () => {
  it.each([
    ['key', messages(401, 'authentication_error', 'invalid x-api-key')],
    ['forbidden', messages(403, 'permission_error', 'Your API key does not have permission to use the specified resource.')],
    ['quota', messages(400, 'invalid_request_error', 'Your credit balance is too low to access the API. Please go to Plans & Billing to upgrade or purchase credits.')],
    ['model', messages(404, 'not_found_error', 'model: m')],
    ['too-large', messages(413, 'request_too_large', 'Request exceeds the maximum size')],
    ['too-large', messages(400, 'invalid_request_error', 'prompt is too long: 210000 tokens > 200000 maximum')],
    ['blocked', messages(400, 'invalid_request_error', 'Output blocked by content filtering policy')],
    ['rate', messages(429, 'rate_limit_error', 'This request would exceed your organization’s rate limit of 50 requests per minute')],
    ['overloaded', messages(529, 'overloaded_error', 'Overloaded')],
    ['service', messages(500, 'api_error', 'Internal server error')],
    ['request', messages(400, 'invalid_request_error', 'messages.1.content.0: unexpected field')],
  ] as const)('messages: %s', async (kind, reply) => {
    expect(await kindOf('anthropic', reply)).toBe(kind);
  });

  const compatible = [
    ['key', chat(401, 'Incorrect API key provided: sk-***. You can find your API key in your account settings.', 'invalid_api_key')],
    ['key', json(401, { error: { code: '1000', message: '身份验证失败' } })],
    ['forbidden', chat(403, 'Country, region, or territory not supported', 'unsupported_country_region_territory', 'request_forbidden')],
    ['forbidden', chat(403, 'You have insufficient permissions for this operation.', null)],
    ['quota', chat(429, 'You exceeded your current quota, please check your plan and billing details.', 'insufficient_quota', 'insufficient_quota')],
    ['quota', chat(402, 'Insufficient Balance', 'invalid_request_error', 'unknown_error')],
    ['quota', json(429, { error: { code: '1113', message: '您的账户已欠费，请充值后重试。' } })],
    ['model', chat(404, 'The model `m` does not exist or you do not have access to it.', 'model_not_found')],
    ['model', chat(400, 'Model Not Exist', 'invalid_request_error')],
    ['model', json(400, { error: { code: '1211', message: '模型不存在，请检查模型代码。' } })],
    ['address', page(404, '<html><head><title>404 Not Found</title></head><body><h1>404 Not Found</h1></body></html>')],
    ['address', json(404, { detail: 'Not Found' })],
    ['too-large', page(413, '<html><title>413 Request Entity Too Large</title></html>')],
    ['blocked', chat(400, 'Your request was rejected as a result of our safety system.', 'content_policy_violation')],
    ['blocked', chat(400, 'Input data may contain inappropriate content.', 'data_inspection_failed')],
    ['blocked', json(400, { error: { code: '1301', message: '系统检测到输入或生成内容可能包含不安全或敏感内容，请您避免输入易产生敏感内容的提示语。' } })],
    ['rate', chat(429, 'Rate limit reached for m on requests per min (RPM): Limit 3, Used 3, Requested 1.', 'rate_limit_exceeded', 'requests')],
    ['overloaded', chat(503, 'The engine is currently overloaded, please try again later', null, 'server_error')],
    ['overloaded', chat(429, 'The engine is currently overloaded, please try again later', 'engine_overloaded_error', 'engine_overloaded_error')],
    ['service', page(502, '<html><title>502 Bad Gateway</title></html>')],
    ['service', chat(500, 'The server had an error while processing your request.', null, 'server_error')],
    ['request', chat(400, "Unsupported parameter: 'max_tokens' is not supported with this model.", 'unsupported_parameter')],
  ] as const;
  it.each(compatible)('chat: %s', async (kind, reply) => {
    expect(await kindOf('openai', reply)).toBe(kind);
  });
  it.each(compatible)('responses: %s', async (kind, reply) => {
    expect(await kindOf('openai_responses', reply)).toBe(kind);
  });

  it.each([
    ['key', generate(400, 'INVALID_ARGUMENT', 'API key not valid. Please pass a valid API key.', 'API_KEY_INVALID')],
    ['key', generate(401, 'UNAUTHENTICATED', 'Request had invalid authentication credentials.')],
    ['forbidden', generate(403, 'PERMISSION_DENIED', "You don't have permission to access the requested resource.")],
    ['forbidden', generate(400, 'FAILED_PRECONDITION', 'User location is not supported for the API use.')],
    ['model', generate(404, 'NOT_FOUND', 'models/m is not found for API version v1beta, or is not supported for generateContent.')],
    ['quota', generate(429, 'RESOURCE_EXHAUSTED', 'You exceeded your current quota, please check your plan and billing details.')],
    ['rate', generate(429, 'RESOURCE_EXHAUSTED', 'Resource has been exhausted (e.g. check quota).')],
    ['overloaded', generate(503, 'UNAVAILABLE', 'The model is overloaded. Please try again later.')],
    ['service', generate(500, 'INTERNAL', 'An internal error has occurred.')],
    ['request', generate(400, 'INVALID_ARGUMENT', 'Unable to submit request because the function declaration is malformed.')],
  ] as const)('generateContent: %s', async (kind, reply) => {
    expect(await kindOf('google-genai', reply)).toBe(kind);
  });

  it.each([
    ['openai', chat(429, 'You exceeded your current quota, please check your plan and billing details.', 'insufficient_quota', 'insufficient_quota')],
    ['openai', json(429, { error: { code: '1113', message: '余额不足或无可用资源包，请充值。' } })],
    ['openai', chat(429, '该令牌额度已用尽', null)],
    ['openai', chat(429, '用户配额不足', null)],
    ['openai', chat(400, 'Access denied, please make sure your account is in good standing.', 'Arrearage', 'Arrearage')],
    ['openai', chat(403, 'The request failed because your account has an overdue balance.', 'AccountOverdueError', 'Forbidden')],
    ['openai', chat(429, 'Your team has either used all available credits or reached its monthly spending limit.', null)],
    ['openai_responses', chat(429, 'You exceeded your current quota, please check your plan and billing details.', 'insufficient_quota', 'insufficient_quota')],
    ['anthropic', messages(429, 'rate_limit_error', 'insufficient account balance')],
    ['google-genai', generate(429, 'RESOURCE_EXHAUSTED', 'You exceeded your current quota, please check your plan and billing details.')],
  ] as const)('%s: an account with nothing left is asked once, whatever the status: %#', async (protocol, reply) => {
    const seen = network([reply]);
    const outcome = await ask(protocol);
    expect(outcome).toMatchObject({ kind: 'quota' });
    // Not of the kind that passes by itself: work no one watches waits for the person.
    expect(outcome).not.toHaveProperty('transient');
    expect(seen.count).toBe(1);
  });

  it.each([
    ['openai', chat(429, 'Rate limit reached for m on requests per min (RPM): Limit 3, Used 3, Requested 1.', 'rate_limit_exceeded', 'requests')],
    ['openai', json(429, { error: { code: '1302', message: '您的账户已达到速率限制，请您控制请求频率' } })],
    // Said with a wait of its own: a limit that passes, whatever it is called.
    ['google-genai', json(429, { error: { code: 429, status: 'RESOURCE_EXHAUSTED', message: 'You exceeded your current quota, please check your plan and billing details.', details: [{ '@type': 'type.googleapis.com/google.rpc.RetryInfo', retryDelay: '37s' }] } })],
  ] as const)('%s: a limit that passes is asked again: %#', async (protocol, reply) => {
    const seen = network([reply]);
    expect(await ask(protocol)).toMatchObject({ transient: true });
    expect(seen.count).toBe(3);
  });

  it.each(['anthropic', 'openai', 'openai_responses', 'google-genai'] as const)('%s: not reached, and why', async (protocol) => {
    expect(await kindOf(protocol, unreached('ENOTFOUND', 'getaddrinfo ENOTFOUND service.example'))).toBe('unreachable');
    expect(await kindOf(protocol, unreached('ECONNREFUSED', 'connect ECONNREFUSED 10.0.0.1:443', { address: '10.0.0.1', port: 443 }))).toBe('unreachable');
    expect(await kindOf(protocol, unreached('UND_ERR_CONNECT_TIMEOUT', 'Connect Timeout Error (attempted address: service.example:443, timeout: 10000ms)'))).toBe('unreachable');
    expect(await kindOf(protocol, unreached('SELF_SIGNED_CERT_IN_CHAIN', 'self-signed certificate in certificate chain'))).toBe('certificate');
    expect(await kindOf(protocol, unreached('CERT_HAS_EXPIRED', 'certificate has expired'))).toBe('certificate');
    expect(await kindOf(protocol, unreached('ERR_TLS_CERT_ALTNAME_INVALID', "Hostname/IP does not match certificate's altnames"))).toBe('certificate');
    expect(await kindOf(protocol, unreached('UND_ERR_ABORTED', 'Proxy response (407) !== 200 when HTTP Tunneling'))).toBe('proxy');
    // The proxy named by the environment is the one that did not answer (its program is not running, say).
    vi.stubEnv('HTTPS_PROXY', 'http://127.0.0.1:7890');
    expect(await kindOf(protocol, unreached('ECONNREFUSED', 'connect ECONNREFUSED 127.0.0.1:7890', { address: '127.0.0.1', port: 7890 }))).toBe('proxy');
  });

  it('an answer withheld at its end is blocked; a failure the service reports in the stream is its own', async () => {
    const chunk = (finish: string): string => `data: ${JSON.stringify({ id: 'c', choices: [{ index: 0, delta: { content: 'par' }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'c', choices: [{ index: 0, delta: {}, finish_reason: finish }] })}\n\ndata: [DONE]\n\n`;
    const stream = (text: string): Reply => () => new Response(text, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    expect(await kindOf('openai', stream(chunk('content_filter')))).toBe('blocked');
    expect(await kindOf('openai', stream(chunk('network_error')))).toBe('service');
    const overloaded = `event: error\ndata: ${JSON.stringify({ type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } })}\n\n`;
    expect(await kindOf('anthropic', stream(overloaded))).toBe('overloaded');
  });
});

describe('a gateway that passes a refusal on: what the service itself said is within its own', () => {
  /** As a gateway wraps it: a sentence of its own, the service's body as text, and a name of its own for it. */
  const passed = (status: number, raw: unknown, more: Record<string, unknown> = {}): Reply => json(status, { error: { message: 'Provider returned error', code: status, metadata: { raw, provider_name: 'Upstream', ...more } }, user_id: 'user_1' });
  const reasons = [
    ['too-large', 400, 'prompt is too long: 210000 tokens > 200000 maximum'],
    ['too-large', 400, 'This model\'s maximum context length is 65536 tokens. However, your messages resulted in 70000 tokens.'],
    ['quota', 429, 'You exceeded your current quota, please check your plan and billing details.'],
    ['quota', 400, 'Your credit balance is too low to access the API.'],
    ['blocked', 400, 'Output blocked by content filtering policy'],
    ['model', 400, 'The model `m` does not exist or you do not have access to it.'],
    ['rate', 429, 'served/m is temporarily rate-limited upstream. Please retry shortly.'],
    ['request', 400, 'messages.1.content.0: unexpected field'],
  ] as const;
  it.each(reasons)('%s (%i): %s', async (kind, status, said) => {
    const inner = { error: { message: said, type: 'invalid_request_error', param: null, code: null } };
    const ways: readonly unknown[] = [said, JSON.stringify(inner), inner, JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: said } }), JSON.stringify({ error: { message: 'Provider returned error', code: status, metadata: { raw: JSON.stringify(inner) } } })];
    for (const raw of ways) {
      network([passed(status, raw)]);
      const outcome = await ask('openai');
      expect(outcome).toMatchObject({ kind, message: expect.stringContaining(said) as unknown });
      expect('failure' in outcome && outcome.failure === 'full').toBe(kind === 'too-large');
    }
    network([json(status, { type: 'error', error: { type: 'invalid_request_error', message: 'Provider returned error', metadata: { raw: JSON.stringify(inner) } } })]);
    expect(await ask('anthropic')).toMatchObject({ kind });
  });

  it('the name the gateway gives it is enough, where its words say nothing', async () => {
    network([passed(400, undefined, { error_type: 'context_length_exceeded' })]);
    expect(await ask('openai')).toMatchObject({ failure: 'full', kind: 'too-large' });
    network([json(400, { type: 'error', error: { type: 'invalid_request_error', message: 'Provider returned error', error_type: 'context_length_exceeded' } })]);
    expect(await ask('anthropic')).toMatchObject({ failure: 'full', kind: 'too-large' });
  });

  it('inside a stream already open too', async () => {
    const chunk = { id: 'c', choices: [{ index: 0, delta: { content: '' }, finish_reason: 'error' }] };
    const open = (error: unknown): Reply => () => new Response(`data: ${JSON.stringify({ ...chunk, error })}\n\n`, { status: 200, headers: { 'content-type': 'text/event-stream' } });
    const seen = network([open({ code: 400, message: 'Provider returned error', metadata: { raw: '{"error":{"message":"prompt is too long: 210000 tokens > 200000 maximum"}}' } })]);
    expect(await ask('openai')).toMatchObject({ failure: 'full', kind: 'too-large' });
    expect(seen.count).toBe(1);
  });

  it('what is within is a page, or nothing that can be read: its words without the markup, or the gateway\'s own', async () => {
    network([passed(400, '<html><head><title>400</title></head><body><h1>Bad Request</h1></body></html>')]);
    expect(await ask('openai')).toMatchObject({ kind: 'request', message: '400 · Bad Request' });
    for (const raw of ['', '{}', null, 7]) {
      network([passed(400, raw)]);
      expect(await ask('openai')).toMatchObject({ kind: 'request', message: '400 · Provider returned error' });
    }
  });
});

describe('a stream that breaks after the answer began', () => {
  /** An event of the stream, or a bare body where one was due; each arrives as a piece of its own. */
  type Event = { readonly event?: string; readonly data: unknown } | { readonly bare: unknown };
  const written = (one: Event): string => ('bare' in one ? JSON.stringify(one.bare) : `${one.event === undefined ? '' : `event: ${one.event}\n`}data: ${typeof one.data === 'string' ? one.data : JSON.stringify(one.data)}\n\n`);
  const sse = (...events: readonly Event[]): Reply => () => {
    const left = events.map((one) => new TextEncoder().encode(written(one)));
    return new Response(new ReadableStream<Uint8Array>({ pull: (pipe) => { const next = left.shift(); if (next === undefined) pipe.close(); else pipe.enqueue(next); } }), { status: 200, headers: { 'content-type': 'text/event-stream' } });
  };
  const named = (data: { readonly type: string } & Record<string, unknown>): Event => ({ event: data.type, data });
  /** Per protocol: words streamed, how an answer ends, and a service's error as it comes inside the stream. */
  const SHAPES = {
    anthropic: {
      words: (text: string) => [named({ type: 'message_start', message: { id: 'm', model: 'served', usage: { input_tokens: 5, output_tokens: 1 } } }), named({ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }), named({ type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text } })],
      end: [named({ type: 'content_block_stop', index: 0 }), named({ type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 3 } }), named({ type: 'message_stop' })],
      error: (message: string, type: string) => [named({ type: 'error', error: { type, message } })],
    },
    openai: {
      words: (text: string) => [{ data: { id: 'c', model: 'served', choices: [{ index: 0, delta: { content: text }, finish_reason: null }] } }],
      end: [{ data: { id: 'c', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] } }, { data: '[DONE]' }],
      error: (message: string, type: string) => [{ data: { error: { message, type, code: null } } }],
    },
    openai_responses: {
      words: (text: string) => [named({ type: 'response.created', response: { id: 'r', model: 'served', status: 'in_progress' } }), named({ type: 'response.output_text.delta', delta: text })],
      end: [named({ type: 'response.completed', response: { id: 'r', status: 'completed', usage: { input_tokens: 5, output_tokens: 3 } } })],
      error: (message: string, type: string) => [named({ type: 'error', code: type, message, param: null })],
    },
    'google-genai': {
      words: (text: string) => [{ data: { candidates: [{ content: { role: 'model', parts: [{ text }] } }] } }],
      end: [{ data: { candidates: [{ content: { role: 'model', parts: [] }, finishReason: 'STOP' }] } }],
      error: (message: string, type: string) => [{ bare: { error: { code: type === 'invalid_request_error' ? 400 : 500, message, status: type } } }],
    },
  } as const;
  const protocols = ['anthropic', 'openai', 'openai_responses', 'google-genai'] as const;

  it.each(protocols)('%s: an error of the service inside the stream is asked again; nothing of the broken answer is kept', async (protocol) => {
    const { words, end, error } = SHAPES[protocol];
    const seen = network([sse(...words('Half of it'), ...error('Upstream HTTP/2 stream failed', 'upstream_error')), sse(...words('All of it.'), ...end)]);
    const live: ModelLive[] = [];
    const outcome = await ask(protocol, (event) => live.push(event));
    expect(outcome).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'All of it.' }] });
    expect(seen.count).toBe(2);
    // A face that shows what comes clears it at the retry: what follows is the new answer from its start.
    expect(live.map((event) => (event.kind === 'delta' ? (event.part.type === 'text' ? event.part.text : '') : `retry ${event.kind === 'retry' ? String(event.why) : ''}`)).filter((one) => one !== '')).toEqual(['Half of it', 'retry service', 'All of it.']);
  });

  it.each(protocols)('%s: still broken after the last retry: the service\'s own words, without ours in front, and that it may pass', async (protocol) => {
    const { words, error } = SHAPES[protocol];
    const seen = network([sse(...words('Half'), ...error('Upstream HTTP/2 stream failed', 'upstream_error'))]);
    const outcome = await ask(protocol);
    expect(outcome).toMatchObject({ failure: 'other', kind: 'service', transient: true });
    expect('failure' in outcome ? outcome.message : '').toMatch(/^(?:500 · )?upstream_error: Upstream HTTP\/2 stream failed$/);
    expect(seen.count).toBe(3);
  });

  it.each(protocols)('%s: one that says the request is wrong, withheld or too long is not asked again', async (protocol) => {
    const { words, error } = SHAPES[protocol];
    const told = async (message: string, type: string): Promise<[number, FailureKind | undefined]> => {
      const seen = network([sse(...words('Half'), ...error(message, type))]);
      const outcome = await ask(protocol);
      return [seen.count, 'failure' in outcome ? outcome.kind : undefined];
    };
    expect(await told('messages.1: unexpected field', 'invalid_request_error')).toEqual([1, 'request']);
    expect(await told('Output blocked by content filtering policy', 'invalid_request_error')).toEqual([1, 'blocked']);
    expect(await told('prompt is too long: 210000 tokens > 200000 maximum', 'invalid_request_error')).toEqual([1, 'too-large']);
  });

  it('a gateway that puts a status in the body, or no name at all', async () => {
    const { words } = SHAPES.openai;
    const told = async (error: unknown): Promise<[number, FailureKind | undefined, string]> => {
      const seen = network([sse(...words('Half'), { data: { error } })]);
      const outcome = await ask('openai');
      return 'failure' in outcome ? [seen.count, outcome.kind, outcome.message] : [seen.count, undefined, ''];
    };
    expect(await told({ message: 'Upstream HTTP/2 stream failed' })).toEqual([3, 'service', 'Upstream HTTP/2 stream failed']);
    expect(await told({ message: 'upstream connect error', code: 503 })).toEqual([3, 'overloaded', '503 · upstream connect error']);
    expect(await told({ message: 'no such account', code: 401 })).toEqual([1, 'key', '401 · no such account']);
    expect(await told('Upstream HTTP/2 stream failed')).toEqual([3, 'service', 'Upstream HTTP/2 stream failed']);
  });

  it('generateContent: an error sent as an event, of which the library keeps nothing, is not taken for the end of the answer', async () => {
    const { words, end } = SHAPES['google-genai'];
    const seen = network([sse(...words('Half of it'), { data: { error: { code: 503, message: 'The model is overloaded.', status: 'UNAVAILABLE' } } }), sse(...words('All of it.'), ...end)]);
    expect(await ask('google-genai')).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'All of it.' }] });
    expect(seen.count).toBe(2);
  });

  it.each(protocols)('%s: a stream cut before its end is asked again, the first of a connection too', async (protocol) => {
    const { words, end } = SHAPES[protocol];
    const seen = network([sse(...words('Half of it')), sse(...words('All of it.'), ...end)]);
    expect(await ask(protocol)).toMatchObject({ finish: 'end', said: [{ type: 'text', text: 'All of it.' }] });
    expect(seen.count).toBe(2);
  });

  /** One connection asked again and again: what it learns about its service stays. The libraries take `fetch` when made. */
  const connection = (protocol: Connection['protocol'], replies: readonly Reply[]): { ask: () => Promise<Answer | Failure>; seen: { count: number } } => {
    const seen = network(replies);
    const { model } = connect({ protocol, model: 'm', key: 'k', baseUrl: 'https://service.example/v1' }, { retries: 3, sleep: async () => undefined });
    return { seen, ask: () => model.ask({ system: 'S', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi' }], source: { session: 's', line: 0 } }] }, new AbortController().signal, () => undefined) };
  };
  const answered = (text: string): object => ({ finish: 'end', said: [{ type: 'text', text }] });

  it.each(protocols)('%s: one that never marks an end is asked once more, once, and then believed, in the next session as well', async (protocol) => {
    const { words } = SHAPES[protocol];
    const { ask: again, seen } = connection(protocol, [sse(...words('Unmarked.'))]);
    expect(await again()).toMatchObject(answered('Unmarked.'));
    expect(seen.count).toBe(2);
    expect(await again()).toMatchObject(answered('Unmarked.'));
    expect(seen.count).toBe(3);
    const next = connection(protocol, [sse(...words('Unmarked.'))]);
    expect(await next.ask()).toMatchObject(answered('Unmarked.'));
    expect(next.seen.count).toBe(1);
    // The connection was changed: found out anew.
    forgetAnswered();
    const anew = connection(protocol, [sse(...words('Unmarked.'))]);
    expect(await anew.ask()).toMatchObject(answered('Unmarked.'));
    expect(anew.seen.count).toBe(2);
  });

  it.each(protocols)('%s: one that marked an end before is known by it in the next session: cut twice running is still cut', async (protocol) => {
    const { words, end } = SHAPES[protocol];
    expect(await connection(protocol, [sse(...words('Marked.'), ...end)]).ask()).toMatchObject(answered('Marked.'));
    const { ask: again, seen } = connection(protocol, [sse(...words('Half')), sse(...words('Half of')), sse(...words('Whole.'), ...end)]);
    expect(await again()).toMatchObject(answered('Whole.'));
    expect(seen.count).toBe(3);
  });

  it('one that marked an end before and now marks none, however often it is asked, is found out anew at the next question', async () => {
    const { words, end } = SHAPES.openai;
    expect(await connection('openai', [sse(...words('Marked.'), ...end)]).ask()).toMatchObject(answered('Marked.'));
    const { ask: again, seen } = connection('openai', [sse(...words('Unmarked.'))]);
    expect(await again()).toMatchObject({ failure: 'other', kind: 'service' });
    expect(seen.count).toBe(4);
    expect(await again()).toMatchObject(answered('Unmarked.'));
    expect(seen.count).toBe(6);
  });

  it('what the attempts before it used is told with the answer, as far as the service said: every one is paid for', async () => {
    const { words, end, error } = SHAPES.anthropic;
    const seen = network([sse(...words('Half'), ...error('Broken', 'api_error')), json(529, { type: 'error', error: { type: 'overloaded_error', message: 'Overloaded' } }), sse(...words('Half of'), ...error('Broken', 'api_error')), sse(...words('Whole.'), ...end)]);
    const { model } = connect({ protocol: 'anthropic', model: 'm', key: 'k', baseUrl: 'https://service.example' }, { retries: 3, sleep: async () => undefined });
    const question = { system: 'S', tools: [], messages: [{ role: 'user' as const, who: 'person' as const, parts: [{ type: 'text' as const, text: 'Hi' }], source: { session: 's', line: 0 } }] };
    const outcome = await model.ask(question, new AbortController().signal, () => undefined);
    expect(seen.count).toBe(4);
    // One said nothing of it: of two it is known.
    expect(outcome).toMatchObject({ finish: 'end', cost: { in: 5, out: 3, before: { tries: 3, why: 'service', in: 10, out: 2, cacheRead: 0, cacheWrite: 0 } } });
  });

  it('nothing is made up where the service said nothing: neither for a stream that broke, nor for a request refused', async () => {
    const { words, end } = SHAPES.openai;
    network([sse(...words('Half')), json(503, { error: { message: 'Overloaded' } }), sse(...words('Whole.'), ...end)]);
    const outcome = (await ask('openai')) as Answer;
    expect(outcome.cost.before).toEqual({ tries: 2, ms: expect.any(Number) as unknown, why: 'overloaded' });
  });

  it('given up on, the last attempt says what it used itself, and what those before it used', async () => {
    network([sse(...SHAPES.anthropic.words('Half'), ...SHAPES.anthropic.error('Broken', 'api_error'))]);
    expect(await ask('anthropic')).toMatchObject({ failure: 'other', cost: { in: 5, out: 1, before: { tries: 2, in: 10, out: 2 } } });
  });

  it('a question asked only once is answered by what came', async () => {
    const seen = network([sse(...SHAPES.openai.words('OK'))]);
    const { model } = connect({ protocol: 'openai', model: 'm', key: 'k', baseUrl: 'https://service.example/v1' }, { retries: 0, sleep: async () => undefined });
    expect(await model.ask({ system: 'S', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi' }], source: { session: 's', line: 0 } }] }, new AbortController().signal, () => undefined)).toMatchObject(answered('OK'));
    expect(seen.count).toBe(1);
  });
});

describe('what the person is told while it is asked again', () => {
  it('each wait says which time, of how many, why, and the service\'s own words', async () => {
    network([messages(529, 'overloaded_error', 'Overloaded'), messages(429, 'rate_limit_error', 'Slow down'), messages(401, 'authentication_error', 'invalid x-api-key')]);
    const live: ModelLive[] = [];
    const outcome = await ask('anthropic', (event) => live.push(event));
    expect(live).toEqual([
      { kind: 'retry', attempt: 1, of: 2, inMs: 1000, why: 'overloaded', reason: '529 · overloaded_error: Overloaded' },
      { kind: 'retry', attempt: 2, of: 2, inMs: 2000, why: 'rate', reason: '429 · rate_limit_error: Slow down' },
    ]);
    expect(outcome).toMatchObject({ failure: 'unavailable', kind: 'key', message: '401 · authentication_error: invalid x-api-key' });
  });

  it('not reached: the words say what the computer said, not only that it failed', async () => {
    network([unreached('ENOTFOUND', 'getaddrinfo ENOTFOUND service.example')]);
    expect(await ask('openai')).toMatchObject({ kind: 'unreachable', transient: true, message: 'Connection error. (getaddrinfo ENOTFOUND service.example)' });
  });

  it('a page instead of an answer: its words, without its markup', async () => {
    network([page(404, '<html><head><title>404 Not Found</title><style>a{}</style></head><body><h1>404 Not Found</h1><hr>nginx</body></html>')]);
    expect(await ask('openai')).toMatchObject({ kind: 'address', message: '404 · 404 Not Found nginx' });
  });

  it('a certificate not trusted, or a proxy that wants a password, is told at once: asking again changes nothing', async () => {
    const seen = network([unreached('SELF_SIGNED_CERT_IN_CHAIN', 'self-signed certificate in certificate chain')]);
    const outcome = await ask('openai');
    expect(outcome).toMatchObject({ kind: 'certificate' });
    expect(outcome).not.toHaveProperty('transient');
    expect(seen.count).toBe(1);
    const proxied = network([unreached('UND_ERR_ABORTED', 'Proxy response (407) !== 200 when HTTP Tunneling')]);
    expect(await ask('openai')).toMatchObject({ kind: 'proxy' });
    expect(proxied.count).toBe(1);
  });

  it('while it waits to ask again, the person can have it ask now', async () => {
    network([messages(529, 'overloaded_error', 'Overloaded'), messages(401, 'authentication_error', 'invalid x-api-key')]);
    const slow = connect({ protocol: 'anthropic', model: 'm', key: 'k', baseUrl: 'https://service.example' });
    const began = Date.now();
    const outcome = await slow.model.ask({ system: 'S', tools: [], messages: [{ role: 'user', who: 'person', parts: [{ type: 'text', text: 'Hi' }], source: { session: 's', line: 0 } }] }, new AbortController().signal, () => undefined, (askNow) => setTimeout(askNow, 20));
    expect(outcome).toMatchObject({ kind: 'key' });
    // The first wait is a second.
    expect(Date.now() - began).toBeLessThan(700);
  });
});

describe('the proxy the environment names', () => {
  it('is what refused, when the address refused is its own', () => {
    const refused = { address: '127.0.0.1', port: 7890 };
    expect(proxyRefused(refused, { HTTPS_PROXY: 'http://127.0.0.1:7890' })).toBe(true);
    expect(proxyRefused(refused, { https_proxy: 'http://localhost:7890' })).toBe(true);
    expect(proxyRefused({ address: '::1', port: 7890 }, { HTTPS_PROXY: 'http://localhost:7890' })).toBe(true);
    expect(proxyRefused(refused, { HTTPS_PROXY: 'http://127.0.0.1:8080' })).toBe(false);
    expect(proxyRefused(refused, {})).toBe(false);
    expect(proxyRefused(refused, { HTTPS_PROXY: 'not an address' })).toBe(false);
  });
});
