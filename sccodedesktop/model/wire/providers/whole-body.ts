/**
 * A service asked for a stream may answer with one JSON body and status 200: an error, as a rule. The libraries look
 * for events in it, find none, and the words in it are lost. Here such a body is read before they see it and thrown.
 */

import { zstdCompressSync } from 'node:zlib';

import { APIContextOverflowError, beneath, ChatProviderError, isContextOverflowMessage, normalizeAPIStatusError } from '#/errors';

/** What a service said where a stream was asked for. The libraries pass it on, or carry it as the cause of an error of theirs; its own message has none of the words, which they would read for a kind of failure. */
class WholeBody extends Error {
  readonly error: Record<string, unknown> & { readonly message: string };

  constructor(error: Record<string, unknown> & { readonly message: string }) {
    super('A whole body where a stream was asked for.');
    this.error = error;
  }
}

const record = (value: unknown): Record<string, unknown> | undefined => (typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined);
/** What the answers of the four protocols have, each its own. */
const ANSWERS = ['choices', 'output', 'content', 'candidates'] as const;

/** The answer to a question asked as a stream; throws when it is an error in one body. A stream under the wrong name is left as it is. */
export async function streamOnly(answer: Response): Promise<Response> {
  if (!answer.ok || !/json/i.test(answer.headers.get('content-type') ?? '')) return answer;
  const reader = answer.clone().body?.pipeThrough(new TextDecoderStream()).getReader();
  if (reader === undefined) return answer;
  let text = '';
  for (let next = await reader.read(); !next.done; next = await reader.read()) {
    text = (text + next.value).trimStart();
    if (text !== '' && !text.startsWith('{')) {
      void reader.cancel().catch(() => {});
      return answer;
    }
  }
  let body: Record<string, unknown> | undefined;
  try {
    body = record(JSON.parse(text));
  } catch {
    // Not one body.
  }
  if (body === undefined) return answer;
  const said = body['error'] ?? undefined;
  if (said === undefined && ANSWERS.some((name) => (body[name] ?? undefined) !== undefined)) return answer;
  const error = record(said) ?? (typeof said === 'string' ? { message: said } : body);
  const words = [error['message'], error['msg']].find((one) => typeof one === 'string' && one !== '') as string | undefined;
  throw new WholeBody({ ...error, message: words ?? JSON.stringify(error) });
}

/** `fetch` for a library that is asked for streams alone. */
export const streamFetch: typeof fetch = async (...asked) => streamOnly(await fetch(...asked));

/** A body over this, in bytes, is sent packed, where its service wants it so: it turns larger ones away as they are. */
const PACKED_FROM = 512 * 1024;
/** `streamFetch` for a service that takes long questions only packed (`zstd`). */
export const packedFetch: typeof fetch = (to, init) => {
  if (typeof init?.body !== 'string' || Buffer.byteLength(init.body) < PACKED_FROM) return streamFetch(to, init);
  const headers = new Headers(init.headers);
  headers.set('content-encoding', 'zstd');
  headers.delete('content-length');
  return streamFetch(to, { ...init, headers, body: new Uint8Array(zstdCompressSync(init.body)) });
};

/** The error a library met, when it is one of these: with the status the body names, or none. */
export function wholeBodyIn(met: unknown): ChatProviderError | undefined {
  const whole = [met, (met as { cause?: unknown } | null | undefined)?.cause].find((one) => one instanceof WholeBody);
  if (whole === undefined) return undefined;
  const { message, code } = whole.error;
  const status = typeof code === 'number' && code >= 400 && code < 600 ? code : undefined;
  return beneath(status !== undefined ? normalizeAPIStatusError(status, message) : isContextOverflowMessage(message) ? new APIContextOverflowError(400, message) : new ChatProviderError(message), whole);
}
