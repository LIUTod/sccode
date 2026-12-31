/** How each turn went, from the record alone. */

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { Fact, Line } from '@sccode/home/format';

import { badly, badThings, outcomes, summary, TESTS } from './outcomes.ts';

type Draft = Fact extends infer F ? (F extends Fact ? Omit<F, 'at'> & { at?: string } : never) : never;
function record(...facts: Draft[]): Line[] {
  return facts.map((fact, line) => ({ at: '2026-12-17T09:00:00.000Z', ...fact, line }) as Line);
}
const start = (n: number, after: number, at = '2026-12-17T09:00:00.000Z'): Draft => ({ kind: 'turn-start', n, after, by: 'person', at });
const end = (n: number, reason: 'done' | 'stopped' | 'failed' = 'done', at = '2026-12-17T09:00:30.000Z', by?: 'person' | 'app'): Draft => ({ kind: 'turn-end', n, reason, at, ...(by === undefined ? {} : { by }) });
const shell = (id: string, command: string, ok: boolean, text?: string): Draft[] => [
  { kind: 'call', id, tool: 'shell', args: { command } },
  { kind: 'result', call: id, ok, ...(text === undefined ? {} : { text }) },
];

describe('a turn\'s outcome', () => {
  it('what it cost: tokens, time, calls; tests that ran and how the last one ended', () => {
    const [turn] = outcomes(
      record(
        start(1, 0),
        { kind: 'said', who: 'person', text: 'fix it' },
        { kind: 'model', in: 1000, out: 50, cacheRead: 200 },
        ...shell('c1.1', 'pnpm test', false),
        ...shell('c1.2', 'sed -i s/a/b/ x.ts', true),
        { kind: 'model', in: 1000, out: 20, before: { tries: 1, ms: 5, why: 'service', in: 80, out: 10, cacheRead: 20 } },
        ...shell('c1.3', 'cd web && npx vitest run', true),
        end(1),
      ),
    );
    expect(turn).toEqual({ turn: 1, after: 0, by: 'person', ended: 'done', undone: false, stopped: false, interjected: 0, tests: 'passed', tokens: 2380, input: 2300, cached: 220, ms: 30_000, calls: 3, refused: 0, failedCalls: 1, corrected: false });
  });

  it('the person stopped it or added words while it ran; a stop the app wrote (a crash) is not the person\'s', () => {
    const turns = outcomes(
      record(
        start(1, 0),
        { kind: 'said', who: 'person', text: 'go' },
        { kind: 'said', who: 'person', text: 'no, the other file', typedAt: '2026-12-17T09:00:10.000Z' },
        end(1, 'stopped', undefined, 'person'),
        start(2, 1),
        end(2, 'stopped', undefined, 'app'),
      ),
    );
    expect(turns.map((turn) => [turn.turn, turn.stopped, turn.interjected])).toEqual([
      [1, true, 1],
      [2, false, 0],
    ]);
  });

  it('undone: every ended turn the undo\'s target does not lead through, on any branch', () => {
    const lines = record(start(1, 0), end(1), start(2, 1), end(2), start(3, 2), end(3), { kind: 'undo', to: 1, by: 'person' }, start(4, 1), end(4), { kind: 'undo', to: 3, by: 'person' });
    expect(outcomes(lines).map((turn) => [turn.turn, turn.undone])).toEqual([
      [1, false],
      [2, true],
      [3, true],
      [4, true],
    ]);
  });

  it('refusals and failed calls count; a script\'s own calls are part of the call they came from', () => {
    const [turn] = outcomes(
      record(
        start(1, 0),
        { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: 'python fetch.py' } },
        { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' },
        { kind: 'call', id: 'c1.1.1', tool: 'web.fetch', args: {}, parent: 'c1.1' },
        { kind: 'result', call: 'c1.1.1', ok: false },
        { kind: 'result', call: 'c1.1', ok: true },
        { kind: 'call', id: 'c1.2', tool: 'shell', args: { command: 'git push' } },
        { kind: 'gate', call: 'c1.2', allow: false, by: 'person' },
        { kind: 'result', call: 'c1.2', ok: false },
        end(1),
      ),
    );
    expect([turn!.calls, turn!.refused, turn!.failedCalls]).toEqual([2, 1, 1]);
  });

  it('corrected: a turn the person said a correction in (as the notes have it)', () => {
    const turns = outcomes(record(start(1, 0), end(1), start(2, 1), end(2)), new Set([2]));
    expect(turns.map((turn) => turn.corrected)).toEqual([false, true]);
    expect(summary(turns).corrected).toBe(1);
  });

  it('a turn still running when the record ends says so', () => {
    expect(outcomes(record(start(1, 0)))[0]).toMatchObject({ turn: 1, ended: 'running', ms: 0 });
  });
});

describe('commands that run tests', () => {
  it('are recognised across the common tools, and not by the word alone', () => {
    for (const command of ['npm test', 'pnpm run test -- --watch=false', 'yarn test', 'npx vitest run', 'pytest -q', 'python -m pytest tests', 'cargo test', 'go test ./...', 'mvn -q test', './gradlew test', 'dotnet test', 'cd api && bundle exec rspec']) {
      expect([command, TESTS.test(command)]).toEqual([command, true]);
    }
    for (const command of ['echo test', 'cat test.txt', 'git commit -m "add tests"', 'ls tests/', 'node build.js']) {
      expect([command, TESTS.test(command)]).toEqual([command, false]);
    }
  });
});

describe('whose exit code a test command\'s result is', () => {
  it('piped, or followed by another command or `|| true`: the result is not the tests\' own, so it is unknown', () => {
    const tests = (command: string, ok: boolean) => outcomes(record(start(1, 0), ...shell('c1.1', command, ok), end(1)))[0]?.tests;
    expect(tests('pnpm test 2>&1 | tail -40', true)).toBe('unknown');
    expect(tests('pytest; echo done', true)).toBe('unknown');
    expect(tests('cargo test || true', true)).toBe('unknown');
    expect(tests('npm test > out.txt 2>&1', false)).toBe('failed');
    expect(tests('cd api && pnpm test 2>&1', true)).toBe('passed');
  });

  it('where another command decides it, the runner\'s own summary tells', () => {
    const tests = (text: string) => outcomes(record(start(1, 0), ...shell('c1.1', 'npm test 2>&1 | tail -20 && git status', true, text), end(1)))[0]?.tests;
    const all: readonly (readonly [string, string])[] = [
      ['ℹ tests 4\nℹ suites 0\nℹ pass 4\nℹ fail 0\nℹ cancelled 0', 'ℹ tests 4\nℹ pass 1\nℹ fail 3\nℹ cancelled 0'],
      ['# pass 12\n# fail 0', '# pass 0\n# fail 1'],
      [' Test Files  2 passed (2)\n      Tests  31 passed (31)', ' Test Files  1 failed | 1 passed (2)\n      Tests  1 failed | 30 passed (31)'],
      ['\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[32m8 passed\u001b[39m\u001b[22m (8)', '\u001b[2m      Tests \u001b[22m \u001b[1m\u001b[31m8 failed\u001b[39m\u001b[22m (8)'],
      ['Tests:       4 passed, 4 total', 'Tests:       1 failed, 3 passed, 4 total'],
      ['===== 4 passed in 0.12s =====', '===== 1 failed, 3 passed in 0.12s ====='],
      ['4 passed, 2 warnings in 1.02s', '2 errors in 0.31s'],
      ['Ran 4 tests in 0.001s\n\nOK', 'Ran 4 tests in 0.001s\n\nFAILED (failures=1)'],
      ['test result: ok. 4 passed; 0 failed; 0 ignored', 'test result: FAILED. 3 passed; 1 failed; 0 ignored'],
      ['ok  \texample.com/shop\t0.012s', '--- FAIL: TestRate (0.00s)\nFAIL\texample.com/shop\t0.012s'],
      ['  4 passing (12ms)', '  3 passing (12ms)\n  1 failing'],
      ['  4 passed (3.2s)', '  1 failed\n    a.spec.ts:3:1 › rate\n  3 passed (3.2s)'],
      ['Tests run: 4, Failures: 0, Errors: 0, Skipped: 0', 'Tests run: 4, Failures: 0, Errors: 1, Skipped: 0'],
      ['BUILD SUCCESSFUL in 2s', 'BUILD FAILED in 2s'],
      ['Passed!  - Failed:     0, Passed:     4, Skipped:     0', 'Failed!  - Failed:     1, Passed:     3, Skipped:     0'],
      ['Executed 4 tests, with 0 failures (0 unexpected)', 'Executed 4 tests, with 1 failure (0 unexpected)'],
      ['100% tests passed, 0 tests failed out of 4', '75% tests passed, 1 tests failed out of 4'],
      ['4 examples, 0 failures', '4 examples, 1 failure'],
      ['OK (4 tests, 8 assertions)', 'FAILURES!\nTests: 4, Assertions: 8, Failures: 1.'],
      ['ok | 4 passed | 0 failed (12ms)', 'FAILED | 3 passed | 1 failed (12ms)'],
    ];
    expect(all.map(([passed, failed]) => [passed, tests(passed), tests(failed)])).toEqual(all.map(([passed]) => [passed, 'passed', 'failed']));
    for (const nothing of ['', 'nothing to commit, working tree clean', '0 errors found while linting', 'the last job failed 3 times']) expect([nothing, tests(nothing)]).toEqual([nothing, 'unknown']);
  });

  it('gone on in the background: unknown until its end is told', () => {
    const begun = 'Running in the background as job c1.1. What it prints goes to x; you are told when it ends.\nSo far it printed:\n';
    const tests = (command: string, text: string, ...then: Draft[]) => outcomes(record(start(1, 0), ...shell('c1.1', command, true, text), ...then, end(1)))[0]?.tests;
    const told = (text: string): Draft => ({ kind: 'said', who: 'app', text });
    expect(tests('npm test', begun)).toBe('unknown');
    expect(tests('npm test', '...\n(still running after 120 s: it goes on in the background as job c1.1; its whole output is in x)')).toBe('unknown');
    expect(tests('npm test', begun, told('Background job c1.1 ended with exit code 0 after 190 s: npm test\nIts output is in x.'))).toBe('passed');
    expect(tests('npm test', begun, told('Background job c1.1 ended with exit code 1 after 190 s: npm test'))).toBe('failed');
    expect(tests('npm test | tail -3', begun, told('Background job c1.1 ended with exit code 0 after 190 s: npm test | tail -3\nIt ended with:\n# pass 3\n# fail 1'))).toBe('failed');
    expect(tests('npm test', begun, told('Background job c9.9 ended with exit code 0 after 3 s: npm run dev'))).toBe('unknown');
  });
});

describe('over many turns', () => {
  it('the totals the seed\'s trials are judged by', () => {
    const turns = outcomes(record(start(1, 0), ...shell('c1.1', 'pnpm test', true), end(1), start(2, 1), end(2, 'failed'), start(3, 2), ...shell('c3.1', 'pytest', false), end(3, 'stopped', undefined, 'person'), { kind: 'undo', to: 1, by: 'person' }));
    expect(summary(turns)).toEqual({ turns: 3, undone: 2, stopped: 1, interjected: 0, failed: 1, testsRan: 2, testsPassed: 1, tokens: 0, input: 0, cached: 0, corrected: 0 });
  });
});

describe('what went badly, counted as things and not as turns', () => {
  /** A record: a turn after a turn (`stop`: the person stopped it), and going back to one (a number). */
  const tale = (acts: readonly ('turn' | 'stop' | number)[]): Line[] => {
    let [n, after] = [0, 0];
    return record(
      ...acts.flatMap((act): Draft[] => {
        if (typeof act === 'number') return ((after = act), [{ kind: 'undo', to: act, by: 'person' }]);
        const made = [start((n += 1), after), end(n, act === 'stop' ? 'stopped' : 'done', undefined, 'person')];
        after = n;
        return made;
      }),
    );
  };
  const things = (acts: readonly ('turn' | 'stop' | number)[], ...corrected: number[]): [number, number][] => [...badThings(outcomes(tale(acts), new Set(corrected)))].sort(([a], [b]) => a - b);

  it('going back is one, over however many turns, at once or step by step; twice, with a turn between, is two', () => {
    expect(things(['turn', 'turn', 'turn', 'turn', 1])).toEqual([[2, 4], [3, 4], [4, 4]]);
    expect(things(['turn', 'turn', 'turn', 'turn', 3, 2, 1])).toEqual([[2, 4], [3, 4], [4, 4]]);
    expect(things(['turn', 'turn', 'turn', 1, 'turn', 'turn', 1])).toEqual([[2, 3], [3, 3], [4, 5], [5, 5]]);
  });

  it('a stop and the correction right after it are one; a turn between, or a stop of its own, and they are two', () => {
    expect(things(['turn', 'stop', 'turn'], 3)).toEqual([[2, 2], [3, 2]]);
    expect(things(['stop', 'turn', 'turn'], 3)).toEqual([[1, 1], [3, 3]]);
    expect(things(['stop', 'stop'], 2)).toEqual([[1, 1], [2, 2]]);
  });

  it('going back and the correction right after it are one; a turn between, and they are two', () => {
    expect(things(['turn', 'turn', 'turn', 1, 'turn'], 4)).toEqual([[2, 3], [3, 3], [4, 3]]);
    expect(things(['turn', 'turn', 1, 'turn', 'turn'], 4)).toEqual([[2, 2], [4, 4]]);
    // Stopped, taken back, and said right in the turn that came in its place: spoken of once.
    expect(things(['turn', 'stop', 1, 'turn'], 3)).toEqual([[2, 2], [3, 2]]);
    // Going back to where it stood takes nothing away: the correction is by itself.
    expect(things(['turn', 1, 'turn'], 2)).toEqual([[2, 2]]);
  });

  it('the turn a correction was said in went badly itself when it was stopped, or gone back from', () => {
    expect(things(['turn', 'stop', 'turn', 2], 3)).toEqual([[2, 2], [3, 3]]);
    expect(things(['turn', 'turn', 1, 'turn', 1], 3)).toEqual([[2, 2], [3, 3]]);
    expect(things(['turn', 'turn', 1, 'stop'], 3)).toEqual([[2, 2], [3, 3]]);
  });

  it('going back from a turn that was stopped or corrected is about that; what went badly further back is another thing', () => {
    expect(things(['turn', 'turn', 'stop', 1])).toEqual([[2, 3], [3, 3]]);
    expect(things(['turn', 'turn', 'turn', 'turn', 'turn', 1], 3, 5)).toEqual([[2, 5], [3, 3], [4, 5], [5, 5]]);
    // The same, at once or step by step.
    expect(things(['stop', 'turn', 'turn', 0])).toEqual([[1, 1], [2, 3], [3, 3]]);
    expect(things(['stop', 'turn', 'turn', 1, 0])).toEqual([[1, 1], [2, 3], [3, 3]]);
  });

  it('whatever comes later, there are never fewer; never more than the turns that went badly, and none without one', () => {
    const act = fc.oneof({ weight: 5, arbitrary: fc.constant('turn' as const) }, { weight: 2, arbitrary: fc.constant('stop' as const) }, { weight: 2, arbitrary: fc.nat(30) }, { weight: 2, arbitrary: fc.record({ note: fc.nat(30) }) });
    fc.assert(
      fc.property(fc.array(act, { maxLength: 30 }), fc.nat(15), (acts, from) => {
        const done: ('turn' | 'stop' | number)[] = [];
        const corrected = new Set<number>();
        let [turns, was, wasSeen] = [0, 0, 0];
        for (const one of acts) {
          // Going back to a turn there is, or to the beginning; a correction noted later, of any turn there was.
          if (typeof one === 'number') done.push(one % (turns + 1));
          else if (typeof one !== 'object') {
            turns += 1;
            done.push(one);
          } else if (turns > 0) corrected.add(1 + (one.note % turns));
          const all = outcomes(tale(done), corrected);
          const found = badThings(all);
          const count = new Set(found.values()).size;
          // A trial that could end early looks at the turns since it began.
          const seen = new Set([...found].filter(([turn]) => turn > from).map(([, thing]) => thing)).size;
          expect(count).toBeGreaterThanOrEqual(was);
          expect(seen).toBeGreaterThanOrEqual(wasSeen);
          expect([...found.keys()].sort((a, b) => a - b)).toEqual(all.filter((turn) => badly(turn).length > 0).map((turn) => turn.turn));
          for (const thing of found.values()) expect(found.get(thing)).toBe(thing);
          [was, wasSeen] = [count, seen];
        }
      }),
      { numRuns: 1000 },
    );
  });
});
