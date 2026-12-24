/** Opening a session at a turn: which entry that is, and where the words looked for are. */

import { describe, expect, it } from 'vitest';

import { entryOfTurn, entrySaying, occurrences } from './place.ts';

describe('the entry a turn begins with', () => {
  const entries = [{}, { turn: 1 }, {}, { turn: 2 }, {}, {}, { turn: 5 }, {}];
  it('is that turn\'s first; an undone turn, the last shown before it', () => {
    expect(entryOfTurn(entries, 2)).toBe(3);
    expect(entryOfTurn(entries, 5)).toBe(6);
    expect(entryOfTurn(entries, 4)).toBe(3);
    expect(entryOfTurn(entries, 9)).toBe(6);
  });
  it('is none when no turn is shown that early', () => {
    expect(entryOfTurn(entries, 0)).toBeUndefined();
    expect(entryOfTurn([{}, {}], 3)).toBeUndefined();
  });
});

describe('the entry of a turn that says the words looked for', () => {
  const saying = (key: string, words: string, turn?: number) => ({ key, find: () => words, ...(turn === undefined ? {} : { turn }) });
  const entries = [saying('a', '超时', 1), saying('b', '开头', 2), { key: 'c' }, saying('d', '说到 Login 的地方'), saying('e', '超时', 3)];
  it('is further down in it: an answer in pieces, not all of them drawn', () => {
    expect(entrySaying(entries, 1, ['login'])).toBe(3);
    expect(entrySaying(entries, 1, ['开头', 'login'])).toBe(1);
  });
  it('is never one of another turn', () => {
    expect(entrySaying(entries, 1, ['超时'])).toBeUndefined();
  });
});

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
