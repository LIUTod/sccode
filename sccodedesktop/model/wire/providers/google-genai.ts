import type { ModelCapability } from '#/capability';
import {
  APIConnectionError,
  APITimeoutError,
  beneath,
  ChatProviderError,
  MAX_RETRY_AFTER_MS,
  normalizeAPIStatusError,
} from '#/errors';
import type { Message, StreamedMessagePart, ToolCall } from '#/message';
import type {
  ChatProvider,
  FinishReason,
  GenerateOptions,
  ProviderRequestAuth,
  StreamedMessage,
  ThinkingEffort,
} from '#/provider';
import type { ThinkingWays } from '#/thinking';
import type { Tool } from '#/tool';
import type { TokenUsage } from '#/usage';
import { ApiError as GoogleApiError, GoogleGenAI as GenAIClient } from '@google/genai';

import { getGoogleGenAIModelCapability } from './capability-registry.ts';
import { providerApiKey, resolveAuthBackedClient } from './request-auth.ts';
import { streamOnly, wholeBodyIn } from './whole-body.ts';

/** The Gemini API's own address, used when the connection configures none. */
const GEMINI_DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com/';

/**
 * Normalize a Google GenAI (Gemini) `finishReason` value to the unified
 * {@link FinishReason} enum.
 *
 * Source: `candidates[0].finishReason` (works for both stream and
 * non-stream — the SDK normalizes them). Gemini does not emit a
 * `tool_calls`-style reason; tool calls come via `parts[].functionCall`
 * and `finishReason` stays `'completed'` even when the model produces
 * function calls.
 */
function normalizeGoogleGenAIFinishReason(raw: unknown): {
  finishReason: FinishReason | null;
  rawFinishReason: string | null;
} {
  if (raw === null || raw === undefined) {
    return { finishReason: null, rawFinishReason: null };
  }
  // The SDK normally hands us a plain string but older builds wrap it in
  // an enum-like object. Accept both shapes and uppercase to match the
  // documented constants. Anything else collapses to "no signal" so we
  // never emit a junk `[object Object]` raw value.
  let rawString: string;
  if (typeof raw === 'string') {
    rawString = raw.toUpperCase();
  } else if (typeof raw === 'number' || typeof raw === 'bigint' || typeof raw === 'boolean') {
    rawString = String(raw).toUpperCase();
  } else {
    return { finishReason: null, rawFinishReason: null };
  }
  if (rawString === 'FINISH_REASON_UNSPECIFIED' || rawString === '') {
    return { finishReason: null, rawFinishReason: null };
  }
  switch (rawString) {
    case 'STOP':
      return { finishReason: 'completed', rawFinishReason: rawString };
    case 'MAX_TOKENS':
      return { finishReason: 'truncated', rawFinishReason: rawString };
    case 'SAFETY':
    case 'RECITATION':
    case 'BLOCKLIST':
    case 'PROHIBITED_CONTENT':
    case 'SPII':
    case 'IMAGE_SAFETY':
    case 'IMAGE_PROHIBITED_CONTENT':
    case 'IMAGE_RECITATION':
      return { finishReason: 'filtered', rawFinishReason: rawString };
    case 'MALFORMED_FUNCTION_CALL':
    case 'UNEXPECTED_TOOL_CALL':
      return { finishReason: 'malformed_call', rawFinishReason: rawString };
    case 'OTHER':
    case 'LANGUAGE':
      return { finishReason: 'other', rawFinishReason: rawString };
    default:
      return { finishReason: 'other', rawFinishReason: rawString };
  }
}
export interface GoogleGenAIOptions {
  apiKey?: string | undefined;
  model: string;
  vertexai?: boolean | undefined;
  project?: string | undefined;
  location?: string | undefined;
  stream?: boolean | undefined;
  /** Override the API base URL (e.g. a proxy or an on-premise gateway). */
  baseUrl?: string | undefined;
  /** Sent with every request, in place of the SDK's own of the same name. */
  defaultHeaders?: Record<string, string> | undefined;
  clientFactory?: (auth: ProviderRequestAuth) => GenAIClient;
}

export interface GoogleGenAIGenerationKwargs {
  max_output_tokens?: number | undefined;
  temperature?: number | undefined;
  top_k?: number | undefined;
  top_p?: number | undefined;
  thinkingConfig?: ThinkingConfig | undefined;
  [key: string]: unknown;
}

interface ThinkingConfig {
  includeThoughts?: boolean;
  thinkingBudget?: number;
  thinkingLevel?: string;
}
interface GoogleFunctionDeclaration {
  name: string;
  description: string;
  parametersJsonSchema: Record<string, unknown>;
}

interface GoogleTool {
  functionDeclarations: GoogleFunctionDeclaration[];
}

function toolToGoogleGenAI(tool: Tool): GoogleTool {
  return {
    functionDeclarations: [
      {
        name: tool.name,
        description: tool.description,
        parametersJsonSchema: tool.parameters,
      },
    ],
  };
}
interface GoogleContent {
  role: string;
  parts: GooglePart[];
}

interface GooglePart {
  text?: string;
  functionCall?: { id?: string; name: string; args: Record<string, unknown> };
  functionResponse?: {
    id?: string;
    name: string;
    response: Record<string, string>;
    parts: unknown[];
  };
  thoughtSignature?: string;
  [key: string]: unknown;
}

function toolCallIdToName(toolCallId: string, toolNameById: Map<string, string>): string {
  const name = toolNameById.get(toolCallId);
  if (name !== undefined) return name;
  // Fallback: ids produced by this provider follow the format
  // "{tool_name}_{id_suffix}" where `tool_name` may itself contain
  // underscores (e.g. `fetch_image`) and `id_suffix` is a single trailing
  // token without underscores (e.g. a random hex / UUID fragment). We strip
  // the last "_<suffix>" segment by matching it explicitly — splitting on
  // the first underscore would truncate multi-word tool names like
  // `fetch_image_<id>` to just `fetch`.
  const match = /^(.+)_[^_]+$/.exec(toolCallId);
  return match?.[1] ?? toolCallId;
}

/**
 * Convert a data URL or HTTP URL to a Google GenAI inline/file data part.
 * - data: URLs are parsed into { inlineData: { mimeType, data } }
 * - http(s): URLs use { fileData: { fileUri, mimeType } }
 */
function convertMediaUrl(
  url: string,
  fallbackMimeType: string,
):
  | { inlineData: { mimeType: string; data: string } }
  | { fileData: { fileUri: string; mimeType: string } } {
  if (url.startsWith('data:')) {
    const commaIndex = url.indexOf(',');
    if (commaIndex === -1) {
      return { fileData: { fileUri: url, mimeType: fallbackMimeType } };
    }
    const meta = url.slice(0, commaIndex);
    const data = url.slice(commaIndex + 1);
    const colonIndex = meta.indexOf(':');
    const semiIndex = meta.indexOf(';');
    const mimeType =
      colonIndex !== -1 && semiIndex !== -1
        ? meta.slice(colonIndex + 1, semiIndex)
        : fallbackMimeType;
    return { inlineData: { mimeType, data } };
  }
  // For HTTP(S) URLs, try to guess mime type from extension
  let mimeType = fallbackMimeType;
  try {
    const pathname = new URL(url).pathname.toLowerCase();
    if (pathname.endsWith('.png')) mimeType = 'image/png';
    else if (pathname.endsWith('.jpg') || pathname.endsWith('.jpeg')) mimeType = 'image/jpeg';
    else if (pathname.endsWith('.gif')) mimeType = 'image/gif';
    else if (pathname.endsWith('.webp')) mimeType = 'image/webp';
    else if (pathname.endsWith('.mp3') || pathname.endsWith('.mpeg')) mimeType = 'audio/mpeg';
    else if (pathname.endsWith('.wav')) mimeType = 'audio/wav';
    else if (pathname.endsWith('.ogg')) mimeType = 'audio/ogg';
  } catch {
    // URL parsing failed, use fallback
  }
  return { fileData: { fileUri: url, mimeType } };
}

function createAbortError(): DOMException {
  return new DOMException('The operation was aborted.', 'AbortError');
}

/**
 * Race async work against an abort signal, ALWAYS detaching the listener.
 * The SDK ends its request on the signal, but not always at once (a request
 * not yet sent), so callers race the SDK call against it. A bare
 * `addEventListener({ once })` inside a losing promise leaks the listener on
 * the caller's signal for the rest of its lifetime. This wrapper guarantees
 * cleanup in both outcomes.
 */
async function abortRace<T>(signal: AbortSignal | undefined, work: Promise<T>): Promise<T> {
  if (signal === undefined) return work;
  if (signal.aborted) {
    throw createAbortError();
  }
  let onAbort: (() => void) | undefined = undefined;
  const abortPromise = new Promise<never>((_, reject) => {
    onAbort = () => {
      reject(createAbortError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
  try {
    return await Promise.race([work, abortPromise]);
  } finally {
    if (onAbort !== undefined) {
      signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * The service signs a call (the first of an answer's) and refuses the next question when the signature does not come
 * back. An answer has a place for what must go back unchanged, its thinking, so the signature is kept there; this is
 * what the service takes instead for a call it never signed (one another model made).
 */
export const UNSIGNED = 'skip_thought_signature_validator';

/** `signs`: the model asks for the signature of a call. */
function messageToGoogleGenAI(message: Message, signs: boolean): GoogleContent {
  if (message.role === 'tool') {
    throw new ChatProviderError(
      'Tool messages must be converted via messagesToGoogleGenAIContents.',
    );
  }

  // GoogleGenAI uses "model" instead of "assistant"
  const role = message.role === 'assistant' ? 'model' : message.role;
  const parts: GooglePart[] = [];

  // Handle content parts
  for (const part of message.content) {
    switch (part.type) {
      case 'text':
        parts.push({ text: part.text });
        break;
      case 'think':
        // Skip think parts (synthetic)
        break;
      case 'image_url':
        parts.push(convertMediaUrl(part.imageUrl.url, 'image/jpeg'));
        break;
      case 'audio_url':
        parts.push(convertMediaUrl(part.audioUrl.url, 'audio/mpeg'));
        break;
      case 'video_url':
        parts.push(convertMediaUrl(part.videoUrl.url, 'video/mp4'));
        break;
    }
  }

  // Handle tool calls
  const signatures = message.content.flatMap((part) => (part.type === 'think' && part.encrypted !== undefined ? [part.encrypted] : []));
  for (const [index, toolCall] of message.toolCalls.entries()) {
    let args: Record<string, unknown> = {};
    if (toolCall.arguments) {
      try {
        const parsed: unknown = JSON.parse(toolCall.arguments);
        if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
          args = parsed as Record<string, unknown>;
        } else {
          throw new ChatProviderError('Tool call arguments must be a JSON object.');
        }
      } catch (error) {
        if (error instanceof ChatProviderError) throw error;
        throw new ChatProviderError('Tool call arguments must be valid JSON.');
      }
    }

    const functionCallPart: GooglePart = {
      functionCall: {
        ...(toolCall.given === undefined ? {} : { id: toolCall.given }),
        name: toolCall.name,
        args,
      },
    };

    const signature = signatures[index] ?? (signs && index === 0 ? UNSIGNED : undefined);
    if (signature !== undefined) functionCallPart.thoughtSignature = signature;

    parts.push(functionCallPart);
  }

  return { role, parts };
}

/**
 * Convert a tool message into a list of Google GenAI parts.
 *
 * Returns a `functionResponse` part carrying the text output, followed by
 * independent media parts (`inlineData` / `fileData`) for any image/audio/video
 * content in the tool result. This preserves multimodal tool outputs so the
 * next Gemini/Vertex turn can see them — returning only the text would silently
 * drop media and break tool chains that rely on images or audio.
 *
 * `given`: the id the service gave the call, which its result then names it by.
 */
function toolMessageToFunctionResponseParts(
  message: Message,
  toolNameById: Map<string, string>,
  given?: string,
): GooglePart[] {
  if (message.role !== 'tool') {
    throw new ChatProviderError('Expected a tool message.');
  }
  if (message.toolCallId === undefined) {
    throw new ChatProviderError('Tool response is missing `toolCallId`.');
  }

  // Separate text output from media parts
  let textOutput = '';
  const mediaParts: GooglePart[] = [];
  for (const part of message.content) {
    switch (part.type) {
      case 'text':
        if (part.text) textOutput += part.text;
        break;
      case 'image_url':
        mediaParts.push(convertMediaUrl(part.imageUrl.url, 'image/jpeg'));
        break;
      case 'audio_url':
        mediaParts.push(convertMediaUrl(part.audioUrl.url, 'audio/mpeg'));
        break;
      case 'video_url':
        mediaParts.push(convertMediaUrl(part.videoUrl.url, 'video/mp4'));
        break;
      case 'think':
        // Skip — handled separately via reasoning channel.
        break;
    }
  }

  const functionResponsePart: GooglePart = {
    functionResponse: {
      ...(given === undefined ? {} : { id: given }),
      name: toolCallIdToName(message.toolCallId, toolNameById),
      response: { output: textOutput },
      parts: [],
    },
  };

  return [functionResponsePart, ...mediaParts];
}

export function messagesToGoogleGenAIContents(messages: Message[], signs = false): GoogleContent[] {
  const contents: GoogleContent[] = [];
  const toolNameById = new Map<string, string>();

  let i = 0;
  while (i < messages.length) {
    const message = messages[i];
    if (message === undefined) break;

    if (message.role === 'system') {
      // Google GenAI's `Content.role` only accepts "user" or "model", so a
      // system message in the history (e.g. from session restore or
      // cross-provider migration) would be rejected by the API. Preserve
      // the content by wrapping it in a `<system>` tag and attaching it as
      // a user turn — mirrors the Anthropic provider's behavior. The
      // dedicated top-level `systemPrompt` still flows into
      // `systemInstruction` separately; only historical system messages
      // come through here.
      const text = message.content
        .filter((p): p is { type: 'text'; text: string } => p.type === 'text')
        .map((p) => p.text)
        .join('\n');
      if (text.length > 0) {
        contents.push({
          role: 'user',
          parts: [{ text: `<system>${text}</system>` }],
        });
      }
      i += 1;
      continue;
    }

    if (message.role === 'assistant' && message.toolCalls.length > 0) {
      contents.push(messageToGoogleGenAI(message, signs));
      const expectedToolCallIds: string[] = [];
      for (const toolCall of message.toolCalls) {
        toolNameById.set(toolCall.id, toolCall.name);
        expectedToolCallIds.push(toolCall.id);
      }

      // Collect consecutive tool messages
      let j = i + 1;
      const toolMessages: Message[] = [];
      while (j < messages.length) {
        const toolMsg = messages[j];
        if (toolMsg === undefined || toolMsg.role !== 'tool') break;
        toolMessages.push(toolMsg);
        j += 1;
      }

      if (toolMessages.length === 0) {
        // Same invariant as the partial case below: a dangling functionCall
        // turn with zero responses is always rejected by Gemini/Vertex with a
        // 400 — fail here with a useful message instead.
        throw new ChatProviderError(
          `Missing tool responses for ids: ${expectedToolCallIds.join(', ')}`,
        );
      }

      if (toolMessages.length > 0) {
        // Sort tool results to match the order of tool calls in the assistant
        // message, and reject incomplete / duplicated / unexpected results.
        // Gemini/Vertex expects the next user turn to contain a matching set of
        // function responses for the preceding function calls.
        const toolMsgById = new Map<string, Message>();
        const seenToolCallIds = new Set<string>();
        for (const toolMsg of toolMessages) {
          if (toolMsg.toolCallId === undefined) {
            throw new ChatProviderError('Tool response is missing `toolCallId`.');
          }
          if (seenToolCallIds.has(toolMsg.toolCallId)) {
            throw new ChatProviderError(`Duplicate tool response for id: ${toolMsg.toolCallId}`);
          }
          seenToolCallIds.add(toolMsg.toolCallId);
          toolMsgById.set(toolMsg.toolCallId, toolMsg);
        }

        const sortedToolMessages: Message[] = [];
        for (const expectedId of expectedToolCallIds) {
          const msg = toolMsgById.get(expectedId);
          if (msg === undefined) {
            throw new ChatProviderError(`Missing tool responses for ids: ${expectedId}`);
          }
          sortedToolMessages.push(msg);
          toolMsgById.delete(expectedId);
        }
        if (toolMsgById.size > 0) {
          throw new ChatProviderError(
            `Unexpected tool responses for ids: ${JSON.stringify([...toolMsgById.keys()])}`,
          );
        }

        // Pack all tool results into a single user Content.
        // Each tool result may expand to multiple parts (functionResponse +
        // media parts for image/audio/video outputs).
        const parts: GooglePart[] = [];
        for (const [index, toolMsg] of sortedToolMessages.entries()) {
          parts.push(...toolMessageToFunctionResponseParts(toolMsg, toolNameById, message.toolCalls[index]?.given));
        }
        contents.push({ role: 'user', parts });
        i = j;
        continue;
      }

      i += 1;
      continue;
    }

    if (message.role === 'tool') {
      // Tool message without preceding assistant message
      const parts: GooglePart[] = toolMessageToFunctionResponseParts(message, toolNameById);
      contents.push({ role: 'user', parts });
      i += 1;
      continue;
    }

    contents.push(messageToGoogleGenAI(message, signs));
    i += 1;
  }

  return contents;
}
export class GoogleGenAIStreamedMessage implements StreamedMessage {
  private _id: string | null = null;
  private _usage: TokenUsage | null = null;
  private _finishReason: FinishReason | null = null;
  private _rawFinishReason: string | null = null;
  private readonly _iter: AsyncGenerator<StreamedMessagePart>;

  constructor(
    response: AsyncIterable<Record<string, unknown>> | Record<string, unknown>,
    isStream: boolean,
    signal?: AbortSignal,
  ) {
    if (isStream) {
      this._iter = this._convertStreamResponse(
        response as AsyncIterable<Record<string, unknown>>,
        signal,
      );
    } else {
      this._iter = this._convertNonStreamResponse(response as Record<string, unknown>, signal);
    }
  }

  get id(): string | null {
    return this._id;
  }

  get usage(): TokenUsage | null {
    return this._usage;
  }

  get finishReason(): FinishReason | null {
    return this._finishReason;
  }

  get rawFinishReason(): string | null {
    return this._rawFinishReason;
  }

  async *[Symbol.asyncIterator](): AsyncIterator<StreamedMessagePart> {
    yield* this._iter;
  }

  private _captureFinishReason(response: Record<string, unknown>): void {
    // A question the service's filter blocked: no candidate comes, only the reason.
    const blocked = (response['promptFeedback'] as { blockReason?: unknown } | undefined)?.blockReason;
    if (typeof blocked === 'string' && blocked !== '' && blocked !== 'BLOCK_REASON_UNSPECIFIED') {
      this._finishReason = 'filtered';
      this._rawFinishReason = blocked;
      return;
    }
    const candidates = response['candidates'] as unknown[] | undefined;
    if (!candidates || candidates.length === 0) {
      return;
    }
    const first = candidates[0] as Record<string, unknown> | undefined;
    if (first === undefined) {
      return;
    }
    const raw = first['finishReason'] ?? first['finish_reason'];
    if (raw === undefined) {
      return;
    }
    const normalized = normalizeGoogleGenAIFinishReason(raw);
    // Only overwrite when we got a definitive signal — early stream
    // chunks may contain `FINISH_REASON_UNSPECIFIED` while the model is
    // still generating, and we treat those as "not yet known".
    if (normalized.finishReason !== null || normalized.rawFinishReason !== null) {
      this._finishReason = normalized.finishReason;
      this._rawFinishReason = normalized.rawFinishReason;
    }
  }

  /** Yield parts from a single (non-streamed) GenerateContentResponse. */
  private _extractChunkParts(response: Record<string, unknown>): StreamedMessagePart[] {
    const parts: StreamedMessagePart[] = [];

    const candidates = response['candidates'] as unknown[] | undefined;
    for (const candidate of candidates ?? []) {
      const cand = candidate as Record<string, unknown>;
      const content = cand['content'] as Record<string, unknown> | undefined;
      const contentParts = content?.['parts'] as unknown[] | undefined;
      if (!contentParts) continue;

      for (const part of contentParts) {
        const p = part as Record<string, unknown>;
        if (p['thought'] === true && p['text']) {
          parts.push({ type: 'think', think: p['text'] as string });
        } else if (p['text']) {
          parts.push({ type: 'text', text: p['text'] as string });
        } else if (p['functionCall']) {
          const fc = p['functionCall'] as Record<string, unknown>;
          const name = fc['name'] as string;
          if (!name) continue;
          const given = typeof fc['id'] === 'string' && fc['id'] !== '' ? fc['id'] : undefined;
          const toolCallId = `${name}_${given ?? crypto.randomUUID()}`;
          const signature = p['thoughtSignature'];
          if (typeof signature === 'string' && signature !== '') parts.push({ type: 'think', think: '', encrypted: signature });
          parts.push({
            type: 'function',
            id: toolCallId,
            name,
            arguments: fc['args'] ? JSON.stringify(fc['args']) : '{}',
            ...(given === undefined ? {} : { given }),
          } satisfies ToolCall);
        }
      }
    }

    return parts;
  }

  /** Extract usage metadata from a response chunk. */
  private _extractUsage(response: Record<string, unknown>): void {
    const usageMetadata = response['usageMetadata'] as Record<string, unknown> | undefined;
    if (usageMetadata) {
      const count = (name: string): number => (typeof usageMetadata[name] === 'number' ? usageMetadata[name] : 0);
      const promptTokenCount = count('promptTokenCount');
      const cachedContentTokenCount = count('cachedContentTokenCount');
      this._usage = {
        inputOther: Math.max(promptTokenCount - cachedContentTokenCount, 0),
        // The words and the thinking are counted apart; both are written by the model.
        output: count('candidatesTokenCount') + count('thoughtsTokenCount'),
        inputCacheRead: cachedContentTokenCount,
        inputCacheCreation: 0,
      };
    }
  }

  /** Extract response ID from a response chunk. */
  private _extractId(response: Record<string, unknown>): void {
    if (response['responseId'] !== undefined) {
      this._id = response['responseId'] as string;
    }
  }

  private _throwIfAborted(signal: AbortSignal | undefined): void {
    // Helper kept small so TypeScript's control-flow narrowing does not
    // collapse `signal.aborted` to `false | undefined` at call sites that
    // check the signal repeatedly between async steps.
    if (signal !== undefined && signal.aborted) {
      throw createAbortError();
    }
  }

  private async *_convertNonStreamResponse(
    response: Record<string, unknown>,
    signal?: AbortSignal,
  ): AsyncGenerator<StreamedMessagePart> {
    this._throwIfAborted(signal);
    this._extractUsage(response);
    this._extractId(response);
    this._captureFinishReason(response);
    for (const part of this._extractChunkParts(response)) {
      this._throwIfAborted(signal);
      yield part;
    }
  }

  private async *_convertStreamResponse(
    response: AsyncIterable<Record<string, unknown>>,
    signal?: AbortSignal,
  ): AsyncGenerator<StreamedMessagePart> {
    try {
      for await (const chunk of response) {
        // Check abort at each chunk boundary, so that nothing already
        // received is handed on after it.
        this._throwIfAborted(signal);
        // An error sent as an event of the stream: the SDK copies only the fields of an answer, so what arrives is a
        // chunk with none of them. (One sent as a bare body the SDK throws itself, words and status included.)
        if (ANSWER_FIELDS.every((field) => chunk[field] === undefined)) {
          throw new ChatProviderError('The service sent something that is no part of an answer inside the stream (an error, as a rule; the library keeps none of its words).');
        }
        this._extractUsage(chunk);
        this._extractId(chunk);
        this._captureFinishReason(chunk);
        for (const part of this._extractChunkParts(chunk)) {
          this._throwIfAborted(signal);
          yield part;
        }
      }
    } catch (error: unknown) {
      // Preserve AbortError identity so the retry/generate loop can
      // distinguish it from transient provider errors.
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      throw convertGoogleGenAIError(error);
    }
  }
}
/**
 * The wait an error body asks for: the `retryDelay` of its
 * `google.rpc.RetryInfo` detail (a duration such as `"37s"` or `"1.5s"`),
 * capped like a Retry-After header. The SDK keeps the error body, as JSON, in
 * the error message (after a short prefix for errors inside a stream).
 */
export function retryDelayMsOf(message: string): number | undefined {
  const start = message.indexOf('{');
  if (start < 0) return undefined;
  let body: unknown;
  try {
    body = JSON.parse(message.slice(start));
  } catch {
    return undefined;
  }
  const error = (body as { error?: unknown } | null)?.error;
  const details = (error as { details?: unknown } | null | undefined)?.details;
  if (!Array.isArray(details)) return undefined;
  for (const detail of details as unknown[]) {
    if (typeof detail !== 'object' || detail === null) continue;
    const type = (detail as Record<string, unknown>)['@type'];
    const delay = (detail as Record<string, unknown>)['retryDelay'];
    if (typeof type !== 'string' || !type.endsWith('google.rpc.RetryInfo') || typeof delay !== 'string') continue;
    const seconds = /^(\d+(?:\.\d+)?)s$/.exec(delay.trim())?.[1];
    if (seconds === undefined) return undefined;
    const ms = Math.ceil(Number(seconds) * 1000);
    return ms > 0 ? Math.min(ms, MAX_RETRY_AFTER_MS) : undefined;
  }
  return undefined;
}

/** What a chunk of an answer has at least one of. */
const ANSWER_FIELDS = ['candidates', 'promptFeedback', 'usageMetadata', 'responseId', 'modelVersion', 'modelStatus'] as const;

const NETWORK_RE = /network|connection|connect|disconnect|fetch failed/i;
const TIMEOUT_RE = /timed?\s*out|timeout|deadline/i;

/**
 * Convert a Google GenAI SDK error (or raw Error) to a wire-layer `ChatProviderError`.
 */
export function convertGoogleGenAIError(error: unknown): ChatProviderError {
  return wholeBodyIn(error) ?? beneath(classifyGoogleGenAIError(error), error);
}

/** Models that take a named level rather than a number of tokens: from the third version on, and the names that follow the newest. */
function takesLevels(model: string): boolean {
  const name = model.toLowerCase();
  const version = /gemini-(\d+)/.exec(name)?.[1];
  return version === undefined ? /gemini-.*latest|gemma-?4/.test(name) : Number(version) >= 3;
}

/** Models that sign their calls and want the signature back: Gemini from the third version on. */
export const signsCalls = (model: string): boolean => /gemini/i.test(model) && takesLevels(model);

function classifyGoogleGenAIError(error: unknown): ChatProviderError {
  // Google SDK's exported ApiError carries an HTTP status code (no headers:
  // the SDK discards the raw response, so Retry-After is not available here;
  // the wait the service asks for comes in the body, as a RetryInfo detail).
  if (error instanceof GoogleApiError) {
    return normalizeAPIStatusError(error.status, error.message, null, retryDelayMsOf(error.message));
  }
  if (error instanceof Error) {
    const msg = error.message;
    // Timeout takes priority over network (a timeout is also a connection issue)
    if (TIMEOUT_RE.test(msg)) {
      return new APITimeoutError(msg);
    }
    // Network / fetch errors (e.g. TypeError: fetch failed)
    if (NETWORK_RE.test(msg) || (error instanceof TypeError && msg.includes('fetch'))) {
      return new APIConnectionError(msg);
    }
    // Try to extract status code from unknown error shapes
    const statusCode = (error as { code?: number }).code;
    if (typeof statusCode === 'number') {
      return normalizeAPIStatusError(statusCode, msg);
    }
    return new ChatProviderError(`GoogleGenAI error: ${msg}`);
  }
  return new ChatProviderError(`GoogleGenAI error: ${String(error)}`);
}
export class GoogleGenAIChatProvider implements ChatProvider {
  readonly name: string = 'google_genai';

  private _model: string;
  private _client: GenAIClient | undefined;
  private _generationKwargs: GoogleGenAIGenerationKwargs;
  private _vertexai: boolean;
  private _stream: boolean;
  private _apiKey: string | undefined;
  private _project: string | undefined;
  private _location: string | undefined;
  private _baseUrl: string | undefined;
  private _defaultHeaders: Record<string, string> | undefined;
  private _clientFactory: ((auth: ProviderRequestAuth) => GenAIClient) | undefined;

  constructor(options: GoogleGenAIOptions) {
    this._model = options.model;
    this._vertexai = options.vertexai ?? false;
    this._stream = options.stream ?? true;
    this._generationKwargs = {};

    // Only the configured key: nothing is taken from the environment.
    const apiKey = options.apiKey;
    this._apiKey = apiKey === undefined || apiKey.length === 0 ? undefined : apiKey;
    this._project = options.project;
    this._location = options.location;
    this._baseUrl = options.baseUrl;
    this._defaultHeaders = options.defaultHeaders;
    this._clientFactory = options.clientFactory;
    // Without a key the client is built all the same and sends none. With a
    // client factory the cached client is never read (`resolveAuthBackedClient`).
    this._client = this._clientFactory === undefined ? this._buildClient(this._apiKey) : undefined;
  }

  /**
   * A client for the Gemini API that uses only the configuration. The SDK
   * fills what is not given from the environment (`GOOGLE_API_KEY`,
   * `GEMINI_API_KEY`, `GOOGLE_GENAI_USE_VERTEXAI`,
   * `GOOGLE_GENAI_USE_ENTERPRISE`, `GOOGLE_GEMINI_BASE_URL`), so the mode, the
   * address (the protocol's own when none is configured) and the key are all
   * given. Without a key an empty one is passed: with none at all the SDK
   * would look for credentials of its own (application default credentials).
   * The SDK writes its key header even when empty, so such a request carries
   * an empty `x-goog-api-key`: no key.
   *
   * Vertex AI (a wire-level option, not a connection protocol) authenticates
   * through those application default credentials by design; its project,
   * location, address and key still fall back to the SDK's environment
   * variables when not configured.
   */
  private _buildClient(apiKey: string | undefined): GenAIClient {
    // The genai SDK performs no internal retry on LLM calls when
    // `httpOptions.retryOptions` is unset (apiCall fetches directly), so
    // retries are exclusively owned by the engine's retry layer here — unlike
    // the openai/anthropic SDKs, there is no built-in retry to disable.
    if (this._vertexai) {
      return new GenAIClient({
        vertexai: true,
        ...(apiKey === undefined ? {} : { apiKey }),
        ...(this._project === undefined ? {} : { project: this._project }),
        ...(this._location === undefined ? {} : { location: this._location }),
        httpOptions: {
          ...(this._baseUrl !== undefined && this._baseUrl.length > 0 ? { baseUrl: this._baseUrl } : {}),
          ...(this._defaultHeaders === undefined ? {} : { headers: this._defaultHeaders }),
        },
      });
    }
    return this._readingWholeBodies(new GenAIClient({
      vertexai: false,
      apiKey: apiKey ?? '',
      httpOptions: {
        baseUrl:
          this._baseUrl !== undefined && this._baseUrl.length > 0
            ? this._baseUrl
            : GEMINI_DEFAULT_BASE_URL,
        ...(this._defaultHeaders === undefined ? {} : { headers: this._defaultHeaders }),
      },
    }));
  }

  /**
   * The SDK takes no `fetch` of ours: its one call of it is wrapped in place. Relies on the SDK (its version pinned in
   * `package.json`) asking through `apiClient.apiCall`.
   */
  private _readingWholeBodies(client: GenAIClient): GenAIClient {
    if (!this._stream) return client;
    const calls = (client as unknown as { apiClient: { apiCall(url: string, init: RequestInit): Promise<Response> } }).apiClient;
    const call = calls.apiCall.bind(calls);
    calls.apiCall = async (url, init) => streamOnly(await call(url, init));
    return client;
  }

  get modelName(): string {
    return this._model;
  }

  get thinkingEffort(): ThinkingEffort | null {
    const thinkingConfig = this._generationKwargs.thinkingConfig;
    if (thinkingConfig === undefined) return null;

    // For gemini-3 models that use thinkingLevel
    if (thinkingConfig.thinkingLevel !== undefined) {
      switch (thinkingConfig.thinkingLevel) {
        case 'MINIMAL':
          // MINIMAL + suppressed thoughts is how 'off' is encoded for Gemini 3,
          // which has no true "disabled" level.
          return thinkingConfig.includeThoughts === false ? 'off' : 'minimal';
        case 'LOW':
          return 'low';
        case 'MEDIUM':
          return 'medium';
        case 'HIGH':
          return 'high';
        case 'XHIGH':
          return 'xhigh';
        default:
          return null;
      }
    }

    // For other models that use thinkingBudget
    if (thinkingConfig.thinkingBudget !== undefined) {
      if (thinkingConfig.thinkingBudget === 0) return 'off';
      if (thinkingConfig.thinkingBudget <= 1024) return 'low';
      if (thinkingConfig.thinkingBudget <= 4096) return 'medium';
      return 'high';
    }

    return null;
  }

  get modelParameters(): Record<string, unknown> {
    return {
      model: this._model,
      ...this._generationKwargs,
    };
  }

  getCapability(model?: string): ModelCapability {
    return getGoogleGenAIModelCapability(model ?? this._model);
  }

  async generate(
    systemPrompt: string | string[],
    tools: Tool[],
    history: Message[],
    options?: GenerateOptions,
  ): Promise<StreamedMessage> {
    // Short-circuit if the caller has already aborted: nothing is sent.
    if (options?.signal?.aborted === true) {
      throw createAbortError();
    }

    const contents = messagesToGoogleGenAIContents(history, signsCalls(this._model));

    const systemText =
      typeof systemPrompt === 'string' ? systemPrompt : systemPrompt.join('\n\n');

    // The SDK drops a field it does not know without a word: the names are its own (`google-genai-wire.test.ts`).
    const { max_output_tokens: maxOutputTokens, top_k: topK, top_p: topP, ...own } = this._generationKwargs;
    const config: Record<string, unknown> = {
      ...own,
      ...(maxOutputTokens === undefined ? {} : { maxOutputTokens }),
      ...(topK === undefined ? {} : { topK }),
      ...(topP === undefined ? {} : { topP }),
      systemInstruction: systemText,
      ...(tools.length > 0 ? { tools: tools.map((t) => toolToGoogleGenAI(t)) } : {}),
      ...(options?.signal === undefined ? {} : { abortSignal: options.signal }),
    };

    try {
      const client = this._createClient(options?.auth);
      const models = client.models as unknown as {
        generateContent(params: Record<string, unknown>): Promise<unknown>;
        generateContentStream(params: Record<string, unknown>): Promise<AsyncGenerator>;
      };

      const params = { model: this._model, contents, config };

      // The initial request is raced against the caller's abort signal. Once
      // we have a response/stream object, the wrapper below continues to
      // check the signal at each chunk boundary.
      if (this._stream) {
        const stream = await abortRace(
          options?.signal,
          models.generateContentStream(params),
        );
        return new GoogleGenAIStreamedMessage(
          stream as AsyncIterable<Record<string, unknown>>,
          true,
          options?.signal,
        );
      }

      const response = await abortRace(
        options?.signal,
        models.generateContent(params),
      );
      return new GoogleGenAIStreamedMessage(
        response as Record<string, unknown>,
        false,
        options?.signal,
      );
    } catch (error: unknown) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        throw error;
      }
      throw convertGoogleGenAIError(error);
    }
  }

  private _createClient(auth: ProviderRequestAuth | undefined): GenAIClient {
    return resolveAuthBackedClient(
      { cachedClient: this._client, clientFactory: this._clientFactory },
      auth,
      (a) => {
        // Vertex AI auth flows through google-auth-library service credentials,
        // not a request-scoped apiKey, and the @google/genai SDK has no
        // perRequest header channel — so neither `auth.apiKey` nor
        // `auth.headers` is propagated in vertexai mode. Callers that need
        // request-scoped credentials should instead point their service
        // account at the right principal.
        if (this._vertexai) return this._buildClient(this._apiKey);
        return this._buildClient(providerApiKey(a, this._apiKey));
      },
    );
  }

  withThinking(effort: ThinkingEffort, ways?: ThinkingWays): GoogleGenAIChatProvider {
    const thinkingConfig: ThinkingConfig = { includeThoughts: true };
    // As it sees fit: only its thoughts are asked for.
    if (effort === 'on') return this.withGenerationKwargs({ thinkingConfig: thinkingConfig });

    if (ways?.efforts !== undefined || (ways === undefined && takesLevels(this._model))) {
      // Gemini 3 models use thinkingLevel (MINIMAL/LOW/MEDIUM/HIGH). The SDK
      // does not expose a "disabled" level, so 'off' maps to MINIMAL with
      // thought output suppressed — the lowest thinking intensity available.
      switch (effort) {
        case 'off':
          thinkingConfig.thinkingLevel = 'MINIMAL';
          thinkingConfig.includeThoughts = false;
          break;
        case 'minimal':
          thinkingConfig.thinkingLevel = 'MINIMAL';
          break;
        case 'low':
          thinkingConfig.thinkingLevel = 'LOW';
          break;
        case 'medium':
          thinkingConfig.thinkingLevel = 'MEDIUM';
          break;
        case 'xhigh':
          thinkingConfig.thinkingLevel = ways?.efforts?.includes('xhigh') === true ? 'XHIGH' : 'HIGH';
          break;
        case 'high':
        case 'max':
          thinkingConfig.thinkingLevel = 'HIGH';
          break;
      }
    } else {
      switch (effort) {
        case 'off':
          thinkingConfig.thinkingBudget = 0;
          thinkingConfig.includeThoughts = false;
          break;
        case 'minimal':
        case 'low':
          thinkingConfig.thinkingBudget = 1024;
          thinkingConfig.includeThoughts = true;
          break;
        case 'medium':
          thinkingConfig.thinkingBudget = 4096;
          thinkingConfig.includeThoughts = true;
          break;
        case 'high':
        case 'xhigh':
        case 'max':
          thinkingConfig.thinkingBudget = 32_000;
          thinkingConfig.includeThoughts = true;
          break;
      }
    }

    return this.withGenerationKwargs({ thinkingConfig: thinkingConfig });
  }

  withGenerationKwargs(kwargs: GoogleGenAIGenerationKwargs): GoogleGenAIChatProvider {
    const clone = this._clone();
    clone._generationKwargs = { ...clone._generationKwargs, ...kwargs };
    return clone;
  }

  private _clone(): GoogleGenAIChatProvider {
    const clone = Object.assign(
      Object.create(Object.getPrototypeOf(this) as object) as GoogleGenAIChatProvider,
      this,
    );
    clone._generationKwargs = { ...this._generationKwargs };
    return clone;
  }
}
