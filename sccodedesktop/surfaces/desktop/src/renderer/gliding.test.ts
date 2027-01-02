import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Gliding, onWay, THERE, type Way } from './gliding.ts';

describe('the way of what moves', () => {
  const along = (way: Way, ms: number): readonly Way[] => {
    const all = [way];
    for (let t = 0; t < ms; t += 1000 / 60) all.push(onWay(all.at(-1)!, 1000 / 60));
    return all;
  };

  it('begins softly, never goes past its place, and is there in under half a second', () => {
    const fars = along({ far: 27, speed: 0 }, 500).map(({ far }) => far);
    expect(27 - fars[1]!).toBeLessThan(27 * 0.1);
    expect(Math.max(...fars.slice(1).map((far, at) => fars[at]! - far))).toBeLessThan(27 * 0.2);
    expect(fars.every((far) => far >= 0)).toBe(true);
    expect(along({ far: 27, speed: 0 }, 500).at(-1)).toBe(THERE);
  });

  it('one added to another on its way moves as the two would: what is pushed down and brought up by as much stays', () => {
    const halfway = along({ far: 27, speed: 0 }, 100).at(-1)!;
    const both = onWay({ far: halfway.far + 40, speed: halfway.speed }, 16);
    expect(both.far).toBeCloseTo(onWay(halfway, 16).far + onWay({ far: 40, speed: 0 }, 16).far, 6);
  });
});

/** Rows one under another in a view of 400, as the page would lay them out. */
function page(heights: Record<string, number>) {
  let drawn = heights;
  const rows = new Map<string, { dataset: { entry: string }; style: Record<string, string>; isConnected: boolean; offsetParent: null; readonly offsetTop: number; readonly offsetHeight: number }>();
  const all = (): number => Object.values(drawn).reduce((sum, height) => sum + height, 0);
  const row = (name: string) => {
    const had = rows.get(name);
    if (had !== undefined) return had;
    const made = {
      dataset: { entry: name },
      style: { translate: '', clipPath: '' } as Record<string, string>,
      isConnected: true,
      offsetParent: null,
      get offsetTop() {
        const names = Object.keys(drawn);
        return names.slice(0, names.indexOf(name)).reduce((sum, one) => sum + drawn[one]!, 0);
      },
      get offsetHeight() {
        return drawn[name] ?? 0;
      },
    };
    rows.set(name, made);
    return made;
  };
  let room = 0;
  let typed = { words: '', tall: 52 };
  const given: string[] = [];
  const box = { scrollTop: 0, clientHeight: 400, offsetTop: 0, get scrollHeight() { return Math.max(400, all() + room); } };
  const content = { offsetWidth: 700, get offsetHeight() { return Math.max(400, all()); }, animate: ([first]: readonly { readonly transform: string }[]) => void given.push(first!.transform) };
  let following = true;
  const gliding = new Gliding({ box: box as never, content: content as never, rows: () => Object.keys(drawn).map((name) => row(name) as never), follows: () => following, typed: () => typed });
  const shift = (name: string): number => Number(/0 (-?[\d.]+)px/.exec(row(name).style['translate'] ?? '')?.[1] ?? 0);
  return {
    box,
    gliding,
    row,
    becomes: (next: Record<string, number>) => void (drawn = next),
    /** The input under it takes so much room, with these words in it. */
    input: (takes: number, words: string, tall: number) => void ([room, typed] = [takes, { words, tall }]),
    /** From where all of it goes to its place. */
    given,
    leaves: () => void (following = false),
    /** Where a row is seen, from the top of the view. */
    seenAt: (name: string): number => row(name).offsetTop + shift(name) - box.scrollTop,
  };
}

describe('a view kept at its end', () => {
  let frames: ((now: number) => void)[] = [];
  let now = 0;
  const frame = (): void => {
    now += 1000 / 60;
    for (const one of frames.splice(0)) one(now);
  };
  beforeEach(() => {
    frames = [];
    now = 0;
    vi.stubGlobal('requestAnimationFrame', (one: (at: number) => void) => frames.push(one));
    vi.stubGlobal('cancelAnimationFrame', () => void (frames = []));
    vi.stubGlobal('performance', { now: () => now });
    vi.stubGlobal('document', { hidden: false, documentElement: { hasAttribute: () => false } });
    vi.stubGlobal('matchMedia', () => ({ matches: false }));
  });
  afterEach(() => void vi.unstubAllGlobals());

  it('a line written at the end brings up what stands over it evenly, and leaves what stands under it where it is', () => {
    const its = page({ asked: 300, words: 200, clock: 30 });
    its.gliding.toEnd(true);
    const [words, clock] = [its.seenAt('words'), its.seenAt('clock')];
    its.becomes({ asked: 300, words: 223, clock: 30 });
    its.gliding.toEnd(true);
    expect(its.seenAt('words')).toBeCloseTo(words, 1);
    expect(its.seenAt('clock')).toBeCloseTo(clock, 1);
    let before = words;
    for (let n = 0; n < 40; n += 1) {
      frame();
      expect(before - its.seenAt('words')).toBeLessThan(5);
      expect(its.seenAt('clock')).toBeCloseTo(clock, 1);
      before = its.seenAt('words');
    }
    expect(its.seenAt('words')).toBe(words - 23);
    expect(frames).toHaveLength(0);
  });

  it('in a view that is not full, a new row pushes down what comes after it, and is uncovered as that gives way', () => {
    const its = page({ asked: 100, clock: 30 });
    its.gliding.toEnd(true);
    its.becomes({ asked: 100, step: 40, clock: 30 });
    its.gliding.toEnd(true);
    expect(its.seenAt('asked')).toBe(0);
    expect(its.seenAt('clock')).toBe(100);
    expect(its.row('step').style['clipPath']).toContain('40.00px');
    for (let n = 0; n < 40; n += 1) frame();
    expect(its.seenAt('clock')).toBe(140);
    expect(its.row('step').style['clipPath']).toBe('');
  });

  it('what comes under a row that is on its way up goes along with it, and takes none of its words', () => {
    const its = page({ asked: 60, steps: 60, answer: 100 });
    its.gliding.toEnd(true);
    its.becomes({ asked: 60, answer: 100, changes: 50 });
    its.gliding.toEnd(true);
    for (let n = 0; n < 40; n += 1) {
      expect(its.seenAt('changes') - its.seenAt('answer')).toBeCloseTo(100, 1);
      expect(its.row('answer').style['clipPath']).toBe('');
      if (n === 0) expect(its.seenAt('answer')).toBe(120);
      frame();
    }
    expect([its.seenAt('answer'), its.seenAt('changes')]).toEqual([60, 160]);
  });

  it('the input takes less room, or more: all of it goes along, but follows what the person writes at once', () => {
    const its = page({ asked: 300, words: 300 });
    its.input(230, '', 20);
    its.gliding.toEnd(true);
    // What waited was answered: the input is as it was, with its two lines.
    its.input(150, '', 52);
    its.gliding.toEnd(true);
    expect([its.given, its.box.scrollTop]).toEqual([['translate(0px, -80px)'], 350]);
    its.input(170, 'one\ntwo\nthree', 72);
    its.gliding.toEnd(true);
    expect([its.given.length, its.box.scrollTop]).toEqual([1, 370]);
  });

  it('what goes into a line lets the rows over it come down from where they were', () => {
    const its = page({ asked: 300, said: 100, words: 300 });
    its.gliding.toEnd(true);
    const asked = its.seenAt('asked');
    its.becomes({ asked: 300, words: 300 });
    its.gliding.toEnd(true);
    expect(its.seenAt('asked')).toBeCloseTo(asked, 1);
    for (let n = 0; n < 40; n += 1) frame();
    expect(its.seenAt('asked')).toBe(asked + 100);
  });

  it('on its way there from a screen away, a row that is measured meanwhile does not make it jump', () => {
    const its = page({ asked: 2000, words: 300 });
    its.gliding.toEnd(false);
    its.box.scrollTop -= 400;
    its.gliding.fromHere();
    frame();
    const at = its.box.scrollTop;
    its.becomes({ asked: 2000, words: 310 });
    its.gliding.toEnd(true);
    expect(Math.abs(its.box.scrollTop - at)).toBeLessThan(1);
  });

  it('seen for the first time it is at its end at once; someone who goes up has it let go of in the next frame', () => {
    const its = page({ asked: 300, words: 400 });
    its.gliding.toEnd(true);
    expect(its.box.scrollTop).toBe(300);
    its.becomes({ asked: 300, words: 500 });
    its.gliding.toEnd(true);
    frame();
    its.leaves();
    const at = its.box.scrollTop;
    frame();
    expect(its.box.scrollTop).toBe(at);
    expect(frames).toHaveLength(0);
  });
});
