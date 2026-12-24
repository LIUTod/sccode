import { describe, expect, it } from 'vitest';

import type { FileChange } from '@sccode/session/requests/changes';

import { above, entriesIn, marksOf, rowsOf, sameEntries } from './projecttree.ts';

const change = (path: string, before: string | undefined, after: string | undefined): FileChange => ({ path, ...(before === undefined ? {} : { before }), ...(after === undefined ? {} : { after }) }) as FileChange;
const marks = marksOf([change('/p/src/auth/session.ts', 'files/a', 'files/b'), change('/p/src/http/timeout.ts', undefined, 'files/c'), change('/p/test/old.ts', 'files/d', undefined)], (path) => path.replace('/p/', ''));
const tree: Readonly<Record<string, readonly { name: string; folder: boolean }[]>> = {
  '': [{ name: 'src', folder: true }, { name: 'test', folder: true }, { name: 'package.json', folder: false }],
  src: [{ name: 'auth', folder: true }, { name: 'http', folder: true }],
  'src/auth': [{ name: 'session.ts', folder: false }, { name: 'token.ts', folder: false }],
  test: [],
};

describe('the tree of a project', () => {
  it('knows the folders above a file', () => {
    expect(above('src/auth/session.ts')).toEqual(['src', 'src/auth']);
    expect(above('package.json')).toEqual([]);
  });

  it('knows what is in a folder from the names it is sent', () => {
    expect(entriesIn('src/\0路径 有空格/\0a.ts')).toEqual([{ name: 'src', folder: true }, { name: '路径 有空格', folder: true }, { name: 'a.ts', folder: false }]);
    expect(entriesIn('')).toEqual([]);
  });

  it('a folder read again is the same while the same names are in it, in the same order', () => {
    const [was, again] = [[{ name: 'src', folder: true }, { name: 'a', folder: false }], [{ name: 'src', folder: true }, { name: 'a', folder: false }]];
    expect(sameEntries(was, again)).toBe(true);
    expect([sameEntries(was, again.slice(1)), sameEntries(was, [again[0]!, { name: 'a', folder: true }]), sameEntries(was, null), sameEntries(undefined, null), sameEntries(null, null)]).toEqual([false, false, false, false, true]);
  });

  it('marks what the session changed, and closed folders that hold it', () => {
    const rows = rowsOf((folder) => tree[folder], new Set(['src', 'src/auth']), marks);
    expect(rows.map((row) => [row.path, row.depth, row.kind === 'none' ? undefined : row.mark])).toEqual([
      ['src', 0, undefined],
      ['src/auth', 1, undefined],
      ['src/auth/session.ts', 2, 'changed'],
      ['src/auth/token.ts', 2, undefined],
      ['src/http', 1, 'in'],
      ['test', 0, 'in'],
      ['package.json', 0, undefined],
    ]);
    expect(marks.get('src/http/timeout.ts')).toBe('new');
    expect(marks.has('test/old.ts')).toBe(false);
  });

  it('says so in an open folder with nothing in it, and in one that cannot be read; one not read yet says nothing', () => {
    const rows = rowsOf((folder) => (folder === 'src' ? null : folder === '' ? tree[''] : tree[folder]), new Set(['src', 'test', 'gone']), new Map());
    expect(rows.filter((row) => row.kind === 'none')).toEqual([{ kind: 'none', path: 'src', depth: 1, unread: true }, { kind: 'none', path: 'test', depth: 1, unread: false }]);
    expect(rowsOf(() => undefined, new Set(), new Map())).toEqual([]);
  });
});
