/** A commit's message, or a request to merge, drafted by a model from the changes. */

import { describe, expect, it } from 'vitest';

import type { Answer, Model, Request } from '@sccode/kernel';

import { draftMessage, messageIn } from './draftmessage.ts';

const answering = (text: string, seen?: Request[]): Model => ({ ask: async (request): Promise<Answer> => (seen?.push(request), { said: [{ type: 'think', text: 'hm' }, { type: 'text', text }], calls: [], cost: { in: 60, out: 8 }, finish: 'end' }) });
const about = { of: 'commit' as const, changes: 'diff --git a/a b/a\n+withTimeout', earlier: ['fix: retry once', 'feat: 超时可配置'], language: 'zh' as const };
const never = new AbortController().signal;

describe('the message in an answer', () => {
  it('as it is: a first line, and what follows after one empty line; what was put around it is taken off', () => {
    expect(messageIn('fix: time out\n\nThe upstream may never answer.\n')).toBe('fix: time out\n\nThe upstream may never answer.');
    expect(messageIn('```\nfix: time out\n```')).toBe('fix: time out');
    expect(messageIn('```text\nfix: time out\nBecause.\n\n\n\nMore.\n```\n')).toBe('fix: time out\n\nBecause.\n\nMore.');
    expect(messageIn('Commit message: "fix: time out"')).toBe('fix: time out');
    expect(messageIn('提交说明：\n修复超时')).toBe('修复超时');
    expect(messageIn(' \n ')).toBeUndefined();
  });
});

describe('asking for one', () => {
  it('one question without tools: the changes, and the repository\'s own messages to be like', async () => {
    const seen: Request[] = [];
    expect(await draftMessage(answering('fix: 刷新加超时', seen), about, never)).toEqual({ text: 'fix: 刷新加超时', cost: { in: 60, out: 8 } });
    expect(seen).toHaveLength(1);
    expect(seen[0]!.tools).toEqual([]);
    const said = JSON.stringify(seen[0]!.messages);
    for (const given of ['withTimeout', 'fix: retry once', '超时可配置']) expect(said).toContain(given);
    // Only where there is nothing to be like does the person's language have to be said.
    expect(seen[0]!.system + said).not.toContain('Simplified Chinese');
    await draftMessage(answering('x', seen), { ...about, earlier: [] }, never);
    expect(seen[1]!.system + JSON.stringify(seen[1]!.messages)).toContain('Simplified Chinese');
  });

  it('a model that does not answer, or answers nothing: why, and what it cost', async () => {
    expect(await draftMessage({ ask: async () => ({ failure: 'other', message: 'no credit', cost: { in: 3 } }) }, about, never)).toEqual({ failed: 'no credit', cost: { in: 3 } });
    expect(await draftMessage(answering(' '), about, never)).toEqual({ failed: 'the model gave no message', cost: { in: 60, out: 8 } });
    expect(await draftMessage({ ask: async () => Promise.reject(new Error('gone')) }, about, never)).toEqual({ failed: 'gone', cost: {} });
  });
});
