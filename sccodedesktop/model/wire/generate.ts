import { APIEmptyResponseError, APIStreamFormatError } from './errors.ts';
import {
  getStreamFirstItemTimeoutMs,
  getStreamIdleTimeoutMs,
  iterateWithIdleTimeout,
  unlessAsleep,
} from './idle-iterator.ts';
import {
  isContentPart,
  isToolCall,
  isToolCallPart,
  mergeInPlace,
  type Message,
  type StreamedMessagePart,
  type ToolCall,
} from './message.ts';
import type { ChatProvider, FinishReason, GenerateOptions, StreamedMessage } from './provider.ts';
import type { Tool } from './tool.ts';
import type { TokenUsage } from './usage.ts';

/** Snapshot of a ToolCall excluding the internal `_streamIndex` routing field. */
type StoredToolCall = Omit<ToolCall, '_streamIndex'>;

/**
 * The result of a single {@link generate} call.
 *
 * Contains the fully-assembled assistant {@link message}, an optional
 * provider-assigned {@link id}, and token {@link usage} statistics.
 */
export interface GenerateResult {
  /** Provider-assigned response identifier, or `null` if unavailable. */
  readonly id: string | null;
  /**
   * The model identifier reported by the provider in the response payload —
   * the model that actually served the request (may differ from the
   * requested model when a gateway routes elsewhere). `undefined` when the
   * provider adapter does not surface it.
   */
  readonly model?: string | null | undefined;
  /** The fully-assembled assistant message with merged content parts and tool calls. */
  readonly message: Message;
  /** Token usage for this generation, or `null` if not reported. */
  readonly usage: TokenUsage | null;
  /**
   * Normalized finish reason reported by the provider, or `null` if no
   * finish_reason was emitted (for example, the stream was interrupted
   * before the final event).
   */
  readonly finishReason: FinishReason | null;
  /**
   * Raw provider-specific finish_reason string preserved verbatim.
   * `null` if the provider did not emit one.
   */
  readonly rawFinishReason: string | null;
}

export interface GenerateCallbacks {
  onMessagePart?: (part: StreamedMessagePart) => void | Promise<void>;
  /**
   * Fires once per fully-assembled tool call after the stream drains, in the
   * order tool calls appear in the final assistant message.
   *
   * Tool calls are deliberately deferred until after the stream completes:
   * parallel-tool-call streams may interleave argument deltas across calls
   * (e.g. tc0-header → tc1-header → tc0-args → tc1-args), so firing mid-stream
   * would dispatch a tool with half-parsed arguments and trigger toolParseError.
   */
  onToolCall?: (toolCall: ToolCall) => void | Promise<void>;
}

/**
 * Generate one assistant message by streaming from the given provider.
 *
 * Parts of the message are streamed and merged: consecutive compatible parts
 * (e.g. TextPart + TextPart, ToolCall + ToolCallPart) are merged in-place so
 * the returned message always contains fully-assembled parts.
 *
 * **Tool call completion** is inferred from merge boundaries (a non-merging
 * next part flushes the pending tool call into `message.toolCalls`) and from
 * stream end. Provider adapters translate native "done" signals into this
 * unified form; the generate loop never sees a separate done event.
 *
 * @param provider - The chat provider to generate from.
 * @param systemPrompt - System-level instruction prepended to the request. A
 * `string[]` carries the prompt pre-split into blocks (static/dynamic);
 * providers that support multiple system blocks use the boundaries, others
 * join them with a blank line.
 * @param tools - Tool definitions the model may invoke.
 * @param history - The conversation history sent as context.
 * @param callbacks - Optional streaming callbacks.
 * @param options - Optional per-call settings (e.g. an {@link AbortSignal}).
 *
 * @throws {DOMException} with name `"AbortError"` when `options.signal` is
 * aborted before or during streaming.
 * @throws {APIEmptyResponseError} when the stream ended without a finish
 * reason and with no text and no tool calls (nothing, only thinking, or only
 * whitespace). With a finish reason such an answer is returned: what it
 * means (cut, filtered, an empty answer) follows from `finishReason`.
 */
export async function generate(
  provider: ChatProvider,
  systemPrompt: string | string[],
  tools: Tool[],
  history: Message[],
  callbacks?: GenerateCallbacks,
  options?: GenerateOptions,
): Promise<GenerateResult> {
  // Whatever ends the reading early (silence, a broken part, a callback that threw) also ends the request: closing the
  // iterator waits behind the piece being read, which on a silent connection never comes.
  const left = new AbortController();
  const signal = options?.signal === undefined ? left.signal : AbortSignal.any([options.signal, left.signal]);
  try {
    return await readAnswer(provider, systemPrompt, tools, history, callbacks, { ...options, signal });
  } catch (error) {
    left.abort();
    throw error;
  }
}

async function readAnswer(
  provider: ChatProvider,
  systemPrompt: string | string[],
  tools: Tool[],
  history: Message[],
  callbacks?: GenerateCallbacks,
  options?: GenerateOptions,
): Promise<GenerateResult> {
  const message: Message = { role: 'assistant', content: [], toolCalls: [] };
  let pendingPart: StreamedMessagePart | null = null;

  // Map from provider streaming index (e.g. OpenAI Chat `index`, Responses
  // `item_id`) to the position inside `message.toolCalls`. Used to route
  // interleaved argument deltas from parallel tool calls to the correct call.
  const toolCallIndexMap = new Map<number | string, number>();

  // Pre-flight abort check: if the caller's signal is already aborted, we
  // must not issue the provider request at all. Providers that do not
  // themselves honor `signal` would otherwise emit a network call that the
  // caller has explicitly cancelled.
  if (options?.signal?.aborted) {
    throwAbortError();
  }

  options?.onRequestStart?.();
  const stream = await unlessAsleep(provider.generate(systemPrompt, tools, history, options), `No answer since the computer slept. Provider: ${provider.name}, model: ${provider.modelName}`);
  options?.onStream?.(stream);

  // Post-await abort check: `provider.generate()` may have resolved before
  // noticing a mid-flight abort. Reject immediately rather than draining
  // the stream.
  await throwIfAborted(options?.signal, stream);

  const idleTimeoutMs = getStreamIdleTimeoutMs();
  const firstItemTimeoutMs = getStreamFirstItemTimeoutMs(idleTimeoutMs);
  const watchedStream = iterateWithIdleTimeout(stream, {
    idleTimeoutMs,
    firstItemTimeoutMs,
    abortSignal: options?.signal,
    errorMessage: `Stream stalled — no data for ${idleTimeoutMs ?? 0}ms. Provider: ${provider.name}, model: ${provider.modelName}`,
    firstItemErrorMessage: `Stream stalled — no first token within ${firstItemTimeoutMs ?? 0}ms. Provider: ${provider.name}, model: ${provider.modelName}`,
  });

  for await (const part of watchedStream) {
    await throwIfAborted(options?.signal, stream);

    // Notify raw part callback (deep copy to avoid aliasing mutations).
    if (callbacks?.onMessagePart !== undefined) {
      await callbacks.onMessagePart(deepCopyPart(part));
      await throwIfAborted(options?.signal, stream);
    }

    // When a ToolCallPart arrives with an index referring to a tool call
    // that is NOT the currently-pending one, append it directly to the
    // correct ToolCall in message.toolCalls instead of relying on sequential
    // merging. This prevents argument cross-contamination across parallel calls.
    // Index-based routing for parallel tool call argument deltas.
    if (
      isToolCallPart(part) &&
      part.index !== undefined &&
      !isPendingToolCallAtIndex(pendingPart, part.index)
    ) {
      const arrayIdx = toolCallIndexMap.get(part.index);
      if (arrayIdx !== undefined) {
        const target = message.toolCalls[arrayIdx];
        if (target !== undefined && part.argumentsPart !== null) {
          target.arguments =
            target.arguments === null
              ? part.argumentsPart
              : target.arguments + part.argumentsPart;
        }
        continue;
      }
      throw new APIStreamFormatError(
        `Received a tool call argument delta for unknown index ${JSON.stringify(part.index)}. ` +
          `Provider: ${provider.name}, model: ${provider.modelName}`,
      );
    }

    if (pendingPart === null) {
      pendingPart = part;
      // Could not merge — flush the pending part and start a new one.
      // For parallel tool calls this happens when a new ToolCall header arrives
      // while a previous ToolCall is still pending; the flush finalizes the
      // previous tool call into `message.toolCalls`.
    } else if (!mergeInPlace(pendingPart, part)) {
      flushPart(message, pendingPart, toolCallIndexMap);
      pendingPart = part;
    }
  }

  await throwIfAborted(options?.signal, stream);
  options?.onStreamEnd?.();

  // Flush the last pending part.
  if (pendingPart !== null) {
    flushPart(message, pendingPart, toolCallIndexMap);
  }
  // An answer without words or calls is judged by how the service said it
  // ended: cut by the output limit, withheld by a filter, or simply empty are
  // all real outcomes the caller maps from `finishReason`. Only a stream that
  // ended without any finish reason and with nothing usable is reported here,
  // as an interrupted stream (retryable).
  const hasThink = message.content.some((p) => p.type === 'think');
  const hasText = message.content.some((p) => p.type === 'text' && p.text.trim().length > 0);
  const hasToolCalls = message.toolCalls.length > 0;

  if (stream.finishReason === null && !hasText && !hasToolCalls) {
    if (message.content.length === 0) {
      throw new APIEmptyResponseError(
        `The API returned an empty response (no content, no tool calls, no finish reason). ` +
          `Provider: ${provider.name}, model: ${provider.modelName}. ` +
          `The stream ended before the service said the answer was complete.`,
      );
    }
    if (hasThink) {
      throw new APIEmptyResponseError(
        'The API returned a response containing only thinking content ' +
          'without any text or tool calls, and no finish reason: the stream ' +
          `was interrupted. Provider: ${provider.name}, model: ${provider.modelName}.`,
      );
    }
    if (message.content.some((p) => p.type === 'text')) {
      throw new APIEmptyResponseError(
        'The API returned a response containing only empty or whitespace text, ' +
          'and no finish reason: the stream was interrupted. ' +
          `Provider: ${provider.name}, model: ${provider.modelName}.`,
      );
    }
  }

  // Fire onToolCall for every fully-assembled tool call, in final order.
  if (callbacks?.onToolCall !== undefined) {
    for (const toolCall of message.toolCalls) {
      await throwIfAborted(options?.signal, stream);
      await callbacks.onToolCall(toolCall);
    }
  }

  return {
    id: stream.id,
    model: stream.model,
    message,
    usage: stream.usage,
    finishReason: stream.finishReason,
    rawFinishReason: stream.rawFinishReason,
  };
}

function throwAbortError(): never {
  throw new DOMException('The operation was aborted.', 'AbortError');
}

async function cancelStream(stream: StreamedMessage): Promise<void> {
  const iter = stream[Symbol.asyncIterator]();
  await iter.return?.();
}

async function throwIfAborted(signal?: AbortSignal, stream?: StreamedMessage): Promise<void> {
  if (!signal?.aborted) {
    return;
  }

  if (stream !== undefined) {
    await cancelStream(stream);
  }

  throwAbortError();
}

/** True when `pending` is a ToolCall whose _streamIndex equals `index`. */
function isPendingToolCallAtIndex(
  pending: StreamedMessagePart | null,
  index: number | string,
): pending is ToolCall {
  return pending !== null && isToolCall(pending) && pending._streamIndex === index;
}

/**
 * Append a fully-merged part to the message.
 *
 * - ContentPart -> message.content
 * - ToolCall -> message.toolCalls (the `_streamIndex` routing key is
 * registered in the map and stripped before storage).
 * - ToolCallPart -> ignored (orphaned delta without a matching pending call)
 */
function flushPart(
  message: Message,
  part: StreamedMessagePart,
  toolCallIndexMap: Map<number | string, number>,
): void {
  if (isContentPart(part)) {
    if (part.type === 'text') delete part._message;
    message.content.push(part);
    return;
  }
  if (isToolCall(part)) {
    const streamIndex = part._streamIndex;
    const stored: StoredToolCall = {
      type: 'function',
      id: part.id,
      name: part.name,
      arguments: part.arguments,
      extras: part.extras,
      ...(part.given === undefined ? {} : { given: part.given }),
    };
    const ordinal = message.toolCalls.length;
    message.toolCalls.push(stored as ToolCall);
    if (streamIndex !== undefined) {
      toolCallIndexMap.set(streamIndex, ordinal);
    }
  }
  // ToolCallPart: orphaned delta — silently ignore.
}

/**
 * Produce a shallow-ish copy of a StreamedMessagePart.
 *
 * This is intentionally minimal: we only need isolation for the mutable
 * string fields that `mergeInPlace` mutates (text, think, arguments).
 */
function deepCopyPart(part: StreamedMessagePart): StreamedMessagePart {
  return structuredClone(part);
}
