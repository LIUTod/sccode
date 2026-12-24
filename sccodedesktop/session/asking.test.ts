/** What a face is told of an action the person is asked about (`asking.ts`). */

import { describe, expect, it } from 'vitest';

import { askedAbout, changeOf, CHANGE_LINES } from './asking.ts';

const file = (n: number, change?: readonly [number, string]): string => `${Array.from({ length: n }, (_, i) => (i + 1 === change?.[0] ? change[1] : `line ${String(i + 1)}`)).join('\n')}\n`;

describe('a change, as the person is asked about it', () => {
  it('is what changes and three lines around it, with where that is in the file', () => {
    const change = changeOf('/p/a.ts', { before: file(10_000), after: file(10_000, [5000, 'changed']) });
    expect(change).toEqual({ path: '/p/a.ts', line: 4997, before: 'line 4997\nline 4998\nline 4999\nline 5000\nline 5001\nline 5002\nline 5003', after: 'line 4997\nline 4998\nline 4999\nchanged\nline 5001\nline 5002\nline 5003' });
  });

  it('a new file has nothing before; line endings of \\r\\n are not a change', () => {
    expect(changeOf('/p/new.ts', { after: 'a\nb\n' })).toEqual({ path: '/p/new.ts', line: 1, after: 'a\nb' });
    expect(changeOf('/p/a.ts', { before: 'a\r\nb\r\n', after: 'a\nc\n' })).toEqual({ path: '/p/a.ts', line: 1, before: 'a\nb', after: 'a\nc' });
  });

  it('a long one is cut, and says by how much', () => {
    const change = changeOf('/p/new.ts', { after: file(CHANGE_LINES + 50) });
    expect(change.after.split('\n')).toHaveLength(CHANGE_LINES);
    expect(change.cut).toBe(50);
    expect(changeOf('/p/min.js', { after: 'x'.repeat(10_000) }).after.length).toBeLessThan(600);
  });

  it('what the lock saw in a command goes along', () => {
    expect(askedAbout({ action: { kind: 'run', command: 'git push', unconfined: false }, why: 'x', marks: [{ start: 0, end: 8 }] })).toEqual({ marks: [{ start: 0, end: 8 }] });
    expect(askedAbout({ action: { kind: 'run', command: 'ls', unconfined: false }, why: 'x' })).toEqual({});
    expect(askedAbout({ action: { kind: 'write', path: '/p/a', proposed: () => undefined }, why: 'x' })).toEqual({});
  });
});
