import type { ThinkingEffort, ThinkingWays } from '#/thinking';
import type { ModelCapability } from './capability.ts';
import type { Message, StreamedMessagePart, VideoURLPart } from './message.ts';
import type { Tool } from './tool.ts';
import type { TokenUsage } from './usage.ts';

export type { ThinkingEffort } from '#/thinking';

/**
 * Normalized finish-reason signal indicating why a generation stopped.
 *
 * Each provider's native stop value is mapped to one of these, and the
 * unmapped original string is preserved in `rawFinishReason` as an escape
 * hatch. `null` means the provider did not emit a finish_reason (e.g. the
 * stream was cut off before the final event).
 *
 * - `'completed'`: normal completion (OpenAI `'stop'`, Anthropic
 * `'end_turn'` / `'stop_sequence'`, Gemini `'STOP'`).
 * - `'tool_calls'`: generation paused so the caller can dispatch tool
 * calls and feed their results back. Note that the OpenAI Responses API
 * and Google GenAI report `'completed'` here; only the Chat
 * Completions–style providers and Anthropic surface a dedicated value.
 * - `'truncated'`: token budget exhausted (OpenAI `'length'`, Anthropic
 * `'max_tokens'`, Gemini `'MAX_TOKENS'`, Responses `'max_output_tokens'`).
 * - `'filtered'`: content filter or safety policy blocked the response
 * (also the chat-completions reason `'sensitive'`).
 * - `'paused'`: Anthropic-specific `'pause_turn'`.
 * - `'overflow'`: the context window ran out while the model wrote
 * (`'model_context_window_exceeded'`).
 * - `'failed'`: the service ended the generation with a failure of its own
 * instead of a stop (chat-completions `'error'`, `'network_error'`,
 * `'insufficient_system_resource'`; Responses status `'failed'`). The
 * request itself is unchanged, so repeating it may succeed.
 * - `'malformed_call'`: the model wrote a call the service could not read
 * (Gemini `'MALFORMED_FUNCTION_CALL'`, `'UNEXPECTED_TOOL_CALL'`).
 * - `'other'`: a non-null reason this layer does not know; the raw value is
 * in `rawFinishReason`.
 */
export type FinishReason =
  | 'completed'
  | 'tool_calls'
  | 'truncated'
  | 'filtered'
  | 'paused'
  | 'overflow'
  | 'failed'
  | 'malformed_call'
  | 'other';

/**
 * An async-iterable stream of message parts produced by a single LLM response.
 *
 * Consumers iterate over the stream with `for await..of` to receive
 * {@link StreamedMessagePart} chunks. After the iteration completes, the
 * {@link id}, {@link usage}, {@link finishReason}, and
 * {@link rawFinishReason} properties reflect the final values reported by
 * the provider.
 */
export interface StreamedMessage {
  [Symbol.asyncIterator](): AsyncIterator<StreamedMessagePart>;
  /** Provider-assigned response identifier, or `null` if not available. */
  readonly id: string | null;
  /**
   * The model identifier reported by the provider in the response payload —
   * the model that actually served the request. This can differ from the
   * requested model when a gateway routes to a different backend, so it is
   * tracked separately from `ChatProvider.modelName`. `undefined` when the
   * provider adapter does not surface it (or `null` when absent).
   */
  readonly model?: string | null;
  /** Token usage statistics, populated after the stream completes. */
  readonly usage: TokenUsage | null;
  /**
   * Normalized finish reason, populated after the stream completes.
   *
   * `null` if the provider did not emit a finish_reason (for example, the
   * stream was interrupted before the final event arrived).
   */
  readonly finishReason: FinishReason | null;
  /**
   * Raw provider-specific finish_reason string, preserved verbatim as an
   * escape hatch for callers that need the original wire value.
   *
   * `null` if the provider did not emit a finish_reason.
   */
  readonly rawFinishReason: string | null;
}

/**
 * Options that can be forwarded to a single {@link ChatProvider.generate} call.
 */
export interface ProviderRequestAuth {
  /** Bearer/API token resolved for this specific provider request. */
  apiKey?: string;
  /** Request-scoped headers. These override constructor-level default headers. */
  headers?: Record<string, string>;
}

export interface GenerateOptions {
  /**
   * An {@link AbortSignal} that, when aborted, requests cancellation of the
   * in-flight generate call. Providers that accept a signal will forward it
   * to their underlying HTTP client; the generate loop in
   * {@link generate | generate()} also checks the signal between streamed
   * parts.
   */
  signal?: AbortSignal;
  /**
   * Request-scoped provider auth. Hosts should resolve this immediately before
   * each request/retry so providers never retain mutable credential state.
   */
  auth?: ProviderRequestAuth;
  /** Request-scoped fields of the body, for what only some services take. They stand over the provider's own of the same name. */
  body?: Readonly<Record<string, unknown>>;
  /**
   * Host-side instrumentation hook fired immediately before invoking the
   * provider adapter's generate call.
   */
  onRequestStart?: () => void;
  /**
   * Host-side hook fired with the provider's stream once the request was
   * answered. What the stream reported (usage, serving model) stays readable
   * on it after a later failure or abort of the same request.
   */
  onStream?: (stream: StreamedMessage) => void;
  /**
   * Host-side instrumentation hook fired after the provider stream is fully
   * drained, before post-processing the assembled response.
   */
  onStreamEnd?: () => void;
}

/**
 * In-memory video bytes for providers that require an uploaded file
 * reference instead of an inline data URL.
 */
export interface VideoUploadInput {
  readonly data: Uint8Array;
  readonly mimeType: string;
  readonly filename?: string | undefined;
}

/**
 * Unified interface for an LLM chat provider.
 *
 * Each provider implementation (OpenAI, Anthropic, Google GenAI, etc.)
 * converts the common {@link Message} / {@link Tool} types into the
 * provider-specific wire format, streams back a {@link StreamedMessage}, and
 * exposes configuration helpers such as {@link withThinking}.
 */
export interface ChatProvider {
  /** Short identifier for the provider backend (e.g. `"openai"`, `"anthropic"`). */
  readonly name: string;
  /** Model name passed to the upstream API (e.g. `"claude-sonnet-4-6"`). */
  readonly modelName: string;
  /** Current thinking-effort level, or `null` if thinking is not configured. */
  readonly thinkingEffort: ThinkingEffort | null;
  /**
   * Send a conversation to the LLM and return a streamed response.
   *
   * @param systemPrompt - System-level instruction prepended to the request.
   * A `string[]` carries the prompt pre-split into blocks (static/dynamic);
   * providers that support multiple system blocks use the boundaries,
   * others join them with a blank line.
   * @param tools - Tool definitions the model may invoke.
   * @param history - The conversation history (user, assistant, tool messages).
   * @param options - Optional per-call settings such as an {@link AbortSignal}.
   */
  generate(
    systemPrompt: string | string[],
    tools: Tool[],
    history: Message[],
    options?: GenerateOptions,
  ): Promise<StreamedMessage>;
  /**
   * Return a shallow copy of this provider with the given thinking effort. `ways`: what this model takes, when it is
   * known; the effort is then one of its levels (`levelsOf`), and is sent the way its service wants it.
   */
  withThinking(effort: ThinkingEffort, ways?: ThinkingWays): ChatProvider;
  /** The same, asking for no summary of the thinking, where the interface has one to ask for. */
  withoutThinkingSummary?(): ChatProvider;
  /**
   * Return a shallow copy of this provider with the per-request completion
   * budget clamped to `maxCompletionTokens`. Optional because not every
   * backend benefits from a client-computed cap.
   *
   * Implementations MUST NOT mutate or replace internal HTTP clients on the
   * returned clone — the clone is expected to share transport state with the
   * original. See `OpenAILegacyChatProvider._clone()` for the rationale.
   */
  withMaxCompletionTokens?(maxCompletionTokens: number): ChatProvider;
  /** Upload a video and return a content part that can be sent to this provider. */
  uploadVideo?(input: string | VideoUploadInput, options?: GenerateOptions): Promise<VideoURLPart>;
  /**
   * Return declared capabilities for `model` (defaults to `modelName`).
   *
   * Unknown / uncatalogued models return {@link UNKNOWN_CAPABILITY} rather
   * than throwing, so capability checks stay non-fatal and operators can
   * point at private/custom deployments without crashing.
   *
   * Optional on the interface so pre-existing test mocks (which predate
   * the capability matrix) still structurally satisfy `ChatProvider`
   * without churn. Callers that gate on modalities should fall back to
   * {@link UNKNOWN_CAPABILITY} when a provider does not expose it.
   */
  getCapability?(model?: string): ModelCapability;
  getContextSizeLimit?(): number | undefined;
  /**
   * Advance to the next API key of a multi-key pool (see `KeyRing`) and
   * rebuild the cached client with it. Returns `false` when the provider has
   * no pool or no other key is currently usable — callers then fall back to
   * their regular retry/backoff path.
   *
   * The provider cools the key it just left down for `API_KEY_COOLDOWN_MS`
   * internally; callers only decide *whether* to retry immediately.
   */
  rotateApiKey?(): boolean;
}
