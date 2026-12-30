import type { ModelCapability } from '#/capability';
import { API_KEY_COOLDOWN_MS, createKeyRing, resolveApiKeys, type KeyRing } from '#/keys';
import type { ContentPart, Message, StreamedMessagePart, ToolCall } from '#/message';
import {
  normalizeToolCallIdsForProvider,
  sanitizeToolCallId,
  toolCallIdOfNine,
  type ToolCallIdPolicy,
} from '#/providers/tool-call-id';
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
import OpenAI from 'openai';

import { getOpenAILegacyModelCapability } from './capability-registry.ts';
import { thinkingFields, thinkingSwitch } from './thinking-switch.ts';
import {
  configuredOpenAIClientOptions,
  convertContentPart,
  convertOpenAIError,
  convertToolMessageContent,
  extractUsage,
  isFunctionToolCall,
  normalizeOpenAIFinishReason,
  type OpenAIContentPart,
  type ToolMessageConversion,
  reasoningEffortToThinkingEffort,
  thinkingEffortToReasoningEffort,
  toolToOpenAI,
} from './openai-common.ts';
import { signsCalls, UNSIGNED } from './google-genai.ts';
import {
  convertChatCompletionStreamToolCall,
  signatureOf,
  type BufferedChatCompletionToolCall,
} from './chat-completions-stream.ts';
import { asBlock, BLOCK, detailsIn, inTags, ReasoningDetails, saidIn, TaggedThinking, thinkingOf, USUAL_FIELD, withTags } from './chat-reasoning.ts';
import {
  keepConfiguredHeaders,
  mergeRequestHeaders,
  providerApiKey,
  resolveAuthBackedClient,
} from './request-auth.ts';
import { streamFetch } from './whole-body.ts';

const OPENAI_CHAT_TOOL_CALL_ID_POLICY: ToolCallIdPolicy = {
  normalize: (id) => sanitizeToolCallId(id, 64),
  maxLength: 64,
};
const NINE_LETTERS: ToolCallIdPolicy = { normalize: toolCallIdOfNine };
/** The family of models that refuses any other id, wherever it is served: by its own address, else by the name a gateway passes on. */
const takesNineLetters = (baseUrl: string | undefined, model: string): boolean => /mistral\.ai/i.test(baseUrl ?? '') || /stral|xtral/i.test(model);

export interface OpenAILegacyOptions {
  /**
   * Credential, or a rotation pool (see `KeyRing`). An array spreads sessions
   * across the keys and swaps to the next usable key on a quota-style 429.
   */
  apiKey?: string | string[] | undefined;
  /** Pre-built session-scoped rotation pool; overrides `apiKey` for clients. */
  keyRing?: KeyRing | undefined;
  baseUrl?: string | undefined;
  model: string;
  stream?: boolean | undefined;
  maxTokens?: number | undefined;
  reasoningKey?: string | undefined;
  httpClient?: unknown;
  defaultHeaders?: Record<string, string>;
  toolMessageConversion?: ToolMessageConversion | undefined;
  clientFactory?: (auth: ProviderRequestAuth) => OpenAI;
  /**
   * Model always thinks and rejects an explicit disable request (HTTP 400).
   * When true, `withThinking('off')` degrades to the lowest reasoning effort
   * instead of clearing the effort (which these endpoints read as "no
   * thinking requested").
   */
  forceThinking?: boolean | undefined;
}

export interface OpenAILegacyGenerationKwargs {
  max_tokens?: number | undefined;
  temperature?: number | undefined;
  top_p?: number | undefined;
  n?: number | undefined;
  presence_penalty?: number | undefined;
  frequency_penalty?: number | undefined;
  stop?: string | string[] | undefined;
  [key: string]: unknown;
}
interface OpenAIMessage {
  role: string;
  content?: string | OpenAIContentPart[] | undefined;
  tool_calls?: OpenAIToolCallOut[] | undefined;
  tool_call_id?: string | undefined;
  name?: string | undefined;
  [key: string]: unknown;
}

interface OpenAIToolCallOut {
  type: string;
  id: string;
  function: { name: string; arguments: string | null };
  extra_content?: { google: { thought_signature: string } };
}

function convertMessage(
  message: Message,
  reasoningKey: string | undefined,
  toolMessageConversion: ToolMessageConversion,
  signs: boolean,
): OpenAIMessage {
  /** Undefined: nothing is said of it. Empty: that there was none. */
  let reasoningContent: string | undefined;
  let cameIn: string | undefined;
  /** What of it stood in the text. */
  let tagged = '';
  /** What of it was a block of the content. */
  let block = '';
  let details: unknown[] | undefined;
  const nonThinkParts: ContentPart[] = [];

  for (const part of message.content) {
    if (part.type === 'think') {
      details ??= detailsIn(part);
      // Only signed, it has no words for this protocol.
      if (part.think === '' && part.encrypted !== undefined) continue;
      if (inTags(part.field)) {
        tagged += withTags(part.field, part.think);
        continue;
      }
      if (part.field === BLOCK) {
        block += part.think;
        continue;
      }
      reasoningContent = (reasoningContent ?? '') + part.think;
      cameIn ??= part.field;
    } else {
      nonThinkParts.push(part);
    }
  }

  if (tagged !== '') {
    const [first] = nonThinkParts;
    if (first?.type === 'text') nonThinkParts[0] = { ...first, text: tagged + first.text };
    else nonThinkParts.unshift({ type: 'text', text: tagged });
  }

  // Build the OpenAI message.
  const result: OpenAIMessage = { role: message.role };

  if (message.role === 'tool') {
    // OpenAI Chat Completions `tool` messages only accept text content.
    // Any non-text content parts (image_url, audio_url, video_url) would be
    // rejected by the API with a 400: `mediaAfterResults` has moved them to a
    // message after the results. What is left is text; should a part of
    // another kind still be there, force the `extract_text` path regardless
    // of the caller's `toolMessageConversion` setting. For pure-text tool
    // results we honor the configured strategy (or fall through to the
    // default content-part array when it is unset).
    const hasNonTextPart = message.content.some((p) => p.type !== 'text' && p.type !== 'think');
    const effectiveConversion: ToolMessageConversion = hasNonTextPart
      ? 'extract_text'
      : toolMessageConversion;

    if (effectiveConversion !== null) {
      result.content = convertToolMessageContent(message, effectiveConversion);
    } else {
      // Pure-text tool result with no conversion configured: serialize via the
      // generic content-part path so single-text messages become a plain string.
      const firstPart = nonThinkParts[0];
      if (nonThinkParts.length === 1 && firstPart?.type === 'text') {
        result.content = firstPart.text;
      } else if (nonThinkParts.length > 0) {
        result.content = nonThinkParts
          .map((p) => convertContentPart(p))
          .filter((p): p is OpenAIContentPart => p !== null);
      }
    }
  } else {
    // content: serialize to string if single text, array otherwise
    const firstPart = nonThinkParts[0];
    if (nonThinkParts.length === 1 && firstPart?.type === 'text') {
      result.content = firstPart.text;
    } else if (nonThinkParts.length > 0) {
      result.content = nonThinkParts
        .map((p) => convertContentPart(p))
        .filter((p): p is OpenAIContentPart => p !== null);
    }
  }

  // One block before the rest: the services that have them refuse several.
  if (block !== '') result.content = [asBlock(block) as OpenAIContentPart, ...(typeof result.content === 'string' ? [{ type: 'text' as const, text: result.content }] : (result.content ?? []))];

  if (message.name !== undefined) {
    result.name = message.name;
  }

  if (message.toolCalls.length > 0) {
    // Kept as the native protocol keeps them (`google-genai.ts`): in the thinking, which goes back unchanged.
    const signatures = message.content.flatMap((part) => (part.type === 'think' && part.encrypted !== undefined && detailsIn(part) === undefined ? [part.encrypted] : []));
    result.tool_calls = message.toolCalls.map((tc, index) => {
      const signature = signatures[index] ?? (signs && index === 0 ? UNSIGNED : undefined);
      return {
        type: tc.type,
        id: tc.id,
        function: { name: tc.name, arguments: tc.arguments },
        ...(signature === undefined ? {} : { extra_content: { google: { thought_signature: signature } } }),
      };
    });
  }

  if (message.toolCallId !== undefined) {
    result.tool_call_id = message.toolCallId;
  }

  // Round-trip thinking content back to the server in the field it came in;
  // without one noted, in the de facto `reasoning_content`. Some servers refuse
  // a message with a field they do not have, others one whose field is not there: an empty part is an empty field.
  // Details hold the words as well, with what was signed or sealed of them.
  if (details !== undefined) result['reasoning_details'] = details;
  else if (reasoningContent !== undefined) result[reasoningKey ?? cameIn ?? USUAL_FIELD] = reasoningContent;

  return result;
}

/**
 * What two `user` messages in a row say, as one: the templates of some models take turns strictly and refuse a second.
 * The first stays the front of the whole as it was, so what a service keeps of it still holds.
 */
function joined(first: OpenAIMessage['content'], second: OpenAIMessage['content']): OpenAIMessage['content'] {
  if (typeof first === 'string' && typeof second === 'string') return `${first}\n\n${second}`;
  const parts = (content: OpenAIMessage['content']): OpenAIContentPart[] => (typeof content === 'string' ? [{ type: 'text', text: content }] : (content ?? []));
  const [before, [head, ...rest]] = [parts(first), parts(second)];
  if (head === undefined) return first;
  return [...before, ...(head.type === 'text' ? [{ ...head, text: `\n\n${head.text}` }] : [head]), ...rest];
}

/**
 * A `tool` message takes text only, so what a tool gave to be seen follows the results of its step in a `user`
 * message, numbered, and stands as a word in the result itself. Dropped without a word, as it was once, the model is
 * told of a picture it was not given, and goes looking for another way to see it.
 */
function mediaAfterResults(history: readonly Message[]): Message[] {
  const out: Message[] = [];
  let media: ContentPart[] = [];
  let count = 0;
  const flush = (): void => {
    if (media.length > 0) out.push({ role: 'user', content: media, toolCalls: [] });
    media = [];
    count = 0;
  };
  for (const message of history) {
    if (message.role !== 'tool') {
      flush();
      out.push(message);
      continue;
    }
    if (message.content.every((part) => part.type === 'text' || part.type === 'think')) {
      out.push(message);
      continue;
    }
    const lines: string[] = [];
    for (const part of message.content) {
      if (part.type === 'think') continue;
      if (part.type === 'text') {
        lines.push(part.text);
        continue;
      }
      const kind = part.type === 'image_url' ? 'picture' : part.type === 'audio_url' ? 'sound' : 'film';
      count += 1;
      lines.push(`[${kind} ${String(count)}, in the message after the tool results]`);
      media.push({ type: 'text', text: `${kind[0]!.toUpperCase()}${kind.slice(1)} ${String(count)} of the tool results:` }, part);
    }
    out.push({ ...message, content: [{ type: 'text', text: lines.join('\n') }] });
  }
  flush();
  return out;
}

export class OpenAILegacyStreamedMessage implements StreamedMessage {
  private _id: string | null = null;
  private _model: string | null = null;
  private _usage: TokenUsage | null = null;
  private _finishReason: FinishReason | null = null;
  private _rawFinishReason: string | null = null;
  private readonly _iter: AsyncGenerator<StreamedMessagePart>;

  constructor(
    response: OpenAI.Chat.ChatCompletion | AsyncIterable<OpenAI.Chat.ChatCompletionChunk>,
    isStream: boolean,
    reasoningKey: string | undefined,
  ) {
    if (isStream) {
      this._iter = this._convertStreamResponse(
        response as AsyncIterable<OpenAI.Chat.ChatCompletionChunk>,
        reasoningKey,
      );
    } else {
      // Non-streaming responses report the serving model in the payload.
      const reported = (response as OpenAI.Chat.ChatCompletion).model;
      this._model = typeof reported === 'string' && reported.length > 0 ? reported : null;
      this._iter = this._convertNonStreamResponse(
        response as OpenAI.Chat.ChatCompletion,
        reasoningKey,
      );
    }
  }

  get id(): string | null {
    return this._id;
  }

  get model(): string | null {
    return this._model;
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

  private _captureFinishReason(raw: string | null | undefined): void {
    const normalized = normalizeOpenAIFinishReason(raw);
    // An empty reason (some services send `""` on chunks that are not the
    // last) is no signal: it never replaces a reason already captured.
    if (normalized.finishReason === null) return;
    this._finishReason = normalized.finishReason;
    this._rawFinishReason = normalized.rawFinishReason;
  }

  private async *_convertNonStreamResponse(
    response: OpenAI.Chat.ChatCompletion,
    reasoningKey: string | undefined,
  ): AsyncGenerator<StreamedMessagePart> {
    this._id = response.id;
    if (response.usage) {
      this._usage = extractUsage(response.usage) ?? null;
    }
    this._captureFinishReason(response.choices[0]?.finish_reason ?? null);

    const message = response.choices[0]?.message;
    if (!message) return;

    const details = new ReasoningDetails();
    const reasoning = thinkingOf(message, reasoningKey);
    const detailed = details.add(message, reasoning !== undefined);
    for (const part of [reasoning, detailed, details.sealed()]) if (part !== undefined) yield part;

    if (message.content) {
      const tags = new TaggedThinking();
      yield* [...saidIn(message.content, tags), ...tags.rest()];
    }

    if (message.tool_calls) {
      for (const toolCall of message.tool_calls) {
        if (!isFunctionToolCall(toolCall)) continue;
        const signature = signatureOf(toolCall);
        if (signature !== undefined) yield { type: 'think', think: '', encrypted: signature };
        yield {
          type: 'function',
          id: toolCall.id || crypto.randomUUID(),
          name: toolCall.function.name,
          arguments: toolCall.function.arguments,
        } satisfies ToolCall;
      }
    }
  }

  private async *_convertStreamResponse(
    response: AsyncIterable<OpenAI.Chat.ChatCompletionChunk>,
    reasoningKey: string | undefined,
  ): AsyncGenerator<StreamedMessagePart> {
    const bufferedToolCalls = new Map<number | string, BufferedChatCompletionToolCall>();
    const details = new ReasoningDetails();
    const tags = new TaggedThinking();

    try {
      for await (const chunk of response) {
        // Some gateways send a piece with nothing in it.
        if ((chunk as typeof chunk | null) === null) continue;
        if (chunk.id) {
          this._id = chunk.id;
        }

        // Streaming chunks report the serving model on (at least) the first
        // chunk; capture the first non-empty value.
        if (this._model === null && typeof chunk.model === 'string' && chunk.model.length > 0) {
          this._model = chunk.model;
        }

        if (chunk.usage) {
          this._usage = extractUsage(chunk.usage) ?? null;
        }

        if (!chunk.choices || chunk.choices.length === 0) {
          continue;
        }

        const choice = chunk.choices[0];
        if (!choice) continue;

        // Capture finish_reason whenever the chunk carries one. Chat
        // Completions only sets it on the final chunk for a given choice.
        if (choice.finish_reason !== null && choice.finish_reason !== undefined) {
          this._captureFinishReason(choice.finish_reason);
        }

        // The last chunk of some services has the reason and nothing beside it.
        const delta = choice.delta as typeof choice.delta | null | undefined;
        if (delta === undefined || delta === null) continue;

        const reasoning = thinkingOf(delta, reasoningKey);
        if (reasoning !== undefined) yield reasoning;
        const detailed = details.add(delta, reasoning !== undefined);
        if (detailed !== undefined) yield detailed;

        yield* saidIn(delta.content, tags);

        // A refusal comes in a field of its own, with no text beside it.
        if (delta.refusal) {
          yield { type: 'text', text: delta.refusal } satisfies StreamedMessagePart;
        }

        // tool calls — preserve `index` on every yielded part so the generate
        // loop can route interleaved argument deltas from parallel tool calls.
        if ((delta.tool_calls ?? []).length > 0) yield* tags.rest();
        for (const toolCall of delta.tool_calls ?? []) {
          const signature = signatureOf(toolCall);
          if (signature !== undefined) yield { type: 'think', think: '', encrypted: signature };
          for (const part of convertChatCompletionStreamToolCall(toolCall, bufferedToolCalls)) {
            yield part;
          }
        }
      }
      yield* tags.rest();
      const sealed = details.sealed();
      if (sealed !== undefined) yield sealed;
    } catch (error: unknown) {
      throw convertOpenAIError(error);
    }
  }
}
export class OpenAILegacyChatProvider implements ChatProvider {
  readonly name: string = 'openai';

  private _model: string;
  private _stream: boolean;
  private _apiKey: string | undefined;
  private _keyRing: KeyRing | undefined;
  private _baseUrl: string | undefined;
  private _defaultHeaders: Record<string, string> | undefined;
  private _reasoningKey: string | undefined;
  private _reasoningEffort: string | undefined;
  /** Thinking turned on or off in the service's own word (`thinking-switch.ts`), apart from the effort. */
  private _thinkingOn: boolean | undefined;
  private _forceThinking: boolean | undefined;
  private _generationKwargs: OpenAILegacyGenerationKwargs;
  private _toolMessageConversion: ToolMessageConversion;
  private _client: OpenAI | undefined;
  private _httpClient: unknown;
  private _clientFactory: ((auth: ProviderRequestAuth) => OpenAI) | undefined;

  constructor(options: OpenAILegacyOptions) {
    // Only the configured key: nothing is taken from the environment.
    const configuredKey = options.apiKey;
    this._apiKey =
      typeof configuredKey === 'string' && configuredKey.length > 0 ? configuredKey : undefined;
    const configuredKeys = resolveApiKeys(configuredKey);
    this._keyRing =
      options.keyRing ?? (configuredKeys.length === 0 ? undefined : createKeyRing(configuredKeys));
    this._baseUrl = options.baseUrl ?? 'https://api.openai.com/v1';
    this._defaultHeaders = options.defaultHeaders;
    this._model = options.model;
    this._stream = options.stream ?? true;
    // Normalize blank/whitespace reasoningKey to unset. ModelAliasSchema
    // accepts `z.string().optional()`, so `reasoning_key = ""` in config.toml
    // would otherwise disable the default field scan and route reads/writes
    // through an empty property name.
    const normalizedReasoningKey = options.reasoningKey?.trim();
    this._reasoningKey =
      normalizedReasoningKey !== undefined && normalizedReasoningKey.length > 0
        ? normalizedReasoningKey
        : undefined;
    this._reasoningEffort = undefined;
    this._forceThinking = options.forceThinking;
    this._generationKwargs = {};
    if (options.maxTokens !== undefined) {
      this._generationKwargs.max_tokens = options.maxTokens;
    }
    this._toolMessageConversion = options.toolMessageConversion ?? null;
    this._httpClient = options.httpClient;
    this._clientFactory = options.clientFactory;

    // Without a key the client is built all the same and sends none.
    this._client = this._buildClient(this._keyRing?.current() ?? this._apiKey);
  }

  get modelName(): string {
    return this._model;
  }

  get thinkingEffort(): ThinkingEffort | null {
    return reasoningEffortToThinkingEffort(this._reasoningEffort);
  }

  get modelParameters(): Record<string, unknown> {
    return {
      model: this._model,
      baseUrl: this._baseUrl,
      ...this._generationKwargs,
    };
  }

  getCapability(model?: string): ModelCapability {
    return getOpenAILegacyModelCapability(model ?? this._model);
  }

  async generate(
    systemPrompt: string | string[],
    tools: Tool[],
    history: Message[],
    options?: GenerateOptions,
  ): Promise<StreamedMessage> {
    const systemText =
      typeof systemPrompt === 'string' ? systemPrompt : systemPrompt.join('\n\n');
    const messages: OpenAIMessage[] = [];
    if (systemText) {
      messages.push({ role: 'system', content: systemText });
    }
    const normalizedHistory = normalizeToolCallIdsForProvider(history, takesNineLetters(this._baseUrl, this._model) ? NINE_LETTERS : OPENAI_CHAT_TOOL_CALL_ID_POLICY);
    // Only the service that signs is sent the word for a call it did not: others have no place for one.
    const signs = /googleapis\.com/i.test(this._baseUrl ?? '') && signsCalls(this._model);
    for (const msg of mediaAfterResults(normalizedHistory)) {
      const next = convertMessage(msg, this._reasoningKey, this._toolMessageConversion, signs);
      const last = messages.at(-1);
      if (last?.role === 'user' && next.role === 'user') last.content = joined(last.content, next.content);
      else messages.push(next);
    }

    const kwargs: Record<string, unknown> = {
      ...this._generationKwargs,
    };

    // Remove undefined values from kwargs
    for (const key of Object.keys(kwargs)) {
      if (kwargs[key] === undefined) {
        // eslint-disable-next-line @typescript-eslint/no-dynamic-delete
        delete kwargs[key];
      }
    }

    // Build the create params
    const createParams: Record<string, unknown> = {
      model: this._model,
      messages,
      stream: this._stream,
      ...kwargs,
      ...options?.body,
    };

    if (tools.length > 0) {
      createParams['tools'] = tools.map((t) => toolToOpenAI(t));
    }

    if (this._stream) {
      createParams['stream_options'] = { include_usage: true };
    }

    Object.assign(createParams, thinkingFields(thinkingSwitch(this._baseUrl, this._model), { effort: this._reasoningEffort, on: this._thinkingOn }));

    try {
      const client = this._createClient(options?.auth);
      const response = (await client.chat.completions.create(
        createParams as unknown as OpenAI.Chat.ChatCompletionCreateParamsNonStreaming,
        options?.signal ? { signal: options.signal } : undefined,
      )) as unknown as OpenAI.Chat.ChatCompletion | AsyncIterable<OpenAI.Chat.ChatCompletionChunk>;
      return new OpenAILegacyStreamedMessage(response, this._stream, this._reasoningKey);
    } catch (error: unknown) {
      throw convertOpenAIError(error);
    }
  }

  withThinking(effort: ThinkingEffort, ways?: ThinkingWays): OpenAILegacyChatProvider {
    if (ways !== undefined) {
      const clone = this._clone();
      const named = effort === 'off' ? (ways.efforts?.includes('none') === true ? 'none' : undefined) : ways.efforts?.includes(effort) === true ? effort : undefined;
      clone._reasoningEffort = named;
      // Said apart where the service has a word for it: some go on thinking, or not, whatever the effort.
      clone._thinkingOn = ways.toggle === true || ways.budget === true ? effort !== 'off' : undefined;
      return clone;
    }
    // Chat-completions endpoints disagree on the effort scale. The shared
    // `thinkingEffortToReasoningEffort` maps xhigh/max -> 'xhigh', which only
    // the responses-API wire accepts; chat-completions reasoners (e.g. GLM
    // series) reject 'xhigh' with HTTP 400 and use a low|medium|high|max
    // ladder instead, so map to the deepest chat-completions level here.
    // Always-thinking models additionally reject an explicit disable with
    // HTTP 400; when forceThinking is set, degrade "off" to the lowest
    // reasoning effort with thinking left enabled.
    let mapped = thinkingEffortToReasoningEffort(effort);
    if (mapped === 'xhigh') {
      mapped = 'max';
    }
    if (effort === 'off' && this._forceThinking === true) {
      const clone = this._clone();
      clone._reasoningEffort = 'low';
      return clone;
    }
    const clone = this._clone();
    clone._reasoningEffort = mapped;
    // Without a word for it, a model that thinks by itself would go on: `off` is said, and `on`.
    clone._thinkingOn = effort === 'off' ? false : effort === 'on' ? true : undefined;
    return clone;
  }

  /** OpenAI's own service gives an answer all the model has when nothing is said, and its thinking models refuse the older name. */
  withMaxCompletionTokens(most: number): OpenAILegacyChatProvider {
    return /^https:\/\/api\.openai\.com(?:\/|$)/i.test(this._baseUrl ?? '') ? this : this.withGenerationKwargs({ max_tokens: most });
  }

  withGenerationKwargs(kwargs: OpenAILegacyGenerationKwargs): OpenAILegacyChatProvider {
    const clone = this._clone();
    clone._generationKwargs = { ...clone._generationKwargs, ...kwargs };
    return clone;
  }

  private _clone(): OpenAILegacyChatProvider {
    const clone = Object.assign(
      Object.create(Object.getPrototypeOf(this) as object) as OpenAILegacyChatProvider,
      this,
    );
    clone._generationKwargs = { ...this._generationKwargs };
    return clone;
  }

  private _createClient(auth: ProviderRequestAuth | undefined): OpenAI {
    return resolveAuthBackedClient(
      { cachedClient: this._client, clientFactory: this._clientFactory },
      auth,
      (a) => this._buildClient(providerApiKey(a, this._currentApiKey()), a),
    );
  }

  /** Cached-client credential: the ring's current key, else the single key. */
  private _currentApiKey(): string | undefined {
    return this._keyRing?.current() ?? this._apiKey;
  }

  /**
   * Swap the cached client to the next usable pool key, cooling down the key
   * we leave. `false` — client and ring untouched — when there is nowhere to
   * move, or when a `clientFactory` owns credential resolution: request
   * dispatch always prefers the factory over the cached client, so a rebuilt
   * cache would never be read and the caller must fall back to quota backoff.
   */
  rotateApiKey(): boolean {
    if (this._clientFactory !== undefined) return false;
    const ring = this._keyRing;
    if (ring === undefined) return false;
    const previousKey = ring.current();
    if (previousKey === undefined || !ring.rotate()) return false;
    const nextKey = ring.current();
    if (nextKey === undefined || nextKey === previousKey) return false;
    ring.markCooldown(previousKey, API_KEY_COOLDOWN_MS);
    this._client = this._buildClient(nextKey);
    return true;
  }

  private _buildClient(apiKey: string | undefined, auth?: ProviderRequestAuth): OpenAI {
    const clientOpts: Record<string, unknown> = {
      ...configuredOpenAIClientOptions(
        apiKey,
        this._baseUrl,
        mergeRequestHeaders(this._defaultHeaders, auth?.headers),
      ),
      // Retry is owned by the engine's step-retry layer (abortable, observable,
      // single budget). The SDK's built-in retries sleep on a backoff that
      // never observes the request AbortSignal, so disable them.
      maxRetries: 0,
      ...(this._stream ? { fetch: streamFetch } : {}),
    };
    if (this._httpClient !== undefined) {
      clientOpts['httpClient'] = this._httpClient;
    }
    return keepConfiguredHeaders(
      new OpenAI(clientOpts as ConstructorParameters<typeof OpenAI>[0]),
      clientOpts['defaultHeaders'],
    );
  }
}
