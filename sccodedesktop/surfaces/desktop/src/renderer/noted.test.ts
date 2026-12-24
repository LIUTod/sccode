/** What was kept by itself, told once: from when it is asked for, to which session it is told, and until when it stands. */

import { describe, expect, it } from 'vitest';

import type { NotedReview } from '@sccode/session/protocol';

import { notesOf, sinceOf, stands, taken, type Told } from './noted.ts';

const review = (at: string, ...lines: string[]): NotedReview => ({ at, session: `s-${at}`, title: 'Exports', notes: lines.map((line) => ({ about: 'self', line, kind: 'fact', text: line })) });
const nothing: Told = { fresh: [], shown: {} };

describe('notes kept by itself', () => {
  it('asked for from the last one told, a week back at most, a week back when none ever was', () => {
    const now = new Date('2026-12-23T10:00:00.000Z');
    expect(sinceOf(null, now)).toBe('2026-12-16T10:00:00.000Z');
    expect(sinceOf('2026-12-01T00:00:00.000Z', now)).toBe('2026-12-16T10:00:00.000Z');
    expect(sinceOf('2026-12-22T00:00:00.000Z', now)).toBe('2026-12-22T00:00:00.000Z');
    // Not a moment: as if none was.
    expect(sinceOf('yesterday', now)).toBe('2026-12-16T10:00:00.000Z');
  });

  it('told in the first session opened after, and in no other', () => {
    const fresh = [review('2026-12-22T01', 'a', 'b'), review('2026-12-22T02', 'c')];
    const first = taken({ fresh, shown: {} }, 'one', 3)!;
    expect(first.told).toBe('2026-12-22T02');
    expect(first.now.fresh).toEqual([]);
    expect(notesOf(first.now.shown['one']!.reviews).map((note) => note.line)).toEqual(['a', 'b', 'c']);
    expect(notesOf(first.now.shown['one']!.reviews)[0]).toMatchObject({ session: 's-2026-12-22T01', title: 'Exports' });
    expect(taken(first.now, 'two', 0)).toBeUndefined();
    expect(taken(nothing, 'one', 0)).toBeUndefined();
  });

  it('back in that session after more were kept, those are told with the ones still standing there', () => {
    const { now } = taken({ fresh: [review('2026-12-22T01', 'a')], shown: {} }, 'one', 3)!;
    const more = [review('2026-12-22T05', 'b')];
    expect(notesOf(taken({ ...now, fresh: more }, 'one', 3)!.now.shown['one']!.reviews).map((note) => note.line)).toEqual(['a', 'b']);
    // It went on since: what was told then is over.
    expect(notesOf(taken({ ...now, fresh: more }, 'one', 4)!.now.shown['one']!.reviews).map((note) => note.line)).toEqual(['b']);
  });

  it('stands until the session goes on', () => {
    const { now } = taken({ fresh: [review('2026-12-22T01', 'a')], shown: {} }, 'one', 3)!;
    expect(stands(now.shown['one'], 3)).toBe(true);
    expect(stands(now.shown['one'], 4)).toBe(false);
    expect(stands(undefined, 3)).toBe(false);
  });
});
