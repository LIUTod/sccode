/** Which files, and which parts of them, a commit takes. */

import { replaced } from '@sccode/session/stretch';
import { describe, expect, it } from 'vitest';

import { choiceOf, chosenOf, partOf, togglePart, toggled, type HeadFile, type Marks } from './chosen.ts';
import { blockStretches, compared } from './diff.ts';

const file = (path: string, more: Partial<HeadFile> = {}): HeadFile => ({ path, stamp: `s-${path}`, before: 'git:1', after: 'here', ...more });
const none = { staged: [], partly: [] };
const files = [file('a'), file('b'), file('c')];
const text = (change: Readonly<Record<number, string>> = {}): string => Array.from({ length: 40 }, (_, i) => `${change[i + 1] ?? `line ${String(i + 1)}`}\n`).join('');
const [was, now] = [text(), text({ 5: 'FIVE', 20: 'TWENTY', 35: 'last' })];
const all = blockStretches(compared(was, now));

describe('what a commit takes', () => {
  it('everything, until the person says otherwise; where they staged by hand, that and nothing else', () => {
    expect(files.map((each) => choiceOf(each, {}, none))).toEqual(['all', 'all', 'all']);
    const staged = { staged: ['a', 'b'], partly: ['b'] };
    expect(files.map((each) => choiceOf(each, {}, staged))).toEqual(['all', 'staged', 'none']);
    expect(chosenOf(files, {}, staged)).toEqual([{ path: 'a', stamp: 's-a' }, { path: 'b', stamp: 's-b', staged: true }]);
    // Pressed: the file as it is, whatever was staged of it.
    const marks = toggled([files[1]!], {}, staged);
    expect(choiceOf(files[1]!, marks, staged)).toBe('all');
    expect(choiceOf(files[1]!, toggled([files[1]!], marks, staged), staged)).toBe('none');
  });

  it('several at once: any left out, and all come in; else all go out', () => {
    const one = toggled([files[0]!], {}, none);
    expect(files.map((each) => choiceOf(each, one, none))).toEqual(['none', 'all', 'all']);
    const again = toggled(files, one, none);
    expect(files.map((each) => choiceOf(each, again, none))).toEqual(['all', 'all', 'all']);
    expect(chosenOf(files, toggled(files, again, none), none)).toEqual([]);
  });

  it('a renamed file goes with its old name', () => {
    expect(chosenOf([file('new', { from: 'old' })], {}, none)).toEqual([{ path: 'new', from: 'old', stamp: 's-new' }]);
  });
});

describe('a part of a file', () => {
  it('left out by its lines, and taken in again; the last one left out leaves the file out', () => {
    expect(all).toHaveLength(3);
    const a = files[0]!;
    let marks: Marks = togglePart(a, [all[1]!], all, {}, none);
    expect(choiceOf(a, marks, none)).toBe('part');
    expect(all.map((each) => partOf(a, [each], marks, none))).toEqual(['all', 'none', 'all']);
    expect(partOf(a, all, marks, none)).toBe('part');
    const [chosen] = chosenOf([a], marks, none);
    expect(chosen!.without!.reduce((left, part) => replaced(left, part)!, now)).toBe(text({ 5: 'FIVE', 35: 'last' }));
    marks = togglePart(a, [all[1]!], all, marks, none);
    expect(choiceOf(a, marks, none)).toBe('all');
    marks = togglePart(a, all, all, marks, none);
    expect(choiceOf(a, marks, none)).toBe('none');
    // One part of a file left out brings that part in and no other.
    marks = togglePart(a, [all[0]!], all, marks, none);
    expect(all.map((each) => partOf(a, [each], marks, none))).toEqual(['all', 'none', 'none']);
  });

  it('of a file that changed since: what was left out may be anywhere, so none of it is taken', () => {
    const marks = togglePart(files[0]!, [all[1]!], all, {}, none);
    const later = file('a', { stamp: 'another' });
    expect(choiceOf(later, marks, none)).toBe('none');
    expect(partOf(later, [all[0]!], marks, none)).toBe('none');
    // Left out or in as a whole, it stays so.
    expect(choiceOf(later, toggled([files[0]!], {}, none), none)).toBe('none');
  });
});
