/** The memory's ruler: how often the person has to say the same correction again, and which turns were corrected. */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterAll, describe, expect, it } from 'vitest';

import { correctedTurns, notesIn, readNotes, repeatedCorrections } from './memory.ts';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const NOTES = [
  '- 2026-12-16 · correction · Commit messages in English, without a sign-off line. · said "commit messages in English please" · from s1#3',
  '- 2026-12-16 · environment · Uses pnpm 11. · from s1#4 · files: package.json@1a2b3c4d',
  'A line the person wrote by hand.',
  '- 2026-12-18 · correction · Commit messages in English, without a sign-off line. · said "I said English for commits, no sign-off" · from s2#7',
  '- 2026-12-19 · correction · 提交說明用英文，不加署名。 · said "提交說明用英文，別加署名" · from s3#2',
  '- 2026-12-20 · correction · 提交說明一律英文，不加署名。 · said "說了提交說明英文" · from s3#9 · again s3#2',
  '- 2026-12-20 · correction · Run the tests before saying it is done. · said "run the tests before you say done" · from s3#11',
].join('\n');

describe('the memory\'s ruler', () => {
  it('reads the notes\' lines, leaving the person\'s own lines alone', () => {
    const notes = readNotes(NOTES);
    expect(notes).toHaveLength(6);
    expect(notes[0]).toEqual({ date: '2026-12-16', kind: 'correction', text: 'Commit messages in English, without a sign-off line.', quote: 'commit messages in English please', session: 's1', turn: 3 });
    expect(notes[1]).toMatchObject({ kind: 'environment', session: 's1', turn: 4 });
  });

  it('a correction said again: a later one that says so, or is word for word an earlier one; the share of them', () => {
    const found = repeatedCorrections(readNotes(NOTES));
    expect(found.total).toBe(5);
    expect(found.repeated.map((pair) => [pair.earlier.turn, pair.later.turn])).toEqual([[3, 7], [2, 9]]);
    expect(found.share).toBeCloseTo(2 / 5);
  });

  it('one that takes an earlier one back is not that one said again, however many words they share', () => {
    const notes = readNotes(
      [
        '- 2026-12-16 · correction · Run the tests before saying it is done. · said "run the tests first" · from s1#3',
        '- 2026-12-18 · correction · Do not run the tests before saying it is done. · said "leave the tests to CI" · from s2#1',
        '- 2026-12-16 · correction · 改文件前先列出要改的文件。 · said "先列出要改的文件" · from s1#5',
        '- 2026-12-18 · correction · 改文件前不用先列出要改的文件。 · said "不用先列了" · from s2#2',
      ].join('\n'),
    );
    expect(repeatedCorrections(notes).repeated).toEqual([]);
  });

  it('one noted as said again is the same, in whatever words it was noted', () => {
    const notes = readNotes(
      [
        '- 2026-12-16 · correction · Say what will be changed before changing it. · said "tell me first" · from s1#3',
        '- 2026-12-16 · correction · No tables in answers. · said "no tables please" · from s1#5',
        '- 2026-12-18 · correction · Wait for a yes before any file is touched. · said "again you did not ask" · from s2#7 · again s1#3',
        '- 2026-12-19 · correction · Never push on a Friday. · said "not on a Friday" · from s4#1 · again gone#9',
      ].join('\n'),
    );
    expect(repeatedCorrections(notes).repeated.map((pair) => [pair.earlier.turn, pair.later.turn])).toEqual([[3, 7]]);
  });

  it('the turns of a session a correction was said in; the notes in every file of the home\'s notes', () => {
    expect([...correctedTurns(readNotes(NOTES), 's3')]).toEqual([2, 9, 11]);
    const dir = mkdtempSync(join(tmpdir(), 'sccode-notes-'));
    made.push(dir);
    mkdirSync(join(dir, 'projects'));
    writeFileSync(join(dir, 'person.md'), NOTES.split('\n').slice(0, 3).join('\n'));
    writeFileSync(join(dir, 'projects', 'shop-1a2b3c4d.md'), NOTES.split('\n').slice(3).join('\n'));
    expect(notesIn(dir)).toHaveLength(6);
    expect(notesIn(join(dir, 'none'))).toEqual([]);
  });
});
