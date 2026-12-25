/** Opening a session at a turn: which entry that is, and where the words looked for are. */

import { describe, expect, it } from 'vitest';

import { entryOfTurn, entrySaying } from './place.ts';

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
  const saying = (key: string, words: string, turn?: number) => ({ key, kind: 'person', find: () => words, ...(turn === undefined ? {} : { turn }) });
  const entries = [saying('a', '超时', 1), saying('b', '开头', 2), { key: 'c', kind: 'note' }, saying('d', '说到 Login 的地方'), saying('e', '超时', 3)];
  it('is further down in it: an answer in pieces, not all of them drawn', () => {
    expect(entrySaying(entries, 1, ['login'])).toBe(3);
    expect(entrySaying(entries, 1, ['开头', 'login'])).toBe(1);
  });
  it('is one whose Markdown is drawn as the words, before one that has them as they are written', () => {
    const answers = [saying('a', '开头', 1), { key: 'b', kind: 'agent', find: () => '见 [设置](https://a.example/login)' }, { key: 'c', kind: 'agent', find: () => '先**登录** `login` 再说' }];
    expect(entrySaying(answers, 0, ['先登录 login'])).toBe(2);
    expect(entrySaying(answers, 0, ['login'])).toBe(2);
    expect(entrySaying(answers, 0, ['a.example/login'])).toBe(1);
  });
  it('is never one of another turn', () => {
    expect(entrySaying(entries, 1, ['超时'])).toBeUndefined();
  });
});
