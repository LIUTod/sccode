/** The list of what was allowed for a session: one taken back keeps its place, one given meanwhile comes after. */

import { describe, expect, it, vi } from 'vitest';

vi.mock('./store.ts', () => ({ actions: {}, useStore: () => undefined }));
vi.mock('./client.ts', () => ({ failure: () => undefined }));

const { folderWords, rowsAfter, together } = await import('./sessionrules.tsx');

const run = (command: string) => ({ allow: 'run', command }) as const;
const words = (rows: ReturnType<typeof rowsAfter>): string => rows.map((row) => `${row.session}:${row.rule.command ?? ''}${row.on ? '' : ' off'}`).join(', ');

describe('a folder', () => {
  it('is said from its project on, or by its end', () => {
    expect(folderWords('/Users/a/work/site/src/api', '/Users/a/work/site')).toBe('site/src/api');
    expect(folderWords('/Users/a/work/site', '/Users/a/work/site')).toBe('site');
    expect(folderWords('/private/var/site/src', '/var/site')).toBe('site/src');
    expect(folderWords('C:\\work\\site\\src', 'C:\\work\\site')).toBe('site/src');
    expect(folderWords('/etc/app', '/var/site')).toBe('/etc/app');
    expect(folderWords('/Users/a/other/deep/down/here', '/var/site')).toBe('…/deep/down/here');
    expect(folderWords('/tmp/x', undefined)).toBe('/tmp/x');
  });
});

describe('the rows', () => {
  const first = rowsAfter([], [{ session: 'a', rules: [run('npm'), run('git')] }, { session: 'b', rules: [run('ls')] }]);

  it('one taken back stays where it was, the other sessions as they are', () => {
    const after = rowsAfter(first, [{ session: 'a', rules: [run('git')] }], 'a');
    expect(words(after)).toBe('a:npm off, a:git, b:ls');
    expect(words(rowsAfter(after, [{ session: 'a', rules: [run('git'), run('npm')] }], 'a'))).toBe('a:npm, a:git, b:ls');
  });

  it('the last of a session taken back: the answer names no session', () => {
    expect(words(rowsAfter(first, [], 'b'))).toBe('a:npm, a:git, b:ls off');
  });

  it('one given meanwhile comes after', () => {
    expect(words(rowsAfter(first, [{ session: 'a', rules: [run('npm'), run('git'), run('make')] }, { session: 'b', rules: [run('ls')] }]))).toBe('a:npm, a:git, b:ls, a:make');
  });

  it('the same rule in several sessions is one row, whenever each was given; another folder or way is another', () => {
    const rows = rowsAfter([], [{ session: 'a', rules: [{ ...run('ls'), at: '2026-12-24T01:00:00Z' }, run('git')] }, { session: 'b', rules: [{ ...run('ls'), at: '2026-12-24T02:00:00Z' }] }]);
    expect(together(rows).map((its) => words(its))).toEqual(['a:ls, b:ls', 'a:git']);
  });
});
