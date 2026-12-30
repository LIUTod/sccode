import { afterEach, describe, expect, it, vi } from 'vitest';

import { clear, lineTo, stageLines, type Shape } from './stagelines.ts';

/** Lines the page draws itself, and only the light on them here: as in a conversation (`crewtree.tsx`). */
const TREE: Shape = { lead: '.crew-head', node: 'branch', row: '.branch-row', ink: '.crew-ink', glow: '.limb-glow', inset: 15, bend: 6, way: 'down', bare: true };
const lead = { x: 400, y: 0, w: 264, h: 52 };
const gaps = (points: readonly (readonly [number, number])[]): number => Math.max(...points.slice(1).map(([x, y], n) => Math.hypot(x - points[n]![0], y - points[n]![1])));

describe('a line from the agent to a card', () => {
  it('goes from under the agent to the top of the card, without a break, wherever the card stands', () => {
    for (const x of [0, 300, 428, 431, 440, 900]) {
      const points = lineTo('across', lead, { x, y: 96, w: 208, h: 204 });
      expect(points[0]).toEqual([532, 52]);
      expect(points.at(-1)).toEqual([x + 104, 96]);
      expect(gaps(points)).toBeLessThan(3);
      expect(points.every(([, y]) => y >= 52 && y <= 96)).toBe(true);
    }
  });
  it('under each other: down from the agent and in at the middle of the card', () => {
    const points = lineTo('down', { ...lead, x: 16 }, { x: 68, y: 200, w: 400, h: 104 });
    expect([points[0], points.at(-1)]).toEqual([[42, 52], [68, 252]]);
    expect(gaps(points)).toBeLessThan(3);
  });
  it('closer together where the rows are lower: from where they say, with a smaller bend', () => {
    const points = lineTo('down', { x: 0, y: 0, w: 600, h: 36 }, { x: 24, y: 36, w: 570, h: 28 }, TREE);
    expect([points[0], points.at(-1)]).toEqual([[15, 36], [24, 50]]);
    expect(gaps(points)).toBeLessThan(3);
  });
});

/** A stage under Node: its cards stand where they are put, and it counts how often that is asked. */
class Element_ {
  readonly dataset: Record<string, string> = {};
  readonly shone: string[] = [];
  readonly glow = { style: { setProperty: () => undefined }, animate: () => void this.shone.push('lit') };
  box: { left: number; top: number; width: number; height: number };
  constructor(left: number, top: number, width: number, height: number) {
    this.box = { left, top, width, height };
  }
  getBoundingClientRect(): Element_['box'] {
    asked += 1;
    return this.box;
  }
  /** Its first row, where it opens under that. */
  row: Element_ | null = null;
  querySelector(which: string): unknown {
    return which.endsWith('-row') ? this.row : this.glow;
  }
}
let asked = 0;
let inks = 0;
let frames: ((now: number) => void)[] = [];
let now = 0;
const heard = { sizes: () => undefined as void, sight: (_seen: boolean) => undefined as void, page: [] as { of: unknown; tell: () => void }[] };
/** The end of what is drawn of each line in the last frame, and the colours the halo of a light goes through. */
let ends: (readonly [number, number])[] = [];
let halo: string[] = [];
const pen = new Proxy({} as Record<string, unknown>, {
  get: (_, name) => (name === 'clearRect' ? () => void ([ends, halo] = [[], []]) : name === 'stroke' ? (path?: { last: readonly (readonly [number, number])[] }) => void (path !== undefined && ends.push(...path.last)) : () => ({ addColorStop: (_at: number, color: string) => void halo.push(color) })),
  set: () => true,
});
function staged(count: number, shape?: Shape) {
  const root = { hasAttribute: () => false };
  const lead = new Element_(16, 16, 344, 52);
  const cards = Array.from({ length: count }, (_, n) => Object.assign(new Element_(68, 100 + n * 60, 800, 52), { dataset: { [shape?.node ?? 'node']: `s${String(n)}`, state: 'busy' } as Record<string, string> }));
  const canvas = Object.assign(new EventTarget(), { width: 0, height: 0, style: {}, getContext: () => pen, getBoundingClientRect: () => stage.getBoundingClientRect() });
  const stage = Object.assign(new Element_(0, 0, 900, 1000), {
    dataset: { way: 'down' },
    isConnected: true,
    ownerDocument: { defaultView: { devicePixelRatio: 1 } },
    querySelector: (which: string) => (which === (shape?.ink ?? 'canvas') ? canvas : which === (shape?.lead ?? '.st-lead') ? lead : null),
    querySelectorAll: (which: string) => (which === `[data-${shape?.node ?? 'node'}]` ? cards : [...cards, lead]),
  });
  vi.stubGlobal('document', { documentElement: root, visibilityState: 'visible' });
  vi.stubGlobal('performance', { now: () => now });
  vi.stubGlobal('CSS', { escape: (text: string) => text });
  vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: false }));
  vi.stubGlobal('getComputedStyle', () => ((inks += 1), { color: 'a', textDecorationColor: 'rgb(1, 2, 3)', outlineColor: 'c' }));
  vi.stubGlobal('requestAnimationFrame', (act: (now: number) => void) => frames.push(act));
  vi.stubGlobal('cancelAnimationFrame', () => void (frames = []));
  vi.stubGlobal('Path2D', class { last: (readonly [number, number])[] = []; moveTo(x: number, y: number) { this.last.push([x, y]); } lineTo(x: number, y: number) { this.last[this.last.length - 1] = [x, y]; } });
  vi.stubGlobal('ResizeObserver', class { constructor(tell: () => void) { heard.sizes = tell; } observe() {} disconnect() {} });
  vi.stubGlobal('IntersectionObserver', class { constructor(tell: (all: readonly { isIntersecting: boolean }[]) => void) { heard.sight = (seen) => tell([{ isIntersecting: seen }]); } observe() {} disconnect() {} });
  vi.stubGlobal('MutationObserver', class { readonly tell: () => void; constructor(tell: () => void) { this.tell = tell; } observe(of: unknown) { heard.page.push({ of, tell: this.tell }); } disconnect() {} });
  [asked, inks, now, frames, heard.page, ends] = [0, 0, 0, [], [], []];
  const lines = stageLines(stage as unknown as HTMLElement, shape);
  /** So many frames of the screen, those that were asked for drawn. */
  const pass = (many: number): number => {
    let drawn = 0;
    for (let n = 0; n < many; n += 1) {
      now += 16;
      const due = frames;
      frames = [];
      for (const act of due) act(now);
      drawn += due.length;
    }
    return drawn;
  };
  return { lines, stage, lead, cards, pass, changed: (of: unknown) => heard.page.forEach((one) => one.of === of && one.tell()), root };
}
/** Lights run without end, as with many sessions at work. */
const running = (its: ReturnType<typeof staged>, many: number): number => {
  let drawn = 0;
  for (let n = 0; n < many; n += 20) {
    for (const card of its.cards) its.lines.light(card.dataset['node']!);
    drawn += its.pass(20);
  }
  return drawn;
};

describe('a light', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('fades out in its own colour: by way of black it would end in a grey ring on a light ground', () => {
    const its = staged(1);
    its.pass(1);
    its.lines.light('s0');
    its.pass(10);
    expect(halo).toEqual(['rgb(1, 2, 3)', 'rgba(1, 2, 3, 0)']);
  });
  it('is not drawn where it is not seen; one on its way ends there, and is not run again as the lines are seen anew', () => {
    const its = staged(2);
    its.pass(1);
    its.lines.light('s0');
    its.pass(10);
    heard.sight(false);
    expect(its.pass(20)).toBe(0);
    its.lines.light('s1');
    its.lines.draw();
    expect(its.pass(20)).toBe(0);
    heard.sight(true);
    expect([its.pass(20), ends, halo]).toEqual([1, [[68, 126], [68, 186]], []]);
  });
  it('lights what it comes to once, also where no frame could be drawn as it came', () => {
    const its = staged(2);
    its.pass(1);
    its.lines.light('s0');
    its.pass(80);
    expect(its.cards.map(({ shone }) => shone.length)).toEqual([1, 0]);
    its.lines.light('s1');
    its.pass(10);
    now += 900;
    its.pass(2);
    expect(its.cards.map(({ shone }) => shone.length)).toEqual([1, 1]);
  });
  it('one that sets out later than now', () => {
    const its = staged(1);
    its.pass(1);
    its.lines.light('s0', false, 160);
    its.pass(9);
    expect(halo).toEqual([]);
    its.pass(4);
    expect(halo).toHaveLength(2);
  });
  it('on lines the page draws itself: the light alone, a frame only while it is there, and none for a tree that is not seen', () => {
    const its = staged(2, TREE);
    // Until it is known whether it is seen.
    its.lines.light('s1');
    expect(its.pass(5)).toBe(0);
    heard.sight(true);
    expect([its.pass(20), ends, halo.length]).toEqual([20, [], 2]);
    // As long as it is on its way, and once more to take it away.
    expect(its.pass(100)).toBeLessThanOrEqual(34);
    expect(halo).toEqual([]);
    its.lines.draw();
    heard.sizes();
    its.changed(its.root);
    its.changed(its.stage);
    expect(its.pass(20)).toBe(0);
    // Out of view on its way it is no longer there when the tree is seen again.
    its.lines.light('s0');
    its.pass(10);
    heard.sight(false);
    its.lines.light('s1');
    expect(its.pass(20)).toBe(0);
    heard.sight(true);
    expect([its.pass(20), halo]).toEqual([1, []]);
  });
  it('a colour with nothing left of it, however it is written', () => {
    expect(['rgb(1, 2, 3)', 'rgba(1, 2, 3, 0.62)', 'color(srgb 0.1 0.2 0.3)', 'color(srgb 0.1 0.2 0.3 / 0.62)', 'oklch(0.7 0.1 250 / 0.5)'].map(clear)).toEqual(['rgba(1, 2, 3, 0)', 'rgba(1, 2, 3, 0)', 'color(srgb 0.1 0.2 0.3 / 0)', 'color(srgb 0.1 0.2 0.3 / 0)', 'oklch(0.7 0.1 250 / 0)']);
  });
});

describe('where the cards stand is asked only when that changed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('once for a hundred frames in which nothing moved, and the inks once', () => {
    const its = staged(12);
    its.pass(1);
    [asked, inks] = [0, 0];
    expect(running(its, 100)).toBe(100);
    expect(asked).toBeLessThanOrEqual(14);
    expect(inks).toBeLessThanOrEqual(1);
  });
  it('a card that grew moves the lines of those under it in the same frame', () => {
    const its = staged(3);
    running(its, 20);
    its.cards[0]!.box = { ...its.cards[0]!.box, height: 112 };
    its.cards[1]!.box = { ...its.cards[1]!.box, top: 220 };
    heard.sizes();
    expect(ends).toEqual([[68, 156], [68, 246], [68, 246]]);
    // Heard of between two frames, it is drawn once more and not twice as often from there on.
    for (const card of its.cards) its.lines.light(card.dataset['node']!);
    expect(its.pass(10)).toBe(10);
  });
  it('the line to one that is open ends at its first row', () => {
    const its = staged(2);
    its.cards[0]!.box = { ...its.cards[0]!.box, height: 240 };
    its.cards[0]!.row = new Element_(68, 100, 800, 56);
    its.pass(1);
    expect(ends).toEqual([[68, 128], [68, 186]]);
  });
  it('cards that change their places, one more, one less, and the tree turned on its side are seen', () => {
    const its = staged(3);
    running(its, 20);
    [its.cards[0]!.box, its.cards[2]!.box] = [its.cards[2]!.box, its.cards[0]!.box];
    its.cards.reverse();
    its.changed(its.stage);
    its.pass(1);
    expect(ends.map(([, y]) => y)).toEqual([126, 186, 246]);
    its.cards.pop();
    its.changed(its.stage);
    its.pass(1);
    expect(ends).toHaveLength(2);
    its.stage.dataset['way'] = 'across';
    its.changed(its.stage);
    its.pass(1);
    expect(ends).toEqual([[468, 100], [468, 160]]);
  });
  it('what changes on a card alone, or the look of the page, is drawn without asking where it stands', () => {
    const its = staged(2);
    running(its, 20);
    asked = 0;
    its.changed(its.root);
    its.pass(1);
    expect([asked, inks]).toEqual([0, 2]);
  });
  it('at rest nothing is drawn, and as it begins again it is asked anew', () => {
    const its = staged(2);
    running(its, 20);
    its.pass(100);
    expect(its.pass(100)).toBe(0);
    its.cards[1]!.box = { ...its.cards[1]!.box, top: 300 };
    its.lines.draw();
    its.pass(1);
    expect(ends.at(-1)).toEqual([68, 326]);
  });
});
