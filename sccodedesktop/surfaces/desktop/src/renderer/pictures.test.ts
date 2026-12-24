/** Pictures nobody draws yet hold nothing up, and the last of them is not lost. */

import { describe, expect, it } from 'vitest';

import { pictures, type Pictured } from './pictures.ts';

describe('a page\'s pictures', () => {
  const of = (page: number, frame: number, session = 's'): Pictured => ({ session, page, frame });
  const setup = () => {
    const gone: number[] = [];
    const all = pictures<Pictured>((picture) => gone.push(picture.frame));
    const place = (page: number, session = 's') => {
      const drawn: number[] = [];
      const leave = all.take((picture) => picture.session === session && picture.page === page && drawn.push(picture.frame) > 0);
      return { drawn, leave };
    };
    return { all, gone, place };
  };

  it('go to the place that draws their page, which says itself when it has', () => {
    const { all, gone, place } = setup();
    const [one, two] = [place(1), place(2)];
    all.give(of(1, 1));
    all.give(of(2, 2));
    expect([one.drawn, two.drawn, gone]).toEqual([[1], [2], []]);
  });

  it('of a page with no place yet: let go at once, the last one drawn when its place is there', () => {
    const { all, gone, place } = setup();
    const one = place(1);
    all.give(of(2, 1));
    all.give(of(2, 2));
    all.give(of(2, 3));
    expect([one.drawn, gone]).toEqual([[], [1, 2, 3]]);
    one.leave();
    expect(place(2).drawn).toEqual([3]);
    // Drawn, it is not kept for the next.
    expect(place(2).drawn).toEqual([]);
  });

  it('one kept is let go of when a newer one is drawn; another session\'s stays', () => {
    const { all, place } = setup();
    all.give(of(1, 1));
    all.give(of(1, 2, 'other'));
    const listener = all.take(() => {});
    const one = place(1);
    all.give(of(1, 3));
    one.leave();
    listener();
    expect([one.drawn, place(1).drawn, place(1, 'other').drawn]).toEqual([[1, 3], [], [2]]);
  });
});
