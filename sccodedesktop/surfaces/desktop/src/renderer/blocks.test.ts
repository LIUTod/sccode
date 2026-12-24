import { describe, expect, it } from 'vitest';

import { blocksOf, growingBlocks, soleFence } from './blocks.ts';

describe('the model’s words in blocks', () => {
  it('a block ends at a blank line', () => {
    expect(blocksOf('One.\nStill one.\n\nTwo.\n\n\nThree.')).toEqual(['One.\nStill one.', 'Two.', 'Three.']);
  });

  it('a blank line inside a code fence does not end it; the fence closes on its own kind and length', () => {
    const text = 'Code:\n\n```ts\nconst a = 1;\n\nconst b = 2;\n~~~\n```\n\nAfter.';
    expect(blocksOf(text)).toEqual(['Code:', '```ts\nconst a = 1;\n\nconst b = 2;\n~~~\n```', 'After.']);
    expect(blocksOf('````\n```\n\nstill code\n````\n\nout')).toEqual(['````\n```\n\nstill code\n````', 'out']);
  });

  it('while it streams: an unclosed fence runs to the end, and the finished blocks do not change as the last grows', () => {
    const early = blocksOf('Intro.\n\n```py\nprint(1)\n\n');
    const later = blocksOf('Intro.\n\n```py\nprint(1)\n\nprint(2)\n```\n\nDone');
    expect(early).toEqual(['Intro.', '```py\nprint(1)\n\n']);
    expect(later[0]).toBe(early[0]);
    expect(later).toEqual(['Intro.', '```py\nprint(1)\n\nprint(2)\n```', 'Done']);
  });

  it('nothing, or only blank lines: no blocks', () => {
    expect(blocksOf('')).toEqual([]);
    expect(blocksOf('\n\n  \n')).toEqual([]);
  });
});

describe('blocks as the words grow', () => {
  const text = 'Intro.\n\n- a\n- b\n\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nEnd  \n\n';

  it('the same as read whole, at every length, and in any steps', () => {
    for (const size of [1, 3, 7]) {
      const read = growingBlocks();
      for (let end = 0; end <= text.length; end += size) expect(read(text.slice(0, end))).toEqual(blocksOf(text.slice(0, end)));
      expect(read(text)).toEqual(blocksOf(text));
    }
  });

  it('words that are not the earlier ones grown are read from the start', () => {
    const read = growingBlocks();
    read(text);
    expect(read('Begun again.\n\nTwo')).toEqual(['Begun again.', 'Two']);
    expect(read('Begun')).toEqual(['Begun']);
  });

  it('finished blocks are the very same strings, so a row drawn for one stays as drawn', () => {
    const read = growingBlocks();
    const early = read(text.slice(0, 60));
    const later = read(text);
    expect(later[0]).toBe(early[0]);
    expect(later[1]).toBe(early[1]);
  });
});

describe('a block that is one fence and nothing else', () => {
  it('its language, its code, and whether it is closed', () => {
    expect(soleFence('```ts\nconst a = 1;\n\nb();\n```')).toEqual({ language: 'ts', text: 'const a = 1;\n\nb();', closed: true });
    expect(soleFence('```\nplain')).toEqual({ text: 'plain', closed: false });
    expect(soleFence('~~~~python title="a.py"\nx\n```\ny\n~~~~')).toEqual({ language: 'python', file: 'a.py', text: 'x\n```\ny', closed: true });
    expect(soleFence('```mermaid')).toEqual({ language: 'mermaid', text: '', closed: false });
    expect(soleFence('```ts\n```')).toEqual({ language: 'ts', text: '', closed: true });
  });

  it('left to the parser: words around it, an indented fence, formulas, code within a line', () => {
    expect(soleFence('See:\n```ts\na\n```')).toBeUndefined();
    expect(soleFence('```ts\na\n```\nafter')).toBeUndefined();
    expect(soleFence('  ```ts\n  a\n  ```')).toBeUndefined();
    expect(soleFence('```math\nx^2\n```')).toBeUndefined();
    expect(soleFence('```inline``` code')).toBeUndefined();
  });
});
