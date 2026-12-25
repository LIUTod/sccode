import type { StreamedMessagePart, ToolCall } from '#/message';

export interface ChatCompletionStreamToolFunctionDelta {
  readonly name?: string;
  readonly arguments?: string;
}

export interface ChatCompletionStreamToolCallDelta {
  readonly index?: number | string;
  readonly id?: string;
  readonly function?: ChatCompletionStreamToolFunctionDelta | null;
}

/** The signature a service put on a call, in a place of its own beside the function; the call goes back with it. */
export function signatureOf(toolCall: object): string | undefined {
  const signature = (toolCall as { extra_content?: { google?: { thought_signature?: unknown } | null } | null }).extra_content?.google?.thought_signature;
  return typeof signature === 'string' && signature !== '' ? signature : undefined;
}

export interface BufferedChatCompletionToolCall {
  id?: string;
  arguments: string;
  emitted: boolean;
}

/**
 * Convert an OpenAI Chat Completions-style streamed tool-call delta into the
 * normalized wire-layer stream part protocol.
 *
 * OpenAI-compatible providers may emit argument chunks before the function name
 * for a stream index. Buffer those early argument chunks until the first named
 * header arrives, then emit subsequent chunks as indexed `tool_call_part`s so
 * the shared generate loop can route interleaved parallel calls.
 */
export function convertChatCompletionStreamToolCall(
  toolCall: ChatCompletionStreamToolCallDelta,
  bufferedByIndex: Map<number | string, BufferedChatCompletionToolCall>,
): StreamedMessagePart[] {
  if (toolCall.function === undefined || toolCall.function === null) {
    return [];
  }

  const streamIndex = toolCall.index;
  const functionName = toolCall.function.name;
  const functionArguments = toolCall.function.arguments;
  const hasConcreteName = typeof functionName === 'string' && functionName.length > 0;
  const hasArguments = typeof functionArguments === 'string' && functionArguments.length > 0;

  if (streamIndex === undefined) {
    if (hasConcreteName) {
      return [
        {
          type: 'function',
          id: toolCall.id ?? crypto.randomUUID(),
          name: functionName,
          arguments: functionArguments ?? null,
        } satisfies ToolCall,
      ];
    }

    if (hasArguments) {
      return [
        { type: 'tool_call_part', argumentsPart: functionArguments } satisfies StreamedMessagePart,
      ];
    }

    return [];
  }

  const known = bufferedByIndex.get(streamIndex);
  // Some services give every call of an answer the same index: a name with an id that is not the one before begins
  // another call. (An id alone does not: others send a new one with every piece.)
  const another = known?.emitted === true && known.id !== undefined && hasConcreteName && toolCall.id !== undefined && toolCall.id !== '' && toolCall.id !== known.id;
  const buffered: BufferedChatCompletionToolCall = known === undefined || another ? { arguments: '', emitted: false } : known;
  if (toolCall.id !== undefined) {
    buffered.id = toolCall.id;
  }

  if (!buffered.emitted) {
    if (!hasConcreteName) {
      if (hasArguments) {
        buffered.arguments += functionArguments;
      }
      bufferedByIndex.set(streamIndex, buffered);
      return [];
    }

    buffered.emitted = true;
    const initialArguments =
      buffered.arguments.length > 0
        ? buffered.arguments + (functionArguments ?? '')
        : (functionArguments ?? null);
    buffered.arguments = '';
    bufferedByIndex.set(streamIndex, buffered);

    const toolCallHeader: ToolCall = {
      type: 'function',
      id: buffered.id ?? toolCall.id ?? crypto.randomUUID(),
      name: functionName,
      arguments: initialArguments,
      _streamIndex: streamIndex,
    };
    return [toolCallHeader];
  }

  if (!hasArguments) {
    return [];
  }

  const part: StreamedMessagePart & { index: number | string } = {
    type: 'tool_call_part',
    argumentsPart: functionArguments,
    index: streamIndex,
  };
  return [part];
}
