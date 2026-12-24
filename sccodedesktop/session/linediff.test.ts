/** What changed between two texts, line by line: the same everywhere it is counted or shown. */

import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { countOf, lineDiff, linesOf } from './linediff.ts';

/** The change as a person reads it: every line, with what happened to it. */
function show(before: string, after: string): string[] {
  const a = linesOf(before);
  const b = linesOf(after);
  const out: string[] = [];
  let at = 0;
  for (const block of lineDiff(before, after)) {
    for (; at < block.a; at += 1) out.push(` ${a.lines[at]!}`);
    for (let k = 0; k < block.del; k += 1) out.push(`-${a.lines[block.a + k]!}`);
    for (let k = 0; k < block.add; k += 1) out.push(`+${b.lines[block.b + k]!}`);
    at = block.a + block.del;
  }
  for (; at < a.lines.length; at += 1) out.push(` ${a.lines[at]!}`);
  return out;
}

/** The new text, put together from the old one and the blocks. */
function rebuilt(before: string, after: string): string {
  const a = linesOf(before);
  const b = linesOf(after);
  const out: string[] = [];
  let at = 0;
  for (const block of lineDiff(before, after)) {
    out.push(...a.lines.slice(at, block.a), ...b.lines.slice(block.b, block.b + block.add));
    at = block.a + block.del;
  }
  out.push(...a.lines.slice(at));
  return out.length === 0 ? '' : `${out.join('\n')}${b.noEnd ? '' : '\n'}`;
}

describe('the lines of a text', () => {
  it('a line end closes a line; the last may have none', () => {
    expect(linesOf('')).toEqual({ lines: [], noEnd: false });
    expect(linesOf('a\nb\n')).toEqual({ lines: ['a', 'b'], noEnd: false });
    expect(linesOf('a\nb')).toEqual({ lines: ['a', 'b'], noEnd: true });
    expect(linesOf('\n')).toEqual({ lines: [''], noEnd: false });
  });
});

describe('a line diff', () => {
  it('nothing changed: no block', () => {
    expect(lineDiff('a\nb\n', 'a\nb\n')).toEqual([]);
    expect(lineDiff('', '')).toEqual([]);
  });

  it('a new file, a deleted one', () => {
    expect(lineDiff('', 'x\ny\n')).toEqual([{ a: 0, b: 0, del: 0, add: 2 }]);
    expect(lineDiff('x\n', '')).toEqual([{ a: 0, b: 0, del: 1, add: 0 }]);
  });

  it('lines moved apart by an insertion stay matched', () => {
    expect(show('a\nb\nc\nd\n', 'a\nb\nnew\nc\nd\n')).toEqual([' a', ' b', '+new', ' c', ' d']);
  });

  it('the last line losing its line end is a change of that line', () => {
    expect(countOf(lineDiff('a\nb\n', 'a\nb'))).toEqual({ added: 1, removed: 1 });
  });

  it('a function put between two others is shown whole, not from the brace of the one before', () => {
    const before = 'function a() {\n  one();\n}\n\nfunction c() {\n  three();\n}\n';
    const after = 'function a() {\n  one();\n}\n\nfunction b() {\n  two();\n}\n\nfunction c() {\n  three();\n}\n';
    expect(show(before, after)).toEqual([' function a() {', '   one();', ' }', ' ', '+function b() {', '+  two();', '+}', '+', ' function c() {', '   three();', ' }']);
  });

  it('whatever the texts, the blocks turn one into the other, in order and apart', () => {
    const text = fc.array(fc.constantFrom('a', 'b', 'c', '  d', '', '}'), { maxLength: 24 }).chain((lines) => fc.boolean().map((end) => (lines.length === 0 ? '' : lines.join('\n') + (end ? '\n' : ''))));
    fc.assert(
      fc.property(text, text, (before, after) => {
        expect(rebuilt(before, after)).toBe(after);
        const blocks = lineDiff(before, after);
        blocks.forEach((block, i) => {
          expect(block.del + block.add).toBeGreaterThan(0);
          const next = blocks[i + 1];
          if (next !== undefined) expect(next.a - (block.a + block.del)).toBeGreaterThan(0);
        });
      }),
      { numRuns: 400 },
    );
  });

  it('counts what git counts', () => {
    const folder = mkdtempSync(join(tmpdir(), 'sccode-linediff-'));
    try {
      const word = fc.constantFrom('a', 'b', 'c', 'd', 'e');
      const texts = fc.sample(fc.tuple(fc.array(word, { maxLength: 30 }), fc.array(word, { maxLength: 30 })), { numRuns: 25, seed: 7 });
      for (const [a, b] of texts) {
        const [before, after] = [a, b].map((lines) => (lines.length === 0 ? '' : `${lines.join('\n')}\n`)) as [string, string];
        writeFileSync(join(folder, 'a'), before);
        writeFileSync(join(folder, 'b'), after);
        let out = '';
        try {
          out = execFileSync('git', ['diff', '--no-index', '--minimal', '--numstat', join(folder, 'a'), join(folder, 'b')], { encoding: 'utf8' });
        } catch (error) {
          out = (error as { stdout: string }).stdout;
        }
        const [added, removed] = out === '' ? [0, 0] : out.split('\t').map(Number);
        expect(countOf(lineDiff(before, after))).toEqual({ added, removed });
      }
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  });

  it('a hundred thousand lines, some changed, take a moment; all changed, no more', () => {
    const lines = Array.from({ length: 100_000 }, (_, i) => `line ${String(i)} of the file`);
    const some = lines.map((line, i) => (i % 997 === 0 ? `${line}, changed` : line));
    const started = performance.now();
    expect(countOf(lineDiff(`${lines.join('\n')}\n`, `${some.join('\n')}\n`))).toEqual({ added: 101, removed: 101 });
    expect(countOf(lineDiff(`${lines.join('\n')}\n`, `${lines.map((line) => `${line}!`).join('\n')}\n`))).toEqual({ added: 100_000, removed: 100_000 });
    // Generous: other work shares this computer.
    expect(performance.now() - started).toBeLessThan(3000);
  });
});
