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

  it('in a list, a blank line ends a block only where what follows is not in the item before it', () => {
    const step = '1. 甲\n\n    说明\n\n    ```bash\n    npm i\n\n    npm test\n    ```\n\n   - 子一\n\n   - 子二';
    expect(blocksOf(`${step}\n\n2. 乙\n\n正文`)).toEqual([step, '2. 乙', '正文']);
    expect(blocksOf('- 外\n\n  - 内一\n\n- 外二')).toEqual(['- 外\n\n  - 内一', '- 外二']);
    expect(blocksOf('*   甲\n    *   子一\n\n    *   子二\n\n  后')).toEqual(['*   甲\n    *   子一\n\n    *   子二', '  后']);
    expect(blocksOf('10. 甲\n\n   不在其中\n\n-\t乙\n\n\t在其中')).toEqual(['10. 甲', '   不在其中', '-\t乙\n\n\t在其中']);
    expect(blocksOf('说明\n\n    代码\n\n    代码')).toEqual(['说明', '    代码', '    代码']);
  });

  it('a list with very many words ends at a blank line all the same; code in it is not counted', () => {
    const [words, code] = ['字'.repeat(6100), `\`\`\`\n${'字'.repeat(6100)}\n    \`\`\``];
    expect(blocksOf(`- 甲\n\n  ${words}\n\n  乙\n\n丙`)).toEqual([`- 甲\n\n  ${words}`, '  乙', '丙']);
    expect(blocksOf(`1. 甲\n\n    ${code}\n\n    乙\n\n丙`)).toEqual([`1. 甲\n\n    ${code}\n\n    乙`, '丙']);
  });

  it('code that begins on the line of an item, or stands far in, ends where it ends', () => {
    expect(blocksOf('1. ```sh\n   a\n\n   b\n   ```\n\n后\n\n再')).toEqual(['1. ```sh\n   a\n\n   b\n   ```', '后', '再']);
    expect(blocksOf('- 甲\n  - 乙\n\n    ```\n    a\n\n    b\n    ```\n\n后')).toEqual(['- 甲\n  - 乙\n\n    ```\n    a\n\n    b\n    ```', '后']);
  });

  it('a blank line in a formula does not end it; two dollar signs that begin none hold nothing together', () => {
    expect(blocksOf('$$\na\n\n= b\n$$\n\n后')).toEqual(['$$\na\n\n= b\n$$', '后']);
    expect(blocksOf('$$\na\n\n= b$$\n\n后')).toEqual(['$$\na\n\n= b$$', '后']);
    expect(blocksOf('方程：$$\na\n$$\n\n后\n\n再')).toEqual(['方程：$$\na\n$$', '后', '再']);
    expect(blocksOf('$$ a\n\n后\n\n再')).toEqual(['$$ a', '后', '再']);
    expect(blocksOf('$$x^2$$\n\n后')).toEqual(['$$x^2$$', '后']);
    expect(blocksOf('`$$` 是进程号\n```sh\na\n\nb\n```\n\n后')).toEqual(['`$$` 是进程号\n```sh\na\n\nb\n```', '后']);
  });

  it('what folds in an item stands by itself, to be put together', () => {
    expect(blocksOf('1. 甲\n\n   <details>\n   <summary>日志</summary>\n\n   一\n\n   </details>')).toEqual(['1. 甲', '   <details>\n   <summary>日志</summary>', '   一', '   </details>']);
  });

  it('nothing, or only blank lines: no blocks', () => {
    expect(blocksOf('')).toEqual([]);
    expect(blocksOf('\n\n  \n')).toEqual([]);
  });
});

describe('blocks as the words grow', () => {
  const listed = '开头\n\n1. 甲\n\n    说明 `a`\n\n    ```sh\n    a\n\n    b\n    ```\n\n   - 子一\n\n     | a | b |\n     |---|---|\n     | 1 | 2 |\n\n2. 乙\n\n  后\n\n$$\na\n\nb\n$$\n\n- 丙\n\n  - 丁\n\n    戊\n\n尾';
  const text = 'Intro.\n\n- a\n- b\n\n\n```ts\nconst a = 1;\n\nconst b = 2;\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\nEnd  \n\n';

  it('the same as read whole, at every length, and in any steps', () => {
    for (const size of [1, 3, 7]) {
      const read = growingBlocks();
      for (let end = 0; end <= text.length; end += size) expect(read(text.slice(0, end))).toEqual(blocksOf(text.slice(0, end)));
      expect(read(text)).toEqual(blocksOf(text));
    }
  });

  it('a block in a list that is finished stays as it was too, whatever comes after it', () => {
    for (const whole of [text, listed]) {
      const read = growingBlocks();
      let last: readonly string[] = [];
      for (let end = 0; end <= whole.length; end += 1) {
        const now = read(whole.slice(0, end));
        expect(now).toEqual(blocksOf(whole.slice(0, end)));
        expect(now.slice(0, Math.max(0, last.length - 1))).toEqual(last.slice(0, -1));
        // The last one has only grown.
        expect((now[last.length - 1] ?? '').startsWith((last.at(-1) ?? '').trimEnd())).toBe(true);
        last = now;
      }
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
