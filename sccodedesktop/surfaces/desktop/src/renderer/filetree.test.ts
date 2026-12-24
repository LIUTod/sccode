/** Changed files as a tree: folders first, a chain of folders with nothing else in them on one line, folded ones closed. */

import { expect, it } from 'vitest';

import { treeRows } from './filetree.ts';

const rows = (paths: readonly string[], closed: readonly string[] = []): string[] => treeRows(paths, (path) => path, new Set(closed)).map((row) => `${'  '.repeat(row.depth)}${row.kind === 'folder' ? `${row.name}/${row.open ? '' : ` (${String(row.files)})`}` : row.name}`);

it('folders first, by name; a chain with one folder in each is one row', () => {
  expect(rows(['.env', 'src/auth/session.ts', 'src/auth/refresh.ts', 'src/http/deep/er/x.ts', 'src/b10.ts', 'src/b9.ts', 'docs/a b.md'])).toEqual(['docs/', '  a b.md', 'src/', '  auth/', '    refresh.ts', '    session.ts', '  http/deep/er/', '    x.ts', '  b9.ts', '  b10.ts', '.env']);
});

it('a folder closed says how many are in it', () => {
  expect(rows(['src/auth/a.ts', 'src/auth/b/c.ts', 'src/d.ts'], ['src/auth'])).toEqual(['src/', '  auth/ (2)', '  d.ts']);
  expect(rows(['a/b/c.ts'], ['a/b'])).toEqual(['a/b/ (1)']);
});

it('the work grows with the files, not with files times folders: each path is read once', () => {
  const paths = Array.from({ length: 2000 }, (_, i) => `src/m${String(i % 40)}/n${String(i % 7)}/f${String(i)}.ts`);
  let read = 0;
  const laid = treeRows(paths, (path) => ((read += 1), path), new Set());
  expect(laid.filter((row) => row.kind === 'file')).toHaveLength(2000);
  expect(laid.filter((row) => row.kind === 'folder')).toHaveLength(1 + 40 + 280);
  expect(read).toBe(2000);
});
