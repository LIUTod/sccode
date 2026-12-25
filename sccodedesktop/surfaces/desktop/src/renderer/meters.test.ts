import { describe, expect, it } from 'vitest';

import type { Line } from './store.ts';

import { courseOf, keptCourse, metersOf, nearly, percent, purseOf, seconds, tokens, sharesOf } from './meters.ts';
import { setPrefs } from './prefs.ts';

let n = 0;
const model = (fields: Record<string, unknown>): Line => ({ kind: 'model', line: ++n, at: '2026-12-17T08:00:00Z', ...fields }) as Line;
const said = (): Line => ({ kind: 'said', line: ++n, at: '2026-12-17T08:00:00Z', who: 'person', text: 'hi' }) as Line;

describe('a session’s meters', () => {
  it('before any answer: an empty context and nothing else', () => {
    expect(metersOf([said()], 128_000)).toEqual({ context: { used: 0, window: 128_000 } });
  });

  it('the context is what the last question read and its answer wrote', () => {
    const lines = [model({ in: 900, cacheRead: 0, out: 100 }), model({ in: 200, cacheRead: 1000, cacheWrite: 50, out: 300 })];
    expect(metersOf(lines, 10_000).context).toEqual({ used: 1550, window: 10_000 });
  });

  it('set aside since the last question: the context is not known until the next one', () => {
    const forgot = (): Line => ({ kind: 'forgot', line: ++n, at: '2026-12-17T08:00:00Z', keep_from: n, note: 'handoff', by: 'agent' }) as Line;
    const lines = [model({ in: 9000, out: 100 }), forgot()];
    expect(metersOf(lines, 10_000).context).toEqual({ used: 0, window: 10_000, setAside: true });
    expect(metersOf([...lines, model({ in: 800, out: 50 })], 10_000).context).toEqual({ used: 850, window: 10_000 });
  });

  it('a handoff asked for and not written is known of until one is, also after the question that follows', () => {
    const forgot = (): Line => ({ kind: 'forgot', line: ++n, at: '2026-12-17T08:00:00Z', keep_from: n, note: 'handoff', by: 'agent' }) as Line;
    const lines = [model({ in: 9000, out: 100 }), model({ in: 9100, out: 10, handoff: true })];
    expect(metersOf(lines, 10_000).context).toEqual({ used: 9100, window: 10_000, missed: true });
    const after = [...lines, model({ in: 9200, out: 100 })];
    expect(metersOf(after, 10_000).context).toEqual({ used: 9300, window: 10_000, missed: true });
    expect(metersOf([...after, model({ in: 9300, out: 10, handoff: true }), forgot()], 10_000).context).toEqual({ used: 0, window: 10_000, setAside: true });
  });

  it('counted by length where the service said nothing, and marked so; never in place of what the service counted, nor in the speed or the cache share', () => {
    const near = model({ in: 700, out: 100, ms: 2000, estimated: true });
    expect(metersOf([near], 10_000)).toEqual({ context: { used: 800, window: 10_000, estimated: true } });
    const counted = model({ in: 100, cacheRead: 900, out: 100 });
    expect(metersOf([counted, near], 10_000)).toEqual({ context: { used: 1100, window: 10_000 }, hit: 0.9 });
    expect(metersOf([near, counted], 10_000).context).toEqual({ used: 1100, window: 10_000 });
    expect([nearly(800, true), nearly(800, undefined)]).toEqual(['约 800', '800']);
  });

  it('after an undo, as it was where the conversation went back to; a question that failed says nothing of it', () => {
    const turn = (of: number, after: number): Line => ({ kind: 'turn-start', line: ++n, at: '2026-12-17T08:00:00Z', n: of, after, by: 'person' }) as Line;
    const undo = (to: number): Line => ({ kind: 'undo', line: ++n, at: '2026-12-17T08:00:00Z', to, by: 'person' }) as Line;
    const lines = [turn(1, 0), model({ in: 900, out: 100 }), turn(2, 1), model({ in: 8000, out: 100 }), undo(1)];
    expect(metersOf(lines, 10_000).context).toEqual({ used: 1000, window: 10_000 });
    expect(metersOf([...lines, turn(3, 1), model({ finish: 'other' })], 10_000).context).toEqual({ used: 1000, window: 10_000 });
    expect(metersOf([...lines, undo(2)], 10_000).context).toEqual({ used: 8100, window: 10_000 });
    expect(metersOf([...lines, undo(0)], 10_000).context).toEqual({ used: 0, window: 10_000 });
  });

  it('turn by turn: how full it stood after each, one with no answer as the one before it, and where a handoff was written', () => {
    const turn = (of: number): Line => ({ kind: 'turn-start', line: ++n, at: '2026-12-17T08:00:00Z', n: of, after: of - 1, by: 'person' }) as Line;
    const forgot = (): Line => ({ kind: 'forgot', line: ++n, at: '2026-12-17T08:00:00Z', keep_from: n, note: 'handoff', by: 'agent' }) as Line;
    const lines = [turn(1), model({ in: 900, out: 100 }), turn(2), turn(3), model({ in: 8000, out: 100 }), forgot(), model({ in: 1900, out: 100 }), turn(4), forgot()];
    expect(courseOf(lines, [1, 2, 3, 4], 10_000)).toEqual([
      { n: 1, share: 0.1, handed: false },
      { n: 2, share: 0.1, handed: false },
      { n: 3, share: 0.2, handed: true },
      { n: 4, share: undefined, handed: true },
    ]);
  });

  it('turn by turn, in a session of three thousand: while one more runs, only an answer in it makes a new one, and only its own', () => {
    const turn = (of: number): Line => ({ kind: 'turn-start', line: ++n, at: '2026-12-17T08:00:00Z', n: of, after: of - 1, by: 'person' }) as Line;
    const result = (): Line => ({ kind: 'result', line: ++n, at: '2026-12-17T08:00:00Z', call: 'c', ok: true, text: '' }) as Line;
    const turns = Array.from({ length: 3000 }, (_, at) => at + 1);
    let lines = turns.flatMap((of) => [turn(of), model({ in: of, out: 10 })]);
    let course = keptCourse([], courseOf(lines, turns, 10_000));
    let [courses, drawn] = [0, 0];
    for (let step = 0; step < 40; step += 1) {
      lines = [...lines, step % 4 === 3 ? model({ in: 4000 + step, out: 10 }) : result()];
      const next = keptCourse(course, courseOf(lines, turns, 10_000));
      if (next !== course) courses += 1;
      drawn += next.filter((one, at) => one !== course[at]).length;
      course = next;
    }
    expect([courses, drawn]).toEqual([10, 10]);
    expect(course.at(-1)).toEqual({ n: 3000, share: 0.4049, handed: false });
  });

  it('the first output time is the last one reported; the speed leaves the wait out', () => {
    const lines = [model({ out: 100, ms: 3000, firstMs: 1000 }), model({ out: 300, ms: 3500, firstMs: 500 }), model({ in: 10 })];
    const meters = metersOf(lines, 1000);
    expect(meters.firstMs).toBe(500);
    // 400 tokens over 2 s + 3 s of writing.
    expect(meters.speed).toBe(80);
  });

  it('the speed follows the last few answers only', () => {
    const slow = Array.from({ length: 5 }, () => model({ out: 10, ms: 1000 }));
    const fast = Array.from({ length: 5 }, () => model({ out: 100, ms: 1000 }));
    expect(metersOf([...slow, ...fast], 1000).speed).toBe(100);
  });

  it('the cache share counts everything read in the session, and is absent when the service never says', () => {
    const lines = [model({ in: 1000, cacheRead: 0, out: 5 }), model({ in: 100, cacheRead: 900, out: 5 })];
    expect(metersOf(lines, 1000).hit).toBeCloseTo(0.45);
    expect(metersOf([model({ in: 1000, out: 5 })], 1000).hit).toBeUndefined();
  });

  it('shown as people read them', () => {
    expect([seconds(820), seconds(12_400), seconds(61_000)]).toEqual(['0.8 秒', '12 秒', '61 秒']);
    expect([percent(0), percent(0.004), percent(0.996), percent(1)]).toEqual([0, 0, 99, 100]);
  });

  it('token counts in the person’s language: whole below ten thousand, then in its own units', () => {
    expect([tokens(8339), tokens(57_349), tokens(128_000), tokens(30_000_000), tokens(123_456_789)]).toEqual(['8339', '5.7 万', '12.8 万', '3000 万', '1.2 亿']);
    setPrefs({ language: 'en' });
    expect([tokens(8339), tokens(57_349), tokens(128_000), tokens(1_234_567)]).toEqual(['8339', '57.3K', '128K', '1.2M']);
    setPrefs({ language: 'zh' });
  });

  it('the parts of the context add up to what the service counted; near, and without a count as they are', () => {
    expect(sharesOf([100, 300, 0], 8000)).toEqual([{ share: 0.25, tokens: 2000 }, { share: 0.75, tokens: 6000 }, { share: 0, tokens: 0 }]);
    expect(sharesOf([100, 300], 0).map((part) => part.tokens)).toEqual([100, 300]);
    expect(sharesOf([0, 0], 0)).toEqual([{ share: 0, tokens: 0 }, { share: 0, tokens: 0 }]);
  });
});

describe('the purse', () => {
  const budget = (to: { tokens: number; from: number } | null): Line => ({ kind: 'set', line: ++n, at: '2026-12-17T08:00:00Z', what: 'budget', to, by: 'person' }) as Line;

  it('is what the core stops at: this session since it was set, a question tried again with all it cost, and what was spent beside it', () => {
    const lines = [model({ in: 5000 })];
    lines.push(budget({ tokens: 1000, from: lines[0]!.line }), model({ in: 100, cacheRead: 200, out: 50, before: { tries: 1, in: 90, out: 10 } }));
    expect(purseOf(lines)).toEqual({ limit: 1000, spent: 450 });
    expect(purseOf(lines, 550)).toEqual({ limit: 1000, spent: 1000 });
    expect(purseOf([...lines, budget(null)], 550)).toEqual({ spent: 6000 });
  });
});
