import type { Notice } from '@sccode/session/protocol';
import { describe, expect, it } from 'vitest';

import { followed, type MemberRecord } from './followed.ts';
import type { Line } from './store.ts';

const said = (line: number, who: 'agent' | 'person'): Line => ({ kind: 'said', line, at: '2026-12-17T08:00:00Z', who, ...(who === 'agent' ? { parts: [{ type: 'text', text: 'x' }] } : { text: 'x' }) }) as unknown as Line;
const fact = (line: Line): Notice => ({ notice: 'fact', session: 'm', line });
const heard = (type: 'text' | 'thought', text: string): Notice => ({ notice: 'live', session: 'm', live: { kind: 'delta', part: { type, text } } }) as unknown as Notice;
const had: MemberRecord = { lines: [said(0, 'person')], running: true, words: '', thinking: false };

describe('a record followed beside the tabs', () => {
  it('takes each line once; with one missed it is to be fetched again', () => {
    expect(followed(had, fact(said(0, 'person')))).toBe(had);
    expect(followed(had, fact(said(1, 'person')))?.lines.map((line) => line.line)).toEqual([0, 1]);
    expect(followed(had, fact(said(2, 'person')))).toBeUndefined();
  });

  it('holds the words coming in until the answer they become is in the record', () => {
    const thinks = followed(had, heard('thought', 'hm'))!;
    expect([thinks.thinking, thinks.words]).toEqual([true, '']);
    expect(followed(thinks, heard('thought', 'hm'))).toBe(thinks);
    const speaks = followed(followed(thinks, heard('text', 'Two '))!, heard('text', 'files.'))!;
    expect([speaks.thinking, speaks.words]).toEqual([false, 'Two files.']);
    expect(followed(speaks, fact(said(1, 'person')))?.words).toBe('Two files.');
    expect(followed(speaks, fact(said(1, 'agent')))?.words).toBe('');
  });

  it('keeps why something is missing in it, until nothing is', () => {
    const missing = followed(had, { notice: 'unsaved', session: 'm', why: 'no space' })!;
    expect(missing.unsaved).toBe('no space');
    expect(followed(missing, { notice: 'unsaved', session: 'm' })?.unsaved).toBeUndefined();
  });

  it('with its turn over, nothing is coming in', () => {
    const over = followed({ ...had, words: 'Two' }, { notice: 'turn', session: 'm', running: false } as Notice)!;
    expect([over.running, over.words]).toEqual([false, '']);
  });
});
