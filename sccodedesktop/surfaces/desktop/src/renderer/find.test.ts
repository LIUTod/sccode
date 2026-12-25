import { describe, expect, it } from 'vitest';

import { counting, inOpened, moved, nearestHit, plainOf, type Findable } from './find.ts';

describe('the words of an answer as they are drawn', () => {
  it('without the marks of Markdown, so what is not drawn yet is counted as it will be', () => {
    expect(plainOf('## 原因\n\n刷新令牌**没有设超时**，见 [超时设置](https://docs.example.com/timeout?a=超时)。')).toBe('原因\n\n刷新令牌没有设超时，见 超时设置。');
    expect(plainOf('- [x] run `pnpm test`\n> *quoted*')).toBe('run pnpm test\nquoted');
    expect(plainOf('```ts\nconst a = b * c * d;\n```')).toBe('const a = b * c * d;\n');
    expect(plainOf('![a picture](x.png) and snake_case_name')).toBe('a picture and snake_case_name');
  });
});

describe('hits', () => {
  const entry = (find: string | (() => string), kind = 'person', key = 'a'): Findable => ({ key, kind, find: typeof find === 'string' ? () => find : find });

  it('are counted whatever the case, none over another; an empty query has none', () => {
    const count = counting();
    expect(count(entry('Timeout, timeout and TIMEOUT'), 'timeout')).toBe(3);
    expect(count(entry('Timeout, timeout and TIMEOUT'), 'TimeOut')).toBe(3);
    expect(count(entry('aaaa'), 'aa')).toBe(2);
    expect(count(entry('abc'), '')).toBe(0);
    // Its lower case is longer: counted as written.
    expect(count(entry('İ and i'), 'I')).toBe(0);
  });

  it('in an answer, in its words without their marks; again once it says more', () => {
    const count = counting();
    expect(count(entry('刷新**令牌**', 'agent'), '刷新令牌')).toBe(1);
    expect(count(entry('刷新**令牌**'), '刷新令牌')).toBe(0);
    expect(count(entry('刷新**令牌**，再刷新令牌', 'agent'), '刷新令牌')).toBe(2);
  });

  it('has entries made ready before anything is typed, some at a time; those made ready say nothing again', () => {
    let asked = 0;
    const count = counting();
    const entries = Array.from({ length: 5 }, (_, n) => entry(() => ((asked += 1), `answer ${String(n)}`), 'agent', `e${String(n)}`));
    let left = 3;
    expect(count.ready(entries, 0, () => (left -= 1) >= 0)).toBe(3);
    expect(asked).toBe(3);
    expect(count.ready(entries, 3, () => true)).toBe(5);
    expect(entries.map((one) => count(one, 'answer 4'))).toEqual([0, 0, 0, 0, 1]);
    expect(asked).toBe(5);
  });

  it('has an entry say what it holds once, however many keys are typed', () => {
    let asked = 0;
    const count = counting();
    const entries = Array.from({ length: 3 }, (_, n) => entry(() => ((asked += 1), `answer **${String(n)}**`), 'agent', `e${String(n)}`));
    const found = ['a', 'an', 'answ', 'answer 2', 'answ', ''].map((typed) => entries.map((one) => count(one, typed)));
    expect(asked).toBe(3);
    expect(found.slice(2, 5)).toEqual([[1, 1, 1], [0, 0, 1], [1, 1, 1]]);
  });

  it('next and previous go round', () => {
    expect([moved(0, 1, 3), moved(2, 1, 3), moved(0, -1, 3), moved(0, 1, 0)]).toEqual([1, 0, 2, 0]);
  });

  it('in a part that was opened, whatever more or less it shows than it said: from its beginning, or from its end', () => {
    const part = { before: 4, held: 3, after: 2 };
    expect([4, 5, 6].map((n) => inOpened(part, n, 9, false))).toEqual([4, 5, 6]);
    expect([4, 6].map((n) => inOpened(part, n, 10, false))).toEqual([4, 6]);
    expect([4, 6].map((n) => inOpened(part, n, 10, true))).toEqual([5, 7]);
    expect([4, 6].flatMap((n) => [inOpened(part, n, 7, false), inOpened(part, n, 7, true)])).toEqual([4, 4, 4, 4]);
    expect(inOpened(part, 5, 6, false)).toBeUndefined();
  });

  it('begins at the one nearest above the end of what is on screen, else the first', () => {
    expect(nearestHit([10, 200, 900, 1400], 1000)).toBe(2);
    expect(nearestHit([1200, 1400], 1000)).toBe(0);
    expect(nearestHit([], 1000)).toBe(0);
  });
});
