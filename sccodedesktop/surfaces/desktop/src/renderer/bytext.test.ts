import { describe, expect, it } from 'vitest';

import { lately } from './bytext.ts';

describe('what was worked out lately', () => {
  it('is worked out once, and is the same object each time', () => {
    const made: string[] = [];
    const of = lately(100, (text: string) => (made.push(text), { text }));
    const first = of('a paragraph');
    expect(of('a paragraph')).toBe(first);
    expect(made).toEqual(['a paragraph']);
  });

  it('holds so many characters, not more: what was asked for longest ago goes first', () => {
    const made: string[] = [];
    const of = lately(10, (text: string) => (made.push(text), text));
    of('aaaa');
    of('bbbb');
    of('aaaa');
    of('cccc');
    made.length = 0;
    of('aaaa');
    of('cccc');
    expect(made).toEqual([]);
    of('bbbb');
    expect(made).toEqual(['bbbb']);
  });

  it('one longer than all it holds is worked out each time, and puts nothing else out', () => {
    let made = 0;
    const of = lately(10, () => (made += 1));
    of('short');
    of('x'.repeat(11));
    of('x'.repeat(11));
    of('short');
    expect(made).toBe(3);
  });
});
