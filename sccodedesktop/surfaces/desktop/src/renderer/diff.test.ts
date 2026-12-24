/** The rows a difference is drawn from: what is folded, what stands beside what, which words changed. */

import { describe, expect, it } from 'vitest';

import { replaced } from '@sccode/session/stretch';

import { chunked, closest, compared, conflictAt, conflictsIn, LONGEST, onPage, rowsOf, settled, shown, sidesOf, stretchOf, wordMarks, type Chunk, type Row, type Unfolded } from './diff.ts';

const NONE: Unfolded = new Map();
const lines = (n: number, name = 'line'): string[] => Array.from({ length: n }, (_, i) => `${name} ${String(i)}`);
const text = (all: readonly string[]): string => `${all.join('\n')}\n`;

/** A row as one string: its mark, its old and new line numbers (from 1), its text. */
const draw = (before: string, after: string, unfolded = NONE, context?: number): string[] => {
  const change = compared(before, after);
  return rowsOf(change, unfolded, context).map((row: Row) => {
    if (row.kind === 'fold') return `~${String(row.n)}`;
    const mark = row.kind === 'add' ? '+' : row.kind === 'del' ? '-' : ' ';
    const side = row.kind === 'del' ? change.old.lines[row.a]! : change.now.lines[row.b]!;
    return `${mark}${row.kind === 'add' ? '' : String(row.a + 1)}|${row.kind === 'del' ? '' : String(row.b + 1)} ${side}`;
  });
};

describe('the rows of a difference', () => {
  it('the changed lines with their numbers, and what is around them', () => {
    expect(draw('a\nb\nc\n', 'a\nB\nc\n')).toEqual([' 1|1 a', '-2| b', '+|2 B', ' 3|3 c']);
  });

  it('far from any change, a fold that says how many lines it holds', () => {
    const before = lines(20);
    const after = before.map((line) => (line === 'line 10' ? 'line ten' : line));
    expect(draw(text(before), text(after), NONE, 1)).toEqual(['~9', ' 10|10 line 9', '-11| line 10', '+|11 line ten', ' 12|12 line 11', '~8']);
  });

  it('a fold is opened from its top, from its bottom, or whole', () => {
    const before = lines(60);
    const after = before.map((line) => (line === 'line 50' ? 'x' : line));
    const open = (top: number, bottom: number): string[] => draw(text(before), text(after), new Map([[0, { top, bottom }]]));
    expect(open(0, 0)[0]).toBe('~47');
    expect(open(2, 1).slice(0, 5)).toEqual([' 1|1 line 0', ' 2|2 line 1', '~44', ' 47|47 line 46', ' 48|48 line 47']);
    expect(open(30, 30).some((row) => row === '~' || row.startsWith('~4'))).toBe(false);
  });

  it('a fold of two or three lines is not worth its own row: they are shown', () => {
    expect(draw(text(lines(6)), text(['x', ...lines(6).slice(1)]))).toHaveLength(7);
  });

  it('a new file, a deleted one, and nothing changed', () => {
    expect(draw('', 'x\ny\n')).toEqual(['+|1 x', '+|2 y']);
    expect(draw('x\n', '')).toEqual(['-1| x']);
    expect(draw('x\n', 'x\n')).toEqual([]);
  });

  it('a comparison made here only when it is short: long ones are made off the page', () => {
    expect(onPage('a', 'b')).toBe(true);
    expect(onPage('a\n'.repeat(100_000), 'b')).toBe(false);
  });
});

describe('two sides', () => {
  it('lines that say nearly the same stand beside each other, the others face nothing', () => {
    const before = 'x\n  const fresh = await refresh(token);\ny\n';
    const after = 'x\n  const ms = config.timeout;\n  const fresh = await withTimeout(refresh(token), ms);\n    .catch(() => undefined);\ny\n';
    const change = compared(before, after);
    const sides = sidesOf(rowsOf(change, NONE), change).map((row) => (row.kind === 'fold' ? '~' : `${row.a === undefined ? '' : String(row.a + 1)}|${row.b === undefined ? '' : String(row.b + 1)}`));
    expect(sides).toEqual(['1|1', '|2', '2|3', '|4', '3|5']);
  });

  it('a block replaced by another as long: line beside line', () => {
    const change = compared('one\ntwo\n', '甲\n乙\n');
    expect(sidesOf(rowsOf(change, NONE), change)).toEqual([
      { kind: 'change', a: 0, b: 0, block: 0 },
      { kind: 'change', a: 1, b: 1, block: 0 },
    ]);
  });
});

describe('stretches of changes', () => {
  it('each is headed by its lines and its blocks, with the fold above it; a fold at the end stays a row', () => {
    const before = lines(60);
    const after = before.map((line) => (line === 'line 5' || line === 'line 7' || line === 'line 40' ? `${line}!` : line));
    const change = compared(text(before), text(after));
    const heads = chunked(rowsOf(change, NONE)).filter((row) => row.kind === 'chunk' || row.kind === 'fold');
    expect(heads).toEqual([
      { kind: 'chunk', blocks: [0, 1], from: 1, to: 11 },
      { kind: 'chunk', fold: { kind: 'fold', a: 11, b: 11, n: 26, at: 8 }, blocks: [2, 2], from: 38, to: 44 },
      { kind: 'fold', a: 44, b: 44, n: 16, at: 41 },
    ]);
    // The same heads over two sides.
    expect(chunked(sidesOf(rowsOf(change, NONE), change)).filter((row) => row.kind === 'chunk' || row.kind === 'fold')).toEqual(heads);
  });

  it('a deleted file: its lines are the old ones', () => {
    const change = compared('a\nb\n', '');
    expect(chunked(rowsOf(change, NONE))[0]).toEqual({ kind: 'chunk', blocks: [0, 0], from: 1, to: 2 });
  });
});

describe('the words that changed in a line', () => {
  const said = (before: string, after: string): string[][] => {
    const marks = wordMarks(before, after);
    return marks === undefined ? [] : [marks.before.map(([from, to]) => before.slice(from, to)), marks.after.map(([from, to]) => after.slice(from, to))];
  };

  it('whole words, not letters', () => {
    expect(said('const limit = 20;', 'const limit = 50;')).toEqual([['20'], ['50']]);
    expect(said('return refresh(token);', 'return renew(token);')).toEqual([['refresh'], ['renew']]);
  });

  it('Chinese by the character', () => {
    expect(said('默认每页二十条，上限一百', '默认每页五十条，上限一百')).toEqual([['二'], ['五']]);
  });

  it('two changed words with only a space between them are one mark', () => {
    expect(said('let a b = c + d + e;', 'let x y = c + d + e;')).toEqual([['a b'], ['x y']]);
  });

  it('lines that share too little have no marks: the whole line changed', () => {
    expect(wordMarks('import a from "b";', 'while (true) { work(); }')).toBeUndefined();
  });

  it('a very long line is not looked at word by word', () => {
    expect(wordMarks('a '.repeat(4000), `${'a '.repeat(4000)}b`)).toBeUndefined();
  });
});

describe('the counterpart of a changed line', () => {
  it('is the one that says nearly the same, in order', () => {
    expect(closest(['a = first(1)', 'b = second(2)'], ['new()', 'a = first(11)', 'b = second(22)'])).toEqual([1, 2]);
  });
});

describe('a line as it is shown', () => {
  it('is cut when it is very long, and says how much was left out', () => {
    expect(shown('short')).toEqual({ text: 'short', left: 0 });
    const cut = shown('x'.repeat(LONGEST + 5));
    expect(cut.text).toHaveLength(LONGEST);
    expect(cut.left).toBe(5);
  });
});

describe('a stretch as it is taken back', () => {
  const chunksOf = (before: string, after: string): { readonly change: ReturnType<typeof compared>; readonly chunks: readonly Chunk[] } => {
    const change = compared(before, after);
    return { change, chunks: chunked(rowsOf(change, NONE)).filter((row): row is Chunk => row.kind === 'chunk') };
  };

  it('its lines as they are and were, with a few unchanged ones around them', () => {
    const before = lines(20);
    const { change, chunks } = chunksOf(text(before), text(before.flatMap((line) => (line === 'line 10' ? ['line ten', 'and more'] : [line]))));
    expect(chunks.map((chunk) => stretchOf(change, chunk.blocks))).toEqual([{ at: 8, now: 'line 7\nline 8\nline 9\nline ten\nand more\nline 11\nline 12\nline 13\n', was: 'line 7\nline 8\nline 9\nline 10\nline 11\nline 12\nline 13\n' }]);
  });

  it('one after another, in any order, they give the file as it was', () => {
    let seed = 11;
    const chance = (n: number): number => (seed = (seed * 48_271) % 2_147_483_647) % n;
    for (let round = 0; round < 300; round += 1) {
      // Few different lines, so that the same ones stand in many places.
      const before = Array.from({ length: chance(60) }, () => `l${String(chance(12))}`);
      const after = before.flatMap((line) => (chance(9) > 0 ? [line] : Array.from({ length: chance(3) }, () => `n${String(chance(4))}`)));
      const written = (all: readonly string[], end: boolean): string => (all.length === 0 ? '' : `${all.join('\n')}${end ? '\n' : ''}`);
      const was = written(before, chance(5) > 0);
      let now = written(after, chance(5) > 0);
      // Looked at anew after each, as the window does.
      for (let left = 100; now !== was; left -= 1) {
        expect(left).toBeGreaterThan(0);
        const { change, chunks } = chunksOf(was, now);
        const next = replaced(now, stretchOf(change, chunks[chance(chunks.length)]!.blocks));
        expect(next).toBeDefined();
        now = next!;
      }
    }
  });
});

describe('a merge that stopped', () => {
  it('each line is one side’s, the marks say what follows them; the version before both is told apart', () => {
    const file = ['a', '<<<<<<< HEAD', 'mine', '||||||| 3f2a', 'was', '=======', 'theirs', 'more', '>>>>>>> origin/fix', 'b'];
    expect([...conflictsIn(file)]).toEqual([
      [1, { part: 'mark', begins: 'ours', from: 'HEAD' }],
      [2, { part: 'ours' }],
      [3, { part: 'mark', begins: 'base', from: '3f2a' }],
      [4, { part: 'base' }],
      [5, { part: 'mark', begins: 'theirs', from: 'origin/fix' }],
      [6, { part: 'theirs' }],
      [7, { part: 'theirs' }],
      [8, { part: 'mark', begins: 'after', from: '' }],
    ]);
  });
  it('a mark alone, or a heading underlined with seven signs, is a line like any other', () => {
    expect(conflictsIn(['Title', '=======', 'x', '>>>>>>> y']).size).toBe(0);
    expect(conflictsIn(['<<<<<<< HEAD', 'x', '=======']).size).toBe(0);
  });
  it('one is settled by a side or by both, wherever it is in the file by now, and nothing else is touched', () => {
    const block = ['<<<<<<< HEAD', 'mine', '||||||| 3f2a', 'was', '=======', 'theirs', 'more', '>>>>>>> origin/fix'];
    const file = ['a', ...block, 'b', '<<<<<<< HEAD', '=======', 'only theirs', '>>>>>>> x'];
    const first = conflictAt(file, 1)!;
    expect(first).toEqual({ at: 1, lines: block, ours: ['mine'], theirs: ['theirs', 'more'] });
    expect(settled(file, first, 'ours')).toEqual(['a', 'mine', 'b', ...file.slice(10)]);
    expect(settled(file, first, 'theirs')).toEqual(['a', 'theirs', 'more', 'b', ...file.slice(10)]);
    expect(settled(file, first, 'both')).toEqual(['a', 'mine', 'theirs', 'more', 'b', ...file.slice(10)]);
    expect(settled(['new', 'lines', ...file], first, 'ours')!.slice(0, 5)).toEqual(['new', 'lines', 'a', 'mine', 'b']);
    // Gone, or there twice: which one is meant cannot be told.
    expect(settled(['a', 'b'], first, 'ours')).toBeUndefined();
    expect(settled(['x', ...block, ...block], { ...first, at: 0 }, 'ours')).toBeUndefined();
    expect(settled(file, conflictAt(file, 10)!, 'ours')).toEqual(file.slice(0, 10));
    expect(conflictAt(file, 0)).toBeUndefined();
  });
});
