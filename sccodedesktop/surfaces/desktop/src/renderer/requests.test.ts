/** What of a request to merge is new to the person, while all of it is open and once it is closed. */

import { describe, expect, it } from 'vitest';

import type { RequestNow } from '@sccode/session/requests/changes';

import { eachAlone, kept } from './storekit.ts';

eachAlone();

const URL = 'https://github.example.com/team/example/pull/12';
const request = (...comments: readonly string[]): RequestNow => ({
  number: 12,
  url: URL,
  title: 'Retry',
  state: 'open',
  commit: 'c0ffee1',
  at: '2026-01-01T00:00:00Z',
  talks: comments.map((id) => ({ said: [{ id, by: 'zhou', at: '2026-01-01T00:00:00Z', words: 'Why?' }] })),
});
const seen = (): readonly string[] => (JSON.parse(kept.get('sccode.requests') ?? '{}') as Record<string, { readonly comments: readonly string[] }>)[URL]?.comments ?? [];

describe('all of a request, opened', () => {
  it('what was new stays new while it is open, however often it is laid out anew; closed, it is seen', async () => {
    const { closeAll, newInAll, showAll } = await import('./requests.ts');
    showAll(request('a', 'b'));
    expect(newInAll(request('a', 'b'))).toEqual(['a', 'b']);
    // From the small window to the whole page: taken away and made again.
    showAll(request('a', 'b'));
    expect(newInAll(request('a', 'b'))).toEqual(['a', 'b']);
    expect(seen()).toEqual([]);
    closeAll();
    expect(seen()).toEqual(['a', 'b']);
    showAll(request('a', 'b', 'c'));
    expect(newInAll(request('a', 'b', 'c'))).toEqual(['c']);
  });

  it('one that came while it was open is new too, and seen with the others', async () => {
    const { closeAll, newInAll, showAll } = await import('./requests.ts');
    showAll(request('a'));
    showAll(request('a', 'b'));
    expect(newInAll(request('a', 'b'))).toEqual(['a', 'b']);
    closeAll();
    expect(seen()).toEqual(['a', 'b']);
    closeAll();
    expect(seen()).toEqual(['a', 'b']);
  });

  it('words handed to the conversation are seen, and stay marked where they are being read', async () => {
    const { newInAll, see, showAll } = await import('./requests.ts');
    showAll(request('a', 'b'));
    see(request('a', 'b'), ['a']);
    expect(seen()).toEqual(['a']);
    expect(newInAll(request('a', 'b'))).toEqual(['a', 'b']);
  });
});
