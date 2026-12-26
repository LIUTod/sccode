/** Drafts that cannot be written down: said once, whichever they are, and once that all of them are again. */

import { afterEach, describe, expect, it, vi } from 'vitest';

import { onDraftsKept, writeDrafts } from './keeping.ts';

afterEach(() => vi.unstubAllGlobals());

describe('what cannot be written down', () => {
  it('is said once for all kinds of drafts, and is over when the last of them is written', () => {
    const full = new Set(['words', 'tasks']);
    const kept = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      setItem: (key: string, value: string) => {
        if (full.has(key)) throw new Error(`${key} exceeded the quota.`);
        kept.set(key, value);
      },
    });
    const told: (string | undefined)[] = [];
    onDraftsKept((why) => void told.push(why));
    writeDrafts('words', 'a');
    writeDrafts('tasks', 'b');
    writeDrafts('words', 'ab');
    expect(told).toEqual(['words exceeded the quota.']);
    full.delete('words');
    writeDrafts('words', 'abc');
    expect(told).toHaveLength(1);
    full.delete('tasks');
    writeDrafts('tasks', 'bc');
    expect(told).toEqual(['words exceeded the quota.', undefined]);
    expect([...kept]).toEqual([['words', '"abc"'], ['tasks', '"bc"']]);
  });
});
