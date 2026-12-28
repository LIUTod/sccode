import { describe, expect, it } from 'vitest';

import { tracking, type TrackStep, type TrackTurn } from '@sccode/session/track';
import { transcript } from '@sccode/session/transcript';

import { aboutOf, cellsOf, drawnFor, failsOf, marksOf, MINUTE, spanOf, waitingOf } from './stagetrack.ts';
import { seenAs, stateOf } from './stepview.ts';
import type { Line } from './store.ts';

const S = 1000;
const step = (id: string, tool: string, at: number, to?: number, more: Partial<TrackStep> = {}): TrackStep => ({ id, tool, at: at * S, ...(to === undefined ? {} : { to: to * S }), ...more });
const turn = (from: number, to: number | undefined, ...steps: TrackStep[]): TrackTurn => ({ n: 1, from: from * S, ...(to === undefined ? {} : { to: to * S }), steps });
const seen = (turns: readonly TrackTurn[], more: Partial<Parameters<typeof cellsOf>[1]> = {}) =>
  cellsOf(turns, { since: 0, least: 0, now: 100 * S, ...more }).map(({ ink, from, to, steps }) => [ink, from / S, to === undefined ? undefined : to / S, steps.map((one) => one.id).join('')]);

describe('the cells of a session', () => {
  it('a step from when it began to when it ended, what lies between is the model at work', () => {
    expect(seen([turn(0, 40, step('a', 'read', 5, 10), step('b', 'shell', 20, 30))])).toEqual([['thought', 0, 5, ''], ['saw', 5, 10, 'a'], ['thought', 10, 20, ''], ['ran', 20, 30, 'b'], ['thought', 30, 40, '']]);
  });
  it('side by side the one that stands out most; those of one ink that touch are one cell', () => {
    expect(seen([turn(0, 40, step('a', 'read', 0, 30), step('b', 'edit', 10, 20), step('c', 'read', 30, 40))])).toEqual([['saw', 0, 10, 'a'], ['ran', 10, 20, 'ab'], ['saw', 20, 40, 'ac']]);
  });
  it('what goes on is a cell of its own, from its first moment, whatever came before', () => {
    expect(seen([turn(90, undefined, step('a', 'read', 95, 99), step('b', 'shell', 99))])).toEqual([['thought', 90, 95, ''], ['saw', 95, 99, 'a'], ['ran', 99, undefined, 'b']]);
    expect(seen([turn(90, undefined, step('a', 'read', 95, 99))])).toEqual([['thought', 90, 95, ''], ['saw', 95, 99, 'a'], ['thought', 99, undefined, '']]);
    expect(seen([turn(100, undefined)])).toEqual([['thought', 100, undefined, '']]);
    // One that began with others still at work begins there.
    expect(seen([turn(90, undefined, step('a', 'read', 92), step('b', 'shell', 96))])).toEqual([['thought', 90, 92, ''], ['saw', 92, 96, 'a'], ['ran', 96, undefined, 'ab']]);
  });
  it('waiting for the person now: from when it was asked; a wait that is over leaves its room', () => {
    expect(seen([turn(0, undefined, step('a', 'read', 0, 10), step('b', 'shell', 20, undefined, { held: [[20 * S]] }))], { waits: 20 * S })).toEqual([['saw', 0, 10, 'a'], ['thought', 10, 20, ''], ['waits', 20, undefined, 'b']]);
    expect(seen([turn(0, 60, step('b', 'shell', 20, 60, { held: [[20 * S, 40 * S]] }))])).toEqual([['thought', 0, 20, ''], ['ran', 40, 60, 'b']]);
    // While it goes on, too, from the first moment it is known.
    const on = turn(0, undefined, step('b', 'shell', 20, undefined, { held: [[20 * S, 40 * S]] }));
    expect(seen([on])).toEqual([['thought', 0, 20, ''], ['ran', 40, undefined, 'b']]);
    expect(seen([on], { now: 40 * S })).toEqual([['thought', 0, 20, ''], ['ran', 40, undefined, 'b']]);
    // One that made several calls is at work around the wait; one that was refused never was.
    expect(seen([turn(0, 60, step('b', 'shell', 20, 60, { held: [[30 * S, 40 * S], [35 * S, 50 * S]] }))])).toEqual([['thought', 0, 20, ''], ['ran', 20, 30, 'b'], ['ran', 50, 60, 'b']]);
    expect(seen([turn(0, 60, step('b', 'shell', 20, 50, { held: [[20 * S, 50 * S]] }))])).toEqual([['thought', 0, 20, ''], ['thought', 50, 60, 'b']]);
  });
  it('one of which nothing is decided is not at work', () => {
    expect(seen([turn(0, undefined, step('a', 'read', 0, 10), step('b', 'shell', 20, undefined, { held: [[20 * S]] }))])).toEqual([['saw', 0, 10, 'a'], ['thought', 10, undefined, '']]);
  });
  it('too short to be seen they are drawn together, as what took longest; nothing is joined over a wait, or from turn to turn', () => {
    const quick = turn(0, 50, step('a', 'read', 1, 3), step('b', 'shell', 4, 5), step('c', 'read', 5, 8), step('d', 'shell', 20, 50));
    expect(seen([quick], { least: 6 * S })).toEqual([['saw', 0, 8, 'abc'], ['thought', 8, 20, ''], ['ran', 20, 50, 'd']]);
    expect(seen([turn(0, 2, step('a', 'read', 0, 2)), { ...turn(30, 32, step('b', 'read', 30, 32)), n: 2 }], { least: 10 * S })).toEqual([['saw', 0, 2, 'a'], ['saw', 30, 32, 'b']]);
  });
  it('one that took no time is in the cell it stands in', () => {
    expect(seen([turn(0, 10, step('a', 'read', 4, 4))])).toEqual([['thought', 0, 10, 'a']]);
  });
  it('what is said of one: its step and how long that took of it; of several the longest that gave it its ink, and how long all of them took', () => {
    const said = (steps: readonly TrackStep[], least = 0, more: Partial<Parameters<typeof cellsOf>[1]> = {}) =>
      cellsOf([turn(0, more.now === undefined ? 100 : undefined, ...steps)], { since: 0, least: least * S, now: 100 * S, ...more }).map((cell) => {
        const { step: one, ms } = aboutOf(cell, more.now ?? 100 * S);
        return [cell.ink, one?.id, ms / S];
      });
    // A read of no time in the middle of what the model thought is not what took that long.
    expect(said([step('a', 'read', 50, 50)])).toEqual([['thought', undefined, 100]]);
    // Four seconds of six were the command, too short for a cell of its own.
    expect(said([step('a', 'shell', 0, 4), step('b', 'read', 6, 100)], 6)).toEqual([['ran', 'a', 4], ['saw', 'b', 94]]);
    expect(said([step('a', 'shell', 0, 4), step('b', 'shell', 5, 6), step('c', 'read', 6, 100)], 6)).toEqual([['ran', 'a', 6], ['saw', 'c', 94]]);
    // Side by side with a longer one that only looked; and one that goes on, whose wait is over.
    expect(said([step('a', 'read', 0, 100), step('b', 'edit', 10, 20)]).at(1)).toEqual(['ran', 'b', 10]);
    expect(said([step('a', 'shell', 0, undefined, { held: [[0, 90 * S]] })], 0, { now: 100 * S })).toEqual([['ran', 'a', 10]]);
  });
  it('a record cut off has no end of its own: it ends where the session did', () => {
    expect(seen([turn(0, undefined, step('a', 'shell', 5))], { over: 9 * S })).toEqual([['thought', 0, 5, ''], ['ran', 5, 9, 'a']]);
  });
  it('only what is in sight; what began before is cut off there', () => {
    expect(seen([turn(0, 10, step('a', 'read', 0, 10)), { ...turn(20, 60, step('b', 'shell', 20, 60)), n: 2 }], { since: 40 * S })).toEqual([['ran', 40, 60, 'b']]);
  });
  it('a long turn is worked out at once', () => {
    const many = Array.from({ length: 4000 }, (_, n) => step(String(n), n % 3 === 0 ? 'shell' : 'read', n, n + 0.5));
    const from = performance.now();
    expect(cellsOf([turn(0, 4000, ...many)], { since: 0, least: 60 * S, now: 4000 * S }).length).toBeLessThanOrEqual(67);
    expect(performance.now() - from).toBeLessThan(200);
  });
  it('failures by when they were, those too near each other told once', () => {
    const bad = { failed: true as const };
    expect(failsOf([turn(0, 90, step('a', 'shell', 1, 10, bad), step('b', 'shell', 11, 12, bad), step('c', 'shell', 20, 50, bad), step('d', 'shell', 50, 51))], 5 * S, 5 * S)).toEqual([10 * S, 50 * S]);
  });
});

/** Facts as the lines of a record, each at its second. */
const linesOf = (...facts: readonly (readonly [second: number, fact: object])[]): Line[] => facts.map(([second, fact], line) => ({ ...fact, line, at: new Date(second * S).toISOString() })) as unknown as Line[];
const trackOf = (lines: readonly Line[]): readonly TrackTurn[] => {
  const track = tracking('/p');
  track.read(lines);
  return track.since(0);
};

describe('several steps in one answer', () => {
  const asked = [
    [0, { kind: 'turn-start', n: 1, after: 0, by: 'person' }],
    [10, { kind: 'call', id: 'a', tool: 'python', args: {} }],
    [10, { kind: 'call', id: 'b', tool: 'edit', args: {} }],
  ] as const;
  it('the first waits for the person, and it alone', () => {
    expect(seen(trackOf(linesOf(...asked)), { waits: 10 * S })).toEqual([['thought', 0, 10, ''], ['waits', 10, undefined, 'a']]);
  });
  it('of those that go on together the one that waits is named, whichever it is; of a member that asks, none of its own', () => {
    const [start, call] = [asked[0], { kind: 'call', tool: 'shell', args: {} }] as const;
    const two = [start, [10, { ...call, id: 'a' }], [10, { ...call, id: 'b' }]] as const;
    const asks = (...more: readonly (readonly [number, object])[]) => seen(trackOf(linesOf(...two, ...more)), { waits: 11 * S }).at(-1);
    expect(asks([10, { kind: 'gate', call: 'b', allow: true, by: 'rule' }])).toEqual(['waits', 11, undefined, 'a']);
    expect(asks([10, { kind: 'gate', call: 'a', allow: true, by: 'rule' }])).toEqual(['waits', 11, undefined, 'b']);
    expect(seen(trackOf(linesOf(start, [10, { ...call, id: 'a', tool: 'member' }])), { waits: 11 * S }).at(-1)).toEqual(['waits', 11, undefined, '']);
  });
  it('and once they have answered it is at work since then, those after it are not', () => {
    const yes = [310, { kind: 'gate', call: 'a', allow: true, by: 'person' }] as const;
    expect(seen(trackOf(linesOf(...asked, yes)), { now: 315 * S })).toEqual([['thought', 0, 10, ''], ['ran', 310, undefined, 'a']]);
  });
});

describe('what waits for the person', () => {
  const asks = [turn(0, undefined, step('a', 'shell', 10, undefined, { held: [[10 * S]] }))];
  const yes = [turn(0, undefined, step('a', 'shell', 10, undefined, { held: [[10 * S, 70 * S]] }))];
  it('answered, it stands as it did until what came of it is told: the wait is at no moment drawn as work', () => {
    const since = waitingOf(asks, 11 * S, undefined);
    expect(since).toEqual({ since: 11 * S, step: 'a' });
    expect(waitingOf(asks, undefined, since)).toEqual(since);
    expect(waitingOf(yes, undefined, since)).toBeUndefined();
    expect(waitingOf([turn(0, 70)], undefined, since)).toBeUndefined();
  });
  it('known before its step is, it takes that on; one of a member, which has no step here, is over at once', () => {
    const early = waitingOf([turn(0, undefined)], 11 * S, undefined);
    expect(waitingOf(asks, 11 * S, early)).toEqual({ since: 11 * S, step: 'a' });
    expect(waitingOf([turn(0, undefined)], undefined, early)).toBeUndefined();
    // Another that is not decided yet was not what they were asked.
    expect(waitingOf(asks, undefined, { since: 5 * S, step: 'b' })).toBeUndefined();
  });
});

describe('a command that only calls the library', () => {
  const no = { ok: false } as const;
  const ways: Readonly<Record<string, readonly [state: string, ...facts: object[]]>> = {
    'the person says no': ['refused', { kind: 'gate', call: 'c1.1.1', allow: false, by: 'person' }, { kind: 'result', call: 'c1.1.1', ...no }, { kind: 'result', call: 'c1.1', ...no }],
    'stopped while they were asked': ['refused', { kind: 'gate', call: 'c1.1.1', allow: false, by: 'rule' }, { kind: 'result', call: 'c1.1.1', ...no }, { kind: 'result', call: 'c1.1', ...no, stopped: 'person' }],
    'it fails': ['failed', { kind: 'gate', call: 'c1.1.1', allow: true, by: 'person' }, { kind: 'result', call: 'c1.1.1', ...no }, { kind: 'result', call: 'c1.1', ...no }],
    'nothing is there by that name': ['failed', { kind: 'result', call: 'c1.1', ...no }],
    'it is done, and the command ends with a fault all the same': ['done', { kind: 'gate', call: 'c1.1.1', allow: true, by: 'rule' }, { kind: 'result', call: 'c1.1.1', ok: true }, { kind: 'result', call: 'c1.1', ...no }],
  };
  it.each(Object.entries(ways))('%s: a failure only where the conversation says so', (_, [state, ...its]) => {
    const facts = [
      { kind: 'turn-start', n: 1, after: 0, by: 'person' },
      { kind: 'call', id: 'c1.1', tool: 'shell', args: { command: "sccode call web.fetch '{}'" } },
      { kind: 'gate', call: 'c1.1', allow: true, by: 'rule' },
      ...(its.length === 1 ? [] : [{ kind: 'call', id: 'c1.1.1', parent: 'c1.1', tool: 'web.fetch', args: {} }]),
      ...its,
    ];
    const lines = linesOf(...facts.map((fact, n) => [n, fact] as const));
    const work = transcript(lines).turns[0]!.items.find((item) => item.kind === 'work');
    expect(work?.kind === 'work' && stateOf(seenAs(work.calls[0]!), false)).toBe(state);
    expect(trackOf(lines)[0]!.steps[0]!.failed === true).toBe(state === 'failed');
  });
});

describe('what the lines show', () => {
  it('up to now while something goes on: the least that holds all of it, from a minute to half an hour', () => {
    const long = (went: number): number => spanOf(100 * MINUTE, 100 * MINUTE - went * S, [])!.long / MINUTE;
    expect(spanOf(100 * MINUTE, 93 * MINUTE, [])).toEqual({ from: 90 * MINUTE, long: 10 * MINUTE });
    expect([0, 20, 59.9, 60, 119, 120, 299, 300, 600, 900, 1200, 1800, 6000].map(long)).toEqual([1, 1, 1, 2, 2, 5, 5, 10, 15, 20, 30, 30, 30]);
  });
  it('drawn anew each minute at the least, and at the very moment the first of what goes on would leave them', () => {
    // Drawn at each moment told, from its first second on: when, and how long the lines are from then.
    const drawn = (first: number, until: number): readonly (readonly [number, number])[] => {
      const all: [number, number][] = [];
      for (let now = first * S; now < until * S; now += drawnFor(now, 0, spanOf(now, 0, [])!)) {
        const span = spanOf(now, 0, [])!;
        // What began first is in sight until then.
        expect(now + drawnFor(now, 0, span) - span.long <= 0 || span.long === 30 * MINUTE).toBe(true);
        all.push([now / S, span.long / MINUTE]);
      }
      return all;
    };
    expect(drawn(20, 400)).toEqual([[20, 1], [60, 2], [120, 5], [180, 5], [240, 5], [300, 10], [360, 10]]);
    // No oftener than once a minute, and once for each length.
    expect(drawn(7, 3600).length).toBeLessThanOrEqual(60 + 6);
    // Of one that is longer than any, once a minute.
    expect(drawnFor(5000 * S, 0, spanOf(5000 * S, 0, [])!)).toBe(MINUTE);
  });
  it('at rest all that was done last, with a little room at its ends; nothing known, nothing', () => {
    const its = spanOf(0, undefined, [turn(600, 1800), turn(0, 1200)])!;
    expect([its.from < 0, its.from > -90 * S, its.from + its.long > 1800 * S, its.from + its.long < 1890 * S]).toEqual([true, true, true, true]);
    expect(spanOf(0, undefined, [turn(0, 5)])!.long).toBe(MINUTE);
    expect(spanOf(0, undefined, [])).toBeUndefined();
    // Of one that took a day its end.
    expect(spanOf(0, undefined, [turn(0, 86_400)])!.long).toBeLessThan(200 * MINUTE);
  });
  it('whole minutes, far enough apart to be read, and beyond the end by as much as the lines move', () => {
    const marks = marksOf({ from: 10.5 * MINUTE, long: 5 * MINUTE }, 700);
    expect(marks).toEqual([11, 12, 13, 14, 15, 16, 17].map((n) => n * MINUTE));
    expect(marksOf({ from: 0, long: 30 * MINUTE }, 300)).toEqual([0, 10, 20, 30].map((n) => n * MINUTE));
    expect(marksOf({ from: 0, long: 5 * MINUTE }, 0)).toEqual([]);
  });
});
