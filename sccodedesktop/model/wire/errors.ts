import type { RateLimitReason } from './rate-limit-utils.ts';
import { parseRateLimitReason } from './rate-limit-utils.ts';

/**
 * Base error for all chat provider errors.
 */
export class ChatProviderError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ChatProviderError';
  }
}

/**
 * The converted error with the library's own kept beneath it (`cause`): its body, its code, and what the system said
 * when nothing was reached are read from there (`../failures.ts`).
 */
export function beneath<E extends ChatProviderError>(converted: E, original: unknown): E {
  if (converted !== original && converted.cause === undefined) converted.cause = original;
  return converted;
}

/**
 * Network-level connection failure.
 */
export class APIConnectionError extends ChatProviderError {
  constructor(message: string) {
    super(message);
    this.name = 'APIConnectionError';
  }
}

/**
 * Request timed out.
 */
export class APITimeoutError extends ChatProviderError {
  constructor(message: string) {
    super(message);
    this.name = 'APITimeoutError';
  }
}

/**
 * HTTP status error from the API.
 */
export class APIStatusError extends ChatProviderError {
  readonly statusCode: number;
  readonly requestId: string | null;
  /** The wait the service asked for before the next request, in milliseconds, when it named one. */
  readonly retryAfterMs: number | undefined;

  constructor(statusCode: number, message: string, requestId?: string | null, retryAfterMs?: number | undefined) {
    super(message);
    this.name = 'APIStatusError';
    this.statusCode = statusCode;
    this.requestId = requestId ?? null;
    this.retryAfterMs = retryAfterMs;
  }
}

/**
 * HTTP status error that specifically means the request exceeded the model
 * context window.
 */
export class APIContextOverflowError extends APIStatusError {
  constructor(statusCode: number, message: string, requestId?: string | null) {
    super(statusCode, message, requestId);
    this.name = 'APIContextOverflowError';
  }
}

/**
 * HTTP status error that specifically means the provider rate-limited the
 * request. Carries a `reason` so retry logic can pick the right backoff
 * (quota exhaustion needs 30min or a credential switch; a transient 529
 * just needs 45s) instead of treating every 429 the same.
 */
export class APIProviderRateLimitError extends APIStatusError {
  readonly reason: RateLimitReason;

  constructor(
    message: string,
    requestId?: string | null,
    reason?: RateLimitReason,
    retryAfterMs?: number | undefined,
  ) {
    super(429, message, requestId, retryAfterMs);
    this.name = 'APIProviderRateLimitError';
    this.reason = reason ?? 'UNKNOWN';
  }
}

/**
 * The longest `Retry-After` taken as said: a limit may be one of hours or of a
 * month; a larger value is no time to rely on. How long one attempt waits is
 * bounded where it waits (`model/connect.ts`), not here.
 */
export const MAX_RETRY_AFTER_MS = 31 * 24 * 3600_000;

/** The wait a service asked for before the next request, in milliseconds,
 * capped at MAX_RETRY_AFTER_MS: `retry-after-ms` (milliseconds) first, else
 * `retry-after` (seconds, or an HTTP date). Undefined when neither header is
 * there or readable, or the wait is not positive; a failing headers lookup
 * also gives undefined — this is an optimization, never a crash. */
export function readRetryAfterMsFromHeaders(
  get: (name: string) => string | null | undefined,
  now: number = Date.now(),
): number | undefined {
  try {
    const capped = (ms: number): number | undefined =>
      Number.isFinite(ms) && ms > 0 ? Math.min(Math.ceil(ms), MAX_RETRY_AFTER_MS) : undefined;
    const milliseconds = get('retry-after-ms');
    if (milliseconds !== null && milliseconds !== undefined && milliseconds.trim() !== '') {
      const ms = capped(Number(milliseconds));
      if (ms !== undefined) return ms;
    }
    const value = get('retry-after')?.trim();
    if (value === undefined || value === '') return undefined;
    if (/^\d+(?:\.\d+)?$/.test(value)) return capped(Number(value) * 1000);
    return capped(Date.parse(value) - now);
  } catch {
    return undefined;
  }
}

/**
 * HTTP status error meaning the conversation history sent to the provider
 * has orphaned tool calls (an assistant `tool_calls` block whose matching
 * tool results are missing). Recoverable only by rebuilding the history —
 * retrying the same request always fails. Carried as a distinct class so
 * callers can reset the session on THIS kind alone instead of sniffing
 * error message text.
 */
export class APIOrphanedToolCallError extends APIStatusError {
  constructor(statusCode: number, message: string, requestId?: string | null) {
    super(statusCode, message, requestId);
    this.name = 'APIOrphanedToolCallError';
  }
}

/**
 * HTTP status error that specifically means the request body was too large
 * for the provider to accept (HTTP 413). The most common cause is a large
 * media payload (images) accumulated in the conversation history.
 */
export class APIRequestTooLargeError extends APIStatusError {
  constructor(statusCode: number, message: string, requestId?: string | null) {
    super(statusCode, message, requestId);
    this.name = 'APIRequestTooLargeError';
  }
}

/**
 * Message-text parity check shared by normalizeAPIStatusError and
 * isOrphanedToolCallError. Mirrors the historical two-includes semantics:
 * the fragments may appear in any order.
 */
function isOrphanedToolCallMessage(lowerMessage: string): boolean {
  return (
    lowerMessage.includes('insufficient tool messages') ||
    (lowerMessage.includes('tool_calls') && lowerMessage.includes('followed by tool messages'))
  );
}

/**
 * True when an error signals orphaned tool calls in the request history.
 * instanceof is checked first (provider threw the typed error); the message
 * patterns are the fallback for errors that crossed wrapping boundaries
 * (session/RPC layers re-wrapping the provider error).
 */
export function isOrphanedToolCallError(error: unknown): boolean {
  if (error instanceof APIOrphanedToolCallError) return true;
  return isOrphanedToolCallMessage(errorMessage(error).toLowerCase());
}

/**
 * The API returned an empty response (no content, no tool calls).
 */
export class APIEmptyResponseError extends ChatProviderError {
  constructor(message: string) {
    super(message);
    this.name = 'APIEmptyResponseError';
  }
}

/**
 * The provider ended its stream with an in-band failure signal instead of
 * throwing (the finish reason normalized to `'failed'`: chat-completions
 * `"error"`, `"network_error"`, `"insufficient_system_resource"`, Responses
 * status `"failed"`). The adapters only normalize the reason, so the stream is
 * read to its end; the caller raises this for a `'failed'` result. Typed so
 * {@link isRetryableGenerateError} classifies it without message sniffing —
 * the upstream generation broke, the request itself is fine, so the step is
 * worth retrying.
 */
export class APIFinishReasonError extends ChatProviderError {
  /** Raw provider finish reason, preserved verbatim (e.g. `"error"`). */
  readonly rawFinishReason: string;

  constructor(message: string, rawFinishReason: string) {
    super(message);
    this.name = 'APIFinishReasonError';
    this.rawFinishReason = rawFinishReason;
  }
}

/**
 * The provider stream was structurally malformed at the wire level — e.g. a
 * tool-call argument delta naming an index that was never opened, or deltas
 * targeting a block that already closed. This is upstream breakage (gateways
 * that splice or reindex streams), not a malformed request: the request that
 * produced it is identical to the ones that work, so
 * {@link isRetryableGenerateError} classifies it as retryable and the loop
 * bounds those retries so a persistently broken gateway fails fast instead of
 * burning the whole step budget.
 */
export class APIStreamFormatError extends ChatProviderError {
  constructor(message: string) {
    super(message);
    this.name = 'APIStreamFormatError';
  }
}

export function isRetryableGenerateError(error: unknown): boolean {
  if (error instanceof APIConnectionError || error instanceof APITimeoutError) {
    return true;
  }
  if (error instanceof APIEmptyResponseError) {
    return true;
  }
  if (error instanceof APIFinishReasonError) {
    // In-band stream failure reported through the terminal finish reason:
    // upstream breakage, not a malformed request — retry the step.
    return true;
  }
  if (error instanceof APIStreamFormatError) {
    // Structurally malformed stream (unknown tool-call index, deltas for a
    // closed block): upstream breakage, not a malformed request. Bounded
    // retries — a gateway that always splices its tool-call streams never
    // becomes healthy by re-issuing.
    return true;
  }
  if (error instanceof APIProviderRateLimitError) {
    // By its status alone. An account with nothing left is told by its words,
    // before this is asked (`worthAsking` in `../failures.ts`): services
    // phrase limits that clear within a minute as "quota exceeded" as well.
    return true;
  }
  if (error instanceof APIStatusError) {
    // Transient server-side conditions: any 5xx (including Cloudflare's
    // 520-527 family), 408 request-timeout, and a plain 429. Deterministic
    // 4xx (400/401/402/403/404/409/413/422) mean the request itself is wrong
    // — retrying them is futile and only delays the real error.
    return (
      error.statusCode === 429 ||
      error.statusCode === 408 ||
      (error.statusCode >= 500 && error.statusCode < 600)
    );
  }
  if (error instanceof ChatProviderError) {
    // Status-less provider failures (typed stream error events, gateway
    // wording without an HTTP status) fall through to a conservative
    // message policy: never quota/billing; retry only clearly transient
    // upstream/transport wording. Unknown text stays non-retryable.
    return isRetryableProviderMessage(error.message);
  }
  return false;
}

/** Account/limit exhaustion — retrying only burns the budget. */
const NON_RETRYABLE_PROVIDER_MESSAGE_PATTERNS = [
  /insufficient_quota/i,
  /out of budget/i,
  /\bbilling\b/i,
  /usage limit/i,
  /available balance/i,
  /connection limit/i,
] as const;

/**
 * Clearly transient upstream or transport failures when no HTTP status
 * exists. Bracketed 5xx only — bare mid-sentence numbers stay out so we do
 * not invent retryability from unrelated digits (status recovery remains the
 * anchored `Streaming response failed:` prefix path).
 */
const RETRYABLE_PROVIDER_MESSAGE_PATTERNS = [
  /\b(?:429|408)\b/,
  /\[5\d{2}\]/,
  /overloaded/i,
  /high demand/i,
  /rate.?limit/i,
  /too many requests/i,
  /service.?unavailable/i,
  /server.?error/i,
  /internal.?error/i,
  /network error/i,
  /connection (?:error|refused|reset|lost|closed|terminated)/i,
  /timeout|timed? out|terminated/i,
  /stream ended|ended without/i,
  /you can retry your request/i,
  /try your request again/i,
  /please retry your request/i,
  // Status-less server-load wording: the inference server that would serve
  // this request is momentarily full. Deliberately narrow — no bare "busy",
  // and the NON_RETRYABLE denylist above (account-level "connection limit"
  // etc.) still wins when both appear in one message.
  /\bserver[\s_-]+busy\b/i,
  /\bservers?\s+(?:are|is)\s+(?:currently\s+)?busy\b/i,
] as const;

/**
 * Classify a status-less provider error message. Quota/billing-style wording
 * is never retryable; only conservative transient patterns are. Used for
 * plain `ChatProviderError`s (typed stream events, gateway wording without
 * an HTTP status). Exported for adapters and tests.
 */
export function isRetryableProviderMessage(message: string): boolean {
  if (NON_RETRYABLE_PROVIDER_MESSAGE_PATTERNS.some((pattern) => pattern.test(message))) {
    return false;
  }
  return RETRYABLE_PROVIDER_MESSAGE_PATTERNS.some((pattern) => pattern.test(message));
}

/** Matched against the lower-cased message. Each names the context window, or the length of the prompt as what is over it. */
const CONTEXT_OVERFLOW_MESSAGE_PATTERNS = [
  /context[ _-]?length/,
  /(?:context[ _-]?window.*exceed|exceed.*context[ _-]?window)/,
  /maximum context/,
  /exceed(?:ed|s|ing)?\s+(?:the\s+)?max(?:imum)?\s+tokens?/,
  /(?:too many tokens.*(?:prompt|input|context)|(?:prompt|input|context).*too many tokens)/,
  /\bprompt (?:is )?too long\b/,
  /\bprompt exceeds max(?:imum)? length\b/,
  /input token count.*exceeds?.*maximum number of tokens/,
  /request.*exceed(?:ed|s|ing)?.*model token limit/,
  // "input length and `max_tokens` exceed context limit: 197000 + 21333 > 200000"
  /exceed(?:ed|s)?\s+(?:the\s+)?context limit/,
  // "Range of input length should be [1, 129024]"
  /range of input length should be/,
  // "the request exceeds the available context size"
  /exceed(?:ed|s)?\s+the available context size/,
  // "`inputs` tokens + `max_new_tokens` must be <= 8192"
  /`?inputs`? tokens \+ `?max_new_tokens`? must be/,
  // "Input is too long for requested model.", or nothing but that; not the input of a check or of a tool
  /\binput is too long for (?:the |this )?(?:requested )?model\b/,
  /^(?:\d{3}\s+)?(?:[\w.]*(?:error|exception):\s*)?(?:the |your )?input is too long\.?$/,
  // "This model's maximum prompt length is 131072 but the request contains 160000 tokens."
  /maximum prompt length is \d/,
  // "Please reduce the length of the messages or completion."
  /reduce the length of the (?:messages|prompt|input)/,
  // "Input length 210000 exceeds the maximum allowed input length of 200000 tokens."
  /exceed(?:ed|s)?\s+(?:the\s+)?maximum (?:allowed )?(?:input|prompt) length/,
  // "Prompt has 40,000 tokens, but the configured context size is 32,768 tokens"
  /context size is [\d,]+ tokens/,
  // "Unable to submit request because the input token count is 1056234 but model only supports up to 1048576."
  /input token count is [\d,]+ but (?:the )?model only supports up to [\d,]+/,
  // "The decoder prompt (length 8359) is longer than the maximum model length of 8192."
  /prompt \(length [\d,]+\) is longer than the maximum model length of [\d,]+/,
  // Chinese wording: the prompt or the context named as too long or over its maximum length.
  /prompt\s*(?:超长|超長|过长|過長)/,
  /(?:输入|輸入)(?:内容|內容)?(?:过长|過長|超长|超長)/,
  /上下文[^，。,.;；!！]{0,8}(?:超出|超过|超過|超限|过长|過長)/,
  /(?:超出|超过|超過)[^，。,.;；!！]{0,8}上下文/,
  // "Request body too large for gpt-4o model. Max size: 8000 tokens."
  /request body too large for \S+ model\. max size: [\d,]+ tokens/,
] as const;

/** Each names the input, or it and the answer together, as over a limit: the model's, where nothing in the message says that it is one of a time or an account (`OF_TIME_OR_ACCOUNT`). */
const TOGETHER_OVER_LIMIT_PATTERNS = [
  // "Input is too long for qwen-plus": a model's name, with a number or a hyphen in it
  /\binput is too long for `?[a-z][\w.:/]*[-\d][\w.:/-]*`?\.?$/,
  // "input tokens 140000 + max_tokens 8192 exceeded the limit of 131072"
  /(?:input|prompt) (?:tokens?|length)[^.;]{0,30}\+[^.;]{0,6}max_(?:\w+_)?tokens[^.;]{0,30}(?:exceed|must be|>)/,
  // "输入与最大输出 token 之和超过模型上限 32768"
  /(?:输入|輸入|prompt)[^，。,.;；!！]{0,4}(?:与|與|和|加|及|\+)[^，。,.;；!！]{0,4}(?:输出|輸出)[^，。,.;；!！]{0,14}(?:超出|超过|超過)/,
] as const;

/** Each names the input as over a limit: the model's, where nothing in the message says that it is another (`OF_ANOTHER_LIMIT`). */
const INPUT_OVER_LIMIT_PATTERNS = [
  // "input is too long: 210000 tokens > 200000 maximum"
  /(?:input|prompt)[^;]{0,30}\d tokens? > [\d,]+/,
  // "prompt token count of 140000 exceeds the limit of 128000", "Input tokens exceed the configured limit of 272000 tokens."
  /(?:prompt|input) tokens?(?: count)?[^.;]{0,40}exceed(?:ed|s)?\s+the (?:configured )?limit of \d/,
  /(?:输入|輸入|提示词|提示詞|prompt|消息|訊息|对话|對話|问题|問題|内容|內容)[^，。,.;；!！]{0,12}(?:超出|超过|超過)[^，。,.;；!！]{0,6}(?:最大)?(?:长度|長度)/,
  // "输入 token 数超过模型上限"
  /(?:输入|輸入|请求|請求|提示词|提示詞|prompt)[^，。,.;；!！]{0,6}(?:tokens?|词元|詞元)[^，。,.;；!！]{0,10}(?:超出|超过|超過|超限)/,
] as const;

/**
 * The words of the other limits an input can be over: how much may be asked in a time, what is left to spend, how long
 * an answer may be. A shorter conversation changes none of them, and taken for the model's window they would have it
 * thought far smaller than it is, and what was said before set aside for nothing.
 */
const TIME_OR_ACCOUNT = [
  String.raw`\b(?:per|this|an?|last)[ _-]?(?:second|minute|min|hour|day|week|month)\b|\btoday\b|\b(?:daily|hourly|weekly|monthly)\b|\b[tri]p[mdh]\b|\brate\b|\bconcurren`,
  String.raw`\b(?:quota|balance|credits?|billing|plan|accounts?|keys?)\b|moderation`,
  '每(?:秒|分|小时|小時|天|日|周|週|月)|[今当當单單本](?:日|天|周|週|月)|频率|頻率|频次|頻次|限流|并发|併發|並發|额度|額度|配额|配額|余额|餘額|充值|套餐|[账帳帐][户戶号號]|密钥|密鑰|有效期|过期|過期|稍[后後候]|审核|審核|(?:消息|訊息|图片|圖片|文件)(?:的)?(?:数量|數量|条数|條數|个数|個數)',
].join('|');
export const OF_TIME_OR_ACCOUNT = new RegExp(TIME_OR_ACCOUNT);
const OF_ANOTHER_LIMIT = new RegExp(
  [
    TIME_OR_ACCOUNT,
    String.raw`\bmax(?![ _-]?(?:input|prompt|context|total)[ _-])[ _-]?(?:\w+[ _-])?tokens?\b`,
    '用量|(?:最大|最长|最長)(?:输出|輸出)|(?:输出|輸出)(?:长度|長度|上限)',
  ].join('|'),
);

export function isContextOverflowErrorCode(code: string | null | undefined): boolean {
  return code === 'context_length_exceeded';
}

/**
 * True when a message says the request does not fit the context window. For
 * errors without an HTTP status of their own (an error sent inside a stream
 * already open); errors with a status go through
 * {@link isContextOverflowStatusError}, which also checks the status.
 */
export function isContextOverflowMessage(message: string): boolean {
  const lowerMessage = message.trim().toLowerCase();
  if (CONTEXT_OVERFLOW_MESSAGE_PATTERNS.some((pattern) => pattern.test(lowerMessage))) return true;
  if (TOGETHER_OVER_LIMIT_PATTERNS.some((pattern) => pattern.test(lowerMessage)) && !OF_TIME_OR_ACCOUNT.test(lowerMessage)) return true;
  return INPUT_OVER_LIMIT_PATTERNS.some((pattern) => pattern.test(lowerMessage)) && !OF_ANOTHER_LIMIT.test(lowerMessage);
}

export function normalizeAPIStatusError(
  statusCode: number,
  message: string,
  requestId?: string | null,
  retryAfterMs?: number | undefined,
): APIStatusError {
  if (statusCode === 429) {
    return new APIProviderRateLimitError(message, requestId, parseRateLimitReason(message), retryAfterMs);
  }
  // Context overflow must be checked BEFORE the generic 413 branch: a 413
  // whose message matches overflow patterns is a context-window problem
  // (needs compaction), not a body-size problem (needs media degradation).
  if (isContextOverflowStatusError(statusCode, message)) {
    return new APIContextOverflowError(statusCode, message, requestId);
  }
  if (statusCode === 413) {
    return new APIRequestTooLargeError(statusCode, message, requestId);
  }
  if (statusCode === 400 && isOrphanedToolCallMessage(message.toLowerCase())) {
    return new APIOrphanedToolCallError(statusCode, message, requestId);
  }
  return new APIStatusError(statusCode, message, requestId, retryAfterMs);
}

export function isContextOverflowStatusError(statusCode: number, message: string): boolean {
  if (statusCode !== 400 && statusCode !== 413 && statusCode !== 422) return false;
  return isContextOverflowMessage(message);
}

// ---------------------------------------------------------------------------
// A request too large in bytes
// ---------------------------------------------------------------------------

export function isRequestTooLargeError(error: unknown): boolean {
  // Context overflow (413 with overflow message) must NOT be treated as a
  // request-too-large media issue - it needs compaction, not media stripping.
  if (error instanceof APIContextOverflowError) return false;
  if (error instanceof APIRequestTooLargeError) return true;
  if (error instanceof APIStatusError) return error.statusCode === 413;
  return false;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
