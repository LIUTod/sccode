import { describe, expect, it } from 'vitest';

import { judgeRedo, together, type RunCount } from './redo.ts';

const run = (steps: number, tokens: number, more: Partial<RunCount> = {}): RunCount => ({ steps, failed: 0, tokens, ms: 60_000, tests: 'passed', ...more });

describe('a task done again, without a skill and with it', () => {
  it('is better when it takes clearly less', () => {
    const { came, why } = judgeRedo([run(20, 90_000, { failed: 4 }), run(23, 104_000, { failed: 5 })], [run(9, 41_000), run(8, 38_000, { failed: 1 })]);
    expect(came).toBe('better');
    expect(why).toEqual(['tests passed in 2 of 2 without it, in 2 of 2 with it', 'failed steps 4, 5 → 0, 1: fewer', 'steps 20, 23 → 9, 8: fewer', 'tokens 90k, 104k → 41k, 38k: fewer']);
  });

  it('is worse when it takes clearly more', () => {
    expect(judgeRedo([run(8, 40_000), run(9, 43_000)], [run(15, 80_000), run(16, 84_000)]).came).toBe('worse');
  });

  it('is the same when the sides are no more apart than the runs of one side', () => {
    const { came, why } = judgeRedo([run(10, 50_000), run(20, 96_000)], [run(8, 40_000), run(10, 47_000)]);
    expect(came).toBe('same');
    expect(why).toContain('steps 10, 20 → 8, 10: no clear difference');
  });

  it('is the same when the sides are apart by less than a third, however alike the runs of each are', () => {
    expect(judgeRedo([run(20, 90_000), run(20, 90_000)], [run(16, 72_000), run(16, 72_000)]).came).toBe('same');
    expect(judgeRedo([run(20, 90_000), run(20, 90_000)], [run(15, 70_000), run(15, 70_000)]).came).toBe('same');
  });

  it('is the same when one count speaks for it and another against', () => {
    expect(judgeRedo([run(20, 50_000), run(21, 52_000)], [run(8, 90_000), run(9, 95_000)]).came).toBe('same');
  });

  it('is worse when tests that passed fail with it, however quick it was', () => {
    const { came, why } = judgeRedo([run(20, 90_000), run(21, 95_000)], [run(5, 20_000, { tests: 'failed' }), run(5, 21_000)]);
    expect(came).toBe('worse');
    expect(why).toEqual(['tests passed in 2 of 2 without it, in 1 of 2 with it (1 failed)']);
  });

  it('is worse when it does not come to its end with it', () => {
    const { came, why } = judgeRedo([run(20, 90_000), run(21, 95_000)], [run(40, 200_000, { unfinished: true }), run(20, 91_000)]);
    expect(came).toBe('worse');
    expect(why[0]).toBe('tests passed in 2 of 2 without it, in 1 of 2 with it (1 did not come to an end)');
  });

  it('is better when the tests failed each time without it and passed each time with it, whatever it took', () => {
    expect(judgeRedo([run(9, 40_000, { tests: 'failed' }), run(9, 40_000, { unfinished: true })], [run(20, 90_000), run(22, 97_000)]).came).toBe('better');
    // Once out of two may be chance.
    expect(judgeRedo([run(9, 40_000, { tests: 'failed' }), run(9, 40_000)], [run(9, 41_000), run(9, 40_000)]).came).toBe('same');
  });

  it('is not better for having left the tests out', () => {
    const { came, why } = judgeRedo([run(20, 90_000), run(21, 95_000)], [run(5, 20_000, { tests: 'none' }), run(5, 21_000, { tests: 'none' })]);
    expect(came).toBe('same');
    expect(why[0]).toBe('tests passed in 2 of 2 without it, in 0 of 2 with it (2 ran none)');
  });

  it('is not worse for what it took to run the tests, where more of its runs passed them', () => {
    const none = { tests: 'none' } as const;
    const { came, why } = judgeRedo([run(6, 40_000, none), run(6, 41_000, none)], [run(9, 60_000), run(9, 61_000)]);
    expect(came).toBe('same');
    expect(why).toEqual(['tests passed in 0 of 2 without it (2 ran none), in 2 of 2 with it', 'failed steps 0, 0 → 0, 0: no clear difference', 'steps 6, 6 → 9, 9: more', 'tokens 40k, 41k → 60k, 61k: more', 'more of its runs passed the tests, so more is no harm']);
    expect(judgeRedo([run(6, 40_000), run(6, 41_000, { tests: 'failed' })], [run(9, 60_000), run(9, 61_000)]).came).toBe('same');
    // As many passed without it: then it only took more.
    expect(judgeRedo([run(6, 40_000), run(6, 41_000, none)], [run(9, 60_000), run(9, 61_000, none)]).came).toBe('worse');
  });

  it('is not worse for tests that failed with it where none were run without it: no one looked there', () => {
    const none = { tests: 'none' } as const;
    const failed = { tests: 'failed' } as const;
    const without = [run(6, 40_000, none), run(6, 41_000, none)];
    const { came, why } = judgeRedo(without, [run(9, 60_000, failed), run(9, 61_000)]);
    expect(came).toBe('same');
    expect(why).toEqual(['tests passed in 0 of 2 without it (2 ran none), in 1 of 2 with it (1 failed)', 'whether they would have failed without it as well is not known']);
    expect(judgeRedo(without, [run(20, 150_000, failed), run(20, 150_000, failed)]).came).toBe('same');
    // Nor better, however little it took.
    expect(judgeRedo(without, [run(2, 10_000, failed), run(2, 10_000, failed)]).came).toBe('same');
    expect(judgeRedo(without, [run(2, 10_000, failed), run(2, 10_000)]).came).toBe('same');
    // Looked at once without it, they count.
    expect(judgeRedo([run(6, 40_000, none), run(6, 41_000)], [run(9, 60_000, failed), run(9, 61_000)]).came).toBe('worse');
    // Not coming to its end is worse with tests and without.
    expect(judgeRedo(without, [run(9, 60_000, { ...failed, unfinished: true }), run(9, 61_000)]).came).toBe('worse');
    expect(judgeRedo(without, [run(9, 60_000, { ...none, unfinished: true }), run(9, 61_000)], { opened: false }).came).toBe('worse');
    expect(judgeRedo(without, [run(9, 60_000, failed), run(9, 61_000)], { opened: false }).came).toBe('same');
  });

  it('is judged by its counts where neither side has tests', () => {
    const none = { tests: 'none' } as const;
    const { came, why } = judgeRedo([run(20, 90_000, none), run(21, 95_000, none)], [run(8, 38_000, none), run(9, 40_000, none)]);
    expect(came).toBe('better');
    expect(why[0]).toBe('no test result');
  });

  it('counts only the runs that went right: one that broke off early is not a quick one', () => {
    expect(judgeRedo([run(20, 90_000), run(3, 9_000, { tests: 'failed' })], [run(19, 88_000), run(4, 9_000, { tests: 'failed' })]).came).toBe('same');
    const failed = { tests: 'failed' } as const;
    expect(judgeRedo([run(20, 90_000, failed), run(20, 90_000, failed)], [run(5, 20_000, failed), run(5, 20_000, failed)]).came).toBe('same');
  });

  it('owes nothing to a skill that was never opened: only how it ended counts', () => {
    const [slow, quick] = [[run(20, 90_000), run(21, 95_000)], [run(8, 38_000), run(9, 40_000)]];
    expect(judgeRedo(slow, quick, { opened: false }).came).toBe('same');
    expect(judgeRedo(quick, slow, { opened: false }).came).toBe('same');
    expect(judgeRedo(quick, slow, { opened: false }).why).toContain('the skill was opened in none of the runs with it');
    expect(judgeRedo(quick, [run(8, 38_000, { tests: 'failed' }), run(9, 40_000)], { opened: false }).came).toBe('worse');
  });

  it('says nothing where one side has no run', () => {
    expect(judgeRedo([], [run(8, 38_000)])).toEqual({ came: 'same', why: ['not judged: one side has no run'], open: true });
  });

  it('does not judge sides of different numbers of runs', () => {
    expect(judgeRedo([run(7, 36_000)], [run(3, 13_000), run(2, 12_500)])).toEqual({ came: 'same', why: ['not judged: 1 run without it and 2 with it'], open: true });
    expect(judgeRedo([run(7, 36_000), run(7, 36_000)], [run(3, 13_000, { tests: 'failed' })])).toEqual({ came: 'same', why: ['not judged: 2 runs without it and 1 with it'], open: true });
  });

  it('does not judge one run a side, neither for the skill nor against it', () => {
    const open = { came: 'same', why: ['not judged: one run a side'], open: true };
    for (const [without, withIt] of [
      [run(12, 80_000), run(7, 50_000)],
      [run(12, 80_000, { tests: 'failed' }), run(12, 80_000)],
      [run(7, 50_000), run(12, 80_000)],
      [run(7, 50_000), run(7, 50_000, { tests: 'failed' })],
      [run(7, 50_000), run(7, 50_000, { unfinished: true })],
    ] as const) for (const about of [{}, { opened: false }, { other: true }]) expect(judgeRedo([without], [withIt], about)).toEqual(open);
    expect(judgeRedo([run(12, 80_000), run(12, 80_000)], [run(7, 50_000), run(7, 50_000)])).not.toHaveProperty('open');
  });

  it('on a task the skill is not about, it can only do harm', () => {
    const [slow, quick] = [[run(20, 90_000), run(21, 95_000)], [run(8, 38_000), run(9, 40_000)]];
    const { came, why } = judgeRedo(slow, quick, { other: true });
    expect(came).toBe('same');
    expect(why).toContain('steps 20, 21 → 8, 9: fewer');
    expect(why.at(-1)).toBe('the skill is not about this task, so less is no gain');
    const failed = [run(9, 40_000, { tests: 'failed' }), run(9, 40_000, { tests: 'failed' })];
    expect(judgeRedo(failed, [run(9, 40_000), run(9, 40_000)]).came).toBe('better');
    expect(judgeRedo(failed, [run(9, 40_000), run(9, 40_000)], { other: true }).came).toBe('same');
    expect(judgeRedo(quick, slow, { other: true }).came).toBe('worse');
    expect(judgeRedo(quick, [run(8, 38_000, { tests: 'failed' }), run(9, 40_000)], { other: true }).came).toBe('worse');
    expect(together([judgeRedo(slow, quick, { other: true }).came])).toBe('same');
  });

  it('the runs of a real model at one task, against a skill that helps, one out of date, and one with nothing for it', () => {
    const without = [run(10, 86_314), run(8, 72_967)];
    expect(judgeRedo(without, [run(4, 23_284), run(6, 29_444)]).came).toBe('better');
    expect(judgeRedo(without, [run(16, 120_877, { failed: 1 }), run(26, 196_345, { failed: 2 })]).came).toBe('worse');
    expect(judgeRedo(without, [run(12, 112_972, { failed: 1 }), run(7, 45_539, { failed: 1, tests: 'failed' })]).came).toBe('worse');
    // Another task, which the one out of date is not about; the last run of it was not to be paid for.
    const none = { tests: 'none' } as const;
    expect(judgeRedo([run(7, 36_046, none)], [run(3, 13_189, none), run(2, 12_532, none)], { other: true }).came).toBe('same');
  });
});

describe('several tasks', () => {
  it('are better when one is and none is worse', () => {
    expect(together(['better', 'same'])).toBe('better');
    expect(together(['better', 'worse'])).toBe('worse');
    expect(together(['same', 'same'])).toBe('same');
    expect(together([])).toBe('same');
  });
});

/** Numbers that look like chance and are the same each time. */
function chance(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 2 ** 32;
  };
}

/**
 * How often a skill is called better and worse, that takes `share` of the work: over many made-up tasks of `runs` runs a
 * side. The spread is the one of the bench's tasks run three times each (tools/bench): steps by 16% of their mean, tokens
 * by 20%, much of it together; one failed step to a run, and tests that fail by themselves once in 25 runs.
 */
function called(runs: number, share: number, tasks = 20_000): { readonly better: number; readonly worse: number } {
  const next = chance(7);
  const normal = (): number => Math.sqrt(-2 * Math.log(1 - next())) * Math.cos(2 * Math.PI * next());
  const failures = (expected: number): number => {
    let count = 0;
    for (let left = next(); left > Math.exp(-expected); left *= next()) count += 1;
    return count;
  };
  const one = (of: number): RunCount => {
    const long = normal();
    return run(Math.max(1, Math.round(14 * of * (1 + 0.16 * long))), Math.max(1, 100_000 * of * (1 + 0.2 * (0.8 * long + 0.6 * normal()))), { failed: failures(of), tests: next() < 0.04 ? 'failed' : 'passed' });
  };
  const side = (of: number): RunCount[] => Array.from({ length: runs }, () => one(of));
  const count = { better: 0, same: 0, worse: 0 };
  for (let task = 0; task < tasks; task += 1) count[judgeRedo(side(1), side(share)).came] += 1;
  return { better: count.better / tasks, worse: count.worse / tasks };
}

describe('what the judgement can tell', () => {
  it.each([
    [2, 0.05, 0.14, 0.55, 0.87, 0.7],
    [3, 0.01, 0.12, 0.45, 0.83, 0.61],
  ])('with %i runs a side, these are the numbers said', (runs, better, worse, third, half, more) => {
    const near = (is: number, said: number): void => expect(Math.abs(is - said), `${String(is)}, said ${String(said)}`).toBeLessThan(0.012);
    near(called(runs, 1).better, better);
    near(called(runs, 1).worse, worse);
    near(called(runs, 2 / 3).better, third);
    near(called(runs, 0.5).better, half);
    near(called(runs, 1.5).worse, more);
  });

  it('with one run a side, nothing is said of any', () => {
    for (const share of [0.5, 1, 1.5]) expect(called(1, share, 200)).toEqual({ better: 0, worse: 0 });
  });
});
