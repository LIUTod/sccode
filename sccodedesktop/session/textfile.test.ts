/** The text of a file a person edits, and two changes of it brought together. */

import { describe, expect, it } from 'vitest';

import { merged, toEdit } from './textfile.ts';

describe('the text as it is edited', () => {
  it('has line feeds only, and not the line end the file closes with', () => {
    expect(toEdit('a\r\nb\rc\n')).toBe('a\nb\nc');
    expect(toEdit('a\n\n')).toBe('a\n');
    expect(toEdit('\n')).toBe('');
    expect(toEdit('')).toBe('');
  });
});

describe('two changes of one text', () => {
  const base = '1\n2\n3\n4\n5\n6\n7';
  it('apart, both hold', () => {
    expect(merged(base, base.replace('2', 'two'), base.replace('6', 'six\nmore'))).toBe('1\ntwo\n3\n4\n5\nsix\nmore\n7');
    expect(merged(base, `0\n${base}`, `${base}\n8`)).toBe(`0\n${base}\n8`);
    expect(merged(base, base, base.replace('4\n', ''))).toBe(base.replace('4\n', ''));
  });
  it('the same change on both sides is one', () => {
    expect(merged(base, base.replace('3', 'x'), base.replace('3', 'x').replace('6', 'y'))).toBe(base.replace('3', 'x').replace('6', 'y'));
  });
  it('at the same place, neither is chosen', () => {
    expect(merged(base, base.replace('3', 'x'), base.replace('3', 'y'))).toBeUndefined();
    expect(merged(base, base.replace('3', 'x'), base.replace('4', 'y'))).toBeUndefined();
    expect(merged(base, `0\n${base}`, `zero\n${base}`)).toBeUndefined();
  });
});
