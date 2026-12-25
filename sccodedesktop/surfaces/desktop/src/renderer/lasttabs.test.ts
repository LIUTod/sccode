import { describe, expect, it } from 'vitest';

import { back, closed, lastUsed, lately, MOST_CLOSED, stepped, type Closed } from './lasttabs.ts';
import { placedIn } from './tabgroups.ts';

/** As the window puts one back; all of them of one project here. */
const putBack = (tabs: readonly string[], { id, at }: Closed): string[] => [...placedIn(tabs, id, () => 'one', at)];

describe('the tabs in the order last used', () => {
  it('the one that comes to the front is first; the rest keep their order', () => {
    expect(lately(lately(lately([], 'a'), 'b'), 'c')).toEqual(['c', 'b', 'a']);
    expect(lately(['c', 'b', 'a'], 'a')).toEqual(['a', 'c', 'b']);
  });
  it('one already first is the same list, so nothing is drawn or saved for it', () => {
    const used = ['c', 'b'];
    expect(lately(used, 'c')).toBe(used);
  });
  it('only those open; those never in front come after, as they stand in the row', () => {
    expect(lastUsed(['x', 'b', 'gone', 'd'], ['a', 'b', 'c', 'd'])).toEqual(['b', 'd', 'a', 'c']);
  });
  it('a step goes round, either way', () => {
    expect([stepped(3, 0, 1), stepped(3, 2, 1), stepped(3, 0, -1), stepped(1, 0, 1)]).toEqual([1, 0, 2, 0]);
  });
});

describe('tabs closed, to be opened again', () => {
  it('the last closed first, each where it stood', () => {
    let tabs = ['a', 'b', 'c', 'd'];
    let was = closed([], tabs, ['b']);
    tabs = ['a', 'c', 'd'];
    was = closed(was, tabs, ['d']);
    tabs = ['a', 'c'];
    const first = back(was, tabs)!;
    tabs = putBack(tabs, first.tab);
    expect(tabs).toEqual(['a', 'c', 'd']);
    const second = back(first.closed, tabs)!;
    tabs = putBack(tabs, second.tab);
    expect(tabs).toEqual(['a', 'b', 'c', 'd']);
    expect(back(second.closed, tabs)).toBeUndefined();
  });
  it('several closed at once come back one by one, the row as it was at the end', () => {
    const tabs = ['a', 'b', 'c', 'd', 'e'];
    let was = closed([], tabs, ['a', 'c', 'd', 'e']);
    let now = ['b'];
    const came: string[] = [];
    for (let one = back(was, now); one !== undefined; one = back(was, now)) {
      came.push(one.tab.id);
      now = putBack(now, one.tab);
      was = one.closed;
    }
    expect(now).toEqual(tabs);
    expect(came).toHaveLength(4);
  });
  it('one opened again by another way is passed over; a place past the end is the end', () => {
    const was = closed(closed([], ['a', 'b', 'c'], ['c']), ['a', 'b'], ['b']);
    expect(back(was, ['a', 'b'])).toEqual({ tab: { id: 'c', at: 2 }, closed: [] });
    expect(putBack([], { id: 'c', at: 2 })).toEqual(['c']);
  });
  it('closed twice, it is there once, where it last stood; the oldest go when there are too many', () => {
    const twice = closed(closed([], ['a', 'b'], ['b']), ['b', 'a'], ['b']);
    expect(twice).toEqual([{ id: 'b', at: 0 }]);
    let many: ReturnType<typeof closed> = [];
    for (let n = 0; n < MOST_CLOSED + 5; n += 1) many = closed(many, [String(n)], [String(n)]);
    expect(many).toHaveLength(MOST_CLOSED);
    expect(back(many, [])?.tab.id).toBe(String(MOST_CLOSED + 4));
  });
});
