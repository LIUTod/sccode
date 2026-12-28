/** What is written of a note and not saved: read back as written, and found again by the note it is of. */

import { beforeEach, expect, it, vi } from 'vitest';

import type { NotesView } from '@sccode/session/protocol';

const kept = new Map<string, string>();
vi.stubGlobal('localStorage', { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => void kept.set(key, value) });
const { keepNoteDraft, keyOfNote, noteDrafts, noteDraftsIn, stoodIn } = await import('./notedrafts.ts');
type NoteDraft = Parameters<typeof keepNoteDraft>[1] & {};

const draft = (line: string, was: string, more: Partial<NoteDraft> = {}): NoteDraft => ({ about: 'self', kind: 'decision', text: `${was} and more`, line, was, ...more });
const view = (self: readonly { line: string; text: string }[], person: readonly { line: string; text: string }[] = []): NotesView => ({ self: { path: 's', entries: self }, person: { path: 'p', entries: person }, project: { path: 'x', name: 'shop', entries: [] }, retired: { path: 'r', entries: [] } }) as unknown as NotesView;

beforeEach(() => (kept.clear(), noteDrafts.set({ of: {} })));

it('is written down until let go of, and what is no draft is passed over when it is read', () => {
  const one = draft('- a', 'a');
  keepNoteDraft('k', one);
  keepNoteDraft('', { about: 'project', project: '/w/shop', kind: 'fact', text: 'new' });
  expect(Object.keys(noteDraftsIn(kept.get('sccode.note-drafts')!))).toEqual(['k', '']);
  keepNoteDraft('', undefined);
  keepNoteDraft('k', undefined);
  expect(kept.get('sccode.note-drafts')).toBe('{}');
  expect([noteDraftsIn(null), noteDraftsIn('no json'), noteDraftsIn('[1]'), noteDraftsIn(JSON.stringify({ a: null, b: { text: 'x' }, c: { ...one, about: 'retired' }, d: { ...one, line: undefined }, e: one }))]).toEqual([{}, {}, {}, { e: one }]);
});

it('belongs to the note on its line, wherever that stands; then to one of the same words in its place; else to none', () => {
  const of = { k: draft('- a', 'a') };
  const stands = (notes: NotesView): unknown => stoodIn(of, notes, '/w/shop').map(({ about, entry }) => [about, entry?.line]);
  expect(stands(view([{ line: '- a', text: 'a' }]))).toEqual([['self', '- a']]);
  expect(stands(view([{ line: '- a, again', text: 'a' }], [{ line: '- a', text: 'a' }]))).toEqual([['person', '- a']]);
  expect(stands(view([{ line: '- a, again', text: 'a' }]))).toEqual([['self', '- a, again']]);
  expect(stands(view([], [{ line: '- a, again', text: 'a' }]))).toEqual([['self', undefined]]);
  // A new one, and one of another project, have nothing to do with these notes.
  expect(stoodIn({ '': { about: 'self', kind: 'fact', text: 'new' }, p: draft('- a', 'a', { about: 'project', project: '/w/other' }) }, view([]), '/w/shop')).toEqual([]);
  expect([keyOfNote('project', '/w/shop', '- a'), keyOfNote('project', '/w/other', '- a'), keyOfNote('self', '/w/shop', '- a')]).toEqual(['project\n/w/shop\n- a', 'project\n/w/other\n- a', 'self\n\n- a']);
});
