import {
  APIConnectionError,
  APIContextOverflowError,
  APIEmptyResponseError,
  APIFinishReasonError,
  APIOrphanedToolCallError,
  APIProviderRateLimitError,
  APIStatusError,
  APIStreamFormatError,
  APITimeoutError,
  ChatProviderError,
  isContextOverflowMessage,
  isOrphanedToolCallError,
  isRetryableGenerateError,
  normalizeAPIStatusError,
  readRetryAfterMsFromHeaders,
} from '#/errors';
import { describe, expect, it } from 'vitest';

describe('ChatProviderError', () => {
  it('is an instance of Error', () => {
    const err = new ChatProviderError('base error');
    expect(err).toBeInstanceOf(Error);
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err.message).toBe('base error');
    expect(err.name).toBe('ChatProviderError');
  });
});

describe('APIConnectionError', () => {
  it('extends ChatProviderError', () => {
    const err = new APIConnectionError('connection refused');
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('APIConnectionError');
    expect(err.message).toBe('connection refused');
  });
});

describe('APITimeoutError', () => {
  it('extends ChatProviderError', () => {
    const err = new APITimeoutError('request timed out after 30s');
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('APITimeoutError');
    expect(err.message).toBe('request timed out after 30s');
  });
});

describe('APIStatusError', () => {
  it('extends ChatProviderError and stores status code', () => {
    const err = new APIStatusError(429, 'rate limited', 'req-abc');
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('APIStatusError');
    expect(err.message).toBe('rate limited');
    expect(err.statusCode).toBe(429);
    expect(err.requestId).toBe('req-abc');
  });

  it('accepts null requestId', () => {
    const err = new APIStatusError(500, 'server error', null);
    expect(err.statusCode).toBe(500);
    expect(err.requestId).toBeNull();
  });

  it('defaults requestId to null when omitted', () => {
    const err = new APIStatusError(502, 'bad gateway');
    expect(err.statusCode).toBe(502);
    expect(err.requestId).toBeNull();
  });
});

describe('APIEmptyResponseError', () => {
  it('extends ChatProviderError', () => {
    const err = new APIEmptyResponseError('empty response');
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('APIEmptyResponseError');
    expect(err.message).toBe('empty response');
  });
});

describe('APIContextOverflowError', () => {
  it('extends APIStatusError and preserves HTTP details', () => {
    const err = new APIContextOverflowError(400, 'Context length exceeded', 'req-context');
    expect(err).toBeInstanceOf(APIStatusError);
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err.name).toBe('APIContextOverflowError');
    expect(err.statusCode).toBe(400);
    expect(err.requestId).toBe('req-context');
  });
});

describe('APIFinishReasonError', () => {
  it('extends ChatProviderError and preserves the raw finish reason', () => {
    const err = new APIFinishReasonError('Provider stream ended with finish_reason "error"', 'error');
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err).toBeInstanceOf(Error);
    expect(err.name).toBe('APIFinishReasonError');
    expect(err.message).toBe('Provider stream ended with finish_reason "error"');
    expect(err.rawFinishReason).toBe('error');
  });
});

describe('APIProviderRateLimitError', () => {
  it('extends APIStatusError with status 429', () => {
    const err = new APIProviderRateLimitError('too many requests', 'req-429');
    expect(err).toBeInstanceOf(APIStatusError);
    expect(err).toBeInstanceOf(ChatProviderError);
    expect(err.name).toBe('APIProviderRateLimitError');
    expect(err.statusCode).toBe(429);
    expect(err.requestId).toBe('req-429');
  });

  it('defaults requestId to null when omitted', () => {
    const err = new APIProviderRateLimitError('rate limited');
    expect(err.requestId).toBeNull();
  });

  it('defaults reason to UNKNOWN when not provided', () => {
    const err = new APIProviderRateLimitError('rate limited');
    expect(err.reason).toBe('UNKNOWN');
  });

  it('carries the reason passed in', () => {
    const err = new APIProviderRateLimitError('quota will reset', null, 'QUOTA_EXHAUSTED');
    expect(err.reason).toBe('QUOTA_EXHAUSTED');
  });
});

describe('isRetryableGenerateError', () => {
  it('matches transient provider errors and empty generate responses', () => {
    expect(isRetryableGenerateError(new APIConnectionError('conn'))).toBe(true);
    expect(isRetryableGenerateError(new APITimeoutError('timeout'))).toBe(true);
    expect(isRetryableGenerateError(new APIEmptyResponseError('empty'))).toBe(true);
  });

  it.each([408, 429, 500, 501, 502, 503, 504, 520, 524])('treats HTTP %i as retryable', (statusCode) => {
    expect(isRetryableGenerateError(new APIStatusError(statusCode, 'retryable'))).toBe(true);
  });

  it.each([400, 401, 402, 403, 404, 409, 413, 422])('treats HTTP %i as non-retryable', (statusCode) => {
    expect(isRetryableGenerateError(new APIStatusError(statusCode, 'non-retryable'))).toBe(false);
  });

  it('does not retry context overflow or unknown errors', () => {
    expect(
      isRetryableGenerateError(new APIContextOverflowError(400, 'Context length exceeded')),
    ).toBe(false);
    expect(isRetryableGenerateError(new Error('boom'))).toBe(false);
    expect(isRetryableGenerateError('boom')).toBe(false);
  });

  it('retries structurally malformed streams (upstream breakage, not a bad request)', () => {
    const error = new APIStreamFormatError(
      'Received a tool call argument delta for unknown index 7. Provider: X, model: Y',
    );
    expect(error).toBeInstanceOf(ChatProviderError);
    expect(error.name).toBe('APIStreamFormatError');
    expect(isRetryableGenerateError(error)).toBe(true);
    // A plain wrapped Error with the same message stays non-retryable: only
    // the typed class carries the "upstream stream breakage" verdict.
    expect(isRetryableGenerateError(new Error(error.message))).toBe(false);
  });

  it('retries every rate-limit 429, including quota-exhausted messages', () => {
    const transient = new APIProviderRateLimitError('rate limit per minute', null, 'RATE_LIMIT_EXCEEDED');
    const capacity = new APIProviderRateLimitError('overloaded', null, 'MODEL_CAPACITY_EXHAUSTED');
    const quota = new APIProviderRateLimitError('quota will reset', null, 'QUOTA_EXHAUSTED');
    const unknown = new APIProviderRateLimitError('something odd', null, 'UNKNOWN');

    expect(isRetryableGenerateError(transient)).toBe(true);
    expect(isRetryableGenerateError(capacity)).toBe(true);
    expect(isRetryableGenerateError(quota)).toBe(true);
    expect(isRetryableGenerateError(unknown)).toBe(true);
  });

  it('retries in-band finish_reason "error" failures (Mistral-style terminal signal)', () => {
    expect(
      isRetryableGenerateError(
        new APIFinishReasonError('Provider stream ended with finish_reason "error"', 'error'),
      ),
    ).toBe(true);
  });

  it('retries status-less server-busy load wording', () => {
    // Provider wording without any HTTP status: the serving node is full.
    expect(isRetryableGenerateError(new ChatProviderError('server_busy'))).toBe(true);
    expect(isRetryableGenerateError(new ChatProviderError('Server Busy'))).toBe(true);
    expect(isRetryableGenerateError(new ChatProviderError('upstream server-busy, try later'))).toBe(
      true,
    );
    expect(
      isRetryableGenerateError(new ChatProviderError('The servers are currently busy')),
    ).toBe(true);
    expect(isRetryableGenerateError(new ChatProviderError('servers are busy right now'))).toBe(true);
    expect(isRetryableGenerateError(new ChatProviderError('server is busy'))).toBe(true);
    expect(isRetryableGenerateError(new ChatProviderError('Server is currently busy'))).toBe(true);
  });

  it('keeps account-level wording non-retryable even next to server-busy wording', () => {
    // Denylist wins: "connection limit" is an account/limit problem, not load.
    expect(isRetryableGenerateError(new ChatProviderError('Connection limit exceeded'))).toBe(false);
    expect(
      isRetryableGenerateError(new ChatProviderError('server_busy: connection limit reached')),
    ).toBe(false);
    // Precision: "busy" alone, or a "server" token glued to another word,
    // must not become retryable by accident.
    expect(isRetryableGenerateError(new ChatProviderError('the agent is busy'))).toBe(false);
    expect(isRetryableGenerateError(new ChatProviderError('myserver-busy-marker'))).toBe(false);
  });

  it('classifies status-less ChatProviderError messages conservatively', () => {
    // Typed Responses stream events / gateway wording without an HTTP status.
    expect(
      isRetryableGenerateError(
        new ChatProviderError('OpenAI Responses stream error: overloaded, try again'),
      ),
    ).toBe(true);
    expect(
      isRetryableGenerateError(
        new ChatProviderError('OpenAI Responses response.failed: server_error: [503] blown'),
      ),
    ).toBe(true);
    expect(
      isRetryableGenerateError(
        new ChatProviderError('OpenAI Responses stream error: rate_limit_exceeded: too many requests'),
      ),
    ).toBe(true);
    expect(
      isRetryableGenerateError(
        new ChatProviderError('Error: Streaming response failed: [500] engine hiccup'),
      ),
    ).toBe(true);

    // Quota / billing exhaustion never retries — even when the text also
    // contains transient-looking words (denylist wins over retry patterns).
    expect(
      isRetryableGenerateError(new ChatProviderError('insufficient_quota: key budget exceeded')),
    ).toBe(false);
    expect(isRetryableGenerateError(new ChatProviderError('You are out of budget'))).toBe(false);
    expect(isRetryableGenerateError(new ChatProviderError('billing hold on account'))).toBe(false);
    expect(isRetryableGenerateError(new ChatProviderError('Connection limit exceeded'))).toBe(false);
    expect(
      isRetryableGenerateError(
        new ChatProviderError('insufficient_quota: rate limit exceeded, try later'),
      ),
    ).toBe(false);
    expect(
      isRetryableGenerateError(
        new ChatProviderError('usage limit reached while server was overloaded'),
      ),
    ).toBe(false);

    // Unknown or malformed wording stays non-retryable.
    expect(isRetryableGenerateError(new ChatProviderError('something completely unrelated'))).toBe(
      false,
    );
    expect(
      isRetryableGenerateError(new ChatProviderError('Streaming response failed: [500')),
    ).toBe(false);
    expect(
      isRetryableGenerateError(new ChatProviderError('Streaming response failed: [5000] bad')),
    ).toBe(false);
    expect(isRetryableGenerateError(new Error('boom'))).toBe(false);
  });
});

describe('error hierarchy instanceof checks', () => {
  it('all error types are instanceof ChatProviderError', () => {
    const errors = [
      new APIConnectionError('conn'),
      new APITimeoutError('timeout'),
      new APIStatusError(400, 'status', null),
      new APIContextOverflowError(400, 'context length exceeded'),
      new APIProviderRateLimitError('rate limited'),
      new APIEmptyResponseError('empty'),
      new APIFinishReasonError('finish_reason "error"', 'error'),
    ];

    for (const err of errors) {
      expect(err).toBeInstanceOf(ChatProviderError);
    }
  });

  it('specific types are distinguishable', () => {
    const connErr = new APIConnectionError('conn');
    const statusErr = new APIStatusError(400, 'status', null);

    expect(connErr).not.toBeInstanceOf(APIStatusError);
    expect(statusErr).not.toBeInstanceOf(APIConnectionError);
  });

  it('can catch with ChatProviderError and inspect subtype', () => {
    const err: ChatProviderError = new APIStatusError(404, 'not found', 'req-123');

    if (err instanceof APIStatusError) {
      expect(err.statusCode).toBe(404);
      expect(err.requestId).toBe('req-123');
    } else {
      expect.unreachable('Expected APIStatusError');
    }
  });
});

describe('normalizeAPIStatusError', () => {
  it.each([
    [400, 'Context length exceeded'],
    [400, 'Exceeded max tokens'],
    [413, 'Context length exceeded'],
    [422, 'Maximum context window exceeded'],
    [400, 'context_length_exceeded'],
    [422, 'Too many tokens in prompt'],
    [400, 'prompt is too long: 210000 tokens exceeds the maximum'],
    [400, 'input token count 131072 exceeds the maximum number of tokens allowed'],
    [400, 'Invalid request: Your request exceeded model token limit: 262144 (requested: 274613)'],
    [400, 'input length and `max_tokens` exceed context limit: 197000 + 21333 > 200000, decrease input length or `max_tokens` and try again'],
    [400, 'Range of input length should be [1, 129024]'],
    [400, 'Prompt too long'],
    [400, 'Prompt exceeds max length'],
    [400, 'the request exceeds the available context size, try increasing it'],
    [422, 'Input validation error: `inputs` tokens + `max_new_tokens` must be <= 8192. Given: 8000 `inputs` tokens and 512 `max_new_tokens`'],
    [400, 'Prompt 超长'],
    [400, '输入内容超出最大长度限制'],
    [400, '输入过长'],
    [400, '上下文长度超过模型限制'],
    [400, '请求超出模型最大上下文长度'],
    [400, '輸入超過最大長度'],
    [400, 'Input is too long for requested model.'],
    [400, "This model's maximum prompt length is 131072 but the request contains 160000 tokens."],
    [400, 'Please reduce the length of the messages or completion.'],
    [400, 'Input length 210000 exceeds the maximum allowed input length of 200000 tokens.'],
    [400, 'prompt token count of 140000 exceeds the limit of 128000'],
    [400, 'Prompt has 40,000 tokens, but the configured context size is 32,768 tokens'],
    [400, '输入 token 数超过模型上限'],
    [400, '请求的 Token 数量超出限制'],
    [400, '请求 token 数超过模型限制（输入与输出之和）'],
    [400, 'ValidationException: Input is too long.'],
    [400, 'input tokens exceed the limit of 32768'],
  ])('normalizes %i "%s" to APIContextOverflowError', (statusCode, message) => {
    const error = normalizeAPIStatusError(statusCode, message, 'req-context');
    expect(error).toBeInstanceOf(APIContextOverflowError);
    expect(error.statusCode).toBe(statusCode);
    expect(error.requestId).toBe('req-context');
  });

  it.each([
    [401, 'Context length exceeded'],
    [500, 'Context length exceeded'],
    [400, 'Bad request'],
    [422, 'Invalid tool schema'],
    [400, 'max_tokens must be less than or equal to 4096'],
    [422, 'max_output_tokens must not exceed 8192'],
    [400, 'max tokens must not exceed the configured output limit'],
    [400, '请求频率超过限制'],
    [400, '图片大小超出限制'],
    [400, '您的 token 用量已超出限制'],
    [400, '工具名称长度不能超过 64'],
    [400, 'max_tokens 超出范围'],
    [400, 'max_tokens: 65536 exceeds the limit of 8192'],
    [400, '每分钟输入 token 频率超过限制'],
    [400, '请求的 token 额度已超过'],
    [400, 'Tool description: input name is too long'],
    // About how much may be asked in a time, what is left to spend, or how long an answer may be: a shorter conversation changes none of it.
    [400, 'Number of input tokens per minute exceeded the limit of 40000'],
    [400, 'Daily input token quota exceeded the limit of 1000000'],
    [400, 'Input tokens (TPM) exceeded the limit of 40000'],
    [400, '请求 token 数超过每分钟限制，请稍后重试'],
    [400, '当前请求 token 超过 TPM 限制'],
    [400, '请求消耗 token 超出账户余额'],
    [400, '输入 token 超出套餐限制'],
    [400, '请求的 max_tokens 超过模型最大输出长度 8192'],
    [400, '输入的 max_tokens 超过最大长度 8192'],
    [400, 'Input is too long to be moderated'],
    [400, 'tools.0.function.description: input is too long'],
  ])('keeps %i "%s" as APIStatusError', (statusCode, message) => {
    const error = normalizeAPIStatusError(statusCode, message);
    expect(error).toBeInstanceOf(APIStatusError);
    expect(error).not.toBeInstanceOf(APIContextOverflowError);
  });

  it('normalizes 429 to APIProviderRateLimitError', () => {
    const error = normalizeAPIStatusError(429, 'Too Many Requests', 'req-rate');
    expect(error).toBeInstanceOf(APIProviderRateLimitError);
    expect(error).toBeInstanceOf(APIStatusError);
    expect(error.statusCode).toBe(429);
    expect(error.requestId).toBe('req-rate');
  });

  it('parses the reason from the 429 message', () => {
    const quota = normalizeAPIStatusError(429, 'Your quota will reset after 24h');
    const capacity = normalizeAPIStatusError(429, 'The model is overloaded');
    const rateLimit = normalizeAPIStatusError(429, 'rate limit per minute exceeded');
    expect((quota as APIProviderRateLimitError).reason).toBe('QUOTA_EXHAUSTED');
    expect((capacity as APIProviderRateLimitError).reason).toBe('MODEL_CAPACITY_EXHAUSTED');
    expect((rateLimit as APIProviderRateLimitError).reason).toBe('RATE_LIMIT_EXCEEDED');
  });
});

describe('APIOrphanedToolCallError classification', () => {
  it('normalizeAPIStatusError maps 400 orphaned-history messages to the typed error', () => {
    const insufficient = normalizeAPIStatusError(
      400,
      'messages.6: insufficient tool messages following assistant tool_calls',
    );
    expect(insufficient).toBeInstanceOf(APIOrphanedToolCallError);
    expect(insufficient.statusCode).toBe(400);

    const followed = normalizeAPIStatusError(
      400,
      "messages.4: `tool_calls` must be followed by tool messages",
    );
    expect(followed).toBeInstanceOf(APIOrphanedToolCallError);
  });

  it('normalizeAPIStatusError leaves unrelated 400s as plain APIStatusError', () => {
    const malformed = normalizeAPIStatusError(400, 'invalid arguments for tool_calls: malformed JSON');
    expect(malformed).toBeInstanceOf(APIStatusError);
    expect(malformed).not.toBeInstanceOf(APIOrphanedToolCallError);
  });

  it('isOrphanedToolCallError matches the typed error by class', () => {
    expect(isOrphanedToolCallError(new APIOrphanedToolCallError(400, 'x'))).toBe(true);
  });

  it('isOrphanedToolCallError matches wrapped errors by message, in any fragment order', () => {
    expect(isOrphanedToolCallError(new Error('insufficient tool messages'))).toBe(true);
    expect(
      isOrphanedToolCallError(new Error('must be followed by tool messages (tool_calls)')),
    ).toBe(true);
    // An application error's wrapping: prefix text around the provider message.
    expect(
      isOrphanedToolCallError(new Error('provider.api_error: insufficient tool messages (request id abc)')),
    ).toBe(true);
  });

  it('isOrphanedToolCallError rejects transient 400s that merely mention tool_calls', () => {
    expect(isOrphanedToolCallError(new Error('invalid arguments for tool_calls: malformed JSON'))).toBe(false);
    expect(isOrphanedToolCallError(new APIStatusError(400, 'bad request'))).toBe(false);
    expect(isOrphanedToolCallError(new Error('network unreachable'))).toBe(false);
  });
});

describe('isContextOverflowMessage (errors without a status: inside a stream already open)', () => {
  it.each([
    ['This model\'s maximum context length is 8192 tokens. However, your messages resulted in 9000 tokens.', true],
    ['{"type":"error","error":{"type":"invalid_request_error","message":"prompt is too long: 210000 tokens > 200000 maximum"}}', true],
    ['Prompt 超长', true],
    // Without a word for the window, but with nothing else it could be.
    ['input is too long: 210000 tokens > 200000 maximum', true],
    ['The input is too long.', true],
    ['Your input is too long.', true],
    ['Input is too long for qwen-plus', true],
    ['input tokens 140000 + max_tokens 8192 exceeded the limit of 131072', true],
    ['输入 token 数超过 max_input_tokens 限制 32768', true],
    ['输入与最大输出 token 之和超过模型上限 32768', true],
    ['Input tokens exceed the configured limit of 272000 tokens. Your messages resulted in 285163 tokens.', true],
    ['Request body too large for gpt-4o model. Max size: 8000 tokens.', true],
    ['Unable to submit request because the input token count is 1056234 but model only supports up to 1048576. Reduce the input token count and try again.', true],
    ['The decoder prompt (length 8359) is longer than the maximum model length of 8192. Make sure that `max_model_len` is no smaller than the number of text tokens.', true],
    ['输入 token 数量超过模型上限 32768', true],
    // Over a limit that a shorter conversation does not change.
    ['您的账户本月 token 用量超过模型上限，请充值后再试', false],
    ['今日 token 用量超过模型限制', false],
    ['每分钟 token 用量超过模型限制', false],
    ['输入和输出 token 总数超过今日配额', false],
    ['prompt length + max_output_tokens exceeds your remaining quota', false],
    ['Input is too long for text-moderation-latest', false],
    ['内容审核：输入内容超过审核最大长度', false],
    ['请求 tokens 超限，请稍后再试', false],
    ['请求 token 超过并发限制', false],
    ['请求的 token 已超过今日上限', false],
    ['请求 token 数超过账户限制', false],
    ['prompt tokens used exceeded the limit of 5000000 for this key', false],
    ['input tokens this hour exceeded the limit of 500000', false],
    ['请求 token 已超过有效期', false],
    ['消息数量超过最大长度 100', false],
    ['请求 token 数超过模型每分钟上限', false],
    ['input tokens: 50000 tokens > 40000 maximum per minute', false],
    ['Input is too long for this field', false],
    ['输出 token 数超过模型上限', false],
    ['Connection limit exceeded', false],
    ['insufficient_quota: key budget exceeded', false],
    ['Overloaded', false],
  ])('%j -> %j', (message, expected) => {
    expect(isContextOverflowMessage(message)).toBe(expected);
  });
});

describe('readRetryAfterMsFromHeaders', () => {
  const now = Date.parse('2026-12-18T07:28:00Z');
  const read = (headers: Record<string, string>): number | undefined =>
    readRetryAfterMsFromHeaders((name) => headers[name], now);

  it.each<[Record<string, string>, number | undefined]>([
    [{ 'retry-after-ms': '2500' }, 2500],
    [{ 'retry-after-ms': '2500', 'retry-after': '9' }, 2500],
    [{ 'retry-after-ms': 'soon', 'retry-after': '3' }, 3000],
    [{ 'retry-after': '7' }, 7000],
    [{ 'retry-after': '1.5' }, 1500],
    [{ 'retry-after': 'Fri, 18 Dec 2026 07:28:30 GMT' }, 30_000],
    [{ 'retry-after': '120' }, 120_000],
    [{ 'retry-after': '18000' }, 5 * 3600_000],
    [{ 'retry-after': '99999999999999' }, 31 * 24 * 3600_000],
    [{ 'retry-after': '0' }, undefined],
    [{ 'retry-after': 'Fri, 18 Dec 2026 07:27:00 GMT' }, undefined],
    [{ 'retry-after': 'later' }, undefined],
    [{}, undefined],
  ])('%j -> %j', (headers, expected) => {
    expect(read(headers)).toBe(expected);
  });
});
