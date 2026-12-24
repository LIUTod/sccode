/** A call as the model writes it, and how long it thought. */

import { describe, expect, it } from 'vitest';

import { composing } from './composing.ts';
import type { StreamedMessagePart } from './wire/message.ts';

const header = (name: string, index?: number, args: string | null = null): StreamedMessagePart => ({ type: 'function', id: 'x', name, arguments: args, ...(index === undefined ? {} : { _streamIndex: index }) });
const more = (argumentsPart: string, index?: number): StreamedMessagePart => ({ type: 'tool_call_part', argumentsPart, ...(index === undefined ? {} : { index }) });

describe('a call being written', () => {
  it('its tool from the first piece, then its lines and the file it names', () => {
    const one = composing();
    expect(one.heard(header('write'), 0)).toEqual({ kind: 'writing', tool: 'write', lines: 1 });
    expect(one.heard(more('{"path":"src/a'), 1)).toEqual({ kind: 'writing', tool: 'write', lines: 1 });
    expect(one.heard(more('.ts","content":"one\\ntwo\\n'), 2)).toEqual({ kind: 'writing', tool: 'write', lines: 3, path: 'src/a.ts' });
    // An escape cut in two is one; a backslash before an n is no line.
    expect(one.heard(more('three\\'), 3)).toMatchObject({ lines: 3 });
    expect(one.heard(more('nfour \\\\n'), 4)).toMatchObject({ lines: 4, path: 'src/a.ts' });
  });

  it('several at a time: each piece goes to its own', () => {
    const one = composing();
    one.heard(header('write', 0), 0);
    one.heard(header('shell', 1), 0);
    expect(one.heard(more('{"command":"a\\nb', 1), 1)).toEqual({ kind: 'writing', tool: 'shell', lines: 2 });
    expect(one.heard(more('{"path":"b.md"', 0), 2)).toEqual({ kind: 'writing', tool: 'write', lines: 1, path: 'b.md' });
  });

  it('a name inside the content is not the file’s, and one that cannot be read is left out', () => {
    const one = composing();
    one.heard(header('write'), 0);
    expect(one.heard(more('{"content":"{\\n  \\"path\\": \\"/other\\"\\n}"'), 1)).toEqual({ kind: 'writing', tool: 'write', lines: 3 });
    // Backslashes that are no escape: the call is judged when it is whole, not here.
    const other = composing();
    other.heard(header('write'), 0);
    expect(other.heard(more('{"path":"C:\\Users\\me\\a.ts","content":"one'), 1)).toEqual({ kind: 'writing', tool: 'write', lines: 1 });
  });

  it('nothing is told of words, of thinking, or of a piece that belongs to no call', () => {
    const one = composing();
    expect(one.heard({ type: 'text', text: 'Hello' }, 0)).toBeUndefined();
    expect(one.heard({ type: 'think', think: 'Hm' }, 0)).toBeUndefined();
    expect(one.heard(more('{}', 7), 0)).toBeUndefined();
  });
});

describe('how long it thought', () => {
  it('until the first piece of anything else, each time it thinks again added', () => {
    const one = composing();
    expect(one.thought(0)).toBeUndefined();
    one.heard({ type: 'think', think: 'a' }, 100);
    one.heard({ type: 'think', think: 'b' }, 900);
    expect(one.thought(1000)).toBe(900);
    one.heard(header('write'), 1100);
    one.heard(more('{"content":"a long file'), 40_000);
    expect(one.thought(41_000)).toBe(1000);
    one.heard({ type: 'think', think: 'c' }, 41_000);
    one.heard({ type: 'text', text: 'Done.' }, 41_500);
    expect(one.thought(50_000)).toBe(1500);
  });

  it('did not think: nothing, not zero', () => {
    const one = composing();
    one.heard({ type: 'text', text: 'Done.' }, 10);
    expect(one.thought(20)).toBeUndefined();
  });
});
