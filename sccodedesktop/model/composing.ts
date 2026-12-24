/**
 * What of an answer is neither its words nor its thinking, for people watching: the call the model is writing (its
 * tool, how many lines so far, the file it names), told as it comes, so a long file being written is not taken for a
 * service that fell silent; and how long the model thought. One for each attempt at an answer.
 */

import type { ModelLive } from '@sccode/kernel';

import type { StreamedMessagePart } from './wire/message.ts';

type Writing = Extract<ModelLive, { kind: 'writing' }>;

/** A call's arguments are read for the file they name this far in: a name after the content comes with the call itself. */
const HEAD = 600;
const PATH = /"path"\s*:\s*("(?:[^"\\]|\\.)*")/;

interface Call {
  readonly tool: string;
  head: string;
  lines: number;
  path: string | undefined;
  /** What came last was the backslash of an escape. */
  escape: boolean;
}

/** Reads on: the arguments are JSON, where the end of a line of what is written is `\n`. */
function read(call: Call, text: string): void {
  for (const one of text) {
    if (call.escape) {
      if (one === 'n') call.lines += 1;
      call.escape = false;
    } else if (one === '\\') call.escape = true;
  }
  if (call.path !== undefined || call.head.length >= HEAD) return;
  call.head += text.slice(0, HEAD - call.head.length);
  const found = PATH.exec(call.head)?.[1];
  if (found === undefined) return;
  try {
    call.path = JSON.parse(found) as string;
  } catch {
    // Not a string of JSON (a path with bare backslashes): told without its file; what the call is worth is seen when it is whole.
    call.head = ' '.repeat(HEAD);
  }
}

export interface Composing {
  /** The next piece of the answer: what to tell of it, when it is of a call. */
  heard(part: StreamedMessagePart, at: number): Writing | undefined;
  /** How long it has thought, in ms, up to `at`; undefined: it did not. */
  thought(at: number): number | undefined;
}

export function composing(): Composing {
  const calls = new Map<number | string, Call>();
  let last: Call | undefined;
  let thought: number | undefined;
  let since: number | undefined;
  return {
    heard(part, at) {
      if (part.type === 'think') {
        since ??= at;
        return undefined;
      }
      if (since !== undefined) {
        thought = (thought ?? 0) + at - since;
        since = undefined;
      }
      if (part.type === 'function') {
        last = { tool: part.name, head: '', lines: 1, path: undefined, escape: false };
        if (part._streamIndex !== undefined) calls.set(part._streamIndex, last);
        read(last, part.arguments ?? '');
      } else if (part.type === 'tool_call_part') {
        const its = part.index === undefined ? last : calls.get(part.index);
        if (its === undefined) return undefined;
        last = its;
        read(its, part.argumentsPart ?? '');
      } else return undefined;
      return { kind: 'writing', tool: last.tool, lines: last.lines, ...(last.path === undefined ? {} : { path: last.path }) };
    },
    thought: (at) => (since === undefined ? thought : (thought ?? 0) + at - since),
  };
}
