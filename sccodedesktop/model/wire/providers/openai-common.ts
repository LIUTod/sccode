import {
  APIConnectionError,
  APIContextOverflowError,
  APITimeoutError,
  beneath,
  ChatProviderError,
  isContextOverflowErrorCode,
  isContextOverflowMessage,
  normalizeAPIStatusError,
  readRetryAfterMsFromHeaders,
} from '#/errors';
import { extractText } from '#/message';
import type { ContentPart, Message } from '#/message';
import type { FinishReason, ThinkingEffort } from '#/provider';
import type { Tool } from '#/tool';
import type { TokenUsage } from '#/usage';
import {
  APIConnectionError as OpenAIConnectionError,
  APIConnectionTimeoutError as OpenAITimeoutError,
  APIError as OpenAIAPIError,
  APIUserAbortError as OpenAIUserAbortError,
  OpenAIError,
} from 'openai';

import { wholeBodyIn } from './whole-body.ts';
export interface OpenAIContentPart {
  type: string;
  text?: string | undefined;
  image_url?: { url: string; id?: string | null } | undefined;
  audio_url?: { url: string; id?: string | null } | undefined;
  video_url?: { url: string; id?: string | null } | undefined;
}

/**
 * Convert a wire-layer `ContentPart` to OpenAI-compatible content part.
 * Returns `null` for think parts (handled separately as reasoning_content).
 */
export function convertContentPart(part: ContentPart): OpenAIContentPart | null {
  switch (part.type) {
    case 'text':
      return { type: 'text', text: part.text };
    case 'think':
      // Think parts are handled separately as reasoning_content — skip them here.
      return null;
    case 'image_url':
      return {
        type: 'image_url',
        image_url:
          part.imageUrl.id === undefined
            ? { url: part.imageUrl.url }
            : { url: part.imageUrl.url, id: part.imageUrl.id },
      };
    case 'audio_url':
      return {
        type: 'audio_url',
        audio_url:
          part.audioUrl.id === undefined
            ? { url: part.audioUrl.url }
            : { url: part.audioUrl.url, id: part.audioUrl.id },
      };
    case 'video_url':
      return {
        type: 'video_url',
        video_url:
          part.videoUrl.id === undefined
            ? { url: part.videoUrl.url }
            : { url: part.videoUrl.url, id: part.videoUrl.id },
      };
    default:
      throw new Error(`Unknown content part type: ${(part as ContentPart).type}`);
  }
}
export interface OpenAIToolParam {
  type: string;
  function: {
    name: string;
    description?: string;
    parameters?: Record<string, unknown>;
  };
}

/**
 * Convert a wire-layer `Tool` to OpenAI tool format.
 */
export function toolToOpenAI(tool: Tool): OpenAIToolParam {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.parameters,
    },
  };
}
// `terminated` is the undici signature for an SSE/HTTP body stream that is
// dropped mid-flight (common with Node's native fetch on long reasoning
// streams). It surfaces as a raw `TypeError: terminated`, so it must be
// recognized here as a transport-layer connection failure.
const NETWORK_RE = /network|connection|connect|disconnect|terminated/i;
const TIMEOUT_RE = /timed?\s*out|timeout|deadline/i;

function classifyBaseApiError(message: string): ChatProviderError {
  if (TIMEOUT_RE.test(message)) {
    return new APITimeoutError(message);
  }
  if (NETWORK_RE.test(message)) {
    return new APIConnectionError(message);
  }
  return new ChatProviderError(`Error: ${message}`);
}

/**
 * Convert an OpenAI SDK error (or raw Error) to a wire-layer `ChatProviderError`.
 */
export function convertOpenAIError(error: unknown): ChatProviderError {
  return wholeBodyIn(error) ?? beneath(classifyOpenAIError(error), error);
}

function classifyOpenAIError(error: unknown): ChatProviderError {
  if (error instanceof ChatProviderError) {
    return error;
  }
  // v6: APIConnectionTimeoutError extends APIConnectionError, check timeout first
  if (error instanceof OpenAITimeoutError) {
    return new APITimeoutError(error.message);
  }
  if (error instanceof OpenAIConnectionError) {
    return new APIConnectionError(error.message);
  }
  if (error instanceof OpenAIAPIError) {
    // SSE errors arrive over HTTP 200 without an SDK status. Only recover
    // the gateway's explicit status prefix; a real HTTP status takes priority.
    const streamStatus = /^Streaming response failed:\s*\[([45]\d{2})\]/.exec(error.message)?.[1];
    const status = error.status ?? (streamStatus === undefined ? undefined : Number(streamStatus));
    const code = typeof error.code === 'string' ? error.code : null;
    if (status !== undefined) {
      if (isContextOverflowErrorCode(code)) {
        return new APIContextOverflowError(status, error.message, error.requestID ?? null);
      }
      // The SDK error carries the response headers: the wait the service
      // asked for (`retry-after-ms`, `retry-after`) rides on a 429.
      const retryAfterMs = readRetryAfterMsFromHeaders(
        (name) => (error.headers as Headers | undefined)?.get(name) ?? undefined,
      );
      return normalizeAPIStatusError(status, error.message, error.requestID ?? null, retryAfterMs);
    }
    // An error sent inside a stream already open has no status of its own.
    // When it says the request does not fit the window, it is that, whatever
    // the transport: 400 is the status such a request gets when refused
    // before the stream opens.
    if (isContextOverflowErrorCode(code) || isContextOverflowMessage(error.message)) {
      return new APIContextOverflowError(400, error.message, error.requestID ?? null);
    }
  }
  // Base APIError with no status and no body => transport-layer failure.
  // When the error has a body (e.g. SSE error events from the server),
  // skip the heuristic to avoid misclassifying server-side errors.
  if (
    error instanceof OpenAIAPIError &&
    error.constructor === OpenAIAPIError &&
    error.error === undefined
  ) {
    return classifyBaseApiError(error.message);
  }
  // APIUserAbortError — keep it as DOMException('AbortError') so the
  // generate() caller can distinguish cancellation from provider errors.
  if (error instanceof OpenAIUserAbortError) {
    throw new DOMException('The operation was aborted.', 'AbortError');
  }

  if (error instanceof OpenAIError) {
    return new ChatProviderError(`Error: ${error.message}`);
  }
  // Raw, non-SDK errors (e.g. undici's `TypeError: terminated` raised when a
  // streaming response body is dropped mid-flight) never get wrapped by the
  // OpenAI SDK during stream iteration. Route them through the same
  // transport-layer heuristic so genuine connection failures become
  // retryable instead of fatal generic errors.
  if (error instanceof Error) {
    return classifyBaseApiError(error.message);
  }
  return new ChatProviderError(`Error: ${String(error)}`);
}
/** The protocol's own address, used when the connection configures none. */
export const OPENAI_DEFAULT_BASE_URL = 'https://api.openai.com/v1';

/**
 * Options for an OpenAI SDK client that come only from the configuration.
 * The SDK fills what is not given from the environment (`OPENAI_API_KEY`,
 * `OPENAI_ADMIN_KEY`, `OPENAI_BASE_URL`, `OPENAI_ORG_ID`, `OPENAI_PROJECT_ID`,
 * `OPENAI_WEBHOOK_SECRET`, `OPENAI_LOG`), so each is given here; its
 * `OPENAI_CUSTOM_HEADERS` merge is undone after construction
 * (`keepConfiguredHeaders`). Without a key the SDK refuses to start, so a
 * stand-in is passed and the `Authorization` header it would make is removed
 * (`null` removes a header in the SDK's header merge): no key is sent.
 */
export function configuredOpenAIClientOptions(
  apiKey: string | undefined,
  baseUrl: string | undefined,
  headers: Record<string, string> | undefined,
): Record<string, unknown> {
  return {
    apiKey: apiKey ?? 'no-key',
    adminAPIKey: null,
    organization: null,
    project: null,
    webhookSecret: null,
    baseURL: baseUrl === undefined || baseUrl === '' ? OPENAI_DEFAULT_BASE_URL : baseUrl,
    logLevel: 'warn',
    ...(apiKey === undefined
      ? { defaultHeaders: { Authorization: null, ...headers } }
      : headers === undefined
        ? {}
        : { defaultHeaders: headers }),
  };
}

/** Shape of a function-type tool call (subset used by the guard). */
export interface FunctionToolCallShape {
  type: 'function';
  id: string;
  function: { name: string; arguments: string | null };
}

/**
 * Type guard: narrow a tool call union to the function-type variant.
 * Works with OpenAI SDK's `ChatCompletionMessageToolCall` as well as
 * any object carrying `{ type: string }`.
 */
export function isFunctionToolCall<T extends { type: string }>(
  tc: T,
): tc is T & FunctionToolCallShape {
  return tc.type === 'function';
}
/**
 * Map wire-layer `ThinkingEffort` to OpenAI `reasoning_effort` string.
 */
export function thinkingEffortToReasoningEffort(effort: ThinkingEffort): string | undefined {
  switch (effort) {
    case 'off':
    case 'on':
      return undefined;
    case 'minimal':
      return 'minimal';
    case 'low':
      return 'low';
    case 'medium':
      return 'medium';
    case 'high':
      return 'high';
    case 'xhigh':
    case 'max':
      return 'xhigh';
    default:
      throw new Error(`Unknown thinking effort: ${String(effort)}`);
  }
}

/**
 * Map OpenAI `reasoning_effort` string back to wire-layer `ThinkingEffort`.
 */
export function reasoningEffortToThinkingEffort(
  reasoning: string | undefined,
): ThinkingEffort | null {
  if (reasoning === undefined || reasoning === null) {
    return null;
  }
  switch (reasoning) {
    case 'minimal':
      return 'minimal';
    case 'low':
      return 'low';
    case 'medium':
      return 'medium';
    case 'high':
      return 'high';
    case 'xhigh':
      return 'xhigh';
    case 'max':
      return 'max';
    case 'none':
      return 'off';
    default:
      return 'off';
  }
}
/**
 * Extract `TokenUsage` from an OpenAI-compatible usage object.
 */
export function extractUsage(usage: unknown): TokenUsage | null {
  if (usage === null || usage === undefined || typeof usage !== 'object') {
    return null;
  }
  const u = usage as Record<string, unknown>;
  const promptTokens = typeof u['prompt_tokens'] === 'number' ? u['prompt_tokens'] : 0;
  const completionTokens = typeof u['completion_tokens'] === 'number' ? u['completion_tokens'] : 0;

  let cached = 0;
  let other = 0;
  let created = 0;
  const details =
    typeof u['prompt_tokens_details'] === 'object' && u['prompt_tokens_details'] !== null
      ? (u['prompt_tokens_details'] as Record<string, unknown>)
      : undefined;
  // DeepSeek: prompt_cache_hit_tokens / prompt_cache_miss_tokens (explicit
  // split; `prompt_tokens` is the sum of both). Must be checked before the
  // OpenAI `cached_tokens` fallback.
  if (typeof u['prompt_cache_hit_tokens'] === 'number') {
    cached = u['prompt_cache_hit_tokens'];
    other =
      typeof u['prompt_cache_miss_tokens'] === 'number'
        ? u['prompt_cache_miss_tokens']
        : Math.max(0, promptTokens - cached);
  } else {
    // Some compatible gateways report a top-level cached_tokens
    if (typeof u['cached_tokens'] === 'number') {
      cached = u['cached_tokens'];
    } else if (details !== undefined && typeof details['cached_tokens'] === 'number') {
      cached = details['cached_tokens'];
    }
    other = Math.max(0, promptTokens - cached);
    // OpenRouter-compatible providers report the cache-write count separately
    // (`prompt_tokens_details.cache_write_tokens`); it is already included in
    // prompt_tokens, so pull it out of `other` into inputCacheCreation to keep
    // the three input buckets disjoint.
    if (details !== undefined && typeof details['cache_write_tokens'] === 'number') {
      created = details['cache_write_tokens'];
      other = Math.max(0, other - created);
    }
  }

  return {
    inputOther: other,
    output: completionTokens,
    inputCacheRead: cached,
    inputCacheCreation: created,
  };
}
/**
 * Normalize an OpenAI Chat Completions–style `finish_reason` string to the
 * unified {@link FinishReason} enum.
 *
 * Used by the chat-completions adapter, which shares the
 * Chat Completions wire format. Returns `{ finishReason: null,
 * rawFinishReason: null }` when the upstream value is missing, `null` or
 * empty so callers can treat "no signal" uniformly.
 *
 * Mapping (exact tokens, case/whitespace tolerant; the raw value is kept
 * verbatim):
 * - `'stop'` → `'completed'`
 * - `'tool_calls'` → `'tool_calls'`
 * - `'function_call'` → `'tool_calls'` (legacy alias)
 * - `'length'` → `'truncated'`
 * - `'content_filter'`, `'sensitive'` → `'filtered'`
 * - `'model_context_window_exceeded'` → `'overflow'`
 * - `'error'`, `'network_error'`, `'insufficient_system_resource'`,
 * `'repeat'` (broken off for saying the same over and over) →
 * `'failed'`: the service's own failure reported through the terminal
 * finish reason instead of an error. Only normalized here, not thrown, so
 * the stream is read to its end (usage often follows the finish chunk);
 * the caller decides to repeat the request.
 * - any other non-empty string → `'other'`
 */
export function normalizeOpenAIFinishReason(raw: string | null | undefined): {
  finishReason: FinishReason | null;
  rawFinishReason: string | null;
} {
  if (raw === null || raw === undefined || raw.trim() === '') {
    return { finishReason: null, rawFinishReason: null };
  }
  switch (raw.trim().toLowerCase()) {
    case 'stop':
      return { finishReason: 'completed', rawFinishReason: raw };
    case 'tool_calls':
    case 'function_call':
      return { finishReason: 'tool_calls', rawFinishReason: raw };
    case 'length':
      return { finishReason: 'truncated', rawFinishReason: raw };
    case 'content_filter':
    case 'sensitive':
      return { finishReason: 'filtered', rawFinishReason: raw };
    case 'model_context_window_exceeded':
      return { finishReason: 'overflow', rawFinishReason: raw };
    case 'error':
    case 'network_error':
    case 'insufficient_system_resource':
    case 'repeat':
      return { finishReason: 'failed', rawFinishReason: raw };
    default:
      return { finishReason: 'other', rawFinishReason: raw };
  }
}
/**
 * Strategy for converting tool-role message content.
 *
 * - `'extract_text'`: flatten all content parts into a single text string
 * (some providers require tool results as plain text).
 * - `null`: convert content parts to the standard OpenAI content-part array.
 */
export type ToolMessageConversion = 'extract_text' | null;

/**
 * Convert tool-role message content according to the chosen strategy.
 */
export function convertToolMessageContent(
  message: Message,
  conversion: ToolMessageConversion,
): string | OpenAIContentPart[] {
  if (conversion === 'extract_text') {
    return extractText(message);
  }
  return message.content
    .map((p) => convertContentPart(p))
    .filter((p): p is OpenAIContentPart => p !== null);
}
