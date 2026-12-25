import type { TurnView } from '@sccode/session/transcript';
import { beforeEach, describe, expect, it } from 'vitest';

import { setPrefs } from './prefs.ts';
import { beginsIn, factsOf, lineAt, restsAt, sameBegins, sameRows, spineRows, turnAt, turnsShown } from './spinerows.ts';

const at = (minute: number): string => new Date(2026, 0, 5, 9, minute).toISOString();
const turn = (n: number, minute: number, more: Partial<TurnView> = {}): TurnView => ({
  n, after: n - 1, by: 'person', state: 'done', started: at(minute), ended: at(minute + 2), steps: 0, tokens: 0, changed: [],
  items: [{ kind: 'words', line: n, who: 'person', at: at(minute), parts: [{ type: 'text', text: `ask ${String(n)}` }] }], ...more,
} as TurnView);

describe('the directory of a session', () => {
  beforeEach(() => setPrefs({ language: 'zh' }));

  it('a row for each turn, by its words and what came of it', () => {
    const rows = spineRows([turn(1, 0), turn(2, 3, { steps: 4 }), turn(3, 6, { steps: 4, changed: ['a.ts'] }), turn(4, 9, { state: 'failed', changed: ['a.ts'] })]);
    expect(rows.flatMap((row) => (row.kind === 'turn' ? [[row.n, row.said, row.came]] : []))).toEqual([[1, 'ask 1', 'said'], [2, 'ask 2', 'ran'], [3, 'ask 3', 'did'], [4, 'ask 4', 'bad']]);
  });

  it('a turn in which the program only noted something, which the conversation has no row of, is not among them', () => {
    const shown = turnsShown([turn(1, 0), turn(2, 3, { by: 'app' as TurnView['by'] }), turn(3, 6)], beginsIn([{ key: 'a', turn: 1 }, { key: 'b' }, { key: 'c', turn: 3 }]));
    expect(shown.map(({ n }) => n)).toEqual([1, 3]);
  });

  it('the time stands at the beginning, and where nothing went on for an hour', () => {
    const rows = spineRows([turn(1, 0), turn(2, 61), turn(3, 123), turn(4, 200)]);
    expect(rows.map((row) => row.kind)).toEqual(['when', 'turn', 'turn', 'when', 'turn', 'when', 'turn']);
  });

  it('a turn the program began is told in the window’s words, one with no words by its number', () => {
    const none = turn(5, 0, { items: [] });
    const later = turn(6, 3, { by: 'schedule' as TurnView['by'], items: [{ kind: 'words', line: 1, who: 'app', at: at(3), parts: [{ type: 'text', text: 'You were cut off: sccode closed or crashed before this turn ended.' }] }] as unknown as TurnView['items'] });
    const said = spineRows([none, later]).flatMap((row) => (row.kind === 'turn' ? [row.said] : []));
    expect(said[0]).toBe('第 5 轮');
    expect(said[1]).not.toContain('You were');
  });

  it('a turn that did not change keeps its row; another language writes it again', () => {
    const one = turn(1, 0, { items: [] });
    const [first, again] = [spineRows([one])[1], spineRows([one, turn(2, 3)])[1]];
    expect(again).toBe(first);
    setPrefs({ language: 'en' });
    expect(spineRows([one])[1]).not.toEqual(first);
  });

  it('they are the same while the turn under way only goes on, and others when its square changes, it ends or another begins', () => {
    const [first, live] = [turn(1, 0), turn(2, 3, { state: 'running' })];
    const was = spineRows([first, live]);
    expect(sameRows(was, spineRows([first, { ...live, tokens: 900 }]))).toBe(true);
    expect(sameRows(was, spineRows([first, { ...live, steps: 1 }]))).toBe(false);
    expect(sameRows(spineRows([first, { ...live, steps: 1 }]), spineRows([first, { ...live, steps: 7 }]))).toBe(true);
    expect(sameRows(was, spineRows([first, { ...live, state: 'done' }]))).toBe(false);
    expect(sameRows(was, spineRows([{ ...first, tokens: 900 }, live]))).toBe(false);
    expect(sameRows(was, spineRows([first, live, turn(3, 6)]))).toBe(false);
  });

  it('its facts in one line', () => {
    expect(factsOf(turn(1, 0, { steps: 3, changed: ['a', 'b'] }))).toMatch(/09:00 · .*2 分.* · 3 步 · 修改了 2 个文件$/);
  });
});

describe('the turn the view is at', () => {
  it('is the one at the upper edge, and near the end goes on to the last', () => {
    expect(lineAt({ top: 1000, view: 800, tall: 9000 })).toBe(1030);
    expect(lineAt({ top: 7400, view: 800, tall: 9000 })).toBe(7430);
    expect(lineAt({ top: 7800, view: 800, tall: 9000 })).toBe(8230);
    expect(lineAt({ top: 8200, view: 800, tall: 9000 })).toBe(9030);
    // All of it in view: the last.
    expect(lineAt({ top: 0, view: 800, tall: 800 })).toBe(830);
  });

  it('where turns begin is the same while no row comes before one of them', () => {
    const rows = [{ key: 'a' }, { key: 'b', turn: 1 }, { key: 'c' }, { key: 'd', turn: 2 }];
    expect(beginsIn(rows)).toEqual([{ row: 1, turn: 1 }, { row: 3, turn: 2 }]);
    expect(sameBegins(beginsIn(rows), beginsIn([...rows, { key: 'e' }]))).toBe(true);
    expect(sameBegins(beginsIn(rows), beginsIn([{ key: 'z' }, ...rows]))).toBe(false);
    expect(sameBegins(beginsIn(rows), beginsIn([...rows, { key: 'e', turn: 3 }]))).toBe(false);
  });

  it('is found by the row where it begins; above the first, what came before any turn, it is the first', () => {
    const begins = [{ row: 2, turn: 1 }, { row: 5, turn: 2 }, { row: 9, turn: 4 }];
    expect([0, 2, 4, 5, 8, 9, 40].map((row) => turnAt(begins, row))).toEqual([1, 1, 1, 2, 2, 4, 4]);
    expect(turnAt([], 3)).toBeUndefined();
  });
});

describe('a turn gone to', () => {
  const view = 600;
  const look = (was: Parameters<typeof restsAt>[0], at: number, now: number, measured = false) => restsAt(was, { at, view, now, measured });

  it('is the one being read until the person scrolls away from it', () => {
    const there = look(undefined, 400, 1000);
    expect(look(there, 410, 5000)).toEqual(there);
    expect(look(there, 340, 5000)).toBeUndefined();
    // Not in view when it was gone to: nothing to keep to.
    expect(look(undefined, 700, 1000)).toBeUndefined();
  });

  it('stands elsewhere once the rows drawn for it are measured, however long that takes the computer', () => {
    const there = look(undefined, 400, 1000);
    const measured = look(there, 250, 4000, true);
    expect(measured).toMatchObject({ at: 250 });
    // From there on, the person's own scrolling counts, though more rows are measured on the way.
    expect(look(measured, 240, 4100)).toEqual(measured);
    expect(look(measured, 200, 4100)).toBeUndefined();
    expect(look(there, 700, 4000, true)).toBeUndefined();
  });

  it('may settle for a moment after it is there, which begins then', () => {
    const there = look(undefined, 400, 1000);
    expect(look(there, 300, 1400)).toEqual({ at: 300, settles: 1500 });
    expect(look(look(there, 300, 1400), 200, 1600)).toBeUndefined();
  });
});
