/** A note is written as one line, and read back as it was. */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { NOTE_KINDS, readNote, writeNote } from './notes.ts';

describe('a note as one line', () => {
  it('each part in its place, as the format shows it', () => {
    expect(writeNote({ date: '2026-12-16', kind: 'correction', text: '提交說明用英文，不加署名。', quote: '提交說明用英文，別加署名', session: '20261216T073012Z-7f3a', turn: 3 })).toBe('- 2026-12-16 · correction · 提交說明用英文，不加署名。 · said "提交說明用英文，別加署名" · from 20261216T073012Z-7f3a#3');
    expect(writeNote({ date: '2026-12-16', kind: 'environment', text: '用 pnpm 11。', session: 's', turn: 4, files: [{ path: 'package.json', hash: '1a2b3c4d' }], by: 'review' })).toBe('- 2026-12-16 · environment · 用 pnpm 11。 · from s#4 · files: package.json@1a2b3c4d · by review');
    expect(writeNote({ date: '2026-12-16', kind: 'fact', text: 'Works from Berlin', by: 'person' })).toBe('- 2026-12-16 · fact · Works from Berlin · by the person');
    expect(writeNote({ date: '2026-12-18', kind: 'correction', text: 'x', quote: 'say it in English', session: 's2', turn: 7, again: { session: 's', turn: 3 }, by: 'review' })).toBe('- 2026-12-18 · correction · x · said "say it in English" · from s2#7 · again s#3 · by review');
  });

  it('a line in another shape is not a note', () => {
    for (const line of ['', 'Prefers tabs', '- Prefers tabs', '- 2026-12-16 Prefers tabs', '# 2026-12-16 · fact · x']) expect(readNote(line), line).toBeUndefined();
  });

  it('a name with a comma or an at sign in it', () => {
    const files = [{ path: 'a, b@c.md', hash: '00000001' }, { path: 'src/路徑 名.ts', hash: 'abcdef12' }];
    expect(readNote(writeNote({ date: '2026-12-16', kind: 'environment', text: 'x', session: 's', turn: 1, files }))?.files).toEqual(files);
  });

  const words = fc.string({ minLength: 1, maxLength: 60, unit: 'grapheme' }).map((text) => text.replace(/[\s·]+/gu, ' ').trim()).filter((text) => text !== '' && !text.endsWith('"'));
  const note = fc.record(
    { date: fc.constant('2026-12-16'), kind: fc.constantFrom(...NOTE_KINDS), text: words, quote: words, replaced: fc.record({ date: fc.constant('2026-12-18'), by: words }), deleted: fc.constant('2026-12-17'), by: fc.constantFrom('person' as const, 'review' as const) },
    { requiredKeys: ['date', 'kind', 'text'] },
  );
  it('read back as it was written', () => {
    fc.assert(fc.property(note, (one) => void expect(readNote(writeNote(one))).toEqual(one)));
  });
});
