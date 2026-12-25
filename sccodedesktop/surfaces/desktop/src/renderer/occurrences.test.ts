import { describe, expect, it } from 'vitest';

import { occurrences } from './occurrences.ts';

describe('where words are', () => {
  it('each, whatever its case, in order', () => {
    expect(occurrences('Login 登录 login', ['LOGIN', '登录'])).toEqual([[0, 5], [6, 8], [9, 14]]);
  });
  it('none over another: the longer from the same place', () => {
    expect(occurrences('分页读取', ['分页', '分页读取'])).toEqual([[0, 4]]);
    expect(occurrences('abcd', ['abc', 'bcd'])).toEqual([[0, 3]]);
  });
  it('a character whose lower case is longer does not move the places', () => {
    expect(occurrences('İx 分页', ['分页'])).toEqual([[3, 5]]);
  });
  it('nothing for no words', () => {
    expect(occurrences('abc', ['', 'z'])).toEqual([]);
  });
});
