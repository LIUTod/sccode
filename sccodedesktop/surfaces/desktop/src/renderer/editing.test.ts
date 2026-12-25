/** Changing a file in its window: which files, the sheet under the words as they are typed, indentation, the hits of a search, and a draft against the file on the disk. */

import { describe, expect, it } from 'vitest';

import { lineDiff } from '@sccode/session/linediff';

import { colouredLines, plainHtml, spliced } from './colour.ts';
import { drafted, edited, ended, fixedBy, indentOf, lineAt, newLine, recoloured, sheetOf, shifted, stands, wholeOf, type Sheet } from './editing.ts';

const htmlOf = (sheet: Sheet): string[] => sheet.blocks.flatMap((block) => block.lines);
const plain = (html: string): string => html.replace(/<[^>]*>/g, '').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&quot;', '"').replaceAll('&#x27;', "'").replaceAll('&amp;', '&');
/** What is drawn says the text, line for line, whatever was typed. */
const holds = (sheet: Sheet, text: string): void => {
  expect(sheet.text).toBe(text);
  expect(htmlOf(sheet).map(plain)).toEqual(text.split('\n'));
  for (const line of htmlOf(sheet)) expect((line.match(/<span/g) ?? []).length).toBe((line.match(/<\/span>/g) ?? []).length);
};

describe('words put into coloured ones', () => {
  it('take the colour of the place, and count characters, not signs', () => {
    expect(spliced('<span class="s">&quot;ab&quot;</span>;', 2, 2, 'x')).toBe('<span class="s">&quot;axb&quot;</span>;');
    expect(spliced('a &lt; b', 2, 3, '>')).toBe('a &gt; b');
    expect(spliced('<span class="k">if</span> (a)', 0, 4, '')).toBe('<span class="k"></span>a)');
    expect(spliced('ab', 2, 2, 'c\nd')).toBe('abc\nd');
    expect(spliced('', 0, 0, '<')).toBe('&lt;');
  });
});

describe('the sheet under the words', () => {
  const text = 'const a = `one\ntwo ${b}\nthree`;\n/* over\n * lines */\nif (a < 1 && b > "2") {}';
  const coloured = (of: string): Sheet => sheetOf(of, colouredLines(of, 'typescript'));

  it('follows every change, and keeps the colours of what stayed', () => {
    const sheet = coloured(text);
    holds(sheet, text);
    // One letter in the comment: still a comment, before the colours are worked out again.
    const typed = edited(sheet, text.replace(' * lines', ' * more lines'));
    holds(typed, text.replace(' * lines', ' * more lines'));
    expect(htmlOf(typed)[4]).toBe('<span class="hljs-comment"> * more lines */</span>');
    for (const [from, to, put] of [[0, 0, '\n'], [3, 20, ''], [5, 40, 'x\ny\nz'], [text.length, text.length, '\n\nend'], [0, text.length, ''], [14, 15, ''], [0, 0, '<b>&amp;</b>\n']] as const) {
      const next = text.slice(0, from) + put + text.slice(to);
      holds(edited(sheet, next), next);
    }
    // And from nothing.
    holds(edited(sheetOf('', undefined), 'a\nb'), 'a\nb');
  });

  it('only the block that was changed is another, and long ones part', () => {
    const lines = Array.from({ length: 1000 }, (_, at) => `line ${String(at)}`);
    const sheet = sheetOf(lines.join('\n'), undefined);
    expect(sheet.blocks.map((block) => block.lines.length)).toEqual([200, 200, 200, 200, 200]);
    const typed = edited(sheet, lines.map((line, at) => (at === 450 ? 'changed' : line)).join('\n'));
    expect(typed.blocks.map((block, at) => block === sheet.blocks[at])).toEqual([true, true, false, true, true]);
    expect(typed.blocks[2]!.id).toBe(sheet.blocks[2]!.id);
    const pasted = edited(sheet, [...lines.slice(0, 200), ...lines, ...lines.slice(200)].join('\n'));
    holds(pasted, [...lines.slice(0, 200), ...lines, ...lines.slice(200)].join('\n'));
    for (const block of pasted.blocks) expect(block.lines.length).toBeLessThanOrEqual(400);
    expect(new Set(pasted.blocks.map((block) => block.id)).size).toBe(pasted.blocks.length);
    // Blocks taken out whole.
    holds(edited(pasted, [...lines.slice(0, 100), ...lines.slice(900)].join('\n')), [...lines.slice(0, 100), ...lines.slice(900)].join('\n'));
  });

  it('any changes one after another', () => {
    let now = Array.from({ length: 700 }, (_, at) => `const v${String(at)} = "${'<&>'.repeat(at % 3)}"; // ${String(at)}`).join('\n');
    let sheet = coloured(now);
    let seed = 7;
    const next = (below: number): number => (seed = (seed * 48271) % 2147483647) % Math.max(1, below);
    for (let n = 0; n < 120; n += 1) {
      const from = next(now.length);
      const to = Math.min(now.length, from + next(n % 10 === 0 ? 9000 : 12));
      now = now.slice(0, from) + ['', 'x', '\n', '\n\n  y', '"', '</span>', '中文'][next(7)]! + now.slice(to);
      sheet = edited(sheet, now);
      holds(sheet, now);
    }
  });

  it('coloured again: only blocks whose colours are others change', () => {
    const lines = Array.from({ length: 600 }, (_, at) => `let v${String(at)} = 1;`);
    const sheet = coloured(lines.join('\n'));
    const typed = edited(sheet, lines.with(300, 'const x = "s";').join('\n'));
    const again = recoloured(typed, colouredLines(typed.text, 'typescript')!);
    expect(again.blocks.map((block, at) => block === typed.blocks[at])).toEqual([true, false, true]);
    expect(htmlOf(again)).toEqual(colouredLines(typed.text, 'typescript'));
    // Colours of another text are not its.
    expect(recoloured(typed, ['a'].map(plainHtml))).toBe(typed);
  });
});

describe('which files', () => {
  it('text that comes back as the same bytes, not too long for a field', () => {
    const view = { bytes: 1, changed: 0 };
    expect(fixedBy({ ...view, text: 'a\r\nb', hash: 'x' })).toBeUndefined();
    expect(fixedBy({ ...view, text: '', hash: 'x' })).toBeUndefined();
    expect(fixedBy({ ...view })).toEqual({ why: 'no-text' });
    expect(fixedBy({ ...view, text: 'a', encoding: 'gb18030' })).toEqual({ why: 'encoding' });
    expect(fixedBy({ ...view, text: 'a\n'.repeat(20_001), hash: 'x' })).toEqual({ why: 'lines', n: 20_001 });
    expect(fixedBy({ ...view, text: `a\n${'b'.repeat(10_001)}`, hash: 'x' })).toEqual({ why: 'line', n: 10_001 });
  });
});

describe('indentation', () => {
  it('as the file has it', () => {
    expect(indentOf('a {\n\tb\n\t\tc\n}', 'a.ts')).toBe('\t');
    expect(indentOf('a {\n    b {\n        c\n    }\n}', 'a.ts')).toBe('    ');
    expect(indentOf('a:\n  b:\n    c: 1\n', 'a.yml')).toBe('  ');
    // The stars of a comment are no indentation of one.
    expect(indentOf('/**\n * a\n */\nf(\n    a,\n);', 'a.ts')).toBe('    ');
    expect(indentOf('', 'a.py')).toBe('    ');
    expect(indentOf('', 'Makefile')).toBe('\t');
    expect(indentOf('', 'a.go')).toBe('\t');
    expect(indentOf('', 'a.ts')).toBe('  ');
  });

  it('Tab at a caret goes to the next stop; over lines, or back, it moves them whole', () => {
    expect(shifted('ab', 1, 1, '  ', false)).toEqual({ from: 1, to: 1, put: ' ', select: [2, 2] });
    expect(shifted('ab', 0, 0, '\t', false)).toEqual({ from: 0, to: 0, put: '\t', select: [1, 1] });
    // Part of one line chosen: it gives way, as with any other key.
    expect(shifted('abc', 1, 2, '  ', false)).toEqual({ from: 1, to: 2, put: ' ', select: [2, 2] });
    expect(shifted('a\n\nb\nc', 0, 4, '  ', false)).toEqual({ from: 0, to: 4, put: '  a\n\n  b', select: [2, 8] });
    // The line whose beginning the choice ends at is not in it.
    expect(shifted('a\nb\nc', 0, 2, '  ', false)).toEqual({ from: 0, to: 1, put: '  a', select: [2, 4] });
    expect(shifted('    a\n  b\nc', 5, 5, '    ', true)).toEqual({ from: 0, to: 5, put: 'a', select: [1, 1] });
    expect(shifted('    a\n  b\n\tc', 0, 12, '    ', true)).toEqual({ from: 0, to: 12, put: 'a\nb\nc', select: [0, 5] });
    expect(shifted('a', 1, 1, '  ', true)).toBeUndefined();
  });

  it('a new line begins where the one before it does', () => {
    expect(newLine('  ab', 4)).toBe('\n  ');
    expect(newLine('x\n\t\tab', 5)).toBe('\n\t\t');
    // In the indentation itself: no more than stands before the caret.
    expect(newLine('    ab', 2)).toBe('\n  ');
  });
});

it('the line and the place in it', () => {
  expect(lineAt('ab\ncd\n', 0)).toEqual({ line: 0, column: 0 });
  expect(lineAt('ab\ncd\n', 4)).toEqual({ line: 1, column: 1 });
  expect(lineAt('ab\ncd\n', 6)).toEqual({ line: 2, column: 0 });
});

describe('a draft and the file on the disk', () => {
  const file = { bytes: 4, changed: 1, text: 'a\r\nb\r\n', hash: 'one' };
  it('begins with the first change, and is none when all is as it was', () => {
    const draft = drafted(undefined, file, 'a\nc');
    expect(draft).toEqual({ was: 'one', base: 'a\nb', text: 'a\nc', ends: '\r\n', closed: true });
    expect(drafted(draft, file, 'a\nd')).toEqual({ ...draft, text: 'a\nd' });
    expect(wholeOf(draft!)).toBe('a\r\nc\r\n');
    expect(wholeOf(drafted(undefined, { ...file, text: 'a' }, 'b\nc')!)).toBe('b\nc');
    expect(drafted(draft, file, 'a\nb')).toBeUndefined();
    expect(drafted(undefined, file, 'a\nb')).toBeUndefined();
  });

  it('stands while the file is the one it was begun from', () => {
    const rest = { ends: '\n', closed: true } as const;
    const draft = { was: 'one', base: 'a\nb', text: 'a\nc', ...rest };
    expect(stands(draft, file)).toEqual({ is: 'kept', draft });
    // Only its line ends, or its encoding, are others: the same words.
    expect(stands(draft, { ...file, text: 'a\nb\n', hash: 'two' })).toEqual({ is: 'kept', draft: { ...draft, was: 'two' } });
    // Someone wrote the same.
    expect(stands(draft, { ...file, text: 'a\nc\n', hash: 'two' })).toEqual({ is: 'same' });
    expect(stands(draft, { ...file, text: 'a\nB\n', hash: 'two' })).toEqual({ is: 'moved', theirs: 'a\nB', both: undefined });
    const far = { was: 'one', base: 'a\nb\nc\nd', text: 'a\nb\nc\nD', ...rest };
    expect(stands(far, { ...file, text: 'A\nb\nc\nd\n', hash: 'two' })).toEqual({ is: 'moved', theirs: 'A\nb\nc\nd', both: 'A\nb\nc\nD' });
    // Not text any more.
    expect(stands(draft, { bytes: 9, changed: 2 })).toEqual({ is: 'moved' });
  });

  it('beside it, is another only where the words are', () => {
    // The line that was the last one stays as it is when one comes after it.
    expect(lineDiff(ended('a\nb'), ended('a\nb\nc'))).toEqual([{ a: 2, b: 2, del: 0, add: 1 }]);
    expect(lineDiff(ended('a\n'), ended('a'))).toEqual([{ a: 1, b: 1, del: 1, add: 0 }]);
    expect(ended('')).toBe('');
  });
});
