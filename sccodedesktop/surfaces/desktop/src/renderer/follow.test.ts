import { afterEach, describe, expect, it, vi } from 'vitest';

import { FOLLOW_WITHIN, follows, keepAtEnd, stillFollowing } from './follow.ts';

describe('the conversation keeps to its end while the person is there (plan-ui-polish 二, 6)', () => {
  it('at the end, or within 24 px of it, the view follows what is written', () => {
    expect(follows({ scrollTop: 900, scrollHeight: 1500, clientHeight: 600 })).toBe(true);
    expect(follows({ scrollTop: 900 - FOLLOW_WITHIN, scrollHeight: 1500, clientHeight: 600 })).toBe(true);
  });

  it('scrolled up further, it stops following, and the words grow below without pulling the view', () => {
    expect(follows({ scrollTop: 900 - FOLLOW_WITHIN - 1, scrollHeight: 1500, clientHeight: 600 })).toBe(false);
    expect(follows({ scrollTop: 0, scrollHeight: 1500, clientHeight: 600 })).toBe(false);
  });

  it('a conversation shorter than the view is always at its end', () => {
    expect(follows({ scrollTop: 0, scrollHeight: 400, clientHeight: 600 })).toBe(true);
  });

  it('only scrolling up stops following: content growing under the view, after the view was put at the end, does not', () => {
    // The view was put at the end (top 900), then a diagram drew 400 px taller before the scroll event came.
    expect(stillFollowing(true, { before: 900, top: 900, scrollHeight: 1900, clientHeight: 600 })).toBe(true);
    // The person scrolled up 60 px: no longer following.
    expect(stillFollowing(true, { before: 900, top: 840, scrollHeight: 1500, clientHeight: 600 })).toBe(false);
    // Not following, back at the end: following again; still far: not.
    expect(stillFollowing(false, { before: 300, top: 900, scrollHeight: 1500, clientHeight: 600 })).toBe(true);
    expect(stillFollowing(false, { before: 300, top: 600, scrollHeight: 1500, clientHeight: 600 })).toBe(false);
  });

  it('a few pixels up, and a pixel back as a finger rests: nothing pulls the view to the end', () => {
    let following = true;
    let [top, tall] = [900, 1500];
    // Up 9 px over three frames, then one down and one up again and again, a line of 22 arriving with every other frame.
    for (const [frame, by] of [-3, -3, -3, 1, -1, 1, 1, -1, 1].entries()) {
      const before = top;
      const was = tall;
      top += by;
      if (frame % 2 === 1) tall += 22;
      following = stillFollowing(following, { before, top, scrollHeight: tall, clientHeight: 600, tall: was });
      if (following) top = tall - 600;
    }
    expect(following).toBe(false);
    expect(top).toBe(893);
  });

  it('gone down to the end while words arrive, it follows: the end is where it was when the person went for it', () => {
    // 40 px were left and the person went all of them; a line came before the move was told.
    expect(stillFollowing(false, { before: 860, top: 900, scrollHeight: 1522, clientHeight: 600, tall: 1500 })).toBe(true);
    // Not all of them.
    expect(stillFollowing(false, { before: 860, top: 890, scrollHeight: 1522, clientHeight: 600, tall: 1500 })).toBe(false);
    // Something over what is read grew by 22 px, 10 px from the end, and the browser moved the view along: no one went down.
    expect(stillFollowing(false, { before: 890, top: 912, scrollHeight: 1522, clientHeight: 600, tall: 1500 })).toBe(false);
  });

  it('scrolled up slowly while words arrive: the first few pixels stop it already, and it is not pulled back between them', () => {
    let following = true;
    let [top, tall] = [900, 1500];
    // Each frame the person moves 6 px up and the words grow 22; a view that follows is put at the end.
    for (let frame = 0; frame < 10; frame += 1) {
      const before = top;
      top -= 6;
      following = stillFollowing(following, { before, top, scrollHeight: tall, clientHeight: 600 });
      tall += 22;
      if (following) top = tall - 600;
    }
    expect(following).toBe(false);
    expect(top).toBe(840);
  });

  it('what is drawn shrinking under a view at its end is no move of the person', () => {
    expect(stillFollowing(true, { before: 900, top: 760, scrollHeight: 1360, clientHeight: 600 })).toBe(true);
  });

  it('nor when something else grew before the scroll was told: a row got shorter by as much as the view moved', () => {
    // The answer got 5 px shorter as a line of it was completed, and the steps over it were opening: 6 px taller.
    const moved = { before: 1342, top: 1337, scrollHeight: 2125, clientHeight: 782 };
    expect(stillFollowing(true, moved, () => 5.4)).toBe(true);
    // The person went further up than that: theirs.
    expect(stillFollowing(true, { ...moved, top: 1330 }, () => 5.4)).toBe(false);
    // Nothing got shorter: theirs, however little.
    expect(stillFollowing(true, moved, () => 0)).toBe(false);
    // Away already, it stays away.
    expect(stillFollowing(false, { ...moved, scrollHeight: 2500 }, () => 5.4)).toBe(false);
  });
});

describe('a small view keeps to its end (the side question)', () => {
  /** A view 150 high, as the page has it: a move is told after the next frame, not at once; its size when it is laid out. */
  class Box extends EventTarget {
    readonly children = [];
    clientHeight = 150;
    scrollHeight = 150;
    #top = 0;
    #told = true;
    get scrollTop(): number {
      return this.#top;
    }
    set scrollTop(to: number) {
      const top = Math.max(0, Math.min(to, this.scrollHeight - this.clientHeight));
      if (top !== this.#top) this.#told = false;
      this.#top = top;
    }
    /** What is in it grows, then a frame is made: the move before it is told first, then what is laid out. */
    grows(by: number): void {
      this.scrollHeight += by;
      if (!this.#told) this.dispatchEvent(new Event('scroll'));
      this.#told = true;
      laidOut();
    }
    get atEnd(): boolean {
      return this.#top === this.scrollHeight - this.clientHeight;
    }
  }
  let laidOut = (): void => {};
  const kept = (): Box => {
    // Out of sight nothing glides (`gliding.test.ts` has that): the view is at its end at once.
    vi.stubGlobal('document', { hidden: true });
    vi.stubGlobal('ResizeObserver', class { constructor(seen: () => void) { laidOut = seen; } observe(): void {} disconnect(): void {} });
    const box = new Box();
    keepAtEnd(box as unknown as HTMLElement);
    return box;
  };
  afterEach(() => vi.unstubAllGlobals());

  it('when an answer grows faster than its moves are told, as on a slow computer', () => {
    const box = kept();
    for (let frame = 0; frame < 5; frame += 1) {
      box.grows(60);
      expect(box.atEnd).toBe(true);
    }
  });

  it('not once the person has scrolled up, until they are back', () => {
    const box = kept();
    box.grows(300);
    box.grows(0);
    box.scrollTop -= 40;
    box.grows(60);
    expect(box.scrollTop).toBe(260);
    // Near it is not there yet.
    box.scrollTop += 90;
    box.grows(0);
    box.grows(60);
    expect(box.scrollTop).toBe(350);
    box.scrollTop += 90;
    box.grows(0);
    box.grows(60);
    expect(box.atEnd).toBe(true);
  });

  it('back at the end by hand, what came meanwhile is where it belongs: the next line alone comes up', () => {
    const frames: ((now: number) => void)[] = [];
    const box = kept();
    vi.stubGlobal('document', { hidden: false, documentElement: { hasAttribute: () => false } });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
    vi.stubGlobal('requestAnimationFrame', (one: (now: number) => void) => frames.push(one));
    vi.stubGlobal('cancelAnimationFrame', () => void (frames.length = 0));
    box.grows(300);
    box.scrollTop -= 200;
    box.grows(0);
    box.grows(600);
    box.scrollTop = box.scrollHeight;
    box.grows(0);
    expect(box.atEnd).toBe(true);
    box.grows(20);
    expect(box.scrollHeight - box.clientHeight - box.scrollTop).toBeLessThanOrEqual(20);
  });

  describe('with rows in it that are opened by hand', () => {
    let open = 0;
    let left: number | undefined;
    /** As the style has it: taller by what is open in it. */
    class Rows extends Box {
      closest(): this {
        return this;
      }
      readonly style = { setProperty: (_: string, by: string): void => void (this.clientHeight = 320 + parseFloat(by)) };
      /** A row is opened by so much, or closed: a view that reaches past the end is put back to it first. */
      opens(by: number): void {
        this.dispatchEvent(new Event('click'));
        open += by;
        this.scrollHeight += by;
        this.scrollTop = Math.min(this.scrollTop, this.scrollHeight - this.clientHeight);
        laidOut();
      }
    }
    const rows = (from?: number): { readonly box: Rows; readonly stop: () => void } => {
      vi.stubGlobal('ResizeObserver', class { constructor(seen: () => void) { laidOut = seen; } observe(): void {} disconnect(): void {} });
      vi.stubGlobal('window', new EventTarget());
      vi.stubGlobal('document', { hidden: true });
      [open, left] = [0, undefined];
      const box = new Rows();
      box.scrollHeight = 1000;
      box.clientHeight = 320;
      return { box, stop: keepAtEnd(box as unknown as HTMLElement, { opened: () => open, from, left: (at) => void (left = at) }) };
    };

    it('what was pressed stays where it is, opened and closed, and the newest is followed again once it is closed', () => {
      const { box } = rows();
      expect(box.scrollTop).toBe(680);
      box.opens(200);
      expect([box.scrollTop, box.clientHeight]).toEqual([680, 520]);
      box.opens(-200);
      expect([box.scrollTop, box.clientHeight]).toEqual([680, 320]);
      vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);
      box.grows(28);
      expect(box.atEnd).toBe(true);
    });

    it('with one open the steps that come do not move it', () => {
      const { box } = rows();
      box.opens(200);
      vi.spyOn(performance, 'now').mockReturnValue(performance.now() + 1000);
      box.grows(28);
      expect(box.scrollTop).toBe(680);
    });

    it('left while something before the end is read, it is there again; left at the end, at the end', () => {
      const { box, stop } = rows();
      box.scrollTop -= 300;
      box.grows(0);
      stop();
      expect(left).toBe(380);
      expect(rows(380).box.scrollTop).toBe(380);
      rows().stop();
      expect(left).toBeUndefined();
    });
  });
});
